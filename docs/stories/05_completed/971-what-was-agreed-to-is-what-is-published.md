# 971 — What was agreed to is what is published

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 967

## Story

As an approver, I want my agreement to cover exactly what I saw, so that nothing changes under it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- Part of a staged change can be dropped with no check that it is staged, nor of the person’s right to the item (`DELETE :key/pending/:id` in `packages/server/src/workspaces.ts`), and then be published under its own name with that part missing.
- An approver’s mark on a page stands after its times change (`coverageOf` in `workspace-requests.ts`).
- *Keep mine* names a field and not the value in Main it was chosen over (`rebaseWorkspacePage` in `packages/data/src/repositories/documents.ts`), so a newer value nobody saw can be overridden.
- Settling a release’s conflict writes the picked value into the other workspace, and ends its request only if it is fully approved (`give` in `packages/server/src/releases.ts`). Approvals given at earlier stages then count for text the approver never saw. `790` says that one waiting is treated as changed.
- A publish at the last approval goes by the workflows as they are then, not those that approved it (`mergeApproved` in `workspace-requests.ts`), so it can be sent back after its last approval. `docs/workflows.md` means part of this.

## Acceptance criteria

- [x] A test shows each fault first, committed failing. `tests/agreed-is-published.test.ts`, and `tests/answers-apart-cli.test.ts` for the command line.
- [x] Dropping a pending change asks what undoing it on its page asks. The right to change the page there, and nobody in a staged workspace not opened to work in.
- [x] A page whose times or place changed since is to be looked at again. So is one whose waiting move or place in an order is another.
- [x] An answer to a conflict given over a value that has since changed is asked again. In the back office, with *Update from Main*, and with `workspace resolve` given what `conflicts` named.
- [x] A workspace waiting for approval that is changed by settling a release starts its approval again, and its sender and approvers are told. By e-mail, with *Approval started again* in its audit log.
- [x] What approved a workspace is what its publish goes by, or the docs say why not. It is, at the last approval too: one held, scheduled or in a release already was.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** Somebody with only the right to read a page dropped its deletion from a workspace, and so did anybody a staged change's. A mark stood after a page's times changed, and after a page made there was put under another. *Keep mine*, chosen over one value of Main's, replaced a later one, from the publish view, from *Update from Main* and from `workspace resolve`. A workspace approved by Legal and waiting for Brand kept Legal's approval when settling a release changed its page. One whose workflow covered other types by the time of its last approval was sent back.

**Dropping a part** (`dropPart` in `workspaces.ts`) goes by the rule of `undoPage`, and is in the audit log as an undo is.

**What a mark was made on** (`coverageOf`) now includes a page's times, the parent of one made there, and the place a sort gives. `versionBefore` is what a release before 0.117.0 would have written, so a mark made there still stands: a rejection must go on holding an approval back across the upgrade.

**What a conflict was shown with** is `against` (`shownAs` in `packages/data/src/conflict-shown.ts`), a hash of both sides, as a release's conflict has in its `id` (story 790). It is compared under the lock the answer is written in. An answer without one is taken as before, so a script or an older command line goes on working: `workspace resolve` checks when it is given the item as `conflicts` prints it.

**A waiting workspace changed by its release** is started again by `restartWorkspace` (`approvals.ts`), in the transaction that writes the value. A workflow its sender skipped stays skipped. The request, its note and what was accepted are kept. Settling is refused while the last approval is publishing it.

**What approved it:** `mergeApproved` passes the workflows of the request (`approvedWith`), as publishing one held or scheduled did already.
