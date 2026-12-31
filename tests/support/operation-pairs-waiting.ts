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
    story: 1246,
    fault: /^undone: .* serves (nothing, not “.*”|“.*”, not nothing)$/,
    pairs: [
      'sequence taken down with what it is in, deleted and undone in a workspace (1246) (pages)',
      'sequence taken down, what it is in deleted and undone in a workspace (1246) (pages)',
    ],
    after: [
      /^pages in a workspace: unpublish/,
      /^pages in a workspace: (bin|delete)/,
      /^pages in a workspace: undo/,
    ],
  },
  {
    story: 1247,
    fault: /^refused: (bin|delete) was refused: .* was deleted with /,
    pairs: [
      'sequence deleted in a workspace, what it was moved into deleted in Main (1247) (pages)',
      'sequence made and deleted in Main with what it was in, then deleted in a workspace (1247) (media)',
    ],
    after: [/^(pages|media) in a workspace: move/, /^(pages|media) in a workspace: (bin|delete)/],
  },
  {
    story: 1248,
    fault: /^unasked: .* was changed in both, and nothing was asked$/,
    pairs: [
      'sequence changed in two workspaces, asked at a publish that was refused, then restored in Main (1248) (media)',
    ],
    after: [/ in a workspace: change/, / in Main: (bin|delete)/, / in Main: restore/],
  },
  ...CARRIED.map(({ kept, ...waits }) => ({
    ...waits,
    pairs: kept.flatMap(({ name, trees }) => trees.map((tree) => `sequence ${name} (${tree})`)),
  })),
]
