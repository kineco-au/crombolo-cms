# 656 — A merge keeps to a page's approval

**Epic:** I — Hardening · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As an approver, I want a page I approved to go live as I approved it, so that a merge is never a way to change it afterwards.

## Context

From the security scan of 2026-12-19 (`docs/scans/2026-12-19-scan.md`), finding S2026-12-19-04.

A direct save asks the workflow's `onEdit` rule (`beforeSave`, `afterSave`, `operations.ts:757-868`): `lock` refuses the save, `withdraw` ends the request. A merge saves pages to Main through the repository (`workspace-merge-run.ts:1027`, `shared.update`), and a save inside a workspace has no approvals gate (`node-operations.ts:342`), so neither rule runs.

A page has an approved request scheduled for later. An editor with Update changes it in a workspace and merges; the plan holds no publish, so the gate is not asked. The request stays `scheduled`, and the scheduled job (`jobs.ts:175-196`) publishes the draft as it now stands. A `waiting` request under `lock` can be edited the same way; its publish is then refused as stale, which is safe, but the lock is passed and the request is stuck. Where a merge publishes a page that already has an open request, `approvals.send` throws 409 after the merge has committed (`node-operations.ts:556-562` catches only 400).

`docs/proposals/approvals-per-workspace.md` would replace this model; this story holds the present one together until that is decided.


## Decision (2026-12-19)

**A merge follows the workflow's edit rule, as a save does.** Under `lock` (and `lock-after-first-approval` once approved) a merge changing a page with an open request is refused, naming the page and the request; under `withdraw` the request is withdrawn when the merge changes the page. The merge preview lists either before anything is written.

## Acceptance criteria

- [ ] The decision is recorded in `docs/workflows.md`.
- [ ] A merge that changes a page with a `waiting` or `scheduled` request does what that option says, in the merge preview's refusals too, before anything is written.
- [ ] A merge that publishes a page with an open request is refused before it commits, not after.
- [ ] Tests that fail before the fix: a page with a scheduled, approved request is edited in a workspace and merged, and the schedule does not publish the edit; the `lock` case; the publish-with-open-request case.
- [ ] No new command: nothing here is an operation; the commands that reach the route answer the same refusal.
- [ ] `docs/release-notes.md` carries it under `### Security`.
