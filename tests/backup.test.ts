/**
 * Story 637: `crombolo backup`, `backup list` and `restore` bring the whole site back, users,
 * members and settings included, and the backup a write takes first is one of them.
 */
import { Database } from 'bun:sqlite'
import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, cromboloPlan, migrate, putBackSqlite } from '@crombolo/data'
import {
  backupBefore,
  type CromboloConfig,
  listBackups,
  loadConfig,
  pgTools,
  readBackupManifest,
  restoreBackup,
  restoreProblem,
  writeBackup,
} from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const GIF = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64')

const dirs: string[] = []
const databases: string[] = []

afterAll(async () => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  if (databases.length === 0) return
  const { SQL } = await import('bun')
  const admin = new SQL({ url: Bun.env.CROMBOLO_POSTGRES_URL as string, max: 1 })
  for (const name of databases)
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {})
  await admin.close()
})

const tempDir = (name: string) => {
  const dir = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  dirs.push(dir)
  return dir
}

/** Whether this run can take a Postgres backup: pg_dump here, or Docker to run it in. */
const postgresTools =
  dialectUnderTest === 'postgres' &&
  (await pgTools().then(
    () => true,
    () => false,
  ))

/** A database of the site's own on Postgres, which a restore may replace whole. */
async function siteDatabase(): Promise<string> {
  const base = new URL(Bun.env.CROMBOLO_POSTGRES_URL as string)
  const name = `${base.pathname.slice(1)}_backup_${crypto.randomUUID().slice(0, 8)}`
  const { SQL } = await import('bun')
  const admin = new SQL({ url: base.toString(), max: 1 })
  await admin.unsafe(`CREATE DATABASE "${name}"`)
  await admin.close()
  databases.push(name)
  base.pathname = `/${name}`
  return base.toString()
}

interface Site {
  dir: string
  run(...args: string[]): { code: number; out: string; err: string }
  json<T>(...args: string[]): T
}

/** A site folder on the database under test, driven through the CLI. */
async function site(dialect = dialectUnderTest): Promise<Site> {
  const dir = tempDir('backup-site')
  writeFileSync(join(dir, 'crombolo.config.ts'), 'export default {}\n')
  mkdirSync(join(dir, 'schema'), { recursive: true })
  writeFileSync(join(dir, 'schema', 'schema.ts'), SCHEMA_TS)
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    CROMBOLO_DB: dialect,
    CROMBOLO_SQLITE_FILE: join(dir, 'crombolo.sqlite'),
    CROMBOLO_SCHEMA_DIR: join(dir, 'schema'),
    CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
    CROMBOLO_MEDIA_DIR: join(dir, 'media'),
    CROMBOLO_LOGS_DIR: join(dir, 'logs'),
    CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
    CROMBOLO_CREDENTIALS: 'file',
    CROMBOLO_CREDENTIALS_FILE: join(dir, 'credentials'),
    ...(dialect === 'postgres' ? { CROMBOLO_POSTGRES_URL: await siteDatabase() } : {}),
  }
  const run = (...args: string[]) => {
    return command(args, { cwd: dir, env })
  }
  const json = <T>(...args: string[]): T => {
    const result = run(...args, '-o', 'json')
    expect(result.code, `${args.join(' ')}\n${result.out}${result.err}`).toBe(0)
    return JSON.parse(result.out) as T
  }
  return { dir, run, json }
}

const ok = (site: Site, ...args: string[]) => {
  const result = site.run(...args)
  expect(result.code, `${args.join(' ')}\n${result.out}${result.err}`).toBe(0)
  return result.out
}

/** A SQLite site in a folder of its own, for what does not depend on the database. */
function sqliteSite(): CromboloConfig {
  const dir = tempDir('backup-sqlite')
  const file = join(dir, 'crombolo.sqlite')
  const db = new Database(file, { create: true })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('CREATE TABLE kept (value TEXT)')
  db.run("INSERT INTO kept VALUES ('first')")
  db.close()
  return loadConfig(
    { dialect: 'sqlite', sqliteFile: file, siteDir: dir, mediaDir: join(dir, 'media') },
    dir,
  )
}

const valueIn = (config: CromboloConfig) => {
  const db = new Database(config.sqliteFile)
  try {
    return (db.query('SELECT value FROM kept').get() as { value: string }).value
  } finally {
    db.close()
  }
}

