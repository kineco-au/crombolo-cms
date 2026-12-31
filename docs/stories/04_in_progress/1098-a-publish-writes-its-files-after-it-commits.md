# 1098 — A publish writes its files after it commits

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1097

## Story

As an editor, I want a publish that is stopped to have happened or not, with nothing to put back by hand, so that what the site says was published is what is live.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). A workspace's publish writes its files before it commits, so that a file that can't be written fails the publish. A note in that transaction would be gone with it if the server stopped first, which is why the note is a file on disk (`publish-journal.ts`, `788` and `1000`).

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`). Changed by the maintainer the same day: `1099` is in 0.119.0, and the six notes work on as they do until then.

**The order from now on.** The new files are written under other names before the commit, where failing harms nothing. The commit writes the note in the journal of `1097`. The files are renamed into place after it. A server stopped after the commit leaves a publish that stands, and the next server finishes the renames. The media files of a published change are put live this way already (`960`).

An undo of a publish, and several workspaces published together, go the same way.

## Plan

**What is so today.** `applyOf` in `workspace-schema.ts` writes the files inside the transaction, with `openJournal` first. `undoing` in `workspace-merge-run.ts` runs the publish inside the Schema and MediaTree locks and, where it fails, asks `madeAfterAll` before it puts the files back. The undo of a change does the same in `changes-api.ts`.

**In order**

1. **Before the commit,** `applyOf` writes each new text beside its file as `.<name>.<publish id>.new`, in the same folder so that the rename can't cross disks, and tries that a file to be deleted may be. A failure refuses in today's words and removes them. The site's file list, the watcher and the type loader leave such names out.
2. **In the transaction,** the note: each path with its text before and after. The text is there so that a restored backup, or a lost prepared file, can still be finished.
3. **After the commit, still under the locks,** `undoing` renames, then does what followed the files before: the schema store, then the `components` instruction. Under the locks, no reconcile and no second publish sees the gap.
4. **A rename that fails** no longer fails the publish, which stands. The note stays, the answer is the one there is for a publish not finished (`PUBLISHED_NOT_FINISHED`), and the minute's runner tries again. A file changed by hand meanwhile is left alone, as `leftAt` does now.
5. **The undo of a publish,** and workspaces published together, by the same function.
6. **Taken out:** `openJournal`, and the putting back in `MergeUndo`. `madeAfterAll` stays: an unknown commit is asked about before the prepared files are renamed or removed. `recoverPublishes` stays for 0.117.0's files alone, until the release that no longer upgrades from it. It is called at a start, by the minute's timer, before a publish, before an undo, and by the commands that apply `schema/`.
7. **At a start,** under the Schema lock, a prepared file that no note names is put in place where its text is what the site lists for that path and the file there is as it was before, since another server finished the note in its own folder (`1097`, decided 2026-12-30). Any other is removed.

**To check first:** that the publish's transaction commits by itself inside the lock on Postgres, where the lock is a transaction too.

**What may break.** Between the commit and the rename the types are new and a template may be old, for milliseconds, or until the next server after a stop. Such a page is drawn again once the instruction arrives. A 0.117.0 server that shares the folder can't finish the renames, and at its start may record the old text as a change made outside the back office. The upgrade notes say to finish the upgrade before publishing templates.

**Tests, failing first:** `server-stopped-halfway`, `publish-whole-or-nothing`, `workspace-published-whole` and `writers-to-main`, on both databases, with a new stop point `publish:file-renamed`.

After `1097`. It touches the publish that `1087` to `1090` read, so it isn't built beside them.

**Approved by the maintainer, 2026-12-31:** “The files of an earlier change are still being put in place on the site’s server, so nothing was changed. The site tries again every minute.”

## Acceptance criteria

- [x] A file that can't be written, on a full disk or one the server may not write, fails the publish with nothing changed, in the words it has now. The tests of `1000` pass, changed only where they name the order. *(`publish-whole-or-nothing`, `prepared-files`. Since `1220`’s merge a publish names a file above in the way as it is planned, so the refusal while preparing is shown by an undo and by `prepared-files`; a full disk itself wasn't tried)*
- [x] A server stopped at each stop point before the commit leaves no trace: no note, no file under another name once a server has started. *(`server-stopped-halfway`, “before its commit nothing of it is left”, alone and beside another)*
- [x] A server that comes back after another finished its publish in a folder of its own has the publish's files too, from the ones it prepared. *(the same file, “a server whose publish another finished in its own folder”; also for one that goes on running there)*
- [x] A server stopped at each stop point after the commit leaves the publish made. Its files are in place within a minute of a server of 0.118.0 that has that folder running. *(the same file, at `publish:to-place` and `publish:file-renamed`; within the minute, by the journal's runner, in `publish-whole-or-nothing`, “one whose file can’t be put in place”)*
- [x] The same holds for the undo of a publish, and for workspaces published together, which are all published or none. *(the same file, its undo and a release of two)*
- [x] A journal file left on disk by 0.117.0 is finished after the upgrade. Nothing writes one any more. *(`changes`, which writes one as 0.117.0 did and shows the folder isn't made)*
- [x] A commit whose answer was lost is still told rightly (`madeAfterAll`), and comparing the files with the site's list during a publish records no change made outside the back office. *(`publish-whole-or-nothing`, “a commit whose answer is lost” and “what another publish has half written”)*
- [x] Between the commit and the last rename no page is drawn with types the database hasn't: shown by a test that reads the site at that stop point. *(the same file, “between its commit and its files”: another connection has the commit while the locks are held)*
- [x] The pairs and the kept sequences of `938` and `1049` pass on SQLite and Postgres. Twenty minutes of random sequences on each find nothing that is this story's: each find is the same on the code just before it was merged, and is held by a story, but for one that is with the maintainer. *(The pairs pass on both, and the kept sequences do. SQLite: about 18,000 sequences in 6 processes, 14 finds. Postgres: about 2,300 in 4 processes, 2 finds. They are in `1078`, `1082`, `1145`, `1246` and `1247`. The clear runs are `1100`'s.)*
- [x] `bun run test:stops` for five minutes on each database finds nothing. *(Run on `1230` with `1144`, 2026-12-31: 394 stops on Postgres and 781 on SQLite, five minutes each, nothing found. Before `1230` Postgres had eight finds, all a restore cut short.)*
- [ ] The large benchmark of `945` is no slower than `951` would notice. *(Not run here: it takes hours, and is left to the release's own run, as the coordinator of the release agreed.)*
- [x] `docs/workspaces.md`, “Stopped halfway”, says the new order, and the publish's row in `docs/architecture.md`, “Work that writes the database and files”, is as built. *(both)*
- [x] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`. *(none)*

