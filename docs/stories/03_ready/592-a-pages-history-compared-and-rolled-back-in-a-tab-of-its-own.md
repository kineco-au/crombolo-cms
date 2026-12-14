# 592 — A page's history, compared and rolled back in a tab of its own

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M
**Depends on:** —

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
4. **Following one language.** The tab takes the workspace's language from Umbraco's
   language selector. Its list shows the versions that touched that language or a shared
   property; "All languages" shows every version. On a page that does not vary, the
   selector is not shown and nothing is grouped.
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

## Acceptance criteria

- [ ] A page and a Library item each have a History tab. It lists the versions newest
      first, each with when, who, what kind (saved, published, rolled back), and the
      properties that changed from the version before it, by name and language. It also
      lists the events that make no version (published, unpublished, scheduled, sent for
      approval, approved), from the audit log. It is paged, and marks the draft, the
      live version and the kept ones.
- [ ] Any two versions are compared side by side, property by property and per language,
      with text differences marked within the text and blocks compared block by block.
      Comparing with the draft is the default.
- [ ] From a version, an editor restores it whole, in one language or all, or ticks
      properties in a compare and restores only those. The result is a new draft;
      nothing is published. The editor needs the page's rollback permission and the right
      to edit each language touched.
- [ ] A version is kept from cleanup, or let go, from the tab.
- [ ] Umbraco's History box no longer shows on the Info tab of a page or Library item;
      media's is unchanged.
- [ ] The Management API's rollback honours `?culture=` for pages and Library items, so
      Umbraco's own dialog restores one language as it asks to.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with
      `-o json`: `content history` gives each version's changed properties;
      `content history compare <page> <version> [<version>]` compares two versions, or
      one with the draft; `content rollback` takes `--culture` and `--property`
      (repeatable) to restore part of a version. `content history keep` is unchanged.
      Library items are named `library:/…` as the other content commands take them.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests for the changes between versions, the compare and partial rollback on
      SQLite and Postgres; the tab's own logic in the back office's unit tests.
- [ ] `docs/features.md` and the content guide say what the tab does; the release notes
      list it.

## Notes
