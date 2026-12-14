/**
 * S3 as the media store, through Bun's own client, against a stand-in of the S3 API on
 * a local port: objects kept in a map, ListObjectsV2 paged, and a bucket that refuses
 * a request it is not signed for.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { type S3MediaStoreOptions, s3MediaStore } from '@crombolo/server'

interface Stored {
  bytes: Uint8Array<ArrayBuffer>
  contentType: string
  etag: string
}

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** The S3 API, as much of it as the store uses, path-style, for bucket `media`. */
function s3Service(pageSize = 1000) {
  const objects = new Map<string, Stored>()
  const seen: string[] = []
  let version = 0
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      seen.push(`${request.method} ${url.pathname}`)
      const auth = request.headers.get('authorization') ?? ''
      if (!auth.startsWith('AWS4-HMAC-SHA256 Credential=right/'))
        return new Response(
          '<?xml version="1.0"?><Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>',
          { status: 403, headers: { 'content-type': 'application/xml' } },
        )
      const [, bucket, ...rest] = url.pathname.split('/')
      if (bucket !== 'media') return new Response(null, { status: 404 })
      const key = decodeURIComponent(rest.join('/'))
      if (request.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const prefix = url.searchParams.get('prefix') ?? ''
        const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort()
        const from = Number(url.searchParams.get('continuation-token') ?? 0)
        const page = all.slice(from, from + pageSize)
        const truncated = from + pageSize < all.length
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>media</Name><Prefix>${escapeXml(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${pageSize}</MaxKeys><IsTruncated>${truncated}</IsTruncated>${truncated ? `<NextContinuationToken>${from + pageSize}</NextContinuationToken>` : ''}${page
            .map(
              (k) =>
                `<Contents><Key>${escapeXml(k)}</Key><Size>${objects.get(k)?.bytes.byteLength}</Size></Contents>`,
            )
            .join('')}</ListBucketResult>`,
          { headers: { 'content-type': 'application/xml' } },
        )
      }
      const object = objects.get(key)
      switch (request.method) {
        case 'PUT': {
          const bytes = new Uint8Array(await request.arrayBuffer())
          const etag = `"etag-${++version}"`
          objects.set(key, {
            bytes,
            contentType: request.headers.get('content-type') ?? '',
            etag,
          })
          return new Response(null, { status: 200, headers: { etag } })
        }
        case 'HEAD':
        case 'GET':
          if (!object)
            return new Response(
              request.method === 'HEAD'
                ? null
                : '<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>',
              { status: 404 },
            )
          return new Response(request.method === 'HEAD' ? null : object.bytes, {
            headers: {
              'content-length': String(object.bytes.byteLength),
              'content-type': object.contentType,
              etag: object.etag,
            },
          })
        case 'DELETE':
          objects.delete(key)
          return new Response(null, { status: 204 })
      }
      return new Response(null, { status: 405 })
    },
  })
  servers.push(server)
  return { objects, seen, endpoint: `http://127.0.0.1:${server.port}` }
}

const servers: Array<ReturnType<typeof Bun.serve>> = []
afterEach(() => {
  while (servers.length > 0) servers.pop()?.stop(true)
})

const storeOn = (endpoint: string, extra: Partial<S3MediaStoreOptions> = {}) =>
  s3MediaStore({
    bucket: 'media',
    region: 'us-east-1',
    endpoint,
    accessKeyId: 'right',
    secretAccessKey: 'secret',
    ...extra,
  })

const bytesOf = (text: string) => new TextEncoder().encode(text)

describe('S3 media storage', () => {
  test('puts, reads, streams, lists and deletes', async () => {
    const service = s3Service()
    const store = storeOn(service.endpoint)

    await store.put('ab12cd34/photo.png', bytesOf('png bytes'))
    await store.put('ab12cd34/notes.txt', new Blob([bytesOf('a note')]), {
      contentType: 'text/plain; charset=utf-8',
    })
    expect(service.objects.get('ab12cd34/photo.png')?.contentType).toBe('image/png')
    expect(service.objects.get('ab12cd34/notes.txt')?.contentType).toBe('text/plain; charset=utf-8')

    const file = await store.get('ab12cd34/photo.png')
    expect(file).toMatchObject({
      key: 'ab12cd34/photo.png',
      size: 9,
      contentType: 'image/png',
      etag: 'etag-1',
    })
    expect(new TextDecoder().decode(await file?.bytes())).toBe('png bytes')
    expect(await new Response(await file?.stream?.()).text()).toBe('png bytes')

    expect((await store.list('ab12cd34/')).sort()).toEqual([
      'ab12cd34/notes.txt',
      'ab12cd34/photo.png',
    ])
    await store.delete('ab12cd34/notes.txt')
    await store.delete('ab12cd34/notes.txt')
    expect(await store.get('ab12cd34/notes.txt')).toBeUndefined()
  })

  test('a prefix is a folder in the bucket, and a long listing is followed to its end', async () => {
    const service = s3Service(2)
    const store = storeOn(service.endpoint, { prefix: '/site-a/' })
    expect(store.description).toBe('s3://media/site-a')
    for (const n of [1, 2, 3, 4, 5]) await store.put(`ab12cd34/${n}.txt`, bytesOf(String(n)))
    expect([...service.objects.keys()].every((k) => k.startsWith('site-a/'))).toBe(true)
    expect((await store.list('ab12cd34/')).sort()).toEqual(
      [1, 2, 3, 4, 5].map((n) => `ab12cd34/${n}.txt`),
    )
  })

  test('a refused request is an error, not missing media', async () => {
    const service = s3Service()
    await storeOn(service.endpoint).put('ab12cd34/a.txt', bytesOf('x'))
    const wrong = storeOn(service.endpoint, { accessKeyId: 'wrong' })
    await expect(wrong.get('ab12cd34/a.txt')).rejects.toThrow('S3 HEAD ab12cd34/a.txt failed')
    await expect(wrong.put('ab12cd34/b.txt', bytesOf('x'))).rejects.toThrow()
    await expect(wrong.list('')).rejects.toThrow()
  })

  test('an unsafe key is refused or answered as missing, and never sent', async () => {
    const service = s3Service()
    const store = storeOn(service.endpoint)
    await expect(store.put('../escape.txt', bytesOf('x'))).rejects.toThrow('not a usable media key')
    expect(await store.get('../escape.txt')).toBeUndefined()
    await store.delete('../escape.txt')
    expect(service.seen).toEqual([])
  })

  test('browsers go to a CDN, or to a presigned bucket URL, or the server serves the bytes', () => {
    const endpoint = 'https://s3.example.com'
    const cdn = storeOn(endpoint, { publicUrlPrefix: 'https://cdn.example.com/media/' })
    expect(cdn.publicUrl?.('ab12cd34/photo.png')).toBe(
      'https://cdn.example.com/media/ab12cd34/photo.png',
    )
    expect(cdn.publicUrl?.('../escaped')).toBeUndefined()

    const presigned = new URL(
      storeOn(endpoint, { presignSeconds: 300 }).publicUrl?.('ab12cd34/photo.png') as string,
    )
    expect(presigned.pathname).toBe('/media/ab12cd34/photo.png')
    expect(presigned.searchParams.get('X-Amz-Expires')).toBe('300')
    expect(presigned.searchParams.get('X-Amz-Signature')).toBeTruthy()

    expect(storeOn(endpoint).publicUrl).toBeUndefined()
    expect(() => s3MediaStore({ bucket: '' })).toThrow('needs a bucket')
  })
})
