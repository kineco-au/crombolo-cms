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

## Decisions

Settled 2026-12-13:

- **Its home is this repository:** `packages/shopify`, opt-in as `@crombolo/entra` and
  `@crombolo/commerce-sample` are, released with the CMS.
- **A stock change names its product:** `inventory_levels/update` carries an inventory
  item, so the route's notice is mapped to its variant's product with one Admin API call,
  and only that product is dropped, with its tag in `CommerceProductChanged`. If the
  lookup fails, every product is dropped.
- **The buyer's IP goes with calls made for one visitor:** the cart (572), search and
  listings as a visitor asks (571), customer sign-in (573). Catalogue reads through 568's
  shared cache go without, as server-side calls on the private token may.
- **The recorded answers are written now, from Shopify's documented schema** for the pinned
  version, so the suite runs with no store. `bun run shopify:record` replaces them from a
  development store when `SHOPIFY_*` is set, and runs the conformance suite live against
  it. Until it has been run, the tests check the mapping against documented shapes, not a
  real store's answers.

## Plan

- **`packages/shopify`:** `shopify({ store, storefrontToken, adminToken, webhookSecret,
  apiVersion, markets?, metafields?, timeoutMs? })`, a `CommerceConnector` over `fetch`:
  - **Storefront API** (`Shopify-Storefront-Private-Token`) for `products`, `collection`,
    `find`, `handles` and, once 572 has added them, the cart calls; `@inContext(country,
    language)` from the call's context; `Shopify-Storefront-Buyer-IP` only where the call
    carries one.
  - **Admin API** (`X-Shopify-Access-Token`) for `search` and `items`, which see drafts
    and products not offered to the storefront, and for `subscribeWebhooks`
    (`webhookSubscriptionCreate`). A `THROTTLED` answer is a `commerceBusy` with the wait
    its cost and restore rate give, so the picker says the shop is busy (566).
  - **Mapping** to `Product`, `Variant`, `Collection` and `CommerceItem`; metafields named
    in `metafields` land in `extra`; `status` from the product's status and its
    publication on the storefront's channel. A product by id, else by handle.
  - **`verifyWebhook`:** base64 HMAC-SHA256 over the raw body (`X-Shopify-Hmac-Sha256`,
    compared in constant time); the topic from `X-Shopify-Topic`, the delivery id from
    `X-Shopify-Webhook-Id`; `products/update`, `products/delete`, `collections/update`,
    `collections/delete`, and `inventory_levels/update` mapped as decided.
  - **The version:** `X-Shopify-API-Version` on each answer; one that is not the version
    asked for means Shopify no longer serves it, logged at boot (a first call at start)
    and kept for 574's screen.
- **No token reaches a page:** the connector is server code; a test renders a page and the
  Delivery API with the sample and with Shopify's recordings and finds neither token.
- **The demo** (`sites/crombolo-demo`) names `shopify(…)` when `SHOPIFY_STORE` and its
  tokens are set, and `sampleCommerce()` otherwise.
- **Recordings** under `packages/shopify/test/recorded/<version>/`, one file a query, and
  `scripts/shopify-record.ts`.
- **Docs:** `docs/commerce.md`, "Shopify": the custom app and its scopes, the tokens, the
  webhook topics and `crombolo commerce connect`, and the yearly version bump in the
  release notes' upgrade notes. `NOTICE` in the package; `docs/development.md` for the
  new package.
- **Tests:** `tests/shopify.test.ts` with `fetch` answering from the recordings: the
  conformance suite, the mapping, by handle, a throttled call, each webhook topic and a
  wrong signature, the version check, the buyer's IP only where given, and no token on a
  page.

## Acceptance criteria

- ~~The demo site uses a Shopify development store when its credentials are set, and the sample connector (565) otherwise.~~ Moved to 576: see Built.

- [x] `shopify({ store, storefrontToken, adminToken, webhookSecret, apiVersion, markets })` is a connector passing the conformance suite of 565, against recorded answers, with no store called in the suite.
- [x] Products, variants, options, images, prices and metafields asked for by name map to Crombolo's `Product`; a collection to `Collection`.
- [x] A product is found by id, and by handle where the id is unknown in this store.
- [x] The private token never reaches a page or the Delivery API; the visitor's IP is sent with each storefront call made for one visitor.
- [x] A throttled Admin call is retried when Shopify says, and the picker is told the shop is busy meanwhile.
- [x] A webhook's signature is checked, and each topic drops the right products and collections.
- [x] A version Shopify no longer supports is reported at boot and in Settings, Commerce (574).
- [x] The package is published with the rest, with `NOTICE`, and `docs/commerce.md` says how to set a store up for it.

## Built

- **`packages/shopify`** (`@crombolo/shopify`, opt-in, published with the rest):
  `shopify({ store, storefrontToken, adminToken, webhookSecret, apiVersion?, publication?,
  metafields?, timeoutMs? })`. `transport.ts` posts GraphQL to either API and turns a
  `THROTTLED` answer (its cost against the restore rate) or a 429/430 (`Retry-After`) into
  `commerceBusy`; `queries.ts` holds each named operation; `map.ts` maps answers to
  Crombolo's shapes.
- **Storefront API** for `products`, `collection`, `find`, `handles` and the cart, with
  `@inContext(country, language)`; `Shopify-Storefront-Buyer-IP` only when the call carries
  `buyerIp` (the cart's). **Admin API** for `search` and `items` (drafts and unlisted, the
  latter by `publication`) and `subscribeWebhooks`.
- **By handle where the id is unknown:** a reference with both asks by each, and the id's
  answer wins; the handle's is used when the id finds nothing, as the criterion asks. The
  conformance check of an id beating a stale handle still holds.
- **Webhooks:** base64 HMAC-SHA256 over the raw body, compared in constant time. A stock
  change asks the Admin API for its inventory item's product; when it cannot tell, the
  notice names `{ kind: 'product' }`, which `CommerceCache.expire` now reads as every
  product (a reference with neither id nor handle stands for its whole kind).
- **The version:** an optional connector call `about()` (on `CommerceConnector`, bounded
  like the rest, with `OPTIONAL_CALLS` in core) answers the version asked for, the one
  served (`X-Shopify-API-Version`) and its last supported day; `checkCommerceVersion` logs
  a version no longer served once at start. 574 shows it in Settings.
- **Recordings:** `packages/shopify/test/recorded/2026-10/`, one file an operation, replayed
  in order by operation and variables (`tests/support/shopify-replay.ts`). They are written
  from `tests/support/shopify-documented.ts`, a store answering Shopify's documented shapes;
  `bun run shopify:record` records them again from a development store and runs the
  conformance suite against it live. **Not yet run against a real store.**
- **Changes from the plan:** the demo criterion moved to 576. `crombolo init --template`
  copies the demo's config into each new site, so Shopify there belongs with the demo's
  shop pages. The webhook route and the cache needed no change beyond the "every product"
  reading.
- **Tests:** `tests/shopify.test.ts`: conformance replayed for each recorded version, the
  mapping, by handle, markets, throttling, each topic and a forged notice, every product
  dropped, subscribing, the version check at start, the buyer's address and tokens per
  API, and neither token on a page or in the Delivery API (SQLite; no data-layer change).

