# 1045 — An edit to something in the bin leaves it in the bin on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want what I delete to stay deleted on every site that takes my changes, so that the public can’t see it again.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with SQLite and two sites, the second changed by nothing else. Reduced by them to its smallest case. Not yet reproduced here.

Media in the recycle bin comes out of it on the second site, live, when an edit to it is carried there.

**Steps:** a media item is on both sites, and two workspaces are open. The second renames it or replaces its file. The first does `PUT /media/{id}/move-to-recycle-bin`, is published with `page-deleted`, and is carried: it is in both bins. The second is published, accepting `in-recycle-bin`, and carried. On the first site it is still in the bin, with its new name. On the second it is out of the bin and live, with the new name. Nothing is refused and no finding says it.

Pages and Library items done the same way stay in the bin on both.

**Likely cause, read and not yet traced:** `stagePage` in `change-transfer.ts` moves whatever is in this site’s bin out of it for any change that updates it, without asking whether the change restored it (`page.restored`). Pages and Library items turned out to do the same, but come out as drafts.

The fault is an item in the bin on **both** sites: the change has to say that it was in the bin where it was made, so both sites need the fix. One that only the second site has in its bin comes out, as `430` chose.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] An edit to media in the bin, its name, fields, file or languages, is carried and leaves it in the bin, for one published in a workspace and one made in Main.
- [ ] The same for pages and Library items, and for what is in the bin because something above it is.
- [ ] Something a change restores still comes out of the bin on the second site, with its edits (`411`, `986`).
- [ ] Something only the second site has in its bin is taken out by an edit carried to it, as `430` decided.
- [ ] The test of `1043` that carries every two operations also tries an operation on what another workspace has put in the bin.
- [ ] The release notes say how to find what came back this way, and the check of a site against another names it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
