/**
 * Story 731: a copy of a site holds the changes its source holds. Site folders reached
 * through their profiles, each command its own process: a copy taken with `crombolo pull
 * --from`, then `crombolo workspace pull --from` the source, which brings only what was merged
 * there since; a copy from an earlier release's file, which holds none; and a workspace made
 * on the copy, pushed back and merged three ways at the source.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import { ChangeRepository, connect, DocumentRepository, UserGroupRepository } from '@crombolo/data'
import { extractTarball, loadConfig, seedKey } from '@crombolo/server'
import { CHANGES_MANIFEST, loadBundle, MANIFEST_FILE } from '@crombolo/transfer'
import { ROOT } from '../scripts/packages.ts'
import { replacedDirectly } from './support/direct-import.ts'
import { ownSettings } from './support/own-settings.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { undoneByCommand } from './support/undone.ts'

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
let root: string
const at = (name: string) => join(root, name)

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
  CROMBOLO_CLI_ACCESS: 'open',
  CROMBOLO_SCHEMA_WRITABLE: 'true',
  CROMBOLO_BUNDLE_PASSPHRASE: 'a passphrase for the sealed file',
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

const HOME = () => seedKey('content/home')

async function withDb<T>(site: string, work: (db: Awaited<ReturnType<typeof connect>>) => T) {
  const db = await connect({ dialect: 'sqlite', file: join(site, 'site.sqlite') })
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}

const valueIn = (site: string, alias: string) =>
  withDb(site, async (db) => {
    const doc = await new DocumentRepository(db, {
      nodeState: { version: '1.0.0', revision: '0' },
    }).byKey(HOME())
    return doc?.values.find((v) => v.alias === alias)?.value
  })

const heldIn = (site: string) => withDb(site, (db) => new ChangeRepository(db).heldKeys())

/** A change merged on `site` from a workspace of its own name: its key. */
function merged(site: string, name: string, set: string): string {
  ok(site, 'content', 'update', '/Home', '--set', set, '--workspace', name)
  const listed = json<{ items: Array<{ key: string; name: string; state: string }> }>(
    site,
    'workspace',
    'list',
  ).items.find((w) => w.name === name && w.state === 'open') as { key: string }
  ok(site, 'workspace', 'publish', listed.key, '--yes')
  const { items } = json<{ items: Array<{ key: string; kind: string; name: string }> }>(
    site,
    'changes',
  )
  return (items.find((c) => c.kind === 'published-workspace' && c.name === name) as { key: string })
    .key
}

/** A fresh copy of the source folder in `name`, its own site, for a pull to replace. */
function siteFolder(name: string) {
  rmSync(at(name), { recursive: true, force: true })
  cpSync(at('start'), at(name), { recursive: true })
}

