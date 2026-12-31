/**
 * Story 865: `content unschedule --workspace` says which pages have a time in Main and none in the
 * workspace, here and on a hosted site, and clears nothing in Main.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Db, DocumentRepository, WorkspaceRepository } from '@crombolo/data'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import type { Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import { localSite, withSiteDb } from './support/local-site.ts'
import { timesInMain } from './support/main-draft.ts'
import { commandBesideLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const AT = '2098-01-04T09:00:00.000Z'
const UNTIL = '2098-02-04T09:00:00.000Z'
const times = [{ culture: null, publishAt: AT, unpublishAt: UNTIL }]
const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Site {
  run(...args: string[]): Promise<Ran>
  use<T>(work: (db: Db) => Promise<T>): Promise<T>
}

async function follow({ run, use }: Site) {
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  const unschedule = (...args: string[]) => ok('content', 'unschedule', ...args)
  const asked = async (...args: string[]) =>
    JSON.parse(await unschedule(...args, '-o', 'json')) as {
      pages: Array<{ name: string }>
      scheduledInMain: Array<{ key: string; name: string; scheduled: unknown }>
      changed: boolean
      workspace: string | null
    }
  const inMain = async (page: string) =>
    (JSON.parse(await ok('content', 'show', page, '-o', 'json')) as { schedule: unknown }).schedule

  await ok('content', 'new', '/Home', '--type', 'contentPage')
  await ok('content', 'new', '/Home/Offers', '--type', 'contentPage')
  const { key } = JSON.parse(await ok('content', 'show', '/Home/Offers', '-o', 'json')) as {
    key: string
  }
  await use((db) => timesInMain(db, key, { at: AT, until: UNTIL }))

  // A workspace of a name nobody has opened is not opened by asking.
  const none = await run('content', 'unschedule', '/Home/Offers', '--workspace', 'Later')
  expect(none.code).toBe(ERROR_KINDS.not_found.exitCode)
  expect(await use((db) => new WorkspaceRepository(db).openNamed('Later'))).toBeUndefined()

  await ok('content', 'update', '/Home', '--set', 'title=x', '--workspace', 'Spring')
  const there = ['--workspace', 'Spring']
  const said = await unschedule('/Home/Offers', ...there)
  expect(said).toContain(`scheduled in Main Offers  publish ${AT}  unpublish ${UNTIL}`)
  expect(said).toContain('without --workspace')
  expect(said).not.toContain('Nothing was scheduled')
  const held = [{ key: expect.any(String), name: 'Offers', scheduled: times }]
  for (const more of [[], ['--dry-run']])
    expect(await asked('/Home/Offers', ...there, ...more)).toEqual({
      pages: [],
      scheduledInMain: held,
      changed: false,
      workspace: 'Spring',
    })
  expect((await asked('/Home', ...there)).scheduledInMain).toEqual([])
  expect(await unschedule('/Home', ...there)).toContain('Nothing was scheduled.')
  expect((await asked('/Home', '--descendants', ...there)).scheduledInMain).toEqual(held)
  // Only what was asked about is named.
  expect((await asked('/Home/Offers', ...there, '--only', 'publish')).scheduledInMain).toEqual([
    { ...held[0], scheduled: [{ culture: null, publishAt: AT, unpublishAt: null }] } as never,
  ])
  expect((await asked('/Home/Offers', ...there, '--culture', 'en-US')).scheduledInMain).toEqual([])
  expect(await inMain('/Home/Offers')).toEqual(times)

  // One with a time of its own there is cleared there, and is not named.
  await use(async (db) => {
    const workspace = await new WorkspaceRepository(db).openNamed('Spring')
    await new DocumentRepository(db)
      .inWorkspace(workspace?.id as number)
      .setSchedule(key, [{ culture: null, publishTime: new Date(AT), unpublishTime: null }])
  })
  const own = await asked('/Home/Offers', ...there, '--dry-run')
  expect(own.pages.map((p) => p.name)).toEqual(['Offers'])
  expect(own.scheduledInMain).toEqual([])
  expect(await inMain('/Home/Offers')).toEqual(times)

  // Without --workspace it is cleared, and nothing is said of Main.
  expect(await asked('/Home/Offers')).toMatchObject({ scheduledInMain: [], changed: true })
  expect(await inMain('/Home/Offers')).toEqual([])
}

describe('content unschedule --workspace', () => {
  test(`on a hosted site (${dialectUnderTest})`, async () => {
    const hosted = await hostedContent({ workspaces: true })
    cleanup.push(hosted.close)
    await follow({ run: hosted.run, use: (work) => work(hosted.db) })
  })

  test('in a site’s own folder', async () => {
    const here = localSite('unschedule-in-workspace')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, CONTENT_SITE)
    writeFileSync(join(here.dir, 'crombolo.config.ts'), 'export default { workspaces: true }\n')
    const run = (...args: string[]) => commandBesideLive(args, { cwd: here.dir, env: here.env() })
    expect((await run('types', 'sync')).code).toBe(0)
    await follow({ run, use: (work) => withSiteDb(here, work) })
  })
})
