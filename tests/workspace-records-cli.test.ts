/**
 * Story 734: `crombolo workspace records` lists the temporary records the signed-in person's
 * own visits made in a workspace, `--kind` one kind, and `--clear` destroys them, in text and
 * as JSON; another person's are never listed nor cleared.
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let site: string

const env = {
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_WORKSPACES: 'true',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
}

function cli(args: string[]) {
  const proc = Bun.spawnSync(['bun', BIN, ...args], { cwd: site, env, stdin: 'ignore' })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json').out) as T

type Records = {
  where: string
  items: Array<{ kind: string; name: string; detail: string | null; state: string }>
  kinds: Array<{ kind: string; count: number }>
}

const OTHER = 'feed0000-0000-4000-8000-000000000734'
let workspace: { key: string; name: string }

/** Keeps a scratch record for `person`, as a post on the workspace's site would. */
function keep(person: string | null, kind: string, key: string, data: object) {
  const db = new Database(join(site, 'site.sqlite'))
  const now = new Date().toISOString()
  db.run(
    'INSERT INTO scratch_record (visit, workspace, kind, record_key, person, data, made_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [crypto.randomUUID(), workspace.key, kind, key, person, JSON.stringify(data), now, now],
  )
  db.close()
}

function adminKey(): string {
  const db = new Database(join(site, 'site.sqlite'))
  const row = db
    .query<{ key: string }, []>(
      "SELECT u.key FROM user_account u JOIN user_group_member m ON m.user_id = u.id JOIN user_group g ON g.id = m.user_group_id WHERE g.alias = 'admin' ORDER BY u.id LIMIT 1",
    )
    .get()
  db.close()
  return (row?.key ?? '').toLowerCase()
}

const page = (name: string, made: boolean) => ({
  made,
  deleted: false,
  variants: [{ culture: null, segment: null, name }],
})

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'workspace-records-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  // Migrates the site's database, as a command run first in a folder does.
  ok('types', 'sync')
  workspace = json<{ key: string; name: string }>('workspace', 'open', 'Spring sale')
  const me = adminKey()
  keep(me, 'member', 'c0c0c0c0-0000-4000-8000-000000000001', {
    made: true,
    deleted: false,
    name: 'Ada Lovelace',
    email: 'ada@example.test',
  })
  keep(me, 'page', 'c0c0c0c0-0000-4000-8000-000000000002', page('Spring offer', true))
  keep(me, 'own', 'c0c0c0c0-0000-4000-8000-000000000005', {
    kind: 'payment',
    key: 'pay-1',
    value: {},
  })
  keep(me, 'entry', 'c0c0c0c0-0000-4000-8000-000000000006', {
    made: true,
    formName: 'Trade sign-up',
    values: [{ fieldAlias: 'phone', values: ['0400 111 222'] }],
  })
  keep(me, 'session', 'member', { member: 'c0c0c0c0-0000-4000-8000-000000000001' })
  keep(OTHER, 'page', 'c0c0c0c0-0000-4000-8000-000000000003', page('Cottage', false))
  keep(null, 'page', 'c0c0c0c0-0000-4000-8000-000000000004', page('Barn', false))
}, 120_000)
afterAll(() => rmSync(site, { recursive: true, force: true }))

describe('workspace records', () => {
  test('lists the person’s own, each by name and kind, in text', () => {
    const run = ok('workspace', 'records', 'Spring sale')
    expect(run.out).toContain('member  Ada Lovelace  ada@example.test  new')
    expect(run.out).toContain('page    Spring offer  new')
    expect(run.out).not.toContain('Cottage')
    expect(run.out).not.toContain('Barn')
  }, 120_000)

  test('answers JSON, and --kind filters as the toggles do', () => {
    const all = json<Records>('workspace', 'records', 'Spring sale')
    expect(all.where).toContain('Spring sale')
    expect(all.kinds).toEqual([
      { kind: 'entry', count: 1 },
      { kind: 'member', count: 1 },
      { kind: 'page', count: 1 },
      { kind: 'payment', count: 1 },
    ])
    expect(all.items.map((r) => r.name)).toEqual([
      'Ada Lovelace',
      'Spring offer',
      'pay-1',
      'Trade sign-up',
    ])
    const members = json<Records>('workspace', 'records', 'Spring sale', '--kind', 'member')
    expect(members.items).toEqual([
      expect.objectContaining({ kind: 'member', name: 'Ada Lovelace', detail: 'ada@example.test' }),
    ])
  }, 120_000)

  test('lists a kind of the site’s own code by its key (story 733)', () => {
    const own = json<Records>('workspace', 'records', 'Spring sale', '--kind', 'payment')
    expect(own.items).toEqual([
      expect.objectContaining({ kind: 'payment', name: 'pay-1', detail: null, state: 'made' }),
    ])
    expect(ok('workspace', 'records', 'Spring sale').out).toContain('payment pay-1  new')
  }, 120_000)

  test('lists an entry by what it is listed under, with none of its answers (story 743)', () => {
    const { items } = json<Records>('workspace', 'records', 'Spring sale', '--kind', 'entry')
    expect(items).toEqual([
      expect.objectContaining({
        kind: 'entry',
        name: 'Trade sign-up',
        detail: null,
        state: 'made',
      }),
    ])
    expect(JSON.stringify(items)).not.toContain('0400')
    expect(ok('workspace', 'records', 'Spring sale').out).toContain('entry   Trade sign-up  new')
  }, 120_000)

  test('refuses a kind it does not know, --kind with --clear, and a workspace there is not', () => {
    const unknown = cli(['workspace', 'records', 'Spring sale', '--kind', 'order'])
    expect(unknown.code).toBe(2)
    expect(unknown.err + unknown.out).toContain('A kind is one of entry, member, page, payment.')
    expect(cli(['workspace', 'records', 'Spring sale', '--kind', 'page', '--clear']).code).toBe(2)
    expect(cli(['workspace', 'records', 'Nowhere']).code).toBe(5)
  }, 120_000)

  test('--clear destroys the person’s own and leaves everyone else’s', () => {
    const run = ok('workspace', 'records', 'Spring sale', '--clear')
    expect(run.out).toContain('cleared 4 temporary records')
    expect(json<Records>('workspace', 'records', 'Spring sale').items).toEqual([])
    const db = new Database(join(site, 'site.sqlite'))
    const left = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM scratch_record').get()
    db.close()
    expect(left?.n).toBe(2)
    expect(
      json<{ cleared: number }>('workspace', 'records', 'Spring sale', '--clear').cleared,
    ).toBe(0)
    expect(ok('workspace', 'records', 'Spring sale').out).toContain('no temporary records')
  }, 120_000)
})
