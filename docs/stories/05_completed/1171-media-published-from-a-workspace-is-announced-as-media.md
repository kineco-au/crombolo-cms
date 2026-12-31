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

- [x] For pages, media and Library items, a publish announces what a direct change does, for webhooks and for the site's own handlers.
- [x] No event is announced twice, and none for a page where media changed.
- [x] No new `crombolo` command and no operation added.
- [x] Tested on SQLite and Postgres. Release notes.

## Implementation

The failing test, `tests/media-announced-as-media.test.ts`, showed `Crombolo.ContentSaved` for a new media item, and `Crombolo.ContentSaved` and `Crombolo.ContentPublish` for a new Library item, and the same after an undo in a workspace.

- `saidOf` in `packages/server/src/content-events.ts` takes the kind that `1165` gave each event of a publish. For media and Library items it says what their own sinks say: `mediaAnnounced` and `elementAnnounced`, which both now use, so the two can't differ. A Library item's event names the published pages that show it, as a direct change's does.
- **For each thing a publish does,** made, changed, moved, to the bin, deleted and taken down, the test compares the event, its name and its fields with what the kind's own sink writes for the same item. A site handler listens for all of them and hears each item under its own kind only.
- **An undo** held in a workspace goes the same way, and is tried. An undo straight in Main is announced nowhere, for pages either, and so is an import: neither passes this code, and `886` has the events that are missing. An import into a workspace is a publish.
- A Library item can't be moved between folders and compared here: a publish says it as `Crombolo.ElementMoved`, by the same code.
- No operation changed, so nothing joins the pairs or the sequences.
