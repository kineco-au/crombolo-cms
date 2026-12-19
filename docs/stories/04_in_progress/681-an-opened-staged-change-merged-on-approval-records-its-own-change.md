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

- [ ] A staged change opened to work in, edited, sent and approved merges as a workspace: the
      change recorded is its own, with the approvals `664` keeps, and the staged change it came
      from is recorded as applied, so it is not applied again.
- [ ] A staged change applied as it came is recorded as today.
- [ ] Tests on both databases: the opened-and-sent case fails before the fix.
- [ ] Release notes.
