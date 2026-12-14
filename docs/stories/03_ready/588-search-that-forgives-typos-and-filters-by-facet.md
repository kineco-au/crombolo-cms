# 588 — Search that forgives typos and filters by facet

**Epic:** E — Cross-cutting · **Priority:** could · **Size:** M
**Depends on:** 273

## Story

As a visitor, I want site search to find what I meant when I mistype, to match other
forms of a word, and to narrow results by type, tag or date, so that I find a page
without knowing its exact words.

## Context

A gap against other systems, noted 2026-12-15 from general knowledge of them: hosted
systems commonly bundle or connect a search service that does this.

**What we have.** Database-native full text, SQLite FTS5 and Postgres `tsvector`, for the
back office and for site search (`docs/search.md`), which lists stemming, synonyms, typo
tolerance and facets as not built. Search goes through providers a site can replace
(story `273`): Crombolo decides what is indexed and when, and hands entries to the
provider.

**The cheap route** is a provider for a search service that already does all of it, rather
than building it into the database search.

## Decisions

Open, to be asked one at a time before building:

1. **Which way.** A first-party provider for one open-source search server (Meilisearch
   and Typesense are the usual ones), or improving the database search as far as each
   database allows (Postgres has stemming and trigram matching; SQLite has less).
2. **Facets in the provider interface:** whether `273`'s interface carries the fields a
   facet needs, to be checked before sizing.

## Acceptance criteria

- [ ] With the provider named in the site's config, site search finds a page from a
      query with a typo, and from another form of a word in it.
- [ ] A search answers counts by page type, tag and a date range, and narrows by them, in
      templates' `site()` search and in the Delivery API's search.
- [ ] Synonyms are a list the site keeps, in a file.
- [ ] Protected pages are found only by members who may read them, as today.
- [ ] The service being down leaves the site serving, and search saying it is unavailable;
      what was written meanwhile is indexed when it returns.
- [ ] A site that names no provider searches exactly as it does today.
- [ ] From the command line, here and with `--profile`, with `-o json`: `crombolo search
      <query>` answers what a visitor would get, with `--type`, `--tag`, `--from`, `--to`
      and `--facets`; `index list` names the provider and says whether it answers;
      `index rebuild` fills it; `search synonyms check` reads the site's synonyms file
      and says what it would change.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in of the service; `docs/search.md` says how.
