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
- A shop in the Harbourstone demos, selling their bottlings, on the sample connector or
  Shopify.

## Decisions

- **Harbourstone has the shop, on.** `demo/harbourstone`, `demo/harbourstone-next` and
  `demo/harbourstone-spa` name a connector in their config, so a copy made with
  `init --template` has the shop from its first start: choosing a Harbourstone demo is the
  opt-in. `demo/crombolo` and `starter` keep no commerce; a site started from either adds it
  with `crombolo commerce add` and a connector, which `docs/commerce.md` walks through.
  Chosen over a template of its own laid over the Crombolo demo.
- **All three variants,** so the shop is proven through templates, through the Delivery
  API's listing and search routes (571), and from a front end built apart.
- **It sells its own bottlings.** `sampleCommerce()` takes a catalogue, and Harbourstone
  passes its whiskies, a gift set and a tasting glass, in collections such as Single malts
  and Gifts. Each bottling page holds a product picker naming its product, so the existing
  pages are the products' pages (570). Chosen over the sample's coffee.

- **The headless demos' cart is the Delivery API's.** `v2/commerce/cart` reads and changes
  a cart by its id, which the front end keeps in a cookie of its own, and the delivery
  client gains `cart`. Every headless site gets a cart, not the demos alone. Chosen over a
  checkout link alone, over buying on the template demo only, and over a story of its own.

## Plan

- **The sample connector:** `sampleCommerce({ catalogue })`, a list of products and
  collections in the sample's own shape; the coffee catalogue stays the default, and the
  conformance suite passes for both.
- **Harbourstone's shop** (`sites/harbourstone`, and the same content in `-next` and
  `-spa`), in each of its languages:
  - config: `shopify()` when `SHOPIFY_STORE` and its tokens are set, `sampleCommerce()` with
    the bottlings otherwise, with `commerceMarkets` for each language;
  - each bottling page's product picker set to its product, with its price and Add to cart;
  - a Shop page with the catalogue (570), a collection's listing with filters (571), search
    showing pages and products apart, the cart, and an account page where the connector
    offers customer sign-in (573);
  - the shop and the cart link in the header.
- **Per front end:**
  - `demo/harbourstone`: the commerce kit from `crombolo commerce add`, in its templates;
  - `demo/harbourstone-next`: the same pages from the Delivery API, the listing and search
    through the delivery client, the cart through its server actions;
  - `demo/harbourstone-spa`: the same, in the browser; the cart through the site's cart
    routes, the one cookie kept.
- **With Shopify:** the bottlings' handles are the ones a development store is given by
  `bun run shopify:record --documented`'s catalogue, so the same pages work against either.
- **Docs:** `docs/commerce.md` gains what is still missing from the Context list (the
  catalogue page, listings, privacy: what the platform knows before and after checkout,
  analytics not sent, the one cookie) and points at Harbourstone as the worked example;
  `docs/features.md` and `docs/overview.md` stop calling commerce out of scope and name
  what is (subscriptions, business price lists, a store per region, point of sale); every
  doc touched by the epic points at `docs/commerce.md`.
- **Built outputs:** the demos' bundles and seeds rebuilt (`bun run build:template`, the
  release demo bundles), and `bun.lock` for `@crombolo/commerce-sample` in each.
- **Tests:** the sample's catalogue option; `init --template demo/harbourstone` makes a site
  that boots on the bottlings and renders a bottling page with its price, the listing and
  the cart; the Next.js and single-page app front ends' CI jobs build with the shop;
  `init --template demo/crombolo` and `starter` still have no commerce.

## Acceptance criteria

- [x] `docs/commerce.md` covers each of those, and every other doc touched by the epic points at it.
- [x] The three Harbourstone demos have the shop on: each bottling page with its price and Add to cart, a catalogue, a collection's listing, search and a cart, in each of their languages.
- [x] They sell Harbourstone's bottlings from the sample connector, and a Shopify development store when its credentials are set (moved from 569).
- [x] `demo/crombolo` and `starter` have no commerce.
- [x] The demos' bundles and seeds are rebuilt, and the suite's checks of them pass.
- [x] Release notes say what a site must set to use it, and that nothing changes for a site that does not.

## Built

- **The sample sells a site's own catalogue:** `sampleCommerce({ catalogue })` takes
  `{ collections, products }` (`SampleCatalogue`), the coffee staying the default; the
  conformance suite passes for a catalogue of two products
  (`tests/commerce-delivery-cart.test.ts`).
- **The Delivery API's cart** (`packages/api-delivery/src/handler.ts`, `deliveryCommerce` in
  `packages/server/src/commerce-site.ts`): `GET commerce/cart?id=` and
  `POST commerce/cart/{add,update,remove,discount}`, `no-store`, a `400` for a body that is
  not a change, `404` with no shop, `503` with the visitor's message when the shop is not
  answering, POST allowed by CORS. An add to a forgotten cart starts a new one.
  `@crombolo/delivery-client` has `cart`, answering `{ ok, cart }` or
  `{ ok: false, status, message }`; `@crombolo/next-integration` has it uncached.
- **Harbourstone's shop**, in all three demos: `shop.ts` names Shopify when its four
  settings are set and the sample with the bottlings otherwise (twelve malts, a tasting set,
  a glass); each bottling page picks its product; a Shop (a Product catalogue) with Single
  malts filtered and paged and Gifts; search lists products apart; a Cart page and the
  header's cart link with its count. The template demo uses `crombolo commerce add`'s kit;
  `-next` server actions over `crombolo.cart`, keeping the id in its own cookie; `-spa` the
  same from the browser (`web/lib/cart.ts`).
- **Templates carry the shop:** `shop.ts` travels in a template, and `init` writes
  `commerce: shop()` and its import when a template ships one; a template's `@crombolo/*`
  dependencies follow `^VERSION`. `demo/crombolo` and `starter` have none
  (`tests/sites.test.ts`).
- **Content may place the shop's pages:** the seed and transfer checks allow the Cart and a
  Product catalogue anywhere a page may (`shopPlacementAllowed`), and a bundle build knows
  the shop's two built-in types.
- **A bundle with the shop's pages imports into a site with no shop** (decided while
  building): the check reports the Cart and Product catalogue types as added
  (`shop-type-added`, automatic), and the import makes them, so the pages arrive and serve
  without the shop until one is set up (`tests/harbourstone-no-shop.test.ts`). Commerce's
  two page types then show before a shop is named: the site's own content asked for them.
- **Docs:** `commerce.md` (privacy, when the shop is down, Harbourstone's shop, what is not
  done), `delivery-api.md` (the cart), `next-integration.md`, `features.md`, `overview.md`.
- **Tests:** `tests/harbourstone-shop.test.ts` boots the template demo from its files: a
  bottling's price, the Shop and a filter, a gift's page, search, a cart's total, and the
  catalogue's conformance.

### Departures

- **The bottlings are not the catalogue's products' pages.** A page owns its product's
  address only directly beneath a catalogue, and Bottlings stays a whisky list, which all
  three demos read; the Shop is a catalogue of its own whose whiskies link to their
  bottling pages, and the gifts have the catalogue's pages.
- **The handles are the bottling pages' slugs,** not the documented store's catalogue
  (`shopify:record --documented`): a Shopify store selling them needs those handles.
- **No account page.** Neither connector offers sign-in as the demos set it up: the sample
  needs an issuer, and Shopify the Customer Account API's client, beyond the four settings.
- **Markets:** Harbourstone has one language, so the platform's default market serves it.
- **A real Shopify store** is story `578`.

