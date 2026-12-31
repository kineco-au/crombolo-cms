/**
 * Story 678: one change a workspace lists, copied or moved into another open workspace of
 * the same site with `POST /{key}/changes/copy`: a changed page, a page made there under
 * the same key, a type, a template and a file; what it needs comes along, a change the
 * target already made is replaced, a move undoes it here, the refusals, and the history.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions, normaliseUuid } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  UserGroupRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { meanwhile } from './support/stopped-at.ts'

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
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_FILE = 'components/content-types/contentPage.type.ts'
const TEMPLATE = 'components/content-types/contentPage.tsx'
const STYLESHEET = 'stylesheets/site.css'
const ARTICLE_FILE = 'components/content-types/article.type.ts'

type TypeModel = { properties: Array<Record<string, unknown>> } & Record<string, unknown>
type Answer = {
  message?: string
  refusals?: string[]
  comes?: string[]
  comesUnnamed?: number
  replaces?: boolean
  replaced?: boolean
  kept?: string[]
  changedSince?: string[]
  copied?: { page?: string; path?: string; name: string }
}

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-copy-'))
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
  const page = async (
    name: string,
    title: string,
    workspace?: string,
    type = typeKey,
    parent: string | null = null,
  ) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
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
  const copy = (from: string, body: Record<string, unknown>, who = h) =>
    as(who)('POST', `${WORKSPACES}/${from}/changes/copy`, body)
  const answer = async (response: Response) => (await response.json()) as Answer
  const changes = async (workspace: string) =>
    (
      (await (await send('GET', `${WORKSPACES}/${workspace}/changes`)).json()) as {
        items: Array<{ key: string; kind: string; name: string }>
      }
    ).items
  const files = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/files`)).json()) as {
      changes: Array<{ path: string; name: string; added: boolean }>
    }
  const merge = (workspace: string) => send('POST', `${WORKSPACES}/${workspace}/publish`, {})
  /** A type made in a workspace, as the back office makes one. */
  const article = async (workspace: string) => {
    const own = (await readType(typeKey, workspace)) as TypeModel
    const key = crypto.randomUUID()
    const made = await send(
      'POST',
      `${V1}/document-type`,
      { ...own, id: key, alias: 'article', name: 'Article', properties: [], containers: [] },
      workspace,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    return key
  }
  const store = new WorkspaceFileRepository(db)
  return {
    h,
    db,
    typeKey,
    send,
    as,
    opened,
    readType,
    page,
    retitle,
    titleOf,
    copy,
    answer,
    changes,
    files,
    merge,
    article,
    store,
  }
}

