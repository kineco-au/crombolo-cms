/**
 * Story 380: a workspace merges into Main all or nothing. Fields only one side
 * changed come from that side; a field both changed is a conflict, answered in
 * the workspace; what it published is published; its moves and deletes are done
 * where Main has not moved on; and the workspace is closed, holding nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  previewWorkspaceMerge,
  runWorkspaceMerge,
  SILENT,
  systemActor,
  type WorkspaceMergeOptions,
} from '@crombolo/content'
import { typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  DocumentRepository,
  entriesFor,
  publishVersionNamesMigration,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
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

/** The page type, `extra` added to its properties. */
const pageTypeTs = (options: { extra?: string; imports?: string; cultures?: boolean } = {}) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'
${options.imports ?? ''}
export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,${options.cultures ? '\n  variesByCulture: true,' : ''}
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textstring, name: 'Summary' },${options.extra ?? ''}
  },
})
`

const OWNER = crypto.randomUUID()

/** A site holding Page; `files` adds or replaces files, by path under the site. */
async function site(files: Record<string, string> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': pageTypeTs(),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    ...files,
  })
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const db = h.server.db
  const shared = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const workspaces = new WorkspaceRepository(db)
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const input = (
    key: string,
    name: string,
    values: Record<string, string>,
    parentKey: string | null = null,
  ) => ({
    key,
    contentTypeKey: typeKey,
    componentKey,
    parentKey,
    values: Object.entries(values).map(([alias, value]) => ({
      alias,
      culture: null,
      segment: null,
      value,
    })),
    variants: [{ culture: null, segment: null, name }],
  })
  const page = async (name: string, values: Record<string, string>, parentKey?: string) => {
    const made = await shared.create(input(crypto.randomUUID(), name, values, parentKey ?? null))
    await shared.publish(made.key, null)
    return made.key
  }
  const valuesOf = async (repo: DocumentRepository, key: string) =>
    Object.fromEntries(
      ((await repo.byKey(key))?.values ?? []).map((v) => [v.alias, v.value as string]),
    )
  const count = async (table: 'property_value' | 'content_version' | 'node') =>
    Number(
      (
        await db.q
          .selectFrom(table)
          .select((eb) => eb.fn.countAll().as('n'))
          .execute()
      )[0]?.n,
    )
  const workspace = async (name = 'Spring sale') => {
    const opened = await workspaces.open({ name, ownerKey: OWNER })
    return { ...opened, docs: shared.inWorkspace(opened.id) }
  }
  return { h, db, shared, workspaces, input, page, valuesOf, count, workspace, typeKey }
}

const MERGER = crypto.randomUUID()

const merge = (
  h: Harness,
  ws: Parameters<typeof runWorkspaceMerge>[0],
  more: Partial<WorkspaceMergeOptions> = {},
) =>
  runWorkspaceMerge(ws, {
    db: h.server.db,
    repository: { nodeState: h.server.schema.nodeState },
    events: SILENT,
    actor: systemActor('test'),
    userKey: MERGER,
    ...more,
  })

describe(`merging a workspace (${dialectUnderTest})`, () => {
  test('takes each field from the side that changed it, and closes the workspace', async () => {
    const { h, db, shared, workspaces, input, page, valuesOf, workspace } = await site()
    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on', summary: 'Hello' }))
    await shared.update(input(home, 'Home', { title: 'Welcome', summary: 'Hi there' }))

    const outcome = await merge(h, sale, { accepted: [`publishes-shared-draft:${home}`] })
    expect(outcome).toMatchObject({ ok: true, merged: [{ key: home, published: true }] })
    expect(await valuesOf(shared, home)).toEqual({ title: 'Sale on', summary: 'Hi there' })
    expect(await workspaces.byKey(sale.key)).toMatchObject({ state: 'merged', mergedBy: MERGER })
    expect(await workspaces.changes(sale.id)).toEqual([])
    const left = await db.q
      .selectFrom('content_version')
      .select('id')
      .where('workspace_id', '=', sale.id)
      .execute()
    expect(left).toEqual([])
  })

  test('a field both changed is a conflict, nothing is written, and an answer lets it go', async () => {
    const { h, shared, input, page, valuesOf, workspace } = await site()
    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on', summary: 'Hello' }))
    await shared.update(input(home, 'Home', { title: 'Hello world', summary: 'Hello' }))

    const plan = await previewWorkspaceMerge(h.server.db, undefined, sale)
    expect(plan.conflicts).toEqual([
      expect.objectContaining({
        key: home,
        field: 'title||',
        mine: 'Sale on',
        theirs: 'Hello world',
      }),
    ])
    const refused = await merge(h, sale)
    expect(refused.ok).toBe(false)
    expect(await valuesOf(shared, home)).toEqual({ title: 'Hello world', summary: 'Hello' })

    await sale.docs.rebaseWorkspacePage(home, { 'title||': 'theirs' })
    expect(await valuesOf(sale.docs, home)).toEqual({ title: 'Hello world', summary: 'Hello' })
    expect((await merge(h, sale)).ok).toBe(true)
    expect(await valuesOf(shared, home)).toEqual({ title: 'Hello world', summary: 'Hello' })
  })

  test('keeping its own answer takes the workspace value', async () => {
    const { h, shared, input, page, valuesOf, workspace } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on' }))
    await shared.update(input(home, 'Home', { title: 'Hello world' }))
    await sale.docs.rebaseWorkspacePage(home, { 'title||': 'mine' })
    const accepted = [`publishes-shared-draft:${home}`]
    expect((await merge(h, sale, { accepted })).ok).toBe(true)
    expect(await valuesOf(shared, home)).toEqual({ title: 'Sale on' })
  })

  test('pages it made become Main pages, parents first, all live', async () => {
    const { h, shared, input, valuesOf, workspace } = await site()
    const sale = await workspace()
    const parent = await sale.docs.create(input(crypto.randomUUID(), 'Sale', { title: 'Sale' }))
    const child = await sale.docs.create(
      input(crypto.randomUUID(), 'Shoes', { title: 'Shoes' }, parent.key),
    )
    expect(await shared.byKey(parent.key)).toBeUndefined()

    expect((await merge(h, sale)).ok).toBe(true)
    expect(await valuesOf(shared, parent.key)).toEqual({ title: 'Sale' })
    expect(await valuesOf(shared, child.key)).toEqual({ title: 'Shoes' })
    expect((await shared.byKeyPublished(parent.key))?.variants[0]?.name).toBe('Sale')
    expect((await shared.byKeyPublished(child.key))?.variants[0]?.name).toBe('Shoes')
  })

  test('publishing what Main left unpublished is accepted by name first', async () => {
    const { h, shared, input, page, workspace } = await site()
    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on', summary: 'Hello' }))
    await sale.docs.publish(home, null)
    await shared.update(input(home, 'Home', { title: 'Welcome', summary: 'Draft' }))

    const refused = await merge(h, sale)
    expect(refused).toMatchObject({ ok: false })
    const finding = `publishes-shared-draft:${home}`
    expect(await merge(h, sale, { accepted: [finding] })).toMatchObject({ ok: true })
    const published = await shared.byKeyPublished(home)
    expect(Object.fromEntries((published?.values ?? []).map((v) => [v.alias, v.value]))).toEqual({
      title: 'Sale on',
      summary: 'Draft',
    })
  })

  test('a page a workflow covers is not published by a merge: nothing of it is written (story 669)', async () => {
    const { h, shared, input, page, valuesOf, workspace } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on' }))
    await sale.docs.publish(home, null)
    const outcome = await merge(h, sale, {
      publishRefusal: async () => 'Sign-off covers "Home": make the change in a workspace.',
    })
    expect(outcome).toMatchObject({
      ok: false,
      blockers: ['"Home": Sign-off covers "Home": make the change in a workspace.'],
    })
    expect(await valuesOf(shared, home)).toEqual({ title: 'Welcome' })
  })

  test('its moves and deletes are done, unless Main moved the page since', async () => {
    const { h, shared, page, workspace } = await site()
    const a = await page('A', { title: 'A' })
    const b = await page('B', { title: 'B' })
    const c = await page('C', { title: 'C' })
    const gone = await page('Gone', { title: 'Gone' })
    const sale = await workspace()
    await sale.docs.move(c, a)
    await sale.docs.delete(gone)
    // A deletion is accepted by a person first (story 382).
    expect(await merge(h, sale)).toMatchObject({
      ok: false,
      blockers: ['"Gone" is deleted. Accept "page-deleted" to go ahead.'],
    })
    expect((await merge(h, sale, { accepted: ['page-deleted'] })).ok).toBe(true)
    expect((await shared.nodes.byKey(c))?.parentId).toBe((await shared.nodes.byKey(a))?.id)
    expect(await shared.byKey(gone)).toBeUndefined()

    const rebrand = await workspace('Rebrand')
    await rebrand.docs.move(c, b)
    await shared.move(c, null)
    const refused = await merge(h, rebrand)
    expect(refused).toMatchObject({ ok: false, blockers: ['"C" was moved in Main since.'] })
  })

  test('a page Main deleted is a finding to accept, and its changes are not merged', async () => {
    const { h, shared, input, page, workspace } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on' }))
    await shared.delete(home)
    const plan = await previewWorkspaceMerge(h.server.db, undefined, sale)
    expect(plan.findings).toEqual([expect.objectContaining({ name: 'Home' })])
    const id = plan.findings[0]?.id as string
    expect((await merge(h, sale)).ok).toBe(false)
    expect((await merge(h, sale, { accepted: [id] })).ok).toBe(true)
  })

  test('a rehearsal meets every refusal and writes nothing', async () => {
    const { h, shared, workspaces, input, page, valuesOf, workspace } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const sale = await workspace()
    await sale.docs.update(input(home, 'Home', { title: 'Sale on' }))
    expect(await merge(h, sale, { rehearse: true })).toMatchObject({ ok: true, rehearsed: true })
    expect(await valuesOf(shared, home)).toEqual({ title: 'Welcome' })
    expect(await workspaces.byKey(sale.key)).toMatchObject({ state: 'open' })
  })
})

const TAG = '6b2f1f0e-3c1d-4a8e-9f00-000000000380'
const BADGE = '6b2f1f0e-3c1d-4a8e-9f00-000000000381'
const tagType = (alias: string, name: string, key: string) =>
  `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = blockType({
  key: '${key}',
  name: '${name}',
  properties: { label: { type: textstring, name: 'Label' } },
})
`
const TAGS_TS = `import { dataType } from '@crombolo/crombolo/schema'
import { tag } from '../../components/content-types/tag.type.ts'

