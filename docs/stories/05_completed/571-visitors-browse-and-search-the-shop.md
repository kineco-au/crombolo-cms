# 571 — Visitors browse and search the shop

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 567

## Story

As a visitor, I want to filter, sort and page through a collection, and to search the shop, so that I find what I want to buy.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **A collection's listing:** the collection picker's value answers a page of products with
  the filters the platform offers for it (price, availability, options, tags), the sort and
  a cursor. The address carries them (`?colour=red&sort=price&after=…`).
- **Caching:** a listing with nothing chosen is cached like any page. One with a filter or
  a cursor reads `searchParams`, which makes it personal, so it is rendered each time from
  the product cache.
- **Product search** is the platform's own, with the same filters.
- **Site search does not index products:** its index holds published pages. The starter's
  results page shows two lists, pages and products. A product's own page (570) is found as
  any page is.
- `<ProductFilters>` as a component a site may copy.

## Decisions

- **Whose filters:** the platform's. A listing answers the filters the shop offers for it,
  with counts, so a filter the merchant sets up (on Shopify, in Search & Discovery) shows
  on the site with no code. Chosen over a fixed set Crombolo defines.
- **The address:** bare names, `?colour=red&colour=blue&price=10-50&sort=price-ascending&after=…`.
  `sort`, `after` and `q` are Crombolo's; a platform filter named one of those, or `page`,
  is given the prefix `filter-`. One listing on a page reads the address; another on the
  same page shows its first page.
- **The Delivery API:** routes of their own, `commerce/listing` and `commerce/search`,
  beside the dictionary and settings routes. A collection property, expanded, keeps
  answering its first page.

## Plan

- **The connector** (`packages/core/src/commerce.ts`):
  - `CommerceFilter {name, label, kind: 'values' | 'range', values?: [{value, label, count}],
    range?: {min, max}}`, and `CommerceChoice = Record<string, string[]>` (a range is
    `min-max`, either end left out).
  - `collection(ref, options & {filters?: CommerceChoice})` and `find(query & {filters?})`
    answer `filters?: CommerceFilter[]` on the page. A connector offering none leaves it out,
    and a choice it doesn't know is ignored, never refused.
  - `name` and `value` are short and stable, made for an address (`colour`, `red`); the
    connector maps them to the platform's own.
  - Conformance: a collection's first page answers its filters; one value chosen narrows the
    items and answers its count; a choice nothing knows changes nothing.
- **The sample:** filters `colour` (options), `price` (a range) and `available`, counted from
  its catalogue, for collections and `find`.
- **Shopify:** Storefront `collection.products(filters:)` and `search(productFilters:)`
  answer `filters {id label type values {id label count input}}`. A name is the id's last
  part (`filter.v.option.color` → `color`, `filter.p.m.custom.roast` → `roast`,
  `filter.v.availability` → `available`, `filter.v.price` → `price`); a value is its
  label as a slug. A choice is made the platform's `input` again from the listing's
  unfiltered filters, read through the product cache, so a filtered read costs no extra
  call once the plain one is kept. Recorded as the other operations are, in the documented
  store.
- **Templates** (`packages/render`, `site().commerce`):
  - `listing(ref)`: the collection, a page of products, its filters with the chosen ones
    marked, the sort, `next`, and `href(change)`, an address for a choice (one filter value
    added or taken away, a sort, the next page). It reads the request's address itself,
    and only an address holding a listing parameter makes the page personal. A page whose
    address holds none is cached as any page, and purged by the collection's webhook as
    today.
  - `search(text, options)`: products from `find`, with its filters, read from `q` and the
    same parameters when not given.
  - `collection()` keeps answering the first page as today.
- **Components** (`crombolo commerce add`): `<ProductFilters>`, a plain GET form (each
  filter's values with counts, a price range, the sort), working without script; a small
  script submits it on a change. `<Pager>` for `next`. Both refreshed as the others are.
- **The Delivery API:** `GET <delivery>/commerce/listing?collection=<handle>&…` and
  `GET <delivery>/commerce/search?q=…&…`, in the request's culture and its market, sent
  `no-store`. The delivery client gains `listing()` and `search()`.
- **The starter's results page:** pages and products in two lists. It ships with 576's
  starter section, so here it is a template in the tests' site.
- **Docs:** `docs/commerce.md` (listings and search, the address, caching), `docs/delivery-api.md`,
  the release notes.
- **Tests:**
  - the connector's filters and conformance, sample and Shopify (replayed);
  - `listing()`: filters and counts, a choice, the sort, paging, `href`, a clashing name;
  - caching: a page with no listing parameter shared, one with a filter personal, the
    unfiltered page purged by the collection's notice;
  - search, the Delivery routes and the client.

## Built

- **Core:** `CommerceFilter`, `CommerceChoice`, `CommerceListingPage` and `commerceRange()`
  in `packages/core/src/commerce.ts`; `collection()` and `find()` take `filters` and answer
  them. A conformance check: a value chosen keeps as many products as it counts, and a
  filter nothing offers changes nothing; skipped by a connector offering none.
- **The sample:** availability (`in-stock`, `out-of-stock`), each option (`size`, `colour`)
  and `price`, counted over the listing before the choice.
- **Shopify:** `filters` on a collection's products, and `search(productFilters:)` for
  words (`CromboloSearch`), names from the filter's id (`filter.v.option.size` → `size`).
  A choice is made Shopify's inputs from the listing's filters as last answered unfiltered,
  kept five minutes in the connector (not the product cache, which a connector cannot
  reach), or one one-product read for them. Search sorts only by relevance and price;
  words with another sort use `products(query:)` without filters as before. The documented
  store answers filters and search, and the session was recorded again from it.
- **Templates:** `site().commerce.listing(ref, { first })` and `search(text?, { first })` in
  `packages/server/src/commerce-site.ts`, over `CommerceCache.find()` and the collection
  read with `filters`; the address read and `href()` in `packages/render/src/commerce-listing.ts`
  (`readListingAddress`, `listingHref`, `filterParam`). A page is marked personal only when
  its address chooses a filter, a sort or a page, or a search reads `q`; only the first
  listing on a page reads the address (`CommerceReads.listingRead`).
- **Delivery:** `v2/commerce/listing` and `v2/commerce/search`, `no-store`; the client's
  `listing()` and `productSearch()` (`search()` was already the site search's).
- **Components:** `<ProductFilters>` (with its browser part, `components/client/product-filters.ts`)
  and `<Pager>`, in both flavours of `crombolo commerce add`.
- **Left to 576:** the starter's results page with pages and products apart; the tests'
  site shows the products list.
- **Tests:** `tests/commerce-listing.test.ts` (the address, the sample's filters, a listing
  shared then narrowed privately and paged to its count, the sort, a second listing, search,
  the Delivery routes and the client), `tests/shopify.test.ts` ("filters"), and the
  conformance count.

## Acceptance criteria

- [x] A collection picker's value in a template is a first page of products, its filters with counts, and the cursor for the next.
- [x] A filter, a sort and a cursor in the address change the listing, and each combination has one address a visitor can share.
- [x] An unfiltered listing is cached and purged by the collection's webhook; a filtered one is never cached with another visitor's choice.
- [x] `find(text)` answers products for a search, with filters; the starter's results page shows pages and products apart.
- [x] The Delivery API answers a listing and a product search for a front end built apart.
- [x] Unit tests cover filters, paging, caching and search against the sample connector, and Shopify's filters replayed.
