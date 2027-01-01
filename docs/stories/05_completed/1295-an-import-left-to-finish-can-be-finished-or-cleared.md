# 1295 — An import left to finish can be finished, or cleared

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1290

## Story

As someone who hosts Crombolo and runs imports in a container of their own, I want an import that was cut short to be finished or cleared, so that my site isn't left with its content in, its files not, and a warning that never goes.

## Context

An import's content is committed first and its files are put in after. What is left to do is in the import's folder, `.crombolo/transfer/<id>` in the site's folder, and a note in the database says that there is something left. Only a server or a command with that folder can finish it.

An import run in a container of its own shares the site's `components/`, `css/`, `scripts/` and `public/` with the servers, and the schema and media stores, but not `.crombolo`. If its process is killed between the two, its folder goes with the container. The note stays: `crombolo health` says to start the server that has the folder, and each server logs an error every minute. Nothing clears it.

Since 1290 an import that lost its lock finishes itself, so this is left for one that is killed, or can't have its lock again.

An undo of an import has the same gap from the other side. Its content is put back first, and its files after, from the folder of the import it undoes. One that is cut short there doesn't finish itself, even where only its lock was lost: it says so and leaves the rest to a server with that folder. So A and D are to be judged by what they do for an undo too: whether a server can finish it, and whether its note can be cleared.

## The ways

| Way | Size | What it leaves |
| --- | --- | --- |
| **A.** A setting for where `.crombolo/transfer` is, so that a host can share it | S to M | Hosts who don't set it. A server on another machine waits up to an hour before it takes up one whose process was killed. A site's code goes into the finishing server's folder only. It also lets any server undo an import with its files, which needs that folder |
| **B.** What is left is kept in the database, or in the schema or media store | L | An undo still needs the copies of what was replaced, so they would have to be kept there too |
| **C.** A later import of the same bundle, gone in whole, clears the older note | S | Somebody has to import again |
| **D.** A command that finishes an import where its folder is, or clears the note where the folder is gone | S to M | Clearing brings no files, and has to say so and name the import |

**Decided by the maintainer, 2027-01-01: C, and nothing more in 0.118.0.** An import left so can be cleared in two ways: import the same bundle again (C), or undo the import (`1322`).

- **A** is story `1338`, for 0.119.0.
- **B** isn't planned.
- **D** is dropped: clearing the note alone would leave the content in without its files, and hide that.

## Plan for C

1. The note says which bundle the import was of, whether it was a whole replace, and what it was let bring: schema, files, code. One written by an earlier release doesn't, so its bundle is looked up by its run and it is taken to have brought everything.
2. An import that has gone in whole, its files too, clears the notes of earlier imports of the same bundle. A whole replace clears every earlier import's, as none of their files belong on the site after it. The import's answer and the log name each one cleared.
3. An import isn't finished where a later one that would clear its note has gone in: its note is cleared instead, and the log says so. So an old import never puts its files over a newer one's.
4. An undo of an import so cleared is tried, and the doc says what it does: that import's files never went in, so the undo has none to put back.
5. The staged files, code and site data of one so cleared are taken out of its folder. Its media files stay: they went in before its content did, and an undo of the later import brings that content back.

Which notes a finished import clears is a function of the notes and the import, in a file of its own and tried with a table of cases.

## How it is built

- `packages/server/src/import-overtaken.ts` decides: a later import overtakes an earlier one where it replaced the whole site, or is of the same bundle and was let bring as much. An import without its code doesn't overtake one that had it.
- `closeImport` (`import-finish.ts`) deletes the import's own note and those it overtakes in one transaction, under the schema lock, as a finish begins in it.
- An import with a later one still to finish that overtakes it waits for that one, whichever server has its folder.
- A cleared import is remembered (`Crombolo.ImportCleared:<run>`) until a server with its folder has taken its files out. Without that, a folder that came back would be taken for one whose content never went in, and the media it had replaced put back over the newer.
- The answer names each one cleared among its `problems`, which every command and the dashboard show already.

An import of another bundle doesn't clear it, and the older one is still finished over it where its folder is. Keeping what was put in since is story `1284`'s.

**On a running server whose types' version the import had raised,** neither way out worked when this was closed: importing again and undoing were both refused, as the server held its files back from a database that had moved on. Story `1284` made both true there.

## Acceptance criteria

- [x] An import killed once its content is in, its folder gone, and the same bundle imported again: its files and media are in, and `crombolo health` no longer names the first.
- [x] An import of another bundle doesn't clear it. A whole replace does.
- [x] The import that clears a note names it in its answer and in the log.
- [x] An import whose note was cleared is undone: its content goes back, no file that another import put in is changed, and `docs/content-transfer.md` says so.
- [x] A second import that is refused, or is cut short itself, clears nothing.
- [x] A server that starts with the folder of an older import, a newer one of the same bundle having gone in, puts none of its files in place and clears its note.
- [x] `docs/content-transfer.md`, "Cut short", says that an import run in a container of its own has to keep `.crombolo/transfer` until it has ended, and that importing the same bundle again clears what it left.
- [x] A, B and D are decided, as above: none is built here.

Shown by `import-cleared` on both databases, by the operation that `site import` and `site apply` run and the words that `health` says: its seven cases of behaviour fail without the change. An eighth reads the site's log: its line names the import that was cleared and the one that cleared it, and the case fails without that line.

The commands are the ones there are: `crombolo site import`, `crombolo site apply` and `crombolo health`.
