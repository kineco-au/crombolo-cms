/**
 * What a second site that takes each change found (story 1049), by the story that fixes it, with
 * the sequences that show it. The fix of one takes it off, and keeps its sequences.
 */

import type { Kept } from './operation-sequences-kept.ts'

interface Carried {
  story: number
  fault: RegExp
  follows?: RegExp
  at?: RegExp
  after: readonly RegExp[]
  kept: readonly Kept[]
}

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
    // What a workspace changed and binned has another name or file in the other site’s bin.
    story: 1078,
    fault: /^carried: [^:]*: (name|file) is “.*”, not “.*”$/,
    after: [/ in a workspace: (bin|delete)/, /: (change|move|replaceFile)/],
    kept: [
      {
        name: 'carried: changed and binned by a workspace, what it is in binned in Main',
        trees: ['media'],
        steps: ['one workspace: change Deep', 'one workspace: bin Deep', 'published: bin Below'],
      },
      {
        name: 'carried: its file replaced and binned by a workspace, what uses it deleted in Main',
        trees: ['mixed'],
        steps: [
          'one workspace: replaceFile Photo',
          'published: delete Uses',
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
    after: [/^(library|mixed) .*: copy/],
    kept: [
      {
        name: 'carried: a Library item copied',
        trees: ['mixed'],
        steps: ['published: copy Saying'],
      },
      {
        name: 'carried: copied by a workspace and in Main',
        trees: ['library'],
        steps: ['one workspace: copy Never', 'published: copy Never'],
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
    // What is put in order, and one made there by the same change, is refused on the other site.
    story: 1079,
    fault: /^carried: it has a conflict: .* (pages|items) were put in another order here since/,
    follows: ITS,
    after: [/ in a workspace: sort/],
    kept: [
      {
        name: 'carried: put in order, and one more made there',
        trees: ['pages'],
        steps: ['one workspace: sort Below', 'one workspace: make Item'],
      },
      {
        name: 'carried: media put in order, and one more made there',
        trees: ['media'],
        steps: ['published: import Above', 'another: make Above', 'another: sort what step 1 made'],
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
    // What was deleted before what it was in comes out of the bin with it there.
    story: 1078,
    fault: /^carried: .* is there, out of the bin$/,
    after: [/ in a workspace: (bin|delete)/, / published: (bin|delete)/, / published: restore/],
    kept: [
      {
        name: 'carried: deleted by a workspace, what it was in binned in Main and restored',
        trees: ['media'],
        once: true,
        steps: [
          'one workspace: delete Below',
          'published: bin Item',
          'one workspace: go live',
          'published: restoreTo Item',
        ],
      },
    ],
  },
  {
    // An empty Library folder gone for good there isn't made again as its deletion is undone; the answer names it.
    story: 1078,
    fault: /^carried: (Above|Before|Item|Below|After|Target|Within|Spare|Theirs) is not there$/,
    at: /^(undo|ask to undo|publish the undo of)$/,
    after: [/^library .*: (bin|delete)/, /^library published: the days pass$/],
    kept: [
      {
        name: 'carried: a Library folder binned, gone after its days, and that undone',
        trees: ['library'],
        steps: ['published: bin Above', 'published: the days pass', 'published: undo step 1'],
      },
      {
        name: 'carried: a Library folder with a folder in it binned, gone after its days, and that undone',
        trees: ['library'],
        once: true,
        steps: ['published: bin Target', 'published: the days pass', 'published: undo step 1'],
      },
      {
        name: 'carried: a Library folder emptied first, binned with what it is in, gone after its days, and that undone',
        trees: ['library'],
        steps: [
          'published: delete Deep',
          'published: bin Item',
          'published: the days pass',
          'published: undo step 2',
        ],
      },
    ],
  },
  {
    // A Library folder an import makes stays in the bin there, and the answer names it.
    story: 1078,
    fault:
      /^carried: Imported: (in is “the top”, not “<.*>”|bin is “in the bin”, not “out of the bin”)$/,
    after: [
      /^library in a workspace: import/,
      /^library published: import/,
      /^library published: delete/,
    ],
    kept: [
      {
        name: 'carried: a Library folder imported twice, one undone and deleted for good',
        trees: ['library'],
        ahead: true,
        steps: [
          'another: import Spare',
          'published: import Spare',
          'published: undo step 2',
          'published: delete what step 2 made',
        ],
      },
      {
        name: 'carried: a Library folder imported twice, binned and deleted for good',
        trees: ['library'],
        once: true,
        steps: [
          'another: import Target',
          'published: import Target',
          'published: bin what step 2 made',
          'published: delete what step 2 made',
        ],
      },
    ],
  },
  {
    // What a revert puts back in the bin, in the folder it was in there, is in the bin by itself there.
    story: 1078,
    fault: /^carried: [^:]*: in is “the top”, not “.*”$/,
    at: /^(undo|publish the undo of)$/,
    after: [/^library in a workspace: (bin|delete)/, /^library published: (bin|delete)/],
    kept: [
      {
        name: 'carried: binned by a workspace, its folder binned in Main first, and that undone',
        trees: ['library'],
        once: true,
        steps: [
          'one workspace: bin Newer',
          'published: bin Above',
          'one workspace: go live',
          'published: undo step 3',
        ],
      },
    ],
  },
]
