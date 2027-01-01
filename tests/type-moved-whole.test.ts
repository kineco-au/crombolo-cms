/** A type, data type or folder is deleted or moved whole or not at all, its template with it (story 1008). */

import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UnfinishedWorkRepository, WorkspaceFileRepository } from '@crombolo/data'
import { expectServerError } from './support/answers.ts'
import { BACKOFFICE } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { closeTypeSites, KINDS, madeKey, PAGE, typeSite } from './support/type-site.ts'

afterEach(closeTypeSites)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const TREE = `${BACKOFFICE}/crombolo/api/types`
const DATA = { what: 'data', path: 'data-type', dir: 'components/data-types', of: 'data' }
/** Every kind there is, with what Settings calls it. */
const ALL = [
  ...KINDS.filter(({ what }) => what !== 'element').map((kind) => ({
    ...kind,
    of: kind.what === 'page' ? undefined : kind.what,
  })),
  DATA,
]
type Any = (typeof ALL)[number]

const TEMPLATE = `import type { PageProps } from '@crombolo/crombolo'
import { Frame } from '../shared/frame.tsx'
import type { steady } from './steady.type.ts'

export default function Steady({ model }: PageProps<typeof steady>) {
  return <Frame>{model.name}</Frame>
}
`
const FRAME = 'export const Frame = ({ children }: { children?: any }) => <main>{children}</main>\n'

/** A site whose schema is kept in a store that can be made to fail. */
async function storedSite() {
  const held = new Map<string, string>([['schema.ts', SCHEMA_TS]])
  const store = { down: false }
  const s = await typeSite((root) => ({
    schemaCacheDir: join(root, 'schema'),
    schemaStore: {
      description: 'a test',
      async list() {
        if (store.down) throw new Error('The store is closed.')
        return [...held.keys()]
      },
      read: async (key) => held.get(key),
      write: async (key, text) => void held.set(key, text),
      remove: async (key) => void held.delete(key),
    },
  }))
  return { ...s, store, held }
}
type Site = Awaited<ReturnType<typeof typeSite>>

const ok = async (response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response
}

const makeSteady = async (s: Site, kind: Any, space?: string) =>
  madeKey(
    await ok(
      kind.of === 'data'
        ? await s.send(
            'POST',
            'data-type',
            {
              name: 'Steady',
              editorAlias: 'Umbraco.TextBox',
              editorUiAlias: 'Umb.PropertyEditorUi.TextBox',
              values: [],
            },
            space,
          )
        : await s.make(kind as (typeof KINDS)[number], 'steady', {}, space),
      201,
    ),
  )

const makeFolder = async (s: Site, kind: Any, name: string, parent?: string) =>
  madeKey(
    await ok(
      await s.send('POST', `${kind.path}/folder`, {
        name,
        ...(parent ? { parent: { id: parent } } : {}),
      }),
      201,
    ),
  )

const withTemplate = (s: Site) =>
  writeFiles(s.root, {
    'components/content-types/steady.tsx': TEMPLATE,
    'components/shared/frame.tsx': FRAME,
  })

/** The change was refused with a reason, and left everything as it was. */
async function keptWhole(s: Site, change: () => Promise<Response>, status = 500) {
  const before = await s.kept()
  const response = await change()
  const said = await response.text()
  expect(await s.kept()).toEqual(before)
  expect(response.status, said).toBe(status)
  const { detail, message } = JSON.parse(said) as { detail?: string; message?: string }
  expect(detail ?? message).toContain('Nothing was changed')
}

