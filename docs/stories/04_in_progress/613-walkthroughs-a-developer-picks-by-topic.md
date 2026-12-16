# 613 — Walkthroughs a developer picks by topic

**Epic:** O — Building a site · **Priority:** should · **Size:** XL
**Depends on:** 612

## Story

As a developer, I want to pick the thing I need to set up and be taken through it a command at a
time, so that I get it working without reading a whole guide or a path through everything else.

## Context

The product site has one walkthrough, A site from the command line: 26 or so steps, each relying on
those before. Its component shows one step at a time, with what to expect after each, a choice of
SQLite or Postgres, and Back and Next.

## Decisions

Taken 2026-12-16:

1. **Walkthroughs are a section of their own,** one page for each topic.
2. **Each topic builds on a named starting site,** and opens with a link to the walkthrough that
   sets that site up. There are several, as Shopify needs a shop and a webhook does not. Chosen
   over topics that start from any site.
3. **Sixteen topics** in the first release.
4. **On the live site only,** left out of the `demo/crombolo` template as the guides are (612).

### The topics

| Starting site | Walkthroughs |
| --- | --- |
| None: these set one up | Your first site (Riverside Bakery), Harbourstone, Harbourstone with Next.js |
| Riverside Bakery | Pages and blocks, A contact form, Work in a workspace, Editors and approvals, Webhooks, A second language, Members-only pages, Ship the site, Run on Postgres, Deploy from CI, Back up and restore, Send pages for translation |
| Harbourstone | Connect Shopify |

## Plan

1. **The source** is one Markdown file for each topic in `sites/crombolo-demo/docs/walkthroughs`.
   Front matter adds `start` (the setup walkthrough it needs) and `topic` (its group in the list).
   The build refuses a `start` that is not a setup walkthrough.
2. **Independent of each other:** a topic relies on its starting site and on no other topic. What
   it needs beyond that, such as a page for the form, it makes in its first stage.
3. **The list** at `/walkthroughs` is grouped by starting site, each topic with what you will have
   at the end. It is linked from the For developers menu, Getting started and Documentation.
4. **The page:** the link to its starting site first, then the steps. It ends with related topics,
   the guide that goes deeper and the feature it sets up; that feature links back.
5. **Without scripts** the whole walkthrough is on the page, as now.
6. **English steps,** with Spanish titles and introductions, as 612.
7. **The old walkthrough** is split into Your first site, Pages and blocks, A contact form, Work in
   a workspace, Editors and approvals, Webhooks and Ship the site.

**No CLI command:** the topics use commands there are. One that cannot be finished from the command
line is reported, and becomes a story, instead of sending the reader to the back office.

## Tests

- The build refuses an unknown starting site, and a topic with no steps.
- Every command in a walkthrough is in the CLI manifest, with the flags it uses.
- Each bakery topic's commands are run in order on a fresh bakery, in the container, extending
  `tests/integration/cli-site.integration.ts`.
- Steps needing an outside service (a Shopify store, a CI account) are checked against the manifest
  and walked once by hand; the story records which.

## Acceptance criteria

- [ ] `/walkthroughs` lists the sixteen topics by starting site, in English and Spanish.
- [ ] Each topic that builds on a site opens with a link to the walkthrough that sets it up.
- [ ] Any topic can be followed straight after its starting site, with no other topic done.
- [ ] Connect Shopify goes from Harbourstone's sample shop to products from a store.
- [ ] Every command runs as written, or is listed here as checked by hand.
- [ ] The steps work by keyboard, at phone width, and read in full without scripts.
- [ ] A feature with a walkthrough links to it.
- [ ] A site made from the template has no walkthrough, and no link to one that is missing.
- [ ] The maintainer has read the new copy before it goes in.
- [ ] `bun run build:template` leaves nothing changed, and the release notes have it.
