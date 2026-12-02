# 486 — A closed site stays closed to an unchecked preview link

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As the owner of a site closed to the public, I want a preview link to open only what it is for, so that nobody reads the sitemap or media by adding a parameter.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-07.

`previewLinkOpens` answers yes to any GET carrying `crombolo-preview`, whatever its value (`server.ts:3356`). The token is checked later and only for pages, so with `CROMBOLO_SITE_ACCESS=users` the sitemap, unprotected media and the member GET routes answer `?crombolo-preview=x`.

## Decisions (2026-12-02)

- **The link is answered at the gate, not checked there.** A preview link's token is used
  once (`SingleUseTokens`), so the gate cannot test it and pass the request on: a spent
  token still reads as signed. Instead a request carrying the parameter, from someone not
  signed in to a closed site, is handed to `usePreviewLink` at the gate: a good token is
  swapped for the preview cookie, and either way the answer is the redirect to the clean
  address, which the gate then holds to the cookie's rule (the link's one page and what
  that page loads).

## Plan

1. **Gate** (`packages/server/src/server.ts`, `previewLinkOpens` and its caller at `:2651`):
   the parameter no longer opens anything. Where it is present on a closed site and nobody
   is signed in, `usePreviewLink` answers there; the request never reaches `siteRoute`.
2. **Unchanged:** an open site, a signed-in person on a closed site, a good link opening its
   page and the page's assets.
3. **Tests** (`tests/site-access.test.ts` or `tests/preview-link.test.ts`): the sitemap, a
   media file, a member route and a generated script with `?crombolo-preview=x`, and with a
   spent token, each refused on a closed site; a good link still opening its page.
4. **Docs:** release notes under Security, the scan report.

Shares `usePreviewLink` with story 487, whose check on the redirect's address lands in the
same function: the two are less work built together. No migration, no data-layer change:
the SQLite suite.

## Acceptance criteria

- [x] A request carrying the parameter passes the gate only when its token is a live link.
- [x] A wrong or spent token gets the closed site's refusal, for the sitemap, media, deferred parts and scripts.
- [x] A good link still opens its page and what the page loads.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **Gate** (`packages/server/src/server.ts`): on a closed site, for someone not signed in,
  `usePreviewLink` answers at the gate; `previewLinkOpens` no longer takes the parameter's
  presence for anything, only a used link's cookie.
- **Tests** (`tests/site-access.test.ts`): the sitemap, a site route, the home page and a
  media address, with a made-up token and with a spent one, on both nodes: each sent to
  the clean address with no cookie and no body; the existing test of a good link stands.
- **Docs:** release notes, the scan report.
