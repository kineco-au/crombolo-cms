/**
 * Everything that saves a definition or a component of Main as files, its server killed on the way:
 * the database and the files have all of it once it is started again, or none (story 1097).
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints, type StopPoint } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  ExtensionItemRepository,
  readAllWorkflows,
  readWorkflowsSwitch,
  UnfinishedWorkRepository,
} from '@crombolo/data'
import { sweepExtensionTypes } from '@crombolo/server'
import { createJournal } from '../packages/server/src/journal.ts'
import { filesHands, MAIN_FILES } from '../packages/server/src/main-files.ts'
import { giveSchemaFiles, schemaOfDatabase } from '../packages/server/src/site-schema.ts'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { stoppable } from './support/stops.ts'

setDefaultTimeout(600_000)

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const API = `${BACKOFFICE}/crombolo/api`
const S = "from '@crombolo/crombolo/schema'"
const enc = encodeURIComponent

const workflow = (alias: string, name: string) => `import { workflow } ${S}

export const ${alias} = workflow({
  name: '${name}',
  stages: [{ alias: 'edit', name: 'Edit', approvers: ['editor'] }],
})
`
const middleware = (
  name: string,
  order: number,
) => `import { defineRequestMiddleware } from '@crombolo/common'

export const ${name} = defineRequestMiddleware({ name: '${name}', order: ${order} }, (_request, next) => next())
`

const FILES = {
  'components/workflows/legal.ts': workflow('legal', 'Legal'),
  'components/workflows/editorial.ts': workflow('editorial', 'Editorial'),
  'components/content-types/note.tsx': 'export default () => <p>A note</p>\n',
  'components/parts/noted.tsx':
    "import Note from '../content-types/note.tsx'\n\nexport const Noted = () => <Note />\n",
  'components/parts/heading.tsx': 'export const Heading = () => <h1>One</h1>\n',
  'components/middleware/first.ts': middleware('first', 10),
  'components/middleware/second.ts': middleware('second', 20),
}

type Site = Awaited<ReturnType<typeof stoppable>>

interface Work {
  name: string
  /** What it is asked, by what is there before. */
  ask(s: Site): Promise<{ method: string; path: string; body?: unknown }>
  /** What the database has of it, and what the files have, each of which is `before` or `after`. */
  row(db: Db): Promise<unknown>
  file(text: (path: string) => string | undefined): unknown
  before: { row: unknown; file: unknown }
  after: { row: unknown; file: unknown }
  points?: StopPoint[]
}

const typeKey = async (s: Site, alias: string) =>
  (await new ContentTypeRepository(s.h.server.db).byAlias(alias))?.key
const workflowNames = async (db: Db) =>
  (await readAllWorkflows(db))
    .map(({ workflow: { name, enabled } }) => [name, enabled !== false])
    .sort()
const recorded = (path: string) => async (db: Db) =>
  (await db.q.selectFrom('change_item').select('path').where('path', '=', path).execute()).length >
  0

