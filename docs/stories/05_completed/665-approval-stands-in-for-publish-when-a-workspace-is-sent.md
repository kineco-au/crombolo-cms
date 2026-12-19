# 665 — Approval stands in for Publish when a workspace is sent

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 664

## Story

As a writer without Publish, I want to send my own workspace for approval, so that what goes live
is the approvers' decision and not something I need someone else to send for me.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Since story `650` a merge needs each change's own permission, Publish included for a page that is
published. A workspace sent for approval is merged by its last approval, not by its sender.

## Decisions

- **Who may send:** anyone working in the workspace: its owner, a member, someone in a group it is
  shared with.
- **What they need:** each change's own permission, as a merge asks today, except publishing and
  unpublishing a page a covering workflow approves. A page no workflow covers still needs Publish.
- **When:** checked as it is sent, so a refusal comes before an approver's time is spent, and again
  at the merge.
- **Schedules count as publishing** (taken 2026-12-19, planning this story): a publish or take-down
  schedule set in the workspace on a page a covering workflow approves needs no Publish either.
- Taken 2026-12-19, after building: in a workspace, publishing, taking down or scheduling a covered
  page needs no Publish; a page no workflow covers still does.

Approved 2026-12-19, after building: the `--dry-run` line and flag text as built; the outcome when
the last approval finds the sender lost a permission names them, "Approved, but <sender> can no
longer make all of its changes: <refusals>". That check is a safety net: story `682` hands a
person's open workspaces to a new owner when an administrator takes their rights away.

## Acceptance criteria

- [x] `mergeRefusals` and `fileRefusals` (`packages/server/src/workspaces.ts`) are asked at send
      for the sender, without Publish and Unpublish on covered pages; the refusal names each change.
- [x] The approved merge runs with those same checks for the sender; nothing is merged that the
      sender could not have changed.
- [x] A schedule on a covered page is sent and set on approval without Publish.
- [x] Someone only shown a workspace cannot send it.
- [x] `crombolo workspace send --dry-run` answers the same refusals and sends nothing.
- [x] Tests on both databases: a writer without Publish sends and it merges on approval; the same
      writer is refused for a page no workflow covers; a change they may not make is named.
- [x] In a named workspace, publishing, scheduling or taking down a page a workflow covers needs
      Update, not Publish or Unpublish, of someone working in it (a take-down only where the
      workflow covers take-downs); a page no workflow covers, and Main, still need them.
- [x] A page whose only change in a workspace is a schedule counts as covered: a workspace holding
      only that is sent, and the schedule set on approval.
- [x] `docs/permissions.md` says so; release notes.

## Implementation notes

- **`mergeRefusals(db, principal, plan, workspace?, { approved? })`** (`workspaces.ts`):
  `approved` is an `ApprovedActs`, a map from page key to the acts its covering workflows
  approve (`publish` always, `unpublish` where a covering workflow has `unpublish` on). For
  those pages `publish`/`unpublish` are dropped from the acts asked, and a schedule (the
  workspace's own and a staged change's) needs no Publish; the language checks and every
  other act stay. `fileRefusals` is unchanged.
- **`approvedActs(coverage)`** (`workspace-requests.ts`), pure, reads `workspaceCoverage`, so
  the rule is the one that decides which workflows run: an item only taken down is covered by
  a workflow only where it covers take-downs, and an item changed and taken down under one that
  does not is approved its publish alone.
- **Both checks as the sender:** `checkedMerge` (the send's rehearsal and the approved merge)
  builds `approved` from the plan it merges; the ordinary merge route passes none.
- **At the last approval** the merge callback answers `refusals` apart from `blockers`;
  `mergeApproved` sends it back with *Approved, but whoever sent it may no longer make every
  change it holds: …* naming each, and keeps *Main changed while it waited* for conflicts and
  findings.
- **Who sends:** the route's existing `mayUse` gate; someone only shown the workspace, or an
  administrator not in it, is answered 404 by the workspace gate before the route's own 403.
- **`check: true`** on `POST workspaces/{key}/send`: `createWorkspaceRequests().check` runs the
  same `sendable` checks `send` does (state, waiting, staged, time, coverage, approvers, the
  rehearsal) and answers `{ workflows: [{ alias, name }] }`. `crombolo workspace send
  --dry-run` uses it: *`<workspace>`  would be sent to `<workflows>`*, or the refusal with the
  same exit code as a send; `requestCall` now carries the items as the error's `details`, so
  `-o json` lists them in the envelope (text mode prints them on stderr, as other refusals do).
- **Publish in a workspace** (decision after building): `workflowApproves(db, workspace,
  principal, key, act)` (`workspace-requests.ts`) is the one place: a named, open workspace
  the person works in (`isWorkspaceMember`), not their own unnamed one, and a workflow covering
  the page by `coveringPage`, the per-page rule `workspaceCoverage` uses (a take-down only by a
  workflow with `unpublish`). Two callers, each then asking Update in place of
  Publish/Unpublish: the Management API's early check (`NodeLookup.approvedHere`, asked for
  `PutDocumentByIdPublish`, `PutDocumentByIdUpdateAndPublish` and `PutDocumentByIdUnpublish`,
  never a branch publish; the server's lookup reads the request's workspace header), and the
  workspace's document operations (`approvedHere` on `createWorkspaceOperations`, in
  `permits`, which covers publishing, scheduling and taking down by any route). Languages
  are checked as before. Create-and-publish and publishing a branch still need Publish.
- **A schedule only:** `workspaceCoverage` notes each page the workspace set a schedule for
  (`WorkspaceRepository.scheduled`) as publishing, so a page whose only change is a schedule is
  covered; a staged change's schedules are not added.
- **Tests:** `tests/workspace-requests.test.ts` (story 665 block: the writer without Publish
  publishes, schedules and takes down in the workspace themselves, and is refused Publish in
  Main and on a page no workflow covers; sent and published on approval, with `check: true`
  sending nothing; a workspace holding only a schedule; a page no workflow covers and one
  outside the start place named; take-downs with and without a workflow's `unpublish`; a
  schedule; a permission lost while it waited; only shown), and `tests/workspace-requests-cli.test.ts`
  (`--dry-run` in text and JSON, refused with the finding listed, nothing sent).
