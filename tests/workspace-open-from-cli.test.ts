/**
 * Story 732 from the command line, between sites in folders, each command its own process:
 * `workspace open <name> --from <site>` brings this site level with that one's Main, opens the
 * workspace and its empty copy there, and links them; it says what it would do without --yes;
 * and a name taken there, or a conflict on the way in, opens nothing.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ownSettings } from './support/own-settings.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

let root: string
const at = (name: string) => join(root, name)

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
  const proc = commandLive(args, { cwd: at(site), env: env() })
  const [out, err] = [proc.out, proc.err]
  return { code: proc.code, out, err, all: out + err }
}
const ok = (site: string, ...args: string[]) => {
  const run = cli(site, args)
  expect(run.code, `${args.join(' ')}\n${run.all}`).toBe(0)
  return run
}
const json = <T>(site: string, ...args: string[]) =>
  JSON.parse(ok(site, ...args, '-o', 'json').out) as T

/** A change to Home merged on a site from a workspace of its own name. */
function merged(site: string, name: string, ...sets: string[]) {
  edit(site, name, ...sets)
  ok(site, 'workspace', 'publish', name, '--yes')
}
const edit = (site: string, workspace: string, ...sets: string[]) =>
  ok(
    site,
    'content',
    'update',
    '/Home',
    ...sets.flatMap((s) => ['--set', s]),
    '--workspace',
    workspace,
  )
const value = (site: string, alias: string, workspace?: string) =>
  json<{ values: Array<{ property: string; value: unknown }> }>(
    site,
    'content',
    'show',
    '/Home',
    ...(workspace ? ['--workspace', workspace] : []),
  ).values.find((v) => v.property === alias)?.value
interface Listed {
  key: string
  name: string
  state: string
  linked?: { site: string; name: string; toSend: number; toBring: number }
}
const opened = (site: string) =>
  json<{ items: Listed[] }>(site, 'workspace', 'list').items.filter(
    (w) => w.state === 'open' && w.key !== 'main',
  )
/** The changes there with no workspace (story 1148), by the workspace each is stored as. */
const changes = (site: string) =>
  json<{ items: Array<{ name: string; changeOnly?: boolean; workspaceKey?: string }> }>(
    site,
    'changes',
    '--state',
    'open',
  ).items.filter((c) => c.changeOnly)
const names = (site: string) =>
  opened(site)
    .map((w) => w.name)
    .sort()
