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
    // What a workspace made in what it then binned is out of the bin once its publish is undone.
    story: 1302,
    fault: /^undone: .* is (?:out of the bin|in .*, not the top)$/,
    pairs: [
      'pages in a workspace: make, then bin what it is in',
      'pages in a workspace: copy, then bin what it is in',
      'pages in a workspace: import, then bin what it is in',
      'media in a workspace: make, then bin what it is in',
      'media in a workspace: import, then bin what it is in',
    ],
    after: [/ in a workspace: (?:make|copy|import)/, / in a workspace: bin/],
  },
  {
    // What comes back with what it was in is in another order.
    story: 1302,
    fault: /^undone: in .* the order is /,
    pairs: [
      'pages in a workspace: sort, then bin what it is in',
      'pages in a workspace: delete, then bin what it is in',
      'media in a workspace: sort, then bin what it is in',
      'media in a workspace: delete, then bin what it is in',
    ],
    after: [/ in a workspace: (?:sort|delete)/, / in a workspace: bin/],
  },
  {
    // An undo that only moves something within the bin isn't made.
    story: 1302,
    fault:
      /^refused: undoing it was refused: Nothing it changed is left to undo\. Left where it is in the recycle bin/,
    pairs: [
      'sequence binned in both, apart, then undone (media)',
      'sequence binned by itself in what is then deleted from the bin, then undone (media)',
      'sequence binned by itself in what is then deleted from the bin, then undone (pages)',
    ],
    after: [/ in a workspace: bin/, / in Main: bin/, / in Main: undo/],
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
