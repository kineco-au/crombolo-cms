/**
 * A publish that takes longer than the minute Postgres lets an ordinary transaction say nothing
 * (story 1290): it is done, and another server that publishes the same page waits for it and is told
 * of the conflict. Takes about 80 seconds.
 *
 * Not collected by `bun test`; `bun run test:load` runs it. On SQLite a lock is in-process, so there
 * is nothing to lose.
 */
import { afterEach, expect, test } from 'bun:test'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import type { Db } from '@crombolo/data'
import { ambient } from '../../packages/data/src/ambient.ts'
import { dialectUnderTest } from '../support/db.ts'
import { another, closeSites, site } from '../support/waiting-workspaces.ts'

let over = () => {}
afterEach(async () => {
  over()
  await closeSites()
})

test.skipIf(dialectUnderTest !== 'postgres')(
  'a publish of 75 seconds is done, and another server’s of the same page is told of the conflict',
  async () => {
    const s = await site()
    const beside = await another(s.root, join(s.root, 'site.sqlite'))
    const memo = await s.page('note', 'Memo')
    const spring = await s.workspace('Spring', [[memo, 'Spring']])
    const summer = await s.workspace('Summer', [[memo, 'Summer']])
    let first = true
    over = atStopPoints(async (at) => {
      if (at !== 'publish:all-written' || !first) return
      first = false
      const tx = ambient.getStore()?.tx as Db
      for (let n = 0; n < 75; n++) await tx.query('SELECT pg_sleep(1)')
    })
    const publishing = s.merge(s.admin, spring)
    while (first) await Bun.sleep(20)
    let second = await s.merge(beside, summer)
    // Told each time that somebody is changing it, for as long as the first is at it.
    while (second.status === 503) second = await s.merge(beside, summer)
    expect([(await publishing).status, second.status]).toEqual([200, 409])
  },
  180_000,
)
