# 1111 — A command isn’t counted as a server still running

**Epic:** B — Packaging and upgrades · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As someone upgrading a site, I want only its servers named as still running, so that I’m not sent to stop a command that ended a moment ago.

## Context

Found on 2026-12-30 by the trial of `954`, which upgrades a site that has been lived in. Not new in 0.117.0.

A `crombolo` command that opens the database is counted as a server for a minute after it ends (`packages/server/src/schema.ts`). `crombolo upgrade` and `crombolo status` name each as “still running”. It may make an upgrade that stops servers wait longer than it need; that wasn't tried.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] `crombolo status`, `crombolo upgrade` and `crombolo restore` name the servers that are running, and no command, ended or not.
- [ ] A command that writes while an upgrade or a restore is under way is still held or refused as now: what protects the site doesn't rest on the list of servers.
- [ ] An upgrade that waits for servers to stop waits for no command that has ended, shown by a test that runs a command and then the upgrade.
- [ ] A server of 0.116.0 beside one of 0.117.0 is still named, shown by the `beside` jobs.
- [ ] No new `crombolo` command: it mends ones there are. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes.
