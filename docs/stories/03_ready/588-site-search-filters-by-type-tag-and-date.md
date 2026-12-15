# 588 — Site search filters by type, tag and date

**Epic:** E — Cross-cutting · **Priority:** could · **Size:** L
**Depends on:** 273

## Story

As a visitor, I want to narrow site search by type, tag or date, so that I find a page
among many that hold my words. As whoever sets up a content type, I want to leave it, or one
of its properties, out of site search.

## Context

Split 2026-12-15 from "Search that forgives typos and filters by facet"; typos, word forms,
synonyms and counts are story `596`. Read in the code the same day:

- Site search filters by page type only. The provider interface (story `273`) carries no
  tags or dates, and answers no counts.
- A type file can say `site-search = false` for a type or a property (story `140`). The back
  office's type editor and the commands cannot.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **Tags are kept by property:** Topics and Audience are two filters, and a filter names the
   property.
2. **The date is when the page was last published,** in that language.
3. **The built-in search filters by tag and date, without counts.** Asked for counts, it says
   they need a provider that gives them.
4. **Opting out is set in the content type,** in the type editor and the commands as well as
   the type files. A Tags property left out of site search is not a filter.

## Plan

1. **The provider interface** grows, all of it optional so a site's own provider keeps
   working: tags by property and the date on an entry; filters on a query; counts and matched
   words on an answer, for `596`.
2. **The built-in search** keeps each page's tags and date, by a migration, on both databases,
   and the upgrade queues every page to be indexed again. Ranking does not change.
3. **The type editor and `crombolo types`** set the opt-outs.
4. **Templates, the Delivery API, its typed client and the command line** take the filters.

## Acceptance criteria

- [ ] A search narrows by page type, by a tag of a named property and by a date range,
      together or alone, in a template's `search()` and in the Delivery API; its total counts
      what is left.
- [ ] A type, or one property, is left out of site search from the type editor, from
      `crombolo types` and from a type file; its pages are indexed again without a restart.
      Its tags stop being a filter.
- [ ] Protected pages are found only by members who may read them, as today, and are never
      counted for anyone else.
- [ ] Asking the built-in search for counts is refused, saying what gives them.
- [ ] A search with no filter answers as it did, in the same order; a provider written for
      `273` still works, and a filter it does not know is refused, not ignored.
- [ ] `crombolo search <query>` answers what a visitor would get, with `--type`, `--tag
      <property>=<value>`, `--from` and `--to`, here and with `--profile`, with `-o json`.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests on SQLite and Postgres; a migration named for the release it ships in; the
      provider conformance checks cover the filters; `docs/search.md` says how.
