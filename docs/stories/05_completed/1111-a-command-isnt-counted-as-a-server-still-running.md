# 1111 — A command isn’t counted as a server still running

**Epic:** B — Packaging and upgrades · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone upgrading a site, I want only its servers named as still running, so that I’m not sent to stop a command that ended a moment ago.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

A `crombolo` command that opens the database is counted as a server for a minute after it ends (`packages/server/src/schema.ts`). `crombolo upgrade` and `crombolo status` name each as “still running”. It may make an upgrade that stops servers wait longer than it need; that wasn't tried.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**What is so today.** `bootSchema` (`packages/server/src/schema.ts`) puts a row in `server`, and so does each poll of `CacheInstructionPoller`. Commands reach it in two ways: `media add` calls `bootSchema`, and those that make a site of their own to work with go through `createServer` with `besideSite` (`import-stager.ts`, `work-site.ts`, `people.ts`, `site-to-try.ts`). Nothing removes a row, and the lists read those seen in the last minute.

**In order**

1. **Only a server records itself.** `bootSchema` takes `{ listed }`, false for `media add`, and for `createCore` where `besideSite` is set. The poller takes the same, for its poll and for `#touchHolding`. `crombolo start` and a worker are listed as before.
2. **What reads the list is checked,** one by one: `liveNodes` (status, upgrade, health, the back office's servers, the worker's watch), `serversRunning` in `backup.ts`, and `besideOlder` in `kept-texts.ts`. The last asks whether an older release is writing. A command of this release is never the older one, so nothing is lost now; a comment there says that a later release can't count on seeing a command.
3. **What protects the site is shown not to rest on it:** the write gate reads `schema_state`, an upgrade's pause and announcement are rows of their own, and a restore tries the database's lock.

**What may break.** A long command, such as an import, is no longer named by `crombolo upgrade` while it runs. It was only ever named, and is held by the pause as before. A command of 0.117.0 still leaves its row for a minute, and nothing here can tell it from a server.

**Tests, failing first:** `tests/upgrade-holding.test.ts` or beside it: a command and then the upgrade, which waits for nothing; a command writing during an upgrade and during a restore, still held; `crombolo status` during and after a command that makes its own site. Both databases.

First of this group: `1109` needs it. It touches `backup.ts` only in reading, so it may go beside `1144`.

## Acceptance criteria

- [x] A test shows each fault first.
- [x] `crombolo status`, `crombolo upgrade` and `crombolo restore` name the servers that are running, and no command, ended or not.
- [x] A command that writes while an upgrade or a restore is under way is still held or refused as now: what protects the site doesn't rest on the list of servers.
- [x] An upgrade that waits for servers to stop waits for no command that has ended, shown by a test that runs a command and then the upgrade.
- [x] A server of 0.116.0 beside one of 0.117.0 is still named, shown by the `beside` jobs.
- [x] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [x] Release notes.

## Implementation

**The failing test first,** `tests/commands-not-servers.test.ts`: a site made as a command makes its own was listed, `crombolo status` named `workspace list` after it had ended, and `media add` left a row. It also showed one more: a restore on SQLite copied the backup over the file while a site
a command had made still had it open. That site went on reading the old file, and what it wrote was lost.

- `bootSchema` takes `{ listed }` and the poller `listed`: false for a site made with `besideSite`, and for `mediaAdd`. `crombolo start` and a worker are listed as before.
- What reads the list: `liveNodes` (status, upgrade, health, the back office's servers, the worker's watch, `cache rebuild`, and which servers' memory and lost work are shown), the report of workspaces' processes, `serversRunning`, and `besideOlder`. Each asks after servers, so none needed a change. `besideOlder` has the comment planned.
- **What protected the site did rest on the list, in one place:** `restoreBackup` put a SQLite database back in place only where a server had been seen, and replaced the file otherwise. It now asks SQLite as well whether anything has the file open (`openElsewhere`), so a command at work is safe without being listed.
  It also covers a server too busy to say it is there. The write gate reads `schema_state` and the pause, and the announcement of an upgrade is a row of its own, as the plan says.

Not in the pairs and sequences of `938`: no operation is added or changed.

**The `beside` jobs asked nothing of the list,** so their passing would not have shown the last criterion. `scripts/release-beside.ts` now runs `crombolo status` with the candidate once it has upgraded the database, and fails unless it names the older server and renderer, and nothing else: two commands of the candidate's ran just before it. Run in docker on 2026-12-31 beside 0.116.0, on Postgres, with this branch as the candidate (0.117.1): the step passes, and so does the rest of the trial. It runs in CI for every release from here on.

Tried on SQLite and Postgres.
