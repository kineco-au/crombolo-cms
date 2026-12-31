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
    // What an import makes again after it was deleted for good is left out, unsaid.
    story: 1082,
    fault: /^carried: ([^:]*: (bin|in) is |.* is not there$)/,
    after: [/ in Main: import/, /: delete|: the days pass/],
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
      {
        name: 'carried: imported again after the days of the bin took it',
        trees: ['media'],
        once: true,
        steps: [
          'Main: import Before',
          'Main: bin Before',
          'Main: the days pass',
          'Main: import Within',
        ],
      },
      {
        name: 'carried: imported again after a workspace deleted what it was in',
        trees: ['media'],
        steps: [
          'one workspace: delete Below',
          'Main: import Below',
          'one workspace: go live',
          'Main: import Above',
        ],
      },
    ],
  },
  {
    // What a workspace changed and binned has another name or file in the other site’s bin.
    story: 1078,
    fault: /^carried: [^:]*: (name|file) is “.*”, not “.*”$/,
    after: [/ in a workspace: (bin|delete)/, /: (change|move|replaceFile)/],
    kept: [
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
      {
        name: 'carried: changed and binned by a workspace, what it is in binned by another',
        trees: ['media'],
        steps: ['another: bin Item', 'one workspace: change Below', 'one workspace: bin Below'],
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
    // An undo that puts back in the bin what was taken out of it isn’t taken.
    story: 1078,
    fault:
      /^carried: (it has a conflict: .* (could not be moved here|is in the recycle bin here, and so is the page it belongs under)|[^:]*: bin is “out of the bin”, not “in the bin”)/,
    follows: ITS,
    after: [/ in Main: (bin|delete)/, / in Main: undo/],
    kept: [
      {
        name: 'carried: a restore undone',
        trees: ['pages'],
        steps: ['Main: bin Before', 'Main: restore Before', 'Main: undo step 2'],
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
    ],
  },
  {
    // A page with a draft in Main that the other site was never sent asks for that draft.
    story: 1145,
    fault: /^carried: it has a conflict, .* needs ".*", which this site does not have/,
    follows: ITS,
    after: [/^(pages|mixed) in Main: (change|note|writeDanish)/],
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
      {
        name: 'carried: a draft in Main, then taken down and noted by a workspace',
        trees: ['mixed'],
        steps: ['Main: note Home', 'one workspace: unpublish Home', 'one workspace: note Home'],
      },
      {
        name: 'carried: a draft in Main over a page a workspace changed, then taken down',
        trees: ['pages'],
        steps: ['one workspace: change Item', 'Main: change Item', 'Main: unpublish Item'],
      },
      {
        name: 'carried: a draft in Main, taken down there, then changed by a workspace',
        trees: ['pages'],
        steps: ['Main: change Deep', 'Main: unpublish Deep', 'another: change Deep'],
      },
      {
        name: 'carried: a draft in Main, binned, restored and changed again',
        trees: ['pages'],
        once: true,
        steps: [
          'Main: change Within',
          'Main: bin Within',
          'Main: restore Within',
          'Main: change Within',
        ],
      },
      {
        name: 'carried: a draft in Main in one language, taken down by a workspace and written by another',
        trees: ['mixed'],
        steps: [
          'Main: writeDanish Uses',
          'one workspace: unpublish Uses',
          'another: writeDanish Uses',
        ],
      },
      {
        name: 'carried: a draft in Main, then changed and taken down by a workspace',
        trees: ['pages'],
        between: ['postgres', 'sqlite'],
        once: true,
        steps: ['Main: change Deep', 'another: change Deep', 'another: unpublish Deep'],
      },
      {
        name: 'carried: a draft in Main over a page a workspace changed, what it is in binned',
        trees: ['pages'],
        between: ['sqlite', 'postgres'],
        steps: ['one workspace: bin Item', 'another: change Deep', 'Main: change Deep'],
      },
    ],
  },
  {
    // What was deleted before what it was in comes out of the bin with it there.
    story: 1078,
    fault: /^carried: .* is there, out of the bin$/,
    after: [/ in a workspace: (bin|delete)/, / in Main: (bin|delete)/, / in Main: restore/],
    kept: [
      {
        name: 'carried: deleted by a workspace, what it was in binned in Main and restored',
        trees: ['media'],
        once: true,
        steps: [
          'one workspace: delete Below',
          'Main: bin Item',
          'one workspace: go live',
          'Main: restoreTo Item',
        ],
      },
    ],
  },
  {
    // An import deleted, and that undone, is out of the bin on the other site alone; it may be 1078's.
    story: 1082,
    fault: /^carried: .* is there, out of the bin$/,
    after: [/ in Main: import/, / in Main: (bin|delete)/, / in Main: undo/],
    kept: [
      {
        name: 'carried: an import deleted, and that undone after a workspace imported',
        trees: ['pages'],
        asked: true,
        steps: [
          'Main: import Deep',
          'Main: delete Deep',
          'another: import Down',
          'Main: undo step 2',
        ],
      },
    ],
  },
  {
    // The same, where a workspace’s publish has given the other site the page since: no change is asked for.
    story: 1145,
    fault:
      /^carried: it has a conflict, over what was left there: .* was changed here since\. Choose /,
    follows: ITS,
    after: [/^(pages|mixed) in Main: (change|note|writeDanish)/, / in a workspace: unpublish/],
    kept: [
      {
        name: 'carried: a draft in Main in one language, taken down and renamed by a workspace and written by another',
        trees: ['mixed'],
        steps: [
          'Main: writeDanish Uses',
          'one workspace: unpublish Uses',
          'one workspace: rename Uses',
          'another: writeDanish Uses',
        ],
      },
    ],
  },
]
