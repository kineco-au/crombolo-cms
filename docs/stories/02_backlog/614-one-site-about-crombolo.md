# 614 — One site about Crombolo

**Epic:** O — Building a site · **Priority:** should · **Size:** M
**Depends on:** 612, 613

## Story

As the maintainer, I want one site about Crombolo, so that a change is written once and a visitor
never meets two accounts of it.

## Context

After 612 and 613 the product site (`sites/crombolo`) holds nothing the demo needs but a few
points of copy. A release can still publish it to the hosted platform
(`scripts/publish-brochureware.ts`, the `brochureware` job in `release.yml`).

## To decide before starting

- Whether `sites/crombolo` is removed, or kept for a time after the demo is published in its place.

## Plan

1. **The points worth keeping** go into the demo's pages: pages are plain HTML and load quickly; a
   template's code; page types, forms and workflows as files reviewed in Git; one runtime; the site
   stays up through an upgrade; a warning before saving over someone's work; redirects of your own;
   how a page will look in search results.
2. **"Already on Umbraco?" is not carried over.** It promises an import tool, and this repository
   has none (`docs/overview.md`).
3. **The release publishes the demo** in the product site's place, with its guides and walkthroughs.
4. **Old addresses** under `/docs` and `/developers` go to their new pages.

**No CLI command:** publishing and redirects already have theirs.

## Acceptance criteria

- [ ] The demo has the points above, in English and Spanish, with the copy approved first.
- [ ] A dry run of the release's publish step sends the demo, guides and walkthroughs included.
- [ ] Every address the product site had reaches a page, held by a test.
- [ ] Nothing in the repository refers to a site that is gone.
- [ ] `docs/development.md`, `docs/bundles.md` and the release notes have it.
