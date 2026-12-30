/**
 * Story 523: a new content type is made of the kind chosen, in the folder it was made
 * from, as the back office's create says beside Umbraco's own body.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { newTypePlace } from '@crombolo/api-management'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, FolderRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-create-'))
  roots.push(root)
  const files = { 'schema/schema.ts': SCHEMA_TS, 'components/content-types/Shop/.keep': '' }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
    },
  })
  open.push(h)
  const make = (alias: string, extra: Record<string, unknown> = {}) =>
    h.post(`${V1}/document-type`, {
      alias,
      name: alias,
      icon: 'icon-document',
      description: null,
      allowedAsRoot: false,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      allowedInLibrary: false,
      collection: null,
      cleanup: {
        preventCleanup: false,
        keepAllVersionsNewerThanDays: null,
        keepLatestVersionPerDayForDays: null,
      },
      properties: [],
      containers: [],
      compositions: [],
      allowedDocumentTypes: [],
      allowedTemplates: [],
      defaultTemplate: null,
      parent: null,
      ...extra,
    })
  const at = (path: string) => join(root, path)
  const read = (path: string) => readFileSync(at(path), 'utf8')
  const problems = () =>
    loadSchemaDirectory(at('schema'), { componentsDir: at('components') }).problems
  return { h, make, at, read, problems }
}

describe('what a create says of the new type', () => {
  test('its kind and folder, and nothing for a body without them', () => {
    expect(newTypePlace({})).toBeUndefined()
    expect(newTypePlace({ crombolo: { kind: 'composition', folder: ' Shop ' } })).toEqual({
      kind: 'composition',
      folder: 'Shop',
    })
    expect(newTypePlace({ crombolo: { kind: 'other', folder: 3 } })).toBeUndefined()
  })
})

describe('a new content type', () => {
  test('a composition chosen is written as one', async () => {
    const { make, read, problems } = await site()
    const made = await make('byline', { crombolo: { kind: 'composition' } })
    expect(made.status, await made.clone().text()).toBe(201)
    expect(read('components/content-types/byline.type.ts')).toContain(
      'export const byline = composition({',
    )
    expect(problems()).toEqual([])
  })

  test('each kind, in the folder it was made from, which may be only on disk', async () => {
    const { h, make, read, at, problems } = await site()
    const page = await make('promo', { crombolo: { kind: 'page', folder: 'Shop' } })
    expect(page.status, await page.clone().text()).toBe(201)
    const block = await make('banner', {
      isElement: true,
      crombolo: { kind: 'block', folder: 'Shop' },
    })
    expect(block.status, await block.clone().text()).toBe(201)
    expect(read('components/content-types/Shop/promo.type.ts')).toContain('pageType({')
    expect(read('components/content-types/Shop/banner.type.ts')).toContain('blockType({')
    expect(existsSync(at('components/content-types/promo.type.ts'))).toBe(false)
    expect(problems()).toEqual([])
    const promo = await new ContentTypeRepository(h.server.db).byAlias('promo')
    const folders = new FolderRepository(
      h.server.db,
      ObjectTypes.DocumentTypeContainer,
      ObjectTypes.DocumentType,
    )
    expect(await folders.pathOf(promo?.key as string)).toEqual(['Shop'])
  })

  test('without either, as before', async () => {
    const { make, read } = await site()
    expect((await make('plain')).status).toBe(201)
    expect(read('components/content-types/plain.type.ts')).toContain('pageType({')
  })
})
