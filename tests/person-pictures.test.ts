/**
 * Story 868: a person's picture is kept as a plain square image, read only by someone signed in
 * to the back office, given to a list of people in one answer, and taken from a sign-in service
 * until the person sets or removes their own.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SUPER_USER_KEY, UserRepository } from '@crombolo/data'
import { entra, type IdentityProvider, MediaFileStore, oidc } from '@crombolo/server'
import {
  createPersonPictures,
  isPersonPicture,
  PictureRefused,
  squarePicture,
} from '../packages/server/src/person-pictures.ts'
import { servicePicture, withPictures } from '../packages/server/src/service-pictures.ts'
import { dialectUnderTest } from './support/db.ts'
import { contains, jpegWithExif } from './support/exif.ts'
import { type FakeOidc, startFakeOidc } from './support/fake-oidc.ts'
import { BACKOFFICE, bootServer, type Harness, signedInServer, V1 } from './support/harness.ts'
import { png } from './support/media-commands.ts'

const API = `${BACKOFFICE}/crombolo/api`
const PREPARED = /^\/media\/people\/[0-9a-f]{32}\.webp$/

const cleanUps: Array<() => unknown> = []
afterEach(async () => {
  while (cleanUps.length > 0) await cleanUps.pop()?.()
})

const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-pictures-'))
  cleanUps.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** A photo as a phone writes it: on its side, saying where it was taken and with what. */
const photo = async (width = 64, height = 48) =>
  jpegWithExif(new Uint8Array(await new Bun.Image(await png(width, height)).jpeg().bytes()), {
    orientation: 6,
    make: 'SecretCamera',
    latitude: 55.6761,
    longitude: 12.5683,
  })

describe('preparing a picture', () => {
  test('gives a square with no details of the photo', async () => {
    const given = await photo()
    expect(contains(given, 'SecretCamera')).toBe(true)
    const kept = await squarePicture(given)
    expect(contains(kept, 'SecretCamera')).toBe(false)
    expect(contains(kept, 'EXIF')).toBe(false)
    const { width, height, format } = await new Bun.Image(kept).metadata()
    expect([width, height, format]).toEqual([48, 48, 'webp'])
  })

  test('makes a large one smaller', async () => {
    const { width, height } = await new Bun.Image(
      await squarePicture(await png(1200, 900)),
    ).metadata()
    expect([width, height]).toEqual([512, 512])
  })

  test('refuses what is no picture', async () => {
    await expect(squarePicture(new TextEncoder().encode('%PDF'))).rejects.toThrow(PictureRefused)
  })
})

async function site() {
  const h = await signedInServer({ config: { mediaDir: folder() } })
  cleanUps.push(() => h.db.close())
  const files = new MediaFileStore(h.server.config.mediaDir)
  const users = new UserRepository(h.server.db)
  const upload = async (bytes: Uint8Array, name = 'me.jpg') => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([new Uint8Array(bytes)], name))
    await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    return h.post(`${V1}/user/current/avatar`, { file: { id } })
  }
  const avatar = async () => (await users.picture(SUPER_USER_KEY))?.avatar ?? null
  const visit = (path: string, headers: Record<string, string> = {}) =>
    h.server.fetch(new Request(`http://localhost${path}`, { headers }))
  /** A picture as a release before this one kept it. */
  const legacy = async (bytes: Uint8Array, name = 'me.jpg') => {
    await files.store.put(`ab12cd34/${name}`, new Blob([new Uint8Array(bytes)]))
    await h.server.db.exec('UPDATE user_account SET avatar = ?', [`/media/ab12cd34/${name}`])
    return `/media/ab12cd34/${name}`
  }
  return { h, files, users, upload, avatar, visit, legacy }
}

const small = (h: Harness, ids: string[]) =>
  h.json<{ people: Array<{ id: string; picture: string }> }>(
    `${API}/people-pictures?ids=${ids.join(',')}`,
  )

