# 712 — The Harbourstone's shop, search and contact pages render on Next.js 15

**Epic:** F — Headless · **Priority:** must · **Size:** S · **Release:** v0.107.0
**Depends on:** 626

## Story

As a developer running the Harbourstone front end on Next.js 15, I want its shop, search and
contact pages to render, so that following the four changes for Next.js 15 gives me a site that
works, with its pages still built ahead.

## Context

Found 2026-12-21 by the v0.107.0 CI fixes. With `scripts/next-smoke.ts --next 15 --template
demo/harbourstone-next --analytics`, the home page's prefetches of `/shop` and `/contact` answered
500, and the app logged `digest: 'DYNAMIC_SERVER_USAGE'`. No smoke check failed, since no check
opened those pages. The story was first written as "`<Analytics>` in a Next.js 15 root layout
leaves static pages static", on the guess that `<Analytics>`'s `draftMode()` call in the root
layout (story 626) was to blame. The check below shows it isn't.

## What the check found (2026-12-21)

**`<Analytics>` is not the cause.** Checked on the Next 15 conversion of harbourstone-next, the
CMS and the built app run as the smoke runs them:

| Layout | `/` | `/about` | `/bottlings` | `/shop` | `/contact` | `DYNAMIC_SERVER_USAGE` |
| --- | --- | --- | --- | --- | --- | --- |
| `<Analytics>` in | 200 | 200 | 200 | 500 | 500 | 12 |
| `<Analytics>` taken out | 200 | 200 | 200 | 500 | 500 | 12 |
| taken out, full `smoke:next --next 15 --analytics` run | | | | | | 6, as with it in |
| in, `generateStaticParams` dropped from `app/[[...slug]]/page.tsx` | 200 | 200 | 200 | 200 | 200 | 0 |

Each status is the same for a visit and for a prefetch (`RSC: 1`, `Next-Router-Prefetch: 1`).

- **What fails.** On Next 15, the shop and contact pages answer 500 even when opened directly,
  not only to prefetches. They are the pages that read the request: the shop awaits
  `searchParams` for its filters, and the contact page draws its form fresh (`crombolo.fresh`,
  which reads cookies). Both do it inside `<Suspense>`. Without `cacheComponents` (partial
  prerendering) that doesn't keep the rest of the page static: a route with
  `generateStaticParams` is rendered as a static page, and one that reads the request fails with
  `DYNAMIC_SERVER_USAGE`. This happens whether or not the path was built ahead (tried with
  `/shop` and `/contact` listed in `generateStaticParams`: still 500).
- **Not new.** The web app is unchanged since v0.106.0 apart from `<Analytics>` and a comment.
  The shop came in with story 576 (v0.99.0). v0.106.0's smoke never opened `/shop` or `/contact`.
  The browser checks 626 added made the app prefetch them, which is why it shows now.
- **Who it reaches.** `docs/delivery-api.md` ("Next.js 16 and 15") lists four changes for a site
  on Next 15. Following them gives a Harbourstone whose shop and contact answer 500. Next 16 is
  unaffected: `cacheComponents` renders those pieces per request.
- **626 is unaffected.** `<Analytics>`'s `draftMode()` check doesn't break a static page on
  Next 15: `/`, `/about` and `/bottlings` answer 200 with it.

## Decided (2026-12-21)

The maintainer chose to change the Harbourstone: the parts of a page read per visit are asked for
in the browser, from the app's own route handlers. The catch-all keeps `generateStaticParams`, and
the four changes for Next.js 15 stay four. The other options were a fifth change (dropping
`generateStaticParams` on 15) and calling the Harbourstone Next.js 16 only.

Constraints: the pages look and behave as before, with the filters still in the address and the
form still posting and showing its message; no new words on screen; the same fix wherever the
pattern recurs. `harbourstone-spa` already reads everything in the browser, and the `next`
template's catch-all reads nothing per request, so neither needed changing.

## Acceptance criteria

- [x] Shown failing first: on Next 15, `/shop` and `/contact` answer 500 with `<Analytics>` in the
      root layout and without it, and the app logs `DYNAMIC_SERVER_USAGE` (the table above).
- [x] After the fix, every page answers 200 on the Next 15 and 16 smokes with `--analytics`, the
      shop, search and contact pages included, with no `DYNAMIC_SERVER_USAGE`. The smoke fails on
      any 500 the browser is answered and on any `DYNAMIC_SERVER_USAGE` the app logs.
