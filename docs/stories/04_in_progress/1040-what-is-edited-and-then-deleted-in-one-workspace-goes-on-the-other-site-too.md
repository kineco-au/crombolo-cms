# 1040 — What is edited and then deleted in one workspace goes on the other site too

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As somebody who takes one site’s changes on another, I want a deletion carried whatever was done before it, so that both sites hold the same.

## Context

Reported by people who host Crombolo, 2026-12-29, on 0.116.0 with SQLite, found by random days of changes played on two sites. Not yet reproduced here.

A media folder both sites have is renamed in a workspace of the first (`PUT /media/{id}`) and then deleted outright there (`DELETE /media/{id}`). Published, it is gone from the first. Staging that change on the second answers a conflict, *was changed here since, so it is not deleted*, though nothing there had changed it, and it stays for good. A Library item with a field set and a new name is the same. Deleted with no edit, or edited and moved to the recycle bin, it is carried. A page was not tried.

By their reading, not proven: the change keeps the item as the workspace last had it as its `before`, and not as Main had it. `stagePage` in `packages/server/src/change-transfer.ts` compares that with what the second site holds. If so, undoing the publish may bring the item back with the workspace’s edits too.

**Steps,** as they were played. Each workspace is published on the first site, then carried, and nothing else changes the second:

- **Media:** w1 makes a text file as media. w2 renames it, then `DELETE /media/{id}`, and is published with `page-deleted`.
- **Library:** w1 makes an item of a type without languages. w2 sets its date field and renames it, then `DELETE /element/{id}`, and is published with `page-deleted`.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Edited, moved, taken down or given a rule in a workspace and then deleted there, a page, media item, folder and Library item is deleted on the other site, with nothing asked that a deletion alone doesn’t ask.
- [x] The change’s `before` is what Main had, and undoing the publish brings back that.
- [x] Changed on the second site since, it is still a conflict.
- [x] Every pair of operations in a workspace that ends in a deletion is carried to a second site, which ends the same.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **A published change** already kept one row for an item edited and deleted (story `1011`), so its `before` is what Main had, and an undo brings that back. The tests hold it to that.
- **An open workspace** sent both the edit and the deletion, and the second was then a conflict with the first. `exportWorkspace` in `packages/server/src/change-transfer.ts` sends the deletion alone.
- **Media and Library items deleted in an open workspace weren't sent at all:** what waits was looked up among pages only. It is now looked up by what the item is.
- Folders of media are tested as media. The Library's folders are changed in Main only, so no workspace's change deletes one.
