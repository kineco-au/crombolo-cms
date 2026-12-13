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
