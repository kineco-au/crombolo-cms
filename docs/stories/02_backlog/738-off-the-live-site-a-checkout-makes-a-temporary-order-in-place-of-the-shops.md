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

Taken with the design, 2026-12-22, each asked on its own:

1. **Everywhere a cart's checkout is given** off the live site (`cart().checkoutUrl`, the cart's
   JSON, an island's cart): a workspace's site, its preview and Main's preview. The live site is
   unchanged.
2. **The site's own template draws it, Crombolo's plain page when there is none.** A site may add
   a template that is handed the order and drawn in its layout; without one, Crombolo's own plain
   page, with the same parts.
3. **What the cart knows, said plainly:** the lines with their quantities and costs, the subtotal,
   each discount code and what it took off, the total, and "Tax and shipping are added at the
   shop's checkout."
4. **A line sold out since it was added refuses the checkout,** as the shop would: no order is
   made, and the page names it: "<item> is sold out. Take it out of your cart to check out."
5. **The order is a scratch record** of kind `order`: on the card ("Place an order"), on the
   Temporary records tab (story `734`) under *Orders*, gone with the visit. The cart is emptied,
   as a placed order would leave it; the shop's own cart is left to expire as its carts do.
   Nothing is paid, no stock moves, and the shop is not told.

## Design

Approved 2026-12-22, with the money lines and the sold-out page added from decisions 3 and 4: "Off
the live site, checkout shows a temporary order" and "Off the live site, checkout refuses a
sold-out item", on the board "Story 645: server actions in the back office"
(https://claude.ai/artifact/RpLqH6Hy5e7nebncCjUi3Q). Words: the tag "Temporary order", the heading
"Order not placed", "Nothing was paid and the shop was not told.", "Back to the shop".

## Acceptance criteria

- [ ] Off the live site, every checkout address a cart gives is Crombolo's own; on the live site it
      is the shop's, unchanged. A test of each place, with the sample shop.
- [ ] Following it makes a temporary order from the cart in the visit's store and shows it, as
      designed, with decision 3's money lines; the shop is not asked to place or pay for anything.
- [ ] A site's template for the order is used where there is one, handed the order, and Crombolo's
      plain page where there is not; a test of each, and the template documented.
- [ ] A sold-out line refuses the checkout with decision 4's words, and no order is made.
- [ ] The order is on the card after checkout, on the Temporary records tab under *Orders*, and in
      `crombolo workspace records <name> --kind order`; it goes with the visit.
- [ ] Another visit sees no order; a second checkout in the same visit makes a second order.
- [ ] A browser test: a cart filled and checked out on a workspace's site shows the order page, and
      the shop's checkout is never reached.
- [ ] Tests on SQLite and Postgres.
- [ ] `docs/rendering.md`, `docs/commerce.md` (or where the cart is documented) and the release
      notes, which say what checkout does off the live site.
