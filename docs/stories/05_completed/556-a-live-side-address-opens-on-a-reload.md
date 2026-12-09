# 556 — A live-side address opens on a reload

**Epic:** E — Cross-cutting · **Priority:** must · **Size:** S
**Depends on:** 545

## Story

As someone working on a site's live side in the back office, I want an address on that side to
open when I reload it, bookmark it or paste it, so that the live side behaves like the rest of
the back office.

## Context

Story 545 put the live site's sections at `<backoffice>/live/section/…`. The switcher reaches
them by navigating inside the back office, which works. But the server serves the back office's
page only for the first path segments in `SPA_ROUTES` (`packages/backoffice-host/src/paths.ts`:
`section`, `home`, `preview`, `upgrade`, `install`, `oauth_complete`, `logout`, `error`), and
`live` is not among them. So a reload of `<backoffice>/live/section/content`, a bookmark, or a
link to it answers a plain `404 Not Found` from the server instead of the back office.

Found on 0.97.0: opening `/crombolo/live/section/member-management` directly answers 404, while
clicking the switcher's live entry from `/crombolo/section/content` lands on the same address
and works.

## Acceptance criteria

- [x] `<backoffice>/live/section/<pathname>` and anything below it is served the back office's
      page, as `section/…` is, and opens on the live side at that section.
- [x] Anything else under `<backoffice>/live/` that isn't a route the back office owns is still
      a 404.
- [x] A test requests a live-side address directly and gets the back office's page, and one for
      an unknown path under it gets a 404.

## Decided in planning

- No open decisions. `isSpaRoute` (`packages/backoffice-host/src/paths.ts`) also serves
  `live/section/…`; nothing else under `live/` (a bare `live`, `live/home`, `live/x`) is served.
  Unit tests in `tests/backoffice-host.test.ts` and a server test requesting both addresses.

## Built

- `isSpaRoute` serves `live/section` and below; nothing else under `live/`.
- Tests: `tests/backoffice-host.test.ts` (the paths), `tests/live-site.test.ts` (the page
  served, and a 404 for `live/home`).
