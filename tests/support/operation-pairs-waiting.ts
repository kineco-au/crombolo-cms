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
    // A page restored under another name keeps it once the restore is undone.
    story: 1312,
    fault: /^undone: .* has “(.*) \(\d+\): .*”, not “\1: .*”$/,
    pairs: ['sequence restored under another name, and that undone (1312) (pages)'],
    after: [/ in Main: restoreTo/, / in Main: undo/],
  },
  {
    // Put back among others, one that the workspace binned isn't counted.
    story: 1313,
    fault: /^undone: in .* the order is /,
    pairs: ['sequence put in order and binned, and another undone (1313) (pages)'],
    after: [/ in a workspace: sort/, / in a workspace: (bin|delete)/, / in a workspace: undo/],
  },
  ...CARRIED.map(({ kept, ...waits }) => ({
    ...waits,
    pairs: kept.flatMap(({ name, trees }) => trees.map((tree) => `sequence ${name} (${tree})`)),
  })),
]
