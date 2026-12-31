/**
 * Story 790 at the command line: a release made with its workspaces, a conflict between them
 * settled, given a time and taken off it, and published as one; as the walkthrough does it.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import {
  type ComingUp,
  needsReleases,
  othersScheduled,
  releaseWords,
  type ShownConflict,
  type ShownRelease,
  takesOf,
} from '../packages/cli/src/support/releases.ts'
import { byTime, goLiveWords } from '../packages/cli/src/support/workspace-requests.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const AT = '2090-03-01T09:00:00Z'
let site: LocalSite

const run = (...args: string[]) => cliLive(site, args)
const ok = (...args: string[]) => {
  const done = run(...args)
  expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
  return done.out
}
const json = <T>(...args: string[]) => JSON.parse(ok(...args, '-o', 'json')) as T
const refused = (args: string[], kind: keyof typeof ERROR_KINDS, says: string) => {
  const done = run(...args)
  expect(done.code, done.out + done.err).toBe(ERROR_KINDS[kind].exitCode)
  expect(done.out + done.err).toContain(says)
}
/** Ends as `conflicts_found`, publishing nothing. */
const held = (args: string[], says: string) => {
  const done = run(...args, '-o', 'json')
  expect(done.code).not.toBe(0)
  expect(done.out + done.err).toContain(says)
  expect(JSON.parse(done.out)).toMatchObject({ published: false })
}
const shown = (name = 'Spring opening') =>
  json<{ release: ShownRelease }>('release', 'show', name).release