describe(`a page copied to another workspace (${dialectUnderTest})`, () => {
  test('a changed page arrives as the person’s own edit there, and stays here', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)

    const checked = await s.copy(sale.key, { to: summer.key, page: '/Home', check: true })
    expect(checked.status, await checked.clone().text()).toBe(200)
    expect(await s.answer(checked)).toMatchObject({ comes: [], replaces: false })

    const copied = await s.copy(sale.key, { to: summer.key, page: home })
    expect(copied.status, await copied.clone().text()).toBe(200)
    expect(await s.answer(copied)).toMatchObject({
      copied: { page: home, name: 'Home' },
      comes: [],
      replaced: false,
    })
    expect(await s.titleOf(home, summer.key)).toBe('Spring sale')
    expect(await s.titleOf(home, sale.key)).toBe('Spring sale')
    expect(await s.titleOf(home)).toBe('Welcome')
    expect((await s.changes(summer.key)).map((c) => [c.key, c.kind])).toEqual([[home, 'changed']])
    const target = await new WorkspaceRepository(s.db).byKey(summer.key)
    expect(target?.stagedChanges ?? null).toBeNull()
    // Still the person's to edit.
    await s.retitle(home, 'Summer', summer.key)
    expect(await s.titleOf(home, summer.key)).toBe('Summer')
  })

  test('a page made here arrives under the same key, and merges once, the target first', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const offers = await s.page('Offers', 'Offers', sale.key)
    expect((await s.copy(sale.key, { to: summer.key, page: offers })).status).toBe(200)
    expect((await s.changes(summer.key)).map((c) => [c.key, c.kind])).toEqual([[offers, 'made']])
    expect(await s.titleOf(offers, summer.key)).toBe('Offers')

    expect((await s.merge(summer.key)).status).toBe(200)
    expect(await s.titleOf(offers)).toBe('Offers')
    const merged = await s.merge(sale.key)
    expect(merged.status, await merged.clone().text()).toBe(200)
    const nodes = await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', offers)
      .execute()
    expect(nodes).toHaveLength(1)
  })

  test('a page made here merges once from this side first too', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const offers = await s.page('Offers', 'Offers', sale.key)
    expect((await s.copy(sale.key, { to: summer.key, page: offers })).status).toBe(200)
    expect((await s.merge(sale.key)).status).toBe(200)
    const merged = await s.merge(summer.key)
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await s.titleOf(offers)).toBe('Offers')
  })

  test('the target’s own change is said in the ask, and replaced', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    await s.retitle(home, 'Summer', summer.key)

    const asked = await s.copy(sale.key, { to: summer.key, page: home })
    expect(asked.status).toBe(409)
    expect(await s.answer(asked)).toMatchObject({
      message: 'Copy Home to Summer events?',
      refusals: ['Summer events already changed Home. Its change will be replaced.'],
      replaces: true,
    })
    expect(await s.titleOf(home, summer.key)).toBe('Summer')

    const replaced = await s.copy(sale.key, { to: summer.key, page: home, confirm: true })
    expect(replaced.status, await replaced.clone().text()).toBe(200)
    expect((await s.answer(replaced)).replaced).toBe(true)
    expect(await s.titleOf(home, summer.key)).toBe('Spring sale')
  })
})

describe(`files copied to another workspace (${dialectUnderTest})`, () => {
  test('a changed type, a template and a stylesheet arrive as they are here', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    const saved = await s.send(
      'PUT',
      `${V1}/document-type/${s.typeKey}`,
      { ...own, name: 'Sale page' },
      sale.key,
    )
    expect(saved.status).toBe(200)
    await s.store.write(sale.id, TEMPLATE, 'export default () => <main>Sale</main>\n', 'none')
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')

    for (const path of [PAGE_FILE, TEMPLATE, STYLESHEET]) {
      const copied = await s.copy(sale.key, { to: summer.key, path })
      expect(copied.status, `${path}: ${await copied.clone().text()}`).toBe(200)
    }
    expect((await s.readType(s.typeKey, summer.key))?.name).toBe('Sale page')
    const there = await s.store.files(summer.id)
    expect(there.get(TEMPLATE)).toBe('export default () => <main>Sale</main>\n')
    expect(there.get(STYLESHEET)).toBe('body { color: red; }\n')
    expect((await s.files(summer.key)).changes.map((c) => c.path).sort()).toEqual(
      [PAGE_FILE, STYLESHEET, TEMPLATE].sort(),
    )
    // Main is as it was.
    expect((await s.readType(s.typeKey))?.name).toBe('Page')
  })

  test('a file the target changed too is replaced, once asked', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')
    await s.store.write(summer.id, STYLESHEET, 'body { color: blue; }\n', 'none')
    const asked = await s.copy(sale.key, { to: summer.key, path: STYLESHEET, check: true })
    expect(await s.answer(asked)).toMatchObject({ replaces: true })
    expect(
      (await s.copy(sale.key, { to: summer.key, path: STYLESHEET, confirm: true })).status,
    ).toBe(200)
    expect((await s.store.files(summer.id)).get(STYLESHEET)).toBe('body { color: red; }\n')
  })
})

