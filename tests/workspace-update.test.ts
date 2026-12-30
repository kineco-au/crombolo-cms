/**
 * Story 679: one item a workspace changed, page or file, marked "Changed in Main" while Main
 * has changed it since the workspace's copy began, and brought up to Main's with
 * `POST /{key}/changes/update`: what only Main changed comes in, what both changed is asked
 * (`answers`, or `keep` for all), nothing else in the workspace moves. `GET /{key}/changes/diff`
 * says what differs and what clashes. The refusals, and the history.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions } from '@crombolo/core'
import {
  ContentTypeRepository,
  shownAs,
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
    intro: { type: textstring, name: 'Intro' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_FILE = 'components/content-types/contentPage.type.ts'
const TEMPLATE = 'components/content-types/contentPage.tsx'
const STYLESHEET = 'stylesheets/site.css'
const CSS = 'body {\n  color: black;\n  margin: 0;\n  padding: 0;\n}\n'
const TITLE = 'title||'

type TypeModel = { properties: Array<Record<string, unknown>> } & Record<string, unknown>
type Card = { id: string; field: string; mine: string; theirs: string; against?: string }
type Diff = { changedInMain: boolean; code: boolean; cards: Card[]; clashes: Card[] }

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-update-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    [PAGE_FILE]: PAGE_TYPE,
    [TEMPLATE]: 'export default () => <main />\n',
    [STYLESHEET]: CSS,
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
  const page = async (name: string, values: Record<string, string>, workspace?: string) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: typeKey },
        parent: null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const edit = async (key: string, values: Record<string, string>, workspace?: string) => {
    const document = (await (
      await send('GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as { values: Array<{ alias: string; value: unknown }> } & Record<string, unknown>
    const kept = document.values.filter((v) => !(v.alias in values))
    const put = await send(
      'PUT',
      `${V1}/document/${key}`,
      {
        ...document,
        values: [
          ...kept,
          ...Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
        ],
      },
      workspace,
    )
    expect(put.status, await put.clone().text()).toBe(200)
  }
  const valuesOf = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const body = (await response.json()) as { values: Array<{ alias: string; value: unknown }> }
    return Object.fromEntries(body.values.map((v) => [v.alias, v.value]))
  }
  const update = (workspace: string, body: Record<string, unknown>, who = h) =>
    as(who)('POST', `${WORKSPACES}/${workspace}/changes/update`, body)
  const diff = async (workspace: string, item: { page: string } | { path: string }) => {
    const query = 'page' in item ? `page=${item.page}` : `path=${encodeURIComponent(item.path)}`
    const response = await send('GET', `${WORKSPACES}/${workspace}/changes/diff?${query}`)
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as Diff
  }
  const changes = async (workspace: string) =>
    (
      (await (await send('GET', `${WORKSPACES}/${workspace}/changes`)).json()) as {
        items: Array<{ key: string; kind: string; changedInMain?: boolean }>
      }
    ).items
  const files = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/files`)).json()) as {
      changes: Array<{ path: string; changedInMain?: boolean }>
      conflicts: Array<{ path: string }>
    }
  const marks = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/marks`)).json()) as {
      items: Record<string, string>
      main: string[]
      readOnly: boolean
    }
  const store = new WorkspaceFileRepository(db)
  const onDisk = (path: string, text: string) => writeFileSync(join(root, path), text)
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
    edit,
    valuesOf,
    update,
    diff,
    changes,
    files,
    marks,
    store,
    onDisk,
  }
}

/** A page Main and the workspace both changed: the title apart, the intro only in Main. */
async function bothChanged() {
  const s = await site()
  const home = await s.page('Home', { title: 'Welcome', intro: 'Hello' })
  const sale = await s.opened('Spring sale')
  await s.edit(home, { title: 'Spring' }, sale.key)
  await s.edit(home, { title: 'Summer', intro: 'Hi' })
  return { s, home, sale }
}

