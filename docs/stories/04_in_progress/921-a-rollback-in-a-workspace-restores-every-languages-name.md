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

- [x] Tests show each first.
- [x] In a workspace, rolling back a page or a Library item to a version saved in one language restores the name each other language had then. *What rolls
      back* lists the same. One language alone, or chosen fields, restore only what they name. A language the version had no name in is left as it is.
- [x] Someone limited to some languages is held to them for the names this now restores, as for any rollback.
- [x] A media version from before its type varied by language doesn't say today's names. The checks before restoring one answer as they did.
- [x] No migration and no new command: `crombolo content rollback`, for a page and a Library item, and `crombolo media rollback` tried here and with `--profile`.
      Tests on SQLite and Postgres, docs, release notes.

## Implementation

- `#namesAtVersion` (`packages/data/src/repositories/documents.ts`), which a rollback restores names from, gives each language a version does not name
  the newest name from before it, by the reading `917` made (`#namesBeforeVersion`): for a workspace's own version, in the workspace or in Main as it
  began. It is one rule for Main and a workspace now. A name Main has given since is not one the version had.
- *What rolls back*, the languages a person is held to, and one language or chosen fields follow from the same plan, so none needed a change of its own.
  Someone limited to Danish is refused a whole rollback that renames English, and can restore Danish alone.
- `atVersion` reads every kind of item alike (`#variantsAt`), so a media version naming no language says its one name in the default language, in
  *Compare versions* and in a change sent to another site too. Media names every language it is in, so nothing is looked for before a version.
- The checks before media is restored (`restoring`, `packages/content/src/media-operations.ts`) have a reading of their own for such a version: the names
  the item has now, which the restore leaves as they are. A language the item is not in is refused as before.
- **From the command line:** `content rollback --workspace` is for a site's own folder; with `--profile` it is refused, as before, and a rollback is
  Main's, which is tried there for a page and a Library item. The command line's own saves in a workspace keep every name already, so its test takes one away
  as a save over the API leaves it. `media rollback` by `tests/media-history-cli.test.ts`, in both places.
- No migration, no new command. `tests/rollback-names.test.ts` and `tests/rollback-names-cli.test.ts`, on SQLite and Postgres.
