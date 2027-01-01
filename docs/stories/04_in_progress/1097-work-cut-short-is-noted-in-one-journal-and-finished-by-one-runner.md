# 1097 — Work cut short is noted in one journal and finished by one runner

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1096

## Story

As someone who runs a site, I want whatever a stopped server left half done to be finished by the next one within a minute, and listed in one place until it is, so that I never find a site with its database at one point and its files at another.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). `1096` lists the work. This story builds the journal and its runner, and puts the two that have no note today on it first:

- **Saving, deleting or moving a type** puts its files back when a write fails, from memory alone (`savedWhole`, `1005` and `1008`). A server killed partway leaves half of it.
- **What follows a publish,** such as an approval carried over, waits in memory until it is done (`follow` and `finish` in `node-operations.ts`, `1000`).

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`). Changed by the maintainer the same day: `1099` is in 0.119.0, and the six notes work on as they do until then.

**The journal.** A table: the kind of work, its steps and which are done, the server that has its files, and when it was last touched. A note is written in the transaction of its work, so it is there exactly when the work is. Each kind of work registers its steps, and each step bears being done twice.

**The runner.** As a server starts and each minute, it takes the notes whose owner is gone (`work-mark.ts`) and finishes each, or takes it back. A server finishes a note in its own folder; one whose kind needs files it hasn't, of which 0.118.0 has none, says so and leaves the note for the one that has.

**The restore's marker stays a file** (`.restoring.json`, `952`): a restore replaces the database, so nothing in it can say that one is under way.

## Plan

**What is so today.** A workspace's types are rows, written in the transaction that saves them, so they are whole without a note. Main's are files. After `1119` a type changes in Main only by a publish, and `savedWhole` is left with what Main alone holds, such as member types. Built before `1119`, `946` and `1222` (2026-12-31), which each take their writers off the list in `docs/architecture.md`, “Work that writes the database and files”. So it covers those writers as they are now.

**In order**

1. **The table** `unfinished_work`, an expand migration in `packages/data/src/schema/`: id, kind, payload (JSON), steps done, work mark, place, at, touched. Undone in `tests/support/db.ts`, `upgrade-from-release.test.ts` and each test that names the last migration.
2. **The place** is an id kept in a file in `.crombolo/`, made at the first start. A host's name won't do: a container has a new one at each start. Servers that share a folder share the id.
3. **`packages/server/src/journal.ts`.** `register(kind, { lock, steps, words, needsPlace })`; `note(tx, kind, payload)`, which throws outside a transaction; `finish(id)`; `finishAll()`. A finisher takes the kind's lock and reads the row again, so two servers do it once. `finishAll` runs where `recoverPublishes` does in `core.ts`, again once the caches and the media store are up, and in the minute's timer in `server.ts`. Not in a `web` server, a command's own site, or a server that is behind, holding or paused.
4. **Whose owner is gone.** The owner holds the kind's lock while it works. Seven of the writers hold none today (`1096`), and take `Schema` from here. A free lock means nobody is at it, and the work mark is asked only of work done outside a lock, as an import's. By itself the mark takes a process on another host as alive for an hour, which would break “within a minute”.
5. **Kind: a definition saved in Main.** `savedWhole` and the writers `1096` found without a note. The new texts go in the note, in the transaction; the files are written after the commit. The texts are in the row because a backup leaves `.crombolo` out.
   **Those that write the files first,** as the sync reads them to say whether it takes them (a workflow, a definition's own code, a type made another kind, the import in *Settings → Schema*, the sweep of an extension's types, a site file's definitions), note it in a transaction of its own before the first file, and mark it as made in the sync's. One not marked is taken back: each file still as the work left it is put as it was before.
6. **Kind: what follows a publish.** Each closure given to `follow` becomes a step with its data: approvals carried, conflicts told, held files put live, redirects.
   **What comes after asks for more of it.** An install of packages (`1220`) runs for minutes outside any lock, so it has a work mark, and a way back where it can't be finished. Public files (`1221`) are too large for a row, so a note may name bytes in the media store by their sha.
7. **Health.** `cutShort` lists the journal, and the older notes until `1099`.

**An older server beside it.** 0.117.0 never reads, finishes or deletes a row here. It keeps its own notes and finishes them. If the 0.118.0 server dies first, its rows wait for the next one of 0.118.0, so going back to 0.117.0 with rows waiting leaves them undone: `docs/operations.md` says to read `crombolo health` first.

**Tests, failing first:** `tests/journal.test.ts` (two servers, the lock, a note outside a transaction, another place) and `tests/server-stopped-halfway.test.ts` with a stop point for each new gap, on both databases.

**Decided by the maintainer, 2026-12-30:** no note of 0.118.0 is tied to a folder. Each carries the full text of its files, so the first server of the site to see it, under the kind's lock, finishes it in its own folder, at once and with no wait. A file that is neither as the note has it before nor after was changed by hand, and is left alone and named, as now. So a folder that never comes back leaves nothing waiting, and nothing is dismissed. `place` and `needsPlace` stay in the table and in `register` for work that needs files on one disk, of which 0.118.0 has none: the first is an import, in `1099`, where what becomes of one whose folder is gone is decided.

It does not make the folders of servers with disks of their own alike: a template published on one is on the others with a deploy, as `docs/operations.md` says today. Nor does it fill a folder that starts empty.

**Agreed for the build, 2026-12-31.** Three kinds of work, not two: the database first, always finished; files first, noted before the first and taken back unless the database has its part; and minutes of work outside any lock, either of the two with a work mark. It is built in two parts: **A**, the journal and what writes the database first; **B**, what writes files first.

Two points go to the maintainer, and hold neither part. Each is in one place, easy to change:

1. *A note tied to a folder*, for an install (`1220`): the column and `needsPlace` are there and nothing uses them.
2. *Up to about three minutes in one rare case:* work done outside a lock by a server on another machine that stopped. Its mark counts for two minutes (`AT_WORK_ELSEWHERE_MS`). All of part A is finished within one.

## Acceptance criteria

- [x] A note left by a server whose folder is gone is finished within a minute by another server of the site, in its own folder, with no wait and nobody asked. Nothing can dismiss a note. *(`tests/journal.test.ts`, “are put in the folder of whichever server finishes it”; `tests/server-stopped-halfway.test.ts`. `finishAll` runs at a start and each minute. Work outside a lock can take up to three minutes, above; nothing in part A is)*
- [x] A migration adds the journal's table, with `release: '0.118.0'`, and is undone wherever the tests rewind one. *(186; `tests/migrations.test.ts`, `tests/upgrade-from-release.test.ts` and the first-boot integration tests)*
- [x] A note is written in the transaction of its work and is gone once its last step is done. A test fails for a note written outside one. Work that has to write its files first notes it in a transaction of its own before the first of them, and is taken back unless its database part was made. *(`tests/journal.test.ts`)*
- [x] The runner finishes or takes back each note whose owner is gone, as a server starts and each minute, on SQLite and Postgres. Two servers that start together finish a note once. *(`tests/journal.test.ts`, “is finished once by two servers that start together”; `tests/server-stopped-halfway.test.ts`, on both databases)*
- [x] A server that hasn't a note's files leaves it and says which server has them, in the log and in `crombolo health`. *(`tests/journal.test.ts`, “that needs a folder is left to the server that has it, which is named”)*
- [x] Whatever saves, deletes or moves a definition in Main is noted, with every other writer that `docs/architecture.md` gives to this story, and each holds the `Schema` lock from its first write to its last. In a workspace it is one transaction and needs none. A server killed at each stop point of either leaves the definition whole or not changed once another has started. *(`savedWhole`, `savedSynced` and `savedFiles`, below; `tests/server-stopped-halfway.test.ts` and `tests/definitions-stopped-halfway.test.ts`, on both databases)*
- [x] What follows a publish is noted, and is done after the server that published has stopped. *(`tests/server-stopped-halfway.test.ts`, “what follows a publish is done after the server that published has stopped”)*
- [x] `crombolo health` lists what the journal holds under “Work cut short”, with the restore's marker and, until `1098` and `1099`, the notes kept elsewhere. *(`cut-short.ts`)*
- [ ] A server of 0.117.0 beside one of 0.118.0 is not disturbed by the table, shown by the `beside` jobs. *(the `beside` jobs run for the release commit)*
- [x] `bun run test:stops` stops a server at random in the two kinds of work, and a run of five minutes on each database finds nothing. *(both kinds are in it. SQLite: 665 stops, nothing found. Postgres: 409 stops, nothing found in them; five restores failed, as they do without this story, below)*
- [x] `docs/architecture.md` says how a kind of work is put on the journal, and `docs/operations.md` what a person does about a note that stays. *(“The journal”; “Work cut short” and “Before going back to 0.117.0”)*
- [x] No new `crombolo` command: `crombolo health` says it. No operation added, so nothing joins the pairs and sequences of `938`; the stop points join those of `952`. *(none added; `tests/command.test.ts`)*

## Implementation

### Part A

- **Migration 186**, `AddUnfinishedWork` (`packages/data/src/schema/unfinished-work.ts`): the table, and `UnfinishedWorkRepository`. `writingIn` (`ambient.ts`) tells a transaction from a lock's own on Postgres, so a note under a lock alone is refused.
- **The journal** (`packages/server/src/journal.ts`): `noteWork`, `noteWorkFirst`, `madeWork`, `atWork`, `leftWork`, `finishWork`, `createJournal`. What it decides is in `journal-decisions.ts`, with its table of cases in `tests/journal.test.ts`.
- **The place**: `.crombolo/place`, made as a server that owns the site first starts.
- **One kind, `main-files`** (`main-files.ts`), for definitions and for what follows a publish, as `1098` makes them one. A folder at another version of the definitions (`schema.ts` neither as before nor after) is left whole and named, so that it isn't brought halfway to this one.
- **`savedWhole` turned round**: the change runs against a copy of `schema/`, `components/` and `content/` (`definition-copy.ts`); the difference is noted with the rows, and the site's own files are written once they are in, under `Schema`. Putting files back from memory is gone, `undoing` with it.
  What can't be written, or a store that doesn't answer, is found before the commit and still refuses the change whole (`1005`, `1008`). A store that answers and then refuses a file no longer undoes the change: it is given it within a minute.
  Until an earlier change has its files, no other is saved.
- **Languages, the address setting and search engine fields** go through `savedWhole`, and so hold `Schema`. A deleted language's media files are in its note.
- **After a publish or an undo**: emptied folders, settings, a restart pending, the schema store, the `components` instruction, workspaces told, a deleted language's media files. Approvals carried over are now written in the publish's own transaction, so they need no note.
  Media put live, deleted media and redirects keep their own notes until `1099`, and `follow` their tries in memory.
- **The runner** (`core.ts`, `server.ts`): before the definitions are read, once all is up, each minute, and before a publish or an undo.

Not in it: a definition's change is recorded as its author's after its files are in place, as before. A server stopped between the two leaves the change whole, and recorded as made outside the back office.

**Found by the random stops, and there before this story:**

- A type saved in Main, and its server started again, left the servers beside it refusing changes until they were restarted. Mended in `1229`.
- After a restore that was cut short, a command that only reads, such as `content show`, answers from the half-restored site; the next that writes is refused. `test:stops` finds it on Postgres in most runs.

### Part B

- **No file of the site is written first after all.** The plan was to note these before their first file and take them back. A sync can read a copy of the definitions as well as the site's own, so the change is made in a copy, synced from it in the transaction that keeps the note, and put in the site's files once that has committed, as part A does.
  Nothing has to be taken back, and any server can finish it, as the maintainer decided on 2026-12-30. `noteWorkFirst` and `takeBack` stay for `1099`.
- **`savedSynced`** (`synced-save.ts`), on `savedWhole`: a definition's own code (`type-files.ts`), a type made another kind (`type-kind-change.ts`), the import in *Settings → Schema* (`schema-transfer.ts`) and the sweep of an extension's types (`extension-root.ts`), which is forgotten in the same transaction.
  What holds the items a type's change writes is taken before the transaction begins, in the order of `1069`.
- **Workflows** (`changeWorkflows`, `approvals-api.ts`): saved, deleted, saved from the Source tab, turned off and on, or all removed. The files are brought level with Settings (`1228`) in the same way, and the hash is recorded as `1224` has it, all in one transaction. Turning workflows off and removing their files are one change; a server stopped between the two left them off with their files there.
- **A site file's definitions** (`site-schema.ts`): the schema store is given them once the database has them. A store that fails then is given them within a minute, and the export says they were given.
- **Components, stylesheets, scripts and a middleware moved** (`savedFiles`, `main-files.ts`): the change is recorded as its author's in the transaction that notes the files, so one is never there without the other.
- **A change made while another is** is refused where it would have written over it: a type made another kind and a middleware moved say that someone else changed it just now.
- **A sync reads no file that still waits** (`definitions-waiting.ts`). Found by a random stop (seed 501210250): part A's note was finished at a start before the files were read, as two steps, and `crombolo types sync` didn't ask for it at all.
  A deletion saved between the two was then taken back: the old file was read as newer than the database, the language added again, and the note finished after it, so the row was there and the file without it.
  In production it was worse. The operator would have seen the server refuse to start: *The site's content types could not be loaded*, “schema sync refused: the definitions changed without a new version”, though nobody had changed a file.
  Now a sync of the site's own files, under `Schema`, writes what waits first and refuses while any still does, naming the files. It asks again in its transaction once the files are seen to differ (`overtaken`), as on Postgres a commit a stopped server had sent can land after its lock is free; then it begins again. No release has had this.
- **Nor files that another process changed while it read them.** Found by random stops on SQLite (seeds 31374972 and 31375054), though it needs none: a development server's watcher read the files, another process added and deleted a language from beginning to end, and the watcher's transaction then applied what it had read.
  The language was back, and the file without it. `Schema` keeps no other process out on SQLite. A sync now asks in its transaction whether anything waits or the files differ from what it read, and begins again, five times at most (`definitionsOvertaken`).
  A save in the back office, which copies the files first, and `crombolo upgrade` with `upgrade check --fix`, which read them by a path of their own, had the same gap and ask the same. The two commands also write what waits first.
  In 0.117.1 a language comes back so too, tried on its tag with the deletion placed there. Deleting it again in Settings, or adding and removing it by command, puts it right; `languages remove` alone, `types sync` and a restart don't.
- **An edit of definitions (`374`, `1256`) is saved the same way,** with its accepted answers and its workflows. The members' lock is taken after those of media and pages, as `docs/architecture.md` has the order; it was taken before them.
  **What was wrong:** the version an edit raises the site to is worked out at its check. Where another change got in before its save, the edit wrote an older version over the newer one. The sync passed its files over as older, and it was answered as saved. 0.117.1 does so too, tried on its tag: the edit was answered 200 and was in its file and not in the database. Raising the version in `schema/schema.ts` above the database's and running `crombolo types sync` took it in. Now an edit whose files have another version than the one checked is refused, and goes in when sent again.
  It is refused on files older than the site's definitions too, before its check: raised to the very version of the database, such files were taken outside production with whatever they lack. So it is while an earlier change waits for its files. A type's file saved in the back office says the first in the same words.
- **The server is at the version a save raises once that has committed,** as after a publish (`1260`), and never between two tries. The sync within a save is a part of its transaction, so the save says it and not the sync.
  `tests/definitions-edit-whole.test.ts` tries each of these, and a save that is refused or fails part-way.
- **A refused save of a language is told as one.** It answered as a server error, without its reason.
- **A start whose files can't be written goes on** with the definitions the database has, by the maintainer's rule that a setting doesn't block one. The note stays, the log names the files once, `crombolo health` says why, `/health` counts them (`definitions: { waiting }`, no names, as anyone may ask), and types can't be changed from that server meanwhile. The next try that works puts it right.
- An import that the sync leaves alone, as the site is at a later version, says it was refused. It said it was done, and left the files.

**Tests:** `tests/definitions-waiting.test.ts`: a type and a language stopped just after their commit, then a sync, `crombolo types sync`, a start (development and production) and a commit landing late; and a start with `schema/` read-only. Then another process's whole change during a sync, a watcher's sync and a save; files that never stop changing; and both upgrade commands. `tests/definitions-stopped-halfway.test.ts`, each writer killed before its change is kept, after it, and with one file in place.
