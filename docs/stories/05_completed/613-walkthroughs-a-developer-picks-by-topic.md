# 613 — Walkthroughs a developer picks by topic

**Epic:** O — Building a site · **Priority:** should · **Size:** XL · **Release:** 1.0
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
3. **Sixteen topics** in the first release; fifteen once A second language and Send pages for
   translation became one, A site in several languages (2026-12-18).
4. **On the live site only,** left out of the `demo/crombolo` template as the guides are (612).

### The topics

| Starting site | Walkthroughs |
| --- | --- |
| None: these set one up | Your first site (Riverside Bakery), Harbourstone, Harbourstone with Next.js |
| Riverside Bakery | Pages and blocks, A contact form, Work in a workspace, Editors and approvals, Webhooks, Ship the site, A site in several languages, Members-only pages, Run on Postgres, Back up and restore, Deploy from CI |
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

- [x] `/walkthroughs` lists the fifteen topics by starting site, in English and Spanish.
- [x] Each topic that builds on a site opens with a link to the walkthrough that sets it up.
- [x] Any topic can be followed straight after its starting site, with no other topic done.
- [x] Connect Shopify goes from Harbourstone's sample shop to products from a store; followed by its
      test up to the store, and still to be walked once against a real store, below.
- [x] Every command runs as written, or is listed here as checked by hand.
- [x] Every walkthrough is followed by a test on SQLite and Postgres before each release, what it
      says to expect included.
- [x] The steps work by keyboard, at phone width, and read in full without scripts.
- [x] A feature with a walkthrough links to it.
- [x] A site made from the template has no walkthrough, and no link to one that is missing.
- [x] The maintainer has read the new copy before it goes in.
- [x] `bun run build:template` leaves nothing changed, and the release notes have it.

## Where it is

**Built, with 614 (2026-12-16):** the section, its list and pages in both languages, the link to the
starting site, and the seven topics made from the old walkthrough: Your first site, Pages and blocks,
A contact form, Work in a workspace, Editors and approvals, Webhooks and Ship the site.

The tests corrected three things the text had wrong:

- Work in a workspace said to save the change. A saved draft does not show once merged, so it says
  to save and publish it.
- Editors and approvals quoted the workflow as "Sign off". The command prints "Sign Off".
- Ship the site said the version is raised to `1.1.0`, which is not so straight after the first site.

**Built (2026-12-18):** the other eight topics: Harbourstone, Harbourstone with Next.js, A site in
several languages, Members-only pages, Run on Postgres, Back up and restore, Deploy from CI and
Connect Shopify. Each command in them was run by an agent against a fresh starting site before the
text was written, and each topic is followed by `tests/integration/cli-site.integration.ts`.

- **The list is grouped:** "Set up a site" first, then "Building on" each starting site, named by
  the `site:` a setup walkthrough gives.
- **Features and walkthroughs link both ways:** a walkthrough names the features it sets up
  (`feature:`, several separated by commas); its page ends with them, and each feature's "Read more"
  lists the walkthroughs that name it. The template has no walkthroughs, so its features list none.
- **The test runner** follows a walkthrough up to a step (`until`), skips the steps it cannot take
  (`skip`), fills a value from an earlier step's output (`vars`, the translation job's id), makes a
  file's folder, gives a database to whichever folder a reader makes after starting one, and stages
  the templates for the Harbourstone topics.

**Checked by hand, or not by the test:**

- **Run on Postgres** runs on the Postgres run only: it moves a SQLite site onto a Postgres server
  (`docs/testing.md`, "One database only").
- **Harbourstone and Harbourstone with Next.js:** `crombolo install` is skipped, as a release's
  packages cannot be installed before it is on npm; its output was taken from 0.103.0. `bun run dev`
  starts the Next.js app, which `scripts/next-smoke.ts` covers; the test starts the site alone.
- **Deploy from CI** is followed up to naming the hosted site. The rest was walked against a second
  local site standing in for the hosted copy, with the sign-in approved by hand; no GitHub job has run.
- **Connect Shopify** is followed up to giving the site its store. The store's own steps were checked
  against the source, not a store. **Still to do:** walk it once against a development store.

**Found on the way, and fixed:** the second restore of the same file emptied a page; `start --from
--postgres` imported into SQLite; `site import` named `content revert`, which does not exist;
`workspace merge` split a translation's workspace name at its comma; `crombolo workspaces` failed
on every site; `content publish --workspace` could not see a language drafted there; `bun run dev`
on a Next.js template added no pages and never showed the password; the templates' READMEs left
their extensions uninstalled; `init --next` on Harbourstone gave the generic app; a view written by
`types new` always said English; `<SignInForm>` was documented and missing; `members new` had no
way to give a password; `commerce stock` counted "added" for "created" and did not say which shop
it wrote to; a Postgres refusal to write without a backup was reported as internal; `start` left
`.tsconfig.check-*` behind; `site import` removed `.gitkeep` files; the SQLite backup could miss
what was still in the write-ahead log.

**Found on the way, as stories:** `637` a backup that brings the whole site back, `638` a site moved
to Postgres in place, `639` the last import undone without its run id, `640` a translation job named
without its id, `641` a shop set up from the command line. Earlier, `crombolo content` had no option
to change a page in a named workspace; `627` added it.