describe(`what a change needs comes along (${dialectUnderTest})`, () => {
  test('a type only this workspace made comes with its page, named in the ask', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const type = await s.article(sale.key)
    const news = await s.page('News', '', sale.key, type)

    const checked = await s.answer(
      await s.copy(sale.key, { to: summer.key, page: news, check: true }),
    )
    expect(checked.comes).toEqual(['Article'])
    const asked = await s.copy(sale.key, { to: summer.key, page: news })
    expect(asked.status).toBe(409)
    expect(await s.answer(asked)).toMatchObject({
      message: 'Copy News to Summer events?',
      refusals: ['Article comes too.'],
    })
    expect(await s.readType(type, summer.key)).toBeUndefined()

    const copied = await s.copy(sale.key, { to: summer.key, page: news, confirm: true })
    expect(copied.status, await copied.clone().text()).toBe(200)
    expect((await s.readType(type, summer.key))?.name).toBe('Article')
    expect((await s.changes(summer.key)).map((c) => c.key)).toEqual([news])
    expect((await s.store.files(summer.id)).has(ARTICLE_FILE)).toBe(true)
  })

  test('what comes with it is named to who may open it, and counted otherwise', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const parent = await s.page('Hush', 'Quiet', sale.key)
    const news = await s.page('News', 'Hello', sale.key, undefined, parent)
    const groups = new UserGroupRepository(s.db)
    const writers = await groups.byAlias('writer')
    if (!writers) throw new Error('no writer group')
    await groups.save({
      ...writers,
      permissions: Object.values(DocumentPermissions),
      granular: [
        {
          key: parent,
          permission: DocumentPermissions.Create,
          context: 'Document',
        },
        {
          key: parent,
          permission: DocumentPermissions.Update,
          context: 'Document',
        },
        ...Object.values(DocumentPermissions).map((permission) => ({
          key: news,
          permission,
          context: 'Document',
        })),
      ],
    })
    const writer = await signInAsGroup(s.h, 'writer')
    for (const { key } of [sale, summer])
      expect(
        (await s.send('POST', `${WORKSPACES}/${key}/groups`, { groupKey: writers.key })).status,
      ).toBeLessThan(300)

    const theirs = await s.answer(
      await s.copy(sale.key, { to: summer.key, page: news, check: true }),
    )
    expect(theirs).toMatchObject({ comes: ['Hush'], comesUnnamed: 0 })

    const check = await s.copy(sale.key, { to: summer.key, page: news, check: true }, writer)
    const checked = await check.text()
    expect(check.status, checked).toBe(200)
    expect(checked).not.toContain('Hush')
    expect(JSON.parse(checked)).toMatchObject({ comes: [], comesUnnamed: 1 })
    const asked = await s.copy(sale.key, { to: summer.key, page: news }, writer)
    const refused = await asked.text()
    expect(asked.status).toBe(409)
    expect(refused).not.toContain('Hush')
    expect(JSON.parse(refused).refusals).toEqual(['1 item you may not open comes too.'])
    const copied = await s.copy(sale.key, { to: summer.key, page: news, confirm: true }, writer)
    const said = await copied.text()
    expect(copied.status, said).toBe(200)
    expect(said).not.toContain('Hush')
    const entries = await s.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('entity_type', '=', 'Workspace')
      .where('action', '=', 'Copy')
      .execute()
    expect(entries.map((e) => e.detail).sort()).toEqual([
      'Copied "News" from "Spring sale", with 1 item you may not open',
      'Copied "News" to "Summer events", with 1 item you may not open',
    ])
  })

  test('nor does a refusal name what comes with it', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const parent = await s.page('Hush', 'Quiet', sale.key)
    const news = await s.page('News', 'Hello', sale.key, undefined, parent)
    const groups = new UserGroupRepository(s.db)
    const writers = await groups.byAlias('writer')
    if (!writers) throw new Error('no writer group')
    await groups.save({
      ...writers,
      permissions: Object.values(DocumentPermissions),
      startNodes: { ...writers.startNodes, document: { root: false, key: news } },
    })
    const writer = await signInAsGroup(s.h, 'writer')
    for (const { key } of [sale, summer])
      expect(
        (await s.send('POST', `${WORKSPACES}/${key}/groups`, { groupKey: writers.key })).status,
      ).toBeLessThan(300)
    const refused = await s.copy(sale.key, { to: summer.key, page: news }, writer)
    const said = await refused.text()
    expect(refused.status, said).toBe(403)
    expect(said).not.toContain('Hush')
  })
})

