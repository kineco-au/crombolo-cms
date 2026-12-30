# 1134 — Words kept by an undo stay where their nesting was changed

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 985

## Story

As someone undoing an import, I want the words I asked to keep to be kept, whatever they have been moved into since, so that `skip` never deletes any.

## Context

A review of 0.117.0 on 2026-12-30 read it from the code:

1. Dictionary item B is in A.
2. `crombolo site import --replace` brings a file that has both at the top level.
3. Somebody moves A into B.
4. `crombolo site revert <run> --resolve dictionary=skip`.

A was changed, so it stays in B. B was not, so it goes back into A. Each was then in the other, neither was reached from the top, and both were deleted with all below them.

## Acceptance criteria

- [x] A test shows the fault first, committed failing. — `tests/undo-keeps-words-moved-cli.test.ts` runs the steps, and all three words were gone; `tests/undo-keeps-words-moved.test.ts` has the cases beside it, five of six failing.
- [x] What was changed since stays as it is, and what would go back into it stays where it is now, with all below both.
- [x] It holds through an item the import removed, with several such loops at once, and for an item given the name of what it is in.
- [x] Where there is no such loop, everything goes back as before.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`, which have no dictionary in them.
- [x] No new `crombolo` command: `crombolo site revert --resolve dictionary=skip` is the one mended. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`dictionaryUndo` (`packages/server/src/dictionary-undo.ts`) looks for items that are each in the next before it writes them (`loopAbove`). In each loop an unchanged item that would go back stays in the nearest thing it is in now that is kept, or at the top level.
