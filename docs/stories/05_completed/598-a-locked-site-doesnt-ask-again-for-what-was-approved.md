# 598 — A locked site doesn't ask again for what was approved where it was made

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 388, 423, 593

## Story

As a host that makes content on one site and serves it from another, I want an approval made
where content is made to be enough, so that an approved page goes live on the serving site
though that site has the same workflow.

## Context

Workflows travel in changes, so a serving site (`CROMBOLO_CONTENT=locked`) soon has the same
ones as the site its content is made on. A merge there of an approval's change (`593`) meets
that copy: the merge answers `ok` with the page in `forApproval`, leaves it a draft, and
sends a request on a site where nobody works. The same holds for a take-down and for an
approval's times.

Reproduced on 0.100.0 with two sites. Story 593's tests use a second site with no workflow,
so they don't meet it.

## Decisions

Taken 2026-12-15: a locked site trusts a change only for the pages a workflow covered where it
was made, and only when the change took effect there. Two wider versions were dropped: leaving
the check out for every merge there published a covered page from a workspace sent before it
was merged, and trusting every change that took effect published a page from a site with no
workflow for it, which story `423` has the locked site ask about.

`exportChange` (`packages/server/src/change-transfer.ts`) writes the pages as `covered`;
`decidedElsewhere` (`packages/server/src/node-operations.ts`) reads them at the merge.

## Acceptance criteria

- [x] With content locked and the same workflow on both sites, an approval's change publishes
      the page there, and sends no request
- [x] The same for an approved take-down and a timed approval
- [x] With content locked, a workspace sent before it was merged still waits for approval
- [x] With content locked, a page no workflow covers where it was made still waits, and so does
      a change opened there to edit
- [x] On a site that isn't locked, a merge of a covered page still waits for approval
- [x] docs/workflows.md and docs/changes.md say so
