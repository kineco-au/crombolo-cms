# 1136 — A stopped restore loses nothing, and no server starts on it

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 952

## Story

As someone who runs a site, I want a restore that was stopped to lose nothing when I run it again, and no server to start on the site until it is done, so that a restore is safe wherever it runs.

## Context

A review on 2026-12-30 read three faults from the code, all in what `952` made of a restore stopped partway.

1. Run again, the restore took no backup. A server that ran on may have taken an hour's edits since the first try, and they were in no backup.
2. A site in containers whose restore was killed started half restored: the note of a restore from another host is taken for work still going on for an hour, and the start took that for fine. Running the restore again within the hour backed up the mixed site as “the site as it was”.
3. A server that started while a restore was running wasn't refused. On SQLite its database file could be replaced beneath it.

## Acceptance criteria

- [x] A test shows each fault first, committed failing (`tests/backup.test.ts`, `tests/restore-cut-short.test.ts`).
- [x] Run again, a restore backs up what is there, listed as the partly restored site, and `before` still names the first, which is never pruned for it. The same where the first was stopped in another container.
- [x] A SQLite file the stopped restore left damaged doesn't stop the next try, which says that it backed up nothing of it.
- [x] No server starts while the restore's note is there. Where it may still be running, the message says so and when it began. `crombolo health` says the same.
- [x] No new `crombolo` command. `crombolo restore -o json` has `partly`.
- [x] The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

- **`restoreCutShort`** (`packages/server/src/backup.ts`) answers with the note whenever it is there. Only the words ask whether somebody may still be at it (`restoreCutShortSaid`).
- **`restoreBackup`** always takes a backup. Where there is a note, it is labelled `partly restored`, and answered as `partly`.

**Limits.** The note is written once the restore has taken its backup, so a server that starts while that backup is being taken isn't refused. A server with a backups folder of its own doesn't see it. Two restores at once aren't refused.

No operation on content is added, so nothing joins the pairs and sequences of `938`.
