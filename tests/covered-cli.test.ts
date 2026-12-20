/**
 * Story 669 at the command line: a covered page is changed with `--workspace`, which opens
 * the workspace when there is none; Main refuses it naming the workflow and that flag;
 * `--for-approval` is retired; an import leaves covered pages out, listed, unless an
 * administrator skips the workflows, on the record.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, connect, type Db, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let site: string

const cli = (args: string[]) => {
  const proc = Bun.spawnSync(['bun', BIN, ...args], {
    cwd: site,
    stdin: 'ignore',
    env: {
      ...process.env,
      CROMBOLO_DB: 'sqlite',
      CROMBOLO_SQLITE_FILE: 'site.sqlite',
      CROMBOLO_MEDIA_DIR: 'media',
      CROMBOLO_COMPONENTS_DIR: 'components',
      CROMBOLO_SCHEMA_DIR: 'schema',
      CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
      CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_PROFILES_FILE: join(site, 'profiles'),
    },
  })
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() }
}
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const refused = (args: string[], kind: keyof typeof ERROR_KINDS, ...says: string[]) => {
  const run = cli(args)
  expect(run.code, run.out + run.err).toBe(ERROR_KINDS[kind].exitCode)
  for (const words of says) expect(run.out + run.err).toContain(words)
}
type Shown = { values: Array<{ property: string; value: unknown }> }
const title = (page: string, ...more: string[]) =>
  json<Shown>('content', 'show', page, ...more).values.find((v) => v.property === 'title')?.value
const database = async <T>(work: (db: Db) => Promise<T>) => {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'editors', approvers: ['editor'] }],
})
`

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = mkdtempSync(join(process.cwd(), 'output', 'covered-cli-'))
  writeFiles(site, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(site, 'crombolo.config.ts'), 'export default {}\n')
  ok('types', 'sync')
  ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome', '--publish')
  ok('content', 'new', '/Sign in', '--type', 'contentPage', '--publish')
  ok('members', 'groups', 'new', 'Staff')
  ok('content', 'export', '--root', '/Home')
  ok('site', 'export', '--out', 'before.tgz')
  ok('content', 'update', '/Home', '--set', 'title=Changed here', '--publish')
  // Only now does a workflow cover the site's pages.
  writeFiles(site, { 'components/workflows/signOff.ts': WORKFLOW })
  ok('types', 'sync')
}, 180_000)
afterAll(() => {
  rmSync(site, { recursive: true, force: true })
})

describe('covered pages at the command line (story 669)', () => {
  test('Main refuses a covered change, naming the workflow and --workspace', () => {
    refused(
      ['content', 'update', '/Home', '--set', 'title=Nope'],
      'refused',
      'Sign-off covers "Home": make the change in a workspace.',
      '--workspace <name>',
    )
    refused(
      ['content', 'new', '/Home/Child', '--type', 'contentPage'],
      'refused',
      'Sign-off covers',
    )
    expect(title('/Home')).toBe('Changed here')
  }, 120_000)

  test('--workspace opens the workspace when there is none, and the change lands there', async () => {
    const saved = json<{ workspace: string }>(
      ...['content', 'update', '/Home', '--set', 'title=Autumn', '--workspace', 'Autumn'],
    )
    expect(saved.workspace).toBe('Autumn')
    expect(title('/Home', '--workspace', 'Autumn')).toBe('Autumn')
    expect(title('/Home')).toBe('Changed here')
    const opened = (await database((db) => new WorkspaceRepository(db).all())).find(
      (w) => w.name === 'Autumn',
    )
    expect(opened?.name).toBe('Autumn')
  }, 120_000)

  test('who may see a covered page is changed with --workspace, not in Main', () => {
    const access = ['content', 'access', 'set', '/Home', '--group', 'Staff']
    const pages = ['--login-page', '/Sign in', '--no-access-page', '/Sign in']
    refused([...access, ...pages], 'conflict', 'A workflow covers this page')
    const set = ok(...access, ...pages, '--workspace', 'Members area')
    expect(set).toContain('/Home is now for Staff')
    expect(set).toContain('In the workspace "Members area"')
    type Access = { rule: string; groups: string[] }
    expect(json<Access>('content', 'access', 'show', '/Home').rule).toBe('none')
    const cleared = json<{ changed: boolean; access: Access }>(
      ...['content', 'access', 'clear', '/Home', '--workspace', 'Members area'],
    )
    expect(cleared).toMatchObject({ changed: true, access: { rule: 'none', groups: [] } })
    refused(['content', 'access', 'clear', '/Home'], 'conflict', 'A workflow covers this page')
  }, 120_000)

  test('--for-approval is retired, saying what to use instead', () => {
    refused(
      ['content', 'publish', '/Home', '--for-approval'],
      'usage',
      '--for-approval is retired',
      '--workspace <name>',
      'crombolo workspace send',
    )
    refused(['content', 'unpublish', '/Home', '--for-approval'], 'usage', 'is retired')
  }, 60_000)

  test('a covered page is rolled back with --workspace; Main refuses it without (story 691)', () => {
    type Listed = {
      versions: Array<{ id: string; kind: string; where?: string; rolledBackTo?: string }>
    }
    const main = json<Listed>('content', 'history', '/Home').versions
    const first = main.at(-1)?.id as string
    const latest = main[0]?.id as string
    refused(
      ['content', 'rollback', '/Home', first],
      'refused',
      'Sign-off covers "Home": make the change in a workspace.',
      '--workspace <name>',
    )
    expect(title('/Home')).toBe('Changed here')
    const rolled = json<{ workspace: string; version: string }>(
      ...['content', 'rollback', '/Home', first, '--workspace', 'Undo home'],
    )
    expect(rolled).toMatchObject({ workspace: 'Undo home', version: first })
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Welcome')
    expect(title('/Home')).toBe('Changed here')
    const listed = json<Listed>('content', 'history', '/Home', '--workspace', 'Undo home').versions
    expect(listed).toHaveLength(main.length + 1)
    expect(listed[0]).toMatchObject({ where: 'workspace', kind: 'rollback' })
    expect(listed[0]?.rolledBackTo).toBeDefined()
    expect(listed.slice(1).every((v) => v.where === 'main')).toBe(true)
    const said = ok('content', 'history', '/Home', '--workspace', 'Undo home')
    expect(said).toContain('This workspace')
    expect(said).toContain('Main')
    // --dry-run changes nothing; --property brings back that property alone, in the workspace.
    const back = ['content', 'rollback', '/Home', latest, '--workspace', 'Undo home']
    expect(json<{ dryRun: boolean }>(...back, '--property', 'title', '--dry-run').dryRun).toBe(true)
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Welcome')
    ok(...back, '--property', 'title')
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Changed here')
    expect(title('/Home')).toBe('Changed here')
  }, 120_000)

  test('an import lists covered pages and leaves them out; skipping the workflows writes them, audited', async () => {
    // A whole-site file, looked at before any mode is given, lists what it would leave out.
    const looked = cli(['site', 'import', 'before.tgz'])
    expect(looked.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(looked.out).toContain('Workflows cover these')
    expect(looked.out).toContain('Home  Sign-off')
    expect(looked.out).toContain('They are left out.')

    const apply = ['site', 'apply', '--resolve-all=take-bundle']
    const dry = ok(...apply, '--dry-run')
    expect(dry).toContain('They are left out.')
    const left = json<{ leftOut: Array<{ name: string; workflow: string }> }>(...apply)
    expect(left.leftOut).toEqual([expect.objectContaining({ name: 'Home', workflow: 'Sign-off' })])
    expect(title('/Home')).toBe('Changed here')

    const skipped = json<{ leftOut: unknown[] }>(...apply, '--skip-workflows')
    expect(skipped.leftOut).toEqual([])
    expect(title('/Home')).toBe('Welcome')
    const entries = await database((db) =>
      new AuditLog(db).query({ category: 'content' }, { skip: 0, take: 50 }),
    )
    const entry = entries.items.find((e) => e.action === 'Workflows skipped')
    expect(entry?.detail).toContain('"Home" (Sign-off)')
  }, 240_000)
})