interface Opened {
  key: string | null
  name: string
  from: string
  changes: Array<{ name: string }>
  applied: string[]
  workspace: string | null
  conflicts: unknown[]
  linked: boolean
  partner: string | null
}

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'open-from-cli-'))
  writeFiles(at('shared'), {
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
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'crombolo.config.ts': "export default { siteName: 'shared.example' }\n",
    '.env': ownSettings(env()),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  })
  const synced = cli('shared', ['types', 'sync'])
  expect(synced.code, synced.all).toBe(0)
  const made = cli('shared', [
    'content',
    'new',
    '/Home',
    '--type',
    'contentPage',
    '--set',
    'title=Welcome',
  ])
  expect(made.code, made.all).toBe(0)
  for (const other of ['local', 'second']) {
    cpSync(at('shared'), at(other), { recursive: true })
    writeFileSync(
      join(at(other), 'crombolo.config.ts'),
      `export default { siteName: '${other}.example' }\n`,
    )
  }
  writeFileSync(
    join(root, 'profiles'),
    ['shared', 'local', 'second'].map((n) => `[${n}]\npath = "${at(n)}"\n`).join('\n'),
  )
  merged('shared', 'One', 'title=One')
  merged('shared', 'Two', 'intro=Two')
}, 180_000)
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('a workspace started from another site (story 732)', () => {
  const from = (name: string, ...more: string[]) => [
    'workspace',
    'open',
    name,
    '--from',
    'shared',
    ...more,
  ]

  test('without --yes it says what would be brought, and opens nothing', () => {
    const dry = ok('local', ...from('Spring'))
    expect(dry.out).toContain('← shared.example › local (main)')
    expect(dry.out).toMatch(/published-workspace\s+One\n\s+published-workspace\s+Two\n/)
    expect(dry.out).toContain('would open "Spring" here, and an empty "Spring" there, linked to it')
    expect(dry.out).toContain('Nothing was brought or opened: --yes brings them and opens it.')
    const said = json<Opened>('local', ...from('Spring'))
    expect(said).toMatchObject({ key: null, name: 'Spring', applied: [], linked: false })
    expect(said.changes.map((c) => c.name)).toEqual(['One', 'Two'])
    expect(value('local', 'title')).toBe('Welcome')
    expect([names('local'), names('shared')]).toEqual([[], []])
    // They go with --from.
    for (const alone of [['--yes'], ['--from-env', 'production']])
      expect(cli('local', ['workspace', 'open', 'Spring', ...alone]).code).toBe(2)
  }, 120_000)

  test('a name taken there, or here, is refused before anything is brought', () => {
    ok('shared', 'workspace', 'open', 'Spring')
    const taken = cli('local', from('spring', '--yes'))
    expect(taken.code, taken.all).toBe(8)
    expect(taken.all).toContain(
      'A workspace called "Spring" is open on shared.example already. Nothing was brought or opened.',
    )
    expect(value('local', 'title')).toBe('Welcome')
    expect(names('local')).toEqual([])
    ok('shared', 'workspace', 'discard', 'Spring', '--yes')

    ok('local', 'workspace', 'open', 'Spring')
    const mine = cli('local', from('Spring', '--yes'))
    expect(mine.code, mine.all).toBe(8)
    expect(mine.all).toContain('A workspace called "Spring" is open here already.')
    ok('local', 'workspace', 'discard', 'Spring', '--yes')
    expect(cli('local', from('Main', '--yes')).code).toBe(2)
    expect(value('local', 'title')).toBe('Welcome')
    expect(names('shared')).toEqual([])
  }, 120_000)

  test('it brings what was merged there, then opens the two, linked', () => {
    const run = ok('local', ...from('Spring', '--publish', '--yes'))
    expect(run.out).toContain('brought 2 change(s)')
    expect(run.out).toMatch(/opened "Spring" \([0-9a-f-]{36}\)/)
    expect(run.out).toContain('linked to an empty "Spring" on shared.example')
    expect([value('local', 'title'), value('local', 'intro')]).toEqual(['One', 'Two'])
    expect(opened('local')).toMatchObject([
      { name: 'Spring', linked: { site: 'shared.example', name: 'Spring', toSend: 0, toBring: 0 } },
    ])
    expect(opened('shared')).toMatchObject([{ name: 'Spring', linked: { site: 'local.example' } }])
  }, 120_000)

  test('its push names no site and updates the one there; --to still names another', () => {
    edit('local', 'Spring', 'title=Spring')
    const pushed = json<{ to: string; linked: boolean; workspace: string }>(
      'local',
      'workspace',
      'push',
      'Spring',
      '--yes',
    )
    expect(pushed).toMatchObject({ to: 'shared.example › local (main)', linked: true })
    expect(opened('shared').map((w) => w.key)).toEqual([pushed.workspace])
    expect(value('shared', 'title', 'Spring')).toBe('Spring')
    expect(value('shared', 'title')).toBe('One')

    // Open to work in there: the team's own edit comes back.
    edit('shared', 'Spring', 'intro=From the team')
    ok('local', 'workspace', 'pull', 'Spring', '--yes')
    expect(value('local', 'intro', 'Spring')).toBe('From the team')

    ok('second', 'workspace', 'pull', '--from', 'shared', '--publish', '--yes')
    const copy = ok('local', 'workspace', 'push', 'Spring', '--to', 'second', '--yes')
    expect(copy.out).toContain(
      'not linked: this is a second site, and "Spring" stays linked to "Spring" on shared.example',
    )
    expect(names('second')).toEqual([])
    expect(changes('second').map((c) => c.name)).toEqual(['Spring'])
    expect(opened('local')[0]?.linked).toMatchObject({ site: 'shared.example' })
  }, 180_000)

  test('level already, it brings nothing and opens the two', () => {
    const run = json<Opened>('local', ...from('Summer', '--publish', '--yes'))
    expect(run).toMatchObject({ name: 'Summer', changes: [], applied: [], linked: true })
    expect(run.key).not.toBeNull()
    expect(run.partner).toBe(opened('shared').find((w) => w.name === 'Summer')?.key as string)
  }, 120_000)

  test('a conflict on the way in stops it: nothing is opened, and the workspace holding it is named', () => {
    merged('shared', 'Three', 'intro=Three')
    merged('shared', 'Four', 'title=Four')
    merged('local', 'Ours', 'title=Ours')
    const stopped = cli('local', [...from('Autumn', '--publish', '--yes'), '-o', 'json'])
    expect(stopped.code, stopped.all).toBe(22)
    const said = JSON.parse(stopped.out) as Opened
    expect(said).toMatchObject({ key: null, linked: false, partner: null })
    expect(said.applied).toHaveLength(1)
    expect(said.conflicts).toHaveLength(1)
    expect(said.workspace).toEqual(expect.any(String))
    expect(changes('local').map((c) => c.name)).toEqual(['Four'])
    expect(value('local', 'intro')).toBe('Three')
    expect(names('shared')).toEqual(['Spring', 'Summer'])
    expect(names('local')).toEqual(['Spring', 'Summer'])

    ok('local', 'workspace', 'discard', 'Four', '--yes')
    const again = cli('local', from('Autumn', '--publish', '--yes'))
    expect(again.code, again.all).toBe(22)
    expect(again.out).toMatch(/left in "Four" here to settle \([0-9a-f-]{36}\)/)
    expect(again.out).toContain('"Autumn" was not opened here or on shared.example')
  }, 180_000)
})
