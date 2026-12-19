# 681 — An opened staged change, merged on approval, records the change it became

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S
**Depends on:** 664

## Story

As someone tracing where a change in Main came from, I want a staged change that was opened to work
in, then sent for approval and merged, to be recorded as the change it became, so that the history
does not claim it arrived exactly as it was staged.

## Context

Found while building story `664`. A staged change opened to work in (story `458`) becomes an
ordinary workspace, and one a workflow covers is sent for approval. While it waits, the workspace
reads as `stagedReadOnly` (that is how `664` makes a sent workspace read only), and the merge on the
last approval may then take the path a staged change applied as it came takes, recording the
original staged change's key (`workspaces.ts` near the staged merge, `change-transfer.ts` near
`mergeStaged`) instead of a change of its own.

## Decisions

Taken 2026-12-19, planning this story: `664`'s approved merge passes the staged changes it holds as
applied, as the merge route does (story `383`), and the two places that choose a change's key from
a staged workspace read the staged change's own flag, not the one a waiting request raises.

## Acceptance criteria

- [x] A staged change opened to work in, edited, sent and approved merges as a workspace: the
      change recorded is its own, with the approvals `664` keeps, and the staged change it came
      from is recorded as applied, so it is not applied again.
- [x] A staged change applied as it came is recorded as today.
- [x] Tests on both databases: the opened-and-sent case fails before the fix.
- [x] Release notes.

## Implementation notes

- **The approved merge** (`checkedMerge`, `packages/server/src/workspaces.ts`) passes
  `appliedChanges: appliedWith(one.stagedChanges ?? [])`, as the merge route does, to the
  rehearsal and the merge alike; the merge records them in `applied_change` (story `383`), one
  already held left. No `changeKey`, so it merges under the workspace's own key.
- **`Workspace.stagedAsCame`** (`packages/data/src/repositories/workspaces.ts`): the staged
  change's own read-only flag, which a waiting request does not raise (`stagedReadOnly` still
  folds `sent` in for every read-only guard). Read where a staged workspace's provenance matters,
  not whether it may be written:
  - the merge route's and `mergeStaged`'s choice of the staged change's key (`workspaces.ts`,
    `change-transfer.ts`);
  - remote staging `into=` a workspace (`remote-changes.ts`), which took a waiting opened one for
    a locked staged change and staged into it (found by the test: 200 before, 404 now);
  - story `598`'s `decidedElsewhere` (`node-operations.ts`), whether a staged change's workflows
    were passed where it was made and it is unopened here.
- **Tests** (`tests/change-transfer.test.ts`, both dialects through `siteBeside`): *an opened
  staged change merged on approval* stages a change, opens it, edits, sends it through a workflow
  and approves it, asserting the change's key is the workspace's, its approvals, the staged
  change held, staging into it while it waits refused and applying it again skipped. Before the
  fix it failed on the held check (`[]`) and on staging into it (200). *A staged change is looked
  at in a workspace nobody edits* now also asserts the change recorded is the staged change's key.
