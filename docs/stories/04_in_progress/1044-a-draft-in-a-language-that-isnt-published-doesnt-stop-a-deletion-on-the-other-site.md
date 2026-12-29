# 1044 — A draft in a language that isn’t published doesn’t stop a deletion on the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As a publisher, I want a page I delete to be deleted on every site that takes my changes, so that the public can’t go on reading it.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with SQLite and two sites, the second changed by nothing else. Not yet reproduced here.

**Steps,** each workspace published on the first site and carried:

1. A page is published in two languages, on both sites.
2. A workspace unpublishes the second language.
3. Another sets a text field in that language. The first site holds the value, not published. The second gets none, and nobody is told.
4. A third does only `DELETE /document/{id}`, published with `page-deleted`. The second site answers a conflict, *was changed here since, so it is not deleted*, and keeps the page, public.

A Library item is the same. Setting the first language’s field works, and so does unpublishing every language first.

It isn’t `1040`: the deleting workspace never touched the page, and what differs is Main’s own draft. **Chosen:** the draft is carried, as `986` carries a restored page’s edits, and what an earlier release left out isn’t counted as a change made here.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] A value set in a language that isn’t published arrives on the second site, not published, for pages, media with languages and Library items.
- [x] The page is then deleted there with nothing more asked. So is one whose draft an earlier release left out.
- [x] A draft somebody wrote on the second site is still a conflict, named.
- [x] Each thing a carry leaves out is named where it arrives.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **A value in a language that isn't published** was left out with a note, as the export only looked at whether the item was live. `liveOn` in `packages/server/src/change-transfer.ts` now goes by language: a value of a language live on neither site is taken as a draft, and only what is live here and wasn't there is left.
- **What is left is named** where it arrives, in `notes`.
- **A draft an earlier release left out** no longer stops the deletion (`leftBehind`): the site holds the change the deletion was made on top of, and what last wrote the item here was a change from another site. A draft written here since is a conflict, named.

**A limit:** where several changes were applied in one go by the earlier release, the site can't tell which wrote the item, so the deletion is still a conflict. Deleting the page there by hand settles it.
