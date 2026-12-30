/**
 * What a second site that takes each change found (story 1049), by the story that fixes it, with
 * the sequences that show it. The fix of one takes it off, and keeps its sequences.
 */

import type { SequenceTree } from './operation-sequences.ts'
import type { Kept } from './operation-sequences-kept.ts'

interface Carried {
  story: number
  fault: RegExp
  follows?: RegExp
  after: readonly RegExp[]
  kept: readonly Kept[]
}

const EACH: readonly SequenceTree[] = ['pages', 'media', 'library']
const ITS = /^carried: /

export const CARRIED: readonly Carried[] = [
  {
    // What an open workspace put in order is taken without its order, unsaid.
    story: 1079,
    fault: /^carried: in .* the order is /,
    after: [/: sort, taken while open/],
    kept: [
      {
        name: 'carried: put in order in a workspace taken while open',
        trees: ['pages', 'media'],
        ahead: true,
        steps: ['one workspace: sort Above'],
      },
    ],
  },
  {
    // An item and a field of its type, taken away in a workspace taken while open, are refused.
    story: 1080,
    fault: /^carried: it has a conflict: .* was changed here since, so it is not deleted/,
    follows: ITS,
    after: [/^mixed in a workspace: removeField/, /: (bin|delete), taken while open/],
    kept: [
      {
        name: 'carried: a field taken from a type, and its item binned, taken while open',
        trees: ['mixed'],
        ahead: true,
        steps: ['one workspace: removeField the rare type', 'one workspace: bin Rare'],
      },
    ],
  },
  {
    // One item binned by itself out of what is in the bin, taken while open, stays in it.
    story: 1078,
    fault: /^carried: [^:]*: in is “.*”, not “the top”$/,
    after: [/: (bin|delete), taken while open/],
    kept: [
      {
        name: 'carried: binned by itself out of the bin, taken while open',
        trees: ['pages'],
        ahead: true,
        steps: ['one workspace: bin Below', 'one workspace: go live', 'one workspace: bin Deep'],
      },
    ],
  },
  {
    // What an import makes again after it was deleted for good is left out, unsaid.
    story: 1082,
    fault: /^carried: ([^:]*: (bin|in) is |.* is not there$)/,
    after: [/ in Main: import/, / in Main: delete/],
    kept: [
      {
        name: 'carried: imported again after a deletion',
        trees: ['media'],
        steps: [
          'Main: import Below',
          'Main: delete what is below what step 1 made',
          'Main: import what step 1 made',
        ],
      },
    ],
  },
  {
    // What a workspace put in order and took out of Main’s bin is refused, taken while open.
    story: 1079,
    fault:
      /^carried: it has a conflict: .* is in the recycle bin here, and so is the page it belongs/,
    follows: ITS,
    after: [/ in Main: (bin|delete)/, /: (move|restore), taken while open/],
    kept: [
      {
        name: 'carried: put in order, binned in Main, then moved, taken while open',
        trees: ['media'],
        ahead: true,
        steps: [
          'Main: make Item',
          'another: sort what step 1 made',
          'Main: bin Above',
          'another: move Above',
        ],
      },
    ],
  },
  {
    // What a workspace changed and binned has another name or file in the other site’s bin.
    story: 1078,
    fault: /^carried: [^:]*: (name|file) is “.*”, not “.*”$/,
    after: [
      / in Main: (bin|delete)/,
      / in a workspace: (bin|delete)/,
      /: (change|move|replaceFile)/,
    ],
    kept: [
      {
        name: 'carried: renamed beside a copy as it was moved, then binned',
        trees: ['pages'],
        steps: [
          'another: copy Deep',
          'another: go live',
          'Main: bin Item',
          'one workspace: move Deep',
          'one workspace: bin Deep',
        ],
      },
      {
        name: 'carried: changed and binned by a workspace, what it is in binned in Main',
        trees: ['media'],
        steps: ['one workspace: change Deep', 'one workspace: bin Deep', 'Main: bin Below'],
      },
      {
        name: 'carried: its file replaced and binned by a workspace, what uses it deleted in Main',
        trees: ['mixed'],
        steps: [
          'one workspace: replaceFile Photo',
          'Main: delete Uses',
          'one workspace: bin Photo',
        ],
      },
    ],
  },
  {
    // A Library item copied beside itself is refused on the other site.
    story: 1081,
    fault: /^carried: it has a conflict: .* was made here too, as ".*", at the same address/,
    follows: ITS,
    after: [/^(library|mixed) in .*: copy/],
    kept: [
      { name: 'carried: a Library item copied', trees: ['mixed'], steps: ['Main: copy Saying'] },
      {
        name: 'carried: copied by a workspace and in Main',
        trees: ['library'],
        steps: ['one workspace: copy Never', 'Main: copy Never'],
      },
    ],
  },
  {
    // An item and its last use, taken away by one change, are refused on the other site.
    story: 1080,
    fault: /^carried: it has a conflict: .* is still used here by /,
    follows: ITS,
    after: [/^mixed in a workspace: (unpick|bin|delete)/],
    kept: [
      {
        name: 'carried: no longer used, and binned by the same change',
        trees: ['mixed'],
        steps: ['one workspace: unpick Uses', 'one workspace: bin Photo'],
      },
      {
        name: 'carried: binned with what uses it',
        trees: ['mixed'],
        steps: ['one workspace: bin Uses', 'one workspace: bin Photo'],
      },
    ],
  },
  {
    // Pages put in order and binned by one change break the other site’s staging.
    story: 1078,
    fault: /recycle bin can’t be put in order here/,
    follows: ITS,
    after: [/ in a workspace: sort/, / in a workspace: (bin|delete)/],
    kept: [
      {
        name: 'carried: put in order, and what they are in binned',
        trees: ['pages'],
        steps: ['one workspace: sort Below', 'one workspace: bin Item'],
      },
    ],
  },
  {
    // Pages put in order and one made there by one change are refused on the other site.
    story: 1079,
    fault: /^carried: it has a conflict: .* pages were put in another order here since/,
    follows: ITS,
    after: [/ in a workspace: sort/],
    kept: [
      {
        name: 'carried: put in order, and one more made there',
        trees: ['pages'],
        steps: ['one workspace: sort Below', 'one workspace: make Item'],
      },
    ],
  },
  {
    // What is moved into a page that the same change bins or deletes stays on the other site.
    story: 1078,
    fault:
      /^carried: .*( is there, out of the bin|: bin is “out of the bin”, not “in the bin”|: in is “.*”, not “.*”)$/,
    follows: ITS,
    after: [/ in a workspace: (move|make)/, / in a workspace: (bin|delete)/],
    kept: [
      {
        name: 'carried: moved, out of one binned and into another, by one change',
        trees: ['media'],
        steps: ['one workspace: bin Item', 'one workspace: move Deep', 'one workspace: bin Target'],
      },
      {
        name: 'carried: moved into what is then deleted',
        trees: ['pages', 'media'],
        steps: ['one workspace: move Before', 'one workspace: delete Target'],
      },
      {
        name: 'carried: moved into what is then binned',
        trees: ['pages', 'media'],
        steps: ['one workspace: move Item', 'one workspace: bin Target'],
      },
    ],
  },
  {
    // What was deleted for good from the first bin comes out of the second with its parent.
    story: 1078,
    fault: /^carried: .* is there, out of the bin$/,
    after: [/: (bin|delete)/, / in Main: delete/],
    kept: [
      {
        name: 'carried: deleted out of the bin, then its parent taken out',
        trees: ['media'],
        steps: ['Main: bin Item', 'Main: delete Below', 'one workspace: move Item'],
      },
    ],
  },
  {
    // Media binned by hand, then by a change that is undone, comes out of the second bin.
    story: 1078,
    fault: /^carried: [^:]*: bin is “out of the bin”, not “in the bin”/,
    follows: ITS,
    after: [/^(media|mixed) in Main: bin/, / in Main: undo/],
    kept: [
      {
        name: 'carried: binned in Main, deleted by a workspace, and that undone',
        trees: ['media'],
        steps: [
          'Main: bin Deep',
          'one workspace: delete Deep',
          'one workspace: go live',
          'Main: undo step 3',
        ],
      },
    ],
  },
  {
    // An undo that puts back in the bin what was taken out of it isn’t taken.
    story: 1078,
    fault:
      /^carried: (it has a conflict: .* (could not be moved here|is in the recycle bin here, and so is the page it belongs under)|[^:]*: bin is “out of the bin”, not “in the bin”)/,
    follows: ITS,
    after: [/ in Main: (bin|delete)/, / in Main: undo/],
    kept: [
      {
        name: 'carried: deleted out of a binned branch, and that undone',
        trees: ['media'],
        steps: ['Main: bin Item', 'Main: delete Deep', 'Main: undo step 2'],
      },
      {
        name: 'carried: a restore undone',
        trees: ['pages'],
        steps: ['Main: bin Before', 'Main: restore Before', 'Main: undo step 2'],
      },
      {
        name: 'carried: a move out of the bin undone',
        trees: ['pages'],
        steps: ['Main: bin Item', 'Main: move Item', 'Main: undo step 2'],
      },
    ],
  },
  {
    // A move or a copy is refused on the other site for a name something beside it has.
    story: 1081,
    fault:
      /^carried: it has a conflict: .* (is at the address of another page here|was made here too, as ".*", at the same address)/,
    follows: ITS,
    after: [/^pages in .*: copy/, /: (move|undo|change)/],
    kept: [
      {
        name: 'carried: renamed in a draft, then moved beside a copy',
        trees: ['pages'],
        steps: ['Main: copy Below', 'Main: change Below', 'Main: move Below'],
      },
      {
        name: 'carried: copied by two workspaces, one copy renamed in a draft',
        trees: ['pages'],
        steps: [
          'another: copy Below',
          'one workspace: copy Below',
          'one workspace: go live',
          'Main: change what step 2 made',
        ],
      },
      {
        name: 'carried: a move undone beside a copy of one name',
        trees: ['pages'],
        steps: ['Main: move Below', 'Main: move Below', 'Main: copy Below', 'Main: undo step 2'],
      },
    ],
  },
  {
    // A Library folder put in the bin stays out of it on the other site, unsaid.
    story: 1078,
    fault: /^carried: [^:]*: (bin|in) is /,
    after: [/^library in .*: (bin|delete)/],
    kept: [
      { name: 'carried: a Library folder binned', trees: ['library'], steps: ['Main: bin Below'] },
    ],
  },
  {
    // The undo of an import can’t be taken to another site.
    story: 1082,
    fault: /^carried: (the change was not given: .*bundle-before-files|[^:]*: (bin|in) is )/,
    after: [/: import/, / in Main: undo/],
    kept: [
      {
        name: 'carried: an import undone',
        trees: EACH,
        steps: ['Main: import Spare', 'Main: undo step 1'],
      },
      {
        name: 'carried: an import by a workspace undone',
        trees: ['library'],
        steps: ['one workspace: import Below', 'one workspace: go live', 'Main: undo step 2'],
      },
    ],
  },
  {
    // What an undo puts back goes last on the other site.
    story: 1079,
    fault: /^carried: in .* the order is /,
    after: [/ in Main: undo/],
    kept: [
      {
        name: 'carried: a move undone',
        trees: ['pages', 'media'],
        steps: ['one workspace: move Item', 'one workspace: go live', 'Main: undo step 2'],
      },
      {
        name: 'carried: a draft written over one both sites have, its page binned with a branch and that undone (1075)',
        trees: ['pages'],
        steps: ['Main: change Newer', 'Main: bin Item', 'Main: undo step 2'],
      },
      {
        name: 'carried: the bin of a page with a newer draft undone (1075)',
        trees: ['pages'],
        steps: ['one workspace: bin Newer', 'one workspace: go live', 'Main: undo step 2'],
      },
      {
        name: 'carried: a page with a newer draft deleted, and that undone (1075)',
        trees: ['pages'],
        steps: ['Main: delete Newer', 'Main: undo step 1'],
      },
    ],
  },
  {
    // What one change moves into one place arrives in another order.
    story: 1079,
    fault: /^carried: in .* the order is /,
    after: [/ in a workspace: (move|make|copy)/],
    kept: [
      {
        name: 'carried: two moved into one, one of them taken down',
        trees: ['pages'],
        steps: [
          'one workspace: unpublish Below',
          'one workspace: move Deep',
          'one workspace: move Below',
        ],
      },
      {
        name: 'carried: two moved into one, one of them in Main too',
        trees: ['media'],
        steps: ['one workspace: move Deep', 'one workspace: move Picture', 'Main: move Picture'],
      },
    ],
  },
  {
    // What was in the bin before it was deleted comes out of it, as that deletion is undone.
    story: 1078,
    fault: /^carried: .*: bin is “out of the bin”, not “in the bin”/,
    after: [/ in a workspace: bin/, / in a workspace: delete/, / in Main: undo/],
    kept: [
      {
        name: 'carried: binned by a workspace, deleted by another, and that undone',
        trees: ['pages'],
        steps: [
          'another: bin Below',
          'another: go live',
          'one workspace: delete Below',
          'one workspace: go live',
          'Main: undo step 4',
        ],
      },
    ],
  },
  {
    // Deleted out of a binned branch, it is there again once the branch is restored.
    story: 1078,
    fault: /^carried: .* is there, out of the bin/,
    after: [/ in Main: bin/, / in a workspace: delete/, / in Main: restore/],
    kept: [
      {
        name: 'carried: deleted by a workspace out of a binned branch, then that restored',
        trees: ['media'],
        steps: [
          'Main: bin Above',
          'another: delete Below',
          'another: go live',
          'Main: restore Above',
        ],
      },
    ],
  },
  {
    // The same where the branch is moved out, the deletion taken while open.
    story: 1078,
    fault: /^carried: .* is there, out of the bin/,
    after: [/ in Main: bin/, / in a workspace: delete, taken while open/, / in Main: move/],
    kept: [
      {
        name: 'carried: deleted by a workspace taken while open, what it was in binned, then moved out',
        trees: ['media'],
        ahead: true,
        steps: [
          'one workspace: delete Deep',
          'Main: bin Below',
          'one workspace: go live',
          'Main: move Below',
        ],
      },
    ],
  },
  {
    // A name given in one language by a workspace that bins the page too arrives with its restore.
    story: 1078,
    fault: /^carried: it has a conflict, .*: @name was changed here since/,
    follows: ITS,
    after: [/^mixed in a workspace: renameDanish/, / in a workspace: bin/, / in Main: restore/],
    kept: [
      {
        name: 'carried: renamed in one language and binned by a workspace, restored, and renamed by another',
        trees: ['mixed'],
        steps: [
          'another: renameDanish Rare',
          'one workspace: bin Rare',
          'one workspace: renameDanish Rare',
          'one workspace: go live',
          'Main: restore Rare',
        ],
      },
    ],
  },
  {
    // A time set on a page in the bin isn't sent.
    story: 1122,
    fault: /^carried: .*: time in .* is nothing, not “/,
    after: [/ in Main: bin/, / in Main: time/],
    kept: [
      {
        name: 'carried: given a time in the bin',
        trees: ['mixed'],
        steps: ['Main: bin About', 'Main: time About'],
      },
    ],
  },
  {
    // A page brought back by an undo has no times, and keeps them on the other site.
    story: 1122,
    fault: /^carried: .*: time in .* is “.*”, not nothing/,
    after: [/ in Main: time/, / in Main: delete/, / in Main: undo/],
    kept: [
      {
        name: 'carried: given a time, deleted, and that undone',
        trees: ['mixed'],
        steps: ['Main: time Old', 'Main: delete Old', 'Main: undo step 2'],
      },
    ],
  },
  {
    // One site alone shows it: an order given inside what is binned stays after the undo. It was 1113.
    story: 1150,
    fault: /^undone: in .* the order is /,
    after: [/^pages in Main: bin/, / in Main: sort/, / in Main: undo/],
    kept: [
      {
        name: 'put in order inside what is binned, and the bin undone',
        trees: ['pages'],
        steps: ['Main: bin Item', 'Main: sort Newer', 'Main: undo step 1'],
      },
    ],
  },
  {
    // A copy of a page with a draft the other site was never sent asks for that draft.
    story: 1145,
    fault: /^carried: it has a conflict, .* needs ".*", which this site does not have/,
    follows: ITS,
    after: [/^pages in Main: change/, / in a workspace: copy/, / in Main: unpublish/],
    kept: [
      {
        name: 'carried: a draft in Main, copied and moved by a workspace, taken down in Main',
        trees: ['pages'],
        steps: [
          'Main: change Within',
          'one workspace: copy Within',
          'Main: unpublish Within',
          'one workspace: move Within',
        ],
      },
    ],
  },
  {
    // The same page binned, then changed in a workspace taken while open.
    story: 1145,
    fault: /^carried: it has a conflict, .* was changed here since/,
    follows: ITS,
    after: [
      /^pages in Main: change/,
      / in a workspace: bin, taken while open/,
      / in a workspace: change, taken while open/,
    ],
    kept: [
      {
        name: 'carried: a draft in Main, binned by a workspace, then changed in one taken while open',
        trees: ['pages'],
        ahead: true,
        steps: [
          'Main: change Item',
          'one workspace: bin Item',
          'one workspace: go live',
          'one workspace: change Item',
        ],
      },
    ],
  },
]