describe(`a backup and a restore (${dialectUnderTest})`, () => {
  test.skipIf(dialectUnderTest === 'postgres' && !postgresTools)(
    'bring back pages, users, members, settings, files and media; the restore takes a backup first',
    async () => {
      const s = await site()
      ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
      ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home', '--publish')
      ok(s, 'users', 'invite', 'baker@example.com', '--group', 'editor')
      ok(s, 'members', 'new', 'regular@example.com', '--type', 'Member')
      ok(s, 'seo', 'set', 'siteName', 'Riverside Bakery')
      writeFileSync(join(s.dir, 'dot.gif'), GIF)
      ok(s, 'media', 'import', join(s.dir, 'dot.gif'))

      const taken = s.json<{ name: string; files: number; mediaFiles: number }>(
        'backup',
        '--note',
        'before the holidays',
      )
      expect(taken.mediaFiles).toBe(1)
      expect(taken.files).toBeGreaterThan(0)

      ok(s, 'content', 'update', '/Home', '--set', 'title=Closed', '--publish')
      ok(s, 'users', 'invite', 'temp@example.com', '--group', 'editor')
      ok(s, 'members', 'new', 'another@example.com', '--type', 'Member')
      ok(s, 'seo', 'set', 'siteName', 'Closed for the holidays')
      rmSync(join(s.dir, 'media'), { recursive: true, force: true })
      writeFileSync(join(s.dir, 'components', 'made-since.tsx'), 'export default () => null\n')

      const restored = s.json<{ restored: string; before: string; mediaFiles: number }>(
        'restore',
        '--last',
        '--yes',
      )
      expect(restored.restored).toBe(taken.name)
      expect(restored.mediaFiles).toBe(1)

      const home = s.json<{ values: Array<{ alias: string; value: unknown }> }>(
        'content',
        'show',
        '/Home',
      )
      expect(JSON.stringify(home)).toContain('"Home"')
      expect(JSON.stringify(home)).not.toContain('"Closed"')
      const users = JSON.stringify(s.json('users', 'list'))
      expect(users).toContain('baker@example.com')
      expect(users).not.toContain('temp@example.com')
      const members = JSON.stringify(s.json('members', 'list'))
      expect(members).toContain('regular@example.com')
      expect(members).not.toContain('another@example.com')
      expect(JSON.stringify(s.json('seo', 'show'))).toContain('Riverside Bakery')
      expect(existsSync(join(s.dir, 'components', 'made-since.tsx'))).toBe(false)
      expect(existsSync(join(s.dir, 'components', 'content-types', 'contentPage.tsx'))).toBe(true)
      const media = s.json<Array<{ name: string }>>('media', 'list')
      expect(JSON.stringify(media)).toContain('dot.gif')

      const listed = s.json<Array<{ name: string; note: string }>>('backup', 'list')
      expect(listed.map((entry) => entry.name)).toEqual([restored.before, taken.name])
      expect(listed[0]?.note).toBe(`before restore of ${taken.name.replace(/\.tgz$/, '')}`)

      // The backup taken first undoes the restore.
      s.json('restore', '--last', '--yes')
      expect(JSON.stringify(s.json('content', 'show', '/Home'))).toContain('"Closed"')
      expect(JSON.stringify(s.json('users', 'list'))).toContain('temp@example.com')
    },
    180_000,
  )
})

