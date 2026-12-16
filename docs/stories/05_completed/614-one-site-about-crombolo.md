# 614 — One site about Crombolo

**Epic:** O — Building a site · **Priority:** should · **Size:** M
**Depends on:** 612

## Story

As the maintainer, I want one site about Crombolo, so that a change is written once and a visitor
never meets two accounts of it.

## Context

After 612 and 613 the product site (`sites/crombolo`) holds nothing the demo needs but a few
points of copy. A release can still publish it to the hosted platform
(`scripts/publish-brochureware.ts`, the `brochureware` job in `release.yml`).

## Decisions

Taken 2026-12-16:

1. **`sites/crombolo` is deleted,** once the demo has everything worth keeping from it: the guides
   and six points of copy (612), and the walkthroughs (613), whose component and steps the product
   site still shows.

## Plan

1. **Delete `sites/crombolo`,** its bundle, and the half of `scripts/docs-site.ts` and its tests
   that writes it. What the demo uses, such as the walkthrough's types, moves first.
2. **"Already on Umbraco?" is not carried over.** It promises an import tool, and this repository
   has none (`docs/overview.md`).
3. **The release publishes the demo** in the product site's place, with its guides and walkthroughs.
4. **Old addresses** under `/docs` and `/developers` go to their new pages.

**No CLI command:** publishing and redirects already have theirs.

## Acceptance criteria

- [x] Everything on the product site is on the demo, or listed here as left behind and why.
- [x] A dry run of the release's publish step sends the demo, guides and walkthroughs included.
- [x] Every address the product site had reaches a page, held by a test.
- [x] Nothing in the repository refers to a site that is gone.
- [x] `docs/development.md`, `docs/bundles.md` and the release notes have it.

## As built

Done 2026-12-16, on the maintainer's word that the product site goes once its own content has moved.
It no longer waits for 613's nine new topics, as the product site never had them.

- **Moved:** the walkthrough, as 613's first seven topics. The guides and the six points of copy
  moved in 612.
- **Left behind:** "Already on Umbraco?", for the reason in the plan, and the product site's own
  layout and marketing pages, which the demo's cover.
- **Publishing:** `bun run brochureware:publish` builds the bundle from `sites/crombolo-demo` as it
  runs, under the name the platform already has, `demo-crombolo`. No bundle is committed.
- **Old addresses:** each page carries the addresses it had as `umbracoUrlAlias`, which travels with
  the content. `tests/crombolo-demo.test.ts` opens all 39.
- **React:** `demo/crombolo` now depends on it, as the walkthrough's page type cannot be left out of
  the template while other types allow it.

**Before the first publish is promoted:** the demo's pages are different records from the product
site's, so the old ones may stay beside them on the platform and need removing by hand. Spanish at
`/es` is set up there too, as a bundle carries no domains.
