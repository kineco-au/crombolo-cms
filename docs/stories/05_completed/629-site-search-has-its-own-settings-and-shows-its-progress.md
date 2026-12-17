# 629 — Site search has its own settings, and shows how a reload is going

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** M
**Depends on:** 588, 603

## Story

As an administrator, I want to see whether site search is ready and watch it reload, in the same
place as its other settings, so that I know when visitors can find everything again.

## Context

- Site search is emptied and filled again from Settings → Caching (story `588`), apart from the rest of
  search. The box says how many pages can be found, and nothing while they are indexed again.
- That button empties the index first, so visitors find nothing until each page is back.
- Settings → Search opens on what search engines and social sites are told, which is not about
  searching this site.

## Decisions

Taken 2026-12-17, with the [design board](https://claude.ai/artifact/U8eefYkise9SCiGxCe58qC) (private to
the maintainer):

1. **Settings → Search has the tabs** Site search, Synonyms (story `596`) and Search indexes. Site
   search has the status, its progress and Reload, then the settings for counting searches (`603`).
2. **Reload keeps the old results until each page is indexed again.** Emptying it first is left to
   `crombolo index clear`.
3. **SEO & sharing is an item of its own** in Settings, beside Search, with its fields as they were.
   The old address opens it.
4. **The page for addresses that do not exist** moves to Content settings → URLs.
5. **Caching** has the memory and database caches alone.

## Plan

- **A reload is kept in the database,** when it began and how many pages it has, so every node and every
  person sees the same one, and it outlives a closed page or a restart. What is left is the pages
  queued then and not indexed since; one edited meanwhile counts as done once.
- **Three states:** Ready, Reloading with pages done of all, and Not responding, from the provider's
  own `health`. A reload waits while its provider does not respond, and goes on when it does.
- The screen asks again each second or two while one runs.
- `crombolo index list` says the same, here and with `-o json`; `crombolo index rebuild` is counted as
  a reload too.

## Acceptance criteria

- [x] Settings → Search → Site search says whether site search is ready, reloading or not responding,
      and how many pages can be found.
- [x] Reload shows pages done of all until it ends. Leaving the screen, or opening it as someone
      else or on another node, shows the same progress.
- [x] Visitors go on finding pages throughout a reload.
- [x] A provider that stops responding part way says so, and the reload ends once it is back.
- [x] Reload is off while one runs, and is audited.
- [x] SEO & sharing is an item of its own, its values unchanged, and the old address leads to it.
- [x] The page for addresses that do not exist is chosen in Content settings → URLs.
- [x] Caching no longer has site search.
- [x] `crombolo index list` gives the state and progress, with `-o json`; the CLI reference has it.
- [x] Unit tests on SQLite and Postgres; the browser tests that open these screens follow them; the docs
      and release notes say where each has gone.

## Built

- **The state** is in `packages/data/src/site-search-reload.ts`. A reload is one row in `key_value`, when its
  pages were queued and how many; those still queued from then are what is left. It is served at
  `crombolo/api/site-search`, where `POST` reloads, and 409 answers a second one.
- **The screens:** `site-search-status.js` with its words in `site-search-status-model.js`, over the counting
  settings of story `603`; `seo/dashboard.js` at the old address, from which an old link to the indexes goes
  on to Search; and `seo/not-found-page.js` in Content settings.
- **`crombolo index list`** has `siteSearch` beside `items`.
- **The fork still has** the Caching box's code, which shows nothing now that the plugin gives it no hook.
  Story `277` removes it.
