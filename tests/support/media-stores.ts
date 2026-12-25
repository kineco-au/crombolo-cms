/** Stand-ins of the S3 API and Azure's Blob service on a local port, and a store on each. */
import {
  type AzureMediaStoreOptions,
  azureMediaStore,
  type S3MediaStoreOptions,
  s3MediaStore,
} from '@crombolo/server'

const servers: Array<ReturnType<typeof Bun.serve>> = []
export const stopStores = () => {
  while (servers.length > 0) servers.pop()?.stop(true)
}

interface Stored {
  bytes: Uint8Array<ArrayBuffer>
  contentType: string
  etag: string
}

const escapeXml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** The S3 API, as much of it as the store uses, path-style, for bucket `media`. */
export function s3Service(pageSize = 1000) {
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

export const s3StoreOn = (endpoint: string, extra: Partial<S3MediaStoreOptions> = {}) =>
  s3MediaStore({
    bucket: 'media',
    region: 'us-east-1',
    endpoint,
    accessKeyId: 'right',
    secretAccessKey: 'secret',
    ...extra,
  })

export const ACCOUNT = 'mysite'
export const KEY = btoa('a-secret-account-key-for-testing')
export const SAS = 'sv=2021-08-06&ss=b&srt=co&sp=rwdlac&sig=c2lnbmVk'

async function expectedSignature(request: Request, body: Uint8Array): Promise<string> {
  const url = new URL(request.url)
  const h = request.headers
  const msHeaders = [...h.keys()]
    .filter((name) => name.startsWith('x-ms-'))
    .sort()
    .map((name) => `${name}:${(h.get(name) ?? '').trim()}`)
  const query = [...new Set(url.searchParams.keys())]
    .sort()
    .map((name) => `${name.toLowerCase()}:${url.searchParams.getAll(name).sort().join(',')}`)
  const text = [
    request.method,
    h.get('content-encoding') ?? '',
    h.get('content-language') ?? '',
    body.byteLength === 0 ? '' : String(body.byteLength),
    h.get('content-md5') ?? '',
    h.get('content-type') ?? '',
    '',
    '',
    '',
    '',
    '',
    '',
    ...msHeaders,
    [`/${ACCOUNT}${url.pathname}`, ...query].join('\n'),
  ].join('\n')
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(atob(KEY), (c) => c.charCodeAt(0)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))
  return `SharedKey ${ACCOUNT}:${btoa(String.fromCharCode(...mac))}`
}

/** The Blob service, as much of it as the store uses, keeping what it is sent. */
export function blobService(auth: 'key' | 'sas', pageSize = 1000) {
  const blobs = new Map<string, Stored>()
  const seen: Array<{ method: string; path: string; authorized: boolean }> = []
  let version = 0
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = new Uint8Array(await request.arrayBuffer())
      const authorized =
        auth === 'key'
          ? request.headers.get('authorization') === (await expectedSignature(request, body))
          : url.searchParams.get('sig') === 'c2lnbmVk' && !request.headers.has('authorization')
      seen.push({ method: request.method, path: url.pathname, authorized })
      if (!authorized || request.headers.get('x-ms-version') !== '2021-08-06')
        return new Response('<Error><Code>AuthenticationFailed</Code></Error>', { status: 403 })
      const [, container, ...rest] = url.pathname.split('/')
      if (container !== 'media') return new Response('no container', { status: 404 })
      const name = decodeURIComponent(rest.join('/'))
      if (url.searchParams.get('comp') === 'list') {
        const prefix = url.searchParams.get('prefix') ?? ''
        const all = [...blobs.keys()].filter((k) => k.startsWith(prefix)).sort()
        const from = Number(url.searchParams.get('marker') ?? 0)
        const page = all.slice(from, from + pageSize)
        const next = from + pageSize < all.length ? String(from + pageSize) : ''
        const names = page
          .map((k) => `<Blob><Name>${k.replaceAll('&', '&amp;')}</Name></Blob>`)
          .join('')
        return new Response(
          `<?xml version="1.0"?><EnumerationResults><Blobs>${names}</Blobs><NextMarker>${next}</NextMarker></EnumerationResults>`,
          { headers: { 'content-type': 'application/xml' } },
        )
      }
      const blob = blobs.get(name)
      switch (request.method) {
        case 'PUT':
          if (request.headers.get('x-ms-blob-type') !== 'BlockBlob')
            return new Response('blob type', { status: 400 })
          blobs.set(name, {
            bytes: body,
            contentType: request.headers.get('content-type') ?? '',
            etag: `"0x${(++version).toString(16)}"`,
          })
          return new Response(null, { status: 201 })
        case 'HEAD':
        case 'GET':
          if (!blob) return new Response(null, { status: 404 })
          return new Response(request.method === 'HEAD' ? null : blob.bytes, {
            headers: {
              'content-length': String(blob.bytes.byteLength),
              'content-type': blob.contentType,
              etag: blob.etag,
            },
          })
        case 'DELETE':
          if (!blob) return new Response(null, { status: 404 })
          blobs.delete(name)
          return new Response(null, { status: 202 })
      }
      return new Response(null, { status: 405 })
    },
  })
  servers.push(server)
  return { blobs, seen, endpoint: `http://127.0.0.1:${server.port}` }
}

export const azureStoreOn = (endpoint: string, extra: Partial<AzureMediaStoreOptions>) =>
  azureMediaStore({ account: ACCOUNT, container: 'media', endpoint, ...extra })
