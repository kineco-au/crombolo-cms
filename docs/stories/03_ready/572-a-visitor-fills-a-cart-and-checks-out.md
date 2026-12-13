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

- [ ] `CommerceConnector` gains the cart's calls, the conformance suite checks them, and `@crombolo/commerce-sample` passes (565 left them to this story).

- [ ] `crombolo commerce add` copies `<AddToCart>`, `<Cart>`, `<CartLink>` and their actions into the site, and says what it wrote; run again, it overwrites nothing changed.
- [ ] Adding a variant makes a cart on the platform the first time and sets one host-only cookie; changing a quantity, removing a line and applying a discount code change that cart.
- [ ] With JavaScript off, a product's form adds to the cart and returns to the page.
- [ ] A page showing `<CartLink>` stays cacheable, and carries nothing of the visitor's cart in its HTML.
- [ ] The cart page is never cached, and its button goes to the platform's checkout address.
- [ ] A variant no longer available says so in the cart, in words, and the rest of the cart stands.
- [ ] A cart the platform no longer has (expired, or paid for) is forgotten, and the next add starts another.
- [ ] The actions refuse a post from another origin, and are rate-limited as form posts are.
- [ ] Tests cover the actions and the cookie against the fake connector; a browser test adds to a cart and reaches the checkout address.
