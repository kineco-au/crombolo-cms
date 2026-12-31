/**
 * Work under a lock that takes longer than the minute Postgres lets an ordinary transaction say
 * nothing: another server waits for it, and it ends as done. Takes about 80 seconds.
 *
 * Not collected by `bun test`; `bun run test:load` runs it. On SQLite a lock is in-process, so there
 * is nothing to lose.
 */
import { expect, test } from 'bun:test'
import { connect, Locks } from '@crombolo/data'
import { dialectUnderTest } from '../support/db.ts'

test.skipIf(dialectUnderTest !== 'postgres')(
  'work of 75 seconds keeps its lock, and another server waits for it',
  async () => {
    const [one, other] = [await connect(), await connect({ lockTimeoutMs: 100_000 })]
    try {
      const ended: string[] = []
      const work = one.locks
        .withLock(Locks.ContentTree, () =>
          one.transaction(async (tx) => {
            for (let n = 0; n < 75; n++) await tx.query('SELECT pg_sleep(1)')
            ended.push('work')
          }),
        )
        .then(() => 'done')
      await Bun.sleep(1000)
      const waited = other.locks.withLock(Locks.ContentTree, async () => ended.push('other'))
      expect(await work).toBe('done')
      await waited
      expect(ended).toEqual(['work', 'other'])
    } finally {
      await one.close()
      await other.close()
    }
  },
  120_000,
)
