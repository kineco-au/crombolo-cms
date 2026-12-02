# 483 — A bundle's paths are read one way

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As the owner of a site, I want a bundle's code to be recognised whatever way its path is written, so that a file that would run is never installed as if it were data.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-03.

`parseCarries` refuses only `..` (`load.ts:429-444`). `schema/migrations//evil.ts` matches neither `isMigration` (`bundle-sections.ts:129`) nor the extension check (`load.ts:597`), so the install-code refusal never fires, and the file is written to `schema/migrations/evil.ts` and imported at the next boot or schema check. `schema/Migrations/x.ts` does the same where the file system ignores case. The low finding S2026-12-02-24 (backslashes on Windows) is the same reader.

## Decisions (2026-12-02)

- **A bundle's stylesheet that loads a module is code, as a change's is (story 481).** A
  bundle carrying a stylesheet with an `@plugin` or `@config` line, or a file such a line
  names in the site's stylesheets or the bundle's own, carries code: it needs install
  code, and a site that does not install code while it runs refuses it, as it does a
  bundle with templates (story 336). Until now it needed only apply-structure.
- **A path not in its normal form is a problem, not dropped.** Today `parseCarries` leaves
  out a path it does not like and reads the rest; the bundle is refused instead, naming it.
- **Code is told on the path as it will be written, whatever its case.** `Migrations/x.ts`
  is a migration: on a file system that ignores case it lands in `migrations/`.

## Plan

1. **One rule for a path** (`packages/transfer`): `isPlainFilePath`, written for 481, moves
   beside the bundle model and is held on every path in `carries`, on media keys
   (`isSafeKey`) and on `public.json`'s paths. An empty, `.` or `..` part, a backslash, a
   NUL or a leading slash is a load problem naming the file. This also settles the scan's
   low finding S2026-12-02-24 for these readers.
2. **Migrations** (`packages/server/src/bundle-sections.ts`, `packages/transfer/src/load.ts`):
   `isMigration` and the extension check match without regard to case, on the normal path.
3. **Stylesheets** (`bundle-sections.ts`): `stylesheetCodeChanges(config, carried)`, built on
   481's `stylesheetModules` and the same resolution as `codeFilesOf`, joins the code lists
   in `remote.ts` (`applyBundle`) and `bundle-install.ts` (the install's own gate), so the
   refusal, `installs-elsewhere` and the `code` list a dry run answers all include them.
4. **Tests:** a bundle with `schema/migrations//x.ts`, `schema/migrations/./x.ts` and
   `schema/Migrations/x.ts` refused or counted as code, at check and install, for a site
   bundle and an extension; a media key and a public path with a `.` part refused; a bundle
   stylesheet with `@plugin`, and a script one points at, needing install code; an ordinary
   bundle, stylesheet and script as before.
5. **Docs:** `content-transfer.md` (what a bundle's paths may be, what counts as code),
   `remote-protocol.md` (the permissions table: stylesheets that load a module), release
   notes under Security with an upgrade note, the scan report.

No migration and no data-layer change: the SQLite suite, and the integration suite since
the bundle reader is the command line's too.

## Acceptance criteria

- [x] A carried path not already in its normal form (an empty or `.` segment, a backslash, a NUL, a trailing slash) is a load problem naming it.
- [x] Whether a path is code is decided on the path as it will be written, without regard to case.
- [x] A bundle whose migration is hidden either way is refused without install code, at check and at install, for a site bundle and an extension.
- [x] A bundle whose stylesheet has an `@plugin` or `@config` line, or that carries a file one names, needs install code, and is listed as code by a dry run.
- [x] A media key and a public path are held to the same rule as a carried path.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **One rule for a path:** `isPlainFilePath` moved to `packages/transfer/src/paths.ts`, and
  held on every path in `carries` (`parseCarries`, now a load problem, not a path left out),
  on media keys (`isSafeKey`) and on public files (`isPublicPath`). A check or an install
  of such a bundle reads nothing from it.
- **Migrations:** `isMigration` and the extension check match whatever the folder's case.
- **Stylesheets:** `stylesheetCodeChanges` (`bundle-sections.ts`), on the pieces 481's
  `change-code.ts` now shares, in `applyBundle`'s code list (`remote.ts`) and in the
  install's own gate (`bundle-install.ts`), which takes it as it takes templates: with
  install code or `installTemplates`, on a site that installs code while it runs.
- **Tests:** `tests/bundle-install.test.ts` (a doubled slash and a dot part refused at load,
  check and install; `Migrations/` counted as code; a stylesheet loading a module and the
  module refused unasked, refused where installs are off, installed when asked, and the
  module alone code once the site's stylesheet loads it); `tests/change-files.test.ts`
  (public paths).
- **Docs:** `content-transfer.md`, release notes with an upgrade note, the scan report.
- **Also settles** the scan's low finding S2026-12-02-24 for the bundle reader; `tar.ts`'s
  own check is as it was.
