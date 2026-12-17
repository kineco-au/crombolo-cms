# 628 — A page stays live when its type starts varying by language

**Epic:** C — The backoffice, end to end · **Priority:** must · **Size:** M
**Depends on:** 599

## Story

As a site owner adding a second language, I want my pages to stay live in the language they were
written in, so that making a type vary by language never takes a page off the site.

## Context

Found 2026-12-16, trying the commands of story `613`'s walkthrough A second language on a new site
with one published English page:

- **After the type and its title vary by language,** the page is served with an empty title.
- **After a Spanish version is published,** the page's address answers 404: English is not published.
- **After the next English edit,** the page is named "Inicio", so `/Home` no longer finds it.

Story `599` carries a property's values to the default language as its type is saved. The page itself
is left without a language: no name in one, and none it is published in. The values are carried by the
languages a page is live in, so with none, what is live is not carried either.

## Decisions

Taken 2026-12-17:

1. **As a type starts varying, each of its pages becomes a page in the default language:** its name is
   that language's, and it is published in it if it was live. This is what Umbraco does. Done as the
   type is saved, in its transaction, before the values are carried.
2. **A type that varied before** and does again keeps each language's name. A page renamed or published
   while it was shared gives that to the default language, and one unpublished then is published in none.
3. **Pages already caught** are put right by a migration. A page with no language yet is given the
   default one as above. One that has another language and has lost the default one gets its name back
   as a draft: the site has been without it, so a person decides when it goes live.

## Acceptance criteria

- [x] Each case in Context is reproduced by a test before it is changed.
- [x] Making a type vary by language, in the back office, by `crombolo types` or by a schema sync,
      leaves every live page serving its name, address and text, and every draft a draft.
- [x] Publishing another language afterwards leaves the default language live.
- [x] A page renamed, published or unpublished while its type did not vary is right when it does again.
- [x] A page changed in a workspace keeps its name and state there, and merges with no conflict.
- [x] Library items behave the same.
- [x] The migration puts right pages already caught, as decision 3 says, and leaves others alone.
- [x] `crombolo content update --culture` for a language the page is not in says to give `--name`,
      where it saved the text with no page to show it.
- [x] Pages in several languages have tests of their own beyond these: publishing and unpublishing one
      language, names, addresses, copies, restores, search and workspaces.
- [x] Unit tests pass on SQLite and Postgres, and the release notes and `docs/data-model.md` have it.

**No new CLI command:** `crombolo types update --vary-by-culture` makes the change.

## Built

2026-12-17.

- **A type starting to vary** is `carryTypeLanguage` in `packages/data/src/repositories/language-setting.ts`,
  called by the type's save before its values are carried. The node that saved it and the others read
  their pages again. `docs/data-model.md`, "When a type changes", has the rules and the times measured.
- **A type that varies in one workspace alone:** the workspace's types decide for its pages, and a
  page first changed there is given the default language (`#startedVarying` in `documents.ts`).
- **Migration 130** `AddDefaultLanguagePages` is decision 3.
- **`content update --culture`** is refused without `--name` where the page is not in that language.
- **Limit:** a page already caught whose draft differed from its live text has no live name of its own
  until it is published again.

**Found on the way, and put right:**

- **A merge published every language a page was live in,** once one was published in the workspace: the
  others' drafts went live, and one taken down in the site meanwhile came back. It publishes those the
  workspace published, and one the site took down since is accepted first
  (`unpublished-since:<key>:<language>`).
- **`crombolo schema check`** called a required value missing where the change itself brings it across.

**Tests:** `page-starts-varying`, `page-starts-varying-cli`, `pages-in-languages` and
`workspace-languages` (`tests/support/language-site.ts` is their site). Unit and integration suites
passed on SQLite and Postgres.

Two tests failed under load in the first full runs. Neither was from this story, and both were faults of
the product, put right with it:

- `commerce-catalogue`: the redirect tracker compared a renamed page's addresses as a reader sees them,
  who after 50 ms is given the pages from before the change, so no redirect was written. It waits for
  the rebuilt pages now, as a renamed product's does.
- `email-settings`: a read begun before a save was taken for the read after it.
