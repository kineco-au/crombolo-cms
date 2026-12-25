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

- [ ] Reproduced first by a test with two servers on one database.
- [ ] A saved setting, a secret one included, is what the extension reads on every server, with no restart of the site.
- [ ] One that does not start with its new settings says why, as turning it on does, and the settings are kept.
- [ ] One that is off or not granted stays so.
- [ ] A setting saved in a workspace starts nothing again until it is published.
- [ ] `crombolo extension settings`, in the site's folder and with `--profile`, does the same and says so. No new operation, so no new command.
- [ ] Tests on SQLite and Postgres; `docs/bundles.md` and the release notes.
