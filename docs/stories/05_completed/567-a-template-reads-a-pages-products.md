# 567 — A template reads a page's products

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 565, 566

## Story

As a developer, I want a product picker's value to arrive in my template as typed products, with today's prices, so that I render a product as I render any other value, and a front end built apart gets the same from the Delivery API.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **Typed from the type's file,** as every value is (`docs/rendering.md`, "Typed pages").
- **One request a render,** however many products the page and its blocks reference:
  references are gathered and fetched together.
- **Markets:** prices differ by country, and a cached page is one answer for everyone, so
  the market comes from the address. A culture names its country (`markets` in the
  connector's config); `/es/…` shows Spain's prices to everyone.
- **The platform's HTML is not trusted:** a description goes through `sanitiseHtml`
  (`@crombolo/render`) before a template sees it.
- **A product left out:** a draft, one not offered to the storefront, or one that is gone.
- `<Price>` and `<ProductJsonLd>` (for `<SeoHead>`) as components a site may copy.

## Decisions

Settled 2026-12-14:

- **References resolve in `model.value()`,** as a media picker's do (story 197):
  `await model.value('featured')` is `Product[]`, and a collection picker's value is
  `{ collection, products } | null`. `model.references(alias)` (and a block's
  `content.references`) gives the stored `ProductReference[]` or `CollectionReference |
  null`, typed, with no call to the shop; `getProperty(alias).value` stays the raw value.
  `site().commerce` (568) stays for references from anywhere else.
- **The market comes from the address:** a culture's region is its country (`es-ES` is
  Spain), and one with none is mapped by `commerceMarkets: { en: 'AU' }` in
  `crombolo.config.ts`, or takes the shop's default. No page varies by a CDN's country
  header. `<Price>` can be a deferred part for a site that will not give countries
  addresses of their own.

## Plan

- **Gathering:** before a page renders, the renderer walks the page's properties and its
  blocks (nested included) for the two commerce editors, and asks the cache once for every
  product reference, in the page's culture and country, and once per collection. `value()`
  then answers from what was fetched; a reference read outside the walk (a block rendered
  from elsewhere) is fetched as it is read, through the same cache. Through
  `site().commerce`'s path, so 568's tags, staleness and `no-store` hold unchanged.
- **Types:** the type file's value for `Crombolo.Commerce.Products` becomes
  `Promise<Product[]>`, and for `Crombolo.Commerce.Collection` `Promise<{ collection,
  products } | null>`, in `@crombolo/crombolo/schema`'s editor table and in
  `crombolo generate`; `references()` typed from the same table.
- **Markets:** `CommerceContext.country` from the culture's region or `commerceMarkets`;
  the cache key already holds it. The sample's `markets` show it working.
- **Sanitising:** a `Product.descriptionHtml`, passed through `sanitiseHtml` in the cache's
  reader before anything sees it; `description` stays plain text.
- **Left out:** drafts, unlisted and gone products, as `site().commerce` does now.
- **Delivery API:** a commerce property is its references unless `expand` names it
  (`expand=properties[featured]`, v2's grammar), when it is the products, through the same
  gathering. `crombolo generate --delivery` types both forms.
- **Components a site may copy:** `<Price>` (money in the culture's format, a sale price
  beside the compare-at price) and `<ProductJsonLd>` for `<SeoHead>`, in the component
  library (`crombolo components new`).
- **Docs:** `docs/commerce.md`, "In a template" and "Markets", with how a site suggests a
  visitor's own address; `docs/rendering.md`'s table of asynchronous values.
- **Tests:** `tests/commerce-templates.test.ts`: typing (a template that compiles and one
  that does not), one call for twenty products across a page and its blocks, a market by
  culture and by map, a description's script removed, drafts left out with the page still
  rendering, `references()`, the Delivery API both ways, and `<ProductJsonLd>`.

## Acceptance criteria

- [x] A product picker's value is `Product[]` in a template, typed with no generated file, in the page's culture and its culture's country.
- [x] A page and its blocks referencing twenty products make one call to the connector in a render.
- [x] A product's description cannot carry script into the page.
- [x] A product that is a draft, not offered, or gone is left out, and the page still renders.
- [x] The Delivery API returns the reference expanded to the product, or left as the reference, by a parameter; `crombolo generate --delivery` types both.
- [x] `<ProductJsonLd>` puts a product's structured data in the page's head.
- [x] A visitor in another country is not redirected; `docs/commerce.md` says how a site suggests their own address.
- [x] Unit tests cover typing, gathering, markets, sanitising and the Delivery API.

## Built

- **`value()`** (`packages/render/src/values.ts`): a product picker reads `Promise<Product[]>`
  and a collection picker `Promise<CollectionWithProducts | null>`, through
  `ValueContext.commerce`, which every value context sets to `SCOPE_COMMERCE`: the shop
  of the render reading it, so one context shared by every render reads each render's
  own. Outside a render there is none, and the value is empty. As a media picker's, an
  empty value is `null`.
- **Gathering:** `productReferencesIn()` walks a page's values and every block in them
  (`everyBlock`), and the renderer calls `site().commerce.prime()` with them before
  drawing: one `products` call, kept on the render's `CommerceReads.products` by id and by
  handle. `products()` answers from it when every reference is there. A reference named
  by handle alone is asked for as written. Collections are a call each, through the cache.
- **`references(alias)`** on pages and blocks, typed by `ReferencesOf<Value>` from the
  value's type.
- **Markets:** `marketOf(culture, commerceMarkets)` in core; a page that does not vary by
  language takes its site's default language's market. `commerceMarkets` in the config,
  checked at boot.
- **Sanitising:** `Product.descriptionHtml`, through `sanitiseHtml` in the product cache's
  fetch. The sample gives one.
- **The Delivery API:** a commerce property is its references unless `expand` names it,
  then the products through `deliveryCommerce` (the request's culture and market); such
  an answer is `no-store`. `ApiProducts` and `ApiCollection` in `@crombolo/delivery-client`,
  emitted by `crombolo generate --delivery`; `crombolo generate` types the promises.
- **Changes from the plan:** `<Price>` and `<ProductJsonLd>` are in the kit `crombolo
  commerce add` writes (572), as `components new` only scaffolds blank files.
  `<ProductJsonLd>` renders the script tag and the site places it in its head beside
  `<SeoHead>`, since no API lets a page add to the head.
- **Tests:** `tests/commerce-templates.test.ts` (SQLite: the data layer is unchanged),
  with the typing checked by the compiler; the 566 and 568 templates read
  `references()` and awaited `value()`.

