/**
 * Story 546: the live site's pages and media, read-only, from its working copy. Two real
 * sites: the live site, served over HTTP, with its `published-items` routes; and the working
 * copy, whose `<backoffice>/crombolo/api/live/…` reads them as a person, keeps what that
 * person may browse and marks how each item stands here.
 *
 * The live site runs on SQLite whatever the suite's dialect, as in members-elsewhere.test.ts:
 * two sites cannot share the suite's one Postgres database. The working copy runs on the
 * dialect under test.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, MediaAccessRepository } from '@crombolo/data'
import {
  encodePng,
  PUBLISHED_ITEMS,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
} from '@crombolo/server'
import { createPublishedRoutes } from '../packages/server/src/remote-published.ts'
import { listRoutes } from '../packages/server/src/route-table.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const CLIENT = { id: 'crombolo-back-office-546', secret: 'a-working-copy-secret-546' }
const PLUGIN = `${BACKOFFICE}/crombolo/api`
const WORKSPACES = `${PLUGIN}/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000546'

const PAGE_TS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
const dirs: string[] = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}, 30_000)

type Item = {
  key: string
  name: string
  chain: string[]
  hasChildren: boolean
  published: boolean
  change: { key: string; name: string | null; appliedAt: string } | null
  madeThere?: boolean
  here?: {
    mark: string
    change?: { key: string; name: string | null }
    workspace?: { key: string; name: string }
    link?: string
  }
}
type Level = { total: number; chain: string[]; items: Item[] }

/** One copy of the site, Home made as every copy began. */
async function site(config: Record<string, unknown>) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'live-published-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TS,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (environment: string, path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/${environment}/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const publish = async (key: string) => {
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }
  const page = async (
    name: string,
    options: { key?: string; parent?: string; workspace?: string; title?: string } = {},
  ) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        ...(options.key ? { id: options.key } : {}),
        documentType: { id: typeKey },
        parent: options.parent ? { id: options.parent } : null,
        values: [{ alias: 'title', culture: null, segment: null, value: options.title ?? name }],
        variants: [{ culture: null, segment: null, name }],
      },
      options.workspace,
    )
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (!options.workspace) await publish(key)
    return key
  }
  const edit = async (key: string, title: string, workspace?: string) => {
    const document = (await (
      await send('GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as { values: Array<{ alias: string; value: unknown }> }
    const values = document.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v))
    const saved = await send('PUT', `${V1}/document/${key}`, { ...document, values }, workspace)
    expect(saved.status, await saved.clone().text()).toBe(200)
    if (!workspace) await publish(key)
  }
  const workspace = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return ((await response.json()) as { key: string }).key
  }
  const merge = async (key: string) => {
    const response = await send('POST', `${WORKSPACES}/${key}/publish`, { accept: [] })
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const image = async (name: string, parent: string | null = null) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set(
      'File',
      new File(
        [
          encodePng({
            width: 4,
            height: 4,
            data: new Uint8Array(64).fill(200),
          }) as Uint8Array<ArrayBuffer>,
        ],
        `${name}.png`,
      ),
    )
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await send('POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
      parent: parent ? { id: parent } : null,
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
        },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const folder = async (name: string) => {
    const made = await send('POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  await page('Home', { key: HOME })
  return { h, send, remote, page, edit, workspace, merge, image, folder }
}

/** The live site and its working copy, the working copy calling it through a front it can age. */
async function sites() {
  const live = await site({
    dialect: 'sqlite',
    sqliteFile: ':memory:',
    apiClient: CLIENT,
    remote: {
      enabled: true,
      environment: 'live',
      protected: false,
      approvals: false,
      maxUploadBytes: 16 * 1024 ** 2,
      access: 'content',
    },
  })
  const front = { older: false, asked: [] as string[] }
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      front.asked.push(`${request.method} ${new URL(request.url).pathname}`)
      const answer = await live.h.server.fetch(request)
      if (!front.older || new URL(request.url).pathname !== REMOTE_DISCOVERY_PATH) return answer
      const found = (await answer.json()) as { capabilities: string[] }
      found.capabilities = found.capabilities.filter((name) => name !== PUBLISHED_ITEMS)
      return Response.json(found)
    },
  })
  served.push(server)
  const copy = await site({
    liveSite: { address: `http://127.0.0.1:${server.port}`, client: CLIENT },
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 16 * 1024 ** 2,
      access: 'all',
    },
  })
  /** This site's newest change (or the one `back` before it), sent to the live site and applied there. */
  const send = async (query = '?publish=true', back = 0) => {
    const changes = (await (await copy.remote('production', 'changes')).json()) as {
      items: Array<{ id: string; key: string; name: string | null }>
    }
    const made = changes.items[back] as { id: string; key: string; name: string | null }
    const taken = await copy.remote('production', `changes/${made.id}/bundle`)
    expect(taken.status).toBe(200)
    const applied = await live.remote('live', `changes${query}`, {
      method: 'PUT',
      body: new Uint8Array(await taken.arrayBuffer()),
      headers: {
        'crombolo-sha256': taken.headers.get('crombolo-sha256') as string,
        'content-type': 'application/gzip',
      },
    })
    expect(applied.status, await applied.clone().text()).toBe(200)
    return { ...made, ...((await applied.json()) as { workspace?: string }) }
  }
  const read = <T>(h: Harness, path: string) => h.json<T>(`${PLUGIN}/live/${path}`)
  return { live, copy, front, send, read }
}

