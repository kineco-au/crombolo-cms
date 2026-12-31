# 1099 — Every note of work cut short is in the journal

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097

## Story

As someone who runs a site, I want one list of everything a stopped server left to finish, so that I look in one place and each thing is finished as soon as the others are.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). Seven pieces of work keep a note today that works, with the redirects after the address settings change (`1096`), each in its own shape and finished at its own time:

| Work | Its note today | Finished | Story |
|---|---|---|---|
| Media files of a published change | `key_value` | As a server starts, and each minute | `960` |
| Files of deleted media | `key_value` | As a server starts, each hour, and after the next deletion or publish | `961`, `952` |
| Redirects after a rename or a move, and after the address settings change | `key_value` | The next start of any server | `952` |
| An upload not yet saved | Beside the upload | As a server starts, and each hour | `963`, `952` |
| An import or a replace | A plan in the import's folder | The next start, or within a minute | `952` |
| The undo of an import | `key_value`, and a file in the import's folder | As a server starts, each minute, or by the same command | `1064` |

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`). Changed by the maintainer the same day: this story is in 0.119.0.

Each moves onto the journal of `1097`. What a step needs that is too large for a row, or is on one server's disk, stays where it is and is named by the note: a held copy of a media file, an import's folder.

## Plan

**What is so today,** beyond the table above: files of deleted media are finished each hour too, and an import's undo each minute. A seventh was found by `1096`: the redirects after the address settings change (`Crombolo.AddressesToRedirect`), finished at a start only. It moves with the redirects.

**In order, each a commit that can stand alone**

1. **Redirects, with the address settings.** `tracker.keep(tx)` writes a journal note. Needs no files, so any server finishes it.
2. **Files of deleted media.** The same. The paths to be kept for some days and those to go now are two payloads of one kind.
3. **Media of a published change.** The payload keeps its live and lost ticks, as the “Media storage” check reads them.
4. **An import, and its undo.** The row names the folder in `.crombolo/transfer/`, with the plan and progress left there. It keeps the work mark, as the code is installed for minutes outside any lock. A folder with a plan and no row is taken back, as now.
5. **An upload not yet saved.** It has no transaction: the file is placed before anything is saved. So its note is a short transaction of its own before the file is placed, and is removed in the one that saves the item. Finishing it removes the file if nothing names it, under today's locks and only once the work mark is gone.
6. **An extension installed or removed on the site's own disk** (`bundle-admin.ts`), which has no note today (`1096`): its files, grant, settings, content and pages go one after another. It names a place, as an import does. One installed by its host has a job of its own already (`extension_job`) and stays as it is.

**To be decided:** what becomes of an import, or the undo of one, whose folder never comes back, such as a container with no volume. It is the one note that needs files on one disk (`1097`, decided 2026-12-30), so no other server can finish it.

**Notes of 0.117.0** are finished by the code that finishes them now, kept in one file, `packages/server/src/older-notes.ts`, and called by the same runner. They aren't turned into journal rows: a 0.117.0 server beside may be at work on one. Both releases take the same locks and heed the same marks, so a note is finished once whoever takes it.

**What may break.** The media store may be shared by servers whose folders aren't. So notes 1, 2, 3 and 5 name no place, and only 4 does. An upload's note was in the store and is now in the database: two sites on one store no longer see each other's.

**Tests, failing first:** one in `tests/journal.test.ts` that each is finished within a minute with no restart; the old names held to `older-notes.ts` by a rule over the code; then the files of `952`, `960`, `961`, `963` and `1064`; and `release-beside`. Both databases.

After `1097`. It shares no file with `1098` but `changes-api.ts` and `node-operations.ts`, so it goes after that too.

## Acceptance criteria

- [ ] Each of the six registers its steps with the journal and writes its note there, in the transaction of its work, or for an upload in one of its own before the file is placed. The redirects after a change of the address settings go with them. A test fails where anything in `packages/` reads or writes one of the six by its old name, but for what finishes those of 0.117.0.
- [ ] Each is finished within a minute by a running server that has its files, and not only at the next start.
- [ ] An extension's install or removal on the site's own disk, stopped at any step, is finished or taken back once a server with that folder runs.
- [ ] A note written by 0.117.0 is finished after the upgrade, and a server of 0.117.0 beside one of 0.118.0 goes on writing and finishing its own, shown by the `beside` jobs.
- [ ] `crombolo health` lists all of it from the journal alone, with the restore's marker.
- [ ] The tests of `952`, `960`, `961`, `963` and `1064` pass, changed only where they name where a note is kept.
- [ ] `bun run test:stops` for five minutes on each database finds nothing.
- [ ] `docs/architecture.md` and `docs/operations.md` name the journal as the one place.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
