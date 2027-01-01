/**
 * Story 669 at the command line: a covered page is changed in a workspace, whose
 * publish waits for approval; `--for-approval` is retired; an import carrying one is a change
 * sent for approval.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { changeKeyOf, connect, type Db, WorkspaceRepository } from '@crombolo/data'
import { extractTarball } from '@crombolo/server'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { command } from './support/command.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let site: string

const place = () => ({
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
  },
})
const cli = (args: string[]) => commandLive(args, place())
const ok = (...args: string[]) => {
  const run = cli(args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const refused = (args: string[], kind: keyof typeof ERROR_KINDS | 'waits', ...says: string[]) => {
  const run = cli(args)
  expect(run.code, run.out + run.err).toBe(
    kind === 'waits' ? OUTCOMES.conflicts_found.code : ERROR_KINDS[kind].exitCode,
  )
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

const COVERED = 'A workflow covers this workspace: send it for approval.'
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
  ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome')
  ok('content', 'new', '/Sign in', '--type', 'contentPage')
  ok('members', 'groups', 'new', 'Staff')
  // Story 695: someone who can approve, so an import can be sent (accepted below).
  ok('users', 'invite', 'editor@crombolo.local', '--group', 'editor')
  ok('content', 'export', '--root', '/Home')
  ok('site', 'export', '--out', 'before.tgz')
  ok('content', 'update', '/Home', '--set', 'title=Changed here')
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
  test('a covered change is not published without approval', () => {
    refused(['content', 'update', '/Home', '--set', 'title=Nope'], 'waits', COVERED)
    refused(['content', 'new', '/Home/Child', '--type', 'contentPage'], 'waits', COVERED)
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

  test('--workspace uses the open workspace of that name (story 716)', async () => {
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
  }, 120_000)

  test('who may see a covered page is changed in a workspace, and not published without approval', () => {
    const access = ['content', 'access', 'set', '/Home', '--group', 'Staff']
    const pages = ['--login-page', '/Sign in', '--no-access-page', '/Sign in']
    refused([...access, ...pages], 'waits', COVERED)
    const set = ok(...access, ...pages, '--workspace', 'Members area')
    expect(set).toContain('/Home is now for Staff')
    expect(set).toContain('In the workspace "Members area"')
    type Access = { rule: string; groups: string[] }
    expect(json<Access>('content', 'access', 'show', '/Home').rule).toBe('none')
    const cleared = json<{ changed: boolean; access: Access }>(
      ...['content', 'access', 'clear', '/Home', '--workspace', 'Members area'],
    )
    expect(cleared).toMatchObject({ changed: true, access: { rule: 'none', groups: [] } })
    expect(ok('content', 'access', 'clear', '/Home')).toContain('no change')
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

  test('a covered page is rolled back in a workspace, and not published without approval (story 691)', () => {
    type Listed = {
      versions: Array<{ id: string; kind: string; where?: string; rolledBackTo?: string }>
    }
    const main = json<Listed>('content', 'history', '/Home').versions
    const first = main.at(-1)?.id as string
    const latest = main[0]?.id as string
    refused(['content', 'rollback', '/Home', first], 'waits', COVERED)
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
    // Stories 851 and 1325: neither a workspace nor Main holds a draft, so none is spoken of.
    expect(said).toMatch(/\(This workspace, current\b/)
    expect(said).not.toContain('draft')
    const inMain = ok('content', 'history', '/Home')
    expect(inMain).toMatch(/\(current\b/)
    expect(inMain).not.toContain('draft')
    // --dry-run changes nothing; --property brings back that property alone, in the workspace.
    const back = ['content', 'rollback', '/Home', latest, '--workspace', 'Undo home']
    expect(json<{ dryRun: boolean }>(...back, '--property', 'title', '--dry-run').dryRun).toBe(true)
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Welcome')
    expect(ok(...back, '--property', 'title')).not.toContain('draft')
    expect(title('/Home', '--workspace', 'Undo home')).toBe('Changed here')
    expect(title('/Home')).toBe('Changed here')
  }, 120_000)

  test('an import carrying a covered page is staged whole and sent (story 695)', async () => {
    // A whole-site file, looked at before any mode is given, lists what a workflow covers.
    const looked = cli(['site', 'import', 'before.tgz'])
    expect(looked.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(looked.out).toContain('Workflows cover these')
    expect(looked.out).toContain('Home  Sign-off')
    expect(looked.out).toContain('They need approval before they are published.')

    await database((db) =>
      db.q
        .updateTable('user_account')
        .set({ is_approved: db.dialect.boolValue(true) as boolean })
        .execute(),
    )
    const sent = cli(['site', 'import', 'before.tgz', '--replace'])
    expect(sent.code, sent.out + sent.err).toBe(0)
    expect(sent.out + sent.err).toContain('Sent for approval')
    expect(sent.out).toContain(
      'is waiting for Sign-off. Main is unchanged until it is approved and published.',
    )
    const id = /It is the change ([\w-]+)/.exec(sent.out)?.[1] as string
    expect(title('/Home')).toBe('Changed here')
    const staged = (await database((db) => new WorkspaceRepository(db).all())).find(
      (w) => changeKeyOf(w) === id,
    )
    expect(staged?.stagedAsCame).toBe(true)
    expect(staged?.sent).toBe(true)

    const asJson = json<{
      workspace: { key: string; name: string } | null
      request: { key: string; workflows: string[] } | null
      leftOut?: unknown
    }>('site', 'import', 'before.tgz', '--replace', '--editable')
    expect(asJson.leftOut).toBeUndefined()
    expect(asJson.request?.workflows).toEqual(['Sign-off'])
    expect(asJson.workspace?.name).toContain('before.tgz, ')
    const editable = await database(async (db) =>
      new WorkspaceRepository(db).byKey(asJson.workspace?.key as string),
    )
    expect(editable?.stagedChanges).toBeTruthy()
    expect(editable?.stagedAsCame).toBe(false)

    // Story 731: a file whose site held a change it took from elsewhere, staged, holds it at
    // its merge: its staged change includes it.
    const elsewhere = crypto.randomUUID()
    await database((db) =>
      db.q
        .insertInto('applied_change')
        .values({
          change_key: elsewhere,
          run_id: crypto.randomUUID(),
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
    rmSync(join(site, 'components/workflows/signOff.ts'))
    ok('types', 'sync')
    ok('content', 'update', '/Home', '--set', 'title=Moved on')
    writeFiles(site, { 'components/workflows/signOff.ts': WORKFLOW })
    ok('types', 'sync')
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

  test('an import nothing covers waits as a change until that is published', async () => {
    rmSync(join(site, 'components/workflows/signOff.ts'))
    ok('types', 'sync')
    const file = join(site, 'content/pages/home.ts')
    writeFileSync(file, readFileSync(file, 'utf8').replace("'Welcome'", "'Published here'"))
    const run = command(['site', 'apply', '--resolve-all=take-bundle', '-o', 'json'], place())
    expect(run.code, run.out + run.err).toBe(0)
    const { change, request } = JSON.parse(run.out) as { change: { id: string }; request: unknown }
    expect(request).toBeNull()
    expect(title('/Home')).toBe('Moved on')
    ok('changes', 'publish', change.id, '--yes')
    expect(title('/Home')).toBe('Published here')
    writeFiles(site, { 'components/workflows/signOff.ts': WORKFLOW })
    ok('types', 'sync')
  }, 120_000)
})