describe(`a person's picture (${dialectUnderTest})`, () => {
  test('is read by someone signed in, and is a 404 to anyone else', async () => {
    const s = await site()
    expect((await s.upload(await photo())).status).toBe(200)
    const src = (await s.avatar()) as string
    expect(src).toMatch(PREPARED)
    for (const path of [src, `${src}?rmode=crop&width=60&height=60`]) {
      const signedIn = await s.h.call(path)
      expect(signedIn.status).toBe(200)
      expect(signedIn.headers.get('cache-control')).toBe('private, no-cache')
      expect(contains(await signedIn.bytes(), 'SecretCamera')).toBe(false)
      const etag = signedIn.headers.get('etag') as string
      const again = await s.h.call(path, { headers: { 'if-none-match': etag } })
      expect(again.status).toBe(304)

      const visitor = await s.visit(path, { 'if-none-match': etag })
      expect(visitor.status).toBe(404)
      expect(visitor.headers.get('cache-control')).toContain('no-store')
    }
    expect((await s.h.call('/media/people/nobody.webp')).status).toBe(404)
  })

  test('is a 404 to someone with a preview link', async () => {
    const s = await site()
    await s.upload(await photo())
    const src = (await s.avatar()) as string
    expect((await s.visit(src, { cookie: 'UMB_PREVIEW=preview' })).status).toBe(404)
  })

  test('is never sent to a public address', async () => {
    const mediaDir = folder()
    const { fileSystemMediaStore } = await import('@crombolo/server')
    const h = await signedInServer({
      config: {
        mediaDir,
        mediaStore: fileSystemMediaStore(mediaDir, { publicUrlPrefix: 'https://cdn.example.com' }),
      },
    })
    cleanUps.push(() => h.db.close())
    const pictures = createPersonPictures(
      h.server.db,
      new MediaFileStore(h.server.config.mediaStore ?? mediaDir),
    )
    await pictures.set(SUPER_USER_KEY, await photo())
    const src = (await pictures.of(SUPER_USER_KEY))?.avatar as string
    const answer = await h.call(`${src}?rmode=crop&width=60&height=60`)
    expect([answer.status, answer.headers.get('location')]).toEqual([200, null])
  })

  test('replaced or removed, its file goes', async () => {
    const s = await site()
    await s.upload(await photo())
    const first = (await s.avatar()) as string
    await s.upload(await photo(80, 80))
    const second = (await s.avatar()) as string
    expect(second).not.toBe(first)
    expect([await s.files.holds(first), await s.files.holds(second)]).toEqual([false, true])
    expect((await s.h.del(`${V1}/user/current/avatar`)).status).toBe(200)
    expect([await s.avatar(), await s.files.holds(second)]).toEqual([null, false])
  })

  test('is given with others in one answer, without those who have none', async () => {
    const s = await site()
    const nobody = crypto.randomUUID()
    expect(await small(s.h, [SUPER_USER_KEY, nobody])).toEqual({ people: [] })
    await s.upload(await photo())
    const { people } = await small(s.h, [SUPER_USER_KEY, nobody])
    expect(people.map((p) => p.id)).toEqual([SUPER_USER_KEY])
    expect(people[0]?.picture).toStartWith('data:image/webp;base64,')
    const asked = `${API}/people-pictures?ids=`
    expect((await s.visit(`${asked}${SUPER_USER_KEY}`)).status).toBe(401)
    expect((await s.h.call(`${asked}not-an-id`)).status).toBe(400)
  })
})

describe(`pictures kept before 0.116.0 (${dialectUnderTest})`, () => {
  test('are only ever shown without their details, and lose them for good', async () => {
    const s = await site()
    const src = await s.legacy(await photo())
    expect((await s.visit(src)).status).toBe(404)
    const shown = await s.h.call(src)
    expect(shown.status).toBe(200)
    expect(contains(await shown.bytes(), 'SecretCamera')).toBe(false)

    const pictures = createPersonPictures(s.h.server.db, s.files)
    expect(await pictures.sweep()).toEqual({ prepared: 1, unreadable: 0 })
    const now = (await s.avatar()) as string
    expect(now).toMatch(PREPARED)
    expect(await s.files.holds(src)).toBe(false)
    expect(await s.users.picture(SUPER_USER_KEY)).toMatchObject({ own: true, left: [] })
    expect(await pictures.sweep()).toEqual({ prepared: 0, unreadable: 0 })
    expect(await s.avatar()).toBe(now)
  })

  test('that cannot be read are kept, shown to nobody and stop nothing', async () => {
    const s = await site()
    const src = await s.legacy(new TextEncoder().encode('not a picture'), 'me.png')
    const pictures = createPersonPictures(s.h.server.db, s.files)
    for (let run = 0; run < 2; run++)
      expect(await pictures.sweep()).toEqual({ prepared: 0, unreadable: 1 })
    expect([await s.avatar(), await s.files.holds(src)]).toEqual([src, true])
    expect((await s.h.call(src)).status).toBe(404)
    expect(await small(s.h, [SUPER_USER_KEY])).toEqual({ people: [] })
  })

  test('whose file could not be deleted lose it at the next run', async () => {
    const s = await site()
    const src = await s.legacy(await photo())
    const failing = new MediaFileStore({
      ...s.files.store,
      delete: async () => {
        throw new Error('The store is not answering.')
      },
    })
    expect(await createPersonPictures(s.h.server.db, failing).sweep()).toMatchObject({
      prepared: 1,
    })
    expect(await s.avatar()).toMatch(PREPARED)
    expect((await s.users.picture(SUPER_USER_KEY))?.left).toEqual([src])
    expect((await s.h.call(src)).status).toBe(404)
    await createPersonPictures(s.h.server.db, s.files).sweep()
    expect(await s.files.holds(src)).toBe(false)
    expect((await s.users.picture(SUPER_USER_KEY))?.left).toEqual([])
  })
})

