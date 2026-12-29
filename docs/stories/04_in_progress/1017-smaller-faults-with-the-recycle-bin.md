# 1017 — Smaller faults with the recycle bin

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** 0.117.0
**Depends on:** 957

## Story

As an editor, I want what I do with something in the recycle bin to be kept or refused, so that nothing goes unsaid.

## Context

Found by the pairs of operations of `938`, 2026-12-29, on SQLite and Postgres. Its pairs are on the waiting list in `tests/support/operation-pairs-waiting.ts` and come off it with the fix.

- **A Library item changed while in the bin** loses that text when the binning is undone. Not traced.
- **Copying a page in the bin** leaves out what is below it, unsaid (`#branchToCopy` in `documents.ts`).
- **Undoing the undo of a binned Library folder** puts each item at the top of the bin by itself. Not traced.
- **`crombolo site revert` of a Library import** bins the items apart from their folder (`packages/transfer/src/revert.ts`, about 1058).

**A page too,** found by the sequences run for `1021`, 2026-12-29: changed while what it is in is in the bin, it loses that text when the binning is undone. Kept as *changed below what was binned, then undone*, on the waiting list.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each is kept whole, or refused saying why.
- [ ] Folders and what is in them go to the bin and come back together, whichever way they went.
- [ ] Its pairs are off the waiting list of `938`, and pass.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
