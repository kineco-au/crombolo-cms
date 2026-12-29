# 961 — Emptying the media bin takes only what is in it

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an editor, I want a picture I took back out of the recycle bin to stay, so that somebody emptying the bin at the same time doesn’t delete it.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Reproduced as it was built (Implementation).

Above 5,000 items a job empties the bin a part at a time (`emptyInChunks` in `packages/content/src/media-operations.ts`). It reads what is in the bin once, at its start, and deletes by id without asking whether each is still there. A picture restored meanwhile
is deleted for good, with its file. A folder is deleted alone, and what was in it is left with no parent. The way for a smaller bin reads it before it has the lock. Pages read theirs inside the transaction.

Stopped between a part’s commit and its files, those files stay for good, listed nowhere.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] What is restored while the bin is being emptied stays, with its file and what is below it, for one item, a folder and one inside a binned folder.
- [x] The same for `crombolo recycle-bin empty` and for deleting one item.
- [x] Files left by a job that stopped are deleted when it goes on.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/media-bin-restored.test.ts`): each fault, as read. An item restored after the first part was deleted with its file. Of a restored folder only the folder went, and what was in it kept a parent that wasn't there. The way for a smaller
bin and deleting one item did the same where the restore came between reading the bin and the lock. `crombolo recycle-bin empty` stopped at an item restored since it was listed, and left the rest. What is restored out of a binned folder was kept already, but
for one restored between the reading of a part and its deletion.

**Every deletion reads the bin inside its transaction,** under the media tree's lock, which a restore takes too (`emptyInChunks`, `emptyBin` and `delete` in `media-operations.ts`). The command passes over what was restored since it was listed.

**The files are noted with the deletion** (`commitDeleting`, `files-to-delete.ts` in `packages/data`; in `key_value`, no migration) and the note goes once they are deleted. The next emptying or deletion finishes any note first. One that can't be finished stays, and stops nothing.
A job that deletes a folder and finds it gone is done, where it failed five times.

**A folder of more than 5,000 items** restored between two of its parts keeps what is left: what an earlier part deleted is gone.
