# 1069 — An import isn't refused for a type saved beside it

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1046

## Story

As an editor, I want an import or a replacement of the site to go through though a colleague saves a type at the same moment, so that I am not told to try again for something I had no part in.

## Context

Read in the code while an undo's own fault of this kind was mended under `1046`, 2026-12-29. Not tried.

An undo copied the version of the site's types without holding it, so on Postgres one saved before the undo's first write got the undo refused. `heldSchemaState` now holds it. An import (`packages/transfer/src/import.ts`) and a replacement (`packages/server/src/site-replace.ts`) copy it the same way and still don't hold it.

## Acceptance criteria

- [x] A test shows each fault first, committed failing: `tests/types-beside-others.test.ts`, with one each in `tests/members-file.test.ts`, `tests/extension-root.test.ts` and `tests/site-replace.test.ts`.
- [x] Tried first on Postgres, with the timing forced as in `tests/own-types-noted.test.ts`, for an import and for a replacement. A replacement was never refused: below.
- [x] Both go through, and the type saved meanwhile is saved after them.
- [x] Every other place that copies the version inside a change of its own was looked at, and is mended or said here to need nothing. Below.
- [x] No two of them can wait for each other for ever: the order in which they take what they hold is the same everywhere, and is said in the docs (`docs/architecture.md`, “The order they are taken in”).
- [x] No operation is added, so nothing joins the pairs and sequences of 938, and no command is needed.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## What the failing tests showed

2026-12-30, on Postgres, a type saved just after the version was copied:

- **An import**, one only tried out for what `--publish` would refuse, **a members file** and **the placing of an extension's root page** were refused with “This server is at schema 1.0.0+0 but the database is at 2.0.0+0”.
- **A replacement and an install** go through as they are: they hold the types throughout, so a type can't be saved in the middle.
- **An upgrade beside a sync** waited for each other, on both databases, until one gave up after 15 seconds: “Someone else is changing this content right now”. The upgrade held the pages and waited for the types, and the sync the other way round.

## Implementation

`heldSchemaState` (`1046`) holds the version until the change is through. Each place that copies it in a change of its own:

| Place | |
| --- | --- |
| `applyBundle` (`packages/transfer/src/import.ts`) | Mended, for an import and for one only tried out |
| `placeExtensionRoot` (`extension-root.ts`) | Mended: placed on its own, it holds only the pages |
| `importMembers` (`members-file.ts`) | Mended: it copied it before its change began |
| `importUsers` (`users-file.ts`) | Copied it the same way, so holds it too. Never refused: saving a user doesn't look at the version |
| `revertRun`, an undo (`revert.ts`, `changes-api.ts`), and so `placesBack` (`change-undo.ts`) | Mended by `1046` |
| `pruneSite` (`site-replace.ts`) | Nothing needed: only a replacement calls it, holding the types |
| `applyOf` (`workspace-schema.ts`), `giveSchemaFiles` (`site-schema.ts`), a type's save (`content-types.ts`) | Nothing needed: they hold the types |
| `content-events.ts` | Nothing needed: it only reads the page |

**The order.** A run of the tests that noted what was taken while what was held found two places out of order. An upgrade took the pages before the types. An install that carries types, and the trial of undoing one, held the pages when the types they take in asked for the media. Both now follow the order. An upgrade now holds the types as well, an install the media where its types write them again, and a members file the members from its start.

**Not in a change of its own.** An import of media files (`createMediaImport`, `media-transfer.ts`) copies the version once for many changes, one a file. It can't hold it so long, and wasn't changed.
