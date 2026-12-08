# 541 — A workspace opened after a conversion holds only the files there now

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** S
**Depends on:** 529, 530, 539

## Story

As an editor on a site converted from 0.92 to 0.95, I want a workspace I open after the
upgrade to hold the site's definitions as they are now, so that I can change and merge it
rather than being told it was made before 0.94.

## Context

Found upgrading a 0.92 site to 0.95.2 (2026-12-08), by the path for converting
somewhere other than the running site:

1. `crombolo upgrade definitions --no-workspaces` on a copy of the site's files (CMS 530:
   it leaves the database alone). The converted files are then put in place: `schema.ts`
   and `components/content-types|forms|workflows/…` written, every `schema/**/*.toml`
   removed.
2. `crombolo upgrade --backup-taken` (539's `upgradedFrom` lets it through).
3. The site starts on 0.95.2. Its schema store holds `schema.ts` alone, and the start-up
   log says so ("Schema read …: 1 files").
4. `crombolo upgrade definitions` on the site converts the open workspaces (529).

Every workspace opened after that, including a person's own ("Changes by …"), holds the
removed TOML files beside the new ones. The site's `workspace_file` rows for workspaces
opened at 21:57 and 22:00, after the conversion at 21:35:

```
Changes by Proof Owner | components/content-types/proofUpgrade.type.ts
Changes by Proof Owner | components/content-types/proofUpgrade.tsx
Changes by Proof Owner | components/forms/proofUpgradeForm.form.ts
Changes by Proof Owner | components/workflows/proofUpgradeApproval.ts
Changes by Proof Owner | schema/content-types/proof-upgrade.toml
Changes by Proof Owner | schema/forms/proof-upgrade-form.toml
Changes by Proof Owner | schema/schema.toml
Changes by Proof Owner | schema/schema.ts
Changes by Proof Owner | schema/workflows/proof-upgrade-approval.toml
```

So `WorkspaceFileRepository.leftBehind` finds `schema/%.toml` in each of them, and every
write in one is refused with `LEFT_BEHIND`: "This workspace was made before 0.94". No
editor can change a definition, or publish from their own workspace, until something
corrects the list.

The likely cause: a workspace's snapshot is taken from the site's file list (`site_file`,
`snapshotListed`) once it has been taken (story 493). The list was taken on 0.92 with the
TOML files. The conversion on a copy did not touch it. After the start, the list has
`schema.ts` added but the TOML files never removed. `reconcileSiteFiles` records
differences as an "outside" change, but the list still names the removed files.
`upgrade definitions` for the open workspaces (529) does not correct the list either.
The exact mechanism is for the CMS to confirm.

## Cause

Confirmed in the code. 0.92 listed `schema/**/*.toml` in `site_file` (story 493's `LISTED`
took `.toml` under `schema/`); 509 changed it to `.ts`. Reconciling sees the TOML files as
removed, but `ChangeRepository.item` updates the list only for a path `isListedSiteFile`
still takes, so they are never dropped. Every snapshot then copies them (`snapshotListed`),
and every reconcile records their removal again as a new outside change. It happens to any
0.92 site on 0.93 or later, whether converted on a copy or in place: nothing in
`crombolo upgrade definitions` touches `site_file`.

## Plan

Decided (2026-12-08): the list is put right by reconciling, with no operator step.

1. **Reconcile prunes** (`reconcileSiteFiles`, `packages/server/src/site-files.ts`): inside
   its transaction, before comparing, every listed path `isListedSiteFile` no longer takes
   (by path) is dropped from `site_file` through `SiteFileRepository`, recording no change.
   The tree moves on as for any other set; trees kept for earlier changes stay as they were.
   Runs at start-up and at each workspace open, so a list 0.95.2 left wrong is put right then.
2. **No repeat outside changes:** with the paths gone, `differencesFrom` no longer offers
   them, so opening a workspace records nothing for them.
3. **Workspaces already holding the copies** (opened on 0.95.2 after the conversion) keep
   them until `crombolo upgrade definitions` runs on the site: its pass for workspaces left
   behind (529) converts them, dropping the unchanged TOML rows and keeping the TypeScript
   files and the workspace's own changes. The test proves this; the release note's upgrade
   note says to run it. Workspaces opened before the conversion are converted as 529 set out.
4. **Tests** (`tests/site-files*.test.ts` or a new `tests/site-file-list-upgrade.test.ts`):
   a list taken with `schema/**/*.toml` (written as 0.92 did); the files converted on a copy
   (`--no-workspaces`) and put in place; the server started: the list holds no TOML path and
   no outside change names one; a workspace opened, and a person's own at their first change,
   holds none; it saves a type and merges. A workspace opened before the fix with the copies
   is put right by `upgrade definitions` and then merges. Reconciling twice records nothing.
5. **Docs:** release notes `## Unreleased` (fix, and the upgrade note for workspaces already
   affected); the story's Implementation section.

## Acceptance criteria

- [x] After a site's definitions are converted on a copy and put in place (530), a
      workspace opened on it holds only the files the site has now: no `schema/**/*.toml`
      and nothing under an old-layout folder.
- [x] A person's own workspace, opened at their first change, likewise.
- [x] The site's file list matches its files once it has started on the converted files,
      or once `crombolo upgrade definitions` has run on it, whichever the design settles on.
      A list already left wrong by 0.95.2 is put right the same way, without discarding
      anyone's workspace.
- [x] A test takes a site's file list with TOML definitions, converts the files on a copy
      as 530 does, starts on them, and opens a workspace that then saves a type and merges.
- [x] Check and tests are clean.

## Implementation

- `reconcileSiteFiles` (`packages/server/src/site-files.ts`) drops from `site_file`, in its
  transaction and before comparing, every path `isListedSiteFile` no longer takes, with no
  change recorded; `differencesFrom` leaves them out, so `siteFileDifferences` agrees.
  Reconciling runs as the site starts and as a workspace is opened (`snapshot`), so the list
  0.95.2 left wrong is put right then, and no workspace copies the TOML files again.
- A workspace 0.95.2 already opened with the copies is converted by `crombolo upgrade
  definitions` (529's pass for workspaces left behind), unchanged: conversion leaves a file
  already identical as it is, so the TOML rows go and the TypeScript files and the
  workspace's own changes stay.
- Tests in `tests/upgrade-workspaces.test.ts`, "a site whose list 0.92 took": a list taken
  with the TOML site, the files converted and the server started; a workspace and a
  person's own opened hold no TOML file, nothing records one, opening another records
  nothing, and a type saved in the workspace merges into its file. A workspace opened with
  the copies is put right by the command, keeping its change. The first fails without the fix.
- Release notes: the fix, and the upgrade note for a site with such a workspace.
