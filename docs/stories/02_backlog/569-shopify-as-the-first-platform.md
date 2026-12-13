# 569 — Shopify as the first platform

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 565, 568

## Story

As a developer whose shop is on Shopify, I want to name my store and its tokens in the site's config, so that its products, collections and cart reach the site with nothing more to write.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

`@crombolo/shopify`: site code the config imports, as `@crombolo/entra` is, not an
extension in its own process.

- **Storefront API,** with the private token kept on the server and the visitor's IP passed
  on as Shopify asks, for products, collections, search and the cart; `@inContext` for the
  market and language.
- **Admin API,** for the picker's search (drafts and unoffered products included) and for
  subscribing webhooks. Its throttling is answered as Shopify asks.
- **Webhooks:** the HMAC over the raw body; `products/update`, `products/delete`,
  `collections/update`, `inventory_levels/update`.
- **The API version is pinned** in the config. Shopify releases one a quarter and supports
  each for about a year, so the package needs a release at least yearly.

## Decisions before implementation

- **The package's home.** Recommended: this repository, built and released with the CMS as
  `@crombolo/entra` is. Or a repository and release of its own.

## Acceptance criteria

- [ ] The demo site uses a Shopify development store when its credentials are set, and the sample connector (565) otherwise.

- [ ] `shopify({ store, storefrontToken, adminToken, webhookSecret, apiVersion, markets })` is a connector passing the conformance suite of 565, against recorded answers, with no store called in the suite.
- [ ] Products, variants, options, images, prices and metafields asked for by name map to Crombolo's `Product`; a collection to `Collection`.
- [ ] A product is found by id, and by handle where the id is unknown in this store.
- [ ] The private token never reaches a page or the Delivery API; the visitor's IP is sent with each storefront call.
- [ ] A throttled Admin call is retried when Shopify says, and the picker is told the shop is busy meanwhile.
- [ ] A webhook's signature is checked, and each topic drops the right products and collections.
- [ ] A version Shopify no longer supports is reported at boot and in Settings, Commerce (574).
- [ ] The package is published with the rest, with `NOTICE`, and `docs/commerce.md` says how to set a store up for it.
