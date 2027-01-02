/**
 * Story 938: sequences a seed found that broke a rule, in the fewest steps, each kept under a
 * name. One that waits for a story is on the list in `operation-pairs-waiting.ts` too.
 */
import { CARRIED } from './operation-second-waiting.ts'
import type { Between, SequenceTree } from './operation-sequences.ts'
import type { Tree } from './operation-site.ts'

export interface Kept {
  name: string
  trees: readonly SequenceTree[]
  /** As `bun run test:sequences` prints them. */
  steps: readonly string[]
  /** Whether a second site takes each change of it (story 1049), which found it. */
  carried?: true
  /** The databases of the two, on Postgres, where the fault needs one or the other. */
  between?: Between
  /** Whether it takes the workspaces while they are open. */
  ahead?: true
  /** Each workspace is published as a change with no workspace (story 1148). */
  once?: true
  /** What each workspace puts up comes down at a time, after the last step (story 1117). */
  until?: true
  /** Each workspace is asked for before it goes live (story 1138). */
  asked?: true
  /** Each workspace has public files in it as it goes live (story 1221). */
  files?: true
  /** Its publish goes through, though Main has changed since (story 1086). */
  publishes?: true
}

const ALL: readonly Tree[] = ['pages', 'media', 'library']

export const KEPT: readonly Kept[] = [
  {
    name: 'made where Main bins, then deletes',
    trees: ALL,
    steps: ['one workspace: make Below', 'published: bin Below', 'published: delete Below'],
  },
  {
    name: 'made where Main bins, then moved out',
    trees: ALL,
    steps: [
      'one workspace: make Spare',
      'published: bin Spare',
      'one workspace: move what step 1 made',
    ],
  },
  {
    name: 'made in what Main binned after it was moved',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Below', 'published: bin Below', 'one workspace: make Below'],
  },
  {
    name: 'made in a folder Main deletes',
    trees: ['library'],
    steps: ['one workspace: make Spare', 'published: delete Spare'],
  },
  {
    name: 'binned, then moved to where Main has it',
    trees: ALL,
    steps: ['published: move Deep', 'one workspace: bin Deep', 'one workspace: move Deep'],
  },
  {
    name: 'binned in both, then moved out',
    trees: ALL,
    steps: ['one workspace: bin Deep', 'published: bin Deep', 'one workspace: move Deep'],
  },
  {
    name: 'binned, moved out, then set to go live',
    trees: ['pages', 'library'],
    steps: ['one workspace: bin Deep', 'one workspace: move Deep', 'one workspace: publish Deep'],
  },
  {
    name: 'binned in both, published and undone',
    trees: ALL,
    steps: [
      'one workspace: bin Deep',
      'published: bin Deep',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'made in what is put back in the bin',
    trees: ['pages', 'media'],
    steps: [
      'published: bin Below',
      'one workspace: move Below',
      'one workspace: make Below',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'imported into a folder Main bins',
    trees: ['library'],
    steps: ['one workspace: import Below', 'published: bin Below'],
  },
  {
    name: 'imported into a folder Main deletes',
    trees: ['library'],
    steps: ['one workspace: import Before', 'published: delete Before'],
  },
  {
    name: 'imported in a workspace, and elsewhere in Main',
    trees: ['pages', 'media'],
    steps: ['one workspace: import Target', 'published: import Item'],
  },
  {
    name: 'imported in both, then deleted in the workspace',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: import Target',
      'published: import Target',
      'one workspace: delete what step 1 made',
    ],
  },
  {
    name: 'moved in, deleted with it, then undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: move Deep',
      'one workspace: delete Target',
      'one workspace: undo Target',
    ],
  },
  {
    name: 'moved out of what is deleted, which is then undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: move Deep',
      'published: bin Above',
      'one workspace: delete Above',
      'one workspace: undo Above',
    ],
  },
  {
    name: 'changed below what is taken down, which is then undone',
    trees: ['pages'],
    steps: [
      'one workspace: change Deep',
      'one workspace: unpublish Below',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'put in order in what was moved to what Main bins',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Item', 'published: bin Target', 'one workspace: sort Deep'],
  },
  {
    name: 'copied out of what only members see',
    trees: ['pages'],
    steps: ['one workspace: make Members', 'one workspace: copy what is below what step 1 made'],
  },
  {
    name: 'imported in both, then put in order',
    trees: ['pages'],
    steps: [
      'one workspace: import Deep',
      'published: import Deep',
      'one workspace: sort what is below what step 1 made',
    ],
  },
  {
    name: 'imported in both, then binned in Main',
    trees: ['library'],
    steps: [
      'one workspace: import Below',
      'published: import Above',
      'published: bin what step 2 made',
    ],
  },
  {
    name: 'changed below what was binned, then undone',
    trees: ['pages'],
    steps: ['published: bin Above', 'published: change Below', 'published: undo step 1'],
  },
  {
    name: 'deleted beside what a workspace moves, then undone',
    trees: ['pages'],
    steps: [
      'published: delete Within',
      'one workspace: move Deep',
      'one workspace: go live',
      'published: undo step 1',
    ],
  },
  {
    name: 'binned in both, apart, then undone',
    trees: ['media'],
    steps: [
      'one workspace: bin Deep',
      'published: bin Above',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'binned, and what it was in deleted, then undone',
    trees: ['pages'],
    steps: [
      'one workspace: delete Item',
      'published: bin Never',
      'one workspace: go live',
      'published: undo step 2',
    ],
  },
  {
    name: 'binned in both, changed, then undone',
    trees: ['media'],
    steps: [
      'one workspace: bin Deep',
      'published: bin Deep',
      'one workspace: change Deep',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'binned with what is below it, deleted by a workspace, then undone',
    trees: ['media', 'pages'],
    steps: [
      'published: bin Below',
      'one workspace: delete Below',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'put in an imported folder, whose import is undone',
    trees: ['library'],
    steps: [
      'published: import Before',
      'published: make what step 1 made',
      'published: undo step 1',
    ],
  },
  {
    name: 'changed after what is in it was put in order, which is undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: sort Deep',
      'one workspace: go live',
      'published: change Deep',
      'published: undo step 2',
    ],
  },
  {
    name: 'deleted from a binned folder, whose binning is undone twice',
    trees: ['library'],
    steps: [
      'published: bin Target',
      'published: delete Within',
      'published: undo step 1',
      'published: undo step 3',
    ],
  },
  {
    name: 'taken down though never live, then changed, then undone',
    trees: ['library'],
    steps: [
      'one workspace: unpublish Never',
      'one workspace: go live',
      'published: change Never',
      'published: undo step 2',
    ],
  },
  {
    name: 'binned by itself in what is then deleted from the bin, then undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: bin Deep',
      'one workspace: change Deep',
      'published: bin Above',
      'one workspace: delete Above',
      'one workspace: go live',
      'published: undo step 5',
    ],
  },
  {
    name: 'deleted from a folder in the bin, then undone',
    trees: ['library'],
    steps: [
      'one workspace: make Before',
      'one workspace: go live',
      'published: bin Before',
      'one workspace: delete what step 1 made',
      'one workspace: go live',
      'published: undo step 5',
    ],
  },
  {
    name: 'moved out of a folder an undo took out of the bin, which is undone',
    trees: ['library'],
    steps: [
      'published: bin Target',
      'published: undo step 1',
      'published: move Within',
      'published: undo step 2',
    ],
  },
  {
    name: 'published as it was, then deleted with what it is in, then undone',
    trees: ['pages'],
    steps: ['published: publish Below', 'published: delete Item', 'published: undo step 1'],
  },
  {
    name: 'changed in a folder in the bin and deleted there, then the binning undone',
    trees: ['library'],
    steps: [
      'published: bin Above',
      'published: change Down',
      'published: delete Down',
      'published: undo step 1',
    ],
  },
  {
    name: 'binned by a publish, restored and deleted for good, then undone',
    trees: ['media'],
    steps: [
      'one workspace: bin Item',
      'one workspace: go live',
      'published: restore Item',
      'published: delete Item',
      'published: undo step 2',
    ],
  },
  {
    name: 'imported, binned and restored, then undone',
    trees: ['media'],
    steps: [
      'published: import Item',
      'published: bin what step 1 made',
      'published: restore what step 1 made',
      'published: undo step 1',
    ],
  },
  {
    name: 'moved in both to one place, then binned, then undone',
    trees: ['media'],
    steps: [
      'another: move Deep',
      'published: move Deep',
      'another: go live',
      'published: bin Deep',
      'published: undo step 3',
    ],
  },
  {
    name: 'taken down in the bin, then undone',
    trees: ['pages'],
    steps: [
      'published: make Item',
      'published: undo step 1',
      'published: unpublish what step 1 made',
      'published: undo step 3',
    ],
  },
  {
    name: 'taken down in a workspace, and binned by an undo, then undone',
    trees: ['library'],
    steps: [
      'one workspace: make Below',
      'one workspace: go live',
      'one workspace: unpublish what step 1 made',
      'published: undo step 2',
      'one workspace: go live',
      'published: undo step 5',
    ],
  },
  {
    name: 'taken down after a publish that changed nothing, which is undone',
    trees: ['library'],
    steps: [
      'one workspace: publish Deep',
      'one workspace: go live',
      'published: unpublish Deep',
      'published: undo step 2',
    ],
  },
  {
    name: 'changed in what is deleted, which is then undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: change Within',
      'one workspace: delete Target',
      'one workspace: undo Target',
    ],
  },
  {
    name: 'changed in what was moved out before Main bins it, then undone',
    trees: ['media', 'pages'],
    steps: [
      'one workspace: move Below',
      'published: bin Below',
      'one workspace: change Deep',
      'one workspace: undo Deep',
    ],
  },
  {
    name: 'taken down in what was taken out of the bin, then undone',
    trees: ['pages'],
    steps: [
      'published: bin Item',
      'one workspace: move Item',
      'one workspace: unpublish Deep',
      'one workspace: undo Deep',
    ],
  },
  {
    name: 'set to go live, taken out of the bin and binned again',
    trees: ['pages'],
    steps: [
      'one workspace: publish Spare',
      'published: bin Spare',
      'one workspace: move Spare',
      'one workspace: bin Spare',
    ],
  },
  {
    name: 'imported as a draft, set to go live, then taken down again',
    trees: ['pages'],
    steps: [
      'one workspace: import Item',
      'one workspace: publish what step 1 made',
      'one workspace: unpublish what step 1 made',
    ],
  },
  {
    name: 'changed in the bin, then undone',
    trees: ['pages'],
    steps: ['published: bin Item', 'published: change Item', 'published: undo step 2'],
  },
  {
    name: 'moved into a folder in Main’s bin',
    trees: ['library'],
    steps: ['published: bin Target', 'one workspace: move Newer'],
  },
  {
    name: 'taken out of the bin, then binned again',
    trees: ['pages', 'media'],
    steps: ['published: bin Deep', 'one workspace: move Deep', 'one workspace: bin Deep'],
  },
  {
    name: 'imported into what a workspace made',
    trees: ['pages', 'media'],
    steps: ['one workspace: make Below', 'published: import what step 1 made'],
  },
  {
    name: 'made in what a workspace made',
    trees: ['pages', 'media'],
    steps: ['one workspace: make Below', 'published: make what step 1 made'],
  },
  {
    name: 'moved out of what is taken down, then set to go live',
    trees: ['pages'],
    steps: [
      'one workspace: unpublish Item',
      'one workspace: move Down',
      'one workspace: publish Down',
    ],
  },
  {
    name: 'binned by itself in what is then deleted',
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Item', 'one workspace: bin Deep', 'one workspace: delete Item'],
  },
  {
    name: 'binned by itself in what is then moved out',
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Above', 'one workspace: bin Before', 'one workspace: move Above'],
  },
  {
    name: 'put in a folder, whose binning is undone twice',
    trees: ['library'],
    steps: [
      'published: bin Before',
      'published: undo step 1',
      'published: make Before',
      'published: undo step 2',
    ],
  },
  {
    name: 'binned by itself in what is then deleted, and moved out',
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Deep', 'one workspace: delete Above', 'one workspace: move Deep'],
  },
  {
    name: 'binned by itself in what is then deleted, and undone',
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Below', 'one workspace: delete Above', 'one workspace: undo Below'],
  },
  {
    name: 'binned in the bin, moved out, then undone',
    trees: ['library'],
    steps: [
      'published: bin Above',
      'one workspace: bin Down',
      'one workspace: move Down',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'binned in the bin, changed, then undone',
    trees: ['library'],
    steps: [
      'published: bin Above',
      'one workspace: bin Never',
      'one workspace: change Never',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'moved into what is binned, then what it was in binned',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Below',
      'one workspace: bin Target',
      'one workspace: go live',
      'published: bin Above',
      'published: undo step 3',
    ],
  },
  {
    name: 'deleted there once its import is undone',
    trees: ['pages', 'media'],
    steps: [
      'published: import Below',
      'published: undo step 1',
      'one workspace: delete what step 1 made',
    ],
  },
  {
    name: 'moved out of what is deleted, and moved again',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Deep', 'one workspace: delete Above', 'one workspace: move Deep'],
  },
  {
    name: 'imported over what was changed',
    trees: ['media'],
    steps: [
      'published: import Item',
      'published: undo step 1',
      'published: move what step 1 made',
      'published: change what step 1 made',
      'published: import what step 1 made',
    ],
  },
  {
    name: 'moved out of what was imported, then the import undone',
    trees: ['media'],
    steps: [
      'published: import Below',
      'published: move what is below what step 1 made',
      'published: undo step 1',
    ],
  },
  {
    name: 'taken out of the bin after something is made there',
    trees: ['pages', 'media'],
    steps: ['published: bin Before', 'one workspace: make Target', 'one workspace: move Before'],
  },
  {
    name: 'taken down and deleted, then undone',
    trees: ['pages', 'library'],
    steps: [
      'one workspace: unpublish Newer',
      'one workspace: delete Newer',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'moved each into the other',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Target', 'one workspace: move Spare'],
  },
  {
    name: 'imported in a workspace over what is binned',
    trees: ALL,
    steps: [
      'published: import Spare',
      'published: bin what step 1 made',
      'one workspace: import Before',
    ],
  },
  {
    name: 'restored, that undone, and the undo undone',
    trees: ['library'],
    steps: [
      'published: bin Above',
      'published: restore Above',
      'published: undo step 2',
      'published: undo step 3',
    ],
  },
  {
    name: 'restored to another place, that undone, and restored to where it was (1151)',
    trees: ALL,
    steps: [
      'published: bin Item',
      'published: restoreTo Item',
      'published: undo step 2',
      'published: restore Item',
      'published: undo step 4',
    ],
  },
  {
    name: 'restored among what was put in order since, then that undone (1151)',
    trees: ['pages', 'media'],
    steps: [
      'published: bin Before',
      'published: sort Item',
      'published: restore Before',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: restored, to where it was and to another place (1151)',
    carried: true,
    trees: ['pages', 'media'],
    steps: [
      'published: bin Before',
      'published: bin Item',
      'published: restore Before',
      'published: restoreTo Item',
    ],
  },
  {
    name: 'carried: a restore undone (1279)',
    carried: true,
    trees: ['pages'],
    steps: ['published: bin Before', 'published: restore Before', 'published: undo step 2'],
  },
  {
    name: 'restored, something in it binned by itself, then the restore undone',
    trees: ['media', 'library'],
    steps: [
      'published: bin Above',
      'published: restore Above',
      'published: bin Deep',
      'published: undo step 2',
    ],
  },
  {
    name: 'restored, something in it moved out, then the restore undone',
    trees: ['media', 'library'],
    steps: [
      'published: bin Above',
      'published: restore Above',
      'published: move Deep',
      'published: undo step 2',
    ],
  },
  {
    name: 'moved into what is binned with it, which is undone',
    trees: ['media'],
    steps: ['one workspace: move Deep', 'one workspace: bin Target', 'one workspace: undo Target'],
  },
  {
    name: 'moved into what is binned with it, and its move undone',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Deep', 'one workspace: bin Target', 'one workspace: undo Deep'],
  },
  {
    name: 'taken out of the bin, then set to go live',
    trees: ['pages', 'library'],
    steps: ['published: bin Above', 'one workspace: move Never', 'one workspace: publish Never'],
  },
  {
    name: 'taken out of the bin, then moved into',
    trees: ['pages', 'media'],
    steps: ['published: bin Target', 'one workspace: move Target', 'one workspace: move Deep'],
  },
  {
    name: 'put in order in Main’s bin',
    trees: ['pages', 'media'],
    steps: ['published: bin Item', 'one workspace: sort Below'],
  },
  {
    name: 'brought back where what it was in is gone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: make Below',
      'one workspace: go live',
      'published: undo step 2',
      'published: delete Below',
      'published: undo step 3',
    ],
  },
  {
    name: 'made in what is imported in both',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: import Target',
      'one workspace: make what step 1 made',
      'published: import Target',
    ],
  },
  {
    name: 'imported in both, and what is below it deleted in Main',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: import Target',
      'published: import Target',
      'published: delete what is below what step 2 made',
    ],
  },
  {
    name: 'made in what was taken out of the bin, then binned again',
    trees: ['pages', 'media'],
    steps: [
      'published: bin Below',
      'one workspace: move Below',
      'one workspace: make Below',
      'one workspace: bin Below',
    ],
  },
  {
    name: 'made in what an undone import brought, then binned again',
    trees: ['pages', 'media'],
    steps: [
      'published: import Item',
      'published: undo step 1',
      'one workspace: move what step 1 made',
      'one workspace: make what step 1 made',
      'one workspace: bin what step 1 made',
    ],
  },
  {
    name: 'made in what was moved into what another workspace bins',
    trees: ['pages'],
    steps: [
      'another: move Members',
      'published: bin Item',
      'one workspace: bin Target',
      'another: make Members',
    ],
  },
  {
    name: 'made in what Main binned, moved into what another workspace bins',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: bin Target',
      'another: move Above',
      'published: bin Above',
      'another: make Above',
    ],
  },
  {
    name: 'never live, taken down there, changed in Main, then set to go live',
    trees: ['pages', 'library'],
    steps: [
      'one workspace: unpublish Never',
      'published: change Never',
      'one workspace: publish Never',
    ],
  },
  {
    name: 'down, taken down there, changed in Main, then set to go live',
    trees: ['pages', 'library'],
    steps: [
      'one workspace: unpublish Down',
      'published: change Down',
      'one workspace: publish Down',
    ],
  },
  {
    name: 'taken down, and what it was moved into binned and undone',
    trees: ['pages'],
    steps: [
      'one workspace: unpublish Below',
      'published: move Below',
      'one workspace: bin Target',
      'one workspace: undo Target',
      'published: change Below',
    ],
  },
  {
    name: 'changed in both, and asked about by a publish that was refused',
    trees: ['pages', 'media'],
    steps: [
      'another: change Spare',
      'another: bin Deep',
      'one workspace: delete Deep',
      'another: go live',
      'one workspace: change Spare',
      'published: undo step 4',
      'one workspace: go live',
      'published: delete Below',
    ],
  },
  {
    name: 'imported into what another workspace made',
    trees: ALL,
    steps: ['one workspace: make Below', 'another: import what step 1 made'],
  },
  {
    name: 'taken out of the bin by an undo, something in it moved out, then the undo undone',
    trees: ['pages', 'library'],
    steps: [
      'published: bin Above',
      'published: undo step 1',
      'published: move Before',
      'published: undo step 2',
    ],
  },
  {
    name: 'a branch moved into what is binned with it, and its move undone',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Item', 'one workspace: bin Target', 'one workspace: undo Item'],
  },
  {
    name: 'deleted out of what is moved out of Main’s bin, and that undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: delete Below',
      'one workspace: move Item',
      'published: bin Item',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'moved into what Main bins after it, and its move undone',
    trees: ALL,
    steps: [
      'one workspace: move Deep',
      'published: bin Deep',
      'published: bin Target',
      'one workspace: undo Deep',
    ],
  },
  {
    name: 'made in what is deleted, which Main bins, and the deletion undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: make Below',
      'one workspace: delete Below',
      'published: bin Below',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'out of the bin, made in, and deleted there (1086)',
    trees: ['pages', 'media'],
    publishes: true,
    steps: [
      'published: bin Below',
      'one workspace: move Below',
      'one workspace: make Below',
      'one workspace: delete Below',
    ],
  },
  {
    name: 'made in what is deleted there, which Main bins (1086)',
    trees: ['pages', 'media'],
    publishes: true,
    steps: ['one workspace: make Below', 'one workspace: delete Below', 'published: bin Below'],
  },
  {
    name: 'taken down and brought back beneath what Main has taken down',
    trees: ['pages'],
    steps: [
      'published: unpublish Above',
      'one workspace: unpublish Item',
      'one workspace: publish Item',
    ],
  },
  {
    name: 'copied into what Main moves the same into, and that copied',
    trees: ['pages'],
    steps: ['one workspace: copy Members', 'published: move Members', 'one workspace: copy Target'],
  },
  {
    name: 'put in order in what is deleted, and the deletion undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: sort Deep',
      'one workspace: sort Below',
      'one workspace: delete Item',
      'one workspace: undo Item',
    ],
  },
  {
    name: 'binned with what it is in, moved out, then the first undone',
    trees: ['pages', 'library'],
    steps: ['published: bin Item', 'published: move Below', 'published: undo step 1'],
  },
  {
    name: 'binned with what it is in, moved out and binned by itself, then the first undone',
    trees: ['pages', 'library'],
    steps: [
      'published: bin Below',
      'published: move Deep',
      'published: bin Deep',
      'published: undo step 1',
    ],
  },
  {
    name: 'binned there, and in Main with what it is in, then Main’s undone',
    trees: ['pages', 'library'],
    steps: [
      'one workspace: bin Deep',
      'published: bin Below',
      'one workspace: go live',
      'published: undo step 2',
    ],
  },
  {
    name: 'restored, binned with what it is in, then the restore undone',
    trees: ['pages', 'media', 'library'],
    steps: [
      'published: bin Item',
      'published: restore Item',
      'published: bin Above',
      'published: undo step 2',
    ],
  },
  {
    name: 'binned with what it is in, changed and deleted there, then the first undone',
    trees: ['pages', 'library'],
    steps: [
      'published: bin Above',
      'published: change Deep',
      'published: delete Deep',
      'published: undo step 1',
    ],
  },
  {
    name: 'binned by itself, changed and deleted there, then the first undone',
    trees: ['pages', 'library'],
    steps: [
      'published: bin Deep',
      'published: change Deep',
      'published: delete Deep',
      'published: undo step 1',
    ],
  },
  {
    name: 'deleted, another put in its place in the order, then undone',
    trees: ['pages'],
    steps: [
      'one workspace: delete Down',
      'published: delete Never',
      'one workspace: go live',
      'published: sort Below',
      'published: undo step 2',
    ],
  },
  {
    name: 'binned, another put in its place by a publish, then undone',
    trees: ['pages'],
    steps: [
      'published: bin Down',
      'another: sort Below',
      'another: go live',
      'published: undo step 1',
    ],
  },
  {
    name: 'binned by a publish, another put in its place, then undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: bin Down',
      'one workspace: go live',
      'published: sort Below',
      'published: undo step 2',
    ],
  },
  {
    name: 'down, taken down there, changed and published in Main, then set to go live',
    trees: ['pages', 'library'],
    steps: [
      'published: unpublish Deep',
      'one workspace: unpublish Deep',
      'published: change Deep',
      'published: publish Deep',
      'one workspace: publish Deep',
    ],
  },
  {
    name: 'changed in another, down, taken down there, the other published, then set to go live',
    trees: ['pages', 'library'],
    steps: [
      'another: change Deep',
      'published: unpublish Deep',
      'one workspace: unpublish Deep',
      'another: go live',
      'one workspace: publish Deep',
    ],
  },
  {
    name: 'binned and moved out there, binned in Main, then moved there again',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: bin Item',
      'one workspace: move Item',
      'published: bin Item',
      'one workspace: move Item',
    ],
  },
  {
    name: 'binned with what it is in, both restored, then the first undone',
    trees: ['pages', 'media', 'library'],
    steps: [
      'published: bin Item',
      'published: bin Newer',
      'published: undo step 1',
      'published: undo step 3',
    ],
  },
  {
    name: 'binned with what it is in, a branch by itself, the first undone and that undone twice',
    trees: ALL,
    steps: [
      'published: bin Item',
      'published: bin Below',
      'published: undo step 1',
      'published: undo step 3',
      'published: undo step 4',
    ],
  },
  {
    name: 'made in what is for members, binned, then copied',
    trees: ['pages'],
    steps: [
      'published: make Members',
      'published: bin what step 1 made',
      'one workspace: copy what step 1 made',
    ],
  },
  {
    name: 'moved there, binned in Main, then moved to where it is already',
    trees: ['pages', 'media'],
    steps: ['one workspace: move Target', 'published: bin Target', 'one workspace: move Target'],
  },
  {
    name: 'moved, undone, another copied there, then that undone',
    trees: ['pages'],
    steps: [
      'published: move Target',
      'published: undo step 1',
      'published: copy Within',
      'published: undo step 2',
    ],
  },
  {
    name: 'moved by a publish, undone, another moved there, then that undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Target',
      'one workspace: go live',
      'published: undo step 2',
      'published: move Within',
      'published: undo step 3',
    ],
  },
  {
    name: 'imported and undone there, imported in Main, then binned there',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: import Item',
      'one workspace: undo what step 1 made',
      'published: import Item',
      'one workspace: bin what step 3 made',
    ],
  },
  {
    name: 'put in order there, moved in Main, published, another moved there, then the publish undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: sort Item',
      'published: move Item',
      'one workspace: go live',
      'published: move Above',
      'published: undo step 3',
    ],
  },
  {
    name: 'taken out of the bin, another moved into it, then the first undone',
    trees: ['pages', 'media'],
    steps: [
      'published: bin Target',
      'published: restore Target',
      'published: move Item',
      'published: undo step 2',
    ],
  },
  {
    name: 'taken down, its parent binned, then the first undone',
    trees: ['pages'],
    steps: ['published: unpublish Deep', 'published: bin Below', 'published: undo step 1'],
  },
  {
    name: 'binned in Main, and one below it deleted by a workspace',
    trees: ['mixed'],
    steps: ['published: bin Home', 'another: delete Old'],
  },
  {
    name: 'binned in Main, and one below it deleted there',
    trees: ['mixed'],
    steps: ['published: bin Home', 'published: delete Old'],
  },
  {
    name: 'moved into what another workspace binned, that moved there too, then undone',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Deep',
      'another: bin Target',
      'another: go live',
      'one workspace: move Target',
      'one workspace: undo Target',
    ],
  },
  // Each fails with the fix of the story in its name taken out (story 1049).
  {
    name: 'carried: changed and binned in a workspace taken while open (1040)',
    trees: ['pages', 'media', 'library'],
    carried: true,
    ahead: true,
    steps: ['one workspace: change Deep', 'one workspace: bin Deep'],
  },
  {
    name: 'carried: a type deleted that only the bin of the second has an item of (1041)',
    trees: ['mixed'],
    carried: true,
    steps: ['published: delete Rare', 'published: delete the rare type'],
  },
  {
    name: 'carried: binned, and used in the bin of the second alone (1041)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: unpick Uses', 'one workspace: go live', 'one workspace: bin Photo'],
  },
  {
    name: 'carried: moved and taken down at once (1043)',
    trees: ['pages'],
    carried: true,
    steps: ['one workspace: move Target', 'one workspace: unpublish Target'],
  },
  {
    name: 'carried: written in a language that is down (1044)',
    trees: ['mixed'],
    carried: true,
    steps: ['published: unpublishDanish Section', 'published: writeDanish Section'],
  },
  {
    name: 'carried: changed while it is in the bin (1045)',
    trees: ['pages', 'media'],
    carried: true,
    steps: ['one workspace: change Deep', 'published: bin Deep', 'one workspace: go live'],
  },
  {
    name: 'carried: renamed where each site has its languages in another order (1048)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: rename About'],
  },
  {
    name: 'carried: binned where each site has its languages in another order (1048)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: bin Album'],
  },
  {
    name: 'carried: a page for members copied (1077)',
    trees: ['pages'],
    carried: true,
    steps: ['published: copy Members'],
  },
  {
    name: 'carried: made for members, and their sign-in page deleted, taken while open (1077)',
    trees: ['mixed'],
    carried: true,
    ahead: true,
    steps: ['one workspace: close Old', 'one workspace: delete Home'],
  },
  {
    name: 'carried: made for members and binned by one change (1077)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: close Section', 'one workspace: bin Section'],
  },
  {
    name: 'carried: a page for members copied by a workspace (1077)',
    trees: ['pages'],
    carried: true,
    steps: ['one workspace: copy Members'],
  },
  {
    name: 'carried: made for members and binned, taken while open (1077)',
    trees: ['mixed'],
    carried: true,
    ahead: true,
    steps: ['one workspace: close Section', 'one workspace: bin Section'],
  },
  {
    name: 'carried: taken down in one language, then for members (1076)',
    trees: ['mixed'],
    carried: true,
    steps: ['published: unpublishDanish Section', 'published: close Section'],
  },
  {
    name: 'carried: taken down in one language, then sorted by a workspace (1076)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: sort Home', 'published: unpublishDanish Home'],
  },
  {
    name: 'carried: published for the first time by a workspace, then undone (1076)',
    trees: ['pages'],
    carried: true,
    steps: ['one workspace: publish Never', 'one workspace: go live', 'published: undo step 2'],
  },
  {
    name: 'carried: taken down, undone, and that undone (1076)',
    trees: ['pages'],
    carried: true,
    steps: ['published: unpublish Below', 'published: undo step 1', 'published: undo step 2'],
  },
  {
    name: 'carried: changed, then written in another language by a workspace (1075)',
    trees: ['mixed'],
    carried: true,
    steps: ['published: note Home', 'one workspace: writeDanish Home'],
  },
  {
    name: 'carried: changed, then binned (1075)',
    trees: ['pages'],
    carried: true,
    steps: ['published: change Within', 'published: bin Within'],
  },
  {
    name: 'carried: changed and binned by a workspace, then changed by another (1075)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: rename About', 'one workspace: bin About', 'another: rename About'],
  },
  {
    name: 'carried: changed, taken down, then undone (1075)',
    trees: ['mixed'],
    carried: true,
    steps: ['published: note About', 'published: unpublish About', 'published: undo step 2'],
  },
  {
    name: 'carried: changed by two, published one after the other (1075)',
    trees: ['pages'],
    carried: true,
    steps: ['another: change Newer', 'published: change Newer'],
  },
  {
    name: 'carried: changed, then deleted by a workspace (1075)',
    trees: ['pages'],
    carried: true,
    steps: ['published: change Newer', 'one workspace: delete Newer'],
  },
  {
    name: 'carried: moved, then published by one workspace (1075)',
    trees: ['library'],
    carried: true,
    steps: ['one workspace: move Down', 'one workspace: publish Down'],
  },
  {
    name: 'carried: a page down in Main, moved and published by a workspace (1075)',
    trees: ['pages'],
    carried: true,
    steps: [
      'published: unpublish Target',
      'one workspace: move Target',
      'one workspace: publish Target',
    ],
  },
  {
    name: 'carried: published, then moved by one workspace (1075)',
    trees: ['library'],
    carried: true,
    steps: ['one workspace: publish Never', 'one workspace: move Never'],
  },
  {
    name: 'carried: changed, then deleted in a workspace taken while open (1075)',
    trees: ['pages'],
    carried: true,
    ahead: true,
    steps: ['published: change Spare', 'one workspace: delete Spare'],
  },
  {
    name: 'carried: changed, deleted in a workspace taken while open, and taken down (1075)',
    trees: ['pages'],
    carried: true,
    ahead: true,
    steps: ['published: change Below', 'another: delete Below', 'published: unpublish Below'],
  },
  {
    name: 'carried: made in a workspace taken while open (1083)',
    trees: ['pages'],
    carried: true,
    ahead: true,
    steps: ['one workspace: make Within'],
  },
  {
    name: 'carried: a page for members copied in a workspace taken while open (1077) (1083)',
    trees: ['pages'],
    carried: true,
    ahead: true,
    steps: ['one workspace: copy Members'],
  },
  {
    name: 'carried: a Library folder imported in a workspace taken while open (1083)',
    trees: ['library'],
    carried: true,
    ahead: true,
    steps: ['another: import Spare'],
  },
  {
    name: 'put in order inside what is binned, and the bin undone (1150)',
    trees: ['pages'],
    steps: ['published: bin Item', 'published: sort Newer', 'published: undo step 1'],
  },
  {
    name: 'carried: binned by itself out of the bin, taken while open (1150)',
    carried: true,
    trees: ['pages'],
    ahead: true,
    steps: ['one workspace: bin Below', 'one workspace: go live', 'one workspace: bin Deep'],
  },
  {
    name: 'carried: put in order, binned in Main, then moved, taken while open (1150)',
    carried: true,
    trees: ['media'],
    ahead: true,
    steps: [
      'published: make Item',
      'another: sort what step 1 made',
      'published: bin Above',
      'another: move Above',
    ],
  },
  {
    name: 'carried: renamed beside a copy as it was moved, then binned (1150)',
    carried: true,
    trees: ['pages'],
    steps: [
      'another: copy Deep',
      'another: go live',
      'published: bin Item',
      'one workspace: move Deep',
      'one workspace: bin Deep',
    ],
  },
  {
    name: 'carried: moved, out of one binned and into another, by one change (1150)',
    carried: true,
    trees: ['media'],
    steps: ['one workspace: bin Item', 'one workspace: move Deep', 'one workspace: bin Target'],
  },
  {
    name: 'carried: deleted out of the bin, then its parent taken out (1150)',
    carried: true,
    trees: ['media'],
    steps: ['published: bin Item', 'published: delete Below', 'one workspace: move Item'],
  },
  {
    name: 'carried: binned in Main, deleted by a workspace, and that undone (1150)',
    carried: true,
    trees: ['media'],
    steps: [
      'published: bin Deep',
      'one workspace: delete Deep',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: deleted out of a binned branch, and that undone (1150)',
    carried: true,
    trees: ['media'],
    steps: ['published: bin Item', 'published: delete Deep', 'published: undo step 2'],
  },
  {
    name: 'carried: a move out of the bin undone (1150)',
    carried: true,
    trees: ['pages'],
    steps: ['published: bin Item', 'published: move Item', 'published: undo step 2'],
  },
  {
    name: 'carried: binned by a workspace, deleted by another, and that undone (1150)',
    carried: true,
    trees: ['pages'],
    steps: [
      'another: bin Below',
      'another: go live',
      'one workspace: delete Below',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'carried: deleted by a workspace out of a binned branch, then that restored (1150)',
    carried: true,
    trees: ['media'],
    steps: [
      'published: bin Above',
      'another: delete Below',
      'another: go live',
      'published: restore Above',
    ],
  },
  {
    name: 'carried: deleted by a workspace taken while open, what it was in binned, then moved out (1150)',
    carried: true,
    trees: ['media'],
    ahead: true,
    steps: [
      'one workspace: delete Deep',
      'published: bin Below',
      'one workspace: go live',
      'published: move Below',
    ],
  },
  {
    name: 'carried: renamed in one language and binned by a workspace, restored, and renamed by another (1150)',
    carried: true,
    trees: ['mixed'],
    steps: [
      'another: renameDanish Rare',
      'one workspace: bin Rare',
      'one workspace: renameDanish Rare',
      'one workspace: go live',
      'published: restore Rare',
    ],
  },
  {
    name: 'carried: changed, binned by a workspace, then changed in one taken while open (1150)',
    carried: true,
    trees: ['pages'],
    ahead: true,
    steps: [
      'published: change Item',
      'one workspace: bin Item',
      'one workspace: go live',
      'one workspace: change Item',
    ],
  },
  {
    name: 'carried: changed, binned with what it is in and restored, then the first undone (1161)',
    carried: true,
    trees: ['pages'],
    steps: [
      'published: change Below',
      'published: bin Item',
      'published: restore Item',
      'published: undo step 1',
    ],
  },
  {
    name: 'put in order in a workspace, and one of them undone (1159)',
    trees: ['pages', 'media'],
    steps: ['one workspace: sort Below', 'one workspace: undo Below'],
  },
  {
    name: 'carried: put in order in a workspace, and one of them undone (1159)',
    carried: true,
    trees: ['pages', 'media'],
    steps: ['one workspace: sort Below', 'one workspace: undo Below'],
  },
  {
    name: 'carried: binned in a workspace taken while open, with what it is in, and that undone (1163)',
    carried: true,
    trees: ['pages', 'media'],
    ahead: true,
    steps: [
      'one workspace: bin Item',
      'one workspace: bin Deep',
      'one workspace: undo Item',
      'one workspace: go live',
    ],
  },
  {
    name: 'moved alike in Main and a workspace, then another there in Main (1141)',
    trees: ['pages', 'media'],
    publishes: true,
    steps: ['one workspace: move Item', 'published: move Item', 'published: move Above'],
  },
  {
    name: 'carried: two moved into one, one of them in Main too (1141)',
    carried: true,
    trees: ['media'],
    steps: ['one workspace: move Deep', 'one workspace: move Picture', 'published: move Picture'],
  },
  {
    name: 'put in order in a workspace, and one of them binned in Main (1141)',
    trees: ['pages', 'media'],
    publishes: true,
    steps: ['one workspace: sort Item', 'published: bin Item'],
  },
  {
    name: 'put in order in a workspace, and what they are in binned in Main (1141)',
    trees: ['pages', 'media'],
    publishes: true,
    steps: ['one workspace: sort Deep', 'published: bin Below'],
  },
  {
    name: 'moved in a workspace, others put in order, and the move undone (1163)',
    carried: true,
    trees: ['pages', 'media'],
    steps: ['one workspace: move Item', 'one workspace: sort Above', 'one workspace: undo Item'],
  },
  {
    name: 'binned in a workspace, others put in order, and that undone (1163)',
    carried: true,
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Item', 'one workspace: sort Above', 'one workspace: undo Item'],
  },
  {
    name: 'binned in a workspace with what it is in, and that undone (1164)',
    carried: true,
    trees: ['pages', 'media'],
    steps: ['one workspace: bin Below', 'one workspace: bin Deep', 'one workspace: undo Below'],
  },
  {
    name: 'put in order in a workspace, and another beside it undone (1164)',
    carried: true,
    trees: ['pages', 'media'],
    steps: ['one workspace: sort Before', 'one workspace: undo Item'],
  },
  {
    name: 'deleted in a workspace with what it imported there, imported in Main, and that undone (1208)',
    trees: ALL,
    steps: [
      'one workspace: import Item',
      'one workspace: delete Item',
      'published: import Item',
      'one workspace: undo Item',
      'published: change what step 3 made',
    ],
  },
  {
    name: 'imported in a workspace and in Main, and what it is in undone there (1208)',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: import Item',
      'one workspace: change Item',
      'published: import Item',
      'one workspace: undo Item',
      'published: change what step 3 made',
    ],
  },
  {
    name: 'carried: a start-up file with a page and a type, undone, and that undone (1220)',
    trees: ['mixed'],
    carried: true,
    publishes: true,
    steps: [
      'one workspace: writeStartUpFile the rare type',
      'one workspace: addField the rare type',
      'one workspace: write About',
      'one workspace: go live',
      'another: writeStartUpFile the rare type',
      'another: go live',
      'published: undo step 6',
      'published: undo step 4',
      'published: undo step 8',
    ],
  },
  {
    name: 'carried: a field added beside a member type, and one after it, then the first undone (1204)',
    trees: ['mixed'],
    carried: true,
    steps: [
      'published: addFieldBesideMemberType the rare type',
      'published: renameField the rare type',
      'published: addFieldBesideMemberType the varied type',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: public files with a page, then each workspace undone, and one of the undos (1221)',
    trees: ['pages', 'media'],
    carried: true,
    files: true,
    publishes: true,
    steps: [
      'one workspace: change Item',
      'another: make Above',
      'one workspace: go live',
      'another: go live',
      'published: undo step 3',
      'published: undo step 4',
      'published: undo step 5',
    ],
  },
  {
    name: 'taken down with what it is in, deleted and undone in a workspace (1246)',
    trees: ['pages'],
    steps: [
      'another: unpublish Below',
      'another: move Below',
      'another: delete Deep',
      'another: undo Deep',
    ],
  },
  {
    name: 'taken down, what it is in deleted and undone in a workspace (1246)',
    trees: ['pages'],
    once: true,
    until: true,
    steps: [
      'one workspace: unpublish Deep',
      'one workspace: delete Below',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'deleted in a workspace, what it was moved into deleted in Main (1247)',
    trees: ['pages'],
    once: true,
    steps: [
      'one workspace: move Below',
      'another: bin Target',
      'another: go live',
      'one workspace: bin Deep',
    ],
  },
  {
    name: 'made and deleted in Main with what it was in, then deleted in a workspace (1247)',
    trees: ['media'],
    asked: true,
    steps: [
      'another: move Below',
      'published: make Below',
      'published: bin Target',
      'published: make what step 2 made',
      'another: bin what step 4 made',
    ],
  },
  {
    name: 'changed in two workspaces, asked at a publish that was refused, then restored in Main (1248)',
    trees: ['media'],
    steps: [
      'another: move Deep',
      'another: change Deep',
      'one workspace: change Deep',
      'published: bin Deep',
      'one workspace: go live',
      'another: go live',
      'published: restore Deep',
    ],
  },
  {
    name: 'copied in a workspace once what was below is moved out (1265)',
    trees: ['pages'],
    steps: ['one workspace: move Below', 'one workspace: copy Item'],
  },
  {
    name: 'copied in a workspace that moved it, once Main has binned it (1265)',
    trees: ['pages'],
    steps: ['one workspace: move Item', 'published: bin Item', 'one workspace: copy Item'],
  },
  {
    name: 'copied in what a workspace moved, once Main has binned that (1265)',
    trees: ['pages'],
    steps: ['one workspace: move Above', 'published: bin Above', 'one workspace: copy Below'],
  },
  {
    name: 'restored in Main, once a workspace has taken it out of its bin (1151)',
    trees: ['pages'],
    steps: [
      'one workspace: move Members',
      'published: bin Members',
      'one workspace: move Members',
      'published: restoreTo Members',
    ],
  },
  {
    name: 'carried: imported again after a deletion (1082)',
    carried: true,
    trees: ['media'],
    steps: [
      'published: import Below',
      'published: delete what is below what step 1 made',
      'published: import what step 1 made',
    ],
  },
  {
    name: 'carried: an import undone (1082)',
    carried: true,
    trees: ALL,
    steps: ['published: import Spare', 'published: undo step 1'],
  },
  {
    name: 'carried: an import by a workspace undone (1082)',
    carried: true,
    trees: ['library'],
    steps: ['one workspace: import Below', 'one workspace: go live', 'published: undo step 2'],
  },
  ...[true, false].map((first) => ({
    name: `carried: an import cut short and undone, ${first ? 'before' : 'after'} a file is saved (1322)`,
    carried: true as const,
    trees: ['mixed'] as const,
    steps: [
      ...(first ? [] : ['published: saveFile the stylesheet']),
      'published: importCutShortAndUndone the stylesheet',
      ...(first ? ['published: saveFile the stylesheet'] : []),
    ],
  })),
  ...['saveAnother', 'saveFile'].flatMap((save) => [
    {
      name: `carried: an import of files undone after ${save} (1082)`,
      carried: true as const,
      trees: ['mixed'] as const,
      steps: [
        'published: importFiles the stylesheet',
        `published: ${save} the stylesheet`,
        'published: undo step 1',
        'published: undo step 3',
      ],
    },
    {
      name: `carried: an import of files undone after a workspace’s ${save} (1082)`,
      carried: true as const,
      trees: ['mixed'] as const,
      steps: [
        `one workspace: ${save} the stylesheet`,
        'published: importFiles the stylesheet',
        'one workspace: go live',
        'published: undo step 2',
      ],
    },
  ]),
  ...(
    [
      ['binned', ['published: bin Below']],
      ['binned, and that undone', ['published: bin Below', 'published: undo step 1']],
      ['binned with one in it', ['published: bin Item']],
      ['binned, then restored', ['published: bin Item', 'published: restore Item']],
      [
        'binned, restored, and that undone',
        ['published: bin Item', 'published: restore Item', 'published: undo step 2'],
      ],
      ['deleted for good', ['published: delete Item']],
      ['with nothing in it binned', ['published: bin Within']],
    ] as const
  ).map(([did, steps]) => ({
    name: `carried: a Library folder ${did} (1078)`,
    carried: true as const,
    trees: ['library'] as const,
    steps,
  })),
  {
    name: 'carried: imported again after the days of the bin took it (1082)',
    carried: true,
    trees: ['media'],
    once: true,
    steps: [
      'published: import Before',
      'published: bin Before',
      'published: the days pass',
      'published: import Within',
    ],
  },
  {
    name: 'carried: imported again after a workspace deleted what it was in (1082)',
    carried: true,
    trees: ['media'],
    steps: [
      'one workspace: delete Below',
      'published: import Below',
      'one workspace: go live',
      'published: import Above',
    ],
  },
  {
    name: 'restored in Main, once a workspace has taken it out of its bin (1151)',
    trees: ['pages'],
    steps: [
      'one workspace: move Members',
      'published: bin Members',
      'one workspace: move Members',
      'published: restoreTo Members',
    ],
  },
  {
    name: 'imported, and its folder binned while the undo of the import waits (1273)',
    trees: ['library'],
    steps: [
      'published: import Item',
      'published: ask to undo step 1',
      'published: bin what step 1 made',
      'published: publish the undo of step 1',
    ],
  },
  {
    name: 'put up until a time, deleted for good before then, and that undone (1117)',
    trees: ['pages'],
    until: true,
    steps: [
      'one workspace: import Item',
      'one workspace: go live',
      'published: delete Item',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: deleted for good from the bin by a workspace, and that undone (1018)',
    trees: ['library', 'pages', 'media'],
    carried: true,
    steps: [
      'published: make Item',
      'one workspace: delete what step 1 made',
      'published: bin what step 1 made',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'a folder deleted from before a file, another come there while its undo waits, and that published (1302)',
    trees: ['media'],
    steps: [
      'published: delete Below',
      'published: ask to undo step 1',
      'published: import Item',
      'published: publish the undo of step 1',
    ],
  },
  {
    name: 'carried: moved and put first in a workspace, and moved there in Main meanwhile (1141)',
    carried: true,
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Target',
      'one workspace: sort Target',
      'published: move Within',
      'published: move Target',
    ],
  },
  {
    name: 'carried: moved and put first in a workspace, moved there in Main meanwhile, and that undone (1141)',
    carried: true,
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Target',
      'one workspace: sort Target',
      'published: move Within',
      'published: move Target',
      'one workspace: go live',
      'published: undo step 5',
    ],
  },
  {
    name: 'carried: binned in a workspace taken while open, then what it is in, and that undone (1298)',
    carried: true,
    trees: ['media'],
    ahead: true,
    asked: true,
    steps: [
      'one workspace: bin Before',
      'published: import Above',
      'one workspace: bin Above',
      'published: bin Item',
      'one workspace: go live',
      'published: undo step 5',
    ],
  },
  {
    name: 'carried: the first binned in a workspace, then what it was in, and that undone (1298)',
    carried: true,
    trees: ['pages', 'media'],
    steps: [
      'one workspace: bin Before',
      'one workspace: bin Above',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: binned in a workspace from among others, what it was in deleted there, and that undone (1298)',
    carried: true,
    trees: ['pages'],
    steps: [
      'one workspace: bin Newer',
      'one workspace: delete Item',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: put up until a time by two workspaces, the first’s pages binned by then (1117)',
    carried: true,
    until: true,
    trees: ['pages'],
    steps: [
      'one workspace: make Deep',
      'one workspace: go live',
      'one workspace: copy what step 1 made',
      'one workspace: bin what step 1 made',
    ],
  },
  {
    name: 'carried: a restore undone',
    trees: ['pages'],
    carried: true,
    steps: ['published: bin Before', 'published: restore Before', 'published: undo step 2'],
  },
  {
    name: 'carried: changed, binned with a branch, and that undone (1075)',
    trees: ['pages'],
    carried: true,
    steps: ['published: change Newer', 'published: bin Item', 'published: undo step 2'],
  },
  {
    name: 'carried: binned by a workspace, and that undone (1075)',
    trees: ['pages'],
    carried: true,
    steps: ['one workspace: bin Newer', 'one workspace: go live', 'published: undo step 2'],
  },
  {
    name: 'carried: two moved into one, one of them taken down (1079, by 1298)',
    carried: true,
    trees: ['pages'],
    steps: [
      'one workspace: unpublish Below',
      'one workspace: move Deep',
      'one workspace: move Below',
    ],
  },
  {
    name: 'carried: a move undone (1079)',
    trees: ['pages', 'media'],
    carried: true,
    steps: ['one workspace: move Item', 'one workspace: go live', 'published: undo step 2'],
  },
  {
    name: 'carried: a move undone beside a copy of one name (1079)',
    trees: ['pages'],
    carried: true,
    steps: [
      'published: move Below',
      'published: move Below',
      'published: copy Below',
      'published: undo step 2',
    ],
  },
  {
    name: 'moved into what it is in already',
    trees: ['pages'],
    ahead: true,
    once: true,
    steps: [
      'published: bin Target',
      'published: restoreTo Target',
      'published: copy Target',
      'published: move Target',
    ],
  },
  {
    name: 'moved twice into one page, with a copy between',
    trees: ['pages'],
    steps: [
      'one workspace: move Target',
      'one workspace: copy Target',
      'one workspace: move Target',
    ],
  },
  {
    name: 'restored under another name, and that undone (1312)',
    trees: ['pages'],
    steps: [
      'published: copy Members',
      'published: bin Members',
      'published: restoreTo Members',
      'published: undo step 3',
    ],
  },
  {
    name: 'moved into what Main then deletes for good, and put in order where Main has it (1247)',
    trees: ['pages', 'media'],
    steps: [
      'one workspace: move Item',
      'one workspace: move Item',
      'published: delete Spare',
      'one workspace: sort Item',
    ],
  },
  {
    name: 'carried: deleted for good from the bin beside another change, and that undone (1018)',
    trees: ['mixed'],
    carried: true,
    steps: [
      'one workspace: delete Section',
      'published: bin Section',
      'one workspace: rename Photo',
      'one workspace: go live',
      'published: undo step 4',
    ],
  },
  {
    name: 'carried: a Library item deleted, another made beside it, and the deletion undone (1059)',
    trees: ['library'],
    carried: true,
    steps: ['published: delete Down', 'published: make Item', 'published: undo step 1'],
  },
  {
    name: 'carried: moved and published as it is, beside a copy made there since (739)',
    trees: ['pages'],
    carried: true,
    steps: [
      'another: move Item',
      'another: publish Item',
      'one workspace: copy Item',
      'one workspace: go live',
    ],
  },
  {
    name: 'copied with what is for members in Main below it (1010)',
    trees: ['pages'],
    steps: [
      'one workspace: import Below',
      'published: import Members',
      'one workspace: copy Below',
    ],
  },
  {
    name: 'made for members and binned in a workspace, and binned in Main before it (1375)',
    trees: ['mixed'],
    carried: true,
    steps: ['one workspace: close Uses', 'one workspace: bin Uses', 'published: bin Uses'],
  },
  {
    name: 'put in order beside one come from elsewhere, and what they are in binned (1133)',
    trees: ['media', 'pages'],
    steps: [
      'another: move Item',
      'one workspace: move Item',
      'one workspace: sort Item',
      'one workspace: undo Item',
      'one workspace: bin Target',
    ],
  },
  {
    name: 'put in order beside one made there, one binned in Main, and the order undone (1159)',
    trees: ['pages'],
    once: true,
    steps: [
      'one workspace: import Item',
      'published: bin Never',
      'one workspace: sort Below',
      'one workspace: undo Below',
    ],
  },
  {
    name: 'put in order and binned, and another undone (1313)',
    trees: ['pages'],
    once: true,
    steps: ['one workspace: sort Before', 'one workspace: bin Before', 'one workspace: undo Item'],
  },
  {
    name: 'carried: published, moved, and that undone (1119)',
    trees: ['library'],
    carried: true,
    steps: [
      'one workspace: publish Never',
      'one workspace: move Never',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: published, moved, and that undone, taken while open (1119)',
    trees: ['library'],
    carried: true,
    ahead: true,
    steps: [
      'one workspace: publish Never',
      'one workspace: move Never',
      'one workspace: go live',
      'published: undo step 3',
    ],
  },
  {
    name: 'carried: a folder put first in a workspace beside a file, and another undone (1159)',
    trees: ['media'],
    carried: true,
    steps: [
      'published: move Picture',
      'published: move Above',
      'published: move Below',
      'one workspace: sort Below',
      'one workspace: undo Above',
    ],
  },
  {
    name: 'carried: made, its undo waiting, what it is in binned and that undone, and the undo published (1119)',
    trees: ['pages', 'library', 'media'],
    carried: true,
    steps: [
      'published: make Item',
      'published: ask to undo step 1',
      'published: bin Above',
      'published: undo step 3',
      'published: publish the undo of step 1',
      'published: undo step 5',
    ],
  },
  {
    name: 'carried: deleted for good, imported again in a workspace, and the deletion undone (1016)',
    trees: ['pages', 'media'],
    carried: true,
    steps: [
      'published: import Below',
      'published: delete what step 1 made',
      'one workspace: import Below',
      'published: undo step 2',
      'one workspace: go live',
    ],
  },
  {
    name: 'carried: deleted for good, imported again in a workspace, and the undo published after it (1016)',
    trees: ['pages', 'media'],
    carried: true,
    steps: [
      'published: import Below',
      'published: delete what step 1 made',
      'one workspace: import Below',
      'published: ask to undo step 2',
      'one workspace: go live',
      'published: publish the undo of step 2',
    ],
  },
  ...CARRIED.flatMap(({ kept }) => kept.map((each) => ({ ...each, carried: true as const }))),
]