describe(`a change moved to another workspace (${dialectUnderTest})`, () => {
  test('a changed page goes from here once it is there', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    const moved = await s.copy(sale.key, { to: summer.key, page: home, move: true })
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(await s.titleOf(home, summer.key)).toBe('Spring sale')
    expect(await s.titleOf(home, sale.key)).toBe('Welcome')
    expect(await s.changes(sale.key)).toEqual([])
  })

  test('a type it brought stays here while another page here uses it, and goes once none does', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const type = await s.article(sale.key)
    const news = await s.page('News', '', sale.key, type)
    const events = await s.page('Events', '', sale.key, type)

    const moved = await s.copy(sale.key, {
      to: summer.key,
      page: news,
      move: true,
      confirm: true,
    })
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect((await s.answer(moved)).kept).toEqual(['Article'])
    expect((await s.changes(sale.key)).map((c) => c.key)).toEqual([events])
    expect(await s.readType(type, sale.key)).toBeDefined()
    expect(await s.readType(type, summer.key)).toBeDefined()

    const third = await s.opened('Autumn')
    const last = await s.copy(sale.key, {
      to: third.key,
      page: events,
      move: true,
      confirm: true,
    })
    expect(last.status, await last.clone().text()).toBe(200)
    expect((await s.answer(last)).kept).toEqual([])
    expect(await s.changes(sale.key)).toEqual([])
    expect((await s.store.files(sale.id)).has(ARTICLE_FILE)).toBe(false)
    expect(await s.readType(type, third.key)).toBeDefined()
  })

  test('what is saved here as it is moved stays here, and is named (story 1042)', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    const moved = await meanwhile(
      'move:copied',
      () => s.retitle(home, 'Spring sale, extended', sale.key),
      () => s.copy(sale.key, { to: summer.key, page: home, move: true }),
    )
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(await s.titleOf(home, summer.key)).toBe('Spring sale')
    expect(await s.titleOf(home, sale.key)).toBe('Spring sale, extended')
    expect(await s.answer(moved)).toMatchObject({ kept: ['Home'], changedSince: ['Home'] })
  })

  test('a file, or a page that comes along, saved here as it is moved stays too (story 1042)', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const save = async (content: string) =>
      expect(
        (
          await s.send(
            'PUT',
            `${V1}/stylesheet/${encodeURIComponent('/site.css')}`,
            { content },
            sale.key,
          )
        ).status,
      ).toBe(200)
    const styles = async (id: number) => (await s.store.files(id)).get(STYLESHEET)
    await save('body { color: green; }\n')
    const moved = await meanwhile(
      'move:copied',
      () => save('body { color: blue; }\n'),
      () => s.copy(sale.key, { to: summer.key, path: STYLESHEET, move: true }),
    )
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(await styles(summer.id)).toBe('body { color: green; }\n')
    expect(await styles(sale.id)).toBe('body { color: blue; }\n')

    const offers = await s.page('Offers', 'Offers', sale.key)
    const today = await s.page('Today', 'Today', sale.key, s.typeKey, offers)
    const both = await meanwhile(
      'move:copied',
      () => s.retitle(offers, 'Offers, all week', sale.key),
      () => s.copy(sale.key, { to: summer.key, page: today, move: true, confirm: true }),
    )
    expect(both.status, await both.clone().text()).toBe(200)
    expect(await s.titleOf(today, sale.key)).toBeUndefined()
    expect(await s.titleOf(today, summer.key)).toBe('Today')
    expect(await s.titleOf(offers, sale.key)).toBe('Offers, all week')
    expect((await s.answer(both)).kept).toEqual(['Offers'])
  })

  test('a page with pages below it here, or a type pages here use, is only copied', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    const offers = await s.page('Offers', 'Offers', sale.key)
    await s.page('Shoes', 'Shoes', sale.key, s.typeKey, offers)
    const refused = await s.copy(sale.key, { to: summer.key, page: offers, move: true })
    expect(refused.status).toBe(409)
    expect((await s.answer(refused)).message).toBe(
      'Offers has pages below it, so it can only be copied: Shoes.',
    )
    const type = await s.article(sale.key)
    await s.page('News', '', sale.key, type)
    const used = await s.copy(sale.key, { to: summer.key, path: ARTICLE_FILE, move: true })
    expect(used.status).toBe(409)
    expect((await s.answer(used)).message).toBe(
      'Article is used by News, so it can only be copied.',
    )
  })
})

