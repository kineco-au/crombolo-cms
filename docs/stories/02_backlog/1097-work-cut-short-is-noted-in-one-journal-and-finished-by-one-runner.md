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

## Acceptance criteria

- [ ] A note left by a server whose folder is gone is finished within a minute by another server of the site, in its own folder, with no wait and nobody asked. Nothing can dismiss a note.
- [ ] A migration adds the journal's table, with `release: '0.118.0'`, and is undone wherever the tests rewind one.
- [ ] A note is written in the transaction of its work and is gone once its last step is done. A test fails for a note written outside one. Work that has to write its files first notes it in a transaction of its own before the first of them, and is taken back unless its database part was made.
- [ ] The runner finishes or takes back each note whose owner is gone, as a server starts and each minute, on SQLite and Postgres. Two servers that start together finish a note once.
- [ ] A server that hasn't a note's files leaves it and says which server has them, in the log and in `crombolo health`.
- [ ] Whatever saves, deletes or moves a definition in Main is noted, with every other writer that `docs/architecture.md` gives to this story, and each holds the `Schema` lock from its first write to its last. In a workspace it is one transaction and needs none. A server killed at each stop point of either leaves the definition whole or not changed once another has started.
- [ ] What follows a publish is noted, and is done after the server that published has stopped.
- [ ] `crombolo health` lists what the journal holds under “Work cut short”, with the restore's marker and, until `1098` and `1099`, the notes kept elsewhere.
- [ ] A server of 0.117.0 beside one of 0.118.0 is not disturbed by the table, shown by the `beside` jobs.
- [ ] `bun run test:stops` stops a server at random in the two kinds of work, and a run of five minutes on each database finds nothing.
- [ ] `docs/architecture.md` says how a kind of work is put on the journal, and `docs/operations.md` what a person does about a note that stays.
- [ ] No new `crombolo` command: `crombolo health` says it. No operation added, so nothing joins the pairs and sequences of `938`; the stop points join those of `952`.
