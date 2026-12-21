# 626 — Analytics on a front end built apart

**Epic:** F — Headless · **Priority:** should · **Size:** S · **Release:** 1.0
**Depends on:** 602

## Story

As a developer whose site is drawn by Next.js or a single-page app, I want the analytics tool set up in
Crombolo to count our pages too, so that editors see the same figures and the ID is kept in one place.

## Context

Split from `602` on 2026-12-16, which holds the decisions that apply here. Crombolo adds its script only
to pages it renders, so a front end built apart has to place it. The figures need nothing more: they are
asked for by address, and a page's address is known whichever front end draws it.

## Decisions

Maintainer, 2026-12-21:

1. **The script is served by Crombolo,** from the CMS's address, which the Delivery API answer gives. The
   front end's content security policy allows that address and the tool's.
2. **The website is named by `Start-Item`,** as the Delivery API's other calls are. Without it, the
   answer is for the site's default.
3. **Page changes are counted one way.** Crombolo's script turns off each tool's own history tracking,
   and counts a page on `crombolo.analytics.page()`. The Next.js component calls it on each route change,
   and a single-page app calls it from its router.
4. **Access follows the Delivery API's own rule:** public where it is public, the API key where the site
   requires one.

## Plan

1. **The Delivery API** answers the setup for the website asked about: the tool, its public ID, the
   script's address and whether to wait for consent. Never the key, nor that there is one. It says
   there is none where nothing is set up, and is cached as its other answers are.
2. **The same script as `602`'s,** served by Crombolo or bundled, with the same
   `crombolo.analytics.allow()` and `refuse()`, so a banner is written once.
3. **`@crombolo/next-integration`** gets a component that asks for the setup and places the script.
4. **A page changed without loading one** is told to the tool once for each change: by the Next.js
   component itself, and in a single-page app by a call the developer makes when its route changes.
5. **Not in a preview.** A front end showing a draft places nothing.
6. **Both examples use it:** `harbourstone-next` and `harbourstone-spa`.

**Risks.**
- **A tool that notices page changes by itself** would count each twice. Check each tool's setting for it.
- **A front end's own content security policy** has to allow the tool's address, and Crombolo's for the
  script. The docs say which.

## Acceptance criteria

- [x] The Delivery API gives the tool, public ID and consent for a website, and none where nothing is
      set up. A test holds that no key or other secret is in it.
- [x] With the component in its layout, a Next.js front end counts each page once, on loading and on
      moving between pages.
- [x] A single-page app does the same with the call the docs show.
- [x] Nothing is fetched or sent before consent, nor in a preview, checked in a browser.
- [x] The Analytics tab shows figures for a page drawn by a front end built apart.
- [x] It works with every tool built by then, and `docs/analytics.md` and the headless docs say how.

  The browser checks are in the examples' smoke runs (`scripts/next-smoke.ts` on the Harbourstone,
  both Next.js majors, and `scripts/spa-smoke.ts`), which CI runs with `--browser-tests` or
  `--release`; they were not run locally. The
  Analytics tab needs nothing new: figures are asked by address, and a page's is the same whichever
  front end draws it. Plausible is the only tool built.

**No CLI command of its own:** nothing here is an operation. `crombolo analytics show` says what is set up.

## Implementation

Built 2026-12-21 on `story-626`.

- **The Delivery API:** `GET /crombolo/delivery/api/v2/analytics` (and Umbraco's path),
  `packages/api-delivery/src/handler.ts`, through a new `analytics` port the server fills from
  `AnalyticsHost.forFrontEnd(rootKey)` (`packages/server/src/analytics.ts`). It answers `{ tool, name,
  id, script, consent }`: the tool's id and name, its first field's value (Plausible's site), the
  loader's absolute address from `originOf(request)` and `banner` or `always`; every field `null`
  where nothing counts, for a website left out, on a workspace's site, and for `Preview: true`
  (`no-store`). `Start-Item` names the website by root key or segment, a `404` when it names none;
  without it, the counting tool as for any website not left out. Access is content's (`enabled`, and
  public or the `Api-Key`), checked before preview, so a private API refuses a keyless preview too.
  Kept by `finish()` as the other answers, `private, no-store` where the API is not public, under
  the purge tag `crombolo-analytics`; its ETag is always the body's (the handler's `unpublished`
  set), since the setup changes without a publish and a published-content ETag would answer `304`
  with the old tool. Added to `corsMethodsFor` with `GET, HEAD`.
