# 1129 — An item edited where its deletion is taken isn’t deleted without a word

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1044

## Story

As an editor on a site that takes changes from another, I want to be asked before something I edited is deleted, so that my work isn’t lost unseen.

## Context

Found by a review of 0.117.0 before its release, 2026-12-30. 0.116.0 gave the conflict; `1044` took it away.

1. An item is on both sites. On the second somebody edits it in Main.
2. The first site changes something else of it, and the second takes that. The item there has both, and the change taken is what last wrote it.
3. The first site deletes it, and the second takes that. It goes to the recycle bin, and nobody is told of the edit.

## Acceptance criteria

- [x] A test shows the fault first, committed failing. `tests/change-deleted-there.test.ts`: all six failed on SQLite, for a page, a media item and a Library item, each edited before the only change taken after it, and between two taken.
- [x] The deletion is a conflict, *was changed here since, so it is not deleted*, and the item stays. The same six.
- [x] What `1044` allows still goes through: an item whose draft an earlier release left out is deleted with nothing asked. Its tests in `tests/change-transfer.test.ts` pass unchanged.
- [x] No migration and no new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

`leftBehind` in `packages/server/src/change-transfer.ts` asked only whether what last wrote the item was taken from another site. It now follows the item’s recorded changes back to the one that made it, and each must have been taken from elsewhere.

**A version no change holds.** What is made or edited straight in Main of media and the Library isn’t recorded as a change, so the version a change found may belong to none. It is then compared with the item’s first version (`stillAsMade`): where what differs from the deletion was still as the item was made, nobody edited it here. Where the first version was cleaned up it can’t be told, and it is a conflict.

**A limit:** a page edited on the site before a change was ever taken for it, as on a copy of the first site, is asked about where an earlier release left a draft out, as in 0.116.0. A change sent by 0.117.0 says how else the site may have the item (`1075`), so it seldom comes to this.
