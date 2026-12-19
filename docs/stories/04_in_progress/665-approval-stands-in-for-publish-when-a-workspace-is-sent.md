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

## Acceptance criteria

- [ ] `mergeRefusals` and `fileRefusals` (`packages/server/src/workspaces.ts`) are asked at send
      for the sender, without Publish and Unpublish on covered pages; the refusal names each change.
- [ ] The approved merge runs with those same checks for the sender; nothing is merged that the
      sender could not have changed.
- [ ] A schedule on a covered page is sent and set on approval without Publish.
- [ ] Someone only shown a workspace cannot send it.
- [ ] `crombolo workspace send --dry-run` answers the same refusals and sends nothing.
- [ ] Tests on both databases: a writer without Publish sends and it merges on approval; the same
      writer is refused for a page no workflow covers; a change they may not make is named.
- [ ] `docs/permissions.md` says so; release notes.
