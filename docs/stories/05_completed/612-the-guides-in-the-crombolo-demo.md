# 612 — The guides are in the Crombolo demo

**Epic:** O — Building a site · **Priority:** should · **Size:** L
**Depends on:** 611

## Story

As a developer reading about Crombolo, I want its guides on the same site as its features and its
command reference, so that I find how to do a thing beside what it is.

## Context

Written 2026-12-16 from a comparison of the two sites about Crombolo: the product site
(`sites/crombolo`) and the demo (`sites/crombolo-demo`), which 611 redesigned. The demo has the
command and settings reference. Eleven guides, a page for each template and a search of the docs
are on the product site only.

## Decisions

Taken 2026-12-16:

1. **The guides are on the live site only.** The demo is also the `demo/crombolo` template. The
   guides are left out of what `init` creates, so a new site does not carry our documentation.

2. **The guides and their one-line introductions are in English,** as the command reference is, on
   the Spanish site too. Their titles, the two lists of them and the labels are in Spanish.

## Plan

1. **One source.** The Markdown moves from `sites/crombolo/docs` to `sites/crombolo-demo/docs`.
   `scripts/docs-site.ts` writes both sites from it until 614 retires the product site, each with
   links to its own addresses.
2. **Where each goes:** below Documentation, in the stages 611 gave developers.

   | Stage | Guides |
   | --- | --- |
   | Build | Content types, Content files, Forms, Users and groups, Tables of your own |
   | Run | Deploying, Operations, Content transfer, Remotes, Signing bundles |
   | Look it up | Configuration, leading to the list of settings |

3. **A page for each template,** below Use a template, from its `TEMPLATE.md`.
4. **Reading a guide:** "On this page", "Suggest a change", Back and Next, and a search that can be
   narrowed to the documentation.
5. **Left out of the template:** `site.json` lists the paths that are not staged with a distributed
   site (`scripts/sites.ts`). Menus and lists are read from the pages, so they close up; a link
   written by hand to a page left out fails a test.
6. **Six points from the product site** go onto pages the demo has, each a sentence or two, in
   both languages: a template's code, and page types, forms and workflows as files reviewed in Git
   (For developers); pages are plain HTML and load quickly (Home); the site stays up through an
   upgrade (For developers, Run); a warning before saving over someone's work (Publishing and
   approvals); how a page will look in search results (Search engines and sharing).
7. **The Documentation page** opens with Getting started, then Guides, then the references.
8. **Corrections:** the Tables guide names `crombolo export`, which is not in the command list. The
   demo's description still says its features are filtered by category.

**No CLI command:** this moves pages and changes packaging; it adds no operation to a site.

## Built

- The guides are Content Pages below Documentation. Marking the Guides page as steps gives them the
  side list and Back and Next that Getting started has, so they needed no type of their own.
- `writeDemoDocs` writes the guides and the template pages, and `demoLinks` points their links at
  the demo's addresses in each language. A link with no page in the demo stops the build.
- `contentPage.tsx` lists any page below it that is marked as steps, which is how Documentation
  closes up in the template. `editUrl` on a Content Page turns on "On this page" and "Suggest a
  change".
- Search takes `in=docs`, which keeps to Content Pages: Documentation and Getting started.
- "Pages load quickly" went beside the template's code on For developers, not on Home. The point
  about upgrades says it needs more than one server.
- The full SQLite suite had three timeouts on a busy machine; those files pass on their own.

## Acceptance criteria

- [x] All eleven guides and a page for each template are in the demo, reached from Documentation
      and the For developers menu.
- [x] A guide has "On this page", "Suggest a change", and Back and Next, at phone width too.
- [x] The documentation can be searched on its own.
- [x] Every command and setting a guide names exists, held by a test.
- [x] A site made with `init --template demo/crombolo` has no guide, and no link to a missing page,
      in either language.
- [x] The six points are on their pages, in English and Spanish.
- [x] The pages are generated, and `bun run build:template` leaves nothing changed.
- [x] The maintainer has read any new copy before it goes in.
- [x] `docs/development.md` and the release notes have it.
