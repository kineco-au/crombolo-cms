/** A type that can't be made leaves nothing behind it, and one left without a file can be put right (story 1005). */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type ContentTypeKind,
  ContentTypeRepository,
  DataTypeRepository,
  WorkspaceFileRepository,
} from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { expectServerError } from './support/answers.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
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

interface Kind {
  what: string
  path: string
  store: ContentTypeKind
  dir: string
  more?: Record<string, unknown>
}
const PAGE: Kind = {
  what: 'page',
  path: 'document-type',
  store: 'document',
  dir: 'components/content-types',
}
const KINDS: readonly Kind[] = [
  PAGE,
  { ...PAGE, what: 'element', more: { isElement: true } },
  { what: 'media', path: 'media-type', store: 'media', dir: 'components/media-types' },
  { what: 'member', path: 'member-type', store: 'member', dir: 'schema/member-types' },
]
const IN_A_WORKSPACE = KINDS.filter(({ what }) => what !== 'member')
/** Each can't be written as `export const <alias>`, or not as a file of its own. */
const BAD = ['', 'has space', '1st', 'half-made', '../outside', 'class', 'default']

async function site(config: Partial<CromboloConfig> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-refused-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    // A file where a folder would go, so nothing can be written in it.
    'components/content-types/blocked': '',
    'components/media-types/blocked': '',
    'components/data-types/blocked': '',
    'schema/member-types/blocked': '',
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const db = h.server.db
  // An error the handler throws is answered 500, as the served site answers it.
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h
      .call(path.startsWith('/') ? path : `${V1}/${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      .catch((error: unknown) => new Response(String(error), { status: 500 }))
  const make = (kind: Kind, alias: string, more: Record<string, unknown> = {}, space?: string) =>
    send('POST', kind.path, { alias, name: `A ${kind.what}`, ...kind.more, ...more }, space)
  const files = () => {
    const found: Record<string, string> = {}
    for (const dir of ['schema', 'components'])
      for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true }))
        if (entry.isFile()) {
          const file = join(entry.parentPath, entry.name)
          found[file.slice(root.length + 1)] = readFileSync(file, 'utf8')
        }
    return found
  }
  const rows = async () =>
    (
      await db.query<Record<string, unknown>>(
        `SELECT 'type' AS kind, ct.alias AS name, ct.workspace_id AS space FROM content_type ct
         UNION ALL SELECT 'data', n.text, NULL FROM data_type d JOIN node n ON n.id = d.node_id
         UNION ALL SELECT 'file', path, workspace_id FROM workspace_file
         UNION ALL SELECT 'folder', text, NULL FROM node
           WHERE id NOT IN (SELECT node_id FROM content_type) AND id NOT IN (SELECT node_id FROM data_type)`,
      )
    )
      .map((row) => JSON.stringify(row))
      .sort()
  const kept = async () => ({ files: files(), rows: await rows() })
  const workspace = async () => {
    const response = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Draft' })
    expect(response.status, await response.clone().text()).toBe(201)
    const { key } = (await response.json()) as { key: string }
    // Its types are built on its first write, which is not the refused one's doing.
    const first = await make(PAGE, 'earlier', {}, key)
    expect(first.status, await first.clone().text()).toBe(201)
    return key
  }
  const problems = () =>
    loadSchemaDirectory(join(root, 'schema'), { componentsDir: join(root, 'components') }).problems
  /** A type as an earlier release left it: its row, and no file. */
  const left = async (kind: Kind, alias: string) => {
    const good = await make(kind, 'pattern')
    expect(good.status, await good.clone().text()).toBe(201)
    const types = new ContentTypeRepository(db, { kind: kind.store })
    const pattern = await types.byAlias('pattern')
    if (!pattern) throw new Error('the type was not made')
    const key = crypto.randomUUID()
    await types.save({ ...pattern, key, alias, name: 'Left' })
    return { key, pattern: pattern.key, types }
  }
  return { h, db, root, send, make, files, kept, workspace, problems, left }
}

const madeKey = (response: Response) => response.headers.get('umb-generated-resource') as string

async function refusedNaming(response: Response, alias: string) {
  const said = await response.text()
  expect(response.status, said).toBe(400)
  const { detail } = JSON.parse(said) as { detail: string }
  expect(detail).toContain(alias === '' ? 'needs an alias' : `"${alias}"`)
}

describe('an alias that cannot be a type’s', () => {
  for (const kind of KINDS)
    for (const alias of BAD)
      test(`"${alias}" makes no ${kind.what} type in Main, and says why`, async () => {
        const s = await site()
        const before = await s.kept()
        const response = await s.make(kind, alias)
        expect(await s.kept()).toEqual(before)
        await refusedNaming(response, alias)
      })

  for (const kind of IN_A_WORKSPACE)
    test(`makes no ${kind.what} type in a workspace, and says why`, async () => {
      const s = await site()
      const space = await s.workspace()
      const before = await s.kept()
      for (const alias of BAD) {
        const response = await s.make(kind, alias, {}, space)
        expect(await s.kept()).toEqual(before)
        await refusedNaming(response, alias)
      }
    })

  for (const kind of KINDS)
    test(`is given to no ${kind.what} type there is`, async () => {
      const s = await site()
      const made = await s.make(kind, 'steady')
      expect(made.status, await made.clone().text()).toBe(201)
      const key = madeKey(made)
      const read = await (await s.send('GET', `${kind.path}/${key}`)).json()
      const before = await s.kept()
      for (const alias of BAD) {
        const response = await s.send('PUT', `${kind.path}/${key}`, { ...read, alias })
        expect(await s.kept()).toEqual(before)
        await refusedNaming(response, alias)
      }
    })

  test('is given to no type in a workspace', async () => {
    const s = await site()
    const space = await s.workspace()
    const key = madeKey(await s.make(PAGE, 'steady', {}, space))
    const read = await (await s.send('GET', `document-type/${key}`, undefined, space)).json()
    const before = await s.kept()
    for (const alias of BAD) {
      const response = await s.send('PUT', `document-type/${key}`, { ...read, alias }, space)
      expect(await s.kept()).toEqual(before)
      await refusedNaming(response, alias)
    }
  })

  for (const kind of KINDS)
    test(`is not copied into another ${kind.what} type`, async () => {
      const s = await site()
      const { key } = await s.left(kind, 'has space')
      const before = await s.kept()
      const response = await s.send('POST', `${kind.path}/${key}/copy`, { target: null })
      expect(await s.kept()).toEqual(before)
      await refusedNaming(response, 'has spaceCopy')
    })

  test('is refused on a site with no files too, and one a type has already is kept', async () => {
    const s = await site({ schemaDir: join(process.cwd(), 'output', 'no-such-schema') })
    await refusedNaming(await s.make(PAGE, 'half-made'), 'half-made')
    const types = new ContentTypeRepository(s.db)
    const good = madeKey(await s.make(PAGE, 'steady'))
    const pattern = await types.byKey(good)
    if (!pattern) throw new Error('the type was not made')
    const key = crypto.randomUUID()
    await types.save({ ...pattern, key, alias: 'long-kept', name: 'Kept' })
    const read = (await (await s.send('GET', `document-type/${key}`)).json()) as object
    const saved = await s.send('PUT', `document-type/${key}`, { ...read, name: 'Renamed' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await types.byKey(key))?.name).toBe('Renamed')
  })
})

describe('a data type, whose alias is made from its name', () => {
  for (const name of ['Class', 'default', 'New', '1st', '!!!', '../outside'])
    test(`called "${name}" has a file that can be read and imported`, async () => {
      const s = await site()
      const before = Object.keys(s.files())
      const response = await s.send('POST', 'data-type', {
        name,
        editorAlias: 'Umbraco.TextBox',
        editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
        values: [],
      })
      expect(response.status, await response.clone().text()).toBe(201)
      const [file, ...others] = Object.keys(s.files()).filter((one) => !before.includes(one))
      expect(others).toEqual([])
      expect(file).toStartWith('components/data-types/')
      // A name TypeScript keeps for itself is a file nothing can load.
      new Bun.Transpiler({ loader: 'ts' }).scan(s.files()[file as string] as string)
      expect(s.problems()).toEqual([])
      const copied = await s.send('POST', `data-type/${madeKey(response)}/copy`, { target: null })
      expect(copied.status, await copied.clone().text()).toBe(201)
      expect(s.problems()).toEqual([])
    })
})

test('a data type called "Class" in a workspace has a file that can be read and imported', async () => {
  const s = await site()
  const space = await s.workspace()
  const response = await s.send('POST', 'data-type', { ...DATA, name: 'Class' }, space)
  expect(response.status, await response.clone().text()).toBe(201)
  const { rows } = await s.kept()
  expect(rows.filter((row) => row.includes('components/data-types/'))).toEqual([
    expect.stringContaining('components/data-types/dataTypeClass.type.ts'),
  ])
})

const DATA = {
  name: 'Stopped',
  editorAlias: 'Umbraco.TextBox',
  editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
  values: [],
}

describe('a file that can’t be written', () => {
  for (const kind of KINDS)
    test(`leaves no ${kind.what} type, no folder and no new version`, async () => {
      const s = await site()
      expectServerError(kind.path)
      const before = await s.kept()
      const response = await s.make(kind, 'stopped', { crombolo: { folder: 'blocked' } })
      expect(response.status).toBe(500)
      expect(await s.kept()).toEqual(before)
      const again = await s.make(kind, 'stopped')
      expect(again.status, await again.clone().text()).toBe(201)
      expect(existsSync(join(s.root, kind.dir, 'stopped.type.ts'))).toBe(true)
    })

  test('leaves no data type', async () => {
    const s = await site()
    expectServerError('data-type')
    const before = await s.kept()
    const response = await s.send('POST', 'data-type', {
      ...DATA,
      crombolo: { folder: 'blocked' },
    })
    expect(response.status).toBe(500)
    expect(await s.kept()).toEqual(before)
    const again = await s.send('POST', 'data-type', DATA)
    expect(again.status, await again.clone().text()).toBe(201)
  })

  test('leaves a renamed type as it was, its file and the version with it', async () => {
    const s = await site()
    const key = madeKey(await s.make(PAGE, 'steady'))
    const read = (await (await s.send('GET', `document-type/${key}`)).json()) as object
    // Someone's own file, which a rename must not write over.
    writeFiles(s.root, { 'components/content-types/moved.type.ts/note.txt': '' })
    const before = await s.kept()
    const response = await s.send('PUT', `document-type/${key}`, { ...read, alias: 'moved' })
    const said = await response.text()
    expect(await s.kept()).toEqual(before)
    expect(response.status, said).toBe(400)
    expect(said).toContain('already there')
  })

  test('leaves nothing in the store a site keeps its schema in', async () => {
    let down = false
    const kept = new Map<string, string>([['schema.ts', SCHEMA_TS]])
    const cache = mkdtempSync(join(process.cwd(), 'output', 'type-refused-store-'))
    dirs.push(cache)
    const s = await site({
      schemaCacheDir: cache,
      schemaStore: {
        description: 'a test',
        list: async () => [...kept.keys()],
        read: async (key) => kept.get(key),
        async write(key, text) {
          if (down && key === 'schema.ts') throw new Error('The store is full.')
          kept.set(key, text)
        },
        async remove(key) {
          kept.delete(key)
        },
      },
    })
    const member = KINDS[3] as Kind
    const types = new ContentTypeRepository(s.db, { kind: 'member' })
    const first = await s.make(member, 'first')
    expect(first.status, await first.clone().text()).toBe(201)
    const before = new Map(kept)
    down = true
    expectServerError('The store is full.')
    expect((await s.make(member, 'stopped')).status).toBe(500)
    expect(await types.byAlias('stopped')).toBeUndefined()
    expect(existsSync(join(cache, 'member-types', 'stopped.type.ts'))).toBe(false)
    expect(kept).toEqual(before)
  })

  test('leaves no type in a workspace', async () => {
    const s = await site()
    const space = await s.workspace()
    const before = await s.kept()
    expectServerError('The disk is full.')
    const write = spyOn(WorkspaceFileRepository.prototype, 'write').mockImplementationOnce(
      async () => {
        throw new Error('The disk is full.')
      },
    )
    try {
      expect((await s.make(PAGE, 'stopped', {}, space)).status).toBe(500)
    } finally {
      write.mockRestore()
    }
    expect(await s.kept()).toEqual(before)
    const again = await s.make(PAGE, 'stopped', {}, space)
    expect(again.status, await again.clone().text()).toBe(201)
  })
})

describe('a type an earlier release left with no file', () => {
  for (const kind of KINDS)
    for (const alias of ['', 'has space']) {
      test(`a ${kind.what} type called "${alias}" can be deleted`, async () => {
        const s = await site()
        const { key, types } = await s.left(kind, alias)
        const response = await s.send('DELETE', `${kind.path}/${key}`)
        expect(response.status, await response.clone().text()).toBe(200)
        expect(await types.byKey(key)).toBeUndefined()
        expect(s.problems()).toEqual([])
      })

      test(`a ${kind.what} type called "${alias}" can be given an alias, and then has a file`, async () => {
        const s = await site()
        const { key } = await s.left(kind, alias)
        const read = (await (await s.send('GET', `${kind.path}/${key}`)).json()) as object
        // As it is, it is refused by name; it isn't saved with no file again.
        await refusedNaming(
          await s.send('PUT', `${kind.path}/${key}`, { ...read, name: 'Still left' }),
          alias,
        )
        const response = await s.send('PUT', `${kind.path}/${key}`, { ...read, alias: 'mended' })
        expect(response.status, await response.clone().text()).toBe(200)
        expect(existsSync(join(s.root, kind.dir, 'mended.type.ts'))).toBe(true)
        expect(s.problems()).toEqual([])
      })
    }

  test('does not stop another type being moved to a folder', async () => {
    const s = await site()
    const { pattern } = await s.left(PAGE, 'has space')
    const folder = await s.send('POST', 'document-type/folder', { name: 'Shop' })
    expect(folder.status, await folder.clone().text()).toBe(201)
    const moved = await s.send('PUT', `document-type/${pattern}/move`, {
      target: { id: madeKey(folder) },
    })
    expect(moved.status, await moved.clone().text()).toBe(200)
    expect(existsSync(join(s.root, PAGE.dir, 'Shop', 'pattern.type.ts'))).toBe(true)
  })

  test('is named by no other type until it has one', async () => {
    const s = await site()
    const { key } = await s.left(PAGE, 'has space')
    const before = await s.kept()
    const compositions = [{ documentType: { id: key }, compositionType: 'Composition' }]
    const response = await s.make(PAGE, 'composed', { compositions })
    expect(await s.kept()).toEqual(before)
    await refusedNaming(response, 'has space')
  })

  test('a data type can be deleted, or saved and then has a file', async () => {
    const s = await site()
    const types = new DataTypeRepository(s.db)
    const left = async (name: string) => {
      const response = await s.send('POST', 'data-type', { ...DATA, name: `${name} pattern` })
      const pattern = await types.byKey(madeKey(response))
      if (!pattern) throw new Error('the data type was not made')
      const key = crypto.randomUUID()
      await types.save({ ...pattern, key, alias: null, name })
      return key
    }
    const gone = await left('Gone')
    const deleted = await s.send('DELETE', `data-type/${gone}`)
    expect(deleted.status, await deleted.clone().text()).toBe(200)
    const kept = await left('Kept')
    const saved = await s.send('PUT', `data-type/${kept}`, { ...DATA, name: 'Kept' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(existsSync(join(s.root, 'components/data-types/kept.type.ts'))).toBe(true)
  })
})
