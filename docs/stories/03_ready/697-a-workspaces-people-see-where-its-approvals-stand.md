# 697 — A workspace's people see where its approvals stand

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 664, 666, 667

## Story

As someone working in a workspace sent for approval, I want to see at a glance where each workflow
has got to and what each approver made of each item, so that I know what is waiting, on whom, and
what to fix, without asking.

## Context

Asked 2026-12-20. A workspace's people see artboard 4's *Waiting for approval*: one row per
covering workflow with its state. The stages, and the marks approvers make on each item at each
stage (666, `workspace_mark`), are seen only by approvers, and the marks only again once the
workspace is sent back (667). A workflow is an acyclic graph of stages: several arrows out of a
stage run at once, several in wait for all (`docs/workflows.md`, "What a workflow is"). The approval
engine tests that for a page's request (`tests/approvals.test.ts`), but no test sends a workspace
through a branching workflow.

## Decided 2026-12-20

- **Design:** artboard 33 on the [design board](https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8),
  approved. It replaces artboard 4's list for anyone working in the workspace, while it waits and
  after it is sent back. For each covering workflow it shows its state and its stages, drawn as its
  graph:
  - green and "✓ <name>, <time>" for an approved stage;
  - amber, "Now · <n> of <m> approved", for a stage waiting now;
  - dashed, "Waits for <stages>", for a stage still to come;
  - arrows coloured by whether the stage they leave has approved.

  Below the graph, a table of the items the workflow covers has a column per stage in the graph's
  order. Each cell shows "✓ Accepted" or "✕ Rejected" with who and when, "✓ Passed" where the stage
  passed it without a mark, "Not yet" at a stage waiting now, or "–" for a stage to come. Then
  *Under no workflow*.
- **Approvers are named,** on each stage's approval and each item's mark.
- **A rejected item** shows the approver's note and *Undo change*, as the *Sent back* view has.
- **No live updates:** it is read when the view opens.

## Plan

To be read from the code at the start of the build: the request view and its route (`approvals/
workspace/{request}`, `workspace-request.js` and its model) already carry `groups`, `marks` and
each stage. This adds each workflow's stage graph and per-stage approvals to what a workspace's
people may read, and the view.

## Acceptance criteria

- [ ] A workspace sent through a branching workflow runs as `docs/workflows.md` says: a split
      starts both stages, the join waits for both, a send-back to an earlier stage runs it and those
      after it again, and the last approval merges. Tested on both databases, before the view is
      built on it; any fault found is fixed here.
- [ ] Anyone working in the workspace sees artboard 33 while it waits and after it is sent back:
      the graph with each stage's state and approver, the items by stage with each mark's approver
      and time, *Undo change* on a rejected item, and *Under no workflow*.
- [ ] `crombolo workspace status` shows the same, each workflow's stages in order with their
      state, and the items with their marks, and in `-o json`.
- [ ] Nobody outside the workspace, its approvers and administrators reads it.
- [ ] `docs/workflows.md`, `docs/workspaces.md`; `cli:spec`; release notes.
