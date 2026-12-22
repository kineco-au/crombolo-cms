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

- [ ] In draft mode the integration's cart is read and changed as a preview, and out of it as now.
- [ ] Following its checkout makes a temporary order and shows it, with nothing asked of the shop.
- [ ] The pass works once and for minutes, opens its own order and nothing else, and is refused
      changed, used, run out, for another cart, and on the live site; a test of each. A reload of
      the order in the same browser shows it, until the visit ends.
- [ ] "Back to the shop" goes to the app.
- [ ] An app previewing a workspace's site gets an order in that workspace; a test.
- [ ] Tests on SQLite and Postgres, and of the integration in and out of draft mode.
- [ ] `docs/delivery-api.md`, the integration's docs and the release notes.
