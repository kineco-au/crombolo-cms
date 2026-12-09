# 557 — A locked site throws away a staged workspace

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** S
**Depends on:** 543

## Story

As a host that stages a change on a locked site to be looked at before it is merged, I want to
throw that staged workspace away when the change isn't going ahead, so that a locked site holds
only the staged changes still waiting, not every one ever tried.

## Context

A locked site (`CROMBOLO_CONTENT=locked`) takes its content only by a change: the change is
staged into a workspace there (`PUT <plugin>/api/changes?stage=true`), looked at, and merged.
Story 543 classed every write; the workspace routes are classed by `any(':key', 'content', …)`
in `workspaces.ts`, so `DELETE <plugin>/api/workspaces/{key}` is a content write and a locked
site refuses it ("This site takes its content by change").

Throwing away a staged workspace changes no content: it drops a change that was never merged.
But it is refused, so each change staged and then not taken (checked and withdrawn, or
failing after staging) stays open on the locked site for good, beside the ones that follow.

Found on 0.97.0: a host withdrawing a staged change, and cleaning up after one that failed,
gets the lock's refusal, and the locked site lists every staged workspace ever opened.

## Acceptance criteria

- [x] On a locked site, deleting a workspace that holds only a staged change (opened by
      staging, never merged, never opened to work in) is allowed for its owner or an
      administrator, as on an unlocked site.
- [x] Deleting any other workspace on a locked site is refused as before.
- [x] The lock's classification test covers both.

## Decided in planning

- **A plain delete, not a wider Send back.** Send back (458) stays as it is: it needs Pull and
  the site the change came from to take it back, so it can't clear a change withdrawn there or
  one that failed after staging.
- On a locked site, `DELETE <plugin>/api/workspaces/{key}` is let through only for an open
  workspace opened by staging and still only looked at (`stagedChanges` set, `stagedReadOnly`),
  for its owner (the person or CI client that staged it) or an administrator, as on an
  unlocked site. It sends nothing anywhere. Every other write on that route, and any other
  workspace's delete, is refused in the lock's words.
- The route's lock is decided per request rather than by its one class (`any(':key',
  'content', …)`); the lock's test covers both cases.

## Built

- `workspaces.ts`: `DELETE :key` is its own route, classed `allowed`; on a locked site it
  answers the lock's refusal unless the workspace is `onlyStaged` (open, holding staged
  changes, still only looked at). Owner or administrator, as before.
- Tests: `tests/locked-writes.test.ts` (`onlyStaged`), `tests/content-locked.test.ts` (a staged
  workspace thrown away on a locked site, staged again, and refused once opened to work in).
