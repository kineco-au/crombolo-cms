/**
 * What asked a file store for anything while a transaction was open (story 1314), which keeps the
 * others waiting for as long as the store takes: it fails the test that made it.
 */
import type { StoreWatch } from '../../packages/data/src/ambient.ts'

const WATCH = Symbol.for('crombolo.store.transactions')

/** What does so still, by the function that asks, and the story that will mend it. */
export const KNOWN: Readonly<Record<string, string>> = {
  sweepStaged: '1315',
  removeUnsavedMedia: '1315',
}

/** Whether the call or the transaction it is in belongs to one of those. Pure. */
export function isKnown(stacks: string, known: Readonly<Record<string, string>> = KNOWN): boolean {
  return Object.keys(known).some((name) => new RegExp(`\\bat (async )?${name}\\b`).test(stacks))
}

const problems: string[] = []

/** What was asked since this was last called. */
export const storesAsked = (): string[] => problems.splice(0)

const at = globalThis as { [WATCH]?: StoreWatch }
at[WATCH] = {
  asked(call, began) {
    const said = `${call.stack}\n${began?.stack ?? 'The transaction began where nothing says.'}`
    if (!isKnown(said)) problems.push(said)
  },
}
