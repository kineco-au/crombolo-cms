/**
 * Story 677: one item a workspace changed, page or file, put back as Main has it with
 * `DELETE /{key}/changes`; one it made goes from it. Its conflict and its mark go with it,
 * it is refused while the workspace is read only and to anyone who could not change the
 * item, a type its pages still use is kept, and the audit log says who put what back.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_FILE = 'components/content-types/contentPage.type.ts'
const TEMPLATE = 'components/content-types/contentPage.tsx'
const STYLESHEET = 'stylesheets/site.css'

type TypeModel = { properties: Array<Record<string, unknown>> } & Record<string, unknown>

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-undo-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    [PAGE_FILE]: PAGE_TYPE,
    [TEMPLATE]: 'export default () => <main />\n',
    [STYLESHEET]: 'body { color: black; }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'stylesheets'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const as = (who: Harness) => (method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const send = as(h)
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    const made = (await response.json()) as { key: string }
    const id = (await new WorkspaceRepository(db).byKey(made.key))?.id as number
    return { key: made.key, id }
  }
  const readType = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document-type/${key}`, undefined, workspace)
    return response.status === 200 ? ((await response.json()) as TypeModel) : undefined
  }
  const page = async (name: string, title: string, workspace?: string, type = typeKey) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: type },
        parent: null,
        values: title ? [{ alias: 'title', culture: null, segment: null, value: title }] : [],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const retitle = async (key: string, title: string, workspace?: string) => {
    const document = (await (
      await send('GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as Record<string, unknown>
    const put = await send(
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: [{ alias: 'title', culture: null, segment: null, value: title }] },
      workspace,
    )
    expect(put.status, await put.clone().text()).toBe(200)
  }
  const titleOf = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    if (response.status !== 200) return undefined
    const body = (await response.json()) as { values: Array<{ alias: string; value: unknown }> }
    return body.values.find((v) => v.alias === 'title')?.value
  }
  const undo = (workspace: string, item: { page: string } | { path: string }, who = h) =>
    as(who)('DELETE', `${WORKSPACES}/${workspace}/changes`, item)
  const changes = async (workspace: string) =>
    (
      (await (await send('GET', `${WORKSPACES}/${workspace}/changes`)).json()) as {
        items: Array<{ key: string; kind: string; where: string[] }>
      }
    ).items
  const files = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/files`)).json()) as {
      changes: Array<{ path: string; name: string; where: string; added: boolean }>
      conflicts: Array<{ path: string }>
    }
  const marks = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/marks`)).json()) as {
      items: Record<string, string>
      undo: Record<string, { page?: string; path?: string; name: string }>
    }
  const store = new WorkspaceFileRepository(db)
  return {
    h,
    db,
    root,
    typeKey,
    send,
    as,
    opened,
    readType,
    page,
    retitle,
    titleOf,
    undo,
    changes,
    files,
    marks,
    store,
  }
}

describe(`a page put back as Main has it (${dialectUnderTest})`, () => {
  test('a changed page reads Main’s again, by key or by path, and is no longer marked', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    expect(await s.titleOf(home, sale.key)).toBe('Spring sale')
    expect((await s.marks(sale.key)).undo[home]).toEqual({ page: home, name: 'Home' })

    const undone = await s.undo(sale.key, { page: '/Home' })
    expect(undone.status, await undone.clone().text()).toBe(200)
    expect(await undone.json()).toEqual({ undone: { page: home, name: 'Home' } })
    expect(await s.titleOf(home, sale.key)).toBe('Welcome')
    expect(await s.changes(sale.key)).toEqual([])
    expect((await s.marks(sale.key)).items[home]).toBeUndefined()

    await s.retitle(home, 'Again', sale.key)
    expect((await s.undo(sale.key, { page: home })).status).toBe(200)
    expect(await s.titleOf(home, sale.key)).toBe('Welcome')
    // Not changed now: nothing to put back.
    expect((await s.undo(sale.key, { page: home })).status).toBe(404)
  })

  test('a page made in the workspace goes from it; Main never had it', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const offers = await s.page('Offers', 'Offers', sale.key)
    const listed = await s.changes(sale.key)
    expect(listed).toEqual([expect.objectContaining({ key: offers, kind: 'made', where: [] })])

    expect((await s.undo(sale.key, { page: offers })).status).toBe(200)
    expect(await s.changes(sale.key)).toEqual([])
    expect(await s.titleOf(offers, sale.key)).toBeUndefined()
    expect(await s.titleOf(home, sale.key)).toBe('Welcome')
    const left = await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', offers)
      .execute()
    expect(left).toEqual([])
  })

  test('the old route still drops a page’s change, answering 204', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    expect((await s.send('DELETE', `${WORKSPACES}/${sale.key}/changes/${home}`)).status).toBe(204)
    expect(await s.titleOf(home, sale.key)).toBe('Welcome')
  })
})

describe(`a file put back as Main has it (${dialectUnderTest})`, () => {
  test('a type changed in the workspace takes Main’s definition again', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    const saved = await s.send(
      'PUT',
      `${V1}/document-type/${s.typeKey}`,
      { ...own, name: 'Sale page' },
      sale.key,
    )
    expect(saved.status).toBe(200)
    expect((await s.files(sale.key)).changes).toEqual([
      expect.objectContaining({ path: PAGE_FILE, name: 'Sale page', where: 'Types' }),
    ])

    const undone = await s.undo(sale.key, { path: PAGE_FILE })
    expect(undone.status, await undone.clone().text()).toBe(200)
    // Named as the workspace had it, as it was asked about.
    expect(await undone.json()).toEqual({ undone: { path: PAGE_FILE, name: 'Sale page' } })
    expect((await s.readType(s.typeKey, sale.key))?.name).toBe('Page')
    expect((await s.files(sale.key)).changes).toEqual([])
  })

  test('a template and a stylesheet changed, and a file made there, are put back', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, TEMPLATE, 'export default () => <main>Sale</main>\n', 'none')
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')
    await s.store.write(sale.id, 'stylesheets/seasonal.css', 'h1 { color: green; }\n', 'none')
    const listed = (await s.files(sale.key)).changes
    expect(listed.map((c) => [c.path, c.where, c.added])).toEqual([
      [TEMPLATE, 'Templates', false],
      ['stylesheets/seasonal.css', 'Stylesheets', true],
      [STYLESHEET, 'Stylesheets', false],
    ])
    const marked = await s.marks(sale.key)
    expect(marked.undo['/seasonal.css']).toEqual({
      path: 'stylesheets/seasonal.css',
      name: 'seasonal.css',
    })

    for (const path of [TEMPLATE, STYLESHEET, 'stylesheets/seasonal.css'])
      expect((await s.undo(sale.key, { path })).status).toBe(200)
    expect((await s.files(sale.key)).changes).toEqual([])
    const now = await s.store.files(sale.id)
    expect(now.get(TEMPLATE)).toBe('export default () => <main />\n')
    expect(now.get(STYLESHEET)).toBe('body { color: black; }\n')
    expect(now.has('stylesheets/seasonal.css')).toBe(false)
    expect((await s.marks(sale.key)).items).toEqual({})
  })

  test('a file removed in the workspace is there again', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, STYLESHEET, null, 'breaking')
    expect((await s.files(sale.key)).changes).toEqual([
      expect.objectContaining({ path: STYLESHEET, removed: true }),
    ])
    expect((await s.undo(sale.key, { path: STYLESHEET })).status).toBe(200)
    expect((await s.store.files(sale.id)).get(STYLESHEET)).toBe('body { color: black; }\n')
  })

  test('a file in conflict with Main is put back, and the conflict is cleared', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...own, name: 'Sale page' }, sale.key)
    const shared = (await s.readType(s.typeKey)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...shared, name: 'Plain page' })
    expect((await s.files(sale.key)).conflicts.map((c) => c.path)).toEqual([PAGE_FILE])
    const raised = () =>
      s.db.q
        .selectFrom('workspace_conflict_raised')
        .select('item')
        .where('workspace_id', '=', sale.id)
        .execute()
    expect((await raised()).length).toBeGreaterThan(0)

    expect((await s.undo(sale.key, { path: PAGE_FILE })).status).toBe(200)
    expect((await s.files(sale.key)).conflicts).toEqual([])
    expect(await raised()).toEqual([])
    expect((await s.readType(s.typeKey, sale.key))?.name).toBe('Plain page')
    expect((await s.send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
  })
})

describe(`putting back refused (${dialectUnderTest})`, () => {
  test('a type made in the workspace that its pages still use is kept, naming them', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    const article = crypto.randomUUID()
    const made = await s.send(
      'POST',
      `${V1}/document-type`,
      { ...own, id: article, alias: 'article', name: 'Article', properties: [], containers: [] },
      sale.key,
    )
    expect(made.status).toBe(201)
    await s.page('News', '', sale.key, article)
    await s.page('Events', '', sale.key, article)

    const refused = await s.undo(sale.key, { path: 'components/content-types/article.type.ts' })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({
      message: "Article is used by News and Events, so its changes can't be undone.",
    })
    expect(await s.readType(article, sale.key)).toBeDefined()
  })

  test('while the workspace is staged, or merged, nothing is put back', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    await new WorkspaceRepository(s.db).setStaged(sale.id, [], true)
    const staged = await s.undo(sale.key, { page: home })
    expect(staged.status).toBe(409)
    expect(((await staged.json()) as { message: string }).message).toContain('staged change')
    await new WorkspaceRepository(s.db).setStaged(sale.id, null, false)
    expect((await s.send('POST', `${WORKSPACES}/${sale.key}/publish`, {})).status).toBe(200)
    expect((await s.undo(sale.key, { page: home })).status).toBe(409)
  })

  test('someone not in it, without a right to the page, or to the types, is refused', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...own, name: 'Sale page' }, sale.key)
    const writer = await signInAsGroup(s.h, 'writer')
    // Not in it: there is no such workspace for them.
    expect((await s.undo(sale.key, { page: home }, writer)).status).toBe(404)

    const groups = new UserGroupRepository(s.db)
    const group = await groups.byAlias('writer')
    if (!group) throw new Error('no writer group')
    expect(
      (await s.send('POST', `${WORKSPACES}/${sale.key}/groups`, { groupKey: group.key })).status,
    ).toBeLessThan(300)
    const types = await s.undo(sale.key, { path: PAGE_FILE }, writer)
    expect(types.status).toBe(403)
    expect(((await types.json()) as { message: string }).message).toContain('types')

    await groups.save({
      ...group,
      permissions: group.permissions.filter((p) => p !== DocumentPermissions.Update),
    })
    const pageRefused = await s.undo(sale.key, { page: home }, writer)
    expect(pageRefused.status).toBe(403)
    expect(((await pageRefused.json()) as { message: string }).message).toBe(
      'You may not change the page "Home".',
    )
    expect(await s.titleOf(home, sale.key)).toBe('Spring sale')
  })

  test('a code file is kept while the site’s code is locked', async () => {
    const s = await site({ code: 'locked' })
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')
    const refused = await s.undo(sale.key, { path: STYLESHEET })
    expect(refused.status).toBe(409)
    expect((await s.store.files(sale.id)).get(STYLESHEET)).toBe('body { color: red; }\n')
  })

  test('naming nothing, or something it has not changed, is refused', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    expect((await s.send('DELETE', `${WORKSPACES}/${sale.key}/changes`, {})).status).toBe(400)
    expect((await s.undo(sale.key, { path: STYLESHEET })).status).toBe(404)
    expect((await s.undo(sale.key, { page: '/Nowhere' })).status).toBe(404)
  })
})

describe(`putting back is recorded (${dialectUnderTest})`, () => {
  test('in the audit log, under the workspace, by who put what back', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    expect((await s.undo(sale.key, { page: home })).status).toBe(200)
    const entries = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail', 'user_name', 'entity_key'])
      .where('entity_type', '=', 'Workspace')
      .where('action', '=', 'Undo')
      .execute()
    expect(entries).toEqual([
      expect.objectContaining({
        detail: 'Undid the changes to "Home"',
        entity_key: sale.key,
      }),
    ])
    expect(entries[0]?.user_name).toBeTruthy()
  })
})
