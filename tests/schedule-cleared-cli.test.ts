/**
 * Story 911: a time set or cleared from the command line leaves a draft a draft, here and on a
 * hosted site.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { commandBeside, type Ran } from './support/command.ts'
import { CONTENT_SITE } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { hostedContent } from './support/hosted-content.ts'
import { localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const AT = '2098-01-04T09:00:00.000Z'
const WAITS = 'PublishedPendingChanges'
const UNTIL = '2098-02-04T09:00:00.000Z'
const cleanup: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function follow(run: (...args: string[]) => Promise<Ran>) {
  const ok = async (...args: string[]) => {
    const done = await run(...args)
    expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
    return done.out
  }
  /** Whether its draft still waits, and the page's times. */
  const stands = async () => {
    const { schedule, variants } = JSON.parse(
      await ok('content', 'show', '/Home', '-o', 'json'),
    ) as { schedule: unknown; variants: Array<{ state: string }> }
    return [variants[0]?.state, schedule]
  }
  const times = (publishAt: string | null, unpublishAt: string | null) => [
    { culture: null, publishAt, unpublishAt },
  ]
  await ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Before', '--publish')
  await ok('content', 'update', '/Home', '--set', 'title=After')
  await ok('content', 'publish', '/Home', '--at', AT, '--until', UNTIL)
  expect(await stands()).toEqual([WAITS, times(AT, UNTIL)])
  await ok('content', 'unschedule', '/Home', '--only', 'publish')
  expect(await stands()).toEqual([WAITS, times(null, UNTIL)])
  await ok('content', 'unschedule', '/Home')
  expect(await stands()).toEqual([WAITS, []])
  await ok('content', 'unpublish', '/Home', '--at', UNTIL)
  expect(await stands()).toEqual([WAITS, times(null, UNTIL)])
  await ok('content', 'publish', '/Home')
  expect((await stands())[0]).toBe('Published')
}

describe('a draft with its times set and cleared from the command line', () => {
  test(`on a hosted site (${dialectUnderTest})`, async () => {
    const hosted = await hostedContent()
    cleanup.push(hosted.close)
    await follow(hosted.run)
  })

  test('in a site’s own folder', async () => {
    const here = localSite('schedule-cleared')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, CONTENT_SITE)
    const run = (...args: string[]) => commandBeside(args, { cwd: here.dir, env: here.env() })
    expect((await run('types', 'sync')).code).toBe(0)
    await follow(run)
  })
})