export const tags = dataType({
  name: 'Tags',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: tag }],
})
`

/** A block list value holding one Tag block per label. */
const tags = (...labels: string[]) => {
  const data = labels.map((label) => ({
    key: crypto.randomUUID(),
    contentTypeKey: TAG,
    values: [
      {
        alias: 'label',
        editorAlias: 'Umbraco.TextBox',
        culture: null,
        segment: null,
        value: label,
      },
    ],
  }))
  return JSON.stringify({
    layout: { 'Umbraco.BlockList': data.map((d) => ({ contentKey: d.key })) },
    contentData: data,
    settingsData: [],
  })
}

describe(`a workspace page Main's definitions no longer fit (${dialectUnderTest})`, () => {
  test('a page made under a parent whose type no longer allows it there is named, and nothing merges', async () => {
    const { h, db, shared, input, page, workspace, typeKey } = await site()
    const sale = await page('Sale', { title: 'Sale' })
    const ws = await workspace()
    const shoes = await ws.docs.create(
      input(crypto.randomUUID(), 'Shoes', { title: 'Shoes' }, sale),
    )
    const types = new ContentTypeRepository(db)
    const pageType = await types.byKey(typeKey)
    if (!pageType) throw new Error('no page type')
    await types.save({ ...pageType, allowedContentTypes: [] })

    const outcome = await merge(h, ws).catch((error: unknown) => ({ thrown: String(error) }))
    expect(outcome).toMatchObject({ ok: false, blockers: [expect.stringContaining('"Shoes"')] })
    expect(await shared.byKey(shoes.key)).toBeUndefined()
  })

  test('a page made under a parent Main sent to the recycle bin is named, and nothing merges', async () => {
    const { h, shared, input, page, workspace } = await site()
    const sale = await page('Sale', { title: 'Sale' })
    const ws = await workspace()
    const shoes = await ws.docs.create(
      input(crypto.randomUUID(), 'Shoes', { title: 'Shoes' }, sale),
    )
    await shared.moveToRecycleBin(sale)

    const plan = await previewWorkspaceMerge(h.server.db, undefined, ws)
    const outcome = await merge(h, ws).catch((error: unknown) => ({ thrown: String(error) }))
    // It has lost its place, which the publish waits for (story 1021).
    expect({ conflicts: plan.pending.map((p) => p.conflict), outcome }).toMatchObject({
      conflicts: [expect.stringContaining('move "Shoes" somewhere in the workspace first')],
      outcome: { ok: false, blockers: [expect.stringContaining('"Shoes"')] },
    })
    expect(await shared.byKey(shoes.key)).toBeUndefined()
  })

  test('a block whose element type Main took out of the allowed blocks is named at merge, not taken in silently', async () => {
    const { h, db, shared, input, page, valuesOf, workspace } = await site({
      'components/content-types/contentPage.type.ts': pageTypeTs({
        imports: "import { tags } from '../../components/data-types/tags.type.ts'\n",
        extra: "\n    tags: { type: tags, name: 'Tags' },",
      }),
      'components/content-types/tag.type.ts': tagType('tag', 'Tag', TAG),
      'components/content-types/badge.type.ts': tagType('badge', 'Badge', BADGE),
      'components/data-types/tags.type.ts': TAGS_TS,
    })
    const home = await page('Home', { title: 'Welcome' })
    const ws = await workspace()
    await ws.docs.update(input(home, 'Home', { title: 'Welcome', tags: tags('Spring') }))
    const dataTypes = new DataTypeRepository(db)
    const tagsType = await dataTypes.byAlias('tags')
    if (!tagsType) throw new Error('no tags data type')
    await dataTypes.save({
      ...tagsType,
      values: tagsType.values.map((v) =>
        v.alias === 'blocks' ? { ...v, value: [{ contentElementTypeKey: BADGE }] } : v,
      ),
    })

    const outcome = await merge(h, ws).catch((error: unknown) => ({ thrown: String(error) }))
    expect(outcome).toMatchObject({ ok: false, blockers: [expect.stringContaining('"Home"')] })
    expect((await valuesOf(shared, home)).tags).toBeUndefined()
  })
})

