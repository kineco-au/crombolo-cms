# 710 — A sealed site file imports into a merge-only Main

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** —
**Depends on:** 695, 700

## Story

As a host importing a site file whose content is sealed with a passphrase, into a site whose Main
takes changes only by a merge, I want it staged into a workspace and merged as any other import
is, so that a sealed export can still be brought into such a site.

## Context

Found by another session while running 0.106.0.

- **What was seen.** `contentImport(config, { bundle: <sealed site file>, passphrase, replace:
  'replace', replaceFiles: true, resolveAll: 'take-bundle', publish: true, stage:
  importStager(config, { merge: true }).stage })`, on a site with `mainMergeOnly`, is refused with
  `sealed`: *Its content is sealed: export it with its content open.* The same import into a site
  that isn't merge-only is taken, and on 0.105 it was taken on both.
- **Why.**
  - `installBundleContent` (`packages/server/src/bundle-install.ts`) opens the sealed set with the
    passphrase (`openBundle`). That gives the opened set and an `openBlob` that decrypts each
    media file.
  - What it hands the stager (`ImportToStage`, `packages/server/src/import-staging.ts`) is only
    the bundle's `payloadDir`, with no passphrase and not what it opened.
  - Staging (`stageSite`, `packages/server/src/change-transfer.ts`) loads the bundle again from
    that folder, finds it sealed, and refuses it.
- **Why it shows now.** Under merge-only every import is staged (stories 695 and 700), so a sealed
  import always reaches the refusal. Before 0.106, a merge-only Main didn't exist, and an
  unstaged import opens the set itself.

## Decision

Maintainer, 2026-12-21: **the stager is given the content as opened.** `ImportToStage` carries the
opened set and its `openBlob`, and staging reads those rather than loading the folder again. An open
file is staged as now. The passphrase stays in `contentImport` and goes no further.

## Acceptance criteria

- [x] A test, failing first: a sealed site file with the right passphrase imports into a
      merge-only Main through the stager, staged and merged, its pages and media as an open
      file's are.
- [x] A wrong or missing passphrase is refused as it is without the stager, in the same words,
      before anything is staged.
- [x] Nothing staged or recorded carries the passphrase: the workspace, its staged changes, the
      change record, the audit log and the log. A test checks it.
- [x] Media in a sealed file arrive decrypted in the workspace and in Main after the merge.
- [x] Tests on both databases. The release notes carry it under `### Fixed`.

## Implementation

- `ImportToStage` (`packages/server/src/import-staging.ts`) carries `opened: StagedContent`, the
  set as the import read it and its `openBlob`. `StagedContent` is exported from
  `@crombolo/server` beside it.
- `installBundleContent` (`bundle-install.ts`) and `crombolo start`'s bundles (`serve.ts`), the
  two places that stage, pass the set `readBundle` opened and its `openBlob`. For an open file
  that is the set as loaded and an `openBlob` that changes nothing, so it is staged as before.
- `stageSite` (`change-transfer.ts`) takes `opened` and reads its set in place of the folder's;
  the folder is still read for its section files and media files' paths, which are not sealed.
  Each media file it carries is passed through `openBlob` before it is held for the workspace,
  so it arrives decrypted there and in Main after the merge. Given no `opened` (the remote's
  site staging), a sealed folder is still refused `sealed`.
- The passphrase goes no further than `readBundle`: `openBlob` closes over the key it derived,
  and nothing given to the stager names the passphrase.
- A wrong or missing passphrase was already refused before staging (`readBundle`, and the
  sealed check at the top of `installBundleContent`), so its words are unchanged.
- Tests: `tests/import-merge-sealed.test.ts`. The sealed file staged and merged is compared with
  the same site exported open and imported the same way (pages, Home's value, the photo's
  bytes); one left in its workspace holds the photo decrypted; a wrong and a missing passphrase
  are refused in the same words with and without the stager, with no workspace made; and every
  row of every table, the console and the log files, at debug, are searched for the passphrase.
- Failing first: with the fix's five source files checked out from before it, the file ran
  1 pass, 3 fail. The three that import with the right passphrase failed with the `sealed`
  refusal, *Its content is sealed: export it with its content open*. The wrong- and
  missing-passphrase test passed, as those were refused before staging already. With the fix,
  4 pass.
- Runs, after merging main at 867404c19: SQLite unit suite 7847 pass, 30 skip, 0 fail; integration
  suite on SQLite 155 pass, 2 skip, 0 fail. Postgres runs in CI.
