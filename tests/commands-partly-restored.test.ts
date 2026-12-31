/** Story 1230: what each command does on a site that a stopped restore left part one and part the other. */

import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from '@crombolo/data'
import { killedAt, ok, postgresTools, removeSites, type Site, site } from './support/backup-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { commandLive } from './support/published.ts'

setDefaultTimeout(600_000)
afterAll(removeSites)

const noTools = dialectUnderTest === 'postgres' && !postgresTools

const READS = [
  ['content', 'show', '/Home'],
  ['types', 'list'],
  ['types', 'check'],
  ['domains', 'list'],
  ['maintenance', 'status'],
  ['upgrade', 'check'],
  ['whoami'],
]
const WRITES = [
  ['content', 'update', '/Home', '--set', 'title=Lost'],
  ['types', 'new', 'content-type', 'lostPage', '--name', 'Lost', '--at-root'],
  ['maintenance', 'pause', '--reason', 'Lost'],
  ['languages', 'add', 'fr-FR'],
  ['admin', 'reset-password'],
]

/** Every row and every file of the site, but for its backups. */
async function held(s: Site): Promise<Record<string, string>> {
  const db = await connect(
    dialectUnderTest === 'postgres'
      ? { dialect: 'postgres', url: s.env.CROMBOLO_POSTGRES_URL, readOnly: true }
      : { dialect: 'sqlite', file: s.env.CROMBOLO_SQLITE_FILE, readOnly: true },
  )
  const all: Record<string, string> = {}
  try {
    const tables = await db.query<{ name: string }>(
      dialectUnderTest === 'postgres'
        ? "SELECT table_schema || '\".\"' || table_name AS name FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')"
        : "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'",
    )
    for (const { name } of tables)
      all[name] = (await db.query(`SELECT * FROM "${name}"`))
        .map((row) => JSON.stringify(row))
        .sort()
        .join('\n')
  } finally {
    await db.close()
  }
  for (const folder of ['schema', 'components'])
    if (existsSync(join(s.dir, folder)))
      for (const file of readdirSync(join(s.dir, folder), { recursive: true, withFileTypes: true }))
        if (file.isFile()) {
          const at = join(file.parentPath, file.name)
          all[at] = readFileSync(at, 'utf8')
        }
  return all
}

/** A site at “Closed”, with a backup of it at “Home”. */
async function backedUp() {
  const s = await site()
  ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
  ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home')
  const { name } = s.json<{ name: string }>('backup')
  ok(s, 'content', 'update', '/Home', '--set', 'title=Closed')
  return { s, name }
}
const newest = (s: Site) => s.json<Array<{ name: string }>>('backup', 'list')[0]?.name as string

describe.skipIf(noTools)(`a restore stopped partway (${dialectUnderTest}, story 1230)`, () => {
  test('nothing else reads or changes the site, and each says what to run', async () => {
    const { s, name } = await backedUp()
    for (const nth of [1, 2, 3, 4]) {
      await killedAt(s, 'restore:step', nth, 'restore', name, '--yes')
      const before = newest(s)
      const was = await held(s)
      const words = `Restoring ${name} was cut short, so this site is only partly restored. Run \`crombolo restore ${name}\` again, or \`crombolo restore ${before}\` to have the site as it was.`

      const wrong = [...READS, ...WRITES].flatMap((args) => {
        const { code, out, err } = s.run(...args)
        return code !== 0 && `${out}${err}`.includes(words)
          ? []
          : [`step ${nth}, ${args.join(' ')}: ${code} ${out}${err}`]
      })
      expect(wrong).toEqual([])

      const health = s.run('health')
      expect(`${health.out}${health.err}`).toContain(words)
      const mail = s.run('health', '--group', 'E-mail')
      expect(`${mail.out}${mail.err}`).toContain(words)
      const status = s.run('status', '-o', 'json')
      expect(JSON.parse(status.out).problems).toContain(words)
      expect(s.run('backup', 'list').err).toContain(words)
      expect(await held(s)).toEqual(was)

      const taken = s.run('backup', '--note', 'to look at', '--keep', '1')
      expect(taken.code, taken.err).toBe(0)
      expect(taken.err).toContain(words)
      const kept = s.json<Array<{ name: string; note: string }>>('backup', 'list')
      expect(kept.map((b) => b.name)).toEqual(expect.arrayContaining([name, before]))
      expect(kept.map((b) => b.note)).toContain('partly restored, to look at')

      ok(s, 'restore', name, '--yes')
      expect(ok(s, 'content', 'show', '/Home')).toContain('Home')
      ok(s, 'restore', before, '--yes')
      expect(ok(s, 'content', 'show', '/Home')).toContain('Closed')
    }
  })

  test('a site that wants a sign-in still wants one, and says what to run', async () => {
    const { s, name } = await backedUp()
    await killedAt(s, 'restore:step', 2, 'restore', name, '--yes')
    const signedIn = { ...s.env, CROMBOLO_CLI_ACCESS: 'sign-in' }
    const token = { ...s.env, CROMBOLO_TOKEN: 'not-a-token-of-this-site' }
    for (const env of [signedIn, token])
      for (const command of ['health', 'status']) {
        const { code, out, err } = commandLive([command], { cwd: s.dir, env })
        expect(code).not.toBe(0)
        expect(out).toBe('')
        expect(err).toContain(`crombolo restore ${name}`)
      }
  })
})

test.skipIf(dialectUnderTest !== 'sqlite')(
  'health and status answer where the database was left unreadable',
  async () => {
    const { s, name } = await backedUp()
    await killedAt(s, 'restore:step', 1, 'restore', name, '--yes')
    writeFileSync(
      s.env.CROMBOLO_SQLITE_FILE as string,
      'half a copy of a database file, '.repeat(200),
    )
    for (const command of ['health', 'status']) {
      const { out, err } = s.run(command)
      expect(`${out}${err}`).toContain(`crombolo restore ${name}`)
    }
    ok(s, 'restore', name, '--yes')
    expect(ok(s, 'content', 'show', '/Home')).toContain('Home')
  },
)

test('the commands that go on, and the one door every other goes through', () => {
  const root = join(import.meta.dir, '..', 'packages', 'cli', 'src')
  const having = (words: string) =>
    [...new Bun.Glob('**/*.ts').scanSync(root)]
      .filter((file) => readFileSync(join(root, file), 'utf8').includes(words))
      .sort()
  expect(having('static override partlyRestored = true')).toEqual([
    'commands/backup/index.ts',
    'commands/backup/list.ts',
    'commands/health.ts',
    'commands/restore.ts',
    'commands/status.ts',
  ])
  expect(having('loadSiteConfig(')).toEqual(['commands/upgrade/check.ts', 'support/site.ts'])
})
