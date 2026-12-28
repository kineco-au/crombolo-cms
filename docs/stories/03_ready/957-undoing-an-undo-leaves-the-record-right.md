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

- [ ] A test shows each fault first, committed failing.
- [ ] However many times a change is undone and put back, it is marked as standing exactly when its content is here.
- [ ] After a revert of a revert, `site revert`, `--last`, `start --bundle` and the next import’s check act as if neither had been done.
- [ ] A replace put back leaves the tree as the replace left it: names, addresses and the recycle bin.
- [ ] The same from the back office and from the command line, which share the code that does it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
