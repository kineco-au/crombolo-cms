# 1127 — A field renamed under a prepared sync keeps its old name until the cut-over, where the name is used again

**Epic:** T — Types and templates · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 977

## Story

As someone who upgrades a site with servers still running, I want a renamed field to stay as it was for the servers that haven't the new files yet, so that they don't read it as empty.

## Context

Found on 2026-12-30 by a review of `977` before it merged. Not tried: read from the code.

`summary` has a key of its own. The new files have `intro` with that key, and a new `summary` with none. A sync with `status: 'prepared'` saves the field as `intro` at once and makes `summary` new and empty, while its report says the rename waits (`packages/schema/src/sync.ts`, where the live field is kept `if (!taken)`). Servers on the old files would read an empty `summary` until the cut-over.

Beside it: a sync that removes `intro` and renames `summary` to `intro` says only that a field was renamed, not that the old `intro` was retired.

## Plan

**In the code today** (`syncSchema`'s loop over the fields a type had, `packages/schema/src/sync.ts`, read and not run). All of it is as said, and one thing more: a field that isn't in the new files, whose name another takes, is dropped at once under a prepared sync, so servers on the old files lose it.

- Under a prepared sync a field the files rename is saved twice, by its new name and then by its old, and the last stands. That second save is left out where another field takes the old name (`if (!taken)`).
- `if (now === undefined && taken) continue` passes over a field whose name another took, so nothing says that it was retired.

**What is changed, in order**

Of the two the criterion allows, the field keeps its old name. Nothing is refused.

1. Under a prepared sync every field the type has now is saved as it is now, by its name. A field of the new files that takes such a name waits for the cut-over: it isn't saved, and is reported as waiting (`page.summary (new)`). So with two that swap names, both wait.
2. A field the new files have by the same name with another key, which `save` takes for the same field, goes on as now.
3. At the cut-over, and in a sync that isn't prepared, a field whose name went to one renamed is reported in `retired`.

**Tests,** failing first, in `tests/types-rename.test.ts`: the case of the story, a chain of three, a swap, a removed field whose name is taken, and a second prepared sync of the same files. Each reads the values as a server on the old files does, before the cut-over, and as one on the new after it. Both databases.

**What may break.** A server on the new files reads the old names until the cut-over, as it does for any rename. A sync prepared by 0.117.0 is put right by the cut-over, not before. `crombolo upgrade check` lists more as waiting.

**Shares** nothing with the other stories but `sync.ts` with `1139`, which gives it the types to retire.

**Size:** S.

## Acceptance criteria

- [ ] A test shows each first, on SQLite and Postgres.
- [ ] Under a prepared sync a renamed field keeps its old name and its values for servers on the old files until the cut-over, also where the new files use that name for another field; or the sync is refused, saying to do it in two steps.
- [ ] What a sync reports as waiting is what waits.
- [ ] A field retired because another took its name is reported as retired.
- [ ] No new `crombolo` command: `crombolo upgrade` and `types sync` say it. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
