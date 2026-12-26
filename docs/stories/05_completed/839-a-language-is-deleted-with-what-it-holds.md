# 839 — A language is deleted with what it holds, once someone has seen what goes

**Epic:** I — Hardening · **Priority:** should · **Size:** M · **Release:** 0.114.0
**Depends on:** 838

## Story

As an administrator retiring a language, I want to be shown everything that goes with it and then delete it in one
step, so that I need not clear it from each page and media item first.

## Context

Story `838` refuses a language that anything uses, and a site with years of pages in one has no practical way to clear
it: earlier versions count too. **Decided** (2026-12-26): a dialog says what goes, and an administrator confirms.

**The design** was approved on 2026-12-26. It is deleted for good, and the dialog says so. A user group limited to that
language alone is named as left with no language, and doesn't stop the delete.

**Also decided** (2026-12-26): what is still kept in the language for a type that no longer varies, which nothing shows or
counts today, goes with it and is in the counts.

## Acceptance criteria

- [x] The design is approved.
- [x] Deleting a language in use says how many pages, how many of them live, Library items, media items and files,
      dictionary words, host names, schedules and user groups are affected, and asks. Only an administrator may go on.
- [x] Confirmed, all of it goes in one transaction, files after it, and every other language is untouched.
- [x] Values and names kept in it for types and properties that no longer vary are counted and deleted too.
- [x] The default language, and one another falls back to, are refused as now.
- [x] A page live only in that language is named before it is taken down.
- [x] Refused while a scheduled or waiting workspace holds changes in it, saying which.
- [x] Menus, search, the sitemap and the Delivery API follow at once.
- [x] `crombolo languages remove` does it with `--accept`, says the same with `--dry-run` and `-o json`, here and with
      `--profile`, each run by a test.
- [ ] `docs/data-model.md` says so, with tests on SQLite and Postgres and release notes.

## Implementation

- `languageHoldings` (`packages/data/src/repositories/language-use.ts`) counts what uses a language, kept values of types that
  no longer vary included, with `seen`, which changes with any of it. `languageHeldBy` names the workspaces waiting, approved
  or scheduled that hold anything in it.
- `dropLanguage` (`language-removal.ts`) deletes it all in the transaction of `LanguageRepository.delete`, which takes the
  counts again under the Schema, MediaTree and ContentTree locks and answers with the new ones where `seen` differs. Files
  go after the commit. No migration.
- `packages/server/src/language-deletion.ts` answers `languages/{iso}/deletion` and `DELETE languages/{iso}?seen=`, for
  administrators, for the back office and the remote protocol (`language-deletion`). It writes `languages.ts`, `domains.ts`
  and the user groups' files without the language, each recorded as a change. The Management API still refuses one in use.
- `language-delete.js` in the back office stands in for Umbraco's delete of a language: the approved dialogs in Main for an
  administrator, Umbraco's own for a language nothing uses and in a workspace.
- `crombolo languages remove --accept deleted`, here and with `--profile`. `docs/data-model.md`, "Deleting a language".
- Tests: `language-deletion.test.ts` (every row of the other languages before and after), `language-deletion-cli.test.ts`,
  `language-delete-dialog.test.ts`, `browser/language-delete.browser.ts`.
