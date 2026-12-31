/**
 * Story 1263: every query builder leaves whose turn it is to its connection. Kysely's own SQLite
 * adapter lets one statement of a builder through at a time, which with the connection's queue is
 * two queues that can hold each other. docs/architecture.md, "One queue for SQLite".
 */
import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { queryFor, tablesDatabase } from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const root = join(import.meta.dir, '..')
const MADE = [
  'packages/data/src/custom-tables/handle.ts',
  'packages/data/src/query.ts',
  'packages/extension/src/runner.ts',
]

test('a query builder is made only where its adapter is ours', async () => {
  const made: string[] = []
  const plain: string[] = []
  for (const folder of ['packages', 'scripts', 'tests'])
    for await (const path of new Bun.Glob('**/*.{ts,tsx,js}').scan({ cwd: join(root, folder) })) {
      if (/(^|\/)(node_modules|dist)\//.test(path) || path === 'query-builders.test.ts') continue
      const text = await Bun.file(join(root, folder, path)).text()
      if (/new Kysely\b/.test(text)) made.push(`${folder}/${path}`)
      if (/new (SqliteAdapter|SqliteDialect)\b/.test(text)) plain.push(`${folder}/${path}`)
    }
  expect(made.sort()).toEqual(MADE)
  expect(plain).toEqual([])
})

test(`the builders on this database (${dialectUnderTest})`, async () => {
  const db = await migratedDb()
  try {
    const tables = tablesDatabase(db, { id: 'site', tables: new Map() })
    for (const builder of [queryFor(db), tables]) {
      const { adapter } = builder.getExecutor()
      expect(adapter.supportsMultipleConnections).toBe(true)
      expect(adapter.constructor.name).toBe(
        dialectUnderTest === 'postgres' ? 'PostgresAdapter' : 'QueuedSqliteAdapter',
      )
    }
  } finally {
    await db.close()
  }
})