const byName = (items: readonly Item[]) => new Map(items.map((item) => [item.name, item]))

describe(`the live site's published items, read from its working copy (${dialectUnderTest}, story 546)`, () => {
  test('each page is marked by how it stands here: same, newer here, only there, removed here', async () => {
    const { live, copy, front, send, read } = await sites()

    // An earlier release: told apart from a refusal, and Members still answer.
    front.older = true
    const older = await copy.h.call(`${PLUGIN}/live/content`)
    expect(older.status).toBe(409)
    expect(await older.json()).toEqual({
      code: 'needs-newer-release',
      title: 'Live site needs a newer release to show its pages here',
    })
    const olderMedia = await copy.h.call(`${PLUGIN}/live/media`)
    expect(((await olderMedia.json()) as { title: string }).title).toBe(
      'Live site needs a newer release to show its media here',
    )
    expect((await copy.h.json<{ state: string }>(`${PLUGIN}/live-site`)).state).toBe('answering')
    expect((await copy.h.call(`${V1}/filter/member?skip=0&take=10`)).status).toBe(200)
    expect(front.asked.some((asked) => asked.includes('/published'))).toBe(false)
    front.older = false

    // A change made here, sent there: Home edited, About and Gone made.
    const first = await copy.workspace('Spring sale')
    await copy.edit(HOME, 'Spring', first)
    const about = await copy.page('About', { parent: HOME, workspace: first })
    const gone = await copy.page('Gone', { parent: HOME, workspace: first })
    await copy.merge(first)
    const spring = await send()

    // Since: About changed again here, Gone binned here, and a page made only there.
    const second = await copy.workspace('Summer')
    await copy.edit(about, 'About us', second)
    await copy.merge(second)
    expect((await copy.h.put(`${V1}/document/${gone}/move-to-recycle-bin`, {})).status).toBe(200)
    await live.page('Visit', { parent: HOME })

    const top = await read<Level>(copy.h, 'content')
    expect(top.items.map((item) => item.name)).toEqual(['Home'])
    expect(top.items[0]).toMatchObject({
      key: HOME,
      hasChildren: true,
      published: true,
      chain: [],
      change: { key: spring.key },
      here: { mark: 'same', link: `section/content/workspace/document/edit/${HOME}` },
    })

    const below = await read<Level>(copy.h, `content?parent=${HOME}`)
    expect(below.chain).toEqual([HOME])
    expect(below.total).toBe(3)
    const marks = byName(below.items)
    expect(marks.get('About')?.chain).toEqual([HOME])
    expect(marks.get('About')?.here).toMatchObject({
      mark: 'newer-here',
      change: { name: 'Summer' },
      link: `section/content/workspace/document/edit/${about}`,
    })
    expect(marks.get('Gone')?.here).toMatchObject({ mark: 'removed-here' })
    expect(marks.get('Gone')?.here?.link).toBeUndefined()
    expect(marks.get('Visit')?.here).toEqual({ mark: 'only-there' })

    // Paged as asked.
    const paged = await read<Level>(copy.h, `content?parent=${HOME}&take=1&skip=1`)
    expect(paged.items).toHaveLength(1)
    expect(paged.total).toBe(3)

    // A page as published there: its values as text, the change, its history there.
    const shown = await read<{
      values: Array<{ alias: string; label: string; culture: string | null; text: string }>
      change: { key: string }
      history: Array<{ change: { key: string } | null; live: boolean }>
      variants: Array<{ publishedAt: string | null }>
      here: { mark: string }
    }>(copy.h, `content/${about}`)
    expect(shown.values.find((v) => v.alias === 'title')).toEqual({
      alias: 'title',
      label: 'Title',
      culture: null,
      text: 'About',
    })
    expect(shown.change.key).toBe(spring.key)
    expect(shown.history.some((entry) => entry.live && entry.change?.key === spring.key)).toBe(true)
    expect(shown.variants[0]?.publishedAt).toBeString()
    expect(shown.here.mark).toBe('newer-here')

    // A workspace holding Home makes it newer here, naming the workspace.
    const autumn = await copy.workspace('Autumn')
    await copy.edit(HOME, 'Autumn', autumn)
    const held = await read<Level>(copy.h, 'content')
    expect(held.items[0]?.here).toMatchObject({
      mark: 'newer-here',
      workspace: { key: autumn, name: 'Autumn' },
    })

    // Found through the live site's own search.
    const found = await read<{ items: Item[] }>(copy.h, 'content/search?q=visi')
    expect(found.items.map((item) => item.name)).toEqual(['Visit'])
    expect(found.items[0]?.chain).toEqual([HOME])

    // The live site saw who asked, and was asked nothing it could write.
    expect(front.asked.filter((asked) => asked.includes('/published'))).not.toBeEmpty()
    expect(
      front.asked.filter((asked) => asked.includes('/published') && !asked.startsWith('GET')),
    ).toEqual([])
  }, 120_000)

  test('a person with a start node sees only their part of the live tree', async () => {
    const { live, copy, read } = await sites()
    const about = await copy.page('About', { parent: HOME })
    await live.page('About', { key: about, parent: HOME })
    await live.page('Elsewhere', { parent: HOME })
    const made = await copy.h.post(`${V1}/user-group`, {
      name: 'About people',
      alias: 'aboutPeople',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: about },
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    expect(made.status).toBe(201)
    const person = await signInAsGroup(copy.h, 'aboutPeople')
    open.push(person)

    const roots = await read<Level>(person, 'content/roots')
    expect(roots.items.map((item) => item.key)).toEqual([about])
    expect(roots.total).toBe(1)
    expect((await read<Level>(person, 'content')).items).toEqual([])
    const below = await read<Level>(person, `content?parent=${HOME}`)
    expect(below.items.map((item) => item.name)).toEqual(['About'])
    expect(below.total).toBe(1)
    expect((await person.call(`${PLUGIN}/live/content/${HOME}`)).status).toBe(403)
    expect((await person.call(`${PLUGIN}/live/content/${about}`)).status).toBe(200)
    // Without Media, no media.
    expect((await person.call(`${PLUGIN}/live/media`)).status).toBe(403)
    // The administrator's roots are the live site's top.
    expect((await read<Level>(copy.h, 'content/roots')).items.map((item) => item.key)).toEqual([
      HOME,
    ])
  }, 120_000)

  test('media is listed and shown, made there marked, and its file streamed at a width', async () => {
    const { live, copy, read } = await sites()
    const gallery = await live.folder('Gallery')
    const hero = await live.image('hero', gallery)
    const upload = await live.image('upload', gallery)
    await new MediaAccessRepository(live.h.server.db).setCreator(upload, crypto.randomUUID())

    const top = await read<Level>(copy.h, 'media')
    expect(top.items.map((item) => item.name)).toEqual(['Gallery'])
    expect(top.items[0]?.here).toEqual({ mark: 'only-there' })
    const inside = await read<Level>(copy.h, `media?parent=${gallery}`)
    expect(inside.chain).toEqual([gallery])
    const named = byName(inside.items)
    expect(named.get('upload')?.madeThere).toBe(true)
    expect(named.get('hero')?.madeThere).toBe(false)
    expect(named.get('hero')?.chain).toEqual([gallery])

    const madeThere = await read<Level>(copy.h, 'media?made=there')
    expect(madeThere.items.map((item) => item.name)).toEqual(['upload'])
    const byNameFound = await read<Level>(copy.h, 'media?name=her')
    expect(byNameFound.items.map((item) => item.name)).toEqual(['hero'])

    const shown = await read<{
      madeThere: boolean
      file: { name: string; mime: string; bytes: number; url: string; width?: number }
      chain: string[]
    }>(copy.h, `media/${hero}`)
    expect(shown.madeThere).toBe(false)
    expect(shown.chain).toEqual([gallery])
    expect(shown.file).toMatchObject({ name: 'hero.png', mime: 'image/png' })
    expect(shown.file.url).toContain('/media/')

    const whole = await copy.h.call(`${PLUGIN}/live/media/${hero}/file`)
    expect(whole.status).toBe(200)
    expect(whole.headers.get('content-type')).toBe('image/png')
    expect(whole.headers.get('cache-control')).toBe('private, no-store')
    const original = new Uint8Array(await whole.arrayBuffer())
    expect(original.byteLength).toBeGreaterThan(0)
    const small = await copy.h.call(`${PLUGIN}/live/media/${hero}/file?width=2`)
    expect(small.status).toBe(200)
    expect(small.headers.get('content-type')).toStartWith('image/')

    // A person without Media sees none of it, the file included.
    const writer = await signInAsGroup(copy.h, 'writer')
    open.push(writer)
    expect((await writer.call(`${PLUGIN}/live/media/${hero}/file`)).status).toBe(403)
  }, 120_000)

  test('nothing on either side writes: every route is a read, anything else is 405', async () => {
    const { live, copy } = await sites()
    const here = listRoutes(copy.h.server.pluginApiRoutes, 'api').filter((route) =>
      route.path.startsWith('api/live/'),
    )
    expect(here.length).toBeGreaterThan(0)
    // Story 548's Add to Library is the one write, and it writes this site, not the live one.
    expect(
      here
        .filter((route) => route.method !== 'GET' && route.method !== '*')
        .map((route) => `${route.method} ${route.path}`),
    ).toEqual(['POST api/live/received/:id/library'])
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      for (const path of ['content', `content/${HOME}`, 'media', `media/${HOME}/file`])
        expect(
          (await copy.h.call(`${PLUGIN}/live/${path}`, { method })).status,
          `${method} ${path}`,
        ).toBe(405)

    const there = listRoutes(live.h.server.remoteRoutes, 'remote').filter((route) =>
      route.path.includes('/published/'),
    )
    expect(there.length).toBe(7)
    expect(there.every((route) => route.method === 'GET')).toBe(true)
    for (const method of ['POST', 'PUT', 'DELETE'])
      expect((await live.remote('live', 'published/content', { method })).status, method).toBe(405)
  }, 120_000)
})

describe(`a release of several changes, staged on a locked live site (${dialectUnderTest}, story 560)`, () => {
  test('each item it carried is the same from the working copy, and one changed since is newer here', async () => {
    const { live, copy, send, read } = await sites()
    Object.assign(live.h.server.config, { contentEditing: 'locked' })
    const one = await copy.workspace('One')
    const first = await copy.page('First', { parent: HOME, workspace: one })
    await copy.merge(one)
    const two = await copy.workspace('Two')
    await copy.page('Second', { parent: HOME, workspace: two })
    await copy.merge(two)

    const staged = await send('?stage=true', 1)
    expect(staged.workspace).toBeDefined()
    await send(`?stage=true&into=${staged.workspace}`)
    const merged = await live.h.post(`${PLUGIN}/workspaces/${staged.workspace}/publish`, {
      accept: [],
    })
    expect(merged.status, await merged.clone().text()).toBe(200)

    const marks = byName((await read<Level>(copy.h, `content?parent=${HOME}`)).items)
    expect(marks.get('First')?.here?.mark).toBe('same')
    expect(marks.get('Second')?.here?.mark).toBe('same')

    const three = await copy.workspace('Three')
    await copy.edit(first, 'First again', three)
    await copy.merge(three)
    const again = byName((await read<Level>(copy.h, `content?parent=${HOME}`)).items)
    expect(again.get('First')?.here).toMatchObject({
      mark: 'newer-here',
      change: { name: 'Three' },
    })
    expect(again.get('Second')?.here?.mark).toBe('same')
  }, 120_000)
})

describe(`the live site's published-items routes (${dialectUnderTest}, story 546)`, () => {
  test('need a person with the section, never CI; unknown keys are not found', async () => {
    const live = await site({
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    })
    const discovery = (await (
      await live.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain(PUBLISHED_ITEMS)

    const listed = await live.remote('live', 'published/content?take=500')
    expect(listed.status).toBe(200)
    expect(((await listed.json()) as Level).items.map((item) => item.key)).toEqual([HOME])
    expect((await live.remote('live', `published/content/${crypto.randomUUID()}`)).status).toBe(404)
    expect((await live.remote('live', 'published/content?parent=nonsense')).status).toBe(404)

    const writer = await signInAsGroup(live.h, 'writer')
    open.push(writer)
    const asWriter = (path: string) =>
      live.h.server.fetch(
        new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
          headers: { cookie: writer.cookie() },
        }),
      )
    expect((await asWriter('published/content')).status).toBe(200)
    expect((await asWriter('published/media')).status).toBe(403)

    const routes = createPublishedRoutes({
      db: live.h.server.db,
      store: () => Promise.reject(new Error('unused')),
      problem: (status, body) => Response.json(body, { status }),
    })
    const ci = { ci: { rule: 'r', claims: {} }, allowedSections: ['Umb.Section.Content'] }
    const url = new URL(`${ORIGIN}/x`)
    const request = new Request(url)
    const answered = await routes.routes.handle(request, 'published/content', {
      request,
      url,
      principal: ci as unknown as Principal,
    })
    expect(answered?.status).toBe(403)
    expect(((await answered?.json()) as { code: string })?.code).toBe('ci-cannot-read-pages')
  }, 60_000)
})
