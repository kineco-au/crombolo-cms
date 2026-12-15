# 592 — A page's history, compared and rolled back in a tab of its own

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M
**Depends on:** —
**State:** done

## Story

As an editor, I want a page's history in one place, showing each version with what changed
in it and who changed it, so that I can compare any two versions and bring back a whole
version or just the properties I need, without piecing it together from the Info tab and
the rollback dialog.

## Context

Read 2026-12-15, not run.

- **The Info tab's History box** is Umbraco's (`Umb.WorkspaceInfoApp.Document.History`,
  `audit-log/info-app` in the client). It lists audit entries (saved, published, by whom)
  from `GetDocumentByIdAuditLog`, and says nothing of what changed.
- **Umbraco's Rollback dialog** (`rollback/modal/rollback-modal.element.ts`) lists versions
  and shows one against the current version as a word diff. It restores a whole version.
- **Rollback ignores the language.** The dialog sends `?culture=`, but
  `PostDocumentVersionByIdRollback` (`handlers/document.ts`) and
  `PostElementVersionByIdRollback` (`handlers/element.ts`) call `operations.rollback` with
  the version alone, so every language of the version is restored.
- **The command line** has `content history` (versions, newest first, with who, the kind,
  and which is the draft, live or kept) and `content history show --diff`, which compares
  a version with the draft (`pageHistory`, `pageVersion` and `diffValues` in
  `packages/server/src/undo.ts`). Nothing compares a version with the one before it, or
  any two versions.
- **Our own back-office screens** add workspace views and info apps from the plugin, and
  replace Umbraco's with `overwrites` (`members-managed.js`, `bundle-editor.js`), with no
  change to the fork.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **A History tab of its own** on a page's and a Library item's workspace, beside Content
   and Info, rather than replacing the Info box or changing Umbraco's element in the fork.
2. **Rollback restores a whole version, or chosen properties.** A whole version in one
   language or all of them; or only the properties ticked in a compare. Either way it
   writes a new draft and publishes nothing, and the list records it as a rollback.
3. **Umbraco's History box on the Info tab is hidden.** The tab shows those events too, so
   there is one history.
4. **Pages and Library items.** Media keeps Umbraco's Info box: its history is mostly files
   replaced, which a property compare shows poorly, and it has no rollback.
5. **Rolling back one language leaves shared properties alone.** Restoring French brings
   back French text and the French name only. Properties shared by every language keep
   their value; where they differ, the compare lists them under "All languages", to be
   ticked and restored on purpose.

