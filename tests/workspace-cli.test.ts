/**
 * Story 386: workspaces from the command line, on a site in a folder reached through
 * the remote protocol's own routes in the command's process. A change made here with
 * `--workspace` goes into that workspace; it is diffed, checked, rendered, its conflict listed
 * with the change that made the other side and settled, merged, and reverted; a
 * workspace is pushed to another site, and that site's changes pulled back. Every
 * command says where it acts, and its exit code says why it stopped.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { REMOTE_API_PATH, seedKey } from '@crombolo/server'
import { classify } from '../packages/cli/src/classify.ts'
import { conflictPaths } from '../packages/cli/src/commands/workspace/sync.ts'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { RemoteError } from '../packages/cli/src/remote/client.ts'
import { ownSettings } from './support/own-settings.ts'
import { commandBesideLive, commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { undoneByCommand } from './support/undone.ts'

let root: string
const siteA = () => join(root, 'a')
const siteB = () => join(root, 'b')

// Relative, so a command that moves into another site's folder opens that site's.
const env = () => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})

function cli(site: string, args: string[]) {
  return commandLive(args, { cwd: site, env: env() })
}
const ok = (site: string, ...args: string[]) => {
  const run = cli(site, args)
  expect(run.code, `${args.join(' ')}\n${run.out}${run.err}`).toBe(0)
  return run
}
const json = <T>(site: string, ...args: string[]) =>
  JSON.parse(ok(site, ...args, '-o', 'json').out) as T

async function titleIn(site: string, key: string): Promise<unknown> {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const doc = await new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
    }).byKey(key)
    return doc?.values.find((v) => v.alias === 'title')?.value
  } finally {
    await db.close()
  }
}

async function membersOf(site: string, key: string): Promise<string[]> {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return (await new WorkspaceRepository(db).byKey(key))?.memberKeys ?? []
  } finally {
    await db.close()
  }
}

/** Main's title changed straight in the database, as another person's edit would. */
async function sharedEdit(site: string, key: string, title: string) {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    const docs = new DocumentRepository(db, { nodeState: { version: '1.0.0', revision: '0' } })
    const doc = await docs.byKey(key)
    if (!doc) throw new Error('no page')
    await docs.update({
      key,
      contentTypeKey: doc.contentTypeKey,
      parentKey: doc.parentKey,
      values: doc.values.map((v) => (v.alias === 'title' ? { ...v, value: title } : v)),
      variants: doc.variants.map((v) => ({ culture: v.culture, segment: v.segment, name: v.name })),
    })
    await docs.publish(key, null)
  } finally {
    await db.close()
  }
}

