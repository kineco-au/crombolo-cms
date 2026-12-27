# 921 — A rollback in a workspace restores every language's name (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 917

## Story

As an editor going back to an earlier version in a workspace, I want every language to have the name it had then, so that the item is as that version shows it.

## Context

Found while building `917`, 2026-12-27.

A save in one language in a workspace keeps that language's name alone with its version. `917` made such a version say every name it had, but rolling back
to it still restores only the one it keeps: a page renamed in English since keeps the newer English name. `899` put this right for versions in Main
(`#namesAtVersion`, `packages/data/src/repositories/documents.ts`), and left a workspace's own.

A media version from before its type varied by language still says today's names, where a page's or a Library item's says its own: `917` left it, because
the checks before a media item is restored (`581`, `restoring` in `packages/content/src/media-operations.ts`) read those names.

## Acceptance criteria

- [ ] Tests show each first.
- [ ] In a workspace, rolling back a page or a Library item to a version saved in one language restores the name each other language had then. *What rolls
      back* lists the same. One language alone, or chosen fields, restore only what they name. A language the version had no name in is left as it is.
- [ ] Someone limited to some languages is held to them for the names this now restores, as for any rollback.
- [ ] A media version from before its type varied by language doesn't say today's names. The checks before restoring one answer as they did.
- [ ] No migration and no new command: `crombolo content rollback`, for a page and a Library item, and `crombolo media rollback` tried here and with `--profile`.
      Tests on SQLite and Postgres, docs, release notes.
