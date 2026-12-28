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

- [ ] A test shows each fault first, committed failing.
- [ ] After the undo of such a publish every page, item, address, order and rule in Main is what it was before, or the undo is refused saying what is in the way.
- [ ] A members-only rule is never lost by it.
- [ ] The undo is refused only where something was changed since, and names it.
- [ ] What a workspace deletes is gone from its tree, lists and search, and can’t be changed there.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
