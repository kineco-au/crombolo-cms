# 1127 — A field renamed under a prepared sync keeps its old name until the cut-over, where the name is used again

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 977

## Story

As someone who upgrades a site with servers still running, I want a renamed field to stay as it was for the servers that haven't the new files yet, so that they don't read it as empty.

## Context

Found on 2026-12-30 by a review of `977` before it merged. Not tried: read from the code.

`summary` has a key of its own. The new files have `intro` with that key, and a new `summary` with none. A sync with `status: 'prepared'` saves the field as `intro` at once and makes `summary` new and empty, while its report says the rename waits (`packages/schema/src/sync.ts`, where the live field is kept `if (!taken)`). Servers on the old files would read an empty `summary` until the cut-over.

Beside it: a sync that removes `intro` and renames `summary` to `intro` says only that a field was renamed, not that the old `intro` was retired.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres.
- [ ] Under a prepared sync a renamed field keeps its old name and its values for servers on the old files until the cut-over, also where the new files use that name for another field; or the sync is refused, saying to do it in two steps.
- [ ] What a sync reports as waiting is what waits.
- [ ] A field retired because another took its name is reported as retired.
- [ ] No new `crombolo` command: `crombolo upgrade` and `types sync` say it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
