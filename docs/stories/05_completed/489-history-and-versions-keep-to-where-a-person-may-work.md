# 489 — History and versions keep to where a person may work

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As an administrator who held an editor to one part of the site, I want the history of pages elsewhere closed to them, so that drafts and past values are not read around their start node.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-10.

`content/{key}/history`, `content/versions/{n}`, `versions/{n}/keep` and rollback ask for the Content section only (`remote-undo.ts:200-212`). Version ids count up from 1, so every page's versions can be walked. `content-items/{ref}` already checks the page's path.

## Acceptance criteria

- [x] Each of the four checks the caller's access to the version's page, and answers as if it were not there otherwise.
- [x] An editor held to a branch reads and rolls back within it as before.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## Decisions (2026-12-02)

- **The recycle bin is in this story** (asked): its list had the same gap.
- **The bin belongs to whoever starts at the root,** pages and media each by their own
  start nodes. That is the rule a restore already held (`mayAt(…, 'bin')`,
  `mayChangeMedia(…, 'bin')`), so the list now shows only what its reader could restore.
  The plan's first thought, showing an editor the deleted items that were under their
  branch, would have listed things they cannot put back.

## What was built (2026-12-02)

- **`maySeePage`** (`packages/server/src/remote-undo.ts`): the page's chain against the
  person's document start nodes, as `content-items` asks. History, a version, keep and
  rollback answer 404 outside it, the same as for one that does not exist.
- **`startsAtRoot`:** the bin's list leaves out a kind its reader does not start at the
  root of (403 when that kind is named), and a restore of one is a 404 before the
  operation.
- **Tests** (`tests/remote-undo-access.test.ts`): an editor held to one page: another
  page's history and every version of it 404 for reading, keeping and rolling back, no
  draft text in the answer, nothing rolled back; their own page's history, version, keep
  and rollback as before; the content bin refused, the unnamed list without the deleted
  page, a restore 404, and the administrator's restore still working.
- **Docs:** `remote-protocol.md`, release notes, the scan report.
