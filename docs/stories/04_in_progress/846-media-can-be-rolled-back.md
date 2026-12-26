# 846 — Media can be rolled back to an earlier file

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** L · **Release:** 0.114.0
**Depends on:** 581

## Story

As an editor who replaced the wrong picture, I want to go back to the one before, so that I need not find the original
and upload it again.

## Context

A replaced file is deleted at once unless something else holds it (`filesNotNeeded`). An item's versions keep its names
and words, so undone, they come back with no file. The back office has no rollback for media.

**Decided** (2026-12-26): the file stays with its version, and media has a history and *Rollback* as pages have. Version
clean-up is off by default, so files stay until it is turned on.

**The design** was approved on 2026-12-26: a *History* tab as pages have, a picture for each version, and a button that says
*Restore*, as pages' does. No screen shows media storage, so what earlier files take is said by the command line alone.

## Acceptance criteria

- [x] The design is approved: a media item's history and its *Restore*.
- [x] Replacing or clearing a file keeps the old one while any version names it. It goes when the last such version is
      cleaned up, or the item is deleted for good.
- [x] The history shows each version's picture, who and when, and which language. Rolling back puts back the file, crops,
      focal point, names and words, for one language or all.
- [x] Undoing a change or an import puts the file back.
- [x] A file replaced before this release is shown as no longer held, and its words can still be put back.
- [x] An earlier file is not served to visitors at its old address, and someone signed in who may open the item can see it.
- [x] One earlier version can be deleted for good, with its file, by someone who may delete the item.
- [x] The command line says how much earlier files take, and version clean-up removes them in batches.
- [x] `crombolo media history`, `media rollback` and the deleting of a version, here and with `--profile`, with `-o json`,
      each run by a test.
- [x] A workspace, a site export and staging carry the current file alone, as now.
- [ ] `docs/data-model.md` and `docs/operations.md` say so, with tests on SQLite and Postgres and release notes.

## Implementation

- **Files:** `filesNotNeeded` (`packages/data/src/repositories/media-access.ts`) counts every version in Main, and an open
  workspace's current values. `media_file` remembers a replaced one, so it still goes with its item.
- **Versions:** `packages/server/src/media-history.ts` reads the history, compares two, counts what earlier files take and
  removes those nothing names. `media-operations.ts` restores and deletes a version, and removes files after the commit.
- **Addresses:** `/crombolo/api/media-history/<item>/…` for the back office, `media-items/{item}/…` and `media-storage` with the
  capability `media-history` for the remote protocol, answered by the same code (`media-history-routes.ts`).
- **Serving:** `MediaByUrl.current` says whether the item shows the file now. An earlier one needs `mayOpen`.
- **Screen:** `media-history-tab.js` and `media-history-model.js`; the restore buttons are in the bar pages use.
- **Choices:** a workspace keeps its current file alone. A version is deleted in Main only, never the current one or one an open
  workspace started from. Nothing in the recycle bin is restored or has a version deleted.
- **Not seen yet:** Postgres and the browser test (`tests/browser/media-history.browser.ts`) run in CI.