- [x] 626's analytics checks still pass on both: nothing before consent, one count per page,
      nothing in Draft Mode.
- [x] The shop's filters and the contact form still work: smoke steps sort the shop, with the
      address saying so; search for words; and send the contact form.
- [x] Unit tests cover the new routes, and guard that no server component under the catch-all
      reads the request.
- [x] `docs/delivery-api.md` ("Next.js 16 and 15") says what a visit asks for in the browser, and
      the release notes have it under `### Fixed`.

## Implementation

**The Harbourstone** (`sites/harbourstone-next/web`):
- `app/api/shop/route.ts`: the single malts as the address chooses (each filter's values, the
  sort, `after`), and the gifts.
- `app/api/search/route.ts`: the pages matching `?q=` at `?page=`, ten at a time, and on the first
  page the shop's products for the same words. While search is down, no results, marked
  unavailable.
- `app/api/enquiry-form/route.ts`: the form the page at `?path=` places, drawn fresh for its
  token. It answers only a form a page places, and looks up only a path on this app
  (`localPath`). Each route reads through `crombolo.fresh`, answers `no-store`, and runs in
  Draft Mode as the page did: same origin, so the browser's Draft Mode cookies come with it.
- `components/shop-listings.tsx` and `components/search-results.tsx` are client components. They
  read the address with `useSearchParams` and ask their route through `lib/use-answer.ts`.
  `PlacedEnquiryForm`, in `enquiry-form.tsx`, asks for the form and shows "Loading the form…",
  as the old fallback did.
- The server components keep only kept reads: the page, and `bottlingHrefs()`, passed down as a
  record. The `<Suspense>` boundaries stay where `useSearchParams` needs one. The catch-all and
  `CmsPage` no longer pass `searchParams`.
- `lib/fields.ts` holds the page-value helpers (`text`, `hrefOf`, …), which read no CMS, so
  client components can import them. `lib/content.ts` re-exports them beside `siteTree()` and
  `childrenOf()`. `lib/answers.ts` holds the routes' answer types and `PER_PAGE`, outside any
  `'use client'` module, since a route handler importing a value from one would get a client
  reference.
- Markup, classes and words are unchanged. Until its answer comes, a part shows what its
  fallback showed before: nothing for the shop and search, "Loading the form…" for the form.
- No new `@crombolo/next-integration` API.

**The smoke** (`scripts/next-smoke.ts`):
- The app's output is echoed through and counted for `DYNAMIC_SERVER_USAGE`. Any at all fails
  the run, on every template and major.
- On the Harbourstone, it fetches `/shop`, `/shop?sort=…`, `/search?q=haar`, `/contact` and the
  three routes, and each must answer 200.
- With `--analytics`, Chromium records any response of 500 or more, in the visitor's tab and the
  editor's, and one fails the run. It also sorts the shop by price and checks the address and
  the select, searches for *haar*, and sends the contact form, as the SPA smoke does.
- The Next 15 conversion is unchanged: four changes.

**Tests:** `tests/harbourstone-next-visit-reads.test.ts` runs the three routes against a stand-in
`crombolo`. It covers what each asks and answers, `no-store`, the search's pages and its 503, a
page placing no form, and a path off the app. A guard fails if a server component under the
catch-all mentions `searchParams`, `cookies(`, `headers(`, `connection(`, `crombolo.fresh` or
`crombolo.member`.

**Docs:** `docs/delivery-api.md`, "What a visit asks for, in the browser". `docs/next-integration.md`'s
`fresh` row. `docs/testing.md`'s smoke row. Release notes under v0.107.0, `### Fixed`.

## Results

Run 2026-12-21 in the release worktree, on `main` at v0.107.0:

| Run | Result |
| --- | --- |
| `smoke:next --next 15 --template demo/harbourstone-next --analytics` | every check passed, 23, the 7 new page and route fetches, 3 new browser steps and both new guards included |
| the same on `--next 16` | every check passed, 23 |
| `smoke:spa --analytics` | every check passed |
| Next 15 smoke with the fix's web changes stashed, the new smoke kept | 12 checks failed, as they should: `/shop`, `/search?q=haar`, `/contact` 500, the routes 404, the three browser steps, `DYNAMIC_SERVER_USAGE` 27 times, five 500s seen in the browser. The search page was failing too |
| `bun run check` | passed |
| `tests/harbourstone-next-visit-reads.test.ts`, `next-integration`, `templates`, `sites`, on SQLite in docker | 129 pass, 0 fail |

The maintainer asked for no full SQLite suite run for this story.