const BOTH = [
  ['Editorial', true],
  ['Legal', true],
]
const WORKS: Work[] = [
  {
    name: 'a workflow saved under another name',
    ask: async () => ({
      method: 'PUT',
      path: `${API}/approvals/workflows/legal`,
      body: {
        workflow: {
          alias: 'lawyers',
          name: 'Lawyers',
          appliesTo: { branches: [], contentTypes: ['contentPage'] },
          stages: [
            {
              alias: 'edit',
              name: 'Edit',
              approvers: ['editor'],
              next: [],
              position: { x: 0, y: 0 },
            },
          ],
        },
      },
    }),
    row: workflowNames,
    file: (text) => [
      text('components/workflows/legal.ts') !== undefined,
      text('components/workflows/lawyers.ts') !== undefined,
    ],
    before: { row: BOTH, file: [true, false] },
    after: {
      row: [
        ['Editorial', true],
        ['Lawyers', true],
      ],
      file: [false, true],
    },
  },
  {
    name: 'a workflow deleted',
    ask: async () => ({
      method: 'DELETE',
      path: `${API}/approvals/workflows/legal`,
      body: {},
    }),
    row: workflowNames,
    file: (text) => text('components/workflows/legal.ts') !== undefined,
    before: { row: BOTH, file: true },
    after: { row: [['Editorial', true]], file: false },
  },
  {
    name: 'a workflow turned off',
    ask: async () => ({
      method: 'POST',
      path: `${API}/approvals/switch/legal`,
      body: { on: false },
    }),
    row: workflowNames,
    file: (text) => text('components/workflows/legal.ts')?.includes('enabled: false'),
    before: { row: BOTH, file: false },
    after: {
      row: [
        ['Editorial', true],
        ['Legal', false],
      ],
      file: true,
    },
  },
  {
    name: 'workflows turned off, and their files removed',
    ask: async () => ({
      method: 'POST',
      path: `${API}/approvals/switch`,
      body: { on: false, configuration: 'remove' },
    }),
    row: async (db) => [(await readWorkflowsSwitch(db)).on, (await workflowNames(db)).length],
    file: (text) =>
      ['legal', 'editorial'].map((one) => text(`components/workflows/${one}.ts`) !== undefined),
    before: { row: [true, 2], file: [true, true] },
    after: { row: [false, 0], file: [false, false] },
  },
  {
    name: 'a definition’s own code saved',
    ask: async (s) => ({
      method: 'PUT',
      path: `${API}/types/data/${(await new DataTypeRepository(s.h.server.db).byAlias('pageBlocks'))?.key}/source`,
      body: {
        content: readFileSync(
          join(s.root, 'components/data-types/pageBlocks.type.ts'),
          'utf8',
        ).replace("name: 'Page blocks'", "name: 'Blocks of a page'"),
      },
    }),
    row: async (db) => (await new DataTypeRepository(db).byAlias('pageBlocks'))?.name,
    file: (text) => text('components/data-types/pageBlocks.type.ts')?.includes('Blocks of a page'),
    before: { row: 'Page blocks', file: false },
    after: { row: 'Blocks of a page', file: true },
  },
  {
    name: 'a type made another kind, its template kept',
    ask: async (s) => ({
      method: 'POST',
      path: `${API}/types/${await typeKey(s, 'note')}/kind`,
      body: { to: 'compositions', template: 'keep' },
    }),
    row: recorded('components/content-types/note.type.ts'),
    file: (text) => [
      text('components/content-types/note.type.ts')?.includes('composition('),
      text('components/content-types/note.tsx') !== undefined,
      text('components/shared/note.tsx') !== undefined,
      text('components/parts/noted.tsx')?.includes('shared/note.tsx'),
    ],
    before: { row: false, file: [false, true, false, false] },
    after: { row: true, file: [true, false, true, true] },
  },
  {
    name: 'an import in Settings',
    async ask(s) {
      const sent = await s.h.call(
        `${API}/schema-transfer/import?name=${enc('user-groups/critics.ts')}`,
        {
          method: 'POST',
          body: `import { userGroup } ${S}\n\nexport const critics = userGroup({ name: 'Critics', icon: 'icon-users', sections: ['site'], permissions: ['Umb.Document.Read'], languages: 'all' })\n`,
        },
      )
      expect(sent.status, await sent.clone().text()).toBe(200)
      return { method: 'POST', path: `${API}/schema-transfer/import/apply`, body: {} }
    },
    row: async (db) =>
      (await db.q.selectFrom('user_group').select('alias').where('alias', '=', 'critics').execute())
        .length,
    file: (text) => text('schema/user-groups/critics.ts') !== undefined,
    before: { row: 0, file: false },
    after: { row: 1, file: true },
  },
  {
    name: 'a component saved',
    ask: async () => ({
      method: 'PUT',
      path: `${V1}/partial-view/${enc('/parts/heading.tsx')}`,
      body: { content: 'export const Heading = () => <h1>Two</h1>\n' },
    }),
    row: recorded('components/parts/heading.tsx'),
    file: (text) => text('components/parts/heading.tsx')?.includes('Two'),
    before: { row: false, file: false },
    after: { row: true, file: true },
  },
  {
    name: 'a component renamed',
    ask: async () => ({
      method: 'PUT',
      path: `${V1}/partial-view/${enc('/parts/heading.tsx')}/rename`,
      body: { name: 'title.tsx' },
    }),
    row: async (db) => [
      await recorded('components/parts/heading.tsx')(db),
      await recorded('components/parts/title.tsx')(db),
    ],
    file: (text) =>
      ['heading', 'title'].map((one) => text(`components/parts/${one}.tsx`) !== undefined),
    before: { row: [false, false], file: [true, false] },
    after: { row: [true, true], file: [false, true] },
  },
  {
    name: 'a middleware moved',
    ask: async () => ({
      method: 'POST',
      path: `${API}/middleware/move`,
      body: { name: 'second', direction: 'up' },
    }),
    row: async (db) => [
      await recorded('components/middleware/first.ts')(db),
      await recorded('components/middleware/second.ts')(db),
    ],
    file: (text) =>
      ['first', 'second'].map(
        (one) => text(`components/middleware/${one}.ts`)?.match(/order: (\d+)/)?.[1],
      ),
    before: { row: [false, false], file: ['10', '20'] },
    after: { row: [true, true], file: ['20', '10'] },
  },
]

