# 1198 — How a page is answered, and the middleware chain, are files of their own

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1197

## Story

As a maintainer, I want the answering of a page and the chain of middleware out of `createServer`, so that the two largest parts of a request are read alone.

## Context

Item 12 of [`docs/proposals/decisions-apart-from-reads-and-writes.md`](../../proposals/decisions-apart-from-reads-and-writes.md), its second part. It is built straight after `1197`, whose "When it is built" and "How each move is made" hold here too.

**A refactoring: nothing changes for people.** Measured and read on 2026-12-31, at `552a0b692`; nothing was run.

| Part of `server.ts` | Lines today | Length |
|---|---|---|
| Page answers: `pageRequest`, `renderSite`, `pageStage`, `unchangedPage`, `deferredPart`, `sharingOf`, `pageSharing`, `renderAt`, `renderPage`, `renderPageOnce`, `islandFile`, `statusResponse`, `renderNotFoundPage` | 10132–10314, 10404–10541, 10809–11192 | 706 |
| The scratch store's pages and orders: `scratchRender`, `scratchOrders`, `checkOut`, `shopPages`, `drawOrder` | 10543–10807 | 265 |
| The middleware chain and the site's files | 5806–6563 | 758 |
| A post to an action: `runPost`, `postWatcher`, `inProcess`, `withLiveReloadScript` | 4694–4925 | 232 |

Pages and the scratch store together read 54 names of `createServer` and give 9; the chain reads 48 and gives 21; the posts read 16 and give 2. The posts aren't in the outline. They are one subject and need little.

**The parts call each other,** which is where this split goes wrong:

- The chain draws pages (`renderSite`, `renderPage`, `statusResponse`, `scratchOrders`), and pages run the chain's stages (`inMiddleware`, `chainContext`, `outsideChain`, `assertSiteTarget`).
- Both ask the ways in (`previewsMain`, `editorOf`, `linkedPreview`, `sameWorkspaceKey`), which stay in `createServer` until `1200`.
- `inWorkspaceSite`, a way in, asks the chain's `inOrderVisit`.

**What is remembered by the request itself.** `orderVisits` is written by the chain (`inOrderVisit`) and read by the scratch orders (10669, 10759). `developerPages` is written by the developer tools and read by `renderPage`. `previewChain` is entered by the chain and read by the developer tools (9927). `answer` (4197), `forSite` (1373) and each rewrite of the chain make a **new** `Request`: what was remembered of the old one isn't there for the new one, unless it is carried, as `peers` is.

## Plan

Provisional: written for the recommended options above; it is settled with the maintainer once 0.118.0 is finished.

1. **Tests first, on the code as it is.** `tests/page-kept-how.test.ts`, through a site: the caching headers of a page that is public, shows a member, is a member's, is a preview, answers a form, is a cart, reads the shop, reads it incompletely, intercepts something, is beside Main's preview, and has a middleware that reads a cookie. `cache-headers` has some of these; only what it lacks is added.
2. **`packages/server/src/site-chain.ts`,** a move: `ChainRun`, `previewChain`, `orderVisits`, `requestPlace`, `checkoutForApp`, `siteRequest`, `chainedRequest` and the rest to `middlewareFailure`. What answers a request rather than runs the chain (`siteFiles`, `serveFileItem`, `fileItemAt`, `previewFileItem`, `fileItemDetails`, `workspaceRouted`, `besideRoutes`, and the two that answer a script) goes to `site-files-answered.ts` in the next commit. `createSiteChain` is given those and the pages as one arrow each, `files: () => …` and `pages: () => …`, and not a dozen.
   - **`checkoutForApp` is read, not called, at 2707,** while `deliveryApi` is made. It is the one name in this story read as start-up runs: there it becomes `(cart, culture) => chain.checkoutForApp(cart, culture)`, or start-up fails.
   - `core.setCheckout`, `core.setCacheHere` and `core.setRendererHere` (5935–5937) stay in `createServer`, in their order, and are given the workspace's `cache` and `renderer` as today.
3. **`packages/server/src/page-answers.ts`,** a move, given the chain, which is made before it. The scratch store's go to `scratch-answers.ts` in a commit of their own, beside `scratch-pages.ts` and `scratch-orders.ts`. `pageRequest`, `renderAt` and `statusResponse` are what they share with pages.
4. **`packages/server/src/site-posts.ts`,** a move: `runPost` and what only it calls.
5. **Lifted from what moved, a commit each, with a table and no site:**
   - `keptHow({ personal, resultPersonal, cart, intercepted, incomplete })`, giving `'private'`, `'no-store'` or `'shared'`, for the `ok` branch. `outcome` has its own, shorter rule, and keeps it.
   - `chainKeeps(…)` from `finishChain`; `rewriteRefused(target, original, backOfficePath)` from `assertSiteTarget`, which still throws; `pageLifetime`, given `caching`; `missingPage`, given the path.
   - `notFoundAnswer(…)`, one function for the same end of `noTemplate` and `default`. `default` looks for a redirect and for an empty site first, and `noTemplate` doesn't: that difference stays.
   - `renderPageOnce` (211 lines of its own) then reads, asks and answers, with a function for each result.
6. **The guard tests.** None of those that name `server.ts` reads what moves here. In `1186`'s list, `renderPageOnce` changes its file in step 3 and leaves the list in step 5.
7. **Docs that name `server.ts` for this code:** `docs/actions.md` (`scratchRender`), `docs/rendering.md` (`siteRequest`, `renderSite`, `pageStage`), `docs/workspaces.md` (`workspaceRouted`, `componentMiddlewareFor`), and `docs/development.md`.

`answerRequest`, `traced`, `answer`, `route`, `siteRoute` and `asLinkHolder` stay in `createServer`: they are the order things happen in, and the order is what one wants to read there.

**What may break.** A page's cache headers are what stops a proxy from keeping a private page: steps 1 and 5 hold them from outside and inside. A rewrite that loses what was remembered shows as an order refused, or a preview without its tools: `order-pass`, `temporary-orders` and `page-tools-preview` try both.

**Size:** L.

## Acceptance criteria

- [ ] Step 1's test is written and passes before anything moves, and passes unchanged after.
- [ ] A page's caching is decided by `keptHow`, tried by a table with no site.
- [ ] Pages, the chain, the site's files, the scratch store's answers and posts are files of their own. None imports `server.ts`, and those that call each other do so through one object each.
- [ ] `answerRequest` nests the writer, the audit and the conflict scopes in the order it did.
- [ ] A site with an app in front of it starts, and its cart's checkout address carries its pass: `order-pass`, `delivery-preview`.
- [ ] `middleware`, `component-middleware`, `workspace-middleware`, `cache-headers`, `published-validator`, `preview-link`, `preview-link-intercepts`, `deferred-parts`, `page-tools-preview`, `scratch-journey`, `scratch-visits`, `temporary-orders` and `workspace-sites` pass unchanged, and the browser suite passes once, at the end.
- [ ] The load tests are no slower than `951` would notice.
- [ ] The tests there were before pass on SQLite and Postgres, and none is changed.
- [ ] The pairs and the kept sequences of `938` pass unchanged on both databases. No operation is added, so nothing joins them.
- [ ] `bun run generate` changes nothing. No command, setting or migration is added.
- [ ] `createServer` is shorter by about 1,850 lines, with the figures here, and `1186`'s list is brought up to date.
- [ ] Nothing is in the release notes, as nothing changes for people. The docs of step 7 say where the code is now.
