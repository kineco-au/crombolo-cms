# 1011 — Several changes to one branch in a workspace publish and undo as one

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.117.0
**Depends on:** 955, 956, 957

## Story

As an editor, I want a workspace where I moved, changed and deleted parts of one branch to publish and undo as I left it, so that an undo gives back what the site had.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

47 pairs, of three causes:

- **Undone, Main isn’t as it was** (21). What a publish removes is read after the same publish has changed it (`packages/content/src/workspace-merge-run.ts`, about 1828–1860). Changed then deleted, a page comes back with the workspace’s text. Moved then binned or deleted, it comes back where it was moved to. With a branch moved into a page that is then deleted, what is below it stays down and **its members-only rule is gone**. Binned with one below it binned after, the lower one stays down. Binned, and then what it was in deleted, it comes back at the top.
- **The undo is refused** with *Something it changed was changed again since*, when nothing was (14; `stands` in `undoInTheWay`, `packages/server/src/change-undo.ts`).
- **What is deleted in a workspace is still shown there,** and can be moved or binned. The publish is then refused with a reason that has nothing to do with it (12; `workspace-merge-run.ts`, about 1488 and 1897).

`955`, `956` and `957` change the same undo first.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/workspace-branch-as-one.test.ts`: 16 of its 19 failed.
- [x] After the undo of such a publish every page, item, address, order and rule in Main is what it was before, or the undo is refused saying what is in the way. The same test, and the pairs, compare all of Main before and after.
- [x] A members-only rule is never lost by it. “a branch moved into a page that is then deleted, or binned, is for members only still”.
- [x] The undo is refused only where something was changed since, and names it. “one changed since is named”, and the four “binned, and then …”.
- [x] What a workspace deletes is gone from its tree, lists and search, and can’t be changed there. “what is deleted there is gone from there”, for pages and media; Library items by the pairs and `tests/workspace-operations-content.test.ts`.
- [x] Its pairs are off the waiting list of `938`, and pass.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed.** Changed then deleted, a page came back with the workspace’s text. Moved then deleted or binned, it came back where it was moved to. A branch moved into a page then deleted: all below served nothing, and Members was for anyone.
Binned, then one below it binned: the lower one served nothing. Binned, then what it was in deleted: it came back at the top. One Main had in the bin, moved into a page then binned, came out of the bin. Binned, then moved or deleted, or one below it moved or deleted:
the undo was refused with *Something it changed was changed again since.* What was deleted was still in the tree and search, could be read, moved and binned.

**What a publish takes is read once, before it writes** (`TakenFromMain`, `packages/content/src/workspace-merge-taken.ts`), and recorded once, after, by what became of each. That replaces what was recorded on the way, so the order of the changes no longer matters.
The undo (`readUndo` in `change-undo.ts`) puts one in the bin back where the change found it, not where the bin took it from. `docs/changes.md`, “Changed more than once by one publish”.

**What a workspace has deleted is said in one place** (`goneIn`, `packages/data/src/repositories/workspace-gone.ts`). `NodeRepository` leaves it out of every list and marks it where one is asked for by key, so that the publish, Changes and “undo” still find it while
`DocumentRepository.sees` and `isOfType` say it isn’t there. The back office’s searches for pages, media and Library items are now answered in the workspace.

**What is moved to the bin in a workspace is still shown**, as moving it out again is how it is taken back.

**The order of what is below an item in the bin** was kept as empty, so its undo left the order the workspace gave. “bin, then sort what is below it” showed that once its first fault was fixed.

**Undone in a workspace,** a page made again went last, since `1012`, wherever it had stood. `madeInPlace` in `change-undo.ts` puts it where it was. “undone in a workspace and published, one deleted from between others is between them” showed it.

**One pair of `1010` came off its list too** (“delete, then copy”), as what is deleted can’t be copied. The pairs no longer pass by a delete that is still shown (`stillThere` in `tests/support/operation-pairs.ts`).
