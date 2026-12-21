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

## To decide when planned

1. **What the stager is given:**
   - **The content as opened:** `ImportToStage` carries the opened set and its `openBlob`, and
     staging reads those rather than loading the folder again. The passphrase stays where it is
     now, in `contentImport`, and never goes further.
   - **The passphrase:** `ImportToStage` carries it, and staging opens the bundle itself. That's a
     smaller change to staging, but the passphrase travels through one more place, where it must
     never be kept or logged.

## Acceptance criteria

- [ ] A test, failing first: a sealed site file with the right passphrase imports into a
      merge-only Main through the stager, staged and merged, its pages and media as an open
      file's are.
- [ ] A wrong or missing passphrase is refused as it is without the stager, in the same words,
      before anything is staged.
- [ ] Nothing staged or recorded carries the passphrase: the workspace, its staged changes, the
      change record, the audit log and the log. A test checks it.
- [ ] Media in a sealed file arrive decrypted in the workspace and in Main after the merge.
- [ ] Tests on both databases. The release notes carry it under `### Fixed`.