const title = (...more: string[]) =>
  JSON.stringify(json<object>('content', 'show', '/Home', ...more))

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = localSite('releases')
  writeFiles(site.dir, {
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  ok('types', 'sync')
  ok('content', 'new', '/Home', '--type', 'contentPage')
  ok('workspace', 'open', 'Spring menu')
  ok(
    ...['content', 'update', '/Home', '--workspace', 'Spring menu'],
    ...['--set', 'title=Our spring menu is here'],
  )
  ok('workspace', 'open', 'Opening hours')
  ok('content', 'update', '/Home', '--workspace', 'Opening hours', '--set', 'title=Open until six')
  ok(
    ...['content', 'new', '/Opening hours', '--workspace', 'Opening hours'],
    ...['--type', 'contentPage', '--set', 'title=Opening hours'],
  )
}, 240_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

const conflict = (id: string, one: string, other: string): ShownConflict => ({
  id,
  kind: 'document',
  key: 'k',
  name: 'Home',
  field: 'title',
  what: 'Title',
  sides: [one, other].map((name) => ({
    workspace: { key: `${name}-key`, name },
    owner: 'Sam',
    value: name,
    mayTake: true,
    again: false,
  })),
})

describe('what settles a conflict (story 790)', () => {
  const conflicts = [conflict('aa', 'One', 'Two'), conflict('bb', 'Two', 'Three')]

  test('a workspace settles each it is in; one is answered by itself', () => {
    expect(takesOf(['two'], conflicts)).toEqual({ aa: 'Two-key', bb: 'Two-key' })
    expect(takesOf(['Two', 'bb=Three'], conflicts)).toEqual({ aa: 'Two-key', bb: 'Three-key' })
    expect(takesOf(undefined, conflicts)).toEqual({})
  })

  test('both sides taken, or a workspace in none, is refused', () => {
    expect(() => takesOf(['One', 'Two'], conflicts)).toThrow('Both workspaces')
    expect(() => takesOf(['Four'], conflicts)).toThrow('is in no conflict')
    expect(() => takesOf(['aa=Three'], conflicts)).toThrow('is not in aa')
  })

  test('a site on an earlier release is refused, never asked', () => {
    expect(() => needsReleases({ offers: () => false, site: 'production' } as never)).toThrow(
      'This site needs a newer crombolo for releases.',
    )
  })

  test('says where it stands', () => {
    const release = { state: 'waiting', waiting: 2, conflicts: [], says: [] }
    expect(releaseWords(release as unknown as ShownRelease)).toBe('waiting for 2 workspaces')
  })
})

describe('what is scheduled, at the command line (story 791)', () => {
  const by = { key: 'p', name: 'Priya Nair' }
  const time = (at: string, state: 'scheduled' | 'cannot-publish' | 'not-published') => ({
    at,
    by,
    state,
    reason: null,
  })

  test('what needs attention is first, then soonest first', () => {
    const [a, b, c] = [
      time('2090-01-01T00:00:00.000Z', 'scheduled'),
      time('2090-01-03T00:00:00.000Z', 'not-published'),
      time('2090-01-02T00:00:00.000Z', 'scheduled'),
    ]
    expect([c, a, b].sort(byTime)).toEqual([b, a, c])
  })

  test('one the person may not open is whose it is, alone or in a release, with no reason', () => {
    const goLive = { at: AT, by, reason: null }
    const rows: ComingUp[] = [
      { kind: 'workspace', owner: 'Sam Okafor', state: 'cannot-publish', changes: 4, goLive },
      { kind: 'workspace', key: 'w', name: 'Mine', state: 'scheduled', changes: 1, goLive },
      {
        kind: 'release',
        key: 'r',
        name: 'January launch',
        state: 'scheduled',
        changes: 3,
        goLive,
        workspaces: [
          { key: 'w2', name: 'Spring sale', owner: 'Priya Nair', changes: 2 },
          { owner: 'Sam Okafor', changes: 1 },
        ],
      },
      { kind: 'release', key: 'r2', name: 'Later', state: 'ready', changes: 0, workspaces: [] },
    ]
    const others = othersScheduled(rows)
    expect(others.map((o) => [o.owner, o.changes, o.goLive.state, o.release?.name])).toEqual([
      ['Sam Okafor', 4, 'cannot-publish', undefined],
      ['Sam Okafor', 1, 'scheduled', 'January launch'],
    ])
    expect(goLiveWords(time('2090-01-03T00:00:00.000Z', 'not-published'))).toBe(
      'not published 2090-01-03 00:00 UTC',
    )
    expect(goLiveWords(time('2090-01-03T00:00:00.000Z', 'cannot-publish'))).toBe(
      'goes live 2090-01-03 00:00 UTC, scheduled by Priya Nair; can’t be published',
    )
  })
})

describe('a release at the command line (story 790)', () => {
  test('a dry run names the conflict and makes nothing', () => {
    const args = ['release', 'new', 'Spring opening', '--add', 'Spring menu,Opening hours']
    const done = json<{ made: boolean; conflicts: ShownConflict[] }>(...args, '--dry-run')
    expect(done.made).toBe(false)
    expect(done.conflicts.map((c) => [c.name, c.what])).toEqual([['Home', 'Title']])
    refused(['release', 'show', 'Spring opening'], 'not_found', 'There is no release')
    refused(
      ['release', 'new', 'Spring opening', '--add', 'Spring menu,No such'],
      'not_found',
      'No such',
    )
    expect(json<{ releases: unknown[] }>('release', 'list').releases).toEqual([])
  }, 120_000)

  test('made without an answer it waits for one; settled, it is ready', () => {
    const made = ok(...['release', 'new', 'Spring opening', '--add', 'Spring menu,Opening hours'])
    expect(made).toContain('Spring opening  1 conflict')
    held(['release', 'publish', 'Spring opening', '--yes'], 'both change Home: Title')
    held(['workspace', 'publish', 'Spring menu', '--yes'], 'In release Spring opening')
    expect(ok('release', 'show', 'Spring opening')).toContain('Our spring menu is here')
    expect(ok('workspace', 'status', 'Spring menu')).toContain('in release Spring opening')
    const settled = ok('release', 'settle', 'Spring opening', '--take', 'Spring menu')
    expect(settled).toContain('Spring opening  ready')
    expect(title('--workspace', 'Opening hours')).toContain('Our spring menu is here')
  }, 180_000)

  test('scheduled with --at, unscheduled, renamed, and one taken out and put back', () => {
    ok('release', 'publish', 'Spring opening', '--at', AT)
    expect(shown().goLive).toBeUndefined()
    expect(ok('release', 'publish', 'Spring opening', '--at', AT, '--yes')).toContain(
      'goes live 2090-03-01 09:00 UTC',
    )
    expect(shown()).toMatchObject({
      state: 'scheduled',
      goLive: { at: new Date(AT).toISOString() },
    })
    refused(['release', 'delete', 'Spring opening', '--yes'], 'conflict', 'Scheduled')
    expect(ok('release', 'remove', 'Spring opening', 'Opening hours')).toContain(
      '1 workspace stays scheduled for 2090-03-01 09:00 UTC',
    )
    ok('release', 'unschedule', 'Spring opening')
    refused(['release', 'unschedule', 'Spring opening'], 'conflict', 'is not scheduled')
    ok('release', 'add', 'Spring opening', 'Opening hours')
    ok('release', 'rename', 'Spring opening', 'Summer opening')
    expect(shown('Summer opening').workspaces).toHaveLength(2)
    ok('release', 'rename', 'Summer opening', 'Spring opening')
  }, 240_000)

  test('a workspace scheduled alone needs --yes to go in', () => {
    ok('workspace', 'open', 'Timed')
    ok('content', 'new', '/Later', '--type', 'contentPage', '--workspace', 'Timed')
    ok('workspace', 'publish', 'Timed', '--at', AT, '--yes')
    // Story 791: beside the releases, before those not scheduled.
    expect(ok('release', 'list')).toMatch(
      /Timed {2}workspace, 1 page new, goes live 2090-03-01 09:00 UTC, scheduled by .+\n.*Spring opening {2}ready/,
    )
    const listed = json<{ releases: unknown[]; scheduled: ComingUp[] }>('release', 'list')
    expect([listed.releases.length, listed.scheduled.map((w) => [w.name, w.state])]).toEqual([
      1,
      [['Timed', 'scheduled']],
    ])
    const timed = json<{ items: Array<{ name: string }>; others: unknown[] }>(
      ...['workspace', 'list', '--scheduled'],
    )
    expect([timed.items.map((w) => w.name), timed.others]).toEqual([['Timed'], []])
    refused(['release', 'new', 'Later', '--add', 'Timed'], 'confirmation_required', '--yes')
    ok('release', 'new', 'Later', '--add', 'Timed', '--yes')
    expect(json<{ goLive: unknown }>('workspace', 'status', 'Timed').goLive).toBeNull()
    refused(['release', 'delete', 'Later'], 'confirmation_required', '--yes')
    ok('release', 'delete', 'Later', '--yes')
  }, 240_000)

  test('a dry run publishes nothing; --yes publishes all of it as one change', () => {
    const tried = ok('release', 'publish', 'Spring opening', '--dry-run')
    expect(tried).toContain('it would be published')
    expect(title()).not.toContain('Our spring menu is here')
    const done = json<{ published: boolean; changeId: string }>(
      ...['release', 'publish', 'Spring opening', '--yes'],
    )
    expect(done.published).toBe(true)
    expect(done.changeId).toBeTruthy()
    expect(title()).toContain('Our spring menu is here')
    // The page made in the other workspace is live with it.
    expect(ok('content', 'show', '/Opening hours')).toMatch(/published\b/)
    expect(shown()).toMatchObject({ state: 'published' })
    const listed = json<{ releases: unknown[]; published: ShownRelease[] }>('release', 'list')
    expect([listed.releases.length, listed.published.map((r) => r.name)]).toEqual([
      0,
      ['Spring opening'],
    ])
  }, 180_000)
})
