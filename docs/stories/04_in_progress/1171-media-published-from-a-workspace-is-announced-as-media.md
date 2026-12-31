# 1171 — Media published from a workspace is announced as media

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1165

## Story

As a developer whose code listens for changes of media, I want to hear of media published from a workspace, so that what I keep elsewhere stays in step.

## Context

Found 2026-12-31 while building `1165`. Media changed by a publish is announced to webhooks and to the site's own handlers as a page: `Crombolo.ContentSaved` with a media type's alias, where a direct change says it is media. Seen in `content_event` right after a publish, for new and changed media; moved and deleted go the same way by the code. `saidOf` (`packages/server/src/content-events.ts`) asks `webhookFor` for every kind.

Whoever listens for media hears nothing of it. Since `1114` the back office changes media only through a workspace, so that is all of it.

## Plan

1. `saidOf` answers by the item's own kind: media by media's events, Library items by theirs, for each thing a publish does: made, changed, moved, deleted, brought back.
2. What a direct change says is what a publish says: the same event, name and fields. A test compares the two for each kind and each thing done.
3. An undo and an import go the same way: try both.
4. `886` adds events that are missing altogether; this adds none.

*Upgrading* in the release notes: a handler for pages that had been hearing of media stops hearing of it.

## Acceptance criteria

- [ ] For pages, media and Library items, a publish announces what a direct change does, for webhooks and for the site's own handlers.
- [ ] No event is announced twice, and none for a page where media changed.
- [ ] No new `crombolo` command and no operation added.
- [ ] Tested on SQLite and Postgres. Release notes.