describe(`a page changed in Main (${dialectUnderTest})`, () => {
  test('is marked in the Changes list and the marks, with what clashes', async () => {
    const { s, home, sale } = await bothChanged()
    expect(await s.changes(sale.key)).toEqual([
      expect.objectContaining({ key: home, kind: 'changed', changedInMain: true }),
    ])
    expect((await s.marks(sale.key)).main).toEqual([home])
    const said = await s.diff(sale.key, { page: home })
    expect(said.changedInMain).toBe(true)
    expect(said.code).toBe(false)
    expect(said.clashes).toEqual([
      {
        id: TITLE,
        field: 'Title',
        mine: 'Spring',
        theirs: 'Summer',
        against: shownAs('Spring', 'Summer'),
      },
    ])
    expect(said.cards).toEqual(
      expect.arrayContaining([
        { id: TITLE, field: 'Title', mine: 'Spring', theirs: 'Summer' },
        { id: 'intro||', field: 'Intro', mine: 'Hello', theirs: 'Hi' },
      ]),
    )
  })

  test('unanswered, it is refused naming the clash, and nothing changes', async () => {
    const { s, home, sale } = await bothChanged()
    const refused = await s.update(sale.key, { page: home })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual(
      expect.objectContaining({
        message: 'Main and this workspace both changed Home. Choose which to keep for each.',
        refusals: ['Title'],
      }),
    )
    expect(await s.valuesOf(home, sale.key)).toEqual({ title: 'Spring', intro: 'Hello' })
    expect((await s.marks(sale.key)).main).toEqual([home])
  })

  test('kept mine, Main’s intro comes in and the mark goes', async () => {
    const { s, home, sale } = await bothChanged()
    const done = await s.update(sale.key, { page: home, answers: { [TITLE]: 'mine' } })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await done.json()).toEqual({ updated: { page: home, name: 'Home' } })
    expect(await s.valuesOf(home, sale.key)).toEqual({ title: 'Spring', intro: 'Hi' })
    expect((await s.marks(sale.key)).main).toEqual([])
    expect((await s.changes(sale.key))[0]?.changedInMain).toBeUndefined()
    expect((await s.diff(sale.key, { page: home })).clashes).toEqual([])
    // Main's own copy is as it was.
    expect(await s.valuesOf(home)).toEqual({ title: 'Summer', intro: 'Hi' })
  })

  test('kept Main’s, by answer or by `keep: main`, the page reads as Main has it', async () => {
    const { s, home, sale } = await bothChanged()
    expect((await s.update(sale.key, { page: home, answers: { [TITLE]: 'theirs' } })).status).toBe(
      200,
    )
    expect(await s.valuesOf(home, sale.key)).toEqual({ title: 'Summer', intro: 'Hi' })

    const again = await bothChanged()
    expect((await again.s.update(again.sale.key, { page: '/Home', keep: 'main' })).status).toBe(200)
    expect(await again.s.valuesOf(again.home, again.sale.key)).toEqual({
      title: 'Summer',
      intro: 'Hi',
    })
  })

  test('only Main changed a field: it comes in without asking; nothing else moves', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome', intro: 'Hello' })
    const about = await s.page('About', { title: 'About', intro: 'Us' })
    const sale = await s.opened('Spring sale')
    await s.edit(home, { title: 'Spring' }, sale.key)
    await s.edit(about, { title: 'About us' }, sale.key)
    await s.edit(home, { intro: 'Hi' })
    await s.edit(about, { intro: 'We' })
    expect((await s.marks(sale.key)).main.sort()).toEqual([home, about].sort())
    expect((await s.diff(sale.key, { page: home })).clashes).toEqual([])
    expect((await s.update(sale.key, { page: home })).status).toBe(200)
    expect(await s.valuesOf(home, sale.key)).toEqual({ title: 'Spring', intro: 'Hi' })
    // The other page Main changed is still the workspace's, and still marked.
    expect(await s.valuesOf(about, sale.key)).toEqual({ title: 'About us', intro: 'Us' })
    expect((await s.marks(sale.key)).main).toEqual([about])
  })

  test('an item the workspace did not change, or Main did not, is never marked', async () => {
    const s = await site()
    const home = await s.page('Home', { title: 'Welcome', intro: 'Hello' })
    const about = await s.page('About', { title: 'About', intro: 'Us' })
    const sale = await s.opened('Spring sale')
    await s.edit(home, { title: 'Spring' }, sale.key)
    await s.store.write(sale.id, STYLESHEET, CSS.replace('black', 'red'), 'none')
    // Main changes a page the workspace never touched, and a file it did not change.
    await s.edit(about, { intro: 'We' })
    s.onDisk(TEMPLATE, 'export default () => <main>Main</main>\n')
    expect(await s.changes(sale.key)).toEqual([
      expect.not.objectContaining({ changedInMain: true }),
    ])
    expect((await s.files(sale.key)).changes).toEqual([
      expect.not.objectContaining({ changedInMain: true }),
    ])
    expect((await s.marks(sale.key)).main).toEqual([])
    expect((await s.diff(sale.key, { page: home })).changedInMain).toBe(false)
    const upToDate = await s.update(sale.key, { page: home })
    expect(upToDate.status).toBe(409)
    expect(((await upToDate.json()) as { message: string }).message).toBe(
      'Home is up to date with Main.',
    )
    expect((await s.update(sale.key, { page: about })).status).toBe(404)
  })

  test('a page made in the workspace is never marked', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const offers = await s.page('Offers', { title: 'Offers' }, sale.key)
    expect((await s.marks(sale.key)).main).toEqual([])
    expect((await s.diff(sale.key, { page: offers })).cards).toEqual(
      expect.arrayContaining([{ id: TITLE, field: 'Title', mine: 'Offers', theirs: '' }]),
    )
  })
})

