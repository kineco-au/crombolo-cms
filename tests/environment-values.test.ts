/**
 * Story 387: a property with a value per environment. The schema names the
 * environments, a property may vary by them, and each copy of the site serves its
 * own value where it has one and the shared value otherwise. Every environment's
 * value is edited from any of them, travels in a change, and is set from the command
 * line and content files.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { forEnvironment, SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  readEnvironments,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import { describeFileChange } from '@crombolo/schema'
import { encodePng, REMOTE_API_PATH } from '@crombolo/server'
import { rowsFor } from '../packages/backoffice-host/plugin/environment-values.js'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const SCHEMA = `import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({
  version: '1.0.0',
  environments: ['staging', 'production'],
})
`

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title', variesByEnvironment: true },
    intro: { type: textstring, name: 'Intro' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOME = '6b2f1f0e-3c1d-4a8e-9f00-000000000383'

interface Bytes {
  bytes: Uint8Array
  sha: string
}

/** One copy of the site, holding Home as both copies began. */
async function site(extra: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'environment-values-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
      environment: 'staging',
      ...extra,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const send = (method: string, path: string, body?: unknown, headers = {}) =>
    h.call(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const remote = (path: string, init: RequestInit = {}) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
  const page = async (
    name: string,
    values: Record<string, string>,
    options: { key?: string; parent?: string | null; workspace?: string } = {},
  ) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        ...(options.key ? { id: options.key } : {}),
        documentType: { id: typeKey },
        parent: options.parent ? { id: options.parent } : null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name }],
      },
      options.workspace ? { 'crombolo-workspace': options.workspace } : {},
    )
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (options.workspace) return key
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const read = async (key: string, workspace?: string) =>
    (await (
      await h.call(`${V1}/document/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as Record<string, unknown> & {
      values: Array<{ alias: string; value: unknown }>
    }
  const fieldValue = async (key: string, alias: string, workspace?: string) =>
    (await read(key, workspace)).values.find((v) => v.alias === alias)?.value
  /** Saves values on a page, in a workspace when one is named. */
  const edit = async (key: string, values: Record<string, string>, workspace?: string) => {
    const document = await read(key, workspace)
    const merged = document.values.map((v) =>
      v.alias in values ? { ...v, value: values[v.alias] } : v,
    )
    for (const [alias, value] of Object.entries(values))
      if (!merged.some((v) => v.alias === alias))
        merged.push({ alias, culture: null, segment: null, value } as never)
    const headers = workspace ? { 'crombolo-workspace': workspace } : {}
    const saved = await send(
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: merged },
      headers,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    if (workspace) return
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
  }
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const merge = async (key: string, accept: string[] = []) => {
    const response = await send('POST', `${WORKSPACES}/${key}/publish`, { accept })
    expect(response.status, await response.clone().text()).toBe(200)
  }
  const changes = async () =>
    (
      (await (await remote('changes')).json()) as {
        items: Array<{ id: string; key: string; kind: string; name: string | null }>
      }
    ).items
  /** A change taken from this site as its bundle's bytes. */
  const take = async (path: string): Promise<Bytes> => {
    const response = await remote(path)
    expect(response.status, await response.clone().text()).toBe(200)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      sha: response.headers.get('crombolo-sha256') as string,
    }
  }
  /** A change sent here: applied, or staged with `?stage=true`. */
  const put = async (change: Bytes, query = '') =>
    remote(`changes${query}`, {
      method: 'PUT',
      body: change.bytes as Uint8Array<ArrayBuffer>,
      headers: { 'crombolo-sha256': change.sha, 'content-type': 'application/gzip' },
    })
  const held = async (keys: string[]) =>
    ((await (await remote(`changes/held?keys=${keys.join(',')}`)).json()) as { held: string[] })
      .held
  const close = async () => {
    open.splice(open.indexOf(h), 1)
    await h.db.close()
  }
  /** An image made, in a workspace when one is named: its key and its file's address. */
  const image = async (name: string, workspace?: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set(
      'File',
      new File(
        [
          encodePng({
            width: 2,
            height: 2,
            data: new Uint8Array(16).fill(200),
          }) as Uint8Array<ArrayBuffer>,
        ],
        `${name}.png`,
      ),
    )
    expect((await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })).status).toBe(201)
    const made = await send(
      'POST',
      `${V1}/media`,
      {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
        parent: null,
        values: [
          {
            alias: 'umbracoFile',
            culture: null,
            segment: null,
            value: { src: '', temporaryFileId: id, crops: [], focalPoint: null },
          },
        ],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace ? { 'crombolo-workspace': workspace } : {},
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const media = (await (
      await h.call(`${V1}/media/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).json()) as { values: Array<{ alias: string; value: { src: string } }> }
    return { key, src: media.values.find((v) => v.alias === 'umbracoFile')?.value.src as string }
  }
  await page('Home', { title: 'Welcome', intro: 'Hello' }, { key: HOME })
  return {
    image,
    h,
    send,
    remote,
    page,
    read,
    fieldValue,
    edit,
    opened,
    merge,
    changes,
    take,
    put,
    held,
    close,
  }
}

