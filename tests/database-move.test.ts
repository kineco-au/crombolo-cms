/**
 * Story 638: `crombolo database move --to postgres` moves a SQLite site onto Postgres in its own
 * folder, table by table, its people, history, workspaces and own tables with it. The copy needs a
 * Postgres server, so those tests run on the Postgres run alone (docs/testing.md); what is refused
 * before one is reached is tested on both.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  connect,
  cromboloPlan,
  type Db,
  defineSiteTables,
  migrate,
  tableRowCounts,
  tablesToCopy,
} from '@crombolo/data'
import {
  type CromboloConfig,
  closeTables,
  databaseFor,
  openTables,
  type TablesChain,
  tablesChainsFor,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { moveTarget, moveToPostgres } from '../packages/cli/src/support/database-move.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest, freshDb } from './support/db.ts'
import { bootServer } from './support/harness.ts'
import { cli, type LocalSite, localSite, serveSite } from './support/local-site.ts'

const URL = Bun.env.CROMBOLO_POSTGRES_URL ?? ''

const tables = defineSiteTables([
  {
    name: 'observations',
    release: '1.0.0',
    up: (s) => [
      s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
      s.createTable('observation', {
        id: s.uuid().primaryKey(),
        species_id: s.integer().references('species'),
        seen_at: s.timestamp(),
        verified: s.boolean().default(false),
        counted: s.decimal(10, 2).default(0),
        detail: s.json().nullable(),
      }),
    ],
  },
])

const KEY = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

function site(name: string): LocalSite {
  const made = localSite(name)
  cleanup.push(() => rmSync(made.dir, { recursive: true, force: true }))
  return made
}

const withTables = (site: LocalSite): CromboloConfig => ({ ...site.config, database: { tables } })

function ok(site: LocalSite, ...args: string[]) {
  const run = cli(site, args)
  expect(run.code, `crombolo ${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}

/** Rows in the site's own tables, written through its server. */
async function siteRows(site: LocalSite, rows: { id: string; verified: boolean }[]): Promise<void> {
  const h = await serveSite(site, { database: { tables } })
  const chains: TablesChain[] = tablesChainsFor(h.server.config)
  await openTables(h.server.db, h.server.config, chains, { provision: false })
  try {
    // biome-ignore lint/suspicious/noExplicitAny: the site's own tables
    const db = databaseFor(chains[0] as TablesChain) as any
    await db.insertInto('species').values({ id: 7, name: 'Wren' }).execute()
    for (const row of rows)
      await db
        .insertInto('observation')
        .values({
          id: row.id,
          species_id: 7,
          seen_at: new Date('2026-04-01T06:30:00.000Z'),
          verified: row.verified,
          counted: 2.5,
          detail: { by: 'the gate' },
        })
        .execute()
  } finally {
    await closeTables(chains)
    await h.db.close()
  }
}

/** Each table's rows: crombolo's in `file`, the site's own beside it. */
async function sqliteCounts(config: CromboloConfig, file = config.sqliteFile) {
  const db = await connect({ dialect: 'sqlite', file })
  const own = await connect({ dialect: 'sqlite', file: file.replace(/\.sqlite/, '.site.sqlite') })
  try {
    return {
      crombolo: await tableRowCounts(db, await tablesToCopy(db)),
      site: await tableRowCounts(own, await tablesToCopy(own)),
    }
  } finally {
    await own.close()
    await db.close()
  }
}

async function emptyTarget(): Promise<void> {
  const db = await freshDb()
  await db.close()
}

async function onTarget<T>(use: (db: Db) => Promise<T>): Promise<T> {
  const db = await connect({ dialect: 'postgres', url: URL })
  try {
    return await use(db)
  } finally {
    await db.close()
  }
}

