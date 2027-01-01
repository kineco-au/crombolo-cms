# 1312 — An undo of a restore gives the page back the name it had

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor who undoes a restore, I want the page to have the name it had before, so that the undo leaves nothing of the restore behind.

## Context

A page restored to a place where its name is taken is given another: *Members* becomes *Members (1)*. Undoing that restore puts the page back in the recycle bin, and it stays *Members (1)*. The undo's answer doesn't say so. Found 2026-12-31 by a random sequence (`938`, seed 114416504), and seen on 0.117.1 too. Nothing else is lost.

## What to build

- The undo puts back the name the restore changed, unless the name was changed again since.
- Its answer says what it did with the name either way.

## Acceptance criteria

- [ ] A page restored under another name, and that restore undone, has the name it had, in the bin and once it is restored again.
- [ ] A name changed since the restore is left, and the undo's answer says so.
- [ ] It is tried for what is restored so: a page, a media item, a Library item and a Library folder.
- [ ] The command line's undo says the same of the name as the back office. No new command.
- [ ] The kept sequence *restored under another name, and that undone* passes, and its entry is off the waiting list (`tests/support/operation-pairs-waiting.ts`).
- [ ] The same tests pass on Postgres.
