# 1069 — An import isn't refused for a type saved beside it

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1046

## Story

As an editor, I want an import or a replacement of the site to go through though a colleague saves a type at the same moment, so that I am not told to try again for something I had no part in.

## Context

Read in the code while an undo's own fault of this kind was mended under `1046`, 2026-12-29. Not tried.

An undo copied the version of the site's types without holding it, so on Postgres one saved before the undo's first write got the undo refused. `heldSchemaState` now holds it. An import (`packages/transfer/src/import.ts`) and a replacement (`packages/server/src/site-replace.ts`) copy it the same way and still don't hold it.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Tried first on Postgres, with the timing forced as in `tests/own-types-noted.test.ts`, for an import and for a replacement.
- [ ] Both go through, and the type saved meanwhile is saved after them.
- [ ] Every other place that copies the version inside a change of its own was looked at, and is mended or said here to need nothing.
- [ ] No two of them can wait for each other for ever: the order in which they take what they hold is the same everywhere, and is said in the docs.
- [ ] No operation is added, so nothing joins the pairs and sequences of 938, and no command is needed.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
