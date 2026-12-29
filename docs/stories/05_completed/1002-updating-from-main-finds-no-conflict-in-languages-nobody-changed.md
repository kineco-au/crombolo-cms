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

- [x] A test shows each fault first, committed failing.
- [x] With and without that file, updating raises a conflict only where both changed the languages, and it can be answered.
- [x] The docs say what happens to a setting both changed.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** `tests/workspace-languages-updated.test.ts`, each with and without the file: without it, a language added in the workspace alone was a conflict, and what Main alone had changed was not taken. With the file all was right, and so was a language both had changed.

**The fix.** `updateFromShared` (`packages/server/src/workspace-schema.ts`) compares the languages with `mainFor`, as the publish and the Changes panel do.

**The docs** no longer said that Main's is kept where both changed one setting of a type: `998` had put that right. The part on *Update from Main* now says it too.

**Operations of `938`.** Languages are not among what its pairs act on, and this changes none of its operations.

**Runs,** 2026-12-29: its own tests and the others of a workspace's languages, on SQLite. Its own on Postgres.
