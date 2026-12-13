# 572 — A visitor fills a cart and checks out

**Epic:** V — Commerce · **Priority:** should · **Size:** XL
**Depends on:** 565

## Story

As a visitor, I want to add products to a cart, change it, and pay at the shop's checkout, so that I can buy from the site.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **The cart is the platform's:** Crombolo holds only its id, in a host-only cookie.
- **`<AddToCart>` and `<Cart>` call server actions** (`docs/rendering.md`, "Server
  actions"), so the platform's token stays on the server. A form without JavaScript still
  adds to the cart.
- **The count in the header never makes a page personal:** `<CartLink>` renders as a plain
  link, and its island asks for the count once the page has loaded.
- **Discount codes** are entered in `<Cart>` and applied to the platform's cart.
- **Checkout is the platform's:** the cart's checkout address. Nothing about payment
  reaches Crombolo. Gift cards, tax and shipping are the checkout's.
- **Islands are built from the site's own components folder,** so `crombolo commerce add`
  copies the components into it, the site's to change.
- **When the platform does not answer:** "The shop is not answering. Try again in a moment."

## Decisions

Settled 2026-12-13:

- **The cart page is a built-in page type, "Cart" (`commerceCart`),** offered only with a
  connector, as Product catalogue is (570): an editor places it, names it and writes around
  it; it is always private and never cached; the first published one is the cart.
- **The browser parts come in two sets, chosen on add:** plain `<Island>` modules in
  `components/client/` by default, needing no framework; `crombolo commerce add --react`
  writes `'use client'` components instead. Both are tested.

## Plan

- **The connector's cart:** `createCart`, `cart`, `addLines`, `updateLines`,
  `removeLines`, `applyDiscountCodes`, each answering a `Cart` (lines with their variant,
  product, quantity, cost and whether still available; totals; discount codes and whether
  each applies; `checkoutUrl`) or `null` for a cart the platform no longer has. The call's
  context gains `buyerIp`. Conformance checks for each; `@crombolo/commerce-sample` keeps
  carts in memory, expires them, and has a code `SAMPLE10`.
- **The cart in core:** `cart()` for actions and the cart page, over the bounded
  connector: reads and writes the one cookie, `__Host-crombolo-cart` (HttpOnly, Secure,
  SameSite=Lax, thirty days; plain `crombolo-cart` over http in development); a cart the
  platform has forgotten is dropped and the next add starts another. Nothing of the cart is
  cached.
- **What is copied:** `actions/cart.ts` (`add`, `update`, `remove`, `discount`, `count`),
  `components/shared/AddToCart.tsx`, `Cart.tsx`, `CartLink.tsx`, and their browser parts,
  plain or React; `cart` added to the config's `actions`, or the line to add printed when
  the config is not one it can edit. Run again, a file unchanged since it was written is
  refreshed, and a changed one left as it is and named.
- **No page made personal by the cart:** `<AddToCart>` reads no `actionState`; without
  JavaScript its form goes on to the cart page, and with it the browser part shows "Added"
  and updates `<CartLink>`. `<CartLink>` renders a plain link; its part asks `count` once
  the page has loaded.
- **The cart page:** `<Cart>` lists the lines, a line no longer available saying so in
  words, quantities, removal, a discount code, the totals, and a button to `checkoutUrl`.
  When the platform does not answer: "The shop is not answering. Try again in a moment."
- **Posts:** through the actions' pipeline (CSRF, the rate limit, the time limit); a post
  from another origin refused.
- **Tests:** `tests/commerce-cart.test.ts` (SQLite: no data layer): the conformance
  checks, the cookie, each action without and with JavaScript, a forgotten cart, an
  unavailable line, a discount code, the cart page private and a product page still
  cacheable, CSRF and the rate limit, `commerce add` plain and `--react` and run twice. One
  browser test: add, see the count, reach the checkout address.
- `docs/commerce.md`, "The cart", with the one cookie it sets for a consent banner.

## Acceptance criteria

- [x] `CommerceConnector` gains the cart's calls, the conformance suite checks them, and `@crombolo/commerce-sample` passes (565 left them to this story).

- [x] `crombolo commerce add` copies `<AddToCart>`, `<Cart>`, `<CartLink>` and their actions into the site, and says what it wrote; run again, it overwrites nothing changed.
- [x] Adding a variant makes a cart on the platform the first time and sets one host-only cookie; changing a quantity, removing a line and applying a discount code change that cart.
- [x] With JavaScript off, a product's form adds to the cart and returns to the page.
- [x] A page showing `<CartLink>` stays cacheable, and carries nothing of the visitor's cart in its HTML.
- [x] The cart page is never cached, and its button goes to the platform's checkout address.
- [x] A variant no longer available says so in the cart, in words, and the rest of the cart stands.
- [x] A cart the platform no longer has (expired, or paid for) is forgotten, and the next add starts another.
- [x] The actions refuse a post from another origin, and are rate-limited as form posts are.
- [x] Tests cover the actions and the cookie against the fake connector; a browser test adds to a cart and reaches the checkout address.

## Built

- **The connector's cart** (`packages/core/src/commerce.ts`): `createCart`, `cart`,
  `addLines`, `updateLines`, `removeLines`, `applyDiscountCodes`, bounded as every call;
  `CommerceContext.buyerIp` on calls made for a visitor. Three conformance checks, given
  `cart: { variant, discountCode }`. The sample keeps carts in `carts`, expires them after
  ten days, skips a sold-out variant, and takes `SAMPLE10`.
- **`cart(context?)`** (`packages/render/src/cart.ts`, exported from
  `@crombolo/crombolo/server`) over `site().commerce.carts` (`siteCarts` in
  `packages/server/src/commerce-site.ts`). A change answers `{ ok, cart }` or
  `{ ok: false, status, message }`: `403` when `Sec-Fetch-Site` or `Origin` says another
  site, `503` with "The shop is not answering. Try again in a moment.". Actions' scope now
  carries the caller's address and the host asked for (`RequestValues.address`, `.host`).
- **The cookie:** `__Host-crombolo-cart`, or `crombolo-cart` without `secureCookies`.
- **The Cart type** (`commerceCart`, a `SYSTEM_CONTENT_TYPES` entry marked `commerce`):
  ensured only with a connector, offered at the root and under any page but not among
  files, exported as `commerceCart` from `@crombolo/crombolo/schema`. Its page is always
  `private, no-store`. `site().commerce.cartPath()` finds the first published one.
- **The kit** (`packages/cli/commerce/`, `common`, `plain` and `react`), typechecked with
  the repository; `crombolo commerce add [--react]` (`support/commerce-kit.ts`) records
  what it wrote in `.crombolo/commerce-files.json` and edits the config's `actions` where
  it can. **One change from the plan:** without JavaScript, `<AddToCart>` returns to the
  product page, as the criterion says, rather than going on to the cart.
- **`@crombolo/crombolo/client`:** `reviveActions`, `clientAction` and `ClientAction`, the
  second entry point browser code may import; a client file may `import type` from
  `#actions/…`.
- **Tests:** `tests/commerce-cart.test.ts` (11, SQLite); the rate limit and CSRF are the
  actions' pipeline's, tested there. `tests/browser/cart.browser.ts` on a sixth site in
  `serve.ts` (port + 6), not run locally.

