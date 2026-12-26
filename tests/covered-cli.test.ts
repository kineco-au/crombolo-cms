/**
 * Story 669 at the command line: a covered page is changed with `--workspace`, which opens
 * the workspace when there is none; Main refuses it naming the workflow and that flag;
 * `--for-approval` is retired; an import leaves covered pages out, listed, unless an
 * administrator skips the workflows, on the record.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, connect, type Db, WorkspaceRepository } from '@crombolo/data'
import { extractTarball } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let site: string

const cli = (args: string[], more: Record<string, string> = {}) => {
  return command(args, {
    cwd: site,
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
      ...more,
    },
  })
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
  // Story 695: someone who can approve, so an import can be sent (accepted below).
  ok('users', 'invite', 'editor@crombolo.local', '--group', 'editor')
  ok('content', 'export', '--root', '/Home')
  ok('site', 'export', '--out', 'before.tgz')
  ok('content', 'update', '/Home', '--set', 'title=Changed here', '--publish')
  // Story 777: before any workflow covers it, a page is changed in a workspace all the same.
  ok('content', 'update', '/Home', '--set', 'title=Uncovered', '--workspace', 'Uncovered')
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

  test('--workspace held a change to the page while nothing covered it, leaving Main as it was (story 777)', () => {
    expect(title('/Home', '--workspace', 'Uncovered')).toBe('Uncovered')
    expect(title('/Home')).toBe('Changed here')
  }, 60_000)

  test('--workspace uses the open workspace of that name; Main still refuses an administrator there (story 716)', async () => {
    ok('content', 'update', '/Home', '--set', 'title=Opened', '--workspace', 'Winter')
    const again = json<{ workspace: string }>(
      ...['content', 'update', '/Home', '--set', 'title=Winter', '--workspace', 'Winter'],
    )
    expect(again.workspace).toBe('Winter')
    const named = (await database((db) => new WorkspaceRepository(db).all())).filter(
      (w) => w.name === 'Winter',
    )
    expect(named).toHaveLength(1)
    expect(title('/Home', '--workspace', 'Winter')).toBe('Winter')
    // The back office's plain Save is no command: the command line asks for a workspace still.
    refused(['content', 'update', '/Home', '--set', 'title=Nope'], 'refused', 'Sign-off covers')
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
    // Story 851: a workspace holds no draft, so none is spoken of there; Main's words stand.
    expect(said).toMatch(/\(This workspace, current\b/)
    expect(said).not.toContain('draft')
    expect(ok('content', 'history', '/Home')).toContain('(the draft')
    // --dry-run changes nothing; --property brings back that property alone, in the workspace.
    const back = ['content', 'rollback', '/Home', latest, '--workspace', 'Undo home']
    expect(json<{ dryRun: boolean }>(...back, '--property', 'title', '--dry-run').dryRun).toBe(true)
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Welcome')
    expect(ok(...back, '--property', 'title')).not.toContain('draft')
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Changed here')
    expect(title('/Home')).toBe('Changed here')
  }, 120_000)

  test('an import carrying a covered page is staged whole and sent; skipping the workflows writes it, audited (story 695)', async () => {
    // A whole-site file, looked at before any mode is given, lists what a workflow covers.
    const looked = cli(['site', 'import', 'before.tgz'])
    expect(looked.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(looked.out).toContain('Workflows cover these')
    expect(looked.out).toContain('Home  Sign-off')
    expect(looked.out).toContain('The import goes into a workspace and is sent for approval.')

    await database((db) =>
      db.q
        .updateTable('user_account')
        .set({ is_approved: db.dialect.boolValue(true) as boolean })
        .execute(),
    )
    const sent = cli(['site', 'import', 'before.tgz', '--replace', '--workspace', 'Home import'])
    expect(sent.code, sent.out + sent.err).toBe(0)
    expect(sent.out + sent.err).toContain('Sent for approval')
    expect(sent.out).toContain(
      'Home import is waiting for Sign-off. Main is unchanged until it is approved.',
    )
    expect(title('/Home')).toBe('Changed here')
    const staged = await database(async (db) =>
      (await new WorkspaceRepository(db).all()).find((w) => w.name === 'Home import'),
    )
    expect(staged?.stagedAsCame).toBe(true)
    expect(staged?.sent).toBe(true)
    expect(title('/Home', '--workspace', 'Home import')).toBe('Welcome')

    const asJson = json<{
      workspace: { key: string; name: string } | null
      request: { key: string; workflows: string[] } | null
      leftOut?: unknown
    }>('site', 'import', 'before.tgz', '--replace', '--editable')
    expect(asJson.leftOut).toBeUndefined()
    expect(asJson.request?.workflows).toEqual(['Sign-off'])
    expect(asJson.workspace?.name).toContain('replace from before.tgz, ')
    const editable = await database(async (db) =>
      new WorkspaceRepository(db).byKey(asJson.workspace?.key as string),
    )
    expect(editable?.stagedChanges).toBeTruthy()
    expect(editable?.stagedAsCame).toBe(false)

    // A draft no workflow approves is written to Main as today.
    const apply = ['site', 'apply', '--resolve-all=take-bundle']
    expect(ok(...apply, '--dry-run')).toContain(
      'The import goes into a workspace and is sent for approval.',
    )
    const skipped = json<{ workspace: unknown; request: unknown; runId: string | null }>(
      ...apply,
      '--skip-workflows',
    )
    expect(skipped).toMatchObject({ workspace: null, request: null })
    expect(skipped.runId).toBeTruthy()
    expect(title('/Home')).toBe('Welcome')
    const entries = await database((db) =>
      new AuditLog(db).query({ category: 'content' }, { skip: 0, take: 50 }),
    )
    const entry = entries.items.find((e) => e.action === 'Workflows skipped')
    expect(entry?.detail).toContain('"Home" (Sign-off)')

    // Story 731: a file whose site held a change it took from elsewhere, staged, holds it at
    // its merge: its staged change includes it.
    const elsewhere = crypto.randomUUID()
    await database((db) =>
      db.q
        .insertInto('applied_change')
        .values({
          change_key: elsewhere,
          run_id: skipped.runId as string,
          name: null,
          applied_at: new Date().toISOString(),
        })
        .execute(),
    )
    ok('site', 'export', '--out', 'held.tgz')
    const unpacked = join(site, 'held-unpacked')
    await extractTarball(join(site, 'held.tgz'), unpacked)
    const listed = (
      JSON.parse(readFileSync(join(unpacked, 'changes.json'), 'utf8')) as { held: string[] }
    ).held
    expect(listed).toContain(elsewhere)
    await database((db) =>
      db.q.deleteFrom('applied_change').where('change_key', '=', elsewhere).execute(),
    )
    // Home moves on here, so the file brings a covered change.
    const home = join(site, 'content/pages/home.ts')
    const was = readFileSync(home, 'utf8')
    writeFileSync(home, was.replace("'Welcome'", "'Moved on'"))
    ok(...apply, '--skip-workflows')
    writeFileSync(home, was)
    expect(title('/Home')).toBe('Moved on')
    const held = json<{ workspace: { key: string } | null }>(
      'site',
      'import',
      'held.tgz',
      '--replace',
      '--editable',
    )
    const heldStaged = await database(async (db) =>
      new WorkspaceRepository(db).byKey(held.workspace?.key as string),
    )
    expect(heldStaged?.stagedChanges?.[0]?.includes).toEqual(listed)
  }, 240_000)

  test('under Main merge-only, --merge merges an import nothing covers at once; without it, it is left (story 700)', () => {
    // No workflow covers the pages while this is applied.
    rmSync(join(site, 'components/workflows/signOff.ts'))
    ok('types', 'sync')
    const file = join(site, 'content/pages/home.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace("'Welcome'", "'Merged here'"))
    const workspaceOnly = { CROMBOLO_MAIN_WORKSPACE_ONLY: 'true' }
    const apply = ['site', 'apply', '--resolve-all=take-bundle', '-o', 'json']
    type Answer = {
      workspace: { name: string } | null
      request: unknown
      notSent: unknown
      publishedToMain: { changeId: string } | null
    }
    const answer = (...more: string[]) => {
      const run = cli([...apply, ...more], workspaceOnly)
      expect(run.code, run.out + run.err).toBe(0)
      return JSON.parse(run.out) as Answer
    }
    const left = answer()
    expect(left).toMatchObject({ request: null, notSent: null, publishedToMain: null })
    expect(left.workspace).toBeTruthy()
    const merged = answer('--to-main')
    expect(merged).toMatchObject({ request: null, notSent: null })
    expect(merged.publishedToMain?.changeId).toBeTruthy()
    expect(title('/Home')).toBe('Merged here')
    writeFiles(site, { 'components/workflows/signOff.ts': WORKFLOW })
    ok('types', 'sync')
    // Covered: staged and not merged, as without --to-main (here left: the workspaces open above
    // conflict with it, so it is not sent).
    const covered = cli(
      ['site', 'import', 'before.tgz', '--replace', '--to-main', '-o', 'json'],
      workspaceOnly,
    )
    expect(covered.code, covered.out + covered.err).toBe(0)
    const kept = JSON.parse(covered.out) as Answer
    expect(kept.workspace).toBeTruthy()
    expect(kept.publishedToMain).toBeNull()
  }, 120_000)
})
