# 596 — Site search through Typesense: typos, word forms, synonyms and counts

**Epic:** E — Cross-cutting · **Priority:** could · **Size:** L
**Depends on:** 588

## Story

As a visitor, I want site search to find what I meant when I mistype, to match other forms
of a word, and to say how many results each filter holds, so that I find a page without
knowing its exact words.

## Context

Split 2026-12-15 from story `588`, which gives the provider interface its filters, counts and
matched words. Hosted systems commonly bundle or connect a search service that does this.

- Typesense documents typo tolerance, stemming, synonyms and facets. Meilisearch documents
  typo tolerance; nothing was found to confirm word forms (searched 2026-12-15).
- An excerpt marks only words that start with what was typed, so a match through a typo would
  show none.
- Templates and the Delivery API call the provider with nothing to catch one that is down.

## Decisions

1. **A provider for Typesense,** in a package of its own, `@crombolo/typesense` (2026-12-15).
   Improving the database search was the alternative: SQLite would have stayed well behind
   Postgres.

To confirm before building: that Typesense's licence, listed as GPL-3, suits a server each
site runs for itself and Crombolo reaches over HTTP.

## Running it

For `docs/search.md`, with the provider:

- Keep the service on a private network, reached only by the site.
- The key stays on the server, in the environment; a browser never holds it.
- The text of members-only pages is sent to it, so a service hosted by someone else holds
  that text. Say so before a site chooses one.
- Measure the memory it needs for a site's pages, and give the figures.

## Plan

1. **Prove it in a container first:** a typo, a word form, a synonym, counts, and protected
   pages left out inside the query, so that totals are right.
2. **The package** speaks HTTP with no client library; address and key from the environment.
3. **The queue feeds it,** and keeps what it missed while down.
4. **Synonyms** are one file in the site, by language, sent at start and when it changes.

## Acceptance criteria

- [ ] With the provider named in the site's config, site search finds a page from a query with
      a typo, and from another form of a word in it, and its excerpt marks the word found.
- [ ] A search answers counts by page type, tag and date range, in templates and in the
      Delivery API.
- [ ] Synonyms are a list the site keeps, in a file.
- [ ] Protected pages are found, and counted, only for members who may read them.
- [ ] The service being down leaves the site serving, and search saying it is unavailable;
      what was written meanwhile is indexed when it returns.
- [ ] A site that names no provider searches exactly as before.
- [ ] From the command line, here and with `--profile`, with `-o json`: `crombolo search`
      takes `--count` (there since `588`, refused without a provider that counts); `index list` names the provider and says whether it answers;
      `index rebuild` fills it; `search synonyms check` reads the site's synonyms file and
      says what it would change.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in of the service; `docs/search.md` says how to run it.
