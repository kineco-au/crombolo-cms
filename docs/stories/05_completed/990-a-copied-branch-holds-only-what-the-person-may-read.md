# 990 — A copied branch holds only what the person may read

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who keeps a page from a group, I want a copy of its branch not to give it to them, so that the limit isn’t lost.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced (see Implementation).

**Security, medium.** Copying a page with those below it asks Duplicate of the top page and Create where it goes (`copy` in `packages/content/src/operations.ts`). The pages below are copied unasked, and as each copy is new, a permission set on the original doesn’t hold on it. `crombolo content copy --descendants` is the same.

**Decided while writing this:** it is refused, as publishing a branch is, saying how many pages are in the way and not which.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A branch with a page the person may not read or duplicate isn’t copied, and the answer says how many.
- [x] The same for Library folders, media and blueprints wherever a branch is copied, and into a workspace.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **Shown first** by `tests/copied-branch.test.ts`: a page set to *Duplicate* without *Read*, one with *Read* without *Duplicate*, and the page below each, were copied by the Management API, from the
  command line and in a workspace.
- **Asked in `copy`** (`packages/content/src/operations.ts`), so every way in asks it. `placesToCopy` gives the pages the copy would take, where the workspace has them; those it deletes, and those in the recycle bin,
  aren't copied and aren't counted.
- **Read as well as *Duplicate*,** as a copy shows what the page says.
- **Before the dry run's answer,** which is refused the same.
- **Only pages are copied with what is below them.** Library items have nothing below them, a Library folder, media and blueprints have no copy, so nothing else had to ask.
- **No migration and no new command.** `docs/permissions.md`, "Copying a page with those below it".
