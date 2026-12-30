/**
 * `--root` on export and `--under` on check and import both name a node, by
 * uuid or by a path through the tree. One resolver serves all three so they
 * cannot drift, and these are its rules.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  DocumentRepository,
  describeRefFailure,
  type NodeRow,
  resolveNodeRef,
} from '@crombolo/data'
import { canConnect, dialectUnderTest } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const DOCUMENTS = [ObjectTypes.Document]

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `export default function Page({ model }) {
  return <main>{model.text('title')}</main>
}
`

/** A site whose only content type nests under itself, so paths have depth. */
export function pageSite(): { schemaDir: string; componentsDir: string; root: string } {
  const root = mkdtempSync(join(process.cwd(), 'output', 'crombolo-ref-'))
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': VIEW,
  })
  return { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components'), root }
}

describe(`naming a node (${dialectUnderTest})`, () => {
  let h: Harness
  let dir: string
  let root: string
  let child: string
  const keys = new Map<string, string>()

  const make = async (name: string, parent: string | null): Promise<string> => {
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: null,
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, `creating ${name}`).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    keys.set(name, key)
    return key
  }

  beforeAll(async () => {
    if (!(await canConnect())) throw new Error(`no ${dialectUnderTest} to test against`)
    const site = pageSite()
    dir = site.root
    h = await signedInServer({
      eachPublished: true,
      config: { schemaDir: site.schemaDir, componentsDir: site.componentsDir },
    })
    root = await make('Campaigns', null)
    child = await make('Autumn 2026', root)
    // Two siblings of one name, to prove ambiguity is refused rather than guessed.
    const twins = await make('Twins', null)
    await make('Same', twins)
    // As a site from before 0.108.0 may have them (story 739).
    const second = await make('Same', twins)
    await new DocumentRepository(h.server.db, {
      nodeState: h.server.schema.nodeState,
    }).rename(second, [{ culture: null, name: 'Same' }])
    // A branch with a trashed child, so the bin can be shown to be excluded.
    const retired = await make('Retired', null)
    const gone = await make('Gone', retired)
    expect((await h.put(`${V1}/document/${gone}/move-to-recycle-bin`, {})).status).toBe(200)
  })

  afterAll(async () => {
    await h?.db.close().catch(() => {})
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test('resolves a uuid', async () => {
    const resolved = await resolveNodeRef(h.server.db, DOCUMENTS, root)
    expect(resolved.ok && resolved.node.key).toBe(root)
  })

  test('resolves a path, with the leading slash optional and case ignored', async () => {
    for (const ref of [
      '/Campaigns/Autumn 2026',
      'Campaigns/Autumn 2026',
      '/campaigns/AUTUMN 2026',
    ]) {
      const resolved = await resolveNodeRef(h.server.db, DOCUMENTS, ref)
      expect(resolved.ok && resolved.node.key, ref).toBe(child)
    }
  })

  test('never reads a uuid-shaped argument as a path', async () => {
    // Otherwise a key that happened to match a node name would be ambiguous.
    const missing = '00000000-0000-4000-8000-000000000000'
    const resolved = await resolveNodeRef(h.server.db, DOCUMENTS, missing)
    expect(resolved.ok).toBe(false)
    expect(describeRefFailure(missing, resolved)).toContain('no node with that key')
  })

  test('names what was there when a path segment matches nothing', async () => {
    const resolved = await resolveNodeRef(h.server.db, DOCUMENTS, '/Campaigns/Winter')
    expect(resolved.ok).toBe(false)
    if (resolved.ok) return
    expect(resolved.reason).toBe('not-found')
    expect(resolved.at).toBe('Winter')
    expect(resolved.candidates).toContain('Autumn 2026')
    expect(describeRefFailure('/Campaigns/Winter', resolved)).toContain('"Autumn 2026"')
  })

  test('refuses an ambiguous path with the keys that would tell them apart', async () => {
    const resolved = await resolveNodeRef(h.server.db, DOCUMENTS, '/Twins/Same')
    expect(resolved.ok).toBe(false)
    if (resolved.ok) return
    expect(resolved.reason).toBe('ambiguous')
    expect(resolved.candidates).toHaveLength(2)
    expect(describeRefFailure('/Twins/Same', resolved)).toContain('more than one node')
  })

  test('does not resolve a trashed node by path, so a bundle cannot be rooted in the bin', async () => {
    expect((await resolveNodeRef(h.server.db, DOCUMENTS, '/Retired/Gone')).ok).toBe(false)
    // By key it is still findable: the bin is a place in the tree, not a deletion.
    expect((await resolveNodeRef(h.server.db, DOCUMENTS, keys.get('Gone') as string)).ok).toBe(true)
  })

  test('an empty reference resolves to nothing rather than the tree root', async () => {
    for (const ref of ['', '/', '   ']) {
      expect((await resolveNodeRef(h.server.db, DOCUMENTS, ref)).ok, ref).toBe(false)
    }
  })

  test('only looks at the object types it was given', async () => {
    // A document path must not resolve through the media tree.
    expect((await resolveNodeRef(h.server.db, [ObjectTypes.Media], '/Campaigns')).ok).toBe(false)
  })

  test('descendants come back parents first, and exclude the trashed', async () => {
    const nodes = new DocumentRepository(h.server.db).nodes
    const twins = (await nodes.byKey(keys.get('Twins') as string)) as NodeRow
    const under = await nodes.descendants(twins, DOCUMENTS)
    expect(under.map((n) => n.text)).toEqual(['Same', 'Same'])
    for (const row of under) expect(row.level).toBeGreaterThan(twins.level)

    // 'Gone' is in the bin, so the branch it was in reports no descendants.
    const retired = (await nodes.byKey(keys.get('Retired') as string)) as NodeRow
    expect(await nodes.descendants(retired, DOCUMENTS)).toEqual([])
  })
})

describe(`naming a page in several languages (${dialectUnderTest})`, () => {
  let s: Awaited<ReturnType<typeof languageSite>>
  const at = async (ref: string, workspace?: number) => {
    const resolved = await resolveNodeRef(s.db, DOCUMENTS, ref, workspace)
    return resolved.ok ? resolved.node.key : describeRefFailure(ref, resolved)
  }
  const treeName = async (key: string) => (await s.repo().nodes.byKey(key))?.text

  beforeAll(async () => {
    s = await languageSite({ varies: true, workspaces: true })
  })
  afterAll(async () => s?.close())

  test('its name is the default language’s, whichever the back office sends first', async () => {
    const home = await s.create({ [DA]: 'Hjem', [EN]: 'Home' }, { [EN]: 'Welcome' })
    expect(await treeName(home)).toBe('Home')
    await s.save(home, { [DA]: 'Forside', [EN]: 'Start' }, { [EN]: 'Welcome' })
    expect(await treeName(home)).toBe('Start')
    await s.save(home, { [DA]: 'Velkommen' }, { [DA]: 'Velkommen' })
    expect(await treeName(home)).toBe('Start')
    expect(await at('/Start')).toBe(home)
    expect(await at('/velkommen')).toBe(home)
  })

  test('a page saved before by another language’s name is found by either, and listed by the default', async () => {
    const news = await s.create({ [EN]: 'News', [DA]: 'Nyheder' }, { [EN]: 'News' })
    const item = await s.create({ [EN]: 'Opening', [DA]: 'Åbning' }, { [EN]: 'Opening' }, news)
    await s.db.q
      .updateTable('node')
      .set({ text: 'Nyheder' })
      .where('unique_id', '=', news)
      .execute()
    expect(await at('/News')).toBe(news)
    expect(await at('/Nyheder/Opening')).toBe(item)
    expect(await at('/News/Åbning')).toBe(item)
    expect(await at('/Weather')).toContain('"News"')
    expect(await at('/Weather')).not.toContain('"Nyheder"')
  })

  test('the default language’s name comes before another page’s in another language', async () => {
    const gift = await s.create({ [EN]: 'Gift', [DA]: 'Gave' }, { [EN]: 'Gift' })
    const married = await s.create({ [EN]: 'Married', [DA]: 'Gift' }, { [EN]: 'Married' })
    expect(await at('/Gift')).toBe(gift)
    expect(await at('/Married')).toBe(married)
    const danish = await s.create({ [DA]: 'Kun dansk' }, { [DA]: 'Dansk' })
    expect(await at('/Kun dansk')).toBe(danish)
  })

  test('a page made in a workspace is found there by each of its names', async () => {
    const spring = await s.workspace('Names')
    const key = crypto.randomUUID()
    await spring.docs.create(s.input(key, { [DA]: 'Forår', [EN]: 'Spring' }, { [EN]: 'Spring' }))
    expect(await at('/Spring', spring.id)).toBe(key)
    expect(await at('/Forår', spring.id)).toBe(key)
    expect(await at('/Spring')).toContain('nothing named "Spring"')
  })
})