6. **The design** (2026-12-15, https://claude.ai/artifact/RK6S7QgPVMHpRUTxAr5Thc):
   - The list's filter is a "Show" list holding any number of languages: All languages,
     Shared by all languages, then each of the site's languages by name.
   - **One language shows that language alone:** the versions and events that touched
     it, each with only its own changes; "Live" for that language; the compare's table
     for it; "Restore <language> as draft". Shared properties are shown under "Shared by
     all languages" and "All languages", not beside one language.
   - Each version but the draft has **"Restore as draft"**; the list shows no kind
     (saved, published, rolled back). The compare's buttons are "Restore <language> as
     draft", "Restore all languages as draft" and "Restore N ticked as draft".
   - **A draft with unpublished changes in a language being restored is confirmed
     first:** the dialog names what is unpublished, when and by whom, says restoring
     replaces it and it stays in the history, and its button is "Replace draft and
     restore". With nothing unpublished in the way, the button is "Restore as draft".
   - A language the editor may not edit refuses a whole restore by name, and offers
     the languages they may.
7. **The site decides what history to keep, not the editor.** No Keep box on the tab.
   Cleanup keeps, besides what it keeps today (the draft, the live version, a
   workspace's starting point, anything inside the keep-all window): every version that
   was ever live in any language, every version an approval was given for, and every
   version a change or transfer recorded. A save it removes leaves a record (when, who,
   kind, and the properties it changed in each language) that the tab lists in place,
   without restore or compare, so the history has no gaps. Umbraco's "Prevent cleanup"
   and `content history keep` stay for compatibility; nothing of ours asks for them.

## Plan: across languages

Read from the code 2026-12-15, not run.

**What a version is.** A version is a page-wide event (`content_version`). Values carry
their language (`property_value.language_id`, null for a shared property), and a save
appends only what changed, so the event says which languages it touched. Each version also
copies every language's name (`content_version_culture_variation`). Each language's live
version is `document_culture_variation.published_event_id`. So:

1. **What changed in a version, by language.** For event N: the `(property, language)`
   keys with a value row at N, plus each language whose name differs from the version
   before. Shown grouped: "French: Title, Body · All languages: Hero image". Read in one
   query over the page's rows, not one version at a time.
2. **What a publish covered.** A publish or unpublish writes no values, so its languages
   are not in the data. A migration adds `content_version_language(version_id,
   language_id)`, written by publish, unpublish, schedule and rollback events from then
   on. An event from before it shows no languages, as today. Named in the release it
   ships in.
3. **Live, per language.** A version is marked live in each language whose
   `published_event_id` is at or before it with no later publish in that language: "live
   in English, French". The draft is the latest event, as now.
4. **Following one language.** The tab's "Show" list starts at the workspace's language
   (Umbraco's language selector). One language lists the versions and events that
   touched it, and only its changes; "Shared by all languages" those that changed a
   shared property; "All languages" everything. On a page that does not vary, the list
   is not shown and nothing is grouped.
5. **Compare.** Two versions, in the language chosen: that language's name and values,
   and the shared properties, each read as of its event (latest per key at or before
   it). "All languages" compares each language in turn, shared properties once. A
   language the page was not in at a version shows as "not in this language then".
6. **Blocks that vary inside a shared list.** A shared block list whose blocks vary by
   language keeps each language's values inside one value, with `expose` saying which
   blocks show in which language (`exposedIn` in `packages/render/src/values.ts`). The
   compare reads such a value as the language chosen sees it: its blocks, their values
   in that language, and the shared block values.
7. **Rolling back one language.** For each key in that language, the value as of the
   version, appended under a `rollback` event as now; the language's name restored; its
   `content_version_language` row written. Shared properties are left as they are. In a
   shared block list with varying blocks, only that language's values and `expose` entries
   are replaced, and the rest of the value is kept, so the other languages' text and the
   list's shared structure stand. A block the language had then that no longer exists is
   put back for that language alone; a block added since stays, hidden from it.
8. **Rolling back all languages** is today's whole rollback, plus the
   `content_version_language` rows.
9. **Rolling back chosen properties.** The units are `(property, language)` pairs ticked
   in a compare, a shared property being `(property, none)`. Written as 7, one event.
10. **Who may.** Today's rollback checks the rollback permission and nothing of languages
    (`operations.rollback`), so an editor of French alone can bring back English. Every
    rollback checks the languages it writes against the editor's
    (`languagesAllowed`), and is refused, naming them, when any is not theirs. A whole
    rollback writes only the languages that differ, so it is allowed when those are
    theirs. A shared property follows today's save: anyone who may edit the page. Umbraco
    19's per-group rule for shared content comes with the move to its client (story
    `277`).
11. **The Management API's rollback** passes `?culture=` through as 7, so Umbraco's own
    dialog, where it still shows, restores one language as it asks to.
12. **The command line.** `content history --culture` follows one language as 4;
    `content history compare --culture`; `content rollback --culture` as 7, and with
    `--property` as 9, where `--property hero` names a shared one.
13. **Tests,** on both databases: a page in two languages saved in each, the changes per
    version, a publish in one language, compares per language and in all; rollback of one
    language leaving the other and the shared properties; a varying block list rolled back
    in one language; an editor of one language refused for the other; and an invariant page
    unchanged in behaviour.

**Risks.**
- **Item 7's merge inside a block value** is the hard part: it must keep the value valid
  for the type (`block-validation.ts`) in every language. It is tested on its own before
  the tab uses it.
- **The list's query** over a long-lived page: grouped by event, paged by event, with an
  index on `property_value(node_id, event_id)` if the plan's reads show it is needed.

## Plan: what is kept

Read from the code 2026-12-15, not run.

14. **Cleanup's pins** (`#cleanupNode`, `packages/data/src/repositories/documents.ts`):
    today the draft, the current live version (`document_version.published`),
    `prevent_cleanup` and a workspace's `base_event_id`. Added: every event that was a
    publish (`content_version.kind`), each language's `published_event_id` past and
    present, the versions an approval request names, and those a change's or
    transfer run's records name. The re-pointing of value rows a kept version reads
    stays as it is, so every kept version reads what it did.
15. **A removed save's record.** A migration adds `content_version_record(node_id,
    version_id, kind, version_date, user_id, workspace_id)` and
    `content_version_record_change(record_id, property_type_id, language_id)`, written
    by cleanup in the transaction that removes the version, from its value rows before
    they are re-pointed or deleted. The tab and `content history` list records among the
    versions by date; a record has no id that `show`, `compare` or `rollback` take.
    Records go when the page is deleted for good, as its versions do.
16. **Shown as.** A record is a lighter line: when, who, and its changes by language; no
    restore button, not selectable for compare. `content history` gives it `kind` and
    `restorable: false`.
17. **Tests,** on both databases: a page published, saved, published again and aged past
    every window keeps both published versions and records every save between; a
    version an approval named stays; a version a change recorded stays; every kept
    version reads after cleanup what it read before, as today's cleanup tests check.

## Acceptance criteria

- [x] A page and a Library item each have a History tab. It lists the versions newest
      first, each with when, who, what kind (saved, published, rolled back), and the
      properties that changed from the version before it, by name and language. It also
      lists the events that make no version (published, unpublished, scheduled, sent for
      approval, approved), from the audit log, and the saves cleanup removed, as
      records that cannot be restored. It is paged, and marks the draft and what is live
      in each language.
- [x] Any two versions are compared side by side, property by property and per language,
      with text differences marked within the text and blocks compared block by block.
      Comparing with the draft is the default.
- [x] From a version, an editor restores it whole, in one language or all, or ticks
      properties in a compare and restores only those. The result is a new draft;
      nothing is published. The editor needs the page's rollback permission and the right
      to edit each language touched.
- [x] The list filters by one language, shared properties, or all languages, holding any
      number of languages; one language shows only that language's versions, events and
      changes.
- [x] Restoring is "Restore as draft"; a restore that would replace unpublished changes
      in a language it restores asks first, naming them.
- [x] Cleanup keeps every version that was ever live in any language, every version an
      approval was given for, and every version a change or transfer recorded; each
      save it removes leaves a record the tab and `content history` list. The tab has no
      Keep box.
- [x] Umbraco's History box no longer shows on the Info tab of a page or Library item;
      media's is unchanged.
- [x] The Management API's rollback honours `?culture=` for pages and Library items, so
      Umbraco's own dialog restores one language as it asks to.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `content history` gives each version's changed properties;
      `content history compare <page> <version> [<version>]` compares two versions, or
      one with the draft; `content rollback` takes `--culture` and `--property`
      (repeatable) to restore part of a version; `content history` lists removed saves'
      records. `content history keep` is unchanged.
      Library items are named `library:/…` as the other content commands take them.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [x] Unit tests for the changes between versions, the compare and partial rollback on
      SQLite and Postgres; the tab's own logic in the back office's unit tests.
- [x] `docs/features.md` and the content guide say what the tab does; the release notes
      list it.

## Implementation

- **Migration 122, `AddVersionHistory`** (`packages/data/src/schema/version-history.ts`):
  `content_version_language`, `content_version_record`, `content_version_record_change`.
- **Data** (`repositories/documents.ts`): `history(key)` gives each version's changes per
  language (names as `@name`), the languages it published or brought back, what is live in
  each language, and cleanup's records. `rollback(version, { scope })` restores whole, by
  `cultures` or by `properties`; `rollbackPlan` says which languages it writes, which
  `operations.rollback` and the Library's check against the editor's
  (`rollbackRefusal`, `policy.ts`). A shared block list's one language is merged by
  `restoreBlockLanguage` (`block-languages.ts`). Cleanup pins every publish, each
  language's live version, approvals' versions and changes' versions, and records each
  save it removes.
- **Server** (`page-history.ts`): `itemHistory` (pages and Library items, filtered by
  language, with audit-log events and paging) and `compareVersions` (a shared block list
  read as the chosen language sees it). The remote's history routes (`remote-undo.ts`) gained
  `show`, `skip`/`take`, `compare`, and a rollback scope, for Library items too; the back
  office reads the same routes at `<backoffice>/crombolo/api/history/`.
- **Back office:** `history-tab.js`, `history-model.js`, `history-client.js`,
  `history-views.js`; the old Info box (`page-history*.js`) and its browser test are gone.
- **Command line:** `content history --culture`, `content history compare`, `content
  rollback --culture --property`, each with `library:/…` and `--profile`.
- **Tests:** `tests/page-history.test.ts` (data, API, refusals, `?culture=`, cleanup, block
  merge), `tests/history-tab.test.ts` (the tab's logic), `tests/history-cli.test.ts` and the
  hosted case in `tests/undo-cli.test.ts`.
  `tests/browser/history.browser.ts` opens the tab, compares, and restores one language.
- **Blocks** are compared one at a time, matched by key (`blockDiff`, `history-model.js`):
  changed, added, removed or moved. A shared list whose blocks vary is read in the chosen
  language; in all languages, each one's text is named with its language and each block
  says where it shows (`blocksAsSeen`, `page-history.ts`).
- **Left as is:** the audit log does not record languages, so events show under every
  language; which languages a publish covered before the migration is unknown.

## Notes
