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

- [x] A test shows each fault first, committed failing.
- [x] A page kept by the file is never binned or deleted on the way, and is as it was after the undo, history included.
- [x] Items of one name don’t stop a replace.
- [x] What the file lacks is gone or named: languages, folders and all.
- [x] An undo that would lose words changed since says which, and asks.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

Each fault was shown by a failing test before it was mended: `tests/replace-as-said.test.ts` and `tests/undo-keeps-words-cli.test.ts`.

- **What the file keeps** (`pruneSite`, `packages/server/src/site-replace.ts`). It is moved out of what goes before that is recycled or deleted, to its parent in the file, or to the top level until the import places it. The run
  records where it stood, and `revertRun` moves it back once what it was in is out of the recycle bin (`movedBack`, `packages/transfer/src/revert.ts`). After `--replace-all` what it was in is gone for good, so it stays, and the undo says so (`place-left`).
- **Names.** `name-collision` isn't raised in a replace.
- **Values about to be cleared** aren't checked, but for those an answer or a workflow keeps (`packages/transfer/src/check.ts`).
- **Folders.** Those of the Library and of blueprints go and are counted. A Library folder goes whole; blueprints and their folders, which have no recycle bin, are kept by the run and made again by its revert. Before, `--replace` counted a blueprint and left it.
- **Dictionary** (`packages/server/src/dictionary-undo.ts`). The run's folder keeps the dictionary as the import, or its last undo, left it. What differs now and isn't as it goes back was changed since: `dictionary-changed-since` names it, and `--resolve dictionary=skip` or `=discard`
  answers it. A hosted site takes only `--force`, which discards. Uninstalling keeps the words.

**What didn't hold:** a language the file lacks. `836` takes it down and names it, from a file of what was live and from one of drafts. A file of drafts made before 0.111.0 doesn't say what was live, and then nothing comes down and `live-not-said` says so, as `836` decided. Tests show both.

**Operations of `938`:** none added, as a replace takes a whole-site file and the pairs work on one item. Undoing an import, which they do try, goes through the same code.