describe(`where an item was moved to, copied (story 970, ${dialectUnderTest})`, () => {
  type Site = Awaited<ReturnType<typeof site>>
  const put = async (s: Site, page: string, to: string | null, workspace?: string) => {
    const done = await s.send(
      'PUT',
      `${V1}/document/${page}/move`,
      { target: to && { id: to } },
      workspace,
    )
    expect(done.status, await done.clone().text()).toBe(200)
  }
  /** What a page is in: `null` at the top level, undefined where there is no such page. */
  const parentOf = async (s: Site, page: string, workspace?: { id: number }) => {
    const docs = new DocumentRepository(s.db, { workspace: workspace?.id })
    const node = await docs.nodes.byKey(page)
    if (!node || !docs.sees(node)) return undefined
    const above = (await docs.placeOf(node)).ids.filter((id) => id > 0 && id !== node.id)
    const [parent] = await docs.nodes.byIds(above.slice(-1))
    return parent ? normaliseUuid(parent.key) : null
  }
  const both = async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const about = await s.page('About', 'About', undefined, s.typeKey, home)
    const [sale, summer] = [await s.opened('Spring sale'), await s.opened('Summer events')]
    return { s, home, about, sale, summer }
  }

  test('a page made here that others are moved into is only copied, naming them (story 1141)', async () => {
    const { s, about, sale, summer } = await both()
    const offers = await s.page('Offers', 'Offers', sale.key)
    await put(s, about, offers, sale.key)
    const refused = await s.copy(sale.key, { to: summer.key, page: offers, move: true })
    expect(refused.status).toBe(409)
    expect((await s.answer(refused)).message).toBe(
      'Offers has pages below it, so it can only be copied: About.',
    )
    expect(await parentOf(s, about, sale)).toBe(offers)
    expect(await parentOf(s, offers, summer)).toBeUndefined()
  })

  test('one taken along stays here where others are moved into it (story 1141)', async () => {
    const { s, about, sale, summer } = await both()
    const offers = await s.page('Offers', 'Offers', sale.key)
    const shoes = await s.page('Shoes', 'Shoes', sale.key, s.typeKey, offers)
    await put(s, about, offers, sale.key)
    const moved = await s.copy(sale.key, {
      to: summer.key,
      page: shoes,
      move: true,
      confirm: true,
    })
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect((await s.answer(moved)).kept).toEqual(['Offers'])
    expect(await parentOf(s, about, sale)).toBe(offers)
    expect(await parentOf(s, shoes, summer)).toBe(offers)
  })

  for (const move of [false, true])
    describe(move ? 'with Move' : 'with Copy', () => {
      test('to the top level, it is there too', async () => {
        const { s, home, about, sale, summer } = await both()
        await put(s, about, null, sale.key)
        const done = await s.copy(sale.key, { to: summer.key, page: about, move })
        expect(done.status, await done.clone().text()).toBe(200)
        expect(await parentOf(s, about, summer)).toBe(null)
        expect(await parentOf(s, about, sale)).toBe(move ? home : null)
        expect((await s.merge(summer.key)).status).toBe(200)
        expect(await parentOf(s, about)).toBe(null)
      })

      test('beneath a page only the first workspace holds, that page comes too', async () => {
        const { s, home, about, sale, summer } = await both()
        const offers = await s.page('Offers', 'Offers', sale.key)
        await put(s, about, offers, sale.key)
        const asked = await s.copy(sale.key, { to: summer.key, page: about, move })
        expect(asked.status).toBe(409)
        expect((await s.answer(asked)).comes).toEqual(['Offers'])
        const done = await s.copy(sale.key, { to: summer.key, page: about, move, confirm: true })
        expect(done.status, await done.clone().text()).toBe(200)
        expect(await parentOf(s, about, summer)).toBe(offers)
        expect(await parentOf(s, about, sale)).toBe(move ? home : offers)
        expect(await s.titleOf(offers, sale.key)).toBe(move ? undefined : 'Offers')
      })

      test('beneath a page the second has deleted, it is refused by name, and neither changes', async () => {
        const { s, home, about, sale, summer } = await both()
        const news = await s.page('News', 'News')
        await put(s, about, news, sale.key)
        const gone = await s.send(
          'PUT',
          `${V1}/document/${news}/move-to-recycle-bin`,
          undefined,
          summer.key,
        )
        expect(gone.status).toBe(200)
        const before = [await s.changes(sale.key), await s.changes(summer.key)]
        const refused = await s.copy(sale.key, { to: summer.key, page: about, move })
        expect(refused.status).toBe(409)
        expect((await s.answer(refused)).message).toBe(
          'About can’t be put in News in Summer events: News is in the recycle bin there.',
        )
        expect([await s.changes(sale.key), await s.changes(summer.key)]).toEqual(before)
        expect(await parentOf(s, about, summer)).toBe(home)
      })
    })

  test('refused, what was to come with it does not come', async () => {
    const { s, about, sale, summer } = await both()
    const news = await s.page('News', 'News')
    const offers = await s.page('Offers', 'Offers', sale.key, s.typeKey, news)
    await put(s, about, offers, sale.key)
    await s.send('PUT', `${V1}/document/${news}/move-to-recycle-bin`, undefined, summer.key)
    const before = await s.changes(summer.key)
    const refused = await s.copy(sale.key, { to: summer.key, page: about, confirm: true })
    expect(refused.status, await refused.clone().text()).toBe(409)
    expect((await s.answer(refused)).message).toContain('News in Summer events')
    expect(await s.changes(summer.key)).toEqual(before)
  })

  test('a page made in the first and moved there since, copied again, moves in the second', async () => {
    const { s, home, sale, summer } = await both()
    const offers = await s.page('Offers', 'Offers', sale.key)
    await s.copy(sale.key, { to: summer.key, page: offers })
    expect(await parentOf(s, offers, summer)).toBe(null)
    await put(s, offers, home, sale.key)
    const done = await s.copy(sale.key, { to: summer.key, page: offers, confirm: true })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await parentOf(s, offers, summer)).toBe(home)
  })
})

