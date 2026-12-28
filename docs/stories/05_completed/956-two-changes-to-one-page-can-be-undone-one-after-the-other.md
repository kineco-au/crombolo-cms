# 956 — Two changes to one page can be undone one after the other

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want to undo the last change to a page and then the one before it, so that I can go back more than one step.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced: see Implementation.

- **Undo D, then C, both to one page:** C is refused, naming *Revert of D* as in the way, for good (`laterRunsTouching` in `packages/data/src/repositories/transfer-runs.ts`). `docs/changes.md` says a later change since reverted no
  longer stands in the way, and for files it doesn’t (`laterTouching`). Past that, `edited-since` in `packages/transfer/src/revert.ts` would refuse it, as D and its revert wrote later versions.
- **An open edit and somebody’s publish block each other:** the edit began first, then saved a page the publish had changed. Neither can be undone by anyone. `895` closes other people’s open edits on files
  only (`#closeOthersOn` in `packages/data/src/repositories/changes.ts`).

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/undo-one-after-another.test.ts`.
- [x] Changes to one page are undone one after the other, last first, for pages, media and Library items, in Main and in a workspace. Three changes to each, undone in Main, in workspaces, and by turns.
- [x] A page somebody has saved by hand since is still refused or asked about, as now. Tested after an undo in Main and in a workspace, and after an import.
- [x] An open edit is closed when somebody else’s change takes a page it holds, so that each can be undone.
- [x] `site revert` on two imports of one page does the same without `--force`. Tested through `revertRun`, which the command calls; the command itself isn’t run.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** Both faults hold, with the code as it was before `957`: every try of one after the other was refused, and the open edits blocked each other. The refusals after a save by hand held
already. `957` came first and shares the code, so it had mended the tries in Main and the two imports by the time the failing tests were committed; those in a workspace and the open edits failed then.

**What is in the way.** `laterRuns` and `isAsLeft` (`packages/data/src/repositories/later-runs.ts`), used by `checkRevert` and by the back office. A change undone in a workspace stays `applied` beside the publish
that undid it, so `putBackSince` looks at the item itself: its versions, what each language serves, its place, who may see it and its times must all be as the change left them.

**Open edits.** `closeEditsHolding` (`changes.ts`) is called when an import, a publish or an undo finishes and when a page is recorded in somebody’s edit. `#takenSince` starts a new edit for a page another
change took since the open one began. So a save by hand after an import, once part of the edit open before it, is now a change of its own; `editGoesOn` keeps the import asking about it (`edited-since`) and
not refusing it outright (`later-run`).

**Not covered.** A page deleted for good and put back has lost its versions, so what was done to it before can’t be undone. Edits to files that block each other are as `895` left them.
