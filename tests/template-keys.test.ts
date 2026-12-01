/**
 * Story 465: a template's key is derived from its alias, the same on every site; a key it
 * had before (made elsewhere, asked for by the back office, or before a rename) still finds it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes, SystemNodes, templateKeyFor } from '@crombolo/core'
import {
  ComponentRepository,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  deriveTemplateKeys,
  NodeRepository,
  templateKeysMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'

const open: Harness[] = []
const dbs: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const db of dbs.splice(0)) await db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const PAGE = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
components = ["article"]
`

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'template-keys-'))
  dirs.push(root)
  for (const dir of ['schema/content-types', 'components'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(root, 'schema', 'content-types', 'page.toml'), PAGE)
  writeFileSync(join(root, 'components', 'article.tsx'), 'export default () => <main />\n')
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  return h
}

const template = (h: Harness, key: string) =>
  h.json<{ id: string; alias: string }>(`${V1}/template/${key}`)

describe(`a template's key (${dialectUnderTest}, story 465)`, () => {
  test('made by the back office, it is derived from its alias; the id it sent still finds it', async () => {
    const h = await site()
    const asked = crypto.randomUUID()
    const made = await h.post(`${V1}/template`, { id: asked, name: 'Home', alias: 'home' })
    expect(made.status).toBe(201)
    expect(made.headers.get('umb-generated-resource')).toBe(templateKeyFor('home'))
    expect(await template(h, templateKeyFor('home'))).toMatchObject({ alias: 'home' })
    expect(await template(h, asked)).toMatchObject({ id: templateKeyFor('home'), alias: 'home' })
  })

  test("a type's template, made by a schema sync or by allowing it, is derived too", async () => {
    const h = await site()
    const components = new ComponentRepository(h.server.db)
    expect((await components.byAlias('article'))?.key).toBe(templateKeyFor('article'))
    const type = (await new ContentTypeRepository(h.server.db).byAlias('page'))?.key as string
    const allowed = await h.post(`${V1}/document-type/${type}/template`, {
      alias: 'landing',
      name: 'Landing',
      isDefault: false,
    })
    expect(allowed.status).toBeLessThan(300)
    expect((await components.byAlias('landing'))?.key).toBe(templateKeyFor('landing'))
  })

  test('renamed, its key moves with its alias, and its pages and its old key follow', async () => {
    const h = await site()
    const db = h.server.db
    const was = templateKeyFor('article')
    const type = (await new ContentTypeRepository(db).byAlias('page'))?.key as string
    const pages = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
    const key = crypto.randomUUID()
    await pages.create({
      key,
      contentTypeKey: type,
      componentKey: was,
      parentKey: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Story' }],
    })
    const saved = await h.put(`${V1}/template/${was}`, { name: 'Story', alias: 'story' })
    expect(saved.status).toBe(200)
    const now = templateKeyFor('story')
    expect(await template(h, now)).toMatchObject({ id: now, alias: 'story' })
    expect(await template(h, was)).toMatchObject({ id: now, alias: 'story' })
    expect((await pages.byKey(key))?.componentKey).toBe(now)
    // A page saved naming the old key gets the template it names.
    const page = await pages.byKey(key)
    await pages.update({ ...(page as NonNullable<typeof page>), componentKey: was })
    expect((await pages.byKey(key))?.componentKey).toBe(now)
    // Renamed back, it takes its first key again, and that key is its own.
    expect(
      (await h.put(`${V1}/template/${now}`, { name: 'Article', alias: 'article' })).status,
    ).toBe(200)
    expect(await template(h, now)).toMatchObject({ id: was, alias: 'article' })
    const kept = await db.q.selectFrom('template_key').select('key').execute()
    expect(kept.map((r) => r.key)).not.toContain(was)
  })

  test('deleted, none of its keys find it, though it keeps them for its history (story 474)', async () => {
    const h = await site()
    const asked = crypto.randomUUID()
    await h.post(`${V1}/template`, { id: asked, name: 'Home', alias: 'home' })
    expect((await h.del(`${V1}/template/${templateKeyFor('home')}`)).status).toBe(200)
    expect((await h.call(`${V1}/template/${asked}`)).status).toBe(404)
    expect((await h.call(`${V1}/template/${templateKeyFor('home')}`)).status).toBe(404)
    const kept = await h.server.db.q.selectFrom('template_key').select('key').execute()
    expect(kept.map((r) => r.key)).toContain(asked)
  })
})

describe(`migration 113 and the keys at start (${dialectUnderTest}, story 465)`, () => {
  test("each template's key becomes its alias's, and the key it had still finds it", async () => {
    const db = await migratedDb()
    dbs.push(db)
    const was = crypto.randomUUID()
    const node = await new NodeRepository(db).create({
      key: was,
      parentId: SystemNodes.Root,
      objectType: ObjectTypes.Template,
      text: 'Home',
    })
    await db.q.insertInto('template').values({ node_id: node.id, alias: 'home' }).execute()
    expect(await deriveTemplateKeys(db)).toBe(1)
    const components = new ComponentRepository(db)
    expect((await components.byAlias('home'))?.key).toBe(templateKeyFor('home'))
    expect((await components.byKey(was))?.key).toBe(templateKeyFor('home'))
    expect(templateKeysMigration).toMatchObject({ kind: 'expand', release: '0.87.0' })
    // Run again, it changes nothing.
    expect(await deriveTemplateKeys(db)).toBe(0)
    expect(await db.q.selectFrom('template_key').select('key').execute()).toEqual([{ key: was }])
  })
})