describe(`copying refused (${dialectUnderTest})`, () => {
  test('into Main, or from it, naming why', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    await s.retitle(home, 'Spring sale', sale.key)
    const into = await s.copy(sale.key, { to: 'main', page: home })
    expect(into.status).toBe(400)
    expect((await s.answer(into)).message).toBe(
      'A change is copied between workspaces, never to or from Main.',
    )
    const from = await s.copy('main', { to: sale.key, page: home })
    expect(from.status).toBe(400)
    expect((await s.answer(from)).message).toBe(
      'A change is copied between workspaces, never to or from Main.',
    )
  })

  test('into a workspace that is staged, or merged', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    await new WorkspaceRepository(s.db).setStaged(summer.id, [], true)
    const staged = await s.copy(sale.key, { to: summer.key, page: home })
    expect(staged.status).toBe(409)
    expect((await s.answer(staged)).message).toBe(
      'Summer events holds a staged change, so nothing is copied into it.',
    )
    await new WorkspaceRepository(s.db).setStaged(summer.id, null, false)
    expect((await s.merge(summer.key)).status).toBe(200)
    const merged = await s.copy(sale.key, { to: summer.key, page: home })
    expect(merged.status).toBe(409)
    expect((await s.answer(merged)).message).toBe('Summer events was published already.')
  })

  test('for someone not in both, or without the right to the item', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    await s.store.write(sale.id, PAGE_FILE, PAGE_TYPE.replace("'Page'", "'Sale'"), 'none')
    const writer = await signInAsGroup(s.h, 'writer')
    expect((await s.copy(sale.key, { to: summer.key, page: home }, writer)).status).toBe(404)

    const groups = new UserGroupRepository(s.db)
    const group = await groups.byAlias('writer')
    if (!group) throw new Error('no writer group')
    expect(
      (await s.send('POST', `${WORKSPACES}/${sale.key}/groups`, { groupKey: group.key })).status,
    ).toBeLessThan(300)
    // In the first, not the second.
    expect((await s.copy(sale.key, { to: summer.key, page: home }, writer)).status).toBe(404)
    expect(
      (await s.send('POST', `${WORKSPACES}/${summer.key}/groups`, { groupKey: group.key })).status,
    ).toBeLessThan(300)
    const types = await s.copy(sale.key, { to: summer.key, path: PAGE_FILE }, writer)
    expect(types.status).toBe(403)
    expect((await s.answer(types)).message).toContain('types')

    await groups.save({
      ...group,
      permissions: group.permissions.filter((p) => p !== DocumentPermissions.Update),
    })
    const pageRefused = await s.copy(sale.key, { to: summer.key, page: home }, writer)
    expect(pageRefused.status).toBe(403)
    expect((await s.answer(pageRefused)).message).toBe('You may not change the page "Home".')
    expect(await s.titleOf(home, summer.key)).toBe('Welcome')
  })

  test('a move out of a staged workspace, and a copy out of a merged one', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    await new WorkspaceRepository(s.db).setStaged(sale.id, [], true)
    const staged = await s.copy(sale.key, { to: summer.key, page: home, move: true })
    expect(staged.status).toBe(409)
    expect((await s.answer(staged)).message).toContain('staged change')
    expect(await s.titleOf(home, summer.key)).toBe('Welcome')
    await new WorkspaceRepository(s.db).setStaged(sale.id, null, false)
    expect((await s.merge(sale.key)).status).toBe(200)
    const merged = await s.copy(sale.key, { to: summer.key, page: home })
    expect(merged.status).toBe(409)
    expect((await s.answer(merged)).message).toBe('This workspace was published already.')
    expect(await s.titleOf(home, summer.key)).toBe('Spring sale')
    expect(await s.changes(summer.key)).toEqual([])
  })

  test('into a workspace the person sees but is not in', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    const shown = await s.send('PATCH', `${WORKSPACES}/${summer.key}`, { visibility: 'editors' })
    expect(shown.status, await shown.clone().text()).toBeLessThan(300)
    const writer = await signInAsGroup(s.h, 'writer')
    const group = await new UserGroupRepository(s.db).byAlias('writer')
    if (!group) throw new Error('no writer group')
    expect(
      (await s.send('POST', `${WORKSPACES}/${sale.key}/groups`, { groupKey: group.key })).status,
    ).toBeLessThan(300)
    const refused = await s.copy(sale.key, { to: summer.key, page: home }, writer)
    expect(refused.status).toBe(403)
    expect((await s.answer(refused)).message).toBe('Only its members change a workspace.')
    expect(await s.changes(summer.key)).toEqual([])
  })

  test('a code file while the site’s code is locked', async () => {
    const s = await site({ code: 'locked' })
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')
    const refused = await s.copy(sale.key, { to: summer.key, path: STYLESHEET })
    expect(refused.status).toBe(409)
    expect((await s.answer(refused)).message).toBe(
      'The site’s code is locked, so this file is not changed here.',
    )
    expect((await s.store.files(summer.id)).get(STYLESHEET)).toBe('body { color: black; }\n')
  })

  test('naming nothing, the same workspace, or what it has not changed', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    expect((await s.copy(sale.key, { to: summer.key })).status).toBe(400)
    expect((await s.copy(sale.key, { page: '/Home' })).status).toBe(400)
    await s.store.write(sale.id, STYLESHEET, 'body { color: red; }\n', 'none')
    expect((await s.copy(sale.key, { to: sale.key, path: STYLESHEET })).status).toBe(400)
    expect((await s.copy(sale.key, { to: summer.key, path: 'stylesheets/none.css' })).status).toBe(
      404,
    )
  })
})

describe(`copying is recorded (${dialectUnderTest})`, () => {
  test('in both workspaces’ history, each naming the other', async () => {
    const s = await site()
    const home = await s.page('Home', 'Welcome')
    const sale = await s.opened('Spring sale')
    const summer = await s.opened('Summer events')
    await s.retitle(home, 'Spring sale', sale.key)
    expect((await s.copy(sale.key, { to: summer.key, page: home, move: true })).status).toBe(200)
    const entries = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail', 'entity_key'])
      .where('entity_type', '=', 'Workspace')
      .where('action', '=', 'Move')
      .execute()
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entity_key: sale.key,
          detail: 'Moved "Home" to "Summer events"',
        }),
        expect.objectContaining({
          entity_key: summer.key,
          detail: 'Moved "Home" from "Spring sale"',
        }),
      ]),
    )
  })
})
