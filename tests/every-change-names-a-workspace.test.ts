/**
 * Story 1120: every command that changes something takes `--workspace` and `--new`, and is
 * refused naming both where it is given neither, or is listed here with why it takes none.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { loadCli } from '../packages/cli/src/load.ts'
import { command } from './support/command.ts'
import { type LocalSite, localSite } from './support/local-site.ts'

/** What each command that takes no workspace changes, by the commands' names or their topic. */
const TAKES_NONE: Record<string, readonly string[]> = {
  'a workspace, a change or a request itself': [
    'approvals',
    'changes',
    'release',
    'revert',
    'translation',
    'workspace',
  ],
  'nothing a workspace holds: people, orders, entries, keys and settings of the running site': [
    'analytics',
    'api-client',
    'commerce',
    'content comment',
    'domains',
    'entries',
    'inbox',
    'keys',
    'languages',
    'members',
    'remote',
    'site key',
    'site urls',
    'site-searches',
    'tokens',
    'users',
    'webhooks',
    'workflows',
  ],
  'nothing at all, but a file written, an index, a cache or a job': [
    'cache',
    'components intercept',
    'content check',
    'content export',
    'content history keep',
    'database',
    'events',
    'index',
    'jobs',
    'maintenance',
    'media export',
    'media fetch',
    'schema export',
    'site export',
    'types export',
    'users export',
  ],
  'the texts of the dictionary, which story 918 puts in a workspace': ['dictionary'],
  'what has been deleted already, or the versions kept of it': [
    'media history delete',
    'recycle-bin',
    'schema purge',
    'types purge',
  ],
  'a whole site or the definitions in its folder, left as they were until story 1119': [
    'extension',
    'pull',
    'push',
    'schema sync',
    'site revert',
    'types sync',
    'upgrade definitions',
  ],
  'a time taken off what is live, by the flag or in Main': ['content unschedule'],
  'a middleware turned on or off, live or by the flag': ['components middleware'],
}

interface Input {
  required?: boolean
  type?: string
  options?: string[]
}
interface Command {
  id: string
  hidden?: boolean
  spec?: { effects: string }
  access?: string
  workspaceUse?: string
  flags?: Record<string, Input>
  args?: Record<string, Input>
}

const { config } = await loadCli()
const nameOf = (one: Command) => one.id.replaceAll(':', ' ')
/** `components new` and `assets new` need no sign-in, so they are named; other such are a machine's own. */
const MAKES_FILES = new Set(['components new', 'assets new'])
const changing = (config.commands as unknown as Command[]).filter(
  (one) =>
    !one.hidden &&
    one.spec &&
    one.spec.effects !== 'read_only' &&
    (one.access !== 'none' || MAKES_FILES.has(nameOf(one))),
)
const takes = (one: Command) => 'workspace' in (one.flags ?? {}) && 'new' in (one.flags ?? {})
const listed = Object.values(TAKES_NONE).flat()
const under = (name: string, topic: string) => name === topic || name.startsWith(`${topic} `)

/** The least it is run with: each argument and flag it cannot do without. */
const least = (one: Command) => [
  ...one.id.split(':'),
  ...Object.values(one.args ?? {}).flatMap((arg) =>
    arg.required ? [arg.options?.[0] ?? 'made-up'] : [],
  ),
  ...Object.entries(one.flags ?? {}).flatMap(([name, flag]) =>
    flag.required
      ? [`--${name}`, ...(flag.type === 'boolean' ? [] : [flag.options?.[0] ?? '1'])]
      : [],
  ),
]

describe('every command that changes something (story 1120)', () => {
  let here: LocalSite
  beforeAll(() => {
    here = localSite('every-change')
  })
  afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

  test('takes a workspace, or is listed with why it takes none', () => {
    const without = changing.filter((one) => !takes(one)).map(nameOf)
    expect(without.filter((name) => !listed.some((topic) => under(name, topic)))).toEqual([])
    expect(listed.filter((topic) => !without.some((name) => under(name, topic)))).toEqual([])
  })

  const refused = changing.filter((one) => takes(one) && one.workspaceUse === undefined)

  test('is refused with none named, saying how to name one', () => {
    expect(refused.length).toBeGreaterThan(30)
    for (const one of refused) {
      const ran = command(least(one), { cwd: here.dir, env: here.env() })
      expect(ran.code, `${nameOf(one)}: ${ran.err}`).toBe(2)
      expect(ran.err, nameOf(one)).toContain('Name a workspace to make this change in')
      expect(ran.err, nameOf(one)).toContain('--workspace "My changes" --new')
    }
  }, 300_000)
})
