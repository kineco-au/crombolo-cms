# 485 — A users file is an administrator's, on the command line too

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As an administrator, I want a users file imported, exported or reverted only by an administrator wherever it is done, so that the Users section alone is never a way to make one.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-06.

`users import`, `export`, `revert` and `runs` declare `section = 'users'` and no `adminOnly` (`commands/users/import.ts:39`), where the remote route requires an administrator and `site import` declares it. The local path names no importer (`operations/commands.ts:336`), so with `--update` the person importing is not protected.

## Acceptance criteria

- [x] The four commands refuse a signed-in person who is not an administrator, as `site import` does.
- [x] A local import passes the person as importer, so their own account is never changed.
- [x] An ungated command line (no sign-in required) works as before.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **Commands:** `adminOnly` on `users import`, `export`, `revert` and `runs`
  (`packages/cli/src/commands/users/`), so the gate refuses a signed-in person who is not an
  administrator with "is for administrators", as `site import` does.
- **Importer:** a local `users import` passes the signed-in person as `importer`, so
  `--update` leaves them as they are (`importer-kept`); with no sign-in there is none.
- **Tests:** `tests/cli-access.test.ts` holds the four commands to administrators; the
  gate's refusal and `importer-kept` were covered already.
- **Docs:** `content-transfer.md` ("A users file"), release notes, the scan report.
- SQLite suite green but for four `extension-root.test.ts` timeouts under load, which pass
  alone; no data-layer change, so Postgres not run.
