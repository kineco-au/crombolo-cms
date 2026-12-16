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
- Every walkthrough is followed by `tests/integration/cli-site.integration.ts`, so a release
  guarantees they work: on every push to `main`, and a tag is refused until that run passes.
  - Each topic runs on a fresh copy of its starting site, started as a reader starts it.
  - Everything quoted in a "You'll see" line is compared with what the step really prints.
  - The SQLite and Postgres choices are both followed.
  - A change a step asks for in the back office is really made there.
  - A walkthrough with no test fails the suite, so each topic still to come arrives with its own.
- Steps needing an outside service (a Shopify store, a CI account) are run up to that service,
  checked against the manifest after it, and walked once by hand; the story records which.

## Acceptance criteria

- [ ] `/walkthroughs` lists the sixteen topics by starting site, in English and Spanish.
- [ ] Each topic that builds on a site opens with a link to the walkthrough that sets it up.
- [ ] Any topic can be followed straight after its starting site, with no other topic done.
- [ ] Connect Shopify goes from Harbourstone's sample shop to products from a store.
- [ ] Every command runs as written, or is listed here as checked by hand.
- [ ] Every walkthrough is followed by a test on SQLite and Postgres before each release, what it
      says to expect included.
- [ ] The steps work by keyboard, at phone width, and read in full without scripts.
- [ ] A feature with a walkthrough links to it.
- [ ] A site made from the template has no walkthrough, and no link to one that is missing.
- [ ] The maintainer has read the new copy before it goes in.
- [ ] `bun run build:template` leaves nothing changed, and the release notes have it.

## Where it is

**Built, with 614 (2026-12-16):** the section, its list and pages in both languages, the link to the
starting site, and the seven topics made from the old walkthrough: Your first site, Pages and blocks,
A contact form, Work in a workspace, Editors and approvals, Webhooks and Ship the site. All seven are
followed by tests on both databases. None needs an outside service, so none was checked by hand.

The tests corrected three things the text had wrong:

- Work in a workspace said to save the change. A saved draft does not show once merged, so it says
  to save and publish it.
- Editors and approvals quoted the workflow as "Sign off". The command prints "Sign Off".
- Ship the site said the version is raised to `1.1.0`, which is not so straight after the first site.

**Still to do:**

- Nine topics, whose text the maintainer reads first: Harbourstone, Harbourstone with Next.js, A
  second language, Members-only pages, Run on Postgres, Deploy from CI, Back up and restore, Send
  pages for translation, and Connect Shopify.
- The list grouped by starting site, once there is more than one.
- Each feature linking to its walkthrough.

**Found on the way:** `crombolo content` has no option to change a page in a named workspace, so Work
in a workspace makes its change in the back office. With `CROMBOLO_WORKSPACES_REQUIRED=true` a change
goes into a workspace of the person's own instead. To become a story.
