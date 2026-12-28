/**
 * Story 789 at the command line: what writes to Main is refused while it is in the way of a
 * scheduled workspace and goes ahead with `--accept scheduled`; two scheduled are settled with
 * `workspace publish --settle`; and every command that writes to Main takes the flag.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS, OUTCOMES } from '../packages/cli/src/errors.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const AT = '2090-01-02T09:00:00Z'
const LATER = '2090-02-02T09:00:00Z'
const TYPE = 'components/content-types/contentPage.type.ts'
let site: LocalSite

const run = (...args: string[]) => cli(site, args)
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
/** Refused, naming the scheduled workspace and how to go ahead; then made with the flag. */
const heldThenMade = (...args: string[]) => {
  const refused = run(...args)
  const said = refused.out + refused.err
  expect(refused.code, `${args.join(' ')}\n${said}`).toBe(ERROR_KINDS.refused.exitCode)
  expect(said).toMatch(/(Spring changes this on 2 January|Other changes this on 2 February) 2090/)
  expect(said).toContain('--accept scheduled')
  expect(said).not.toMatch(/^ +\{/m)
  return ok(...args, '--accept', 'scheduled')
}
const title = () =>
  json<{ values: Array<{ property: string; value: unknown }> }>(
    'content',
    'show',
    '/Home',
  ).values.find((v) => v.property === 'title')?.value

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = localSite('scheduled-clashes-cli')
  writeFiles(site.dir, {
    [TYPE]: `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    body: { type: textstring, name: 'Body' },
  },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  ok('types', 'sync')
  ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=First', '--publish')
  ok('seo', 'set', 'titleSuffix', '| One')
  ok('workspace', 'open', 'Spring')
  ok('content', 'update', '/Home', '--set', 'title=Spring', '--workspace', 'Spring')
  ok(
    'types',
    'property',
    'update',
    'contentPage',
    'title',
    '--name',
    'Heading',
    '--workspace',
    'Spring',
  )
  ok('seo', 'set', 'titleSuffix', '| Spring', '--workspace', 'Spring')
  ok('workspace', 'publish', 'Spring', '--at', AT, '--yes', '--accept-lossy', 'x')
}, 180_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('a change in the way of a scheduled workspace, at the command line (story 789)', () => {
  test('a page, a type and a setting are refused, then made with --accept scheduled', () => {
    heldThenMade('content', 'update', '/Home', '--set', 'title=Fix', '--publish')
    expect(title()).toBe('Fix')
    const before = readFileSync(join(site.dir, TYPE), 'utf8')
    const edit = ['types', 'property', 'update', 'contentPage', 'title', '--name', 'Headline']
    expect(run(...edit).code).toBe(ERROR_KINDS.refused.exitCode)
    expect(readFileSync(join(site.dir, TYPE), 'utf8')).toBe(before)
    heldThenMade(...edit)
    expect(readFileSync(join(site.dir, TYPE), 'utf8')).toContain('Headline')
    heldThenMade('seo', 'set', 'titleSuffix', '| Two')
    // Another field is nobody's way.
    ok('content', 'update', '/Home', '--set', 'body=Text', '--publish')
  }, 180_000)

  test('as JSON it says what and when', () => {
    const done = run('content', 'update', '/Home', '--set', 'title=No', '--publish', '-o', 'json')
    expect(done.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(done.out + done.err).toContain(`"at":"${AT.replace('Z', '.000Z')}"`)
    expect(done.out + done.err).toContain('"field":"title||"')
  }, 60_000)

  test('a draft it would publish is refused, then saved with --accept scheduled (story 817)', () => {
    heldThenMade('content', 'update', '/Home', '--set', 'body=Draft')
    // Asked each time: the command line on the box is no one person.
    heldThenMade('content', 'update', '/Home', '--set', 'body=Again')
    // Published, it leaves no draft to ask about.
    ok('content', 'publish', '/Home')
  }, 120_000)

  test('workspace publish says what it is in the way of', () => {
    ok('workspace', 'open', 'Other')
    ok('content', 'update', '/Home', '--set', 'title=Other', '--workspace', 'Other')
    const dry = run('workspace', 'publish', 'Other', '--dry-run')
    expect(dry.code).toBe(OUTCOMES.conflicts_found.code)
    expect(dry.out).toContain('Spring changes these 2090-01-02 09:00 UTC: ')
    const told = run('workspace', 'publish', 'Other', '--dry-run', '-o', 'json')
    expect(JSON.parse(told.out)).toMatchObject({
      published: false,
      inTheWay: [{ workspace: { name: 'Spring' }, items: [{ name: 'Home' }] }],
    })
    expect(run('workspace', 'publish', 'Other', '--yes').code).toBe(OUTCOMES.conflicts_found.code)
  }, 120_000)

  test('scheduled after it, each conflict is named and settled with --settle', () => {
    const later = ['workspace', 'publish', 'Other', '--at', LATER, '--yes']
    const asked = run(...later, '-o', 'json')
    expect(asked.code).toBe(OUTCOMES.conflicts_found.code)
    const { scheduledConflicts: conflicts } = JSON.parse(asked.out) as {
      scheduledConflicts: Array<{ id: string; mine: unknown; theirs: unknown }>
    }
    expect(conflicts).toMatchObject([{ name: 'Home', mine: 'Other', theirs: 'Spring' }])
    expect(run(...later).out).toContain('1 conflict with Spring')
    expect(run(...later, '--settle', 'nothing').code).toBe(ERROR_KINDS.usage.exitCode)
    ok(...later, '--settle', `${conflicts[0]?.id}=mine`)
    ok('workspace', 'unschedule', 'Other', '--yes')
    ok(...later, '--settle', 'all=theirs')
  }, 120_000)

  test('workspace status says what a scheduled one waits on', () => {
    ok('workspace', 'unschedule', 'Spring', '--yes')
    const said = 'Spring no longer changes Home before it'
    const status = (...more: string[]) => run('workspace', 'status', 'Other', ...more).out
    expect(JSON.parse(status('-o', 'json'))).toMatchObject({
      goLive: { state: 'cannot-publish', reason: said },
    })
    expect(status()).toContain(said)
  }, 60_000)

  test('a whole site’s file read back, and a revert of it, are refused, then made', () => {
    const file = join(site.dir, 'site.tgz')
    ok('content', 'update', '/Home', '--set', 'title=Kept', '--publish', '--accept', 'scheduled')
    ok('site', 'export', '--out', file)
    ok('content', 'update', '/Home', '--set', 'title=Now', '--publish', '--accept', 'scheduled')
    heldThenMade('site', 'import', file, '--replace')
    expect(title()).toBe('Kept')
    heldThenMade('site', 'revert', '--last', '--force')
    expect(title()).toBe('Now')
  }, 180_000)
})

describe('--accept scheduled', () => {
  interface Command {
    path?: string[]
    name?: string
    effects?: string
  }
  /** What writes nothing a workspace may hold, by the first words of the command. */
  const ELSEWHERE =
    /^(admin|agents|analytics|api-client|backup|bundle|cache|changes|commerce (add|connect|set|stock)|components (intercept|middleware)|content (blueprint|check|comment|export|history|bring-back)|database|dictionary export|domains|entries|events|extension (build|disable|enable|give-up|grant|migrate|purge|root)|generate|inbox|index|init|install|jobs|keys|login|logout|maintenance|mcp|media (export|fetch)|members|profile|release (add|delete|new|remove|rename|settle|unschedule)|remote (add|remove|decline|trust)|restart|restore|approvals (mark|send-back|withdraw)|site (build|check|export|key|urls)|site-searches|start|tokens|translation (cancel|export|mark|send|set)|types (export|purge|sync)|schema (export|purge|sync)|upgrade|users|webhooks|workflows|workspace (address|comment|copy|discard|open|pull|push|records|rename|reopen|resolve|share|sync|undo|unschedule|unshare|update|withdraw))\b/
  test('every command that writes to Main takes it', () => {
    const spec = join(process.cwd(), 'docs/cli/clispec.json')
    expect(existsSync(spec)).toBe(true)
    const { commands } = JSON.parse(readFileSync(spec, 'utf8')) as { commands: Command[] }
    expect(commands.length).toBeGreaterThan(200)
    const without = commands
      .filter((c) => c.effects !== 'read_only')
      .filter((c) => !JSON.stringify(c).includes('go ahead with a change in the way'))
      .map((c) => (c.name ?? c.path?.join(' ') ?? '').replace(/^crombolo /, ''))
      .filter((name) => !ELSEWHERE.test(name))
    expect(without).toEqual([])
  })
})
