# 1002 — Updating from Main finds no conflict in languages nobody changed

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As someone adding a language in a workspace, I want *Update from Main* to go through, so that I am not asked about a conflict nobody made.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

On a site with no `schema/languages.ts`, a workspace that changes a language gets Main’s languages, written as a file, for its base. Publishing compares with the same made file. *Update from Main* finds no file and takes it for removed (`updateFromShared` in `packages/server/src/workspace-schema.ts`). Answering the conflict is refused with 409, *That file has no conflict to answer*.

`docs/workspaces.md` also says that where both changed one setting of a type Main’s is kept. It is a conflict, rightly.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] With and without that file, updating raises a conflict only where both changed the languages, and it can be answered.
- [ ] The docs say what happens to a setting both changed.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
