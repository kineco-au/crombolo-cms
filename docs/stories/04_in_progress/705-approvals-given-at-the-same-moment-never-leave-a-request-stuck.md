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

- [x] Approving, sending back and withdrawing a page's request, and deciding a workspace's part,
      lock the request's row and re-read its state inside the transaction.
- [x] A workspace's "every part approved, so merge" is decided under the workspace request's
      lock, and merges once.
- [ ] Postgres tests, listed in `docs/testing.md`, "One database only", with why:
  - [ ] the two branches of a split approved at the same moment: the join is reached;
  - [ ] the last stages of two workflows on one workspace approved at the same moment: it merges
        exactly once;
  - [ ] an approval and a send-back at the same moment: one wins, and the request is left
        consistent, with no stage waiting that nothing will reach.

  Each fails before the fix, or is shown to fail with the lock taken out.
- [x] Tests on both databases for the shapes not yet run, for a page and for a workspace where
      it matters:
  - [x] two end stages and no join: it approves only when both have;
  - [x] branches of different lengths (A→B→C→E beside A→D→E), and a split inside a split;
  - [x] a send-back from one branch while the other is still waiting;
  - [x] the join sending it back to a stage before the split;
  - [x] a branch stage needing two approvers, and one where the sender is counted
        automatically.
- [x] The release notes carry it under `## Unreleased`, `### Fixed`.
- [x] No migration.

## Implementation

- `ApprovalRepository.locked` and `WorkspaceRequestRepository.locked` (`packages/data`) read a
  row with `rowLock(tx, 'update')`: `FOR UPDATE` on Postgres, a plain select on SQLite.
- `lockOpen` (`packages/server/src/approvals.ts`) takes the workspace request's row first,
  when there is one, then the request's, and refuses *This request has already been decided.*
  when either is no longer open. `approveRequest`, `sendBackRequest` and `withdraw` call it
  first in their transaction and decide on what it read. `withdraw` now runs in a transaction
  of its own; clearing a schedule stays after it.
- Under the lock, approving checks again that the stage still has a visit waiting and that
  this person has not approved it already; sending back checks the stage it sends from is
  still waiting. Either refuses with the words it uses before the transaction.
- `lastPart`: a workspace's part that completes is set `approved` inside the decision's
  transaction (it was set after it), and whether every part is approved, skipped or not
  approved is asked there. `decideWorkspacePart` returns `{ part, merge }`, and
  `WorkspaceRequests.decide` merges only when `merge` is true, so of two last approvals the
  second to take the lock is the only one that sees every part done. A send-back to an earlier
  stage that completes the part (a stage counted for its sender) now merges too; it used to
  leave the request waiting.
- A page's request publishes once for the same reason: only the decision that completed it
  under the lock sees `complete`.
- `underLock` (`packages/server/src/workspace-requests.ts`) runs the workspace's own endings in
  a transaction under `WorkspaceRequestRepository.locked`, the same order as a decision: the
  `workspace_request` row, then its parts' rows. It finds nothing to do when the request no
  longer waits, or when every part is approved, skipped or not approved, since that merge is
  the decision's that approved the last part:
  - **Withdraw** finishes the request and ends its parts (`endWorkspace` now takes the `tx`)
    under the lock, and is refused *This request has already been decided.* otherwise.
  - **Send-back whole** (`sendBackWhole`) does the same and answers whether it sent it back;
    the merge's own send-back (a new conflict at the last approval) passes `merging`, so a
    claimed merge can still send it back. Turning workflows off answers `left` when it was
    decided meanwhile.
  - **Pass-over** (`decideTurningOff`, workflows turned off) reads the parts again under the
    lock: with another part still waiting it marks the turned-off ones not approved and carries
    on; with none (an approval landed meanwhile) it goes on to merge without approval, as it
    always did when nothing else was waiting.
