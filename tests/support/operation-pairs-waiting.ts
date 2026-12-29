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
    story: 'one package imported in a workspace and in Main: two items under one key',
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
    story: 1022,
    fault: /^meant: done, though what it brings is binned/,
    pairs: everywhere('imported in a workspace over what is binned'),
    after: /in a workspace: import$/,
  },
  {
    story: 1023,
    fault: /^undone: .* is (out of the bin|in .*, not the top)/,
    pairs: everywhere('put in a folder, whose binning is undone twice', ['library']),
    after: /^library in Main: undo$/,
  },
  {
    story: 1022,
    fault: /^meant: Imported .*has “Imported: null”, not /,
    pairs: everywhere('imported over what was changed', ['media']),
    after: /^media in Main: undo$/,
  },
  {
    story: 1022,
    fault: /^undone: Imported .*is in the top, not /,
    pairs: everywhere('moved out of what was imported, then the import undone', ['media']),
    after: /^media in Main: import$/,
  },
  {
    story: 1023,
    fault: /^refused: undoing it was refused: Something it changed was changed again since/,
    pairs: everywhere('changed in the bin, then undone', ['pages']),
    after: /: bin$/,
  },
  {
    story: 1023,
    fault: /^undone: .* (is in the top, not |has “)/,
    pairs: [...everywhere('binned in the bin, changed, then undone', ['library'])],
    after: /^library in a workspace: bin$/,
  },
  {
    story: 1023,
    fault: /^undone: .* is in the top, not /,
    pairs: everywhere('brought back where what it was in is gone', ['pages', 'media']),
    after: /in Main: delete$/,
  },
  {
    story: 1023,
    fault: /^undone: .* is in (?!the top).*, not /,
    pairs: everywhere('moved into what is binned, then what it was in binned', ['pages', 'media']),
    after: /in Main: bin$/,
  },
  {
    story: 1023,
    fault: /^undone: .* is in the top, not /,
    pairs: [
      ...everywhere('binned in both, apart, then undone', ['media']),
      ...everywhere('binned, and what it was in deleted, then undone', ['pages']),
    ],
    after: /^(pages|media) in a workspace: (bin|delete)$/,
  },
  {
    story: 1023,
    fault: /^undone: .* has “/,
    pairs: everywhere('binned in both, changed, then undone', ['media']),
    after: [/^media in Main: bin$/, /^media in a workspace: change$/],
  },
  {
    story: 1023,
    fault: /^refused: undoing it was refused: Something it changed was changed again since/,
    pairs: everywhere('taken down in the bin, then undone', ['pages']),
    after: /^pages in Main: undo$/,
  },
  {
    story: 1023,
    fault: /^refused: undoing it was refused: Something it changed was changed again since/,
    pairs: everywhere('taken down in a workspace, and binned by an undo, then undone', ['library']),
    after: [/^library in a workspace: unpublish$/, /^library in Main: undo$/],
  },
  {
    story: 1023,
    fault: /^undone: .* serves “/,
    pairs: everywhere('taken down after a publish that changed nothing, which is undone', [
      'library',
    ]),
    after: [/^library in a workspace: publish$/, /^library in Main: unpublish$/],
  },
  {
    story: 1017,
    fault: /^undone: .* is in the top, not /,
    pairs: ['library in Main: undo, then undo'],
  },
  {
    story: 1017,
    fault: /^(undone: Imported)/,
    pairs: [
      'library in Main: import, then undo',
      'library in a workspace: import, then make what it is in',
    ],
  },
  {
    story: 1017,
    fault: /^undone: .* has “/,
    after: / in Main: change$/,
    pairs: [
      ...everywhere('changed below what was binned, then undone', ['pages']),
      'library in Main: leaf: change, then undo what it is in',
      'library in Main: leaf: undo, then publish',
    ],
  },
  {
    story: 1015,
    fault: /^undone: no change was recorded/,
    pairs: ['pages in Main: copy, then undo'],
  },
  {
    story: 1017,
    fault: /^meant: a copy of .* is gone/,
    after: /: (bin|undo)$/,
    pairs: [
      'pages in Main: bin, then copy',
      'pages in Main: bin, then copy what is below it',
      'pages in a workspace then in Main: copy, then restore',
      'pages in Main then in a workspace: bin, then copy',
    ],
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
  {
    story: 998,
    fault: /^(published|unasked): field (extra|renamed) (is|was) /,
    pairs: [
      'types in a workspace: composition: move, then delete',
      'types in a workspace then in Main: page: move, then remove',
      'types in a workspace then in Main: page: move, then rename',
      'types in a workspace then in Main: page: move, then delete',
      'types in a workspace then in Main: page: move, then undo',
      'types in a workspace then in Main: composition: move, then remove',
      'types in a workspace then in Main: composition: move, then rename',
      'types in a workspace then in Main: composition: move, then delete',
      'types in a workspace then in Main: composition: move, then undo',
      'types in a workspace then in Main: block: move, then remove',
      'types in a workspace then in Main: block: move, then rename',
      'types in a workspace then in Main: block: move, then delete',
      'types in a workspace then in Main: block: move, then undo',
      'types in a workspace then in Main: media: move, then remove',
      'types in a workspace then in Main: media: move, then rename',
      'types in a workspace then in Main: media: move, then delete',
      'types in a workspace then in Main: media: move, then undo',
      'types in a workspace then in Main: unused: move, then remove',
      'types in a workspace then in Main: unused: move, then rename',
      'types in a workspace then in Main: unused: move, then delete',
      'types in a workspace then in Main: unused: move, then undo',
      'types in Main then in a workspace: page: add again, then move',
      'types in Main then in a workspace: page: rename, then move',
      'types in Main then in a workspace: page: move, then move',
      'types in Main then in a workspace: page: undo, then move',
      'types in Main then in a workspace: composition: add again, then move',
      'types in Main then in a workspace: composition: rename, then move',
      'types in Main then in a workspace: composition: move, then move',
      'types in Main then in a workspace: composition: undo, then move',
      'types in Main then in a workspace: block: add again, then move',
      'types in Main then in a workspace: block: rename, then move',
      'types in Main then in a workspace: block: move, then move',
      'types in Main then in a workspace: block: undo, then move',
      'types in Main then in a workspace: media: add again, then move',
      'types in Main then in a workspace: media: rename, then move',
      'types in Main then in a workspace: media: move, then move',
      'types in Main then in a workspace: media: undo, then move',
      'types in Main then in a workspace: unused: add again, then move',
      'types in Main then in a workspace: unused: rename, then move',
      'types in Main then in a workspace: unused: move, then move',
      'types in Main then in a workspace: unused: make again, then move',
      'types in Main then in a workspace: unused: undo, then move',
      'types in a workspace: page: move, then add again',
      'types in a workspace: page: move, then move',
      'types in a workspace: page: move, then delete',
      'types in a workspace: page: undo, then move',
      'types in a workspace: composition: move, then add again',
      'types in a workspace: composition: move, then move',
      'types in a workspace: composition: undo, then move',
      'types in a workspace: block: move, then add again',
      'types in a workspace: block: move, then move',
      'types in a workspace: block: move, then delete',
      'types in a workspace: block: undo, then move',
      'types in a workspace: media: move, then add again',
      'types in a workspace: media: move, then move',
      'types in a workspace: media: move, then delete',
      'types in a workspace: media: undo, then move',
      'types in a workspace: unused: move, then add again',
      'types in a workspace: unused: move, then move',
      'types in a workspace: unused: move, then make again',
      'types in a workspace: unused: undo, then move',
    ],
  },
  {
    story: 1013,
    fault: /^damage: +type-gone/,
    pairs: ['types in Main: unused: make again, then undo'],
  },
  {
    story: 1013,
    fault: /^server error: /,
    pairs: ['types in a workspace: unused: delete, then make again'],
  },
]
