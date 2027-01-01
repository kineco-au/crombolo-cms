# 1322 — An import that was undone is never finished afterwards

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone who undoes an import that went wrong, I want it to stay undone, so that none of its files turn up on my site later.

## Context

An import's content is committed first and its files are put in after. A note in the database says that there is something left, until the import is whole (story 952). A server that is stopped in between leaves the note, and the next start, or a running server's look each minute, finishes the import from its folder.

**An undo doesn't touch that note.** Tried on SQLite, on 0.117.1 and on 0.118.0's code, with an import killed once its content was in and then undone:

| The import's folder | `crombolo health` after the undo | The next start |
| --- | --- | --- |
| gone | goes on naming the import | puts nothing in |
| there | says that the site finishes it within a minute | puts the undone import's template in place |
| away for the undo, then back | goes on naming the import | the same |

The undo put the content back each time, and its answer said nothing of the files to come.

**Since:** 0.117.0. Releases before it never finished such an import.

**Every way an import is undone is the same function,** `revertImport` (`packages/server/src/revert-import.ts`): `crombolo site revert`, the dashboard, a hosted site and a host's installs. Story 1119 leaves it as it is: undoing a change refuses an import and names `crombolo site revert`.

## Plan

1. The undo clears the import's note in its own transaction, beside the note that it is being undone itself. It remembers the import as cleared (`Crombolo.ImportCleared:<run>`), as story 1295 does, so a folder that comes back puts nothing in and has its staged files taken out.
2. An undo that is refused, or whose transaction doesn't commit, leaves the import's note.
3. Where a server finishes the import in the same moment, one of the two wins whole. Both take the schema lock first. Two places need care:
   - **The undo looks before it has the lock,** and leaves what was changed after it looked. Files that a finish puts in between the two would count as that, and stay. So the undo looks again once it has the lock, where the import had a note when it looked first.
   - **A finish goes on without the lock** for code and site data, as installing packages takes minutes. An undo that comes then waits for it or is answered as busy, rather than clear the note under it.
4. Which of these an undo does is a function of the note, the import's plan and who is at work on it, in a file of its own and tried with a table of cases.

**Settled as it was built:**

- Undoing that undo brings the content back. Its answer says that not all files of the import went in and to import the package again (`filesMissing`), as the staged files are gone by then.
- An undo that meets a finish still installing waits for it as long as a write waits for a lock, and is then answered as busy, with the words there are.

**Found while building it, and put in:**

- An import stopped while the site's folders were being swapped has some of them empty. It is swapped through first and then taken out, as its undo puts back only a swap that is done.
- A finish that failed in a running server kept its mark on the import, so nobody else could take the import up until that server ended. It lets go now.
- An import that 0.117 undid while its note stood is ended by the next start, and puts nothing in. 0.117 set the run's state in the undo's own transaction, as now, so it is told from one that stands for certain.

- An import that ended before its files were in, undone or cleared by a later one (1295), had no list of files, so a site that takes each change in turn was refused it as one from before files were recorded, and stopped there. It is given now, and names only the files that it put in. One still to finish is refused as not finished yet.
- Components and definitions that went in before the site listed them are in a change between the two imports, "Changed outside the back office", so no file that went in is named nowhere.
- An import made while an earlier one was stopped halfway through swapping the site's folders took them as it found them, without the site's own files. It swaps the earlier one's in first now. Where that import's folder is deleted too, the files are gone, and another site refuses the change that removes them, saying what it removes.
- The same is done before an import that goes into a workspace, as most do since 1119: the workspace would compare with a site without those files.
- An import declared as on its way (`crombolo changes expect`) ended when an earlier one's folders were put in after it, by a start-up or by the above. It is awaited still: only one declared before the earlier import's content went in ends with it.

**Left to story 1325,** which says "revert" of these: "Undoing the import <run> was cut short: …" in `packages/server/src/revert-import.ts` with its test in `tests/locks-lost-files.test.ts`, and the paragraphs of this story in `docs/content-transfer.md`, "Cut short".

## Acceptance criteria

- [x] An import is killed once its content is in, its folder gone, and undone: `crombolo health` no longer names it. The test fails first.
- [x] The same with its folder there: the next start puts none of its files in place. The test fails first.
- [x] The same with its folder away for the undo and back after it. The test fails first.
- [x] A server finishes the import in the moment it is undone. Either its files are taken out again by the undo, or none go in, whichever was first. Tried at a stop on each side of the lock, and while the finish installs code.
- [x] An import whose files were put in already is undone as now: its files are taken out, and nothing is left to finish.
- [x] An undo that is refused leaves the import's note, and a server finishes the import.
- [x] Undoing the undo says what becomes of the files.
- [x] An import undone on 0.117 is ended by the next start, and one that was not undone, or whose undo was undone, is still finished.
- [x] An import stopped at any step of its files is undone whole.
- [x] `crombolo site revert` and `crombolo health` show it, here and on a hosted site.
- [x] An undo of an import that was cut short is among the sequences of operations.
- [x] Another site can take an import that was undone or cleared before its files were in, stopped at any step and with its folder there or gone, and its change names only files that went in. One still to finish is refused, saying that it isn't finished yet. The test fails first.
- [x] `docs/content-transfer.md`, "Cut short", says so. The release notes name the fault and its releases.
- [x] SQLite and Postgres.

**Shown by,** on SQLite and Postgres but for the commands, which are tried on SQLite:

- `tests/import-undone-unfinished.test.ts`: the undo with the import's folder gone, there, and away and back; a finish at the same moment; each step of its files; the undo of the undo; one undone on 0.117. Without the change 21 of the 40 cases there were then, of this and the next file, failed.
- `tests/import-undone-unfinished-cli.test.ts`: `crombolo site revert` and `crombolo health`, here and on a hosted site.
- `tests/import-ended-carried.test.ts` and `tests/import-undone-carried.test.ts`: what another site takes, with the import stopped before its files and at every second step of them, its folder there and gone.
- `tests/operation-sequences.test.ts`, "an import cut short and undone", before and after a file is saved.
