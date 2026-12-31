# 1165 — Media published from a workspace is served at once, and logged as media

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want media I publish from a workspace to be on the site at once and in its own history, so that I can trust what I see after a publish.

## Context

Found 2026-12-31 while building `1126`, confirmed on SQLite. From `1114` on, media is changed only through a workspace in the back office, so both are met every day.

1. **Old media is shown just after a publish.** The server that published goes on with the old name until its next look for changes, a few seconds later. Seen with a rename; tests with a replaced and a deleted file pointed the same way.
2. **It is in the audit log as `Document`.** So the history route of pages answers entries for a media item's id.

## Plan

1. The publish tells its own server's media cache what changed, as a direct change of media does. A test first: a rename, a replaced file, one deleted and one moved, asked for on the line after the publish.
2. The publish writes each item's own kind to the audit log: media and Library items by theirs. Entries already written are left, and read as they are now.

## Acceptance criteria

- [x] A renamed, replaced, moved, deleted and new media item is served as published at once, by the server that published.
- [x] The audit log has media as media and Library items as Library items, and a page's history route answers nothing for either.
- [x] No new `crombolo` command and no operation added.
- [x] Tested on SQLite and Postgres. Release notes.

## Implementation

**Failing first, 2026-12-31** (`tests/published-media-at-once.test.ts`). Right after a publish, a renamed and a replaced item, a file in a moved folder, a deleted file and a file in a deleted folder were all as before. New media was right already, as the cache doesn't remember what it didn't find.

1. **It was more than a wait.** Two things were never said to any server, so its media cache went on with them until something else emptied it:
   - *An item only saved.* The media operations say so for a direct save; the publish writes through the repository, which doesn't. The publish names its media now (`workspace-merge-run.ts`).
   - *What is beneath an item moved or deleted.* The repository named the item and not the path it left. It names both now (`#instructContent`), as the media operations do.
2. **At once.** After the publish, its server reads what was said since it began and applies it (`mediaToldSince` in `schema.ts`), the same as its next poll would. So a release and a scheduled publish do too, on the server that makes them.
3. **The audit log.** An event of a publish says what kind it is of, and `auditEntryFor` writes media as `Media` in category `media` and a Library item as `Element`. Media changed in a workspace was logged as a page as well, before any publish; that is the same function, so it is right too. A page's history answers nothing for either.

No operation and no command added. Nothing changes in what an operation does to the site, so the pairs and sequences are as they were.