describe('a store that fails', () => {
  for (const kind of ALL) {
    test(`leaves a ${kind.what} type that was to be deleted`, async () => {
      const s = await storedSite()
      const key = await makeSteady(s, kind)
      const space = kind.what === 'member' ? undefined : await s.workspace()
      if (space) await ok(await s.send('DELETE', `${kind.path}/${key}`, undefined, space))
      s.store.down = true
      if (space) {
        // Published, and taken out of the store once that answers again.
        await ok(
          await s.send('POST', `${WORKSPACES}/${space}/publish`, { accept: ['data-type-removed'] }),
        )
        s.store.down = false
        await s.h.server.runScheduledWorkspaces()
        expect(await new UnfinishedWorkRepository(s.db).all()).toEqual([])
      } else {
        const remove = () => s.send('DELETE', `${kind.path}/${key}`)
        expectServerError(kind.path)
        await keptWhole(s, remove)
        s.store.down = false
        await ok(await remove())
      }
      expect(existsSync(join(s.root, kind.dir, 'steady.type.ts'))).toBe(false)
    })

    test(`leaves a ${kind.what} type, and a folder of them, where they were`, async () => {
      const s = await storedSite()
      const key = await makeSteady(s, kind)
      if (kind.path === PAGE.path) withTemplate(s)
      const shop = await makeFolder(s, kind, 'Shop')
      const other = await makeFolder(s, kind, 'Other')
      const move = () => s.send('PUT', `${kind.path}/${key}/move`, { target: { id: shop } })
      const rename = () => s.send('PUT', `${kind.path}/folder/${shop}`, { name: 'Store' })
      const into = () =>
        s.send('PUT', `${kind.path}/folder/${shop}/move`, { target: { id: other } })
      expectServerError(kind.path)
      s.store.down = true
      await keptWhole(s, move)
      s.store.down = false
      await ok(await move())
      for (const change of [rename, into]) {
        s.store.down = true
        await keptWhole(s, change)
        s.store.down = false
        await ok(await change())
      }
      expect(existsSync(join(s.root, kind.dir, 'Other', 'Store', 'steady.type.ts'))).toBe(true)
    })

    test(`leaves a ${kind.what} type, and a folder of them, where they were in Settings`, async () => {
      const s = await storedSite()
      await makeSteady(s, kind)
      if (kind.path === PAGE.path) withTemplate(s)
      const of = kind.of ? { of: kind.of } : {}
      const move = () =>
        s.send('POST', `${TREE}/tree-move`, { alias: 'steady', folder: 'Shop', ...of })
      const rename = () =>
        s.send('PUT', `${TREE}/tree-folders`, {
          kind: kind.of ?? 'pages',
          from: 'Shop',
          to: 'Store',
        })
      expectServerError('/types/tree-')
      for (const change of [move, rename]) {
        s.store.down = true
        await keptWhole(s, change)
        s.store.down = false
        await ok(await change())
      }
      expect(existsSync(join(s.root, kind.dir, 'Store', 'steady.type.ts'))).toBe(true)
      expect(existsSync(join(s.root, kind.dir, 'Shop'))).toBe(false)
    })
  }
})

describe('a file that can’t be written', () => {
  for (const kind of ALL) {
    test(`leaves a ${kind.what} type, and a folder of them, where they were`, async () => {
      const s = await typeSite()
      const key = await makeSteady(s, kind)
      if (kind.path === PAGE.path) withTemplate(s)
      // A file of this name is where the folder would go.
      const blocked = await makeFolder(s, kind, 'blocked')
      const shop = await makeFolder(s, kind, 'Shop')
      await keptWhole(
        s,
        () => s.send('PUT', `${kind.path}/${key}/move`, { target: { id: blocked } }),
        400,
      )
      await ok(await s.send('PUT', `${kind.path}/${key}/move`, { target: { id: shop } }))
      await keptWhole(
        s,
        () => s.send('PUT', `${kind.path}/folder/${shop}/move`, { target: { id: blocked } }),
        400,
      )
    })

    test(`leaves a ${kind.what} type, and a folder of them, where they were in Settings`, async () => {
      const s = await typeSite()
      await makeSteady(s, kind)
      if (kind.path === PAGE.path) withTemplate(s)
      const move = (folder: string) =>
        s.send('POST', `${TREE}/tree-move`, {
          alias: 'steady',
          folder,
          ...(kind.of ? { of: kind.of } : {}),
        })
      await keptWhole(s, () => move('blocked/inner'), 400)
      await ok(await move('Shop'))
      await keptWhole(
        s,
        () =>
          s.send('PUT', `${TREE}/tree-folders`, {
            kind: kind.of ?? 'pages',
            from: 'Shop',
            to: 'blocked/inner',
          }),
        400,
      )
    })
  }

  for (const kind of ALL.filter(({ what }) => what !== 'member'))
    test(`leaves a workspace’s ${kind.what} type as it was, deleted or moved`, async () => {
      const s = await typeSite()
      const space = await s.workspace()
      const key = await makeSteady(s, kind, space)
      const failing = async (change: () => Promise<Response>) => {
        const write = spyOn(WorkspaceFileRepository.prototype, 'write').mockImplementation(
          async () => {
            throw new Error('The disk is full.')
          },
        )
        try {
          await keptWhole(s, change)
        } finally {
          write.mockRestore()
        }
      }
      const move = () =>
        s.send(
          'POST',
          `${TREE}/tree-move`,
          { alias: 'steady', folder: 'Shop', ...(kind.of ? { of: kind.of } : {}) },
          space,
        )
      expectServerError(kind.path)
      expectServerError('/types/tree-')
      await failing(() => s.send('DELETE', `${kind.path}/${key}`, undefined, space))
      await failing(move)
      await ok(await move())
      await ok(await s.send('DELETE', `${kind.path}/${key}`, undefined, space))
    })
})

