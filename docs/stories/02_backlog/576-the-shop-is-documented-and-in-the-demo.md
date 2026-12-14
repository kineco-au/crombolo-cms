# 576 — The shop is documented, and in the demo

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 570, 571, 572

## Story

As a developer starting a shop, I want one guide and a working example, so that I can set one up without reading the code.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- `docs/commerce.md`: what is where, setting a store up, the pickers, templates, the
  catalogue page, listings, the cart, markets, caching and webhooks, what happens when the
  shop is down, and privacy: what the platform knows before the checkout (the cart's calls,
  from the server) and after it, that storefront analytics are not sent, and the one cookie
  Crombolo sets.
- `docs/features.md` and `docs/overview.md` stop listing commerce as out of scope, and say
  what is: subscriptions, business price lists, a store per region, point of sale.
- A small shop in a template of its own, `demo/crombolo-shop`, on the sample connector or
  Shopify.

## Decisions

- **A shop template of its own.** `demo/crombolo` stays as it is. A new template,
  `demo/crombolo-shop`, is the demo with its shop, always on: choosing it is the opt-in.
  Chosen over shop pages off until named in the one demo, and over the shop always on in
  it.
- **Not a second copy.** `sites/crombolo-shop-demo` holds only what differs (its config,
  the shop's types, views and pages, the commerce kit, `site.json` with `"over":
  "demo/crombolo"`). `scripts/sites.ts` lays it over the demo when staging templates, when
  bundling and for `bun run site`, so a change to the demo reaches both.
- **The starter keeps no shop.** A site started from it adds one with `crombolo commerce
  add` and a connector, which `docs/commerce.md` walks through. This replaces "the starter
  template offers the same".

## Plan

- **The overlay:** `site.json`'s `over` names a site its files are laid over; a file in the
  overlay replaces the base's, and `content/` is merged by path. `listSites`, `findSite`,
  the template staging, `crombolo bundle build` for the release bundles and `bun run site`
  read through it. A test proves an overlay's file wins and a base's change reaches it.
- **The shop's demo**, in English and Spanish:
  - config: `shopify()` when `SHOPIFY_STORE` and its tokens are set, `sampleCommerce()`
    otherwise, with `commerceMarkets` for Spanish;
  - a Shop page with the catalogue (570), a collection's listing with filters (571), a
    product with a page of its own, search showing pages and products apart, the cart, and
    an account page where the connector offers customer sign-in (573);
  - the shop in the header menu, and the commerce kit written with `crombolo commerce add`.
- **Docs:** `docs/commerce.md` gains what is still missing from the Context list (the
  catalogue page, listings, privacy: what the platform knows before and after checkout,
  analytics not sent, the one cookie); `docs/features.md` and `docs/overview.md` stop calling
  commerce out of scope and name what is (subscriptions, business price lists, a store per
  region, point of sale); every doc touched by the epic points at `docs/commerce.md`.
- **Built outputs:** `bun run build:template` and the release demo bundles include the
  new template; `tests/docs-site.test.ts` and the template tests pass for it.
- **Tests:** the overlay; `init --template demo/crombolo-shop` makes a site that boots on
  the sample shop and renders its shop pages in both languages; `init --template
  demo/crombolo` still has no commerce.

## Acceptance criteria

- [ ] `docs/commerce.md` covers each of those, and every other doc touched by the epic points at it.
- [ ] `demo/crombolo-shop` has a catalogue, a collection's listing, a product with a page of its own, search and a cart, in both its languages, and `demo/crombolo` has no commerce.
- [ ] The shop's demo uses a Shopify development store when its credentials are set, and the sample connector (565) otherwise (moved from 569).
- [ ] The shop's demo is laid over `demo/crombolo`, so the two are not kept in step by hand.
- [ ] The demo's bundle and seeds are rebuilt, and the suite's checks of them pass.
- [ ] Release notes say what a site must set to use it, and that nothing changes for a site that does not.
