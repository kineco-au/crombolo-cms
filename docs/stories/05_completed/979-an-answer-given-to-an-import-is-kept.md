# 979 — An answer given to an import is kept

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone importing a file, I want *keep this site’s* to keep it, so that text I said to keep isn’t overwritten.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Staged:** `--resolve-all` is never read, so `keep-local` and `skip` for everything stage the file’s side of everything. Answers for a name or a place are gathered and not used, and one field answered *take the file’s* leaves out a page that was kept whole (`leftByAnswers` in `packages/server/src/bundle-install.ts`).
- **Straight to Main:** an answer is read only where both sides changed. A page answered `keep-local` still has its other fields, name and place taken. The advice given for `move-refused` is an answer that is never read, so the import stays refused (`packages/transfer/src/check.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Each answer, for one field, a name, a place, a whole item or everything, does what the docs say, staged and straight to Main, with the narrower answer winning.
- [x] Every answer the check advises lets the import go on.
- [x] An answer that names nothing in the file is refused by name.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The faults, shown first** (`tests/imports-keep-answers.test.ts`): of 29 tests, 24 failed. Into a workspace, `--resolve-all keep-local` staged the file's side of everything, a name and a place answered were ignored, and one field taken left the whole page out. Straight to
Main, a page kept whole lost its place, its unpublished state and what only the file had changed. No answer let a refused move or a value pointing at nothing go on. An answer for a key the file lacks was ignored.

- **One reading:** `readAnswers` (`packages/transfer/src/answers.ts`) says of an item whether it is left out, kept but for a part, and whose each field, name and place is. The check, the import and staging (`answeredState` in `change-transfer.ts`) all ask it, in place of the sets of keys staging was
  given. `980` can give it an answer for an item with nothing remembered.
- **`skip` with a narrower `take-bundle`** on an item that is here takes that part alone, as the narrower answer wins.
- **A kept item** (`keepsRest` in the plan) keeps its rule, times, earlier addresses, media permissions and state. With a part taken it is published where it is live.
- **In vain:** `answersInVain` finds answers that name nothing, before anything is staged or written. Those the back office kept from an earlier check are dropped instead, as nobody gave them for this file.
- **Found on the way:** a value pointing at nothing raised `missing-dependency` as well, which blocked the import even with the item left out. It is raised now only while something written needs it.

`--profile` sends the answers to the other site, which reads them the same way.
