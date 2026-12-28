# 985 — A replace, and its undo, leave the site as they say

**Epic:** K — Moving content · **Priority:** should · **Size:** M · **Release:** 0.117.0
**Depends on:** 836, 957

## Story

As someone who replaces a site from a file, I want the result to be the file and its undo to be what was there, so that I can trust both.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- A page in the file whose parent isn’t is binned with it, taken out again, and binned by the undo, though it was live before (`packages/server/src/site-replace.ts`, `packages/transfer/src/revert.ts`). With *replace all* it is deleted and made again, so its history goes. To be shown by a test before it is fixed.
- Two media or Library items of one name are allowed, and stop a replace, even if one is about to go (`check.ts`). `739` says that a replace keeps names as the file has them.
- A language the file lacks stays live with its values emptied. `836` is next to it.
- Values about to be cleared are checked for faults. Library and blueprint folders the file lacks stay, uncounted.
- Undoing an import puts back the whole dictionary, so words translated since go without a question.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A page kept by the file is never binned or deleted on the way, and is as it was after the undo, history included.
- [ ] Items of one name don’t stop a replace.
- [ ] What the file lacks is gone or named: languages, folders and all.
- [ ] An undo that would lose words changed since says which, and asks.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
