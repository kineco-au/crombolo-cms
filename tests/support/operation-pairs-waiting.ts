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

export const WAITING: readonly Waits[] = [
  {
    story: 943,
    fault: /^undone: no change was recorded/,
    pairs: ['media in Main: delete, then undo', 'media in Main: leaf: delete, then undo'],
  },
  // What a second site found (story 1049), which has no story of its own yet.
  {
    story: 'a copy of a page for members is for anyone on the other site',
    fault: /^carried: .*: for is nothing, not “/,
    pairs: ['sequence carried: a page for members copied (pages)'],
    after: /^pages in .*: copy/,
  },
  {
    story: 'a Library folder put in the bin stays out of it on the other site, unsaid',
    fault: /^carried: [^:]*: (bin|in) is /,
    pairs: ['sequence carried: a Library folder binned (library)'],
    after: /^library in Main: (bin|delete)/,
  },
  {
    story: 'a page changed over a draft both sites have is a conflict on the other',
    fault: /^carried: (it has a conflict, over a draft both had: |[^:]*: (live )?(name|title) is )/,
    pairs: ['sequence carried: a page with a newer draft changed in a workspace (pages)'],
    after: /^pages in a workspace: /,
  },
  {
    story: 'a page with an edit not yet published isn’t deleted on the other site',
    fault:
      /^carried: (it has a conflict, over what was left there: |[^:]*: (bin|in|live name|live title) is )/,
    pairs: ['sequence carried: a page with an edit not yet published binned (pages)'],
    after: [/^pages in Main: /, /: (bin|delete)/],
  },
  {
    story: 'the undo of an import can’t be taken to another site',
    fault: /^carried: (the change was not given: .*bundle-before-files|[^:]*: (bin|in) is )/,
    pairs: ['pages', 'media', 'library'].map(
      (tree) => `sequence carried: an import undone (${tree})`,
    ),
    after: [/ in Main: import/, / in Main: undo/],
  },
  {
    story: 'what an undo puts back goes last on the other site',
    fault: /^carried: in .* the order is /,
    pairs: ['pages', 'media'].map((tree) => `sequence carried: a move undone (${tree})`),
    after: / in Main: undo/,
  },
  {
    story: 'a page live with a newer draft, brought back by an undo, isn’t live on the other site',
    fault: /^carried: ([^:]*: live (name|title) is nothing|in .* the order is )/,
    pairs: ['sequence carried: the bin of a page with a newer draft undone (pages)'],
    after: /^pages in Main: undo/,
  },
]
