/**
 * What asked a file store for anything while a transaction was open (story 1314), which keeps the
 * others waiting for as long as the store takes: it fails the test that made it.
 */
import type { StoreWatch } from '../../packages/data/src/ambient.ts'

const WATCH = Symbol.for('crombolo.store.transactions')

/**
 * What does so still, by its function, until story 1315 mends it: the line of the call's stack it
 * is known by, as an unnamed function inside it asks and the stack often ends there.
 */
export const KNOWN: Readonly<Record<string, RegExp>> = {
  removeUnsavedMedia: /at [^\n]*\/placed-media\.ts:/,
  sweepStaged: /at (async )?<anonymous> \([^\n]*\/staged-media\.ts:/,
}

/** Whether a call, by its stack, is one of those. Pure. */
export const isKnown = (stack: string): boolean =>
  Object.values(KNOWN).some((line) => line.test(stack))

// Ten lines end before who opened the transaction is named.
Error.stackTraceLimit = Math.max(Error.stackTraceLimit ?? 0, 40)

const problems: string[] = []

/** What was asked since this was last called. */
export const storesAsked = (): string[] => problems.splice(0)

const at = globalThis as { [WATCH]?: StoreWatch }
at[WATCH] = {
  asked(call, began) {
    const said = `${call.stack}\n${began?.stack ?? 'The transaction began where nothing says.'}`
    if (!isKnown(call.stack ?? '')) problems.push(said)
  },
}
