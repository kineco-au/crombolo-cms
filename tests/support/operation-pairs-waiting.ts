/**
 * Story 938: the pairs that wait for a story, and what breaks a rule on purpose. A pair that waits
 * must fail as its story says; the fix takes it off. An exception names the story that decided it.
 */

export interface Waits {
  /** Its number, or what is wrong where it has none yet. */
  story: number | string
  fault: RegExp
  pairs: readonly string[]
  /** Steps after which a longer sequence shows it too, as `tree in place: operation`. */
  after?: RegExp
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
    story: 1021,
    fault:
      /^(damage: in-no-list: .* in the workspace|meant: (what|Imported) .* is (there|(there, )?in the bin)$)/,
    pairs: [
      ...everywhere('made where Main bins, then deletes'),
      ...everywhere('made where Main bins, then moved out'),
      ...everywhere('made in what Main binned after it was moved', ['pages', 'media']),
    ],
    after: /: (bin|delete)$/,
  },
  {
    story: 1021,
    fault: /^damage: parent-gone: library-item/,
    pairs: everywhere('made in a folder Main deletes', ['library']),
    after: /^library in Main: delete$/,
  },
  {
    story: 1024,
    fault:
      /^(meant: .* (is (in the bin|out of the bin|in .*, not )|serves nothing, not )|meant: done, though what it is in is not live|published: .*: binned is true, not false)/,
    pairs: [
      ...everywhere('binned in both, then moved out'),
      ...everywhere('binned, moved out, then set to go live', ['pages', 'library']),
      ...everywhere('binned, then moved to where Main has it'),
      ...everywhere('taken out of the bin, then binned again', ['pages', 'media']),
    ],
    after: /in a workspace: bin$/,
  },
  {
    story: 1024,
    fault:
      /^(meant: done, though it is gone: |damage: in-no-list: .*under something that can’t hold it)/,
    pairs: [
      ...everywhere('imported into what a workspace made', ['pages', 'media']),
      ...everywhere('made in what a workspace made', ['pages', 'media']),
    ],
    after: /in Main: (make|import)$/,
  },
  {
    story: 1022,
    fault: /^meant: done, though what it brings is binned/,
    pairs: everywhere('imported in a workspace over what is binned'),
    after: /in a workspace: import$/,
  },
  {
    story: 1024,
    fault:
      /^refused: (publish|move|make|copy) was refused: (There is no such page|.*recycle bin|An ancestor is not published)/,
    pairs: [
      ...everywhere('taken out of the bin, then set to go live', ['pages', 'library']),
      ...everywhere('taken out of the bin, then moved into', ['pages', 'media']),
      ...everywhere('moved out of what is taken down, then set to go live', ['pages']),
    ],
    after: /in a workspace: move$/,
  },
  {
    story: 1024,
    fault:
      /^refused: publishing was refused: .*(is no longer in Main|was moved to is in the recycle bin)/,
    pairs: [
      ...everywhere('put in order in Main’s bin', ['pages', 'media']),
      ...everywhere('moved into a folder in Main’s bin', ['library']),
      ...everywhere('deleted there once its import is undone', ['pages', 'media']),
    ],
    after: /: bin$|in Main: undo$/,
  },
  {
    story: 1021,
    fault:
      /^(published: .*: (parent is ".*", not null|binned is false, not true|(name|text|binned|rule|file) is gone, not )|refused: move was refused: The .* could not be found|undone: .* is gone$)/,
    pairs: [
      ...everywhere('binned by itself in what is then deleted', ['pages', 'media']),
      ...everywhere('binned by itself in what is then moved out', ['pages', 'media']),
      ...everywhere('binned by itself in what is then deleted, and moved out', ['pages', 'media']),
      ...everywhere('binned by itself in what is then deleted, and undone', ['pages', 'media']),
    ],
    after: /in a workspace: bin$/,
  },
  {
    story: 1023,
    fault: /^undone: .* is (out of the bin|in .*, not the top)/,
    pairs: everywhere('put in a folder, whose binning is undone twice', ['library']),
    after: /^library in Main: undo$/,
  },
  {
    story: 1021,
    fault: /^meant: .* is gone$/,
    pairs: everywhere('moved out of what is deleted, and moved again', ['pages', 'media']),
    after: /in a workspace: delete$/,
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
    story: 1024,
    fault: /^published: in .* the order is /,
    pairs: everywhere('taken out of the bin after something is made there', ['pages', 'media']),
    after: /in Main: bin$/,
  },
  {
    story: 1024,
    fault: /^meant: done, though it goes into itself/,
    pairs: everywhere('moved each into the other', ['pages', 'media']),
    after: /in a workspace: move$/,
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
    pairs: [
      ...everywhere('binned in the bin, moved out, then undone', ['library']),
      ...everywhere('binned in the bin, changed, then undone', ['library']),
    ],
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
    after: /^(library|media) in Main: change$/,
    pairs: [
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
    after: /^pages in Main: bin$/,
    pairs: ['pages in Main: bin, then undo', 'sequence 934'],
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
