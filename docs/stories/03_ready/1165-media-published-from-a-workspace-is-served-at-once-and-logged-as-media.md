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

- [ ] A renamed, replaced, moved, deleted and new media item is served as published at once, by the server that published.
- [ ] The audit log has media as media and Library items as Library items, and a page's history route answers nothing for either.
- [ ] No new `crombolo` command and no operation added.
- [ ] Tested on SQLite and Postgres. Release notes.
