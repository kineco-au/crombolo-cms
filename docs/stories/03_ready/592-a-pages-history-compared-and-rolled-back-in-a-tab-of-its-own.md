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
