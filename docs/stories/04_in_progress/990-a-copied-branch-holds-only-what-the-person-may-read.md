# 990 — A copied branch holds only what the person may read

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who keeps a page from a group, I want a copy of its branch not to give it to them, so that the limit isn’t lost.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

**Security, medium.** Copying a page with those below it asks Duplicate of the top page and Create where it goes (`copy` in `packages/content/src/operations.ts`). The pages below are copied unasked, and as each copy is new, a permission set on the original doesn’t hold on it. `crombolo content copy --descendants` is the same.

**Decided while writing this:** it is refused, as publishing a branch is, saying how many pages are in the way and not which.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A branch with a page the person may not read or duplicate isn’t copied, and the answer says how many.
- [ ] The same for Library folders, media and blueprints wherever a branch is copied, and into a workspace.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
