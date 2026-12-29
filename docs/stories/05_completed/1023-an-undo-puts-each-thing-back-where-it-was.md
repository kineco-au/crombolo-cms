# 1023 — An undo puts each thing back where it was

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 1017, 1018

## Story

As an editor, I want an undo to put each thing back where it was or say why it can’t, so that nothing turns up somewhere else.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

- **Undoing a publish leaves what it did to a Library item in the bin,** its text or its place, unsaid.
- **Undoing the undo of a binned Library folder does nothing,** unsaid, once something is put in the folder.
- **An undo puts a page at the top level** when what it was in is gone, unsaid.
- **An undo leaves a page where it is** when what it was in is in the bin, unsaid.
- **What is changed in the bin can’t have that undone:** *Something it changed was changed again since*, though nothing was.

**More of its kind, found by the sequences run for `1021`,** 2026-12-29, each kept by name in `tests/support/operation-sequences-kept.ts` and on the waiting list:

- **Binned or deleted in a workspace and in Main, each at another level, then undone:** the item is at the top of the bin or the tree, not in what it was in.
- **Binned in both and changed in the workspace,** media keeps the changed text when the publish is undone, as Library items do.
- **A publish that changed nothing of an item’s,** undone, sets it live again once Main has taken it down.
- **What an undo binned and is then taken down** can’t have that undone: *Something it changed was changed again since*. Pages in Main, and Library items by a workspace’s publish.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each is put back as it was, or the undo says before it starts what it can’t put back and why, for pages, media and Library items, in Main and in a workspace.
- [x] Nothing is put at the top level unless it was there, or the person is told.
- [x] An undo is refused for a later change only where there is one.
- [x] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`tests/undo-puts-back.test.ts`: six of its eight failed first, in Main and in a workspace. The two about a folder with something put in it since, and about an undo once what it was in is back, passed when they were written. The named sequences are off the waiting list.

- **Where it goes back to** (`cameFrom`, `readUndo` in `change-undo.ts`) is what the change kept, whether that still stands or not. Where it doesn’t, `heldUp` refuses the undo and says why, in the preview and the answer alike.
- **In the bin:** a publish that writes to an item there is recorded with its version and its place (`TakenFromMain.record`), and the undo puts both back (`backInBin`, `documents.ts`).
- **Refused only for a later change:** an item in the bin whose place the change didn’t touch is no longer taken for one moved since. What binned it after the change is a later change, and is found as one.
- **A publish that changed nothing of an item** (`leftAsTheyWere`, `revert.ts`) has nothing of it to undo.
- **Found by the five minutes of sequences,** and kept by name: a branch deleted from the bin by a publish couldn’t be undone (a server error, from `1018`’s own change); a folder an import made stayed, unsaid, with something else in it; a publish that only put things in order couldn’t be undone once one of them was changed (`untouchedIn`). A second five minutes found three more: what a publish deleted from a folder still in the bin (a server error), what it had binned by itself out of a branch it then deleted, and one it took down that was never live, changed since. A third found one: undoing an undo put in the bin, unsaid, a Library item moved out of its folder since (`movedOut`), or a folder moved out of the one it was in. A fourth found two: a Library item deleted out of a folder in the bin didn’t come back with the folder, live as it was (`rowOf`, `deleted-from-bin.ts`), and where it was the only one the undo was refused; and what was below a media folder deleted by hand since was not named.
- **Kept from `935`:** what a publish took out of a branch in the bin goes back to the bin by itself, not into the branch. The answer now says so.

**Operations of `938`:** none is new. The rule for when an undo may be refused (`movedOn`, `tests/support/operation-pairs.ts`) now counts what was put in something the change took out of the bin, as it did for what the change made, and any later change where this one left everything looking as it was. An item deleted from the bin comes back with the text it had there. An imported item binned and restored since may be asked about, as nothing keeps where it was.
