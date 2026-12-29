# 987 — A user group arrives with the places it works in

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an administrator, I want a group I move to another site to reach the same places, so that its people don’t sign in to nothing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A group with all of the pages or media has no start page to name, so the file says none, and it is read as *no access* (`exportPeople` in `packages/transfer/src/people-apply.ts`). Where it starts in the Library isn’t carried at all. A start page this site lacks becomes none too. Nothing says so. `393` wants a group to do what it could before, no more and
no less.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A group arrives with all, one place or none for pages, media and the Library, as it had.
- [x] A start page this site lacks gives no access, and is named by the check.
- [x] A file from an earlier release, which can’t tell all from none, gives none and says so.
- [x] Nobody gives a group more by importing it than they could by editing it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/bundle-user-groups.test.ts`, "the places a group starts from", on SQLite and Postgres. The behaviour is in [content transfer](../../content-transfer.md), "People".

What the tests showed, failing first: a group with all of the pages and media arrived with none; no place in the Library arrived, and one with the Library section was given all of it, more than it had; a start page the site
lacks became none unsaid. A key that is a page on the other site was also taken as its media folder.

- **The file** (`BundleUserGroup`, `packages/transfer/src/people.ts`) gains `allDocuments`, `allMedia`, `allElements` and `elementStartNodeKey`. An earlier release ignores them, and gives none as it did.
- **The check** (`plannedGroup`, `packages/transfer/src/people-apply.ts`) settles each place against this site, by the kind of item its key is here, and names what gives none: `missing-start`, and `start-untold` for a file of an earlier release.
- **As it had it.** `startsAsGiven` (`UserGroupRepository.save`) keeps a group with the Library section and no folder from being given all of the Library, which is for one made here.
- **No more than by editing.** Only an administrator may import a users file (`485`), who may give any group anything, and a group already here keeps its own places.
- **No migration.**
