# 470 — A published page keeps its name in each language

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** —

## Story

As an editor on a site in more than one language, I want a page I rename in my workspace to
merge without a conflict when nobody else changed its name, so that a false "conflicts to
settle" doesn't make me choose between my name and the name that was already there.

## Context

Found on 2026-11-30, on the bilingual demo: in a workspace, Blog, Contact and Features were
renamed in English and nothing else changed in Shared. The merge showed "3 conflicts to
settle", one per page, "its name in en-US", with Shared still showing the old names.

**The cause.** A page's name in each language is kept for each version, in
`content_version_culture_variation`. `DocumentRepository.publish`
(`packages/data/src/repositories/documents.ts`) writes a new version of the page, of kind
`publish`, which becomes its current version. Unlike a save, a create or a rollback, it gives
that version no names. Property values are read as of a version (the latest at or before it), so
they come through, but names are read from that one version only. On a copy of the demo's
database, all 48 publish versions of bilingual pages have no names; all 96 save versions
have them.

**What reads them, and goes wrong:**

- **A workspace merge.** A workspace starts on a page at Shared's head version
  (`base_event_id`); for a published page that is the publish version. The merge reads the
  names as begun from it (`eventFacts` in the merge's page plan), finds none, and takes the
  base as empty. Then Shared's unchanged name looks changed since the workspace began, and
  every language renamed in the workspace is a conflict. Every multilingual site using
  workspaces meets this the first time it renames a published page.
- **Search.** The index reads a page's names in each language from its current version
  (`search.ts`), which after a publish has none, so a page is not found by its name in another
  language until it is saved again.
- **Rollback.** Rolling back to a publish version copies that version's names
  (`#copyCultureVariations`), which are none.

The browser tests cover merges on single-language sites only, where a page has one name and it
is kept on the version itself (`content_version.text`), so none of them sees it.

## Acceptance criteria

- [x] **A publish keeps the names:** the version a publish writes carries the page's name in
      each language, copied from the version before it, as a rollback copies from its target.
- [x] **What is already stored is mended:** a migration gives every publish version that has no
      names those of the latest version before it of the same page that has them. It only adds
      rows, so it is an expand and the release before runs on the database (story 468). Its
      `release` is the release it ships in.
- [x] **A rename merges cleanly:** on a page in two languages, published in Shared, renamed in
      one language in a workspace, the merge has no conflict and Shared takes the new name;
      renamed in Shared too, it is the one conflict, for that language only. The same for a
      workspace begun before the fix, once the migration has run.
- [x] **Search** finds a published page by its name in each language, with no save after the
      publish.
- [x] **Rollback** to a publish version brings back the page's names in each language as they
      were then.
- [x] **Tests** on both dialects for each of the above, and the migration on a database with
      publish versions lacking names. The new migration is undone in every test rewind
      (`grep -rn "migration_history WHERE name" tests`), including the integration suite's.
- [x] **Browser tests on a bilingual site:** the browser test site has a second language
      from boot, and a new spec walks the merge, a one-language conflict, a translation
      published in a workspace, rollback and search through the back office (Plan, step 5).
- [x] **Release notes:** the fix, the migration, and that conflicts a workspace showed for a
      page's names before the upgrade go away without anything to do.

## Notes

- **Fix where the names are written**, not where they are read: every reader of a version's
  names (the merge, search, rollback, page history) would otherwise each need to fall back to
  an earlier version, and the next one would forget.
- A version a workspace writes (`#insertWorkspaceEvent`) already records its names
  (`#writeWorkspaceCultures`); only Shared's publish leaves them out. `unpublish` writes no
  version.
- The demo's "Nothing goes live by accident" screenshot, the merge view with no conflicts,
  waits on this.

## Decisions

- **2026-11-30:** the browser tests cover 470's own flows and the core of a bilingual site's
  work in a workspace (Plan, step 5), not a broad bilingual suite (preview, approvals and the
  save dialog for each language are left for later).
- **2026-11-30:** the browser test site gets Danish at boot (`tests/browser/serve.ts`), so
  every spec sees the same two-language site whatever order the specs run in.

## Plan

1. **The publish** (`DocumentRepository.publish`, `packages/data/src/repositories/documents.ts`).
   After `#insertEvent(…, 'publish', …)`, `#copyCultureVariations(head.id, eventId)` when there
   is a head, as `#rollback` does. Nothing else writes a Shared version without names: `create`
   and `#update` write them, `#rollback` copies them, `unpublish` writes no version.
2. **The migration**, 115 (`packages/data/src/schema/publish-version-names.ts`), an expand
   after `AddPushDecisionComments` in `schema/plan.ts`, exported from `index.ts`. For each Shared
   version (`workspace_id IS NULL`) of kind `publish` with no `content_version_culture_variation`
   rows, copy the rows of the latest version of the same node before it that has some. It uses
   the query builder (`check:sql` refuses hand-written SQL), a node at a time, so a large site
   does not hold one long statement. Its `release` is the version it ships in: the next
   release after 0.87.0.
3. **The rewinds.** `grep -rn "migration_history WHERE name" tests` and undo 115 in each,
   including `tests/integration` and `tests/upgrade-from-release.test.ts`'s `lastUpgrade`.
4. **Unit tests**, both dialects. `tests/workspace-merge.test.ts` merges against a database,
   but only pages with no languages so far: a two-language page is new to it. The pure plan's
   tests (`workspace-merge-plan.test.ts`) take names as given, so they cannot see this.
   - a page in two languages, published, renamed in en-US in a workspace: the merge plan has
     no conflict, and after the merge Shared's en-US name is the new one and da-DK unchanged;
   - renamed in en-US in Shared too: one conflict, `@name:en-US`;
   - a publish version has the names of the version before it;
   - search: the page, published and not saved again, is found by its da-DK name;
   - rollback to the publish version restores both names;
   - the migration: versions written without names (rows deleted to stand for an older
     release's), then the migration, then each publish version has the names before it, and
     a workspace begun on one merges a rename with no conflict.
5. **Browser tests.** `tests/browser/serve.ts` adds Danish (`da-DK`, falling back to
   `en-US`) as it boots; `variants.browser.ts` keeps accepting it as there already. A new
   `tests/browser/workspaces-languages.browser.ts`, each test on its own page of the "Variant
   page" type, made and published in both languages through the API:
   1. **A rename merges clean:** in a workspace, rename the page in English in the editor and
      save; the merge view says there is nothing to settle; merge; Shared's English name is
      the new one, Danish unchanged.
   2. **One language conflicts:** renamed in English in a workspace, and in English in Shared
      through the API; the merge view lists one conflict, its name in en-US, and not Danish;
      keep the workspace's; merged, Shared has it.
   3. **A translation published in a workspace:** a page published in English only; in a
      workspace, name it in Danish and publish Danish through the publish dialog; merge; the
      Danish page is live at its hostname, as `variants.browser.ts` checks.
   4. **Rollback:** rename the page in English in Shared and publish; in the page history,
      roll back to the version published before; both names are as they were.
   5. **Search:** the back office's search finds the page by its Danish name, with no save
      after its publish.
   The helpers `variants.browser.ts` and `workspaces.browser.ts` define (the publish dialog,
   the switch, the merge view) move to `fixtures.ts` where two specs now need them.
6. **Docs.** `docs/workspaces.md`, how names are compared in a merge: each language's name as
   begun, read from the version the workspace began at, which a publish now carries. Release
   notes as in the criteria.

**Testing:** `check`, the SQLite suite and the integration suite locally (a migration is
added); the two browser specs alone, then the whole browser suite once, since every spec now
runs on a two-language site; the commit carries `--browser-tests` so CI runs the suite and
Postgres.

## Built

- **The publish** (`DocumentRepository.publish`) copies the per-language names of the version
  it publishes onto its own (`#copyCultureVariations`), as a rollback already did.
- **Rollback** also puts the names back on the page (`#restoreCultureNames`, into
  `document_culture_variation`), which is where the editor reads them: it had copied them to
  its version only, so a rolled-back page kept the names it had.
- **One conflict for one rename.** On a page in languages, the page's own name (`@name`, only
  the default language's) is no longer a merge field beside `@name:<iso>`: the test of a
  rename both sides made found it listed twice, and the two could be answered apart.
- **Migration 115** (`schema/publish-version-names.ts`, `AddPublishVersionNames`, release
  0.88.0): one `INSERT … SELECT`, so `upgrade --plan` can show it, giving each Shared publish
  version without names those of the latest earlier version of its page that has them. It
  only adds rows; run again it adds none. Undone in the rewinds of `media-access`,
  `permissions`, `upgrade-from-release` (now `{ release: '0.88.0', steps: 66 }`) and the
  integration suite's `first-boot`.
- **Unit tests** (`tests/workspace-merge.test.ts`, "a page in two languages"), on SQLite and
  Postgres: a publish version carries the names; a rename in one language merges with no
  conflict; renamed in Shared too, it is the one conflict, `@name:en-US`; `entriesFor` indexes
  each language's name straight after a publish; rollback to the publish version restores
  both names; and the migration on publish versions stripped of names, run twice, mends them,
  after which a workspace begun on one merges a rename cleanly.
- **Browser tests.** `tests/browser/serve.ts` adds Danish at boot, so every spec runs on a
  two-language site. `tests/browser/workspaces-languages.browser.ts`: a rename merges with
  nothing to settle; a rename on both sides is one conflict, in en-US, kept from the
  workspace in the merge view; Danish published in a workspace is published by the merge;
  rollback brings back both names, as the editor shows; and the back office's document search
  finds the page by its Danish name. Without the publish fix the first, the rollback and the
  search tests fail. The rollback and search steps call the Management API the back office
  calls, then check the editor. The publish dialog and the workspace switch and buttons moved
  to `fixtures.ts` (`saveAndPublish`, `workspaceSwitch`, `workspaceControl`).
- **Docs.** `docs/workspaces.md` says how a page's names are compared in a merge; the release
  notes carry the fix, the upgrade note and the migration.