describe('database move: refused before anything is reached (both runs)', () => {
  test('an address that is not Postgres, or that a .env would change, is a usage error', () => {
    expect(() => moveTarget('mysql://root@localhost/site')).toThrow(/not a Postgres one/)
    expect(() => moveTarget('postgres://a:"b"@localhost/site')).toThrow(/a .env would change/)
    expect(moveTarget('postgres://a:b@localhost:5432/site')).toBe(
      'postgres://a:b@localhost:5432/site',
    )
  })

  test('a running site, and a site on Postgres already, are refused, changing nothing', async () => {
    const made = site('db-move-refused')
    ok(made, 'users', 'list')
    const nowhere = 'postgres://nobody:nothing@127.0.0.1:1/none'
    await expect(moveToPostgres({ ...made.config, dialect: 'postgres' }, nowhere)).rejects.toThrow(
      'This site is on Postgres already.',
    )
    mkdirSync(join(made.dir, '.crombolo'), { recursive: true })
    writeFileSync(
      join(made.dir, '.crombolo', 'supervisor.json'),
      JSON.stringify({ pid: process.pid, child: process.pid, port: 1, startedAt: '' }),
    )
    await expect(moveToPostgres(made.config, nowhere)).rejects.toThrow('The site is running.')
    expect(existsSync(made.config.sqliteFile)).toBe(true)
    expect(existsSync(join(made.dir, '.env'))).toBe(false)
  })
})

