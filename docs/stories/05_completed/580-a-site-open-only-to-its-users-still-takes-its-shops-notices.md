# 580 — A site open only to its users still takes its shop's notices

**Epic:** V — Commerce · **Priority:** should · **Size:** S
**Depends on:** 446, 568

## Story

As a developer whose staging copy is open only to its back-office users and sells through a
shop, I want the shop's change notices to reach it, so that editors there see a product's
price and stock change at once rather than up to a minute later, and Settings → Commerce's
"subscribe again" points the shop at an address that answers.

## Context

- `siteAccess: 'users'` (446) closes a site to everyone but its back-office users, and lets
  through what checks its own credentials: the Management API, the remote, the token exchange,
  the Delivery API with its key ([configuration.md](../../configuration.md#a-site-open-only-to-its-back-office-users)).
- `POST /crombolo/commerce/webhooks` (568) checks its own caller: each notice is verified
  against the connector's webhook secret before anything is done with it. But in
  `server.ts` the closed site's check comes before the route, so a closed site refuses every
  notice, and a staging copy, the case 446 names, never hears from its shop.
- `crombolo commerce connect` and Settings → Commerce's "subscribe again" subscribe
  `CROMBOLO_APPLICATION_URL`, so on a closed site they subscribe an address that refuses.

## Plan

- **The route is answered before the closed site's check,** as the other routes that check
  their own credentials are, for `POST` only. A notice that doesn't verify is refused as it
  is today, so a stranger learns nothing more than on an open site.
- **The docs:** configuration.md's "What doesn't" list names the shop's notices;
  commerce.md's "Subscribing" says a closed site takes them.
- **Tests:** on a closed site, a signed notice is taken (the cache dropped, the event
  raised) and an unsigned one refused, both with no session; a `GET` to the path still needs
  a user.

## Acceptance criteria

- [x] A site with `siteAccess: 'users'` takes a shop's signed notice with no session, and
      refuses an unsigned one as an open site does.
- [x] Nothing else at that path, and no other path, is opened.
- [x] configuration.md and commerce.md say so.

## Built

- **`server.ts`:** `route()` answers a `POST` to `COMMERCE_WEBHOOK_PATH` before the closed
  site's check, when `siteAccess` is `users`, the site has a shop, and the request is not
  under a workspace's site scope. `siteRoute()` answers it as before, through the same
  `commerceNotice()`. A notice that doesn't verify is `401`, as on an open site.
- **Docs:** configuration.md's "What doesn't" names the shop's notices; commerce.md's
  webhook bullet says a closed site takes them.
- **Tests** (`tests/commerce-freshness.test.ts`): on a closed site, with no session, a
  signed notice is taken (`{ items: 1 }`, the event raised) and a wrong signature is `401`;
  a `GET` to the path, and a `POST` beneath it, are refused as any other path is; a closed
  site with no shop refuses the notice as it refuses any `POST`.

### Departures

- **A closed site with no shop** keeps the path closed, refused as any other path is,
  rather than answering `404` as an open site with no shop does: a `404` there would tell a
  stranger something a closed site otherwise keeps to itself, and there is no shop whose
  notices need to reach it.
- **A workspace's address** is left closed in the code; no test sets up a workspace's own
  address for it.
