# 576 — The shop is documented, and in the demo

**Epic:** V — Commerce · **Priority:** should · **Size:** M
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
- A small shop in `demo/crombolo` and a section in the starter template, on the fake
  connector unless 565 decided otherwise.

## Acceptance criteria

- [ ] `docs/commerce.md` covers each of those, and every other doc touched by the epic points at it.
- [ ] `demo/crombolo` has a catalogue, a collection's listing, a product with a page of its own, and a cart, in both its languages.
- [ ] The demo uses a Shopify development store when its credentials are set, and the sample connector (565) otherwise (moved from 569: the demo is copied into new sites, so its shop comes with this story's pages).
- [ ] The starter template offers the same, off until a connector is named.
- [ ] The demo's bundle and seeds are rebuilt, and the suite's checks of them pass.
- [ ] Release notes say what a site must set to use it, and that nothing changes for a site that does not.
