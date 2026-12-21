# 712 — `<Analytics>` in a Next.js 15 root layout leaves static pages static

**Epic:** F — Headless · **Priority:** must · **Size:** S · **Release:** —
**Depends on:** 626

## Story

As a developer whose Next.js 15 front end has pages built ahead of time, I want to put
`<Analytics>` in my root layout without those pages failing to render, so that counting visits
doesn't cost me static pages.

## Context

Found 2026-12-21 by the v0.107.0 CI fixes, running `scripts/next-smoke.ts --next 15 --template
demo/harbourstone-next --analytics`.

- **What was seen.** Once the home page loads, Next.js prefetches the pages it links to. On Next 15,
  `/shop` and `/contact` answer 500 to those prefetches (`_rsc`), and the server logs
  `digest: 'DYNAMIC_SERVER_USAGE'`: a page Next renders statically used something that needs the
  request. No smoke check fails, since the pages themselves are never opened in that run.
- **New in this release, not older.** v0.106.0's Next.js 15 smoke job (CI run 50690958234) logged
  no `DYNAMIC_SERVER_USAGE` at all.
- **The likely cause.** Story 626 put `<Analytics crombolo={crombolo} />` in harbourstone-next's
  root layout (`sites/harbourstone-next/web/app/layout.tsx`). `<Analytics>`
  (`packages/next-integration/src/components.tsx`) calls `await draftMode()` so it places nothing
  in Draft Mode. In a root layout that runs on every page, statically rendered ones included. On
  Next 16 with `cacheComponents` that's allowed. On Next 15, which the smoke converts the template
  to by dropping `cacheComponents` and `'use cache'`, it makes a static page fail at request time.
  To be confirmed first by removing `<Analytics>` from the layout and rerunning the smoke.
- **What must still hold (626).** Nothing is placed in Draft Mode or a preview, and every page
  moved to is counted once, after consent.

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

## To decide when planned

The story's own options are about `<Analytics>`, which turned out not to matter. What's left is how
a Next 15 site renders pages that read the request:
- **a fifth change on Next 15:** drop `generateStaticParams` from the catch-all. Every page then
  renders on demand, and `cache15` still keeps the reads. Docs, and the smoke's conversion;
- **change the Harbourstone** so that the shop's filters and the form are read in the browser,
  and it builds static on both majors unchanged. This changes the demo on Next 16 too;
- **say Harbourstone is for Next 16 only** and leave the Next 15 smoke on the `next` template.

Either way, the smoke then fails on any 500 or `DYNAMIC_SERVER_USAGE` it sees.

## Options considered before the check

How `<Analytics>` knows it's in Draft Mode without making a static page dynamic. Options to look at:
- read Draft Mode inside a `<Suspense>` boundary, so only that piece waits on the request;
- leave the server component static and let `<AnalyticsPageChanges />` on the client skip counting
  when the preview cookie is set;
- on Next 15 only, document wrapping it, and keep the server check on Next 16.

## Acceptance criteria

- [ ] Shown first: with `<Analytics>` in the root layout, the Next 15 smoke logs
      `DYNAMIC_SERVER_USAGE` and the prefetch of `/shop` answers 500; without it, it doesn't.
- [ ] After the fix, the Next 15 and 16 smokes, with `--analytics`, log no `DYNAMIC_SERVER_USAGE`,
      and every prefetch answers 200. The smoke fails on any 500 it sees, so this can't come back
      unnoticed.
- [ ] 626's checks still pass on both: nothing before consent, one count per page, nothing in
      Draft Mode.
- [ ] `tests/next-integration.test.ts` covers the Draft Mode check in its new form.
- [ ] `docs/next-integration.md` says how to place `<Analytics>` on each Next.js major. Release
      notes under `### Fixed`.
