/**
 * Story 525: media types, member types and data types as rows of Components, each in
 * the folders of its own directory of `components/`, what ships apart, and a new one
 * made in the folder it was asked for in.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import { ContentTypeRepository, DataTypeRepository, FolderRepository } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const TYPES = `${BACKOFFICE}/crombolo/api/types`

const HERO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const heroBlock = blockType({
  name: 'Hero Block',
  properties: { heading: { type: textstring, name: 'Heading' } },
})
`
const BLOCKS = `import { dataType } from '@crombolo/crombolo/schema'
import { heroBlock } from '../content-types/heroBlock.type.ts'

export const pageBlocks = dataType({
  name: 'Page Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: heroBlock }],
})
`
const PHOTO = `import { mediaType } from '@crombolo/crombolo/schema'

export const photo = mediaType({ name: 'Photo' })
`

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/heroBlock.type.ts': HERO,
  'components/data-types/pageBlocks.type.ts': BLOCKS,
  'components/media-types/gallery/photo.type.ts': PHOTO,
}

interface Row {
  items: { alias: string; name: string; key: string; folder: string; movable: boolean }[]
  folders: string[]
  builtIns: { alias: string; name: string }[]
}

const roots: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-rows-'))
  roots.push(root)
  for (const [path, text] of Object.entries(SITE)) {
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
  const rows = async () =>
    ((await (await h.call(TYPES)).json()) as { rows: Record<'media' | 'member' | 'data', Row> })
      .rows
  const send = (path: string, method: string, body: unknown) =>
    h.call(`${TYPES}/${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const at = (path: string) => join(root, path)
  const read = (path: string) => readFileSync(at(path), 'utf8')
  const problems = () =>
    loadSchemaDirectory(at('schema'), { componentsDir: at('components') }).problems
  return { h, rows, send, at, read, problems }
}

describe('each row', () => {
  test("lists the site's own in their folders, and what ships apart", async () => {
    const { rows } = await site()
    const { media, member, data } = await rows()
    expect(media.items.map((i) => [i.alias, i.folder, i.movable])).toEqual([
      ['photo', 'gallery', true],
    ])
    expect(media.folders).toEqual(['gallery'])
    expect(media.builtIns.map((i) => i.name)).toEqual(
      expect.arrayContaining(['File', 'Folder', 'Image']),
    )
    expect(data.items.map((i) => [i.alias, i.folder])).toEqual([['pageBlocks', '']])
    expect(data.builtIns.length).toBeGreaterThan(30)
    expect(data.builtIns.some((i) => i.alias === 'pageBlocks')).toBe(false)
    expect(member.items).toEqual([])
  })
})

describe('folders and moves', () => {
  test('a folder is made, a data type moved into it with its imports, and the database follows', async () => {
    const { h, rows, send, read, at, problems } = await site()
    expect((await send('tree-folders', 'POST', { kind: 'data', path: 'Blocks' })).status).toBe(200)
    expect(existsSync(at('components/data-types/Blocks'))).toBe(true)
    const moved = await send('tree-move', 'POST', {
      of: 'data',
      alias: 'pageBlocks',
      folder: 'Blocks',
    })
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(read('components/data-types/Blocks/pageBlocks.type.ts')).toContain(
      "from '../../content-types/heroBlock.type.ts'",
    )
    expect(problems()).toEqual([])
    expect((await rows()).data.items.map((i) => i.folder)).toEqual(['Blocks'])
    const pageBlocks = await new DataTypeRepository(h.server.db).byAlias('pageBlocks')
    const folders = new FolderRepository(
      h.server.db,
      ObjectTypes.DataTypeContainer,
      ObjectTypes.DataType,
    )
    expect(await folders.pathOf(pageBlocks?.key as string)).toEqual(['Blocks'])
  })

  test('a folder renamed takes what is in it; an empty one is deleted', async () => {
    const { send, at, read } = await site()
    const renamed = await send('tree-folders', 'PUT', {
      kind: 'media',
      from: 'gallery',
      to: 'Photos',
    })
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    expect(read('components/media-types/Photos/photo.type.ts')).toBe(PHOTO)
    expect(existsSync(at('components/media-types/gallery'))).toBe(false)
    await send('tree-folders', 'POST', { kind: 'member', path: 'Staff' })
    expect(existsSync(at('schema/member-types/Staff'))).toBe(true)
    expect((await send('tree-folders', 'DELETE', { kind: 'member', path: 'Staff' })).status).toBe(
      200,
    )
    expect(existsSync(at('schema/member-types/Staff'))).toBe(false)
  })

  test('what ships does not move', async () => {
    const { send } = await site()
    expect(
      (await send('tree-move', 'POST', { of: 'media', alias: 'Image', folder: '' })).status,
    ).toBe(404)
  })
})

describe('a new one made from a folder', () => {
  test('a media type is saved into it', async () => {
    const { h, read } = await site()
    const made = await h.post(`${V1}/media-type`, {
      alias: 'clip',
      name: 'Clip',
      icon: 'icon-video',
      description: null,
      allowedAsRoot: true,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      collection: null,
      properties: [],
      containers: [],
      compositions: [],
      allowedMediaTypes: [],
      parent: null,
      crombolo: { folder: 'gallery' },
    })
    expect(made.status, await made.clone().text()).toBe(201)
    expect(read('components/media-types/gallery/clip.type.ts')).toContain('mediaType({')
    const clip = await new ContentTypeRepository(h.server.db, { kind: 'media' }).byAlias('clip')
    const folders = new FolderRepository(
      h.server.db,
      ObjectTypes.MediaTypeContainer,
      ObjectTypes.MediaType,
    )
    expect(await folders.pathOf(clip?.key as string)).toEqual(['gallery'])
  })

  test('a data type is saved into it, made where it is only on disk', async () => {
    const { h, read } = await site()
    const made = await h.post(`${V1}/data-type`, {
      name: 'Short Text',
      editorAlias: 'Umbraco.TextBox',
      editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
      values: [],
      parent: null,
      crombolo: { folder: 'Text' },
    })
    expect(made.status, await made.clone().text()).toBe(201)
    expect(read('components/data-types/Text/shortText.type.ts')).toContain('dataType({')
    const shortText = await new DataTypeRepository(h.server.db).byAlias('shortText')
    const folders = new FolderRepository(
      h.server.db,
      ObjectTypes.DataTypeContainer,
      ObjectTypes.DataType,
    )
    expect(await folders.pathOf(shortText?.key as string)).toEqual(['Text'])
  })
})
