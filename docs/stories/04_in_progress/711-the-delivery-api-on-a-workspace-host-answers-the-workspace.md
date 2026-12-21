# 711 — The Delivery API at Crombolo's address answers a workspace's site on its host

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** —
**Depends on:** 626

## Story

As someone previewing a workspace through a front end built apart, I want the Delivery API at
Crombolo's own address to answer from the workspace's site on that workspace's host, as Umbraco's
address already does, so that the front end shows the workspace's changes, not Main's.

## Context

Found by story 626's tests, 2026-12-21. It is older than 626.

- The Delivery API answers at two addresses (`docs/delivery-api.md`):
  - Crombolo's own, `/crombolo/delivery/api/v2/**` (`FIXED_DELIVERY_API_PREFIX`). The docs name it
    first, and `@crombolo/delivery-client` and `@crombolo/next-integration` call it.
  - Umbraco's, `/umbraco/delivery/api/v2/**` (`DELIVERY_API_PREFIX`), for Umbraco's own clients.
- `inWorkspaceSite` (`packages/server/src/server.ts`) puts a request on a workspace's host (or one
  carrying its link, header or cookie) onto that workspace's site. It knows only Umbraco's prefix.
- Crombolo's address sits below the back office's path, which `inWorkspaceSite` passes straight
  to Main. So on a workspace's host it answers Main's content, settings, dictionary and, since
  626, analytics. Umbraco's address on the same host answers the workspace's.
- **What it means:** a Next.js or single-page front end previewing a workspace, through
  Crombolo's own client, shows Main and not the workspace. Nothing leaks: Main's published content
  is what that front end would see anyway. But the preview is wrong.
- **What the fix must keep:** a front end's own host isn't a workspace's, so only requests on a
  workspace's host, or carrying its link, header or cookie, change. On Main's host both addresses
  answer as now. On a workspace's site, the workspace rules hold: answered to a member or a link's
  holder, never cached or indexed, and analytics answer every field empty (626).

## Decision

Maintainer, 2026-12-21: **Crombolo's address answers a workspace's site exactly as Umbraco's does:**
on the workspace's host, and with its link, header or cookie, under the same rules. The two
addresses always agree.

## Plan

`inWorkspaceSite` (`packages/server/src/server.ts`) treats `FIXED_DELIVERY_API_PREFIX` as it treats
`DELIVERY_API_PREFIX`, ahead of the back-office pass-through, so only the Delivery API below the back
office's path changes. Then check the Delivery API's handler is reached the same way from both
prefixes inside a workspace's site.

## Acceptance criteria

- [ ] A test, failing first: on a workspace's host, `/crombolo/delivery/api/v2/content/item/…`
      answers the workspace's unmerged change, as `/umbraco/delivery/api/v2/…` does.
- [ ] The same by the workspace's link, header and cookie, and for settings, dictionary and
      analytics (every field empty).
- [ ] The answer carries the workspace's caching (private, no-store, not indexed), and is refused
      without access as Umbraco's address is.
- [ ] On Main's host, and for every back-office route below the same path, nothing changes.
- [ ] `@crombolo/delivery-client` pointed at a workspace's host reads the workspace: a test.
- [ ] `docs/delivery-api.md` and `docs/workspaces.md` say both addresses answer a workspace's site
      on its host. Release notes under `### Fixed`. Tests on both databases.
