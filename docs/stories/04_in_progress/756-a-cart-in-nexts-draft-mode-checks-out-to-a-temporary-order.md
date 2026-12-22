# 756 — A cart in Next's draft mode checks out to a temporary order

**Epic:** F — Headless · **Priority:** should · **Size:** S
**Depends on:** 738

## Story

As someone previewing a shop built with Next, I want its checkout to show me a temporary order, so
that trying a draft never takes me to the shop's payment page.

## Context

Found building story `738`, 2026-12-22. `@crombolo/next-integration` makes its `cart` with no
`preview` option (`packages/next-integration/src/index.ts`), so in draft mode the cart's checkout is
still the shop's. Its reads use the draft client; the cart does not. `@crombolo/delivery-client`
sends its preview on cart changes since story `738`.

Passing the preview gives the cart Crombolo's checkout address, on Crombolo's own host. The order
belongs to a visit there, and the visitor's browser is previewing in the app and not at that host,
so the page would answer 404.

## Decisions

Taken 2026-12-22:

1. **The order is on Crombolo's page, let in by a one-time pass.** The checkout address a previewing
   app is given carries a pass that is signed, works once and lasts minutes. It lets that browser
   in to the one order it makes and nothing else: no draft, no other page, no preview of the site.
   No app has to write a page, and any app using `@crombolo/delivery-client` gets it, not only one
   on Next.

Settled from the code, told to the maintainer:

2. **"Back to the shop"** goes to the app's address, from the app preview address in Settings.
3. **The app's own cart stays full:** the app keeps its id in a cookie of its own.
4. **An app previewing a workspace's site** (story `711`) gets the same, the order in that workspace.

## Acceptance criteria

- [x] In draft mode the integration's cart is read and changed as a preview, and out of it as now.
- [x] Following its checkout makes a temporary order and shows it, with nothing asked of the shop.
- [x] The pass works once and for minutes, opens its own order and nothing else, and is refused
      changed, used, run out, for another cart, and on the live site; a test of each. A reload of
      the order in the same browser shows it, until the visit ends.
- [x] "Back to the shop" goes to the app.
- [x] An app previewing a workspace's site gets an order in that workspace; a test.
- [ ] Tests on SQLite and Postgres, and of the integration in and out of draft mode. SQLite and the
      integration's are run; Postgres runs in CI.
- [x] `docs/delivery-api.md`, the integration's docs and the release notes.

## Implementation

Built on `story-756`, 2026-12-22. No migration: an order is a row of `scratch_record` (738) and a
used pass one of `single_use_token` (368).

- **The integration** (`packages/next-integration/src/index.ts`): each of `cart`'s calls asks Draft
  Mode, as a read does, and goes through the draft client, never kept.
- **The pass** (`packages/server/src/order-pass.ts`): `&pass=` on the checkout address the Delivery
  API gives an app (`checkoutForApp` in `server.ts`): a `Preview: true` request, once its key or token
  is checked, or one with a workspace's link in its header. A browser reading the same API on a
  workspace's site by its cookie is let in already, and is given the address as it was. It is
  signed with a key of its own and holds the cart, the workspace, a single-use id and an end 10
  minutes on.
- **Following it** (`inOrderVisit`): answered ahead of a workspace's access and a closed site's
  gate, for the checkout and the orders alone. The visit is held by a cookie of its own,
  `crombolo_order_visit`, signed, `Path=/crombolo/scratch/`, never the `crombolo-scratch` one the
  rest of the site reads. So `previewsMain` is false for that browser, its other pages are the live
  site's, and their wrapped operations are performed. The order's page alone is at a preview's
  place, so what its template wraps and its forms post is intercepted.
- **Spent by the order it makes,** in `checkOut`, after the cart is read: a prefetch (503), an item
  sold out (409) and a shop that is down (503) leave it. The same browser following it again goes
  to its order. Everything else is a 404: "This checkout link has run out. Check out again from
  the shop."
- **Back to the shop:** the scheme and host of `deliveryApi.preview.url`, or of the Cart's own in
  `preview.urls`, else another type's.

Taken by the build:

- On a closed site and for a workspace's order, Crombolo's plain page is drawn and never the site's
  template: its styles, scripts and links are not open to that browser.
- With no preview address set, "Back to the shop" is the site's shop as in 738; it is left out on
  a closed site and for a workspace's order, where it would lead nowhere.
- A cart that is empty or forgotten goes to the app.
- An order made by a pass is no signed-in person's, so it is on no one's *Temporary records* tab,
  as a link holder's is not.
- A preview token that has run out is refused a cart with a 401 in Draft Mode, as it is a page.

Tests: `tests/order-pass.test.ts`, `tests/next-integration.test.ts` ("the cart") and
`tests/temporary-orders.test.ts`, whose previewing app's addresses now carry a pass. On SQLite, with
the existing files of what 756 and 757 touch: 1417 pass and 2 skipped in 95 files.