describe(`a file changed in Main (${dialectUnderTest})`, () => {
  test('a type: Main’s new property comes in; a name both changed is asked', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    expect(
      (
        await s.send(
          'PUT',
          `${V1}/document-type/${s.typeKey}`,
          { ...own, description: 'For the sale' },
          sale.key,
        )
      ).status,
    ).toBe(200)
    const shared = (await s.readType(s.typeKey)) as TypeModel
    const property = shared.properties[0] as Record<string, unknown>
    expect(
      (
        await s.send('PUT', `${V1}/document-type/${s.typeKey}`, {
          ...shared,
          properties: [
            ...shared.properties,
            { ...property, id: crypto.randomUUID(), alias: 'summary', name: 'Summary' },
          ],
        })
      ).status,
    ).toBe(200)
    expect((await s.files(sale.key)).changes).toEqual([
      expect.objectContaining({ path: PAGE_FILE, changedInMain: true }),
    ])
    expect((await s.marks(sale.key)).main).toContain(PAGE_FILE)
    expect((await s.diff(sale.key, { path: PAGE_FILE })).clashes).toEqual([])
    const done = await s.update(sale.key, { path: PAGE_FILE })
    expect(done.status, await done.clone().text()).toBe(200)
    expect(await done.json()).toEqual({ updated: { path: PAGE_FILE, name: 'Page' } })
    const now = (await s.readType(s.typeKey, sale.key)) as TypeModel
    expect(now.description).toBe('For the sale')
    expect(now.properties.map((p) => p.alias)).toContain('summary')
    expect((await s.marks(sale.key)).main).toEqual([])
  })

  test('a type both renamed: kept mine, it keeps its own name and follows Main again', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...own, name: 'Sale page' }, sale.key)
    const shared = (await s.readType(s.typeKey)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...shared, name: 'Plain page' })
    const said = await s.diff(sale.key, { path: PAGE_FILE })
    expect(said.code).toBe(true)
    expect(said.clashes.length).toBeGreaterThan(0)
    expect(said.clashes[0]?.mine).toContain('Sale page')
    expect(said.clashes[0]?.theirs).toContain('Plain page')
    expect((await s.update(sale.key, { path: PAGE_FILE })).status).toBe(409)
    expect((await s.update(sale.key, { path: PAGE_FILE, keep: 'mine' })).status).toBe(200)
    expect((await s.readType(s.typeKey, sale.key))?.name).toBe('Sale page')
    expect((await s.files(sale.key)).conflicts).toEqual([])
    expect((await s.marks(sale.key)).main).toEqual([])
  })

  test('a template both changed on one line, Main’s kept', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, TEMPLATE, 'export default () => <main>Sale</main>\n', 'none')
    s.onDisk(TEMPLATE, 'export default () => <main>Main</main>\n')
    const said = await s.diff(sale.key, { path: TEMPLATE })
    expect(said.changedInMain).toBe(true)
    expect(said.clashes).toEqual([
      {
        id: 'lines:0',
        field: 'Line 1',
        mine: 'export default () => <main>Sale</main>',
        theirs: 'export default () => <main>Main</main>',
        against: expect.any(String),
      },
    ])
    expect(said.cards).toEqual([
      {
        id: 'lines:0',
        field: 'Line 1',
        mine: 'export default () => <main>Sale</main>',
        theirs: 'export default () => <main>Main</main>',
      },
    ])
    const done = await s.update(sale.key, { path: TEMPLATE, answers: { 'lines:0': 'theirs' } })
    expect(done.status, await done.clone().text()).toBe(200)
    // Kept Main's whole: it is a change no more.
    expect((await s.store.files(sale.id)).get(TEMPLATE)).toBe(
      'export default () => <main>Main</main>\n',
    )
    expect((await s.files(sale.key)).changes).toEqual([])
  })

  test('a stylesheet: Main’s other lines come in, and a block edited by hand is kept', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, STYLESHEET, CSS.replace('color: black', 'color: red'), 'none')
    s.onDisk(
      STYLESHEET,
      CSS.replace('color: black', 'color: blue').replace('padding: 0', 'padding: 1em'),
    )
    const said = await s.diff(sale.key, { path: STYLESHEET })
    expect(said.clashes).toEqual([
      {
        id: 'lines:0',
        field: 'Line 2',
        mine: '  color: red;',
        theirs: '  color: blue;',
        against: expect.any(String),
      },
    ])
    const bad = await s.update(sale.key, {
      path: STYLESHEET,
      answers: { 'lines:0': { text: '<<<<<<< mine\n  color: red;' } },
    })
    expect(bad.status).toBe(400)
    const done = await s.update(sale.key, {
      path: STYLESHEET,
      answers: { 'lines:0': { text: '  color: purple;\n  font-weight: bold;' } },
    })
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await s.store.files(sale.id)).get(STYLESHEET)).toBe(
      'body {\n  color: purple;\n  font-weight: bold;\n  margin: 0;\n  padding: 1em;\n}\n',
    )
    expect((await s.marks(sale.key)).main).toEqual([])
    expect((await s.files(sale.key)).changes).toEqual([
      expect.not.objectContaining({ changedInMain: true }),
    ])
  })

  test('a file Main removed is asked whole', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, STYLESHEET, CSS.replace('black', 'red'), 'none')
    rmSync(join(s.root, STYLESHEET))
    const said = await s.diff(sale.key, { path: STYLESHEET })
    expect(said.clashes).toEqual([
      expect.objectContaining({ id: 'lines:0', theirs: '', mine: CSS.replace('black', 'red') }),
    ])
    expect((await s.update(sale.key, { path: STYLESHEET, keep: 'main' })).status).toBe(200)
    expect((await s.store.files(sale.id)).has(STYLESHEET)).toBe(false)
  })
})