/** Story 470: a page in English and Danish, its names kept per version. */
async function bilingualSite() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-languages-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': pageTypeTs({ cultures: true }),
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const added = await h.post(`${V1}/language`, {
    isoCode: 'da-DK',
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  expect(added.status).toBe(201)
  const db = h.server.db
  const shared = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const input = (key: string, en: string, da: string) => ({
    key,
    contentTypeKey: typeKey,
    componentKey,
    parentKey: null,
    values: [{ alias: 'title', culture: null, segment: null, value: 'Welcome' }],
    variants: [
      { culture: 'en-US', segment: null, name: en },
      { culture: 'da-DK', segment: null, name: da },
    ],
  })
  const page = async (en: string, da: string) => {
    const made = await shared.create(input(crypto.randomUUID(), en, da))
    await shared.publish(made.key, ['en-US', 'da-DK'])
    return made.key
  }
  const names = async (repo: DocumentRepository, key: string) =>
    Object.fromEntries(((await repo.byKey(key))?.variants ?? []).map((v) => [v.culture, v.name]))
  const nodeId = async (key: string) =>
    Number(
      (await db.q.selectFrom('node').select('id').where('unique_id', '=', key).execute())[0]?.id,
    )
  /** Each Main version of the page: its kind and its names, oldest first. */
  const versions = async (key: string) => {
    const id = await nodeId(key)
    const rows = await db.q
      .selectFrom('content_version as cv')
      .leftJoin('content_version_culture_variation as n', 'n.version_id', 'cv.id')
      .leftJoin('language as l', 'l.id', 'n.language_id')
      .select(['cv.id', 'cv.kind', 'l.iso_code', 'n.name'])
      .where('cv.node_id', '=', id)
      .where('cv.workspace_id', 'is', null)
      .orderBy('cv.id')
      .execute()
    const out = new Map<number, { id: number; kind: string; names: Record<string, string> }>()
    for (const row of rows) {
      const at = out.get(Number(row.id)) ?? {
        id: Number(row.id),
        kind: String(row.kind),
        names: {},
      }
      if (row.iso_code) at.names[String(row.iso_code)] = String(row.name)
      out.set(at.id, at)
    }
    return [...out.values()]
  }
  const workspace = async () => {
    const opened = await new WorkspaceRepository(db).open({ name: 'Summer', ownerKey: OWNER })
    return { ...opened, docs: shared.inWorkspace(opened.id) }
  }
  return { h, db, shared, input, page, names, nodeId, versions, workspace }
}

describe(`a page in two languages (${dialectUnderTest}, story 470)`, () => {
  test('a publish keeps its name in each language', async () => {
    const { page, versions } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    const [saved, published] = await versions(home)
    expect(saved?.names).toEqual({ 'en-US': 'Home', 'da-DK': 'Hjem' })
    expect(published).toMatchObject({ kind: 'publish', names: saved?.names })
  })

  test('renamed in one language in a workspace, it merges with no conflict', async () => {
    const { h, shared, input, page, names, workspace } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    const summer = await workspace()
    await summer.docs.update(input(home, 'Summer home', 'Hjem'))

    const plan = await previewWorkspaceMerge(h.server.db, undefined, summer)
    expect(plan.conflicts).toEqual([])
    // Story 475: named by its name, not its key.
    expect(plan.pages.map((p) => p.name)).toEqual(['Summer home'])
    expect((await merge(h, summer)).ok).toBe(true)
    expect(await names(shared, home)).toEqual({ 'en-US': 'Summer home', 'da-DK': 'Hjem' })
  })

  test('renamed in the same language in Main too, that language alone conflicts', async () => {
    const { h, shared, input, page, workspace } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    const summer = await workspace()
    await summer.docs.update(input(home, 'Summer home', 'Hjem'))
    await shared.update(input(home, 'Start', 'Hjem'))

    const plan = await previewWorkspaceMerge(h.server.db, undefined, summer)
    expect(plan.conflicts).toEqual([
      expect.objectContaining({
        key: home,
        field: '@name:en-US',
        mine: 'Summer home',
        theirs: 'Start',
      }),
    ])
  })

  test('search finds it by its name in each language, with no save after its publish', async () => {
    const { db, page, nodeId } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    const entries = await entriesFor(db, await nodeId(home))
    expect(entries.map((e) => [e.culture, e.fields.nodeName])).toEqual([
      ['da-dk', ['Hjem']],
      ['en-us', ['Home']],
    ])
  })

  test('rolled back to a published version, it has that version’s names again', async () => {
    const { shared, input, page, names, versions } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    const published = (await versions(home)).find((v) => v.kind === 'publish')
    await shared.update(input(home, 'Start', 'Begynd'))
    expect(await names(shared, home)).toEqual({ 'en-US': 'Start', 'da-DK': 'Begynd' })

    await shared.rollback(String(published?.id))
    expect(await names(shared, home)).toEqual({ 'en-US': 'Home', 'da-DK': 'Hjem' })
  })

  test('migration 115 gives a publish written without names those it published', async () => {
    const { h, db, shared, input, page, names, versions, workspace } = await bilingualSite()
    const home = await page('Home', 'Hjem')
    await shared.publish(home, ['en-US', 'da-DK'])
    // As a release before 470 left them: its publish versions with no names.
    const publishes = (await versions(home)).filter((v) => v.kind === 'publish').map((v) => v.id)
    expect(publishes).toHaveLength(2)
    await db.q
      .deleteFrom('content_version_culture_variation')
      .where('version_id', 'in', publishes)
      .execute()
    const summer = await workspace()
    await summer.docs.update(input(home, 'Summer home', 'Hjem'))

    await publishVersionNamesMigration.up(db)
    for (const version of await versions(home))
      expect(version.names).toEqual({ 'en-US': 'Home', 'da-DK': 'Hjem' })
    // Run again, it adds nothing.
    await publishVersionNamesMigration.up(db)
    expect((await versions(home)).every((v) => Object.keys(v.names).length === 2)).toBe(true)
    // A workspace begun on such a version merges a rename with no conflict.
    expect((await previewWorkspaceMerge(h.server.db, undefined, summer)).conflicts).toEqual([])
    expect((await merge(h, summer)).ok).toBe(true)
    expect(await names(shared, home)).toEqual({ 'en-US': 'Summer home', 'da-DK': 'Hjem' })
  })
})
