# 915 — Children are sorted by their name in the language asked for

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.116.0
**Depends on:** 911

## Story

As an editor on a site in several languages, I want pages sorted by the names I see, so that the order makes sense in the language I work in.

## Context

Reported by people who host Crombolo, 2026-12-27, on 0.115.0. The maintainer asked for every bug found to be fixed in 0.116.0.

`PUT /document/{id}/sort-children`, `/document/root/sort-children` and the pair for media take a `culture`, and nothing reads it (`sortByField`, `packages/api-management/src/handlers/document.ts` and
`media.ts`). `sortChildrenBy` (`packages/data/src/repositories/documents.ts`) compares the first version of each item, whichever language that is, and the letters by their codes, so *Ö* comes after *Z*.
Read in the code, and seen once for media.

## Acceptance criteria

- [x] A test shows it first, for pages and media, with items whose names order differently in two languages.
- [x] Sorting by name goes by the name in the language asked for, in that language's own order; an item without one goes by the name it is shown under. With no language, by the site's default.
- [x] Sorting by the day it was changed goes by that language's version, as the list shows it.
- [x] A language the site lacks is refused, as elsewhere (`897`).
- [x] The same in a workspace, by the names it has there.
- [x] `crombolo content sort` is tried for the same, or the story says it sorts by no name. No new command.
- [x] The docs say so, with tests on SQLite and Postgres and release notes.

## Implementation

- `sortChildrenBy` (`documents.ts`) takes the language: an item's name there, else its one name for every language, else its default language's, else the first it has. Letters are ordered by `Intl.Collator` in that language, case aside.
- Both operations refuse a language the site lacks with `cultureLacking`, whatever is sorted by.
- **The day changed:** an item has one date for all its languages, which is what the list shows in each, so the order is the same in any. Nothing changed there; a test holds it.
- **Media:** Umbraco's contract gives media no `culture`, so it is an override (`overrides.ts`). Umbraco's dialog for media asks for no language, so the back office sends the one chosen under Site (`languageSortRepository`, `media-language-list.js`). The page's dialog already sent the one picked in it.
- **In a workspace** the names are the workspace's; the order shows in Main at the publish, as every reorder there does.
- `crombolo content sort` takes the pages in the order they are given and sorts by no name, so nothing changed there. There is no command that sorts media.
- Tests: `tests/sort-children-language.test.ts`, `tests/contract.test.ts`.
