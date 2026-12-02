# 487 — A cleaned address never leaves the site

**Epic:** I — Hardening · **Priority:** should · **Size:** S
**Depends on:** —

## Story

As a visitor, I want a link on a site's own host to keep me on it, so that it cannot be used to send me somewhere else.

## Context

From the security scan of 2026-12-02 (`docs/scans/2026-12-02-scan.md`), finding S2026-12-02-08.

Three places swap a way-in in the address for a cookie and answer `303` to the request's own path, unchecked: Shared (`server.ts:2989`), a workspace (`:3112`) and a preview link (`:3290`). `//evil.example/?crombolo-shared-link=x` would answer `Location: //evil.example/`. Story 410 fixed this shape for `workspaces/{key}/open` only. Not run: whether the server passes a path starting `//` through.

## Settled (2026-12-02)

A request for `//evil.example/?crombolo-shared-link=x`, and for `/\evil.example/…`, reaches
the server with the path `//evil.example/`, and the address cleaned of the parameter is
`//evil.example/`: tried against a bare `Bun.serve` over a raw socket. A tab in the request
line is refused by the server before it is routed, and `/%2F%2Fevil.example/` stays a path
on the site. So the finding holds for the first two, and the story stands.

## Decisions (2026-12-02)

- **One check, the one sign-in already uses:** `localReturnUrl` (`packages/core/src/return-urls.ts`),
  which resolves the path against a probe origin and takes it only if it stays there.
- **Refused with a 400,** no cookie set and nothing redirected, as story 410's is.

## Plan

1. **A helper** in `packages/server/src/server.ts`: the cleaned address of a way-in, or
   undefined where it would leave the site, on `localReturnUrl`.
2. **Its three callers:** `swapForSharedCookie` (`:2989`), the workspace hand-off and link
   (`:3112`), and `usePreviewLink` (`:3290`). Each answers 400 before reading the token.
3. **Story 410's own check** (`workspaces/{key}/open`) is left as it is: it validates a path
   given in a body, not the request's own, and already holds.
4. **Tests:** each of the three with `//other.test/` and `/\other.test/` answered 400 with
   no `Location` and no cookie; each with an ordinary path redirecting as before.
5. **Docs:** release notes under Security, the scan report.

Shares `usePreviewLink` with story 486. No migration, no data-layer change: the SQLite suite.

## Acceptance criteria

- [x] First, whether such a request reaches the swap is settled: it does (above).
- [x] All three answer only a path on their own host: `//`, a backslash or a control character after the slash is refused with a 400.
- [x] One helper does it for the three; 410's own check stays.
- [x] A covering test that fails before the fix.
- [x] The release notes carry it under `### Security`, and the scan report's finding names this story as fixed.

## What was built (2026-12-02)

- **`cleanedAddress` and `leavesTheSite`** (`packages/server/src/server.ts`), on
  `localReturnUrl`: the three swaps (`swapForSharedCookie`, the workspace hand-off and
  link, `usePreviewLink`) answer 400 before reading the token where the cleaned address
  would leave the site.
- **Tests** (`tests/site-access.test.ts`): all five parameters with `//other.test/`,
  `/\\other.test/` and one with a query, on both nodes, the workspace ones on a
  workspace's own host: 400, no `Location`, no cookie; an ordinary address cleaned and
  redirected as before.
- **Docs:** release notes, the scan report.