describe(`a sign-in service's picture (${dialectUnderTest})`, () => {
  test('is used until the person sets or removes theirs, and again if they ask', async () => {
    const s = await site()
    const pictures = createPersonPictures(s.h.server.db, s.files)
    const now = async () => {
      const { avatar, service, own } = (await s.users.picture(SUPER_USER_KEY)) ?? {}
      return { shown: avatar === null ? 'none' : avatar === service ? 'service' : 'own', own }
    }
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(10, 10))
    expect(await now()).toEqual({ shown: 'service', own: false })
    const first = (await s.avatar()) as string

    // The same again changes nothing; a new one is followed.
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(10, 10))
    expect(await s.avatar()).toBe(first)
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(12, 12))
    expect(await s.avatar()).not.toBe(first)
    expect(await s.files.holds(first)).toBe(false)

    await s.upload(await photo())
    expect(await now()).toEqual({ shown: 'own', own: true })
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(14, 14))
    expect(await now()).toEqual({ shown: 'own', own: true })

    await s.h.del(`${V1}/user/current/avatar`)
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(16, 16))
    expect(await now()).toEqual({ shown: 'none', own: true })

    expect((await s.h.post(`${API}/my-picture/service`, {})).status).toBe(204)
    expect(await now()).toEqual({ shown: 'service', own: false })
    // Another service having none takes nothing away; its own having none does.
    await pictures.fromService(SUPER_USER_KEY, 'other', null)
    expect(await now()).toEqual({ shown: 'service', own: false })
    await pictures.fromService(SUPER_USER_KEY, 'fake', null)
    expect(await s.avatar()).toBeNull()
    expect((await s.h.post(`${API}/my-picture/service`, {})).status).toBe(404)
  })

  test('never replaces one set through a server of the release before', async () => {
    const s = await site()
    const pictures = createPersonPictures(s.h.server.db, s.files)
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(10, 10))
    const src = await s.legacy(await photo())
    await pictures.fromService(SUPER_USER_KEY, 'fake', await png(12, 12))
    expect(await s.avatar()).toBe(src)
  })

  test('comes with a sign-in, which goes ahead without it', async () => {
    const fake: FakeOidc = await startFakeOidc('backoffice')
    cleanUps.push(() => fake.stop())
    const server = await bootServer({
      config: {
        mediaDir: folder(),
        backofficeIdentityProviders: [
          oidc({ id: 'fake', name: 'Fake', issuer: fake.issuer, clientId: 'backoffice' }),
        ],
      },
    })
    cleanUps.push(() => server.close())
    const picture = await png(10, 10)
    const real = globalThis.fetch
    let answer = () => new Response(picture)
    const spy = spyOn(globalThis, 'fetch').mockImplementation(((input: string | URL, init) =>
      String(input).startsWith('https://93.184.216.34/')
        ? Promise.resolve(answer())
        : real(input, init)) as typeof fetch)
    cleanUps.push(() => spy.mockRestore())
    const visit = (path: string, init: RequestInit = {}) =>
      server.fetch(new Request(`http://localhost${path}`, { redirect: 'manual', ...init }))
    const base = '/umbraco/management/api/v1/security/back-office/external/fake'
    const signIn = async () => {
      const started = await visit(`${base}?returnUrl=%2F`)
      const cookie = started.headers.get('set-cookie')?.split(';')[0] as string
      const back = await real(started.headers.get('location') as string, { redirect: 'manual' })
      const callback = new URL(back.headers.get('location') as string)
      const done = await visit(`${callback.pathname}${callback.search}`, { headers: { cookie } })
      return [done.status, done.headers.get('location')]
    }
    const users = new UserRepository(server.db)
    const shown = async (wanted: boolean) => {
      for (let n = 0; n < 100; n++) {
        const user = await users.byEmail('ada@example.test')
        if (Boolean(user?.avatar) === wanted) return user?.avatar ?? null
        await Bun.sleep(20)
      }
      throw new Error('The picture never came.')
    }
    fake.as({ sub: 'ada', email: 'ada@example.test', picture: 'https://93.184.216.34/ada.png' })
    expect(await signIn()).toEqual([302, '/'])
    const first = await shown(true)
    expect(first).toMatch(PREPARED)

    answer = () => new Response('', { status: 500 })
    expect(await signIn()).toEqual([302, '/'])
    expect(await shown(true)).toBe(first)

    fake.as({ sub: 'ada', email: 'ada@example.test' })
    expect(await signIn()).toEqual([302, '/'])
    expect(await shown(false)).toBeNull()
  })
})

