/**
 * Story 938: the pairs that wait for a story, and what breaks a rule on purpose. A pair that waits
 * must fail as its story says; the fix takes it off. An exception names the story that decided it.
 */

export interface Waits {
  /** Its number, or what is wrong where it has none yet. */
  story: number | string
  fault: RegExp
  pairs: readonly string[]
  /** Steps after which a longer sequence shows it too, as `tree in place: operation`; all of them. */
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

const everywhere = (name: string, trees = ['pages', 'media', 'library']) =>
  trees.map((tree) => `sequence ${name} (${tree})`)

export const WAITING: readonly Waits[] = [
  {
    story: 1039,
    fault:
      /^(unasked: Imported|(published|meant|undone): (Imported|what (was made|step \d+ made)|in )|refused: sort was refused: The parent, or one of the items)/,
    pairs: [
      ...everywhere('imported in a workspace, and elsewhere in Main', ['pages', 'media']),
      ...everywhere('imported in both, then deleted in the workspace', ['pages', 'media']),
      ...everywhere('imported in both, then put in order', ['pages']),
      ...everywhere('imported in both, then binned in Main', ['library']),
    ],
    after: [/ in a workspace: import$/, / in Main: import$/],
  },
  {
    story: 1015,
    fault: /^undone: no change was recorded/,
    pairs: ['pages in Main: copy, then undo'],
  },
  {
    story: 1015,
    fault: /^undone: in .* the order is /,
    after: /^pages in Main: (bin|delete)$/,
    pairs: [
      'pages in Main: bin, then undo',
      'sequence 934',
      ...everywhere('deleted beside what a workspace moves, then undone', ['pages']),
    ],
  },
  {
    story: 1014,
    fault: /^refused: publish was refused: An ancestor is not published/,
    after: /^library in a workspace: publish$/,
    pairs: [
      'library in a workspace: leaf: change, then publish',
      'library in a workspace: leaf: publish, then change',
      'library in a workspace: leaf: publish, then publish',
      'library in a workspace: leaf: publish, then unpublish',
      'library in a workspace: leaf: publish, then move',
      'library in a workspace: leaf: publish, then copy',
      'library in a workspace: leaf: publish, then bin',
      'library in a workspace: leaf: publish, then delete',
      'library in a workspace: leaf: publish, then undo',
      'library in a workspace: leaf: publish, then make what it is in',
      'library in a workspace: leaf: unpublish, then publish',
      'library in a workspace: leaf: move, then publish',
      'library in a workspace: leaf: undo, then publish',
      'library in a workspace then in Main: leaf: publish, then change',
      'library in a workspace then in Main: leaf: publish, then publish',
      'library in a workspace then in Main: leaf: publish, then unpublish',
      'library in a workspace then in Main: leaf: publish, then move',
      'library in a workspace then in Main: leaf: publish, then copy',
      'library in a workspace then in Main: leaf: publish, then bin',
      'library in a workspace then in Main: leaf: publish, then delete',
      'library in Main then in a workspace: leaf: change, then publish',
      'library in Main then in a workspace: leaf: unpublish, then publish',
      'library in Main then in a workspace: leaf: move, then publish',
      'library in Main then in a workspace: leaf: copy, then publish',
      'library in Main then in a workspace: leaf: restore, then publish',
      ...everywhere('taken out of the bin, then set to go live', ['library']),
    ],
  },
  {
    story: 943,
    fault: /^undone: no change was recorded/,
    pairs: ['media in Main: delete, then undo', 'media in Main: leaf: delete, then undo'],
  },
]
