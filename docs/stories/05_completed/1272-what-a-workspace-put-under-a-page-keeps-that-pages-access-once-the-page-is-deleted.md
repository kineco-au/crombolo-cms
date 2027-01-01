# 1272 — What a workspace moved or made under a page keeps that page's access once the page is deleted

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1247

## Story

As someone who limits what an editor may open, I want a page that a workspace moved or made under a closed page to stay closed there when the closed page is deleted, so that a delete in Main never opens unpublished work.

## Context

Found 2026-12-31, while `1265` was built. In a workspace, what an editor may open goes by where the workspace put it. `1247` made that hold while the page it was moved into is in Main's recycle bin. Once that page was deleted for good it held no longer. The group's permissions were still there, but the page's id led to no key any more, so nothing said they were for it, nor for the pages above it.

It is so since 0.116.0, the first release in which what may be opened in a workspace goes by its moves. In Main nothing was opened: the page never left its place there.

A page *made* in a workspace under a closed page was opened sooner, as soon as that page was moved to the recycle bin in Main. It goes to the top level then (`1021`), where nothing closed it: a member who may not open the closed page could open the new one. Found 2027-01-01, by a run on this release and on 0.117.1. Nobody reached one through a start folder: at the top level it is in none.

An answer that lists pages could name a closed one as well. Publishing or unpublishing a page with those below it asks *Publish* or *Unpublish* of each, and not *Read*. Somebody who holds that on a page below and is refused *Read* there was given its name: in the back office, dry run or done, in Main and in a workspace, and by `crombolo content unpublish --descendants` in a workspace. By the code it is so in the back office since 0.111.0 (`785`), and on the command line since 0.115.0 (`831`).

**Decided 2027-01-01:** the work is done as before, and the answer leaves the name out.

**Decided 2026-12-31:** the place is kept with the move. Nobody loses what they could open while the page was in the bin.

## Implementation

- **Test first:** `tests/kept-place-of-what-main-deleted.test.ts`, where 11 of 15 failed. The closed pages were opened, and somebody who starts above both places lost what they could open while the page was in the bin. The four that passed: an undone move, a page that comes back, and a media and a Library item made in a folder outside somebody's start.
- **Migration 190**, `AddKeptPlaces`: `workspace_pending.target_keys`, the keys of what the item was put or made in, outermost first.
- **Kept as Main deletes** (`keepPlaces`, `packages/data/src/repositories/workspace-lost-places.ts`), in the same transaction, for each move of a workspace's into what goes, and each item made in it: a page deleted by itself, with what it is in, or with the whole bin. While the page is in the bin, the row that marks the made item as having lost its place says what it was in. Where the workspace has deleted that page itself and Main takes it back out of its bin, the made item stays at the top level, and its keys are kept then.
- **Read where the rules are** (`nodePlaces`, `packages/data/src/node-places.ts`), for a move whose place is gone, and for a made item that has lost its place. A page that is in none of what Main has it in counts for permissions and not for a start folder, as in `1247`.
- **It ends with the move's row:** when the item is moved again, to the top level too, or its move is undone. Nothing has to be cleaned.
- **Pages deleted for good before the upgrade** kept nothing. The publish is refused and names what was moved or made under one, and `crombolo workspace publish --dry-run` says it without publishing.
- **Names in an answer:** `targetsOf` (`packages/server/src/publishing.ts`) and `publishContent` (`packages/server/src/content-commands/publish.ts`) give a page the person may not open as *A page you may not open*, with its id as before. So does the rest of the answer: the drafts it takes along, what a page can't be published for, and the page a workflow covers. Seen first: all six cases in `tests/publishing.test.ts` and the one in `tests/published-below-in-a-workspace.test.ts` named the page.
- **Why a publish is refused:** the merge keeps apart the refusals that tell more than an item's name (an empty or wrong field, blocks a type doesn't offer, a value another editor can't hold, who may see it, and the name of an item the workspace doesn't hold or that goes with one it restores), and `merge.run` (`packages/server/src/node-operations.ts`) tells each as the person asking may open the item in that workspace: `blockersTold` (`packages/content/src/blockers-told.ts`), with a table of cases in `tests/blockers-told.test.ts`. Administrators and whoever decides the request are told all of it, as they are given the values. A reason that is kept is told as to nobody in particular, as story `920` has it for files. What a plan finds before it is published is told in the same way (`findingsTold`). A field's name alone, as of one changed in both, is in the workspace's changes already and is told to every member.
- **Looked at and left, trees:** a tree lists a page closed by *Read*, in Main and in a workspace. By design: “Pickers and trees name what is in the start folders whatever a page's own permissions” (`docs/permissions.md`, “What a person is told of”).
- **Looked at and left, a workspace's changes and what publishing it would do:** its members are told the name of everything in it, and not the values. By design: “Its changes name everything in it to its members” (`docs/permissions.md`).
- **The pairs and sequences of `938`** try what is done to items, and no operation is new or changed. Who may open one isn't in them: `tests/kept-place-of-what-main-deleted.test.ts` has the cases.

## Acceptance criteria

- [x] In a workspace, a page moved under one closed to an editor stays closed to them once Main deletes that one for good: deleted by itself, with the page it is in, or with the whole bin, and where the page above it is the closed one.
- [x] It holds through another page the workspace had moved there.
- [x] A page made in a workspace under one closed to somebody, a page below it and a copy made there stay closed to them once Main bins that page or deletes it for good, and its values aren't given to them among the workspace's changes. Moved to the top level, each goes by where it is.
- [x] A media or Library item made in a folder outside somebody's start stays outside it.
- [x] Whoever could open it while the page was in the bin still can.
- [x] Moved again, it goes by where it is then, there and once published; with its move undone, by where Main has it.
- [x] Publishing or unpublishing with the pages below, in Main and in a workspace, does what it did, and names no page the person may not open: not in the list, the drafts taken along, what blocks it or what a workflow covers. An administrator is told every name.
- [x] A workspace that can't be published for what is in a page names the page to a member who may not open it, and neither the field nor why: in a dry run, with a time, published, and beside another workspace. Whoever may open it is told the whole reason.
- [x] What is kept is a pure function with a table of cases.
- [x] The same tests pass on Postgres, and the migration can be undone in the tests.
- [x] No new `crombolo` command. The release notes have it under `### Security`, with what to do about pages deleted before.
