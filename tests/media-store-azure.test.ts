/**
 * Azure Blob Storage as the media store, against a stand-in of the Blob service on a
 * local port. Main Key requests are checked against a signature this test works out
 * from the request as the service received it, following Azure's rules for the string
 * to sign, so a header signed but not sent, or sent but not signed, is refused as Azure
 * would refuse it. A SAS token goes on the query and nothing is signed.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { azureMediaStore } from '@crombolo/server'
import {
  ACCOUNT,
  blobService,
  KEY,
  SAS,
  stopStores,
  azureStoreOn as storeOn,
} from './support/media-stores.ts'

afterEach(stopStores)

const bytesOf = (text: string) => new TextEncoder().encode(text)

describe('Azure media storage', () => {
  test('with an account key: every request signed; put, read, stream, list and delete', async () => {
    const service = blobService('key')
    const store = storeOn(service.endpoint, { accountKey: KEY })

    await store.put('ab12cd34/photo one.png', bytesOf('png bytes'))
    await store.put('ab12cd34/notes#1.txt', new Blob([bytesOf('a note')]), {
      contentType: 'text/plain; charset=utf-8',
    })
    expect([...service.blobs.keys()].sort()).toEqual([
      'ab12cd34/notes#1.txt',
      'ab12cd34/photo one.png',
    ])
    expect(service.blobs.get('ab12cd34/photo one.png')?.contentType).toBe('image/png')

    const file = await store.get('ab12cd34/photo one.png')
    expect(file).toMatchObject({ key: 'ab12cd34/photo one.png', size: 9, contentType: 'image/png' })
    expect(file?.etag).toMatch(/^0x/)
    expect(new TextDecoder().decode(await file?.bytes())).toBe('png bytes')
    const stream = await file?.stream?.()
    expect(await new Response(stream).text()).toBe('png bytes')

    expect((await store.list('ab12cd34/')).sort()).toEqual([
      'ab12cd34/notes#1.txt',
      'ab12cd34/photo one.png',
    ])
    await store.delete('ab12cd34/notes#1.txt')
    await store.delete('ab12cd34/notes#1.txt')
    expect(await store.get('ab12cd34/notes#1.txt')).toBeUndefined()
    expect(service.seen.every((s) => s.authorized)).toBe(true)
  })

  test('with a SAS token: it goes on the query, and nothing is signed', async () => {
    const service = blobService('sas')
    const store = storeOn(service.endpoint, { sasToken: `?${SAS}` })
    await store.put('ab12cd34/a.txt', bytesOf('hello'))
    expect(new TextDecoder().decode(await (await store.get('ab12cd34/a.txt'))?.bytes())).toBe(
      'hello',
    )
    expect(await store.list('')).toEqual(['ab12cd34/a.txt'])
    expect(service.seen.every((s) => s.authorized)).toBe(true)
  })

  test('a prefix is a folder in the container, out of sight of the keys', async () => {
    const service = blobService('key', 2)
    const store = storeOn(service.endpoint, { accountKey: KEY, prefix: '/site-a/' })
    expect(store.description).toBe(`azure://${ACCOUNT}/media/site-a`)
    for (const n of [1, 2, 3, 4, 5]) await store.put(`ab12cd34/${n}.txt`, bytesOf(String(n)))
    service.blobs.set('elsewhere/x.txt', { bytes: bytesOf('x'), contentType: '', etag: '"1"' })
    expect([...service.blobs.keys()].filter((k) => k.startsWith('site-a/'))).toHaveLength(5)
    // Five blobs, two to a page: the store follows NextMarker to the end.
    expect((await store.list('ab12cd34/')).sort()).toEqual(
      [1, 2, 3, 4, 5].map((n) => `ab12cd34/${n}.txt`),
    )
  })

  test('an unsafe key is refused or answered as missing, and never sent', async () => {
    const service = blobService('key')
    const store = storeOn(service.endpoint, { accountKey: KEY })
    await expect(store.put('../escape.txt', bytesOf('x'))).rejects.toThrow('not a usable media key')
    expect(await store.get('../escape.txt')).toBeUndefined()
    await store.delete('../escape.txt')
    expect(service.seen).toEqual([])
  })

  test('a refused request says which call and how it was answered', async () => {
    const service = blobService('key')
    const wrongKey = storeOn(service.endpoint, { accountKey: btoa('not-the-key') })
    await expect(wrongKey.put('ab12cd34/a.txt', bytesOf('x'))).rejects.toThrow(
      /Azure PUT ab12cd34\/a\.txt failed with 403: .*AuthenticationFailed/,
    )
    await expect(wrongKey.get('ab12cd34/a.txt')).rejects.toThrow(
      'Azure HEAD ab12cd34/a.txt failed with 403.',
    )
    await expect(wrongKey.delete('ab12cd34/a.txt')).rejects.toThrow(
      'Azure DELETE ab12cd34/a.txt failed with 403.',
    )
    await expect(wrongKey.list('')).rejects.toThrow('Azure list failed with 403.')
  })

  test('a public URL prefix sends browsers there; without one, the server serves the bytes', () => {
    const cdn = azureMediaStore({
      account: ACCOUNT,
      container: 'media',
      sasToken: SAS,
      publicUrlPrefix: 'https://cdn.example.com/media/',
    })
    expect(cdn.publicUrl?.('ab12cd34/photo.png')).toBe(
      'https://cdn.example.com/media/ab12cd34/photo.png',
    )
    expect(cdn.description).toBe(`azure://${ACCOUNT}/media`)
    expect(azureMediaStore({ account: ACCOUNT, container: 'media', sasToken: SAS }).publicUrl).toBe(
      undefined,
    )
  })

  test('needs an account, a container, and a key or a SAS token', () => {
    expect(() => azureMediaStore({ account: '', container: 'media', sasToken: SAS })).toThrow(
      'needs an account',
    )
    expect(() => azureMediaStore({ account: ACCOUNT, container: '', sasToken: SAS })).toThrow(
      'needs a container',
    )
    expect(() => azureMediaStore({ account: ACCOUNT, container: 'media' })).toThrow(
      'either an account key or a SAS token',
    )
  })
})