- **Merge without approval** (`mergeWithoutApproval`, story 672) claims the parts still
  waiting under `underLock`, setting them `not-approved` (state only), so an approval, a
  withdraw or a pass-over finds the request decided. Refused there, it answers *This request
  has already been decided.* If the merge is refused or fails, `giveBack` sets the claimed
  parts waiting again, under the lock; their steps were never touched. Merged, the history
  entries and `finish(..., 'merged')` are written in one transaction under the lock. With no
  request waiting, the request it makes is finished in the transaction that makes it.
- **A request stuck with every part done** (a merge cut short after the last approval claimed
  it): withdrawing it is refused, so it cannot end withdrawn while a merge runs. An
  administrator's merge without approval accepts it and runs `mergeApproved`, merging as its
  sender on its approvals, as the last approval would have; refused there, it is sent back
  whole, as then. The reason the administrator gives is checked as for any merge without
  approval but not recorded, since nothing is passed over.
- **Two merges at once.** That recovery may meet a merge still running. `runWorkspaceMerge`
  (`packages/content/src/workspace-merge-run.ts`) now reads each workspace again inside its
  transaction, under the content tree's lock, and blocks one already merged with the existing
  words *This workspace was merged already.*; `mergeApproved` returns quietly when its merge was
  refused because another merged the workspace, rather than sending it back.
- **A workflow changed or removed** (`syncWorkflows`, `packages/data/src/workflow-store.ts`,
  story 674): each page's request is restarted or withdrawn in a transaction under its row's
  lock, read again there. Each workspace part takes its `workspace_request` row first, then the
  part's, and is skipped when either no longer waits. The sync's own transaction, where it has
  one, holds the locks until it commits.
- No migration: the claim is the part's own state change, made under the lock.

### Tests

- `tests/workflows.test.ts`: two end stages with no join; branches of different lengths; a
  split inside a split, with `descendantStages` for a send-back to the inner split.
- `tests/approvals.test.ts`, "a branching workflow's other shapes", on both databases: two end
  stages; different lengths; a split inside a split; a send-back from one branch while the
  other waits, and one to the editor; the join sending back before the split; a branch stage
  needing two approvers; a branch counted for its sender.
- `tests/workspace-requests.test.ts`, "a workspace through a branching workflow's other
  shapes", on both databases: two end stages merge only once both approve; a send-back to the
  editor from one branch while the other waits; a branch counted for its sender, merged by the
  other branch and the join.
- Postgres only, listed in `docs/testing.md`: the two branches of a split approved at once;
  an approval and a send-back at once (`tests/approvals.test.ts`); the last stages of two
  workflows approved at once, and the last approval beside a withdraw
  (`tests/workspace-requests.test.ts`).
- Both databases, `tests/workspace-requests.test.ts`, "a workspace whose every part approved
  but never merged": the state is made directly (every part `approved`, the request waiting);
  withdrawing is refused, and an administrator's merge without approval merges it on its
  approvals. Each holds the row a
  decision locks from a second connection (`tests/support/held-row.ts`), as story 701's test
  does, with `FOR NO KEY UPDATE`: that conflicts with the decisions' `FOR UPDATE` but not with
  the key-share locks their inserts' foreign keys take. Both decisions are started while it is
  held, and the test asserts both come to wait on a lock (`pg_stat_activity`) before either
  finishes, then lets go and checks the outcome.
- **Why each fails without the lock.** Without `lockOpen` nothing in an approval or a
  send-back conflicts with the held row: recording an approval, adding a step and changing a
  step's state touch `approval_history` and `approval_step`, whose foreign keys take only a
  key share on the request. Both decisions therefore finish while the row is held, and "both
  wait" fails, deterministically rather than by timing. The workspace test also asserts that
  no approval is recorded while the workspace request is held, which the old code did at
  once, since it took no lock on that row before its merge. In the withdraw test the old code
  answers both with 200 (the approval merging, the withdraw finishing it after), where the test
  asks for one 200 and one refusal, and one ending in the request's history. Postgres runs in CI alone, so
  these are still to run there: the story closes once CI on `main` has run them.
- The SQLite suite: 7813 pass, 30 skip, 0 fail. The Postgres tests are still to run in CI.