const HOME = () => seedKey('content/home')
const IN = ['--workspace', 'Mine']
type Listed = { where: string; items: Array<{ key: string; name: string; state: string }> }
const own = (site: string) =>
  json<Listed>(site, 'workspace', 'list').items.find(
    (w) => w.name === 'Mine' && w.state === 'open',
  ) as {
    key: string
    name: string
  }

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'workspace-cli-'))
  writeFiles(siteA(), {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(siteA(), 'crombolo.config.ts'), 'export default {}\n')
  writeFileSync(join(siteA(), '.env'), ownSettings(env()))
  writeFileSync(
    join(siteA(), 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  )
  const synced = cli(siteA(), ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  // Main's first page, made in Main.
  const made = cli(siteA(), [
    'content',
    'new',
    '/Home',
    '--type',
    'contentPage',
    '--set',
    'title=Welcome',
  ])
  expect(made.code, made.err).toBe(0)
  cpSync(siteA(), siteB(), { recursive: true })
  writeFileSync(join(root, 'profiles'), `[b]\npath = "${siteB()}"\n\n[a]\npath = "${siteA()}"\n`)
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('workspaces from the command line', () => {
  test('a change here goes into the workspace it names; diff, check and render it', async () => {
    ok(siteA(), 'content', 'update', '/Home', '--set', 'title=Spring sale', ...IN)
    expect(await titleIn(siteA(), HOME())).toBe('Welcome')
    const mine = own(siteA())
    expect(mine).toBeDefined()

    const status = json<{ where: string; changes: Array<{ name: string }> }>(
      siteA(),
      'workspace',
      'status',
      mine.key,
    )
    expect(status.where).toBe(`Crombolo › local › workspace ${mine.name}`)
    expect(status.changes.map((c) => c.name)).toEqual(['Home'])

    const diff = json<{
      pages: Array<{ fields: Array<{ field: string; mine: unknown; theirs: unknown }> }>
    }>(siteA(), 'workspace', 'diff', mine.key)
    expect(diff.pages[0]?.fields).toEqual([
      expect.objectContaining({ field: 'title||', mine: 'Spring sale', theirs: 'Welcome' }),
    ])
    const check = json<{ ok: boolean; pages: Array<{ ok: boolean }> }>(
      siteA(),
      'workspace',
      'check',
      mine.key,
    )
    expect(check.ok).toBe(true)
    expect(check.pages).toHaveLength(1)
    const rendered = json<{ status: string; html: string }>(
      siteA(),
      'workspace',
      'render',
      mine.key,
      '/',
      '--html',
    )
    expect(rendered.html).toContain('Spring sale')
  }, 120_000)

  test("pages lists each page the workspace affects; address opens the workspace's site", () => {
    const mine = own(siteA())
    const pages = json<{ where: string; items: Array<{ url: string; ok: boolean }> }>(
      siteA(),
      'workspace',
      'pages',
      mine.key,
    )
    expect(pages.where).toBe(`Crombolo › local › workspace ${mine.name}`)
    expect(pages.items).toEqual([expect.objectContaining({ url: '/', ok: true })])
    expect(ok(siteA(), 'workspace', 'pages', mine.key).out).toMatch(/ok {4}\/\s+ok \d+ ms/)
    expect(
      json<{ items: unknown[] }>(siteA(), 'workspace', 'pages', mine.key, '--failing'),
    ).toEqual(expect.objectContaining({ items: [] }))

    const opened = json<{ url: string }>(
      siteA(),
      'workspace',
      'address',
      mine.key,
      '--path',
      '/about',
    )
    expect(opened.url).toMatch(/^https?:\/\//)
    expect(ok(siteA(), 'workspace', 'address', mine.key).out).toContain('http')
    const outside = cli(siteA(), ['workspace', 'address', mine.key, '--path', 'about'])
    expect(outside.code).not.toBe(0)
    expect(outside.out + outside.err).toContain("Give a path on the workspace's site")
  }, 120_000)

  test('sync lists each file left in conflict by its path', () => {
    expect(
      conflictPaths([
        { path: 'content-types/page.type.ts', definition: true, base: 'a', mine: 'b', theirs: 'c' },
        { path: 'components/hero.tsx', definition: false, base: null, mine: 'x', theirs: 'y' },
      ] as never),
    ).toEqual(['content-types/page.type.ts', 'components/hero.tsx'])
    expect(conflictPaths(undefined)).toEqual([])
  })

  test('sync brings Main in with nothing in conflict, and refuses a workspace that is not open', () => {
    const mine = own(siteA())
    const synced = ok(siteA(), 'workspace', 'sync', mine.key)
    expect(synced.out).toContain('brought in: nothing in conflict')
    expect(
      json<{ conflicts: unknown[] }>(siteA(), 'workspace', 'sync', mine.key).conflicts,
    ).toEqual([])
    const missing = cli(siteA(), ['workspace', 'sync', 'No such workspace'])
    expect(missing.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(missing.out + missing.err).toContain('There is no open workspace "No such workspace"')
  }, 120_000)

  test('unshare takes out who share let in, by email, and refuses someone not in it', async () => {
    ok(siteA(), 'users', 'invite', 'ada@example.com', '--group', 'editor')
    const mine = own(siteA())
    expect(await membersOf(siteA(), mine.key)).toHaveLength(0)
    expect(ok(siteA(), 'workspace', 'share', mine.key, 'ada@example.com').out).toContain(
      'shared with ada@example.com',
    )
    expect(await membersOf(siteA(), mine.key)).toHaveLength(1)
    const unshared = json<{ people: string[] }>(
      siteA(),
      'workspace',
      'unshare',
      mine.key,
      'ADA@example.com',
    )
    expect(unshared.people).toEqual(['ADA@example.com'])
    expect(await membersOf(siteA(), mine.key)).toHaveLength(0)
    const again = cli(siteA(), ['workspace', 'unshare', mine.key, 'ada@example.com'])
    expect(again.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(again.out + again.err).toContain(`ada@example.com is not in "${mine.name}".`)
  }, 120_000)

  test('a conflict is listed with the other change, settled with no prompt, and merged; a dry run changes nothing', async () => {
    const mine = own(siteA())
    await sharedEdit(siteA(), HOME(), 'Edited in Main')
    const conflicted = cli(siteA(), ['workspace', 'conflicts', mine.key, '-o', 'json'])
    expect(conflicted.code).toBe(OUTCOMES.conflicts_found.code)
    const items = (
      JSON.parse(conflicted.out) as {
        items: Array<{ item: string; mine: unknown; theirs: unknown }>
      }
    ).items
    expect(items).toEqual([
      expect.objectContaining({
        item: `${HOME()}#title||`,
        mine: 'Spring sale',
        theirs: 'Edited in Main',
      }),
    ])
    // Story 1343: a publish names it and is refused, rehearsed or not.
    for (const how of ['--dry-run', '--yes']) {
      const refused = cli(siteA(), ['workspace', 'publish', mine.key, how])
      const all = refused.out + refused.err
      expect(all, how).toContain('title was changed in both the workspace and Main.')
      expect(all, how).toContain('crombolo workspace resolve')
      expect(all, how).not.toContain('undefined')
      expect(refused.code, how).toBe(OUTCOMES.conflicts_found.code)
    }
    expect(await titleIn(siteA(), HOME())).toBe('Edited in Main')

    ok(siteA(), 'workspace', 'resolve', mine.key, items[0]?.item as string, '--mine')
    expect(cli(siteA(), ['workspace', 'conflicts', mine.key]).code).toBe(0)

    const dry = json<{ published: boolean }>(siteA(), 'workspace', 'publish', mine.key, '--dry-run')
    expect(dry.published).toBe(false)
    expect(await titleIn(siteA(), HOME())).toBe('Edited in Main')
    const merged = json<{ published: boolean }>(siteA(), 'workspace', 'publish', mine.key, '--yes')
    expect(merged.published).toBe(true)
    expect(await titleIn(siteA(), HOME())).toBe('Spring sale')
  }, 120_000)

  test('changes lists the merge, and revert undoes it as a change of its own', async () => {
    const { items } = json<{ items: Array<{ id: string; kind: string }> }>(siteA(), 'changes')
    const merge = items.find((c) => c.kind === 'published-workspace') as { id: string }
    expect(merge).toBeDefined()
    await undoneByCommand((args) => cli(siteA(), [...args]), merge.id)
    expect(await titleIn(siteA(), HOME())).toBe('Edited in Main')
  }, 120_000)

  test('the conflicts of a change with no workspace are listed and settled on it (story 1333)', async () => {
    const { items } = json<{ items: Array<{ id: string; name: string }> }>(siteA(), 'changes')
    const { undoWorkspace } = json<{ undoWorkspace: string }>(
      siteA(),
      'revert',
      items[0]?.id as string,
      '--yes',
    )
    await sharedEdit(siteA(), HOME(), 'Edited since')
    const name = `Revert of ${items[0]?.name}`
    const met = cli(siteA(), ['workspace', 'conflicts', name, '-o', 'json'])
    expect(met.code, met.err).toBe(OUTCOMES.conflicts_found.code)
    const [{ item }] = (JSON.parse(met.out) as { items: [{ item: string }] }).items
    ok(siteA(), 'workspace', 'resolve', name, item, '--mine')
    expect(cli(siteA(), ['workspace', 'conflicts', undoWorkspace]).code).toBe(0)
    ok(siteA(), 'changes', 'publish', undoWorkspace, '--yes')
    expect(await titleIn(siteA(), HOME())).toBe('Spring sale')
    await sharedEdit(siteA(), HOME(), 'Edited in Main')
  }, 120_000)

  test('changes check renders what the site shares, and refuses a change it does not hold', () => {
    const { items } = json<{ items: Array<{ id: string }> }>(siteA(), 'changes')
    const checked = json<{ ok: boolean; since: string; pages: Array<{ url: string }> }>(
      siteA(),
      'changes',
      'check',
      '--since',
      items.at(-1)?.id as string,
    )
    expect(checked.ok).toBe(true)
    expect(checked.since).toBe(items.at(-1)?.id as string)
    expect(checked.pages.map((p) => p.url)).toEqual(['/'])
    const whole = json<{ ok: boolean; pages: unknown[] }>(siteA(), 'changes', 'check', '--all')
    expect(whole.pages).toHaveLength(1)
    const unknown = cli(siteA(), ['changes', 'check', '--since', crypto.randomUUID()])
    expect(unknown.code).toBe(5)
  }, 120_000)

  test('a workspace pushed to another site waits there to be merged; that site’s changes are pulled back', async () => {
    // The other site begins as this one is now, so the change applies there cleanly.
    rmSync(siteB(), { recursive: true, force: true })
    cpSync(siteA(), siteB(), { recursive: true })
    ok(siteA(), 'content', 'update', '/Home', '--set', 'title=Summer', ...IN)
    const mine = own(siteA())
    // Story 729: the copy there has a workspace of that name open, so nothing is sent.
    const listedThere = json<Listed>(siteB(), 'workspace', 'list').items
    if (!listedThere.some((w) => w.name === 'Mine' && w.state === 'open'))
      ok(siteB(), 'workspace', 'open', 'Mine')
    const taken = cli(siteA(), ['workspace', 'push', mine.key, '--to', 'b', '--yes'])
    expect(taken.code, taken.out + taken.err).not.toBe(0)
    expect(taken.out + taken.err).toContain('A workspace called "Mine" is open there already')
    expect(taken.out + taken.err).toContain('crombolo workspace rename "Mine" <new-name>')
    const theirs = json<Listed>(siteB(), 'workspace', 'list').items.find(
      (w) => w.name === 'Mine' && w.state === 'open',
    ) as { key: string }
    const renamed = json<{ name: string; was: string }>(
      siteB(),
      'workspace',
      'rename',
      theirs.key,
      'Mine on B',
    )
    expect(renamed).toMatchObject({ name: 'Mine on B', was: 'Mine' })
    const dry = cli(siteA(), ['workspace', 'push', mine.key, '--to', 'b', '--editable'])
    expect(dry.code, dry.out + dry.err).toBe(0)
    expect(dry.out).toContain('would open "Mine" there, open to work in')
    const pushed = json<{ workspace: string; name: string; editable: boolean }>(
      siteA(),
      'workspace',
      'push',
      mine.key,
      '--to',
      'b',
      '--editable',
      '--yes',
    )
    expect(pushed.workspace).toMatch(/^[0-9a-f-]{36}$/)
    expect(pushed).toMatchObject({ name: 'Mine', editable: true })
    expect(await titleIn(siteB(), HOME())).toBe('Edited in Main')
    const db = await connect({ dialect: 'sqlite', file: join(siteB(), 'site.sqlite') })
    try {
      expect(await new WorkspaceRepository(db).byKey(pushed.workspace)).toMatchObject({
        name: 'Mine',
        stagedReadOnly: false,
      })
    } finally {
      await db.close()
    }
    // A name another open workspace has, and Main's, are refused.
    const again = cli(siteB(), ['workspace', 'rename', theirs.key, 'mine'])
    expect(again.code).not.toBe(0)
    expect(again.out + again.err).toContain('Another open workspace is called "Mine"')
    expect(cli(siteB(), ['workspace', 'rename', theirs.key, 'Main']).code).not.toBe(0)
    ok(siteB(), 'workspace', 'discard', theirs.key, '--yes')
    ok(siteB(), 'workspace', 'publish', pushed.workspace, '--yes')
    expect(await titleIn(siteB(), HOME())).toBe('Summer')

    const pulled = json<{ applied: string[] }>(
      siteA(),
      'workspace',
      'pull',
      '--from',
      'b',
      '--publish',
      '--yes',
    )
    expect(pulled.applied.length).toBeGreaterThan(0)
  }, 180_000)

  test('a merge that changes nothing says so (story 782)', () => {
    ok(siteA(), 'workspace', 'open', 'Empty')
    const key = json<Listed>(siteA(), 'workspace', 'list').items.find((w) => w.name === 'Empty')
      ?.key as string
    expect(ok(siteA(), 'workspace', 'publish', key, '--dry-run').out).toContain(
      'it would change nothing in Main',
    )
    const merged = json<{ published: boolean; nothingToDo?: boolean }>(
      siteA(),
      'workspace',
      'publish',
      key,
      '--yes',
    )
    expect(merged).toMatchObject({ published: true, nothingToDo: true })
  }, 120_000)

  test('a workspace named with a comma is merged by its name, as a translation job’s is (story 613)', () => {
    ok(siteA(), 'workspace', 'open', 'Translation: Home, French (France)')
    const merged = json<{ published: boolean }>(
      siteA(),
      'workspace',
      'publish',
      'Translation: Home, French (France)',
      '--yes',
    )
    expect(merged.published).toBe(true)
  }, 120_000)

  test('main names Main: listed first, read and checked, and refused what only a workspace does (story 447)', () => {
    expect(ok(siteA(), 'workspaces').out).toContain('Main')
    const listed = json<Listed>(siteA(), 'workspace', 'list')
    expect(listed.items[0]).toMatchObject({ key: 'main', name: 'Main' })
    const rendered = json<{ where: string; status: string; html: string }>(
      siteA(),
      'workspace',
      'render',
      'main',
      '/',
      '--html',
    )
    expect(rendered.where).toBe('Crombolo › local (main)')
    expect(rendered.status).toBe('ok')
    const checked = json<{ ok: boolean; pages: Array<{ url: string }> }>(
      siteA(),
      'workspace',
      'check',
      'main',
    )
    expect(checked.pages.map((p) => p.url)).toContain('/')
    expect(json<{ items: unknown[] }>(siteA(), 'workspace', 'errors', 'main').items).toEqual([])
    const discarded = cli(siteA(), ['workspace', 'discard', 'main', '--yes'])
    expect(discarded.code).not.toBe(0)
    expect(discarded.out + discarded.err).toContain('Main cannot be discarded')
  }, 120_000)

  test('changes send-back rejects a staged workspace that conflicts and writes what goes back (story 458)', async () => {
    const siteC = join(root, 'c')
    const siteD = join(root, 'd')
    for (const copy of [siteC, siteD]) {
      rmSync(copy, { recursive: true, force: true })
      cpSync(siteA(), copy, { recursive: true })
    }
    writeFileSync(join(root, 'profiles'), `[c]\npath = "${siteC}"\n\n[d]\npath = "${siteD}"\n`)
    // Each copy's workspace begun afresh, so neither holds the other's.
    for (const copy of [siteC, siteD]) {
      const mine = own(copy)
      if (mine) ok(copy, 'workspace', 'discard', mine.key, '--yes')
    }
    ok(siteD, 'content', 'update', '/Home', '--set', 'title=On D', ...IN)
    ok(siteD, 'workspace', 'publish', own(siteD).key, '--yes')
    ok(siteC, 'content', 'update', '/Home', '--set', 'title=On C', ...IN)
    const pushed = JSON.parse(
      cli(siteC, ['workspace', 'push', own(siteC).key, '--to', 'd', '--yes', '-o', 'json']).out,
    ) as { workspace: string; conflicts: unknown[] }
    expect(pushed.conflicts.length).toBeGreaterThan(0)

    const out = join(root, 'sent-back.tgz')
    const sent = json<{ where: string; out: string; sha256: string }>(
      siteD,
      'changes',
      'send-back',
      pushed.workspace,
      '--out',
      out,
    )
    expect(sent.out).toBe(out)
    expect(new Bun.CryptoHasher('sha256').update(readFileSync(out)).digest('hex')).toBe(sent.sha256)
    // Rejected, the staged workspace is gone.
    expect(cli(siteD, ['changes', 'send-back', pushed.workspace, '--out', out]).code).not.toBe(0)
    expect(await titleIn(siteD, HOME())).toBe('On D')
  }, 180_000)

  test("changes stage names the site's member types it left out (story 680)", () => {
    const checkout = join(root, 'checkout-680')
    cpSync(join(siteA(), 'schema'), join(checkout, 'schema'), { recursive: true })
    writeFiles(checkout, {
      'schema/member-types/fan.type.ts': `import { memberType } from '@crombolo/crombolo/schema'\n\nexport const fan = memberType({\n  name: 'Fan',\n  properties: {},\n})\n`,
      'dictionary.ts': `import { dictionary } from '@crombolo/crombolo/content'\n\nexport default dictionary({ Greeting: { 'en-US': 'Hi' } })\n`,
    })
    const args = ['changes', 'stage', checkout, '--into', 'Site 680', '--source', 'ci/680']
    const line = "Member types can't be staged, so these were left out: Fan."
    const answered = json<{ memberTypes: string[]; notes: Array<{ says: string }> }>(
      siteA(),
      ...args,
      '--base',
      'now',
      '--dry-run',
    )
    expect(answered.memberTypes).toEqual(['Fan'])
    expect(answered.notes.map((n) => n.says)).toContain(line)
    expect(ok(siteA(), ...args, '--base', 'now', '--dry-run').out).toContain(line)
  })

  test('changes stage --keep-edits keeps an edit made there, here and by profile; a conflict stages nothing (story 834)', async () => {
    const siteE = join(root, 'e')
    const siteF = join(root, 'f')
    for (const copy of [siteE, siteF]) cpSync(siteB(), copy, { recursive: true })
    writeFileSync(join(root, 'profiles'), `[f]\npath = "${siteF}"\n`)
    const inMain = (site: string, ...args: string[]) => {
      const run = cli(site, args)
      expect(run.code, run.out + run.err).toBe(0)
    }
    const packed = (name: string) => {
      const out = join(root, `${name}-834.tgz`)
      ok(siteE, 'site', 'export', '--out', out)
      return out
    }
    interface Answer {
      workspace: string | null
      opened: boolean | null
      replaced: boolean | null
      kept: Array<{ name: string }>
      conflicts: Array<{ says: string; field?: string }>
    }
    const stage = (from: string, path: string, ...more: string[]) => {
      const args = ['changes', 'stage', path, '--into', 'CI 834', '--source', 'ci/834', ...more]
      const run = cli(from, args)
      return { ...run, all: run.out + run.err }
    }
    const answer = (run: { code: number; out: string; all: string }, code = 0) => {
      expect(run.code, run.all).toBe(code)
      return JSON.parse(run.out) as Answer
    }
    const CONFLICTS = OUTCOMES.conflicts_found.code
    inMain(siteE, 'content', 'new', '/About', '--type', 'contentPage', '--set', 'title=One')
    const first = packed('first')
    const opened = answer(stage(siteF, first, '--base', 'now', '--keep-edits', '-o', 'json'))
    expect(opened).toMatchObject({ opened: true, replaced: false, kept: [] })

    // Story 843: nobody has opened it, so it is replaced, and says so.
    const over = [first, '--base', 'now', '--keep-edits'] as const
    const would = stage(siteF, ...over, '--dry-run')
    expect(would.code, would.all).toBe(0)
    expect(would.out).toContain('it replaces CI 834, which nobody has opened.')
    const said = stage(siteF, ...over)
    expect(said.code, said.all).toBe(0)
    expect(said.out).toContain('replaced CI 834 (')
    expect(
      answer(stage(siteE, ...over, '--profile', 'f', '--dry-run', '-o', 'json')),
    ).toMatchObject({
      workspace: null,
      replaced: true,
    })
    const replaced = answer(stage(siteE, ...over, '--profile', 'f', '-o', 'json'))
    expect(replaced).toMatchObject({ opened: true, replaced: true, kept: [] })
    const workspace = replaced.workspace as string
    expect(workspace).not.toBe(opened.workspace)
    const db = await connect({ dialect: 'sqlite', file: join(siteF, 'site.sqlite') })
    try {
      const workspaces = new WorkspaceRepository(db)
      const held = await workspaces.byKey(workspace)
      await workspaces.setStaged(held?.id as number, held?.stagedChanges ?? [], false)
    } finally {
      await db.close()
    }
    ok(siteF, 'content', 'update', '/Home', '--set', 'title=Edited', '--workspace', 'CI 834')
    const title = (path: string) =>
      json<{ values: Array<{ property: string; value: unknown }> }>(
        siteF,
        'content',
        'show',
        path,
        '--workspace',
        'CI 834',
      ).values.find((v) => v.property === 'title')?.value

    inMain(siteE, 'content', 'update', '/About', '--set', 'title=Two')
    const second = packed('second')
    const again = ['--base', 'now', '--keep-edits']
    const dry = stage(siteF, second, ...again, '--dry-run')
    expect(dry.code, dry.all).toBe(0)
    expect(dry.out).toContain('Nothing was staged: without --dry-run it updates CI 834.')
    expect(title('/About')).toBe('One')
    // By its profile, from another site's folder.
    const there = answer(stage(siteE, second, ...again, '--profile', 'f', '-o', 'json'))
    expect(there).toMatchObject({ workspace, opened: false, replaced: false, conflicts: [] })
    expect(there.kept.map((k) => k.name)).toEqual(['Home'])
    expect([title('/About'), title('/Home')]).toEqual(['Two', 'Edited'])
    const here = stage(siteF, second, ...again)
    expect(here.code, here.all).toBe(0)
    expect(here.out).toContain('kept  Home, as edited in the workspace')
    expect(here.out).toContain('updated CI 834')

    inMain(siteE, 'content', 'update', '/Home', '--set', 'title=From CI')
    inMain(siteE, 'content', 'update', '/About', '--set', 'title=Three')
    const third = packed('third')
    for (const more of [['--dry-run'], []]) {
      const refused = answer(stage(siteF, third, ...again, ...more, '-o', 'json'), CONFLICTS)
      expect(refused).toMatchObject({ workspace: null, kept: [] })
      expect(refused.conflicts).toEqual([
        expect.objectContaining({
          field: 'title||',
          says: '"Home": title was changed in both the workspace and ci/834.',
        }),
      ])
    }
    expect(stage(siteF, third, ...again).out).toContain('Nothing was staged.')
    expect([title('/About'), title('/Home')]).toEqual(['Two', 'Edited'])
  }, 180_000)

  test('changes stage --keep-edits sends nothing to a site too old for it (story 834)', async () => {
    const sent: string[] = []
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: (request): Response => {
        const { pathname } = new URL(request.url)
        if (pathname !== '/.well-known/crombolo-remote') {
          sent.push(`${request.method} ${pathname}`)
          return new Response('Not Found', { status: 404 })
        }
        return Response.json({
          protocol: 'crombolo-remote',
          versions: ['1'],
          name: 'Old site',
          api: `http://localhost:${old.port}${REMOTE_API_PATH}`,
          auth: {},
          capabilities: ['changes'],
          environments: [{ id: 'production', name: 'production', protected: false }],
        })
      },
    })
    try {
      const dir = join(root, 'old-834')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'profiles'), `[old]\nurl = "http://localhost:${old.port}"\n`)
      const args = ['changes', 'stage', siteB(), '--into', 'CI', '--source', 'ci', '--keep-edits']
      const { err, code } = await commandBesideLive([...args, '--profile', 'old'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: 'crombolo_pat_unused',
        },
      })
      expect(code, err).toBe(ERROR_KINDS.refused.exitCode)
      expect(err).toContain('This site needs a newer crombolo for --keep-edits')
      expect(sent.filter((s) => s.startsWith('PUT'))).toEqual([])
    } finally {
      await old.stop(true)
    }
  }, 60_000)

  test('a site that may not take a staging now ends each command as unavailable, with why and its code (story 860)', async () => {
    let answer: { code?: string; title: string; detail?: string } = { title: '' }
    const busy: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (request): Promise<Response> => {
        const { pathname } = new URL(request.url)
        await request.arrayBuffer()
        if (pathname !== '/.well-known/crombolo-remote')
          return request.method === 'PUT'
            ? Response.json({ status: 503, ...answer }, { status: 503 })
            : new Response('Not Found', { status: 404 })
        return Response.json({
          protocol: 'crombolo-remote',
          versions: ['1'],
          name: 'Busy site',
          api: `http://localhost:${busy.port}${REMOTE_API_PATH}`,
          auth: {},
          capabilities: ['changes'],
          environments: [{ id: 'production', name: 'production', protected: false }],
        })
      },
    })
    try {
      writeFileSync(join(root, 'profiles-860'), `[busy]\nurl = "http://localhost:${busy.port}"\n`)
      const commands = [
        ['changes', 'stage', siteB(), '--into', 'CI', '--source', 'ci', '--profile', 'busy'],
      ]
      const run = async (args: string[]) =>
        commandBesideLive(args, {
          cwd: siteB(),
          env: {
            ...env(),
            CROMBOLO_PROFILES_FILE: join(root, 'profiles-860'),
            CROMBOLO_TOKEN: 'crombolo_pat_unused',
          },
        })
      for (const said of [
        { code: 'server-behind', title: 'This site is being updated. Try again shortly.' },
        { code: 'editing-paused', title: 'Editing is paused', detail: 'a restore' },
      ]) {
        answer = said
        for (const args of commands) {
          const failed = await run([...args, '-o', 'json'])
          expect(failed.code, `${args.join(' ')}\n${failed.err}`).toBe(
            ERROR_KINDS.unavailable.exitCode,
          )
          const { error } = JSON.parse(failed.err.slice(failed.err.indexOf('{'))) as {
            error: { kind: string; message: string; details?: unknown }
          }
          expect(error).toMatchObject({ kind: 'unavailable', details: { code: said.code } })
          expect(error.message).toContain(said.title)
          expect(error.message).toContain(said.detail ?? '')
        }
        // As `crombolo push` ends, whose own folder would need this site's token too.
        expect(classify(new RemoteError({ status: 503, ...said }))).toMatchObject({
          kind: 'unavailable',
          details: { code: said.code },
        })
      }
      // One from a proxy, or a host that names no code.
      answer = { title: 'Down for a moment' }
      const plain = await run(commands[0] as string[])
      expect(plain.code, plain.err).toBe(ERROR_KINDS.unavailable.exitCode)
      expect(plain.err).toContain('Down for a moment')
    } finally {
      await busy.stop(true)
    }
  }, 180_000)

  test('changes expect declares an import before the restart; changes lists it; --cancel ends it (story 690)', () => {
    const out = join(root, 'expected-690.tgz')
    ok(siteA(), 'site', 'export', '--out', out)
    ok(siteA(), 'changes')
    writeFileSync(
      join(siteA(), 'components/content-types/contentPage.tsx'),
      "export default ({ model }) => <main><h2>{model.text('title')}</h2></main>\n",
    )
    const expected = json<{ bundle: string; change: string }>(siteA(), 'changes', 'expect', out)
    expect(expected.change).toBeString()
    // Each command here starts the site, as a restart does: the file is the import's.
    type Listed = { items: Array<{ id: string; kind: string; status: string; items: number }> }
    const listed = json<Listed>(siteA(), 'changes').items
    expect(listed.find((c) => c.id === expected.change)).toMatchObject({
      kind: 'bundle',
      status: 'expected',
      items: 1,
    })
    expect(ok(siteA(), 'changes').out).toContain(`expected ${expected.bundle}`)
    expect(cli(siteA(), ['changes', 'expect']).code).not.toBe(0)

    const cancelled = json<{ cancelled: string }>(siteA(), 'changes', 'expect', '--cancel')
    expect(cancelled.cancelled).toBe(expected.change)
    const after = json<Listed>(siteA(), 'changes').items
    expect(after.find((c) => c.id === expected.change)).toMatchObject({ kind: 'outside' })
  }, 120_000)
})
