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

- [ ] **A publish keeps the names:** the version a publish writes carries the page's name in
      each language, copied from the version before it, as a rollback copies from its target.
- [ ] **What is already stored is mended:** a migration gives every publish version that has no
      names those of the latest version before it of the same page that has them. It only adds
      rows, so it is an expand and the release before runs on the database (story 468). Its
      `release` is the release it ships in.
- [ ] **A rename merges cleanly:** on a page in two languages, published in Shared, renamed in
      one language in a workspace, the merge has no conflict and Shared takes the new name;
      renamed in Shared too, it is the one conflict, for that language only. The same for a
      workspace begun before the fix, once the migration has run.
- [ ] **Search** finds a published page by its name in each language, with no save after the
      publish.
- [ ] **Rollback** to a publish version brings back the page's names in each language as they
      were then.
- [ ] **Tests** on both dialects for each of the above, and the migration on a database with
      publish versions lacking names. The new migration is undone in every test rewind
      (`grep -rn "migration_history WHERE name" tests`), including the integration suite's.
- [ ] **Release notes:** the fix, the migration, and that conflicts a workspace showed for a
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