type Pulled = { applied: string[]; conflicts: unknown[]; workspace: string | null }

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'site-copy-changes-'))
  writeFiles(at('a'), {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`,
    'components/content-types/contentPage.tsx':
      "export default ({ model }) => <main><h1>{model.text('title')}</h1></main>\n",
  })
  writeFileSync(join(at('a'), 'crombolo.config.ts'), 'export default {}\n')
  writeFileSync(join(at('a'), '.env'), ownSettings(env()))
  writeFileSync(
    join(at('a'), 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  )
  const synced = cli(at('a'), ['types', 'sync'])
  expect(synced.code, synced.err).toBe(0)
  const made = cli(at('a'), [
    'content',
    'new',
    '/Home',
    '--type',
    'contentPage',
    '--set',
    'title=Welcome',
  ])
  expect(made.code, made.err).toBe(0)
  // The site as it began: each copy starts as a site of its own, which the pull replaces.
  cpSync(at('a'), at('start'), { recursive: true })
  writeFileSync(
    join(root, 'profiles'),
    ['a', 'old', 'copy', 'file'].map((n) => `[${n}]\npath = "${at(n)}"\n`).join('\n'),
  )
}, 120_000)
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('a copy of a site and the changes its source holds', () => {
  test('a copy holding none of them, as one from an earlier release does, is offered them all and stops at the older one', async () => {
    const one = merged(at('a'), 'One', 'title=One')
    const two = merged(at('a'), 'Two', 'title=Two')
    siteFolder('old')
    const copied = json<{ runId: string }>(at('a'), 'pull', '--from', 'a', '--to', 'old', '--yes')
    // What a copy made before this held: nothing the import's run recorded beside itself.
    await withDb(at('old'), (db) =>
      db.q.deleteFrom('applied_change').where('run_id', '=', copied.runId).execute(),
    )
    const offered = ok(at('old'), 'workspace', 'pull', '--from', 'a')
    expect(offered.out).toContain('One')
    expect(offered.out).toContain('Two')
    expect(offered.out).toContain('Nothing was brought')
    const pulled = cli(at('old'), [
      'workspace',
      'pull',
      '--from',
      'a',
      '--publish',
      '--yes',
      '-o',
      'json',
    ])
    const said = JSON.parse(pulled.out) as Pulled
    // The first, older than what the copy has, is a conflict, and nothing after it is brought.
    expect(said.applied).toEqual([])
    expect(said.workspace).toBeTruthy()
    expect(JSON.stringify(said.conflicts)).toContain('title')
    expect(await valueIn(at('old'), 'title')).toBe('Two')
    expect(JSON.stringify(said.conflicts)).toContain(one)
    expect(two).toMatch(/^[0-9a-f-]{36}$/)
  }, 180_000)

  test('a copy holds what its source held, and is brought only what was merged there since', async () => {
    siteFolder('copy')
    const source = await heldIn(at('a'))
    const said = ok(at('a'), 'pull', '--from', 'a', '--to', 'copy', '--yes')
    expect(said.out).toContain(`changes  holds the ${source.length} change(s) `)
    const held = await heldIn(at('copy'))
    for (const key of source) expect(held).toContain(key)
    siteFolder('copy')
    const copied = json<{ changes: number | null }>(
      at('a'),
      'pull',
      '--from',
      'a',
      '--to',
      'copy',
      '--yes',
    )
    expect(copied.changes).toBe(source.length)

    expect(ok(at('copy'), 'workspace', 'pull', '--from', 'a').out).toContain('Nothing to bring')
    const three = merged(at('a'), 'Three', 'title=Three')
    const offered = ok(at('copy'), 'workspace', 'pull', '--from', 'a').out
    expect(offered).toContain('Three')
    expect(offered).not.toContain('One')
    const pulled = json<Pulled>(
      at('copy'),
      'workspace',
      'pull',
      '--from',
      'a',
      '--publish',
      '--yes',
    )
    expect(pulled.applied).toEqual([three])
    expect(await valueIn(at('copy'), 'title')).toBe('Three')
    expect(ok(at('copy'), 'workspace', 'pull', '--from', 'a').out).toContain('Nothing to bring')
  }, 240_000)

  test('a workspace made on the copy goes back to the source and merges there three ways', async () => {
    siteFolder('copy')
    ok(at('a'), 'pull', '--from', 'a', '--to', 'copy', '--yes')
    // The source moves on in a field the copy's workspace leaves alone.
    const edited = cli(at('a'), ['content', 'update', '/Home', '--set', 'intro=From the source'])
    expect(edited.code, edited.out + edited.err).toBe(0)
    ok(
      at('copy'),
      'content',
      'update',
      '/Home',
      '--set',
      'title=From the copy',
      '--workspace',
      'Back',
    )
    const back = json<{ items: Array<{ key: string; name: string; state: string }> }>(
      at('copy'),
      'workspace',
      'list',
    ).items.find((w) => w.name === 'Back' && w.state === 'open') as { key: string }
    const pushed = json<{ workspace: string }>(
      at('copy'),
      'workspace',
      'push',
      back.key,
      '--to',
      'a',
      '--yes',
    )
    ok(at('a'), 'workspace', 'publish', pushed.workspace, '--yes')
    expect(await valueIn(at('a'), 'title')).toBe('From the copy')
    expect(await valueIn(at('a'), 'intro')).toBe('From the source')
  }, 240_000)

  test('a site started from the file in an empty folder holds them, and is offered nothing', async () => {
    const source = await heldIn(at('a'))
    const out = join(root, 'whole.tgz')
    ok(at('a'), 'site', 'export', '--out', out)
    mkdirSync(at('empty'))
    const proc = Bun.spawn(['bun', BIN, 'start', '--from', out, '--no-install'], {
      cwd: at('empty'),
      env: { ...env(), PORT: '0' },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'inherit',
    })
    let said = ''
    try {
      const decoder = new TextDecoder()
      for await (const chunk of proc.stdout) {
        said += decoder.decode(chunk, { stream: true })
        if (/changes {2}[^\n]*\n/.test(said) && /site\s+http/.test(said)) break
      }
    } finally {
      proc.kill()
      await proc.exited
    }
    expect(said).toContain(`changes  holds the ${source.length} change(s)`)
    const held = await heldIn(at('empty'))
    for (const key of source) expect(held).toContain(key)
    expect(ok(at('empty'), 'workspace', 'pull', '--from', 'a').out).toContain('Nothing to bring')
  }, 120_000)

  test('a file imported another way holds them too: anonymised, sealed, or from an earlier release', async () => {
    const source = await heldIn(at('a'))
    for (const [name, flags] of [
      ['anonymised', ['--anonymise']],
      ['sealed', ['--with-site-data']],
    ] as const) {
      siteFolder('file')
      const out = join(root, `${name}.tgz`)
      const exported = json<{ changes: number }>(at('a'), 'site', 'export', '--out', out, ...flags)
      expect(exported.changes).toBe(source.length)
      const imported = ok(at('file'), 'site', 'import', out, '--replace')
      expect(imported.out).toContain(`changes  holds the ${source.length} change(s)`)
      const held = await heldIn(at('file'))
      for (const key of source) expect(held).toContain(key)
    }
    // Read in by an earlier release and undone, the copy holds only what it held before.
    siteFolder('file')
    const file = at('file')
    const paths = {
      siteDir: file,
      schemaDir: join(file, 'schema'),
      componentsDir: join(file, 'components'),
      mediaDir: join(file, 'media'),
      dialect: 'sqlite' as const,
      sqliteFile: join(file, 'site.sqlite'),
    }
    await withDb(file, (db) =>
      replacedDirectly(db, loadConfig(paths, file), join(root, 'anonymised.tgz')),
    )
    ok(file, 'site', 'revert', '--last', '--force')
    const before = await heldIn(at('start'))
    const brought = source.filter((key) => !before.includes(key))
    expect(brought.length).toBeGreaterThan(0)
    const undone = await heldIn(at('file'))
    expect(brought.filter((key) => undone.includes(key))).toEqual([])

    // An earlier release's file: no changes.json, which nothing else in it names.
    const out = join(root, 'earlier.tgz')
    ok(at('a'), 'site', 'export', '--out', out)
    const dir = join(root, 'earlier')
    await extractTarball(out, dir)
    rmSync(join(dir, CHANGES_MANIFEST))
    // Its signature names the files as this release wrote them; an unsigned file stands in.
    rmSync(join(dir, 'provenance.json'), { force: true })
    const manifest = JSON.parse(readFileSync(join(dir, MANIFEST_FILE), 'utf8'))
    delete manifest.changesManifest
    manifest.integrity = 'sha256-unknown'
    writeFileSync(join(dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
    const hashed = /vs (sha256-[0-9a-f]+)\)/.exec(
      loadBundle(dir)
        .problems.map((p) => p.message)
        .join('\n'),
    )?.[1] as string
    manifest.integrity = hashed
    writeFileSync(join(dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
    expect(loadBundle(dir).problems).toEqual([])

    siteFolder('file')
    const imported = ok(at('file'), 'site', 'import', dir, '--replace')
    expect(imported.out).toContain('changes  not known')
    const answer = json<{ bundle: { changes: number | null } }>(
      at('file'),
      'site',
      'import',
      dir,
      '--replace',
    )
    expect(answer.bundle.changes).toBeNull()
    const held = await heldIn(at('file'))
    expect(brought.filter((key) => held.includes(key))).toEqual([])
  }, 240_000)
})

describe('a copy of a site that has undone a change it took from elsewhere (story 1170)', () => {
  test('is offered nothing by workspace pull or workspace open, one with an action included; what is published again comes with the copy', async () => {
    await withDb(at('a'), async (db) => {
      const groups = new UserGroupRepository(db)
      const admin = await groups.byAlias('admin')
      if (!admin) throw new Error('no admin group')
      const permissions = [...admin.permissions, RemotePermissions.InstallCode]
      await groups.save({ ...admin, permissions })
    })
    siteFolder('copy')
    ok(at('a'), 'pull', '--from', 'a', '--to', 'copy', '--yes')
    const keyOf = (site: string, name: string) =>
      (
        json<{ items: Array<{ key: string; name: string; state: string }> }>(
          site,
          'workspace',
          'list',
        ).items.find((w) => w.name === name && w.state === 'open') as { key: string }
      ).key
    /** A workspace made on the copy, sent to the source and published there: its change there. */
    const taken = (name: string, ...change: string[]) => {
      ok(at('copy'), ...change, '--workspace', name)
      const pushed = json<{ workspace: string }>(
        at('copy'),
        ...['workspace', 'push', keyOf(at('copy'), name), '--to', 'a', '--yes'],
      )
      ok(at('a'), 'workspace', 'publish', pushed.workspace, '--yes')
      return json<{ items: Array<{ id: string; name: string }> }>(at('a'), 'changes').items.find(
        (c) => c.name === name,
      )?.id as string
    }
    const words = taken('Words', 'content', 'update', '/Home', '--set', 'title=Undone')
    const code = taken('Code', 'components', 'new', 'actions/gift')
    const undo = (change: string, ...accept: string[]) =>
      undoneByCommand((args) => cli(at('a'), [...args]), change, accept)
    await undo(code, 'file-removed:components/actions/gift.ts')
    await undo(words)

    const copied = () => {
      siteFolder('old')
      ok(at('a'), 'pull', '--from', 'a', '--to', 'old', '--yes')
    }
    const offered = () => [
      ok(at('old'), 'workspace', 'pull', '--from', 'a').out,
      ok(at('old'), 'workspace', 'open', 'Next', '--from', 'a').out,
    ]
    copied()
    for (const said of offered()) expect(said).toContain('Nothing to bring')
    const undoing = json<{ items: Array<{ id: string; name: string | null }> }>(
      at('a'),
      'changes',
    ).items.find((c) => c.name === 'Revert of Words')
    await undo(undoing?.id as string)
    copied()
    for (const said of offered()) expect(said).toContain('Nothing to bring')
    expect(await valueIn(at('old'), 'title')).toBe('Undone')
  }, 240_000)
})
