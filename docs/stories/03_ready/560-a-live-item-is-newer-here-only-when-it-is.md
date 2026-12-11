# 560 — A live item is "Newer here" only when it is

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 546

## Story

As an editor reading the live site's pages from the working copy, I want an item marked
"Newer here" only when this side holds something the live site doesn't, so that the mark
tells me which pages are waiting to go live, rather than marking nearly every page.

## Context

Seen on 0.97.1 (Postgres), a working copy and a live site that takes its content by change
(`CROMBOLO_CONTENT=locked`), after several staged releases, each carrying more than one change:

- `GET <plugin>/api/live/content` lists 21 items. Every one is `here.mark: 'newer-here'`.
- Nothing is waiting: the working copy has no change the live site lacks, and its open
  workspaces hold nothing.
- On the live side, every item's `change` is the same key: the last change of the most recent
  staged release, including for items that change never touched.
- Each item's `here.change` names an older change made here that touched it (a merged
  workspace's), which the live site's change includes.

`hereMark` (`live-published.ts`) returns `newer-here` whenever the live change is held here and
differs from the newest change here that touched the item. It doesn't ask which came first.
So once the live site records a later change for an item than the last one here that touched
it, the item shows as newer here, although the live site holds everything this side does.

Two parts may be at fault, and the fix may need either or both:

1. The live site records, for every item a staged release carries, the release's last change
   rather than the change that last touched that item.
2. `hereMark` treats any held change that isn't this side's newest for the item as "newer
   here", without ordering the two.

## Acceptance criteria

- [x] An item whose newest change here is the live change, or is included in it (applied at
      or before it, in this side's order), is `same`, unless a workspace the person may see
      holds a newer version.
- [x] An item changed here after the live change is `newer-here`, naming that change.
- [x] The change the live site gives for an item is the one that last touched it, also when
      a staged release carries several changes; or `hereMark` doesn't depend on it.
- [x] A test stages two changes touching different items, applies them on a locked site in
      one release, and finds both items `same` from the working copy, on both dialects.

## Decided in planning

- **`hereMark` orders the two changes on this side, and no longer trusts which change the live
  site names per item.** The live site names the change of the run that last touched an item;
  a staged release merged as one run names its last change for every item it carried (part 1).
  Rather than re-attribute items on the live site, this side looks up when it took the live
  site's change (made here: its run; applied here: its `applied_change`) and when it took its
  own newest change for the item (`latestForPages`). The newest here at or before the live
  change → `same` (or `newer-here` with a workspace, as now); after it → `newer-here`, naming
  it. A live change unknown here stays `changed-there`.
- `ChangeRepository.held` gains the moment each held change was taken here (a map, not a set),
  so the batch still costs one read of each kind.
- Test as the story asks (two changes, one release, both items `same`), plus pure tests of
  `hereMark` for before, at and after.

## Built

- Found while building: on a locked live site, merging a staged workspace holding several
  changes records one run with a key of its own, which the working copy never held (items
  showed `changed-there`), and its included changes in `applied_change`.
- `ChangeRepository.latestForPages` gives the run's other changes as `includes`; the live
  side's published items pass them on (`change.includes`, `remote-protocol.md`).
- `ChangeRepository.takenAt` gives when this site took each change it holds. `hereMark`
  counts the item `same` when the newest change here is the live one or among its
  `includes`, or was taken no later than the latest of them this site holds.
- Tests: `tests/live-published.test.ts` (before, at, after, included), and
  `tests/live-published-sites.test.ts` (two changes staged into one workspace on a locked
  live site and merged; both `same`; one changed again here `newer-here`).
