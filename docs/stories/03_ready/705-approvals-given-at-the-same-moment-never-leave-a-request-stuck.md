# 705 — Approvals given at the same moment never leave a request stuck

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** next
**Depends on:** —

## Story

As an approver on a workflow whose stages branch, I want my approval to count however close it
comes to someone else's, so that a request never stops with nobody able to act on it, and a
workspace never merges twice or not at all.

## Context

A review of the tests for branching workflows (story 697's split and join) on 2026-12-21 found
the logic tested in three places:

- the graph alone (`tests/workflows.test.ts`);
- a page (`tests/approvals.test.ts`, "stages run in parallel");
- a workspace on both databases (`tests/workspace-requests.test.ts`, "a split starts both
  stages…").

It also found five shapes no test runs, and one race that nothing tests.

**The race.** `approveRequest` (`packages/server/src/approvals.ts`) checks the request is waiting
outside any transaction. Inside its transaction it records the approval, and `settle` then reads
the request's steps to decide what is reached next. Nothing locks the request. On Postgres, under
read committed, two approvals given at the same moment on the two branches of a split each read
the other's stage as still waiting. Neither reaches the join, and the request waits on a stage
nobody can approve. `sendBackRequest` has the same gap against an approval.

A workspace with two covering workflows has a second race. `decide`
(`packages/server/src/workspace-requests.ts`) asks, after the part's transaction, whether every
part has approved, and merges if so. Two last approvals at once on the two workflows can each
miss the other, so nothing merges, or both see every part approved and merge twice.

SQLite has a single writer and cannot race this way, so the race shows only on Postgres. Nobody
has reproduced it yet: it was found by reading the code. Story 701 was a deadlock of the same
kind.

## Decision

A decision takes its request's row first, as story 701's indexer takes the node row:

- **A page's request, or one workflow's part of a workspace.** Approving, sending back and
  withdrawing each lock the `approval_request` row with `rowLock(tx, 'update')`. They re-read
  its state inside the transaction, so that `settle` runs on steps no other decision is
  changing. A request already decided by the time the lock is had is refused, as one decided
  before is now.
- **A workspace's request.** Deciding a part also locks the `workspace_request` row, before the
  part's row. Whether every part has approved is asked under that lock, and the merge is claimed
  once: the first to find every part approved moves the request on, and the second finds it
  already moved.
- SQLite's select is left alone, as `rowLock` does for every mode.

## Acceptance criteria

- [ ] Approving, sending back and withdrawing a page's request, and deciding a workspace's part,
      lock the request's row and re-read its state inside the transaction.
- [ ] A workspace's "every part approved, so merge" is decided under the workspace request's
      lock, and merges once.
- [ ] Postgres tests, listed in `docs/testing.md`, "One database only", with why:
  - [ ] the two branches of a split approved at the same moment: the join is reached;
  - [ ] the last stages of two workflows on one workspace approved at the same moment: it merges
        exactly once;
  - [ ] an approval and a send-back at the same moment: one wins, and the request is left
        consistent, with no stage waiting that nothing will reach.

  Each fails before the fix, or is shown to fail with the lock taken out.
- [ ] Tests on both databases for the shapes not yet run, for a page and for a workspace where
      it matters:
  - [ ] two end stages and no join: it approves only when both have;
  - [ ] branches of different lengths (A→B→C→E beside A→D→E), and a split inside a split;
  - [ ] a send-back from one branch while the other is still waiting;
  - [ ] the join sending it back to a stage before the split;
  - [ ] a branch stage needing two approvers, and one where the sender is counted
        automatically.
- [ ] The release notes carry it under `## Unreleased`, `### Fixed`.
- [ ] No migration.
