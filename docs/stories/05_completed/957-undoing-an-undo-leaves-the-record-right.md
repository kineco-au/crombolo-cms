# 957 — Undoing an undo leaves the record right

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who undoes an undo, I want Crombolo to know what is live afterwards, so that it doesn’t skip a change, import it again or leave old pages behind.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Undo, undo that, undo that again:** the content goes and the first change is still marked as standing, as only one step back is marked (`packages/server/src/changes-api.ts`). Staged again from another
  site, it is skipped as already here.
- **`site revert` of a revert** puts the content back and leaves the import marked reverted (`revertRun` in `packages/transfer/src/revert.ts`). `--last` then takes the import before it, and `start --bundle` imports the
  package again. What the import recorded for the next one to compare with isn’t put back.
- **`site revert` of a reverted replace** leaves the old pages in the tree beside the new ones, as only the back office passes `binsAgain`. A live page can come back as *Home (1)*. `tests/site-replace.test.ts` looks only for
  the old name among the rest.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/undo-an-undo.test.ts`, `tests/undo-an-undo-cli.test.ts` and one in `tests/site-replace.test.ts`.
- [x] However many times a change is undone and put back, it is marked as standing exactly when its content is here. Four times over, in the back office, by `site revert` and by one after the other.
- [x] After a revert of a revert, `site revert`, `--last`, `start --bundle` and the next import’s check act as if neither had been done. `start --bundle` is held by what it asks (`appliedFor`), and the check
  by what it compares with (`content_applied`, row for row); neither command is itself run.
- [x] A replace put back leaves the tree as the replace left it: names, addresses and the recycle bin.
- [x] The same from the back office and from the command line, which share the code that does it (`settleStanding`, `laterRuns`, `isAsLeft`).
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** All three faults hold. Two more came with them:

- A replace put back brought its pages and not its files, types or dictionary, so they were pages of types that weren’t there. The import’s folder had been used up by the first revert, so reverting it again,
  which a right record now allows, would have emptied the site’s folders.
- `--last` found the import and was refused, as its own revert and the revert of that counted as later changes to the same pages.

**One place decides.** `settleStanding` (`packages/data/src/repositories/run-family.ts`) marks the whole family each time one of it is undone; the marks that `revertRun` and the back office each made of one step are gone.
`undoneLastBy` names who undid it last. `laterRuns` and `isAsLeft` (`later-runs.ts`) say whether a later run still counts, and whether an item is as a run left it: see `956`.

**What a revert keeps.** `unrecycle` for everything it takes out of the bin, always (`binsAgain` is gone); the import’s own record of each item (`imported/<key>`); and in the import’s folder, what it took out
of the site (`sectionsOf`, `restoreSectionFiles`). A folder an earlier release swapped already is never swapped for an empty one.

**Not covered.** People an import made are deleted by its revert and don’t come back. `site revert` doesn’t move back a page an import moved, as before.