describe('backups', () => {
  test('back up and restore only the site on this machine: a hosted site is not named', () => {
    mkdirSync(join(ROOT, 'output'), { recursive: true })
    const dir = mkdtempSync(join(ROOT, 'output', 'backup-local-'))
    try {
      for (const args of [['backup'], ['backup', 'list'], ['restore', '--last', '--yes']]) {
        const proc = command([...args, '--profile', 'production'], { cwd: dir })
        expect(proc.code, args.join(' ')).toBe(ERROR_KINDS.usage.exitCode)
        expect(proc.err).toContain('--profile')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('--keep keeps the newest, and the one being restored is never pruned', async () => {
    const config = sqliteSite()
    const first = await writeBackup(config, { note: 'first' })
    await writeBackup(config, { note: 'second' })
    const third = await writeBackup(config, { note: 'third', keep: 2 })
    expect(third.pruned).toEqual([first.name])
    expect((await listBackups(config.backupsDir)).map((entry) => entry.note)).toEqual([
      'third',
      'second',
    ])

    const oldest = (await listBackups(config.backupsDir)).at(-1)
    if (!oldest) throw new Error('no backup')
    const restored = await restoreBackup(config, oldest, { keep: 1 })
    expect(restored.before.pruned.sort()).toEqual([third.name])
    expect((await listBackups(config.backupsDir)).map((entry) => entry.note)).toEqual([
      restored.before.manifest.note,
      'second',
    ])
  })

  test('the backup before an import is listed, and restoring it puts the database back', async () => {
    const config = sqliteSite()
    const taken = await backupBefore(config, { reason: 'content-import' })
    expect(taken.kind).toBe('backup')
    const db = new Database(config.sqliteFile)
    db.run("UPDATE kept SET value = 'imported'")
    db.close()

    const [entry] = await listBackups(config.backupsDir)
    expect(entry).toMatchObject({ note: 'before site import', path: taken.path })
    await restoreBackup(config, entry as NonNullable<typeof entry>)
    expect(valueIn(config)).toBe('first')
    expect(existsSync(`${config.sqliteFile}-wal`)).toBe(false)
  })

  test('a restore puts back what was written to the write-ahead log before the backup', async () => {
    const config = sqliteSite()
    const writer = new Database(config.sqliteFile)
    try {
      writer.exec('PRAGMA wal_autocheckpoint = 0')
      writer.run("UPDATE kept SET value = 'in the log'")
      const taken = await writeBackup(config)
      writer.run("UPDATE kept SET value = 'later'")
      expect(taken.name).toBeTruthy()
    } finally {
      writer.close()
    }
    const [entry] = await listBackups(config.backupsDir)
    await restoreBackup(config, entry as NonNullable<typeof entry>)
    expect(valueIn(config)).toBe('in the log')
  })

  test('a backup is the owner’s alone, and is git-ignored in a site that did not ignore it yet', async () => {
    const config = sqliteSite()
    writeFileSync(join(config.siteDir, '.gitignore'), 'node_modules/\n.env')
    const taken = await writeBackup(config)
    expect(taken.ignored).toBe(true)
    expect(await Bun.file(join(config.siteDir, '.gitignore')).text()).toBe(
      'node_modules/\n.env\nbackups/\n',
    )
    expect((await writeBackup(config)).ignored).toBe(false)
    expect(statSync(taken.path).mode & 0o777).toBe(0o600)
    expect((await readBackupManifest(taken.path)).secretKey).toBeNull()
  })

  test('a backup of one database is refused on the other', async () => {
    const config = sqliteSite()
    const taken = await writeBackup(config)
    const manifest = await readBackupManifest(taken.path)
    expect(restoreProblem({ ...config, dialect: 'postgres' }, manifest)).toContain('SQLite')
    expect(restoreProblem(config, manifest)).toBeUndefined()
  })

  test('restore asks first, and is refused while `crombolo start` serves the site', async () => {
    const s = await site('sqlite')
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    ok(s, 'backup')
    expect(s.run('restore', '--last', '-o', 'json').code).toBe(
      ERROR_KINDS.confirmation_required.exitCode,
    )

    mkdirSync(join(s.dir, '.crombolo'), { recursive: true })
    writeFileSync(
      join(s.dir, '.crombolo', 'supervisor.json'),
      JSON.stringify({ pid: process.pid, child: process.pid, port: 9999, startedAt: '' }),
    )
    const refused = s.run('restore', '--last', '--yes')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(`${refused.out}${refused.err}`).toContain('The site is running on port 9999')
  }, 30_000)

  test('a SQLite database put back in place is as it was, full-text tables too (story 1001)', async () => {
    const dir = tempDir('put-back')
    const [file, saved] = [join(dir, 'site.sqlite'), join(dir, 'saved.sqlite')]
    const db = await connect({ dialect: 'sqlite', file })
    await migrate(db, cromboloPlan)
    const word = (key: string, text: string) =>
      db.exec('INSERT INTO key_value (key, value, update_date) VALUES (?, ?, ?)', [key, text, key])
    await word('kept', 'before')
    const fts = 'search_document_fts'
    await db.exec('PRAGMA foreign_keys = OFF')
    await db.exec(
      "INSERT INTO search_document (id, node_id, culture, name, body, fields, field_count, indexed_at) VALUES (7, 1, '', 'tulips', '', '[]', 0, '2026-01-01')",
    )
    await db.exec(`VACUUM INTO '${saved}'`)
    const all = async () => {
      const made = await db.query<{ name: string; type: string; sql: string }>(
        'SELECT name, type, sql FROM sqlite_master ORDER BY type, name',
      )
      const rows = []
      for (const { name, type } of made)
        if (type === 'table' && !name.includes('_fts_'))
          rows.push([name, await db.query(`SELECT * FROM "${name}"`)])
      const found = await db.query(`SELECT rowid AS id FROM ${fts} WHERE ${fts} MATCH 'tulips'`)
      return { made, rows, found }
    }
    const before = await all()
    expect(before.found).toEqual([{ id: 7 }])
    await db.exec("UPDATE key_value SET value = 'after'")
    await word('added', 'since')
    await db.exec('DELETE FROM search_document')
    await db.exec('CREATE TABLE added_since (id INTEGER PRIMARY KEY)')
    await db.exec('CREATE INDEX added_index ON key_value (value)')
    putBackSqlite(saved, file)
    expect(await all()).toEqual(before)
    expect(await db.query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])
    await db.close()
  }, 60_000)

  test('restore names the servers still running, and what each reads is put back under it (story 1001)', async () => {
    const s = await site('sqlite')
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    ok(s, 'backup')
    const beside = Bun.spawn(['bun', join(ROOT, 'tests/support/server-left-running.ts')], {
      env: { ...process.env, SITE_DATABASE: join(s.dir, 'crombolo.sqlite') },
      stdout: 'pipe',
    })
    try {
      const lines = beside.stdout.getReader()
      const said = async () => new TextDecoder().decode((await lines.read()).value).trim()
      expect(await said()).toBe('left: 1')
      const asked = s.run('restore', '--last')
      expect(asked.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
      expect(asked.err).toContain('web-1 (web)')
      const restored = s.json<{ servers: string[] }>('restore', '--last', '--yes')
      expect(restored.servers).toEqual(['web-1'])
      expect(await said()).toBe('left: 0')
      expect(
        new Database(join(s.dir, 'crombolo.sqlite')).query('PRAGMA integrity_check').get(),
      ).toEqual({ integrity_check: 'ok' })
    } finally {
      beside.kill()
      await beside.exited
    }
  }, 90_000)
})
