# 825 — Every server hears of an extension's changed settings

**Epic:** G — Trusting and extending bundles · **Priority:** should · **Size:** S · **Release:** 0.112.0
**Depends on:** 310, 346

## Story

As an administrator of a site on several servers, I want an extension's changed settings to reach all of them, so that it does
not go on with old settings on some.

## Context

Read in the code at 0.112.0, not yet reproduced:

- An extension with server code reads its settings when its process starts. Saving them (`setSettings` in `bundle-admin.ts`) keeps them in
  the database and says that they take effect when the site restarts.
- That a restart is waited for is a file in the site's folder (`restart-pending.ts`), so only the server that saved them knows.
- Turning an extension off and on starts a new process on every server (346), through `extensionChanged`.

## Proposed

Saving starts the extension's process again on every server, as turning it off and on does, and no restart is waited for. One that
the site's own code imports runs in the server's process, and still waits for a restart.

## Acceptance criteria

- [x] Reproduced first by a test with two servers on one database.
- [x] A saved setting, a secret one included, is what the extension reads on every server, with no restart of the site.
- [x] One that does not start with its new settings says why, as turning it on does, and the settings are kept.
- [x] One that is off or not granted stays so.
- [x] A setting saved in a workspace starts nothing again until it is published.
- [x] `crombolo extension settings`, in the site's folder and with `--profile`, does the same and says so. No new operation, so no new command.
- [ ] Tests on SQLite and Postgres; `docs/bundles.md` and the release notes.

## Implementation

- **Decided from what is stored.** `reconcile` (`server/src/core.ts`) compares the settings a process started with against those
  stored, in memory, and starts a new one where they differ. The `extensions` instruction still names the extension alone, so
  hearing late or twice is harmless, and saves close together end with the last on every server.
- **Replaced, not stopped first.** The old process serves until the new one is ready. It then finishes what it is answering, for up
  to a call's time (`ExtensionProcess.retire`), and stops; what is left then fails. Both are in memory for that while.
- **One that does not start** is off on that server, with `couldNotStart` in the answer and in Installed, as when turning it on. Its
  routes answer 404 until it starts.
- **Every way in:** the back office, the remote and the command line through `setSettings`; a published workspace or an applied
  change through the settings file's `applied` (`settings-files.ts`). Settings given with an install wait with it for the restart.
- **Servers that heard nothing** compare the settings of what they run as they finish starting, and after missed instructions.
- **Still waits for a restart, and says so:** one the site's code imports, and one whose new version is installed and waiting,
  as its code and tables come with the restart.
- **Tests:** `tests/extension-settings-live.test.ts`. No migration.
- **Not yet run:** Postgres, which CI does.
