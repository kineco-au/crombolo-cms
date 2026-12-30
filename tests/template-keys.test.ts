/**
 * Story 498: a page type's template is the file of its name, and its key is made from the
 * type's. Story 465: migration 113 derived the keys of the template records there once were.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes, SystemNodes, templateKeyFor, typeTemplateKey } from '@crombolo/core'
import {
  ComponentRepository,
  ContentTypeRepository,
  type Db,
  deriveTemplateKeys,
  NodeRepository,
  templateKeysMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dbs: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const db of dbs.splice(0)) await db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'template-keys-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  return h
}

const template = (h: Harness, key: string) =>
  h.json<{ id: string; alias: string }>(`${V1}/template/${key}`)

describe(`a page type's template (${dialectUnderTest}, story 498)`, () => {
  const pageType = async (h: Harness) =>
    (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key as string

  test("made by the back office, its key is its page type's; the id it sent finds nothing", async () => {
    const h = await site()
    const key = typeTemplateKey(await pageType(h))
    expect((await h.call(`${V1}/template/${key}`)).status).toBe(404)
    const asked = crypto.randomUUID()
    const made = await h.post(`${V1}/template`, { id: asked, name: 'Page', alias: 'contentPage' })
    expect(made.status).toBe(201)
    expect(made.headers.get('umb-generated-resource')).toBe(key)
    expect(await template(h, key)).toMatchObject({ id: key, alias: 'contentPage' })
    expect((await h.call(`${V1}/template/${asked}`)).status).toBe(404)
    // It is the type's file, with no record of its own.
    expect(await h.server.db.q.selectFrom('template').select('node_id').execute()).toEqual([])
    expect(await h.server.db.q.selectFrom('template_key').select('key').execute()).toEqual([])
  })

  test('one named for no page type is refused', async () => {
    const h = await site()
    const made = await h.post(`${V1}/template`, { name: 'Home', alias: 'home' })
    expect(made.status).toBe(400)
  })

  test('deleted, its key finds nothing until it is made again', async () => {
    const h = await site()
    const key = typeTemplateKey(await pageType(h))
    await h.post(`${V1}/template`, { name: 'Page', alias: 'contentPage' })
    expect((await h.del(`${V1}/template/${key}`)).status).toBe(200)
    expect((await h.call(`${V1}/template/${key}`)).status).toBe(404)
    const again = await h.post(`${V1}/template`, { name: 'Page', alias: 'contentPage' })
    expect(again.headers.get('umb-generated-resource')).toBe(key)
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