- **Counting one way:** `AnalyticsScript.pages` (`packages/core/src/analytics.ts`), `{ before?, count }`,
  JavaScript the loader runs: `before` once ahead of the tool's script, `count` for each page.
  `loaderScript` now defines `page()`, which counts only once the visitor has agreed, and `allow()`
  (or `consent: 'always'`) counts the page once after adding the script. Plausible loads
  `/js/script.manual.js` (no automatic page views, no history tracking), queues calls on
  `window.plausible.q` until it loads, and is told `plausible('pageview', { u: location.href })`. A
  tool without `pages` counts itself, and `page()` does nothing for it.
- **`@crombolo/delivery-client`:** `client.analytics({ startItem })`, `ApiAnalytics`, and for a
  single-page app `placeAnalytics(client, options)` (adds `<script async>` once; nothing where none
  is set up, or outside a browser) and `countPage()`.
- **`@crombolo/next-integration`:** `crombolo.analytics()`, through the kept reads, undefined in Draft
  Mode; `<Analytics crombolo startItem? />` in `./components`, a server component placing
  `<script async src>` and `<AnalyticsPageChanges />` (`./client`), which calls `countPage()` when
  `usePathname()` changes and not on the first render.
- **Examples:** both Harbourstone configs name `plausible({ key: process.env.PLAUSIBLE_API_KEY })`
  (and `@crombolo/plausible` in their package and `site.json`); `harbourstone-next` puts
  `<Analytics>` in its root layout; `harbourstone-spa` has `web/lib/analytics.ts`,
  `useAnalytics(path, previewing)`, called from `App`. `crombolo init` writes the same
  `analytics` line, and the import, into the config of a site made from a template whose
  `template.json` depends on `@crombolo/plausible` (`plausible` on `SiteTemplate`,
  `packages/cli/src/templates.ts`), as it writes `commerce: shop()` for one shipping `shop.ts`.
- **Browser checks:** the stand-in Plausible (`tests/browser/plausible.ts`) serves
  `script.manual.js`, which sends each page to `/api/event` as Plausible's does. The SPA smoke and
  the Next.js smoke (Harbourstone only) connect it with `crombolo analytics set`, then check in
  Chromium: nothing fetched or sent before `allow()`, even after moving page; one count on agreeing;
  one for each page moved to, Back included; nothing in a preview or Draft Mode. They run, as the
  browser suite does, only when the last commit's message says `--browser-tests` or `--release`
  (maintainer, 2026-12-21): the `next` and `spa` jobs set `CROMBOLO_ANALYTICS_BROWSER_CHECKS=1` on
  the browser suite's condition, the scripts' `--analytics` does the same locally, and the `next`
  job installs Chromium for the Harbourstone only then. The smokes' other checks run on every push
  as before. 602's browser test expects the manual script and its event.
- **Tests:** `tests/analytics-front-end.test.ts` (the loader with a stand-in tool and with Plausible,
  the client's helpers, CORS, and on a site: none and set up, the ETag after a change, preview,
  `Start-Item` and a website left out, a private API with and without the key, no key or secret for
  either tool, a workspace's site); `tests/next-integration.test.ts` (`<Analytics>` placing the
  script, nothing in Draft Mode without asking, nothing where none is set up).

**Decisions taken in building.**
- The route is `analytics`, beside `settings` and `dictionary`, the API's other site-wide answers.
- `id` is the tool's first field: Plausible's site. A tool whose first field is not its public ID
  (story `625`) reorders its fields.
- Without `Start-Item`, the answer is the counting tool, not the root the request's host serves:
  a front end calls from its own host, which the CMS does not serve.
- In Next.js the answer is kept as every other read: with `cache16`, until the app is built again or
  its cache cleared, since a setup change sends no webhook. Said in the docs.
- The first page is counted by the script, so neither `<AnalyticsPageChanges>` nor the SPA's hook
  calls `page()` on the first render.

**Words added:** none on screen. Docs: `analytics.md` "A front end built apart"; `delivery-api.md`
"Analytics"; `next-integration.md` rows for `analytics()` and `<Analytics>`.