describe('asking a sign-in service for a picture', () => {
  const generic = oidc({ id: 'x', name: 'X', issuer: 'https://x.example', clientId: 'c' })
  const microsoft = entra({ tenantId: 't', clientId: 'c' })
  const ask = (
    provider: IdentityProvider,
    picture: string | undefined,
    respond: (url: URL, headers: Headers) => Response,
    address = '93.184.216.34',
  ) =>
    servicePicture(
      provider,
      { claims: { picture }, tokens: { access: 'the-token' } },
      {
        lookup: async () => [address],
        fetch: (async (url: URL, init: RequestInit) =>
          respond(new URL(url), new Headers(init.headers))) as unknown as typeof fetch,
      },
    )
  const found = () => new Response('picture')

  test('only over https, and never at a private address', async () => {
    expect(await ask(generic, 'https://p.example/a.png', found)).toEqual(
      new TextEncoder().encode('picture'),
    )
    expect(await ask(generic, undefined, found)).toBeNull()
    await expect(ask(generic, 'http://p.example/a.png', found)).rejects.toThrow('https')
    await expect(ask(generic, 'https://p.example/a.png', found, '10.0.0.1')).rejects.toThrow(
      'private',
    )
    const elsewhere = () =>
      new Response(null, { status: 302, headers: { location: 'http://p.example/b.png' } })
    await expect(ask(generic, 'https://p.example/a.png', elsewhere)).rejects.toThrow('https')
  })

  test('no larger than this site takes, and nothing where it is turned off', async () => {
    const huge = () => new Response(new Uint8Array(6 * 1024 * 1024))
    await expect(ask(generic, 'https://p.example/a.png', huge)).rejects.toThrow('larger')
    expect(await ask({ ...generic, pictures: false }, 'https://p.example/a.png', found)).toBe(
      undefined,
    )
  })

  test('Microsoft is asked through Graph, with the scope it needs', async () => {
    const asked: Array<[string, string | null]> = []
    await ask(microsoft, 'https://ignored.example/a.png', (url, headers) => {
      asked.push([headers.get('host') ?? url.host, headers.get('authorization')])
      return found()
    })
    expect(asked).toEqual([['graph.microsoft.com', 'Bearer the-token']])
    expect(await ask(microsoft, undefined, () => new Response('', { status: 404 }))).toBeNull()
    expect(withPictures(microsoft).oidc.scopes).toContain('User.Read')
    const off = entra({ tenantId: 't', clientId: 'c', pictures: false })
    expect(withPictures(off).oidc.scopes).not.toContain('User.Read')
    expect(withPictures(generic)).toBe(generic)
  })
})

test('where people’s pictures are kept is told from any other file', () => {
  expect(isPersonPicture('/media/people/a.webp')).toBe(true)
  expect(isPersonPicture('People/a.webp')).toBe(true)
  expect(isPersonPicture('/media/ab12cd34/people.webp')).toBe(false)
})
