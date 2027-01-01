/**
 * Story 1120: every command that changes something takes `--workspace` and `--new`, and is
 * refused naming both where it is given neither, or is listed here with why it takes none.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { changing, least, nameOf, takes } from './support/changing-commands.ts'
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
  'a middleware turned on or off, live or by the flag': ['components middleware'],
}

const listed = Object.values(TAKES_NONE).flat()
const under = (name: string, topic: string) => name === topic || name.startsWith(`${topic} `)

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
