/**
 * Story 491: the command line checks an address a remote gives it. A media link follows
 * the remote, an address is opened only on the remote's own origin, and an environment's
 * id is a plain name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addressKind,
  isUnder,
  mediaLinkProblem,
  openable,
  type Resolve,
} from '../packages/cli/src/remote/addresses.ts'
import {
  discover,
  plainEnvironmentId,
  type RemoteClient,
  type RemoteError,
} from '../packages/cli/src/remote/client.ts'
import { fetchReferencedMedia } from '../packages/cli/src/remote/transfer.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PUBLIC = 'https://a.example'
const LOCAL = 'http://localhost:3000'
const NAMES: Record<string, string[]> = {
  'a.example': ['93.184.216.34'],
  'cdn.example': ['93.184.216.40'],
  'inside.example': ['10.0.0.7'],
  'mixed.example': ['93.184.216.41', '169.254.169.254'],
  'meta.example': ['169.254.169.254'],
}
const resolve: Resolve = async (host) => {
  const bare = host.replace(/^\[|\]$/g, '')
  if (/^[\d.]+$/.test(bare) || bare.includes(':')) return [bare]
  if (bare === 'localhost') return ['127.0.0.1']
  const found = NAMES[bare]
  if (!found) throw new Error('no such name')
  return found
}

describe('story 491: what kind of address', () => {
  test('loopback, private, link-local and public, in both families', () => {
    expect(addressKind('127.0.0.1')).toBe('loopback')
    expect(addressKind('10.1.2.3')).toBe('private')
    expect(addressKind('172.20.0.1')).toBe('private')
    expect(addressKind('192.168.1.1')).toBe('private')
    expect(addressKind('100.64.0.1')).toBe('private')
    expect(addressKind('169.254.169.254')).toBe('link-local')
    expect(addressKind('93.184.216.34')).toBe('public')
    expect(addressKind('::1')).toBe('loopback')
    expect(addressKind('[fe80::1]')).toBe('link-local')
    expect(addressKind('fd00::1')).toBe('private')
    expect(addressKind('2606:2800:220:1::1')).toBe('public')
    expect(addressKind('::ffff:169.254.169.254')).toBe('link-local')
    expect(addressKind('::ffff:7f00:1')).toBe('loopback')
    expect(addressKind('64:ff9b::a00:1')).toBe('private')
    expect(addressKind('a.example')).toBeUndefined()
  })
})

describe('story 491: a media link follows the remote', () => {
  const refused = (link: string, remote = PUBLIC) => mediaLinkProblem(link, remote, resolve)

  test('a public remote gives only https links to public addresses', async () => {
    expect(await refused('https://cdn.example/media/a.png?sig=1')).toBeUndefined()
    expect(await refused('https://a.example/anything')).toBeUndefined()
    expect(await refused('http://cdn.example/media/a.png')).toContain('without https')
    expect(await refused('http://169.254.169.254/latest/meta-data')).toBeDefined()
    expect(await refused('https://meta.example/x')).toBeDefined()
    expect(await refused('https://mixed.example/x')).toBeDefined()
    expect(await refused('http://localhost:9000/x')).toContain('private network')
    expect(await refused('https://10.0.0.7/x')).toContain('private network')
    expect(await refused('https://inside.example/x')).toContain('private network')
    expect(await refused('https://[::ffff:10.0.0.7]/x')).toContain('private network')
    expect(await refused('https://nowhere.example/x')).toBeDefined()
    expect(await refused('file:///etc/passwd')).toContain('not fetched')
    expect(await refused('https://user:pw@cdn.example/x')).toContain('sign-in')
    expect(await refused('not an address')).toBeDefined()
  })

  test('a remote on the person’s own network may give local links, never link-local ones', async () => {
    expect(await refused('http://localhost:9000/bucket/a.png', LOCAL)).toBeUndefined()
    expect(await refused('http://10.0.0.7:9000/a.png', LOCAL)).toBeUndefined()
    expect(await refused('http://inside.example/a.png', 'https://10.0.0.5')).toBeUndefined()
    expect(await refused('https://cdn.example/a.png', LOCAL)).toBeUndefined()
    expect(await refused('http://cdn.example/a.png', LOCAL)).toContain('without https')
    expect(await refused('http://169.254.169.254/x', LOCAL)).toBeDefined()
    expect(await refused('http://[fe80::1]/x', LOCAL)).toBeDefined()
  })

  test('through the API means its origin and its path, not a matching start', () => {
    const api = 'https://a.example/crombolo/remote/v1'
    expect(isUnder(`${api}/environments/live/media/a.png`, api)).toBe(true)
    expect(isUnder('https://a.example.evil.test/crombolo/remote/v1/x', api)).toBe(false)
    expect(isUnder('https://a.example/crombolo/remote/v10/x', api)).toBe(false)
    expect(isUnder('https://a.example@evil.test/crombolo/remote/v1/x', api)).toBe(false)
    expect(isUnder('https://a.example/elsewhere', api)).toBe(false)
  })
})

describe('story 491: fetching the media a pull names', () => {
  const API = `${PUBLIC}/crombolo/remote/v1`
  const fetching = async (
    links: Record<string, string>,
    answers: (url: string) => Response = () => new Response('bytes'),
    api = API,
  ) => {
    const siteDir = mkdtempSync(join(tmpdir(), 'crombolo-addresses-'))
    dirs.push(siteDir)
    const stored = new Map<string, Blob>()
    const signedIn: string[] = []
    const plain: Array<{ url: string; redirect: string | undefined }> = []
    const client = {
      discovery: { api },
      post: async () => ({
        links: Object.fromEntries(
          Object.entries(links).map(([key, url]) => [key, { url, etag: 'e', size: 5 }]),
        ),
      }),
      call: async (url: string) => {
        signedIn.push(url)
        return new Response('bytes')
      },
    } as unknown as RemoteClient
    const result = await fetchReferencedMedia(client, {
      environment: 'live',
      blobs: Object.keys(links).map((key) => ({ key, etag: 'e' })),
      store: {
        description: 'test',
        get: async () => undefined,
        put: async (key: string, body: Uint8Array | Blob) => {
          stored.set(key, body as Blob)
        },
        delete: async () => {},
        list: async () => [],
      },
      siteDir,
      resolve,
      http: (async (input: string | URL | Request, init?: RequestInit) => {
        plain.push({ url: String(input), redirect: init?.redirect })
        return answers(String(input))
      }) as typeof fetch,
    })
    return { result, stored, signedIn, plain }
  }

  test('a refused link fails its item, is never asked, and stores nothing', async () => {
    const { result, stored, signedIn, plain } = await fetching({
      'a/meta.png': 'http://169.254.169.254/latest/meta-data',
      'a/local.png': 'http://localhost:9000/x',
      'a/inside.png': 'https://inside.example/x',
      'a/plain.png': 'http://cdn.example/x',
      'a/file.png': 'file:///etc/passwd',
      'a/good.png': 'https://cdn.example/media/good.png?sig=1',
    })
    expect(result.failed.sort()).toEqual([
      'a/file.png',
      'a/inside.png',
      'a/local.png',
      'a/meta.png',
      'a/plain.png',
    ])
    expect([...stored.keys()]).toEqual(['a/good.png'])
    expect(plain).toEqual([{ url: 'https://cdn.example/media/good.png?sig=1', redirect: 'manual' }])
    expect(signedIn).toEqual([])
    expect(result.problems?.['a/meta.png']).toBeDefined()
  })

  test('a link that redirects is not followed, and its item fails', async () => {
    const { result, stored } = await fetching(
      { 'a/moved.png': 'https://cdn.example/moved.png' },
      () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
    )
    expect(result.failed).toEqual(['a/moved.png'])
    expect(result.problems?.['a/moved.png']).toContain('redirect')
    expect(stored.size).toBe(0)
  })

  test('the sign-in goes only to a link under the API, not one that starts like it', async () => {
    const { result, signedIn, plain } = await fetching({
      'a/api.png': `${API}/environments/live/media/a/api.png`,
      'a/lookalike.png': 'https://a.example.cdn.example/crombolo/remote/v1/x',
    })
    expect(signedIn).toEqual([`${API}/environments/live/media/a/api.png`])
    expect(plain.map((p) => p.url)).toEqual([])
    expect(result.failed).toEqual(['a/lookalike.png'])
  })

  test('a local remote’s local link is stored, and its link-local one is not', async () => {
    const { result, stored } = await fetching(
      {
        'a/minio.png': 'http://localhost:9000/bucket/minio.png',
        'a/meta.png': 'http://169.254.169.254/x',
      },
      undefined,
      `${LOCAL}/crombolo/remote/v1`,
    )
    expect([...stored.keys()]).toEqual(['a/minio.png'])
    expect(result.failed).toEqual(['a/meta.png'])
  })
})

describe('story 491: what is opened, and an environment’s id', () => {
  test('only an address on the remote’s own origin is opened, written out again', () => {
    expect(openable('https://a.example/device?code=AB-CD', PUBLIC)).toBe(
      'https://a.example/device?code=AB-CD',
    )
    expect(openable('http://localhost:3000/device', LOCAL)).toBe('http://localhost:3000/device')
    expect(openable('https://b.example/device', PUBLIC)).toBeUndefined()
    expect(openable('http://a.example/device', PUBLIC)).toBeUndefined()
    expect(openable('file:///Applications/Calculator.app', PUBLIC)).toBeUndefined()
    expect(openable('-a Calculator', PUBLIC)).toBeUndefined()
    expect(openable('https://a.example/x & calc.exe', PUBLIC)).toBe(
      'https://a.example/x%20&%20calc.exe',
    )
    expect(openable('https://user@a.example/device', PUBLIC)).toBeUndefined()
  })

  test('a remote naming an environment that is not a plain name is not used', async () => {
    const answer = (id: string) =>
      (async () =>
        Response.json({
          protocol: 'crombolo-remote',
          versions: ['1'],
          name: 'A site',
          api: `${PUBLIC}/crombolo/remote/v1`,
          auth: {
            deviceAuthorization: `${PUBLIC}/device`,
            token: `${PUBLIC}/token`,
            clientId: 'cli',
            grantType: 'device',
          },
          capabilities: [],
          environments: [{ id, name: 'Production', protected: false }],
        })) as unknown as typeof fetch
    expect((await discover(PUBLIC, answer('production'))).environments[0]?.id).toBe('production')
    const error = await discover(PUBLIC, answer('../../outside')).then(
      () => undefined,
      (e: RemoteError) => e,
    )
    expect(error?.problem.code).toBe('remote-bad-environment')
  })

  test('an environment id is a plain name', () => {
    for (const id of ['production', 'staging-2', 'eu_west.1'])
      expect(plainEnvironmentId(id)).toBe(true)
    for (const id of ['../up', 'a/b', 'a\\b', '.hidden', '', 'a b', 'a:b'])
      expect(plainEnvironmentId(id)).toBe(false)
  })
})
