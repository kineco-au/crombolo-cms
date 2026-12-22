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

- [x] Off the live site, every checkout address a cart gives is Crombolo's own; on the live site it
      is the shop's, unchanged. A test of each place, with the sample shop.
- [x] Following it makes a temporary order from the cart in the visit's store and shows it, as
      designed, with decision 3's money lines; the shop is not asked to place or pay for anything.
- [x] A site's template for the order is used where there is one, handed the order, and Crombolo's
      plain page where there is not; a test of each, and the template documented.
- [x] A sold-out line refuses the checkout with decision 4's words, and no order is made.
- [x] The order is on the card after checkout, on the Temporary records tab under *Orders*, and in
      `crombolo workspace records <name> --kind order`; it goes with the visit.
- [x] Another visit sees no order; a second checkout in the same visit makes a second order.
- [ ] A browser test: a cart filled and checked out on a workspace's site shows the order page, and
      the shop's checkout is never reached. Written, `tests/browser/temporary-order.browser.ts`,
      and not run: CI runs it.
- [ ] Tests on SQLite and Postgres. The files of what was touched pass on SQLite (below); Postgres
      runs in CI.
- [x] `docs/rendering.md`, `docs/commerce.md` (or where the cart is documented) and the release
      notes, which say what checkout does off the live site.

## Implementation

Built on `story-738`, 2026-12-22. No migration: an order is a row of `scratch_record`, of kind
`order`.

- **The address** (`checkoutOffLive` in `packages/server/src/server.ts`, `givenCart` in
  `commerce-site.ts`): the node replaces a cart's `checkoutUrl` as the connector answers it, so
  `cart()`, a workspace's own process and the Delivery API's `commerce/cart` all have it. It is
  absolute, `/crombolo/scratch/checkout?cart=<id>` on the address asked, with the page's culture
  where it has one, so the order's prices are the cart page's.
- **The checkout** (`checkOut`): a GET followed by a person, never one a browser reads ahead of or
  a script makes (`isFollowed`). The order's key is made from the cart's id and what it holds, so
  one cart makes one order however often its link is followed; it then goes to
  `/crombolo/scratch/orders/<key>`, which a reload shows again. The cart's cookie goes. An empty
  or forgotten cart goes to the Cart page; a shop that is down is a 503 in the cart's words.
- **The order** (`packages/server/src/scratch-orders.ts`): `TemporaryOrder`, in `@crombolo/core`
  and exported from `@crombolo/crombolo`, made from the cart alone.
- **The template:** `components/content-types/commerceCart/temporaryOrder.tsx`, named by its
  folder as `productCatalogue/product.tsx` is, handed `order` in `PageProps`; drawn on the Cart
  page, else the home page, in the site's process or a workspace's. `crombolo components new
  commerceCart/temporaryOrder` writes one on a site with a shop, and `components check` knows it.
  With none, or one that fails, Crombolo's plain page.
- **Listed** as "3 items, £115.20" of kind *Order* (`scratch-listed.ts`,
  `workspace-records-model.js`). `order` is a kind only where the site has a shop.

What a cart says of a discount: the codes, whether each applies, and the subtotal and total;
never what each code took. So the page has one discount row, naming every code that applied, with
the difference between subtotal and total, and no amount where they are the same.

Taken by the build:

- An item is named with its variant, "Harbour Single Malt, 12 years", so a sold-out one is known.
  Several sold out are each named, on a line each.
- A line's price is what the shop says it costs, or its full price where only those add up to the
  shop's subtotal, as with the sample shop, which takes a discount off each line too.
- "Back to the shop" is the first Product catalogue with a template, else the home page; for a
  refused checkout, the Cart page. The refusal is answered 409.
- A real record naming an order is refused in story 733's words: "The order is a temporary record
  and can't be saved outside this preview."
- A `Preview: true` request to the Delivery API is a preview, so its cart's address is Crombolo's.
  A cart is read and changed by the key or a preview token, as a page is read, and
  `@crombolo/delivery-client` sends `Preview` and the token on cart changes as on reads.
- **A used preview link into Main (story 368) is Main's preview,** on every page the browser opens
  while its cookie lasts (`previewsMain` and `mainPreviewLink` in `server.ts`, on the same
  `linkedPreview` that decides whether it shows the draft). It was the live site to stories 725
  to 727. The place of a render, an action, a route and middleware, the visit's scratch store and
  the forms' signed field all follow it; the published pages beside its draft are
  `private, no-store` and not counted. *Exit preview* ends it. A link into a workspace is as it
  was.
- A form on a not-found or error page says where its page was drawn, as any page's does
  (`statusResponse` and `renderNotFoundPage`), so it is intercepted in a preview and on a
  workspace's site; the page is `private, no-store` there.

Limits:

- A front end built apart keeps the cart's id itself, so its cart is not emptied, and its visitor
  sees the order only where their browser is let into the workspace's site or is in the preview at
  Crombolo's address; elsewhere the address is a 404. The shop is not reached either way.
- `@crombolo/next-integration`'s `cart` does not ask as a preview in Draft Mode, so there its
  checkout is still the shop's.
- A page a workspace's own process draws, as it changed a component, fails on a React island and
  leaves an `<Island>` unmounted, on `main` as here, since story 378.
- A page opened through a preview link shows its holder no way out of the preview.

Words a person sees: the design's; "Place an order" and "3 items, £115.20" on the card; "Orders"
and "Order" on the tab.

Tests, on SQLite: `temporary-orders` (a site in this process and a real workspace process),
`temporary-orders-cli`, `preview-link-intercepts`, `delivery-client`, `workspace-records`, and the
existing files of what was touched: 1092 pass and 2 skipped in 96 files, then, with the
not-found page's form added, 509 pass and 2 skipped in the 39 files nearest it. The order's page, the refusal, the card and the tab were looked at once in Chromium by a
throwaway script. The full suites, Postgres and the browser suite are not run here.
