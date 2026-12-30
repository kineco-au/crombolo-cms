# 1022 — An import and its undo leave what was changed since

**Epic:** K — Moving content · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 984, 1016

## Story

As an editor, I want an import, and undoing one, to leave the media I changed since, so that my work isn’t written over.

## Context

Found by the random sequences of `938`, 2026-12-29. Each fault is reproduced, in its fewest steps, by a named test in `tests/support/operation-sequences-kept.ts`, which is on the waiting list and comes off it with the fix. None is traced to its line yet.

A page is refused in each of the first two. Media isn’t.

- **A media import writes over text changed since the last one was undone,** unsaid.
- **Undoing a media import bins what was moved elsewhere since,** unsaid.
- **An import staged in a workspace passes over what is in the bin,** unsaid, for pages, media and Library items.
- **The same package imported twice in a day** with no workspace named goes into the first one’s workspace. Seen once, with no test yet.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Media and Library items are held to the rules pages are, by an import and by its undo, straight to Main and staged.
- [x] An import that finds an item in the bin says so, staged as well as straight to Main.
- [x] An import that joins an earlier one’s workspace says so before it does, or has its own.
- [x] Its tests are off the waiting list of `938`, and pass, and five minutes of `bun run docker:test:sequences` find nothing more of its kind.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Tests: `tests/import-leaves-what-changed.test.ts`, on SQLite and Postgres, beside the named ones in `tests/support/operation-sequences-kept.ts`. The behaviour is in [content transfer](../../content-transfer.md#reverting).

What the tests showed, failing first:

- **A name given since an undone import was written over,** for media, Library items and pages alike. An undone import is forgotten, and with nothing remembered a name is taken.
- **Undoing binned what was moved since,** for media, Library items and folders. A page's move is recorded as a change, so a page was refused already.
- **What is in the bin was named already** by an import into a workspace, since `984`: the sequences read the answer's findings and not its `notes`. They now read both.
- **Two imports in a day** shared a workspace, as the second took the name of the first.

The fix:

- `madeAndUndone` (`packages/transfer/src/places.ts`) finds the items an import made that was undone since, and `checkBundle` asks about a name that differs on one (`local-edit`).
- `movedSince` reads the audit log for a move or a restore after the import ended, and `planRevert` (`packages/transfer/src/revert.ts`) asks about the topmost of what was moved (`moved-since`). `skip` leaves what is in it too.
- `unusedName` (`packages/server/src/import-staging.ts`) gives an import with no workspace named one of its own.
- **No migration.**

**The random sequences,** run again on 2026-12-30 with every story of 0.117.0 merged: five minutes on each database, from seed 995634721 on SQLite and 496316740 on Postgres. Nothing they found has an import in it that isn't of `1082`, which is the undo of an import taken to another site. The two seeds left open here before, 197271926
and 197272106 (a package imported in a workspace while Main imports the same), find nothing on either database now. Its tests are off the waiting list and pass on both.