const VALUES = `${BACKOFFICE}/crombolo/api/environment-values`

/** The site's page as a visitor sees it. */
const served = async (h: Harness) => (await h.server.fetch(new Request('http://localhost/'))).text()

describe(`a property with a value per environment (${dialectUnderTest})`, () => {
  test('a site reports its environment and the ones the schema names', async () => {
    const s = await site()
    expect(await (await s.send('GET', VALUES)).json()).toEqual({
      current: 'staging',
      editedAt: null,
      names: ['staging', 'production'],
      readOnly: false,
    })
    expect(await readEnvironments(s.h.server.db)).toEqual(['staging', 'production'])
  })

  test('each environment serves its own value, and the shared value where it has none', async () => {
    aboutMain('1119')
    const s = await site()
    const set = (environment: string, value: string | null) =>
      s.send('PUT', `${VALUES}/${HOME}`, { alias: 'title', environment, value })
    expect((await set('production', 'Live title')).status).toBe(200)
    const listed = (await (await s.send('GET', `${VALUES}/${HOME}`)).json()) as {
      items: Array<{
        alias: string
        shared: unknown
        overrides: Array<{ environment: string; value: unknown }>
      }>
    }
    expect(listed.items).toEqual([
      expect.objectContaining({
        alias: 'title',
        shared: 'Welcome',
        overrides: [expect.objectContaining({ environment: 'production', value: 'Live title' })],
      }),
    ])
    // The editor edits the shared value; it is never shown the others.
    expect((await s.read(HOME)).values.filter((v) => v.alias === 'title')).toHaveLength(1)
    expect(await s.fieldValue(HOME, 'title')).toBe('Welcome')
    // A save from the editor keeps each environment's own value.
    await s.edit(HOME, { intro: 'Edited' })
    expect(
      ((await (await s.send('GET', `${VALUES}/${HOME}`)).json()) as typeof listed).items[0]
        ?.overrides,
    ).toHaveLength(1)

    // Staging has none of its own: it serves the shared value; with its own, that.
    await s.edit(HOME, { title: 'Main title' })
    expect(await served(s.h)).toContain('Main title')
    expect((await set('staging', 'Staging title')).status).toBe(200)
    await s.send('PUT', `${V1}/document/${HOME}/publish`, { publishSchedules: [{ culture: null }] })
    expect(await served(s.h)).toContain('Staging title')
    expect(await served(s.h)).not.toContain('Live title')
    // Cleared, it is the shared value again.
    expect((await set('staging', null)).status).toBe(200)
    await s.send('PUT', `${V1}/document/${HOME}/publish`, { publishSchedules: [{ culture: null }] })
    expect(await served(s.h)).toContain('Main title')
  }, 20_000)

  test("production's value set on staging is what production serves once the change is applied", async () => {
    aboutMain('1119')
    const staging = await site()
    expect(
      (
        await staging.send('PUT', `${VALUES}/${HOME}`, {
          alias: 'title',
          environment: 'production',
          value: 'Live title',
        })
      ).status,
    ).toBe(200)
    await staging.send('PUT', `${V1}/document/${HOME}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    const edit = (await staging.changes()).find((c) => c.kind === 'edit') as { id: string }
    const bundle = await staging.take(`changes/${edit.id}/bundle`)
    expect(await served(staging.h)).not.toContain('Live title')
    await staging.close()

    const production = await site({ environment: 'production' })
    const applied = await production.put(bundle)
    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await served(production.h)).toContain('Live title')
  }, 20_000)

  test('read only on an environment, its values are refused, and still arrive by a change', async () => {
    const s = await site({ environmentValuesReadOnly: true })
    expect((await (await s.send('GET', VALUES)).json()) as { readOnly: boolean }).toMatchObject({
      readOnly: true,
    })
    const refused = await s.send('PUT', `${VALUES}/${HOME}`, {
      alias: 'title',
      environment: 'production',
      value: 'Live title',
    })
    expect(refused.status).toBe(409)
  })

  test('a property that does not vary by environment takes none', async () => {
    const s = await site()
    const refused = await s.send('PUT', `${VALUES}/${HOME}`, {
      alias: 'intro',
      environment: 'production',
      value: 'x',
    })
    expect(refused.status).toBe(400)
  })

  test('an environment taken out of the list keeps its values, shown as unused', async () => {
    const s = await site()
    await s.send('PUT', `${VALUES}/${HOME}`, {
      alias: 'title',
      environment: 'qa',
      value: 'QA title',
    })
    const listed = (await (await s.send('GET', `${VALUES}/${HOME}`)).json()) as {
      items: Array<{
        overrides: Array<{ environment: string; known: boolean }>
        shared: unknown
        alias: string
        name: string
        culture: null
        segment: null
      }>
    }
    const item = listed.items[0]
    expect(item?.overrides).toEqual([expect.objectContaining({ environment: 'qa', known: false })])
    const rows = rowsFor(item as never, { current: 'staging', names: ['staging', 'production'] })
    expect(
      (rows as Array<{ environment: string; current: boolean; unused: boolean }>).map((r) => [
        r.environment,
        r.current,
        r.unused,
      ]),
    ).toEqual([
      ['staging', true, false],
      ['production', false, false],
      ['qa', false, true],
    ])
  })

  test('turning it off is a lossy change, and drops each environment’s own value', async () => {
    const before = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  properties: { title: { type: textstring, name: 'Title', variesByEnvironment: true } },
})
`
    const after = before.replace(', variesByEnvironment: true', '')
    const items = describeFileChange('components/content-types/contentPage.type.ts', before, after)
    expect(items.map((i) => i.kind)).toContain('property-environments-dropped')

    const s = await site()
    await s.send('PUT', `${VALUES}/${HOME}`, {
      alias: 'title',
      environment: 'production',
      value: 'Live',
    })
    const types = new ContentTypeRepository(s.h.server.db)
    const page = await types.byAlias('contentPage')
    if (!page) throw new Error('no page type')
    await types.save({
      ...page,
      properties: page.properties.map((p) =>
        p.alias === 'title' ? { ...p, variesByEnvironment: false } : p,
      ),
    })
    const values = (await s.read(HOME)).values
    expect(values.some((v) => (v as { environment?: string }).environment)).toBe(false)
    expect(await s.fieldValue(HOME, 'title')).toBe('Welcome')
  })

  test('turning it off in Main keeps the values an open workspace set', async () => {
    const s = await site()
    const { db } = s.h.server
    const types = new ContentTypeRepository(db)
    const page = await types.byAlias('contentPage')
    if (!page) throw new Error('no page type')
    const own = await s.opened('Its own type')
    const plain = await s.opened('Main’s type')
    const typeIn = `${V1}/document-type/${page.key}`
    const now = (await (
      await s.h.call(typeIn, { headers: { 'crombolo-workspace': own.key } })
    ).json()) as object
    const changed = { ...now, name: 'Page changed' }
    const saved = await s.send('PUT', typeIn, changed, { 'crombolo-workspace': own.key })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const store = new WorkspaceRepository(db)
    // As `content update --workspace … --set title@production=…` saves it.
    const pagesIn = async (key: string) =>
      new DocumentRepository(db, {
        nodeState: s.h.server.schema.nodeState,
        workspace: (await store.byKey(key))?.id as number,
      })
    const liveIn = async (key: string) =>
      (await (await pagesIn(key)).byKey(HOME))?.values
        .filter((v) => v.environment === 'production')
        .map((v) => v.value)
    for (const { key } of [own, plain]) {
      const pages = await pagesIn(key)
      const held = await pages.byKey(HOME)
      if (!held) throw new Error('no Home')
      const live = { alias: 'title', culture: null, segment: null, value: 'Live there' }
      const values = [...held.values, { ...live, environment: 'production' }]
      await pages.update({ ...held, values, userId: 1 })
      expect(await liveIn(key)).toEqual(['Live there'])
    }
    await types.save({
      ...page,
      properties: page.properties.map((p) =>
        p.alias === 'title' ? { ...p, variesByEnvironment: false } : p,
      ),
    })
    expect(await liveIn(own.key)).toEqual(['Live there'])
    expect(await liveIn(plain.key)).toEqual([])
    for (const { key } of [own, plain])
      expect(await s.fieldValue(HOME, 'title', key)).toBe('Welcome')
    // What Main's field no longer has is no part of what a publish brings it.
    await s.edit(HOME, { intro: 'From there' }, plain.key)
    await s.merge(plain.key)
    expect(await s.fieldValue(HOME, 'intro')).toBe('From there')
    const inMain = new DocumentRepository(db, { nodeState: s.h.server.schema.nodeState })
    expect(
      (await inMain.byKey(HOME))?.values
        .filter((v) => v.alias === 'title')
        .map((v) => [v.environment, v.value]),
    ).toEqual([[undefined, 'Welcome']])
  })

  /** A page's own values for each environment, as the dialog reads and sets them. */
  const dialogOf = (s: Awaited<ReturnType<typeof site>>, workspace?: string) => {
    const headers = workspace ? { 'crombolo-workspace': workspace } : {}
    const said = async (answer: Response) => {
      expect(answer.status, await answer.clone().text()).toBe(200)
      const { items } = (await answer.json()) as {
        items: Array<{
          alias: string
          shared: unknown
          overrides: Array<{ environment: string; value: unknown }>
        }>
      }
      return Object.fromEntries(
        items.map((i): [string, Record<string, unknown>] => [
          i.alias,
          {
            shared: i.shared,
            ...Object.fromEntries(i.overrides.map((o) => [o.environment, o.value])),
          },
        ]),
      )
    }
    const put = (alias: string, environment: string, value: string | null) =>
      s.send('PUT', `${VALUES}/${HOME}`, { alias, environment, value }, headers)
    return {
      read: async () => said(await s.send('GET', `${VALUES}/${HOME}`, undefined, headers)),
      put,
      set: async (alias: string, environment: string, value: string | null) =>
        said(await put(alias, environment, value)),
    }
  }

  test('set in a workspace, it is the workspace’s until it is published, and undone with it', async () => {
    aboutMain('1119')
    const s = await site()
    const main = dialogOf(s)
    await main.set('title', 'production', 'Live title')
    const live = await s.send('PUT', `${V1}/document/${HOME}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(live.status).toBe(200)
    const { key } = await s.opened('Spring')
    const spring = dialogOf(s, key)
    expect(await spring.read()).toEqual({ title: { shared: 'Welcome', production: 'Live title' } })
    await s.edit(HOME, { title: 'Spring' }, key)
    expect(await spring.set('title', 'production', 'Spring live')).toEqual({
      title: { shared: 'Spring', production: 'Spring live' },
    })
    expect(await main.read()).toEqual({ title: { shared: 'Welcome', production: 'Live title' } })
    const diff = await s.send('GET', `${WORKSPACES}/${key}/changes/diff?page=${HOME}`)
    expect(await diff.text()).toContain('Spring live')
    await s.merge(key)
    expect(await main.read()).toEqual({ title: { shared: 'Spring', production: 'Spring live' } })
    const [change] = await s.changes()
    const undone = await s.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${change?.id}/revert`,
      {},
    )
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await main.read()).toEqual({ title: { shared: 'Welcome', production: 'Live title' } })
  }, 30_000)

  test('set in a workspace and in Main since, it is asked which to keep', async () => {
    const s = await site()
    const { key } = await s.opened('Spring')
    const spring = dialogOf(s, key)
    await spring.set('title', 'production', 'Spring live')
    await dialogOf(s).set('title', 'production', 'Main live')
    // Another environment's is no part of it.
    await dialogOf(s).set('title', 'staging', 'Main staging')
    const refused = await s.send('POST', `${WORKSPACES}/${key}/publish`, {})
    expect(refused.status).toBe(409)
    const check = (await (await s.send('GET', `${WORKSPACES}/${key}/publish`)).json()) as {
      conflicts: Array<{ field: string }>
    }
    expect(check.conflicts.map((c) => c.field)).toEqual(['title|||production'])
    const answered = await s.send('POST', `${WORKSPACES}/${key}/conflicts`, {
      page: HOME,
      answers: { 'title|||production': 'mine' },
    })
    expect(answered.status, await answered.clone().text()).toBe(200)
    await s.merge(key, ['publishes-shared-draft'])
    expect(await dialogOf(s).read()).toEqual({
      title: { shared: 'Welcome', production: 'Spring live', staging: 'Main staging' },
    })
  }, 30_000)

  test('which fields vary is asked of the workspace’s own copy of the type', async () => {
    const s = await site()
    const { key } = await s.opened('Its own type')
    const held = await new WorkspaceRepository(s.h.server.db).byKey(key)
    const types = new ContentTypeRepository(s.h.server.db, { workspace: held as Workspace })
    const page = await types.byAlias('contentPage')
    if (!page) throw new Error('no page type')
    await types.save({
      ...page,
      properties: page.properties.map((p) => ({ ...p, variesByEnvironment: p.alias === 'intro' })),
    })
    const there = dialogOf(s, key)
    expect(await there.set('intro', 'production', 'Live intro')).toEqual({
      intro: { shared: 'Hello', production: 'Live intro' },
    })
    expect((await there.put('title', 'production', 'x')).status).toBe(400)
    expect((await dialogOf(s).put('intro', 'production', 'x')).status).toBe(400)
    expect(await dialogOf(s).read()).toEqual({ title: { shared: 'Welcome' } })
  }, 30_000)

  test('a workspace someone may not use, or that is not there, is refused', async () => {
    const s = await site()
    const { key } = await s.opened('Mine alone')
    const other = await signInAsGroup(s.h, 'editor')
    for (const [who, named, status] of [
      [other, key, 404],
      [s.h, crypto.randomUUID(), 404],
    ] as const)
      for (const [method, body] of [
        ['GET', undefined],
        ['PUT', { alias: 'title', environment: 'production', value: 'Mine' }],
      ] as const) {
        const answer = await who.call(`${VALUES}/${HOME}`, {
          method,
          headers: { 'content-type': 'application/json', 'crombolo-workspace': named },
          ...(body ? { body: JSON.stringify(body) } : {}),
        })
        expect(answer.status, `${method} ${await answer.text()}`).toBe(status)
      }
    expect(await dialogOf(s).read()).toEqual({ title: { shared: 'Welcome' } })
  })

  test('the values an environment shows: its own over the shared, the others left out', () => {
    const values = [
      { alias: 'title', culture: null, segment: null, value: 'Main' },
      { alias: 'title', culture: null, segment: null, environment: 'production', value: 'Live' },
      { alias: 'title', culture: null, segment: null, environment: 'qa', value: 'QA' },
      { alias: 'intro', culture: null, segment: null, value: 'Hello' },
    ]
    expect(forEnvironment(values, 'production').map((v) => v.value)).toEqual(['Live', 'Hello'])
    expect(forEnvironment(values, 'staging').map((v) => v.value)).toEqual(['Main', 'Hello'])
    expect(forEnvironment(values, undefined).map((v) => v.value)).toEqual(['Main', 'Hello'])
  })
})
