# 608 — Undoing a merge finishes, or changes nothing

**Epic:** I — Hardening · **Priority:** must · **Size:** S
**Depends on:** 381, 604

## Story

As an administrator undoing a change, I want it undone whole or not at all, so that the site is
never left between the two with no way to try again.

## Context

Found on 0.101.1. A merge brought a page type, its template and a page of that type. Undoing it
failed with `content type "landing" was removed from schema/ but 1 document(s) of it exist`, after
the page had gone to the recycle bin. The change was marked as reverted, so a second try answered
"This change was reverted already", with the type and template still there.

Two causes, both in `revert` (`packages/server/src/changes-api.ts`):

1. **The pages and the files are put back in two transactions.** `revertRun` commits, marks the
   change reverted, and only then are the files written. Whatever refuses the files leaves the
   pages undone.
2. **A page in the recycle bin still keeps its type.** A merge lets a type go with the pages it
   deletes (story 604); an undo did not say which pages it was taking away.

The refusal also came back as a fault, not as an answer saying what stands in the way.

## Plan

1. The pages, the files, the record of the change and its status are written in one transaction,
   under the locks a merge takes, in its order. A failure puts the files on disk back too.
2. The pages the change made that are now in the recycle bin do not keep a type the undo removes,
   as with a merge. A page of the type made since does: the undo is refused, naming it.
3. A refusal answers 409 with the reason.

**No new command:** `crombolo changes revert` undoes a change already, and shows the answer.

## Acceptance criteria

- [x] Undoing a merge that brought a type, its template and a page of it puts the page in the
      recycle bin and takes the type and the template away.
- [x] Undoing that undo brings back the page, published, with its type and template.
- [x] Where another page of the type was made since, the undo answers 409 naming it, and the page,
      the type, the files and the change's status are as they were. Once that page has gone for
      good, the undo works.
- [x] Tests run on SQLite and Postgres.

## As built

- `revert` writes the pages, the files, the change's record and both statuses in one transaction,
  under the schema, media and content locks in a merge's order. `MergeUndo` puts the files back if
  any of it fails.
- `goneWith` names the pages the change made that are in the recycle bin by then, one an editor put
  there earlier included, and `apply` lets a type go with them.
- `apply` checks a type that is leaving before it syncs, so an undo is refused in the words a merge
  is, naming the pages that keep it.
- Reopening the undone work as a workspace, and the audit entry, still come after the transaction.
- A change whose undo failed before this stays marked as reverted: the release notes say what to
  do. Tests are in `tests/change-transfer.test.ts`.
- **Changed by `1013` (0.117.0):** a page the change made of a type it made too is deleted with the type, not left in
  the recycle bin. Undoing the undo brings both back.
