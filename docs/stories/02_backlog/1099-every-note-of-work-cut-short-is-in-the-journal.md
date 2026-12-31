# 1099 — Every note of work cut short is in the journal

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1097

## Story

As someone who runs a site, I want one list of everything a stopped server left to finish, so that I look in one place and each thing is finished as soon as the others are.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1097` made the journal: the table `unfinished_work` (migration 186), a runner that looks at a start and each minute, and one kind of work, `main-files`. `1098` puts a publish's files on it and `1220` a site's packages. This story moves the older notes there.

**Decided by the maintainer, 2026-12-30:** the journal is a table of its own, not rows of `key_value`; a publish writes its files after it commits (`1098`); and this story is in 0.119.0.

**Checked against the code,** 2026-12-31, read and not run. `1098` was read on its branch.

**Every note of unfinished work kept outside the journal today**

| Work | The note, and where it is written | Read and finished by | When |
|---|---|---|---|
| Media of a published change (`960`) | `key_value` `Crombolo.MediaToPutLive:<workspace>`, by `noteToPutLive` (`staged-media.ts`) in the publish's transaction | `finishPuttingLive`; what is lost is said by `filesLost` in the “Media storage” check | A start, each minute |
| Files of deleted media (`961`) | `key_value` `Crombolo.MediaFilesToDelete:` and `…DeleteNow:`, by `noteFilesToDelete` (`files-to-delete.ts`) in the deletion's transaction | `finishDeletingFiles` (`media-operations.ts`) | A start, each hour, after the next deletion or publish |
| Redirects after a rename, a move or a deletion (`952`) | `key_value` `Crombolo.RedirectsToRecord:`, by `tracker.keep(tx)` (`redirects.ts`) | `finishRedirects` | A start only |
| Redirects after the address settings change (`1096`) | `key_value` `Crombolo.AddressesToRedirect`, by `noteAddressesToRedirect` (`url-options.ts`) | `addressesToRedirect`, in `core.ts` | A start only |
| An upload not yet saved (`963`) | A JSON file beside the upload in the media store, by `place` and `placeAt` (`media-files.ts`) | `removeUnsavedMedia` (`placed-media.ts`), through `placements()` | A start, each hour |
| An import or a replace (`952`) | `key_value` `Crombolo.ImportToFinish:<run>`, and `importing.json`, `site-data.sealed` and `reverting.json` in `.crombolo/transfer/<run>/` (`import-finish.ts`) | `finishImports`; a folder with a plan and no row is taken back by `takeBackImports` | A start, each minute |
| The undo of an import (`1064`, `1140`) | `key_value` `Crombolo.RevertToFinish:<run>`, and `asked-<id>.json` in the import's folder (`revert-progress.ts`, `revert-asked.ts`) | `finishReverts` (`revert-import.ts`) | A start, each minute, or the same command again |
| An extension installed or removed on the site's own disk | None (`install` and `uninstall`, `bundle-admin.ts`) | Nobody | Never |

**Two notes stay files**

- `backups/.restoring.json` (`backup.ts`). A restore replaces the database, so its note can't be in it. `crombolo health` goes on naming it.
- `.crombolo/publishing/<id>.json` (`publish-journal.ts`). `1098` stops writing it. `recoverPublishes` stays, for a file an earlier release left.

**These look like notes and aren't.** Each ends by its own rule, and stays as it is:

- `extension_job` (an extension its host installs) and the jobs, webhook deliveries, events and scheduled changes a server has claimed. A claim lapses and another server takes it.
- `Crombolo.SiteFiles.PendingRun` and an import that is expected: they wait for a person's restart or import.
- `.crombolo/restart-pending.json`: it waits for a restart.
- `Crombolo.MediaFileKept:<hash>`, `Crombolo.RecycleBin.ExpiresFrom` and `Crombolo.Upgrade.Holding`: a date or a state, not work.
- `.crombolo/trying/`, `.crombolo/transfer/incoming/`, `.crombolo/upgrade-*` and `backups/.writing-*`: work folders, swept by age or by their mark.
- `1098`'s prepared files, beside the files they become. The journal's own note names them.

**What the first version of this doc had wrong**

- It spoke of notes of 0.117.0 only. The story moved to 0.119.0, so **0.118.0 writes the old notes too**. Both are finished, and a 0.118.0 server beside this one goes on writing them.
- It counted six, then seven. There are eight rows above.
- It didn't say that the journal lacks something these need. `finishWork` (`journal.ts`) holds a kind's lock through all its steps. Today media goes live one file to a lock, deletions go 200 files to a lock, and an import's packages install for minutes outside any lock. Moved as they are, one large import would stop every other write.

## What it waits for

`1097`, `1098` and `1220`. The last is a new dependency: its kind `site-packages` is planned as the first that installs outside the lock and the first that needs one server's folder, so it settles how the journal does both.

- **Firm:** the table above, the order of the steps, `older-notes.ts`, the tests.
- **Waits:** the shape of a step that runs outside the lock. Step 1 is to read `journal.ts`, `main-files.ts` and `prepared-files.ts` again once `1098` and `1220` are in.

It shares `import-finish.ts` and `bundle-install.ts` with `1222`, so it is built after that as well.

## To decide

**An import, or its undo, whose folder never comes back,** such as a container with no volume that was replaced halfway. It is the one note that needs files on one disk, so no other server can finish it.

| | Means for a person | For | Against |
|---|---|---|---|
| **A, it stays named until a person ends it** (recommended) | `crombolo health` and the *Work cut short* check go on saying it, with the two ways out: import the package again, or undo the import. An undo without the folder puts the content back and says the files weren't. Either ends the note | Nothing is dropped in silence. No new command | It is said until somebody acts |
| **B, it is dropped by itself after 30 days** | The message stops. The site keeps whatever half was done | Nothing to do | A site half imported says that it is whole |
| **C, the package is kept in the media store until the import is done** | Any server finishes it | Nobody has to act | Each import is copied to the store first, up to 8 GB. A good deal more to build |

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

Each step is a commit that can stand alone, with its failing test first.

1. **Read again** what `1098` and `1220` made of the journal, and correct this doc.
2. **Work in parts.** A kind may say that a step takes its own locks. `finishWork` then marks the row as being worked on (`atWork`), runs the step with no lock of its own, and records progress after each part. `nextForWork` (`journal-decisions.ts`) says already what a marked row means. If `1220` has built this, the step is only its test for a step in parts.
3. **Redirects,** two kinds, `redirects` and `address-settings`. `tracker.keep(tx)` and `noteAddressesToRedirect` call `noteWork`. They take no lock today; both take `Locks.ContentTree`, so that two servers don't record them twice. They need no files, so any server finishes them, within a minute rather than at the next start.
4. **Files of deleted media,** `media-files-gone`, with `keep` in the payload. It goes on 200 files at a time.
5. **Media of a published change,** `media-live`. The payload keeps the live and lost ticks, as `filesLost` reads them. Two publishes of one file must end with the later one's bytes, whichever is finished first: `putFileLive` compares `at`, and `at` goes in the payload. This is the riskiest move, so its test puts the two in both orders.
6. **An import, and its undo,** `import` and `import-undo`. The row names the folder by `place` (`needsPlace`) and the run. The plan, the progress and the sealed data stay in the folder. A folder with a plan and no row is taken back, as now. Where the folder is gone, health names both ways out, and importing the package again or undoing the import ends the note.
7. **An upload not yet saved,** `upload`. The file is placed before anything is saved, so the note is a short transaction of its own before that (`noteWorkFirst`), and goes in the one that saves the item. Finishing it removes the file where no item names it, once nobody can still be at it. Two sites that share a media store stop seeing each other's uploads, which is a gain.
8. **An extension on the site's own disk,** `extension-files`, with a place. An install notes before `marketplace.install` and is taken back where its grant was never written; otherwise it is finished. A removal is always finished, in the order it has now: content, stop, grant and settings, files, pages, data. What was asked (`dropData`, `dropContent`) is in the payload. `install` and `uninstall` are long, so what each decides goes in a pure function first.
9. **`packages/server/src/older-notes.ts`** holds all that reads the old names: the finishers as they are now, called by the journal's runner. They aren't turned into rows, as an older server beside may be at work on one. Both take the same locks and heed the same marks. A guard test fails where an old name is anywhere else in `packages/`.
10. **What is said.** `cut-short.ts` gets a line for each kind (`KINDS`), and the check and `crombolo health` read the journal, `older-notes.ts` and the restore's file, and nothing else.

**Settled here:** no migration, as `kind` is a text and 0.118.0 passes over a kind it doesn't know. The payloads are lists of paths, and nothing larger goes into a row.

**What may break.** An older server beside this one does not finish the new rows. It doesn't have to: a server of this release does, within a minute. Going back to 0.118.0 with rows left unfinished would leave them, so the upgrade notes say to look at `crombolo health` first.

## Acceptance criteria

- [ ] For each of the eight rows, a test stops a server between the database's part and the rest and fails first: it shows the work finished by a running server within a minute, with no restart. SQLite and Postgres.
- [ ] Each writes its note in the transaction of its work, or for an upload, an import's plan and an extension in one before it. A test fails where an old name is read or written outside `older-notes.ts`.
- [ ] Two publishes of one media file, finished in either order, leave the later one's bytes.
- [ ] While an import's packages install, another person can save and publish.
- [ ] An extension's install and removal, stopped at each step, are finished or taken back once a server with that folder runs.
- [ ] A note written by 0.117.0 and one by 0.118.0 is finished after the upgrade. A 0.118.0 server beside goes on writing and finishing its own, shown by the `beside` jobs.
- [ ] An import whose folder is gone stays named, with both ways out, and each of the two ends the note: tried with the folder deleted.
- [ ] `crombolo health` and the *Work cut short* check list every kind, and the restore's marker.
- [ ] The tests of `952`, `960`, `961`, `963`, `1064` and `1140` pass, changed only where they name where a note is kept.
- [ ] `bun run test:stops` for five minutes on each database finds nothing.
- [ ] `docs/architecture.md` (“Work that writes the database and files”) and `docs/operations.md` have the table of kinds, and name the two notes that stay files. Release notes and the upgrade note.
- [ ] No new `crombolo` command and no operation added: `crombolo health` says all of it. So nothing joins the pairs and sequences of `938`; the random stops gain the new kinds. No migration.

## Design

None. The check has new lines and no new screen.

## Size

L, as it says. Step 8 is new behaviour and the others are moves, so if it has to be made smaller, step 8 is the part to take out.
