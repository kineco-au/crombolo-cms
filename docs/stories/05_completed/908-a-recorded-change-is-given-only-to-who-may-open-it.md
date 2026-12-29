# 908 — A recorded change is given only to who may open it

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.116.0
**Depends on:** 902

## Story

As an administrator who limits people to part of the site, I want a change taken from it to keep to that, so that the right to pull is no way past it.

## Context

Found by reading while building `902`, 2026-12-26; none is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. `changes/{id}/bundle` gives a recorded change whole to anyone with *Pull*, wherever its pages are.
2. `changes/since` gives every page edited since a time in the same way.
3. The id of a conflict with a scheduled workspace holds 12 digits of a hash of the other's value, so a guess at a short value can be checked against it by someone not given the value.

## Acceptance criteria

- [x] A test shows each first, or the story says why it isn't one.
- [x] A recorded change is given to who may open all of it, there and in Main; anyone else is refused before anything is read, naming up to five things, as `902` does. The rows of `855` count.
- [x] Changes since a time are given in the same way. Nothing is left out in silence.
- [x] A conflict's id says nothing of a value to someone who is not given it.
- [x] An administrator and a token that may open everything take what they do today, and so does a site on the release before.
- [x] No new command. The docs say so, with tests on SQLite and Postgres and release notes under *Security*.

## Implementation

All three were faults, each shown by a test before it was fixed (`tests/recorded-change-kept-to.test.ts`).

- **A recorded change:** `closedInChange` (`packages/server/src/workspaces.ts`) lists what one holds that someone may not open: each item where it stands in Main now, and where the change found it and left it, from the places and deleted pages it kept. So a page moved into someone's folder, or deleted for good, is not a way to what it was. A page in the bin is judged by where it stood. Tables' rows with people's details they may not see count (855).
- **Changes since a time:** `touchedSince` lists the pages first, `closedAmong` asks for each, and `exportSince` is given that same list, so an edit made in between is not in it.
- Both are asked on the remote protocol and the Management API, before anything of the change is read, and answer as `902` does: 403, with up to five names and a count.
- **A conflict's id** mixes the fingerprint of the value with a key the database keeps (`conflictIds`, `workspace-go-live.ts`), so every server gives the same id. A conflict in a release had the same fault, in a longer id; it is fixed the same way.
- An older site or command line is not affected: the routes and their answers are as they were, and an id is only sent back.
- **What is or was in the recycle bin, mended 2026-12-29.** A page made and binned in one open change keeps no record of where it stood since `1018`, so one of a person's own was refused to them among the edits since a time. It is read from the bin now. The other way, an item taken out of the bin into somebody's folder was given to them wherever it had been before, by both routes. It is judged by what it was binned from, which the change that takes it out now keeps (`packages/data/src/repositories/binned-from.ts`). A move of media or of a Library item out of the bin is no change, so the audit log says that it came out. The tests have both for pages, media and Library items.
