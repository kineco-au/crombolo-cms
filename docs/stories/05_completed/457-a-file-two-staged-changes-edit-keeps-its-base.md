# 457 — A staged workspace is taken whole: a file two changes edit keeps its base

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 383, 421, 439

## Story

As someone moving several changes to another site together, I want them staged into one
workspace that is applied whole or rejected whole, and a file more than one of them edits
to merge as the last of them left it, so that what is applied is exactly what was sent, and
staging changes together never finds a conflict that applying them one by one would not.

## Context

**Staged workspaces are locked already, but not all the way.** `383` made a staged workspace
read-only: an edit in it is refused (`workspaces.ts`, "This workspace holds a staged change"),
`386`'s `editable=true` stages one to work in instead, and `421`'s `into=` stages only into a
read-only one. Two things still unlock it: a staged change applied with a conflict
(`change-transfer.ts`, "Left to be settled") turns its workspace into one to edit, and a
conflict in it is settled where it is staged (`439`'s `POST /{key}/conflicts`, `456`'s
page fixed there). Then what is applied is no longer what was sent.

**A file two staged changes edit conflicts with itself.** `421` made a change staged after
another in the same workspace build on it, for pages. Files were left as they were: `stage`
puts each file in with `store.rebase(workspace, path, file.before, file.after)`, which
replaces the file's row, so a second change's *before* (the first one's *after*) becomes the
base. The target still holds the original, so the merge sees base and target differ on the
same lines the second change edits, and refuses: "The definition languages.toml was changed
in both the workspace and Shared." Any two staged changes to one file do it: a language
renamed twice, a type changed twice, a stylesheet or component edited twice.

A staged workspace that stays locked holds each file exactly as the changes staged before
left it, so a later change to the file supersedes the earlier one: the file keeps its base
(the target's own) and takes the later change's *after*. A change whose *before* is not
what the workspace holds (one that does not follow the earlier change) is merged three ways
against its *before*, as now.

A staged change conflicting with the target is no longer settled in its workspace: it is
rejected, sent back to where it was made (`458`), or, by someone choosing to, opened to work
in, which is `439` and `456` as they are.

**A first version of the file fix** is in this repository's working tree, uncommitted:
`packages/server/src/change-transfer.ts` and its test in `tests/change-transfer.test.ts`,
*a file two changes edit, staged together, is applied as the last left it*. It was tried
before this story was written: a site's promotions, each staging the changes waiting in one
workspace, failed at the merge for every file two of them edited, and went through with it.

## Acceptance criteria

- [x] Two changes to one file staged into one workspace merge as the second left it; a
      change whose *before* is not what the workspace holds is merged three ways against it.
- [x] A staged workspace stays locked when it conflicts: applying it with a conflict
      (`PUT changes`, at once, as a pipeline does) leaves it read-only and names it with its
      conflicts, and settling a conflict in it (`POST /{key}/conflicts`) is refused, saying
      it can be rejected, sent back, or opened to work in.
- [x] Opening a staged workspace to work in is a choice, in the back office and as
      `POST <plugin>/api/workspaces/{key}/editable` (and the remote protocol's equivalent):
      it becomes an ordinary workspace, settled as `439` and `456` settle one, and nothing
      more is staged into it (`into=` refuses it, as now).
- [x] Rejecting a staged workspace discards it whole, in the back office and the API.
- [x] The back office shows a staged workspace as locked: Apply, Reject and Open to work in,
      no editing.
- [x] Tests on both dialects: the two-change file merge; a conflicting staged workspace stays
      locked and refuses answers; opened to work in, it is settled and merged; `into=` a
      workspace opened to work in is refused and its edits untouched.
- [x] [`changes.md`](../../changes.md), the remote protocol table, and the release notes
      (the change to staging with a conflict is named there).

## Plan

Decided on 2026-11-29: a one-step apply that conflicts leaves a locked staged workspace, as
staging and then merging does, so it can be rejected, sent back or opened to work in.

1. **The file fix:** the trial's `stage` change in `change-transfer.ts` (keep the base when
   the workspace holds the file as this change found it), and a test that a change not
   following the earlier one is merged three ways against its *before*.
2. **Locked on conflict:** `apply` no longer calls `setStaged(…, false)` on a conflict;
   `POST <plugin>/api/workspaces/{key}/conflicts` refuses a staged read-only workspace (409,
   naming reject, send back and open to work in).
3. **Open to work in:** `POST <plugin>/api/workspaces/{key}/editable`, for whoever may merge
   it (*Apply changes*), and the remote protocol's equivalent; it is for good, so `into=`
   refuses it afterwards (as now for an editable one).
4. **Reject** is the existing discard (`DELETE <plugin>/api/workspaces/{key}`), named so in
   the back office.
5. **The back office:** a locked staged workspace shows Apply, Reject and Open to work in,
   and no settling.
6. **Tests** (both dialects, `tests/change-transfer.test.ts`): the two-change file merge;
   the three-way fallback; a conflicting one-step apply leaves a locked workspace that
   refuses answers; opened to work in, it is settled and merged; `into=` it is refused and
   its edits untouched.
7. **Docs:** [`changes.md`](../../changes.md), the remote protocol table, the release notes.

Workspaces already left editable by a conflicting apply stay as they are.

## Implementation

- **The file fix** (`stage`, `packages/server/src/change-transfer.ts`): the trial's change as it
  was handed over. A file the workspace holds as this change found it keeps the base it has;
  otherwise the change's *before* is the base. A change that creates a file another site
  also created (no *before* on either side) is still a conflict, as two creations are.
- **Locked on conflict:** `apply` no longer turns a conflicting staged workspace into one to
  edit. `POST /{key}/conflicts`, `POST /{key}/files/resolve` and `POST /{key}/update` refuse a
  staged read-only workspace (409, `STAGED_WHOLE` in `workspaces.ts`).
- **Open to work in:** `POST <plugin>/api/workspaces/{key}/editable`, for whoever may merge;
  409 for a workspace holding no staged change; for good, so `into=` refuses it (as it did an
  `editable=true` one). The remote protocol reaches it as `workspaces/{key}/editable`, since
  it forwards every workspace route.
- **Reject** is the discard, `DELETE <plugin>/api/workspaces/{key}`.
- **The back office** (`workspaces-page.js`): a locked staged workspace's merge view is
  *Apply ⟨name⟩*, lists its conflicts without the settle buttons, and offers Reject (asked
  first), Open to work in and Apply. Not exercised by a browser test here.
- **Tests** (`tests/change-transfer.test.ts`, both dialects): *a file two changes edit, staged
  together, is applied as the last left it*; *story 457: a file a staged change found
  otherwise is merged three ways against its before*; *story 457: a staged workspace is taken
  whole*; *story 457: nothing is staged into a workspace opened to work in, and its edits
  stand* (opened through the remote protocol). The tests that settled a staged workspace in
  place (*a field the target changed since…*, story 439's, and
  `tests/integration/change-transfer.integration.ts`) now check the refusal and open it first.
- **Docs:** [`changes.md`](../../changes.md), [`workspaces.md`](../../workspaces.md),
  [`remote-protocol.md`](../../remote-protocol.md), the release notes (a feature, naming the
  change to a conflicting one-step apply, and a fix).