describe('database move onto Postgres (the Postgres run)', () => {
  test.skipIf(dialectUnderTest !== 'postgres')(
    'a site with pages, media, history, people, a workspace and tables of its own moves, every row with it',
    async () => {
      const made = site('db-move')
      const live = (...args: string[]) => {
        ok(made, ...args, '--workspace', 'Setting up', '--new')
        ok(made, 'workspace', 'publish', 'Setting up', '--yes')
      }
      live('types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
      live('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home')
      live('content', 'update', '/Home', '--set', 'title=Welcome')
      live('content', 'update', '/Home', '--set', 'title=Welcome home')
      cpSync(join(ROOT, 'tests/fixtures/pixel.png'), join(made.dir, 'pixel.png'))
      live('media', 'import', join(made.dir, 'pixel.png'))
      ok(made, 'members', 'new', 'ada@example.com', '--type', 'Member', '--password')
      ok(made, 'users', 'invite', 'ed@example.com', '--group', 'editor')
      ok(made, 'workspace', 'open', 'Spring')
      ok(made, 'content', 'update', '/Home', '--set', 'title=Spring', '--workspace', 'Spring')
      await siteRows(made, [
        { id: KEY(1), verified: true },
        { id: KEY(2), verified: false },
      ])
      writeFileSync(join(made.dir, '.env'), '# the site\nCROMBOLO_DB=sqlite\nKEEP=this one\n')
      const config = withTables(made)
      const before = await sqliteCounts(config)
      for (const table of ['user_account', 'member', 'content_version', 'workspace'])
        expect(before.crombolo.find((t) => t.table === table)?.rows, table).toBeGreaterThan(0)
      await emptyTarget()

      const result = await moveToPostgres(config, URL)

      expect(result.places.map((place) => place.owner)).toEqual(['crombolo', 'site'])
      expect(result.places[0]?.tables).toEqual(before.crombolo)
      expect(result.places[1]?.tables).toEqual(before.site)
      await onTarget(async (db) => {
        // Postgres records the role that owns the site's tables, as a site made there does.
        const wanted = before.crombolo.map((t) =>
          t.table === 'key_value' ? { ...t, rows: t.rows + 1 } : t,
        )
        expect(await tableRowCounts(db, await tablesToCopy(db))).toEqual(
          expect.arrayContaining(wanted),
        )
        const media = await db.q
          .selectFrom('node')
          .select('unique_id')
          .where('node_object_type', '=', ObjectTypes.Media)
          .execute()
        expect(media).toHaveLength(1)
        const chains = tablesChainsFor(config)
        await openTables(db, config, chains, { provision: false })
        try {
          // biome-ignore lint/suspicious/noExplicitAny: the site's own tables
          const own = databaseFor(chains[0] as TablesChain) as any
          const rows = await own.selectFrom('observation').selectAll().orderBy('id').execute()
          expect(rows.map((row: { verified: boolean }) => row.verified)).toEqual([true, false])
          expect(new Date(rows[0].seen_at).toISOString()).toBe('2026-04-01T06:30:00.000Z')
          expect(rows[0].detail).toEqual({ by: 'the gate' })
        } finally {
          await closeTables(chains)
        }
      })

      expect(readFileSync(join(made.dir, '.env'), 'utf8')).toBe(
        `# the site\nCROMBOLO_DB=postgres\nKEEP=this one\nCROMBOLO_POSTGRES_URL=${URL}\n`,
      )
      expect(existsSync(config.sqliteFile)).toBe(false)
      expect(result.moved).toContain(`${config.sqliteFile}.moved`)
      expect(result.moved).toContain(join(made.dir, 'site.site.sqlite.moved'))
      const kept = await sqliteCounts(config, `${config.sqliteFile}.moved`)
      expect(kept).toEqual(before)

      // It runs there: the page is the last one published, and a new page takes a new id.
      const server = await bootServer({
        keepDatabase: true,
        config: { ...config, dialect: 'postgres' },
      })
      try {
        const home = await server.fetch(new Request('http://localhost/'))
        expect(await home.text()).toContain('Welcome home')
      } finally {
        await server.db.close()
      }
      const about = cli(
        made,
        ['content', 'new', '/About', '--type', 'contentPage', '--workspace', 'About', '--new'],
        { CROMBOLO_DB: 'postgres', CROMBOLO_POSTGRES_URL: URL },
      )
      expect(about.code, about.err).toBe(0)
      expect(existsSync(config.sqliteFile)).toBe(false)
    },
    180_000,
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'a database that is not empty is refused, changing nothing on either side',
    async () => {
      const made = site('db-move-full')
      ok(made, 'users', 'list')
      const target = await freshDb()
      await migrate(target, cromboloPlan)
      const there = await tablesToCopy(target)
      await target.close()

      await expect(moveToPostgres(made.config, URL)).rejects.toThrow(/isn't empty/)

      await onTarget(async (db) => expect(await tablesToCopy(db)).toEqual(there))
      expect(existsSync(made.config.sqliteFile)).toBe(true)
      expect(existsSync(join(made.dir, '.env'))).toBe(false)
    },
    60_000,
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'a dry run says what it would copy, and the command asks first; neither changes anything',
    async () => {
      const made = site('db-move-dry')
      ok(made, 'users', 'list')
      await emptyTarget()

      const plan = await moveToPostgres(made.config, URL, { dryRun: true })
      expect(plan.moved).toEqual([])
      expect(plan.places[0]?.tables.find((t) => t.table === 'user_account')?.rows).toBe(1)

      const env = { CROMBOLO_POSTGRES_URL: URL }
      const dry = cli(made, ['database', 'move', '--to', 'postgres', '--dry-run'], env)
      expect(dry.code, dry.err).toBe(0)
      expect(dry.out).toMatch(/^Would copy \d+ rows in \d+ tables to postgres /)
      expect(dry.out).toMatch(/^ {2}user_account +1$/m)
      const asked = cli(made, ['database', 'move', '--to', 'postgres'], env)
      expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)

      await onTarget(async (db) => expect(await tablesToCopy(db)).toEqual([]))
      expect(existsSync(made.config.sqliteFile)).toBe(true)
      expect(existsSync(join(made.dir, '.env'))).toBe(false)
    },
    60_000,
  )

  test.skipIf(dialectUnderTest !== 'postgres')(
    'a copy that fails drops what it made, and the site stays on SQLite',
    async () => {
      const made = site('db-move-fails')
      ok(made, 'users', 'list')
      // SQLite keeps any text in a uuid column; Postgres takes none that is not one.
      await siteRows(made, [{ id: 'not a uuid', verified: true }])
      await emptyTarget()

      await expect(moveToPostgres(withTables(made), URL)).rejects.toThrow(
        /The move stopped, and the site is still on SQLite/,
      )

      await onTarget(async (db) => {
        expect(await tablesToCopy(db)).toEqual([])
        const schemas = await db.query<{ name: string }>(
          "SELECT nspname AS name FROM pg_namespace WHERE nspname = 'site'",
        )
        expect(schemas).toEqual([])
      })
      expect(existsSync(made.config.sqliteFile)).toBe(true)
      expect(existsSync(join(made.dir, 'site.site.sqlite'))).toBe(true)
      expect(existsSync(join(made.dir, '.env'))).toBe(false)
    },
    60_000,
  )
})
