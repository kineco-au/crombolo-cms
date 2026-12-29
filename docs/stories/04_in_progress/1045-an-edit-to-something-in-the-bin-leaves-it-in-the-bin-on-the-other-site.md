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

- [x] A test shows each fault first, committed failing.
- [x] An edit to media in the bin, its name, fields, file or languages, is carried and leaves it in the bin, for one published in a workspace and one made in Main.
- [x] The same for pages and Library items, and for what is in the bin because something above it is.
- [x] Something a change restores still comes out of the bin on the second site, with its edits (`411`, `986`).
- [x] Something only the second site has in its bin is taken out by an edit carried to it, as `430` decided.
- [x] The test of `1043` that carries every two operations also tries an operation on what another workspace has put in the bin.
- [x] The release notes say how to find what came back this way, and the check of a site against another names it.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **`binned`** on each item of a change says that it was in the recycle bin where the change was made, by itself or in something else, once the change was done. `binnedAfter` works that out from what was moved to the bin and restored since, so a change exported later says the same.
- **Staging** leaves such an item in the bin where this site has it there too, edits it there, and says so. An item only this site has in its bin is taken out, as `430` decided. `restored` wins over `binned`.
- **No mark**, from an earlier release, is treated as before. An older site ignores the mark.
- An item deleted by itself out of what is in the bin goes as a deletion.

**Made in Main:** only a page's edit saved in Main is a change of its own, and it is carried so. Media and Library items saved in Main are recorded in no change (`docs/changes.md`, "Direct edits"), so there is none to carry.

Edits since a time and a whole site hold nothing that is in the bin (story `986`), so neither carries such an edit.
