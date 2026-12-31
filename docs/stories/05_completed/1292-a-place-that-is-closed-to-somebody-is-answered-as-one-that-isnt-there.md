# 1292 — A place that is closed to somebody, or of another kind, is answered as one that isn't there

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who runs a site where not every page and media item is every editor's to open, I want making, copying or restoring something to a place that somebody may not open to be answered as for an id of nothing, so that nobody learns by it what is there or what it is called.

## Context

Found while the recycle bin's routes were walked for `1154`. Moving a page has refused both alike since `988`; other ways that take the id of a place did not:

- Restoring a page to a page closed to the person was refused with 403, and to an id of nothing with 400.
- Making or restoring a media item with a page's id as the place, and making or copying a page with a media item's id, was refused with the name of what was there: `"Folder" isn't allowed under "Closed page".` It was said to somebody who may not open it, whether by *Read* or *Media* refused or by a start folder elsewhere.
- Making, copying, moving or restoring a page into a page that the person may make pages in and not open named that page, where its type doesn't allow the other beneath it.

The person needs the item's id, and the right to create or restore. Nothing but the name, or that a page of the id exists, could be learnt, and nothing changed by it. The naming is since 0.27.0, and the 403 since 0.117.0 (`989`), both by reading the code; restoring, making and copying were seen to do it on 0.117.1 by a run.

## Acceptance criteria

- [x] Restoring a page or a media item, from the back office or by the remote protocol (`crombolo recycle-bin restore --to`), to a page closed to the person, or to an item of another kind, is answered as to an id of nothing (`tests/recycle-bin-closed.test.ts`)
- [x] So is making or copying a page, and making a media item, for a person refused the page, one who starts elsewhere and one without *Media* (`tests/places-not-named.test.ts`)
- [x] Somebody who may make pages in a page and not open it is refused without its name
- [x] Somebody who may open the place is still told why the item can't go there
- [x] The same tests pass on Postgres

## Implementation

- **Test first.** Both files failed before the mend: the two answers side by side were 403 and 400, or the name against "The parent could not be found."
- **Where an item may go** (`placement` in `packages/content/src/operations.ts` and `media-operations.ts`) is asked only of a place that is a page, for a page, or a media item, for a media item, that the site or this workspace has. Any other is left to be answered as not there. A page that the person may not open is refused as closed, without the words that name it. Somebody who may make pages in it can still tell that it is there, by making one that is allowed; that is by design, as *Create* is theirs. It is asked there and not in `placementRefusals`, whose other callers, publishing a workspace and an import, name places already found and of the right kind.
- **Restoring** answers a target that isn't there with 403 to anybody who isn't given the whole tree, and 400 to somebody who is, as the back office's routes do since `988`: `givenWhole` is in `packages/content/src/policy.ts` now, and both use it.
- **What had nothing to mend:** moving, to a place of another kind or of nothing (404 for both); checking a media item; restoring to where an item was, which takes no id; the Library, whose items and folders were answered alike. A Library copy and a blueprint have no such rule on what goes where. `crombolo content` and `crombolo library` find a place by its path or key among what the person may open. Run in the site's own folder, a command acts with every right and is told the name.
- **Pairs and sequences** (`938`) don't apply: nothing that is written is changed, only what is said of a refusal.
