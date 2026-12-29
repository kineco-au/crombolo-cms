# 1043 — A page moved and taken down is taken down on the other site too

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want a page I take down to be down on every site that takes my changes, so that the public can’t go on reading it.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with SQLite and two sites, the second changed by nothing else. Reduced by them to its smallest case. Not yet reproduced here, nor traced.

A page or Library item that is moved and unpublished in one workspace stays public on the second site, which says that the change was applied.

**Steps:** a published page and a published section are on both sites. In one workspace, `PUT /document/{id}/move` into the section and `PUT /document/{id}/unpublish {"cultures": null}`, in either order. Published, the first site is right, and its change says `action: update`, `live: false`, `wasLive: true`. Carried, nothing is refused and nothing found. The second site’s record is *applied* with `items` 0, `pages` 0 and no `pageChanges`. The page is still published there, where it was.

**With a new name too,** the name is lost with the rest.

**These work:** the move alone, the unpublish alone, both in two workspaces, a move with one of two languages unpublished, and an unpublish with a new name.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Moved and taken down in one workspace, with and without a new name, edits, a rule and an order, a page and a Library item are moved and down on the second site, for one language and for all.
- [x] The same for a restore, a move or an order together with any other thing one workspace can do to an item: a test goes through every two operations of `938` on one item in one workspace, carries the change and compares the two sites.
- [x] A change that arrives and does nothing of what it holds is never recorded as applied: it says what it left out.
- [x] The release notes say how to find a page left public this way, and the check of a site against another names it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

A change keeps where an item stood (`places/<key>`) and what became of it, and the two didn't agree when one publish both moved it and took it down: the place was recorded twice, the second time without the liveness before it.
The export then said that the item had been a draft all along, and the other site, which had it live, left it so.

- **Recorded once** (`keepPlace` in `packages/content/src/workspace-merge-run.ts`), with what was live before the publish. `exportChange` in `packages/server/src/change-transfer.ts` also joins the two places of a change published by an earlier release.
- **By language** (`liveOn`): a language the change took down goes down, one it didn't touch stays, and what is live on the second site alone is left and named.
- **A change that does nothing** of what it holds isn't recorded as applied (`didNothing`), and its note says so. One whose result the site has already is still counted.
- **The wide test** is `tests/operation-pairs-carried.test.ts`, with `tests/support/operation-carried.ts` and `operation-carried-bin.ts`: every two operations of `938` on one item in one workspace, carried to an identical site and compared.
  It allows one difference: a change that edits an item and then bins it leaves the other site's bin with the text from before.
