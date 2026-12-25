# 805 — How an address was answered

**Epic:** O — Building a site · **Priority:** could · **Size:** S · **Release:** 0.112.0
**Depends on:** 799, 800

## Story

As a developer, I want to see how a page's address was matched and what a visitor would be sent, so that I can tell why a page got the template, the redirect or the caching it did.

## Context

From the proposal [`developer-tools-in-preview.md`](../../proposals/developer-tools-in-preview.md), written up 2026-12-24.

The page's Info tab says what makes it each member's own (story 264), and a redirect made by the
page's code gives a notice (story 206). Nothing puts the whole answer in one place.

## Decided

Nothing was left for the maintainer to choose, 2026-12-25. Taken as defaults, not asked:

- **What is listed is what the server already knows,** and only of the page previewed. An address typed to be tried is left out.

## Proposed

- **How it was answered:** the domain and language it matched, the page, the template chosen for its
  type, the middleware that ran in order, and a redirect where the page's code made one.
- **What a visitor would be sent:** whether copies are shared and for how long, and which files make
  the page each member's own.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboard 54. A tab of story `800`'s panel.

## Acceptance criteria

- [x] The panel names the domain, language, page, template and each middleware in order, and a
      redirect the page's code made.
- [x] It says whether a visitor's copy is shared and for how long, and which files make it their own,
      as the page's Info tab does.
- [x] **The command line:** `crombolo content inspect <page> --route`. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, `docs/rendering.md`, release notes.

## Implementation

- **The report** has a `route` (`ReportRoute`, `packages/common/src/developer-report.ts`), gathered by
  `packages/server/src/developer-route.ts`: no migration. `outcome.by` is the drawing whose code redirected.
- **Matched by what decides it:** `PublishedCache.resolve` and a new `domainFor` beside it, the renderer's own choice of
  template, and `sharingOf` in `server.ts`, taken out of the Info tab's `pageSharing` and used by both.
- **Middleware:** `runStage` tells a preview's chain each one it runs. The back office's frame asks for a page by its key, so a
  matcher that names a path is not met there: such a one is listed as *Not run in preview*, and the copy is said to be shared
  "before middleware". The command runs no middleware and says *not run here*.
- **The visitor's part** draws the published page once more, signed out, for a developer render alone. It is written again once
  the middleware has answered, where one read cookies, set one or gave a `Cache-Control`.
- **The panel:** `developer-tools-route.js` and `developer-tools-route-model.js`. A component's name opens its file, as *Open* does.
- **Differs from the drawing:** a page that shows the signed-in member is shared with signed-out visitors, so *Shared copy* says
  "Yes, for 5 minutes, for signed-out visitors" in place of the drawn "No". A redirected page keeps its other rows. Templates
  are in `components/content-types/`.
- **The Info tab** now counts the Cart page as not shared, as it is sent.
- **Seen in a browser,** 2026-12-25, on a real site: the tab at the side, at the bottom and in its own window, a redirect, a member's file,
  a middleware not run and then run by following a link, and a workspace's preview.
- **Unticked:** Postgres, which only CI runs.
- **Gaps:** a middleware that answers or redirects by itself leaves no report. In `check` mode the Info tab says no copies are
  kept where they are kept and checked; this tab says how long.