describe(`updating from Main refused (${dialectUnderTest})`, () => {
  test('while the workspace is read only the mark shows, and nothing is updated', async () => {
    const { s, home, sale } = await bothChanged()
    await new WorkspaceRepository(s.db).setStaged(sale.id, [], true)
    const marked = await s.marks(sale.key)
    expect(marked.readOnly).toBe(true)
    expect(marked.main).toEqual([home])
    const refused = await s.update(sale.key, { page: home, keep: 'mine' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain('staged change')
    expect(await s.valuesOf(home, sale.key)).toEqual({ title: 'Spring', intro: 'Hello' })
  })

  test('someone not in it, without a right to the page, or to the types, is refused', async () => {
    const { s, home, sale } = await bothChanged()
    const own = (await s.readType(s.typeKey, sale.key)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...own, name: 'Sale page' }, sale.key)
    const shared = (await s.readType(s.typeKey)) as TypeModel
    await s.send('PUT', `${V1}/document-type/${s.typeKey}`, { ...shared, description: 'Main' })
    const writer = await signInAsGroup(s.h, 'writer')
    expect((await s.update(sale.key, { page: home, keep: 'mine' }, writer)).status).toBe(404)

    const groups = new UserGroupRepository(s.db)
    const group = await groups.byAlias('writer')
    if (!group) throw new Error('no writer group')
    await s.send('POST', `${WORKSPACES}/${sale.key}/groups`, { groupKey: group.key })
    const types = await s.update(sale.key, { path: PAGE_FILE }, writer)
    expect(types.status).toBe(403)
    expect(((await types.json()) as { message: string }).message).toContain('types')

    await groups.save({
      ...group,
      permissions: group.permissions.filter((p) => p !== DocumentPermissions.Update),
    })
    const page = await s.update(sale.key, { page: home, keep: 'mine' }, writer)
    expect(page.status).toBe(403)
    expect(((await page.json()) as { message: string }).message).toBe(
      'You may not change the page "Home".',
    )
  })

  test('a code file is kept while the site’s code is locked', async () => {
    const s = await site({ code: 'locked' })
    const sale = await s.opened('Spring sale')
    await s.store.write(sale.id, STYLESHEET, CSS.replace('black', 'red'), 'none')
    s.onDisk(STYLESHEET, CSS.replace('black', 'blue'))
    const refused = await s.update(sale.key, { path: STYLESHEET, keep: 'main' })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain('code is locked')
    expect((await s.store.files(sale.id)).get(STYLESHEET)).toBe(CSS.replace('black', 'red'))
  })

  test('naming nothing, something unchanged, a bad keep, or Main, is refused', async () => {
    const s = await site()
    const sale = await s.opened('Spring sale')
    expect((await s.update(sale.key, {})).status).toBe(400)
    expect((await s.update(sale.key, { path: STYLESHEET })).status).toBe(404)
    expect((await s.update(sale.key, { page: '/Nowhere' })).status).toBe(404)
    expect((await s.update(sale.key, { path: STYLESHEET, keep: 'both' })).status).toBe(400)
    expect((await s.update('main', { path: STYLESHEET })).status).toBe(400)
  })
})

describe(`updating from Main is recorded (${dialectUnderTest})`, () => {
  test('in the audit log, under the workspace, by who updated what', async () => {
    const { s, home, sale } = await bothChanged()
    expect((await s.update(sale.key, { page: home, keep: 'mine' })).status).toBe(200)
    const entries = await s.db.q
      .selectFrom('audit_entry')
      .select(['action', 'detail', 'user_name', 'entity_key'])
      .where('entity_type', '=', 'Workspace')
      .where('action', '=', 'Update')
      .execute()
    expect(entries).toEqual([
      expect.objectContaining({ detail: 'Updated "Home" from Main', entity_key: sale.key }),
    ])
    expect(entries[0]?.user_name).toBeTruthy()
  })
})
