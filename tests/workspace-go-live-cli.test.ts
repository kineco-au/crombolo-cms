/**
 * Story 788 at the command line: a workspace given a time with `publish --at`, read back in
 * `list --scheduled` and `status`, and taken off with `unschedule`; a page in one refused a time.
 * Story 1117: one that puts a page up given a time to take it down with `--until`.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { needsSchedules, needsUntil } from '../packages/cli/src/support/workspace-requests.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

const AT = '2090-01-02T09:00:00Z'
const AT_ISO = '2090-01-02T09:00:00.000Z'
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
interface Status {
  goLive: { at: string; state: string; reason: string | null; by: { name: string } } | null
}
const status = () => json<Status>('workspace', 'status', 'Spring')

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  site = localSite('workspace-go-live')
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
  ok('workspace', 'open', 'Spring')
  ok('workspace', 'open', 'Other')
  ok('content', 'update', '/Home', '--set', 'title=New', '--workspace', 'Spring')
}, 180_000)
afterAll(() => rmSync(site.dir, { recursive: true, force: true }))

describe('a workspace scheduled at the command line (story 788)', () => {
  test('a site on an earlier release is refused a time, never asked to publish', () => {
    expect(() => needsSchedules({ offers: () => false, site: 'production' } as never)).toThrow(
      'This site needs a newer crombolo to schedule a workspace.',
    )
  })

  test('--at is tried first with --dry-run, and needs --yes; a time gone by is refused', () => {
    expect(ok('workspace', 'publish', 'Spring', '--at', AT, '--dry-run')).toContain('2090-01-02')
    expect(status().goLive).toBeNull()
    ok('workspace', 'publish', 'Spring', '--at', AT)
    expect(status().goLive).toBeNull()
    refused(['workspace', 'publish', 'Spring', '--at', '2001-01-01', '--yes'], 'usage', 'future')
    refused(['workspace', 'publish', 'Spring', '--at', 'soon', '--yes'], 'usage', '--at')
    expect(status().goLive).toBeNull()
  }, 120_000)

  test('scheduled, it is listed with its time, takes no change, and is given another', () => {
    const done = json<{ goesLiveAt: string | null }>(
      ...['workspace', 'publish', 'Spring', '--at', AT, '--yes'],
    )
    expect(done.goesLiveAt).toBe(AT_ISO)
    expect(status()).toMatchObject({ goLive: { at: AT_ISO, state: 'scheduled' } })
    expect(ok('workspace', 'status', 'Spring')).toContain('goes live 2090-01-02')
    const listed = json<{ items: Array<{ name: string }> }>('workspace', 'list', '--scheduled')
    expect(listed.items.map((w) => w.name)).toEqual(['Spring'])
    refused(
      ['content', 'update', '/Home', '--set', 'title=Late', '--workspace', 'Spring'],
      'refused',
      'Scheduled, so it can’t be changed.',
    )
    ok('workspace', 'publish', 'Spring', '--at', '2091-01-02T09:00:00Z', '--yes')
    expect(status().goLive?.at).toBe('2091-01-02T09:00:00.000Z')
  }, 120_000)

  test('unschedule: a dry run, then off, and refused where there is none', () => {
    ok('workspace', 'unschedule', 'Spring', '--dry-run')
    expect(status().goLive?.state).toBe('scheduled')
    const asks = run('workspace', 'unschedule', 'Spring')
    expect(asks.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(json<object>('workspace', 'unschedule', 'Spring', '--yes')).toMatchObject({
      unscheduled: true,
      wasAt: '2091-01-02T09:00:00.000Z',
    })
    expect(status().goLive).toBeNull()
    refused(['workspace', 'unschedule', 'Spring', '--yes'], 'conflict', 'is not scheduled')
    ok('content', 'update', '/Home', '--set', 'title=Later', '--workspace', 'Spring')
  }, 120_000)

  test('a page in a workspace is refused a time, saying what to use', () => {
    for (const command of ['publish', 'unpublish'])
      refused(
        ['content', command, '/Home', '--at', AT, '--workspace', 'Spring'],
        'usage',
        `crombolo workspace publish Spring --at`,
      )
  }, 60_000)
})

describe('a time to unpublish at the command line (story 1117)', () => {
  const UNTIL = '2090-02-01T17:00:00Z'
  const UNTIL_ISO = '2090-02-01T17:00:00.000Z'
  const until = () => json<{ until: string | null }>('workspace', 'status', 'Offer').until
  const publish = (...args: string[]) => ['workspace', 'publish', 'Offer', ...args]

  test('a site on an earlier release is refused one, never asked to publish', () => {
    expect(() => needsUntil({ offers: () => false, site: 'production' } as never)).toThrow(
      'This site needs a newer crombolo to unpublish a workspace’s pages at a time.',
    )
  })

  test('is after the time to publish and only for a workspace that puts a page up', () => {
    ok('workspace', 'open', 'Offer')
    ok('content', 'new', '/Offer', '--type', 'contentPage', '--workspace', 'Offer')
    refused(publish('--until', 'soon', '--yes'), 'usage', '--until')
    refused(publish('--until', '2001-01-01', '--yes'), 'usage', 'future')
    refused(publish('--at', UNTIL, '--until', AT, '--yes'), 'usage', 'after the time to publish')
    refused(
      ['workspace', 'publish', 'Offer,Spring', '--until', UNTIL, '--yes'],
      'usage',
      'one workspace at a time',
    )
    const none = run('workspace', 'publish', 'Spring', '--until', UNTIL, '--yes')
    expect(none.out + none.err).toContain('It puts no page up')
    expect(ok(...publish('--until', UNTIL, '--dry-run'))).toContain('2090-02-01')
    expect(until()).toBeNull()
  }, 180_000)

  test('goes with --at, is said by status, and is taken off with none', () => {
    expect(json<object>(...publish('--at', AT, '--until', UNTIL, '--yes'))).toMatchObject({
      goesLiveAt: AT_ISO,
      until: UNTIL_ISO,
    })
    expect(until()).toBe(UNTIL_ISO)
    expect(ok('workspace', 'status', 'Offer')).toContain('unpublished again 2090-02-01')
    ok(...publish('--at', AT, '--until', 'none', '--yes'))
    expect(until()).toBeNull()
    ok('workspace', 'unschedule', 'Offer', '--yes')
  }, 180_000)

  test('published now with it alone, a second change is scheduled to take the page down', () => {
    expect(json<object>(...publish('--until', UNTIL, '--yes'))).toMatchObject({
      published: true,
      until: UNTIL_ISO,
    })
    const { items } = json<{ items: Array<{ id: string; name: string; goLive: { at: string } }> }>(
      ...['changes', '--state', 'scheduled'],
    )
    expect(items.map(({ name, goLive }) => [name, goLive.at])).toEqual([
      ['Offer, until', UNTIL_ISO],
    ])
    ok('changes', 'publish', items[0]?.id as string, '--yes')
    expect(json<{ items: unknown[] }>('changes', '--state', 'scheduled').items).toEqual([])
  }, 180_000)
})
