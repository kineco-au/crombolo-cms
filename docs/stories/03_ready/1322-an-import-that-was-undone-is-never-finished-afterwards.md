# 1322 — An import that was undone is never finished afterwards

**Epic:** I — Hardening · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1257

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

**To be settled as the story starts:** undoing that undo brings the import's content back, and its files never went in. Today the note is still there, so a server puts them in where it has the folder. Proposed: the answer says that its files never went in and that the package is to be imported again, as the staged files are gone by then.

## Acceptance criteria

- [ ] An import is killed once its content is in, its folder gone, and undone: `crombolo health` no longer names it. The test fails first.
- [ ] The same with its folder there: the next start puts none of its files in place. The test fails first.
- [ ] The same with its folder away for the undo and back after it. The test fails first.
- [ ] A server finishes the import in the moment it is undone. Either its files are taken out again by the undo, or none go in, whichever was first. Tried at a stop on each side of the lock, and while the finish installs code.
- [ ] An import whose files were put in already is undone as now: its files are taken out, and nothing is left to finish.
- [ ] An undo that is refused leaves the import's note, and a server finishes the import.
- [ ] Undoing the undo says what becomes of the files.
- [ ] `crombolo site revert` and `crombolo health` show it, here and on a hosted site.
- [ ] An undo of an import that was cut short is among the pairs of operations.
- [ ] `docs/content-transfer.md`, "Cut short", says so. The release notes name the fault and its releases.
- [ ] SQLite and Postgres.
