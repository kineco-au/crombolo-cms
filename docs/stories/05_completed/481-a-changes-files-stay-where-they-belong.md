# 481 — A change's files stay where they belong

**Epic:** I — Hardening · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As the owner of a site that takes changes from another, I want a change to write only the files it may, so that a permission to apply changes is never a way to install code.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-01.

`change.json` is taken as parsed (`change-bundle.ts:223`). `carriesCode` asks only whether a path starts `components/` or `site/` (`remote-changes.ts:112`), and the merge writes to `join(area.dir, …)` unchecked (`workspace-schema.ts:585-595`). A change carrying `stylesheets/../components/Evil.tsx` is not counted as code and lands as a template. An area's extensions are used when listing, never when writing.

## Decisions (2026-12-02)

- **A stylesheet's `@plugin` or `@config` is code.** The stylesheet compiler imports the
  module such a line names (`tailwind.ts:158`), and `scripts/` takes any `.js`, so a change
  carrying both runs code with no traversal. A change whose stylesheet has either line
  needs install code, as one carrying `components/` does. An ordinary stylesheet still
  travels with apply-changes alone.
- **So is a file a plugin line points at.** When a change arrives, the `@plugin` and
  `@config` lines of the site's stylesheets and of the change's own are resolved, and a
  change carrying any file one of them names is code. An ordinary `scripts/` file travels
  freely.
- **One bad path refuses the whole change**, with a 400 naming it; no file is skipped.
- **A change's `schema/` paths are held to `schemaPathOf`**, so only `.toml` in the layout:
  a value migration never arrives by change.

## Plan

1. **Reader** (`packages/transfer/src/change-bundle.ts`): `changeFilePath`, applied to every
   `files[].path` in `readChangeBundle`, the one place a change from outside is read. It
   refuses a `.`, `..` or empty segment, a backslash, a NUL, a leading slash; a path outside
   `components/`, `stylesheets/`, `scripts/`, `site/`, `schema/` and the dictionary file; an
   extension its area does not take; a `site/` path `SITE_FILES` does not match; a `schema/`
   path `schemaPathOf` refuses. The areas' rules move where both packages can read them.
2. **Merge** (`packages/server/src/workspace-schema.ts`): one `inside(area, key)` helper for
   the three joins (`sharedText`, the areas' `writeOut`, the schema write), refusing a
   resolved target outside its directory. It covers keys already stored in a workspace.
3. **Code gate** (`remote-changes.ts`): `carriesCode` on the validated paths, plus the two
   stylesheet rules above; the plugin lines are read with the compiler's own resolver.
4. **Tests:** traversal, doubled slash, wrong extension, a bad `site/` path and a migration
   refused at the reader; the merge refusing a stored bad key; a stylesheet with `@plugin`,
   and a change to a file one points at, needing install code; an ordinary change, and an
   ordinary stylesheet and script, applying as before.
5. **Docs:** `remote-protocol.md` (what a change's files may be, and what counts as code),
   release notes under Security, the scan report.

No migration and no data-layer change: the SQLite suite.

## Acceptance criteria

- [x] Reading a change refuses a file path with a `.`, `..` or empty segment, a backslash, a NUL, or outside the areas a change may carry, naming the path.
- [x] A file is refused where its extension is not one its area takes.
- [x] The merge refuses a key that is not one place before it reads or writes, so a path that got past the reader still goes nowhere.
- [x] A change carrying code by any path needs install code, as one under `components/` does.
- [x] A change whose stylesheet has an `@plugin` or `@config` line, or that carries a file such a line names on the site or in the change, needs install code; the refusal says which file.
- [x] A `schema/` path outside the layout, a migration included, is refused.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **Reader:** `isPlainFilePath` in `packages/transfer/src/change-bundle.ts`, held on every
  `files[].path` by `readChangeBundle`; `changeFileProblem` in
  `packages/server/src/workspace-schema.ts` (the area, its extensions, `SITE_FILES`,
  `schemaPathOf`), held by `unpackChange`, the one place a change from outside is read. A
  refusal is a 400 `not-a-change` naming the path.
- **Merge:** a workspace's plan refuses a key that is not one place and leaves it out, its
  apply refuses before anything is written, and `sharedText` reads nothing for one. The
  string rule is what keeps a write inside its folder, so there is no second, resolved check.
- **Code:** `codeFilesOf` (`packages/server/src/change-code.ts`) replaces `carriesCode`:
  templates, `site/` files, a stylesheet with `@plugin` or `@config`, and a carried file
  such a line names in the site's stylesheets or the change's. The refusal lists the files.
- **Tests:** `tests/change-files.test.ts` (the rules, pure) and
  `tests/changes-management-api.test.ts` (ten bad paths refused on a check and an apply
  with nothing written; a stylesheet loading a module needing Install code, a plain one not).
- **Docs:** `remote-protocol.md` ("Changes"), release notes, the scan report.
- **Not done:** a site bundle staged as a change (`changes/from-site`) is not held to
  `changeFileProblem` on arrival; its paths come from the bundle reader (story 483), and the
  merge's refusal covers a misplaced one.