## Implementation

- **Prepared files.** `prepared-files.ts` writes them, takes them away and ends those left; their names and what is done with one that is found are in `prepared-names.ts`, with a table of cases in `tests/prepared-files.test.ts`. The name is `.<name>.<id>-<folders made>-<hash of the text before>.new`, or `.gone` with nothing in it for a file that is to go. The id begins with the database's, so another database's on the same folder is left alone.
- **The note** is a `main-files` row of `unfinished_work`, one for each workspace, whose `files` step now does a publish's files as it did a definition's. `placed` is gone. What the note says a file was before is what is on disk, or what the workspaces published before it in the same publish make of it.
- **After the commit,** `MergeUndo.committed` runs what follows under the schema lock, for a publish and an undo alike. On Postgres the lock is a transaction of its own that the publish's doesn't join, so the publish commits by itself: shown by reading it over another connection while the lock is held.
- **`publish:committed`** is now after the locks, with the files in place, as tests stop a server there and go on beside it. The moment between the commit and the first file is a point of its own, `publish:to-place`.
- **An undo that reopens its work** took its copy of the site's files from the disk. It has them now as the undo will leave them (`withFiles`).
- **A publish while files wait** is refused, and the site's list isn't compared with the disk until they are there, or the old text would be recorded as a change made outside the back office.
- **The list of the site's files** takes the version a publish raises in its transaction, so that a server that comes back knows its prepared `schema.ts`.
- **Commands** that apply `schema/` finish an earlier publish first (`finishPublishes`). Where a schema store has the definitions, that is left to a server, as the command's folder isn't the copy the server works on.
