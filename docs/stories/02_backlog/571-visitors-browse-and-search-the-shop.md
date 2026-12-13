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

## Acceptance criteria

- [ ] A collection picker's value in a template is a first page of products, its filters with counts, and the cursor for the next.
- [ ] A filter, a sort and a cursor in the address change the listing, and each combination has one address a visitor can share.
- [ ] An unfiltered listing is cached and purged by the collection's webhook; a filtered one is never cached with another visitor's choice.
- [ ] `find(text)` answers products for a search, with filters; the starter's results page shows pages and products apart.
- [ ] The Delivery API answers a listing and a product search for a front end built apart.
- [ ] Unit tests cover filters, paging, caching and search against the fake connector.
