/**
 * Story 938: the pairs that wait for a story, and what breaks a rule on purpose. A pair that waits
 * must fail as its story says; the fix takes it off. An exception names the story that decided it.
 */

import { CARRIED } from './operation-second-waiting.ts'

export interface Waits {
  /** Its number, or what is wrong where it has none yet. */
  story: number | string
  fault: RegExp
  /** What comes with it, and alone would be another fault. */
  follows?: RegExp
  pairs: readonly string[]
  /** Steps after which a longer sequence shows it too, as `tree in place: operation`; all of them.
   *  In a workspace the second site takes while it is open, `, taken while open` follows. */
  after?: RegExp | readonly RegExp[]
}
export interface Excepted {
  story: number
  why: string
  fault: RegExp
  /** The pairs it is of; every pair without. */
  pairs?: RegExp
}

export const EXCEPTED: readonly Excepted[] = []

export const WAITING: readonly Waits[] = [
  {
    story: 943,
    fault: /^undone: no change was recorded/,
    pairs: ['media in Main: delete, then undo', 'media in Main: leaf: delete, then undo'],
  },
  ...CARRIED.map(({ kept, ...waits }) => ({
    ...waits,
    pairs: kept.flatMap(({ name, trees }) => trees.map((tree) => `sequence ${name} (${tree})`)),
  })),
]
