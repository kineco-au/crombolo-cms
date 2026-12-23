# 762 — The workspaces list shows the workspace that is open

**Epic:** S — Workspaces and changes · **Priority:** could · **Size:** S · **Release:** 0.110.0
**Depends on:** none

## Story

As someone with many workspaces, I want the list beside a workspace to be at the one I have open, so
that I can see where I am.

## Context

Found fixing a browser test for 0.108.0, 2026-12-23. The list on the Workspaces page shows ten at a
time. A workspace opened by a link, or from an approval, may be on a later page of it: the list stays
at its first page and nothing in it is marked.

## Decisions

The maintainer's, 2026-12-23:

1. **Opened on *Mine*, a workspace that is not the person's own** turns the list to *All* for that
   visit alone. Their choice of *Mine* is kept, and is back the next time they come to Workspaces.

## Plan

- The list moves when a workspace is opened: by its address, a link, Back or Forward, a reload, or as
  it is created. It moves once for each; choosing a row leaves it where it is.
- A search that hides the opened workspace is cleared; one that shows it is kept.
- One the list does not hold yet is shown once it does. One it cannot hold (merged, deleted, not the
  person's to see) leaves the list alone.
- A pure function in `workspace-client.js` answers the filter, search and page that show a workspace,
  in the order the list draws; `workspaces-list.js` uses it when the open workspace changes.

## Acceptance criteria

- [x] Opening a workspace by its address shows the page of the list it is on, with it marked, in *Mine*
      or *All* as it needs; a choice of *Mine* is kept, per decision 1.
- [x] Turning the list's pages, searching or changing the filter leaves the workspace open.
- [x] A search that hides an opened workspace is cleared, and one that shows it is kept.
- [x] No command: it is where a list is.
- [x] Unit tests of the function; a browser test with more workspaces than a page; the release notes.

## Implementation

- `placeOf(key, …)` in `workspace-client.js` answers `{ filter, query, page }` for a workspace, or nothing for Main and
  for one the list does not hold. `listedRows` is the order the list draws, used by both.
- `workspaces-list.js` remembers which workspace it has turned to. A change of the address turns it once; one it does
  not hold yet waits for the list to be read again. A row chosen in the list is marked as turned to, so it stays.
- *All* turned to for someone else's is set in the element alone, and never written to this browser's choice.
- **By default:** another view of the same workspace (its merge, its changes) is not a new opening, and leaves the list.
- Tests: `tests/workspace-backoffice.test.ts`, "where a workspace is in the list"; `tests/browser/workspaces-list.browser.ts`,
  with 22 workspaces of the person's own and one of another's.
