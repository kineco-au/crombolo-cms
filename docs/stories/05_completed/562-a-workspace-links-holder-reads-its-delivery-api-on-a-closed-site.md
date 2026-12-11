# 562 — A workspace link's holder reads its Delivery API on a closed site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 379, 446

## Story

As someone shown a workspace by its link, on a site open only to its back-office users, I
want the link to open the workspace's Delivery API as it opens its pages, so that a front end
or a script given the link reads the workspace's content rather than being told to sign in.

## Context

Seen on 0.97.1, a site with `closed` access (446) and workspaces at their own hosts:

- A link is made for a workspace (`POST …/workspaces/<key>/links`).
- `GET https://<workspace host>/umbraco/delivery/api/v2/content/item/<key>` with the header
  `crombolo-workspace-link: <secret>` and no cookies answers **401**, "This site is open only
  to people signed in to it."
- On an open site the same request answers the workspace's version of the item, as 379
  means it to.

`inWorkspaceSite` (`server.ts`) accepts the header and runs the request in the workspace's
site (`workspaceSiteScope`). The page path's closed-site gate already stands aside there
(`if (closed && !workspaceSiteScope.getStore())`), but the Delivery API's gate does not: it
asks only for an API key, a back-office sign-in or Shared's cookie (447), so a holder already
let into the workspace is refused at its Delivery API.

## Acceptance criteria

- [x] On a closed site, a request answered in a workspace's site, by its link header, its
      link's cookie or a member's, reads that workspace's Delivery API as on an open site.
- [x] A request that carries none, or a withdrawn or lapsed link, is still refused as now: 404
      on a workspace's host, 401 on the site's own.
- [x] Nothing changes for Shared or for the site's own Delivery API on a closed site.
- [x] A test on a closed site makes a link, reads an item through the Delivery API with only
      the header, then withdraws it and is refused.

## Decided in planning

- No open decisions. The Delivery API's closed-site gate (`server.ts`, story 446) stands aside
  inside a workspace's site (`workspaceSiteScope`), as the page gate does: `inWorkspaceSite`
  has already checked the link header, the link's cookie or the member's access, and refused
  a stranger (404 on a workspace host, Shared on the site's own). Nothing else changes.
- Test as the story asks: closed site, link made, an item read with only the header, the link
  withdrawn, refused.

## Built

- The Delivery API's closed-site gate (`server.ts`) stands aside inside `workspaceSiteScope`.
- Test: `tests/site-access.test.ts`, a link read with only its header, then withdrawn (404).
