# 738 — Off the live site, a checkout makes a temporary order in place of the shop's

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** 726, 734

## Story

As someone trying a workspace's site or a preview, I want checking out to show me the order my cart
would make, without reaching the shop's real checkout, so that I can test buying without paying.

## Context

Found building story `726`, 2026-12-22. Its decision 4 was that the cart really changes and placing
the order makes a scratch order. But a cart's checkout is the shop's own page: `checkoutUrl`
(`packages/core/src/commerce.ts`), a Shopify store's hosted checkout, or the sample shop's. Crombolo
never places the order, so there was nothing to intercept, and a tester on a workspace's site who
follows checkout reaches the real shop's payment page. The maintainer chose to replace it off the
live site.

## Decisions

Taken 2026-12-22: off the live site, the cart's checkout address is Crombolo's own, which makes a
temporary order from the cart in the visit's scratch store (story `726`) and shows it.

Defaults, to be confirmed with the design:

1. **Everywhere a cart's checkout is given** off the live site (`cart().checkoutUrl`, the cart's
   JSON, an island's cart): a workspace's site, its preview and Main's preview. The live site is
   unchanged.
2. **The order page** is Crombolo's own, on the site's address: its lines, quantities, prices and
   total as the shop gave them for the cart, headed as an order that was not placed, with a link
   back to the page the tester came from. Nothing is paid, no stock moves, and the shop is not told.
3. **The order is a scratch record** of kind `order`: listed on the Temporary records tab (story
   `734`) and on the card, gone with the visit. The cart is emptied, as a placed order would leave it.
4. **The real cart stays the shop's**: the scratch order is made from it, and the shop's cart is
   left as it was (it expires as the shop's carts do).

## Design

An artboard of the order page, to be drawn and approved before building.

## Acceptance criteria

- [ ] Off the live site, every checkout address a cart gives is Crombolo's own; on the live site it
      is the shop's, unchanged. A test of each place, with the sample shop.
- [ ] Following it makes a temporary order from the cart in the visit's store and shows it, as
      designed; the shop is not asked to place or pay for anything.
- [ ] The order is on the card after checkout, on the Temporary records tab under *Orders*, and in
      `crombolo workspace records <name> --kind order`; it goes with the visit.
- [ ] Another visit sees no order; a second checkout in the same visit makes a second order.
- [ ] A browser test: a cart filled and checked out on a workspace's site shows the order page, and
      the shop's checkout is never reached.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/rendering.md`, `docs/commerce.md` (or where the cart is documented) and the release
      notes, which say what checkout does off the live site.