for (const work of WORKS)
  describe(`${work.name}, its server killed (${dialectUnderTest}, story 1097)`, () => {
    for (const [point, beside] of [
      ['definitions:committed', false],
      ['definitions:file', true],
    ] as const)
      test(`is whole or not begun, at ${point} ${beside ? 'beside another' : 'by itself'}`, async () => {
        const s = await stoppable(cleanup, beside, FILES, { schemaWritable: true })
        const asked = await work.ask(s)
        const text = (path: string) => {
          const file = join(s.root, path)
          return existsSync(file) ? readFileSync(file, 'utf8') : undefined
        }
        const look = () =>
          s.started(async (h) => ({
            row: await work.row(h.server.db),
            file: work.file(text),
            noted: (await new UnfinishedWorkRepository(h.server.db).all()).length,
          }))
        expect(
          await s.killed({ point: 'definitions:written', requests: [asked] }),
          s.answered(),
        ).toBe(true)
        expect(await look()).toEqual({ ...work.before, noted: 0 })
        expect(await s.killed({ point, requests: [asked] }), s.answered()).toBe(true)
        expect(await look()).toEqual({ ...work.after, noted: 0 })
      })
  })

/** Stopped in this process: what is in memory is lost, and the next to look finishes the rest. */
describe(`a change of files nobody asked for by hand (${dialectUnderTest}, story 1097)`, () => {
  const site = async (development: boolean) => {
    const s = await contentSite({ schemaWritable: true, development }, FILES)
    cleanup.push(s.close)
    const { db, config } = s.h.server
    const stopped = async (at: StopPoint, work: () => Promise<unknown>) => {
      const over = atStopPoints((point) => {
        if (point === at) throw new Error('It stopped.')
      })
      await work().catch(() => {})
      over()
    }
    const finished = async () => {
      const journal = createJournal(db)
      journal.register(MAIN_FILES, filesHands({ dirs: () => config }))
      await journal.finishAll()
      return (await new UnfinishedWorkRepository(db).all()).length
    }
    return { ...s, db, config, stopped, finished }
  }

  test('an extension’s type swept goes from the database, the files and what it owns together', async () => {
    const { db, config, root, stopped, finished } = await site(true)
    const types = new ContentTypeRepository(db)
    const items = new ExtensionItemRepository(db)
    const key = (await types.byAlias('note'))?.key as string
    await items.record(
      { id: 'notes', name: 'Notes', packageName: '@acme/notes' },
      [{ kind: 'content-type', key, alias: 'note' }],
      ['content-type'],
    )
    await items.remove('notes')
    const has = async () => [
      (await types.byAlias('note')) !== undefined,
      existsSync(join(root, 'components/content-types/note.type.ts')),
      (await items.removedTypes()).length,
    ]
    const sweep = () => sweepExtensionTypes(db, config)
    await stopped('definitions:written', sweep)
    expect(await finished()).toBe(0)
    expect(await has()).toEqual([true, true, 1])
    await stopped('definitions:committed', sweep)
    expect(await finished()).toBe(0)
    expect(await has()).toEqual([false, false, 0])
  })

  test('a site given its files from its database has all of them, or none', async () => {
    const { db, config, stopped, finished } = await site(false)
    const files = (await schemaOfDatabase(db)) as Map<string, string>
    const dirs = [config.schemaDir, config.componentsDir]
    for (const dir of dirs) {
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir)
    }
    await db.exec('UPDATE schema_state SET hash = NULL')
    const has = async () => [
      (await currentSchemaState(db)).hash !== null,
      dirs.flatMap((dir) =>
        readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()),
      ).length,
    ]
    const give = () => giveSchemaFiles(db, config, files)
    await stopped('definitions:written', give)
    expect(await finished()).toBe(0)
    expect(await has()).toEqual([false, 0])
    await stopped('definitions:committed', give)
    expect(await finished()).toBe(0)
    expect(await has()).toEqual([true, files.size])
  })
})
