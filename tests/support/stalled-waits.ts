/**
 * What waited for a SQLite transaction that waited for it, or for nothing the database could end
 * (story 1263): refused as busy on a site, it fails the test that made it, with where both began.
 */
import type { QueueWatch } from '../../packages/data/src/connection-queue.ts'

const WATCH = Symbol.for('crombolo.sqlite.queue')
/** Shorter than a test's time, so that what is said is where it waits. */
const IDLE_MS = 2000
const problems: string[] = []

/** The stalled waits since they were last asked for. */
export const stalledWaits = (): string[] => problems.splice(0)

const at = globalThis as { [WATCH]?: QueueWatch }
const other = at[WATCH]
/** Where the last transaction began, and ran its last statement: the one waited for, in a test. */
let began: Error | undefined
let ran: Error | undefined

at[WATCH] = {
  idleMs: IDLE_MS,
  began() {
    began = new Error('The transaction began here')
    ran = undefined
    return other?.began() ?? (() => {})
  },
  ran() {
    ran = new Error('It ran its last statement here')
  },
  waits: (sql) => other?.waits(sql),
  stalled(waiter) {
    problems.push(`${waiter.stack}\n${began?.stack ?? ''}\n${ran?.stack ?? ''}`)
    other?.stalled(waiter)
  },
}