describe('a template goes with its type', () => {
  const at = (s: Site, path: string) => join(s.root, 'components/content-types', path)
  const goneTo = (s: Site, from: string, to: string) => {
    expect(existsSync(at(s, `${from}steady.tsx`))).toBe(false)
    expect(existsSync(at(s, `${from}steady.type.ts`))).toBe(false)
    expect(existsSync(at(s, `${to}steady.type.ts`))).toBe(true)
    const depth = to.split('/').length
    const text = readFileSync(at(s, `${to}steady.tsx`), 'utf8')
    expect(text).toBe(TEMPLATE.replace('../shared', `${'../'.repeat(depth)}shared`))
    expect(s.problems()).toEqual([])
  }

  test('moved, and its folder renamed and moved, through the Management API', async () => {
    const s = await typeSite()
    const key = await makeSteady(s, ALL[0] as Any)
    withTemplate(s)
    writeFiles(s.root, {
      'components/shared/teaser.tsx':
        "import Steady from '../content-types/steady.tsx'\nexport { Steady }\n",
    })
    const shop = await makeFolder(s, ALL[0] as Any, 'Shop')
    const other = await makeFolder(s, ALL[0] as Any, 'Other')
    await ok(await s.send('PUT', `document-type/${key}/move`, { target: { id: shop } }))
    goneTo(s, '', 'Shop/')
    writeFiles(s.root, { 'components/content-types/Shop/helper.ts': 'export const helps = true\n' })
    await ok(await s.send('PUT', `document-type/folder/${shop}`, { name: 'Store' }))
    goneTo(s, 'Shop/', 'Store/')
    expect(existsSync(at(s, 'Shop'))).toBe(false)
    expect(existsSync(at(s, 'Store/helper.ts'))).toBe(true)
    await ok(await s.send('PUT', `document-type/folder/${shop}/move`, { target: { id: other } }))
    goneTo(s, 'Store/', 'Other/Store/')
    expect(readFileSync(join(s.root, 'components/shared/teaser.tsx'), 'utf8')).toContain(
      "'../content-types/Other/Store/steady.tsx'",
    )
    await ok(await s.send('PUT', `document-type/${key}/move`, { target: null }))
    goneTo(s, 'Other/Store/', '')
  })

  test('and nothing is written over where one of its name is there', async () => {
    const s = await typeSite()
    const key = await makeSteady(s, ALL[0] as Any)
    withTemplate(s)
    writeFiles(s.root, { 'components/content-types/Shop/steady.tsx': '// someone’s own\n' })
    const shop = await makeFolder(s, ALL[0] as Any, 'Shop')
    await keptWhole(
      s,
      () => s.send('PUT', `document-type/${key}/move`, { target: { id: shop } }),
      400,
    )
  })

  test('and content files that name the type follow, from either', async () => {
    const s = await typeSite()
    const key = await makeSteady(s, ALL[0] as Any)
    const page = (path: string) =>
      `import { content } from '@crombolo/crombolo/schema'\nimport { steady } from '${path}'\n\nexport default content(steady, { name: 'One' })\n`
    writeFiles(s.root, { 'content/one.ts': page('../components/content-types/steady.type.ts') })
    const shop = await makeFolder(s, ALL[0] as Any, 'Shop')
    await ok(await s.send('PUT', `document-type/${key}/move`, { target: { id: shop } }))
    const text = () => readFileSync(join(s.root, 'content/one.ts'), 'utf8')
    expect(text()).toBe(page('../components/content-types/Shop/steady.type.ts'))
    await ok(await s.send('POST', `${TREE}/tree-move`, { alias: 'steady', folder: 'Other' }))
    expect(text()).toBe(page('../components/content-types/Other/steady.type.ts'))
  })
})
