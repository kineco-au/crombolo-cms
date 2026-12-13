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

## Decisions before implementation

- **Where references resolve.** Recommended: in `model.value()`, so a template reads
  products as it reads any value. Or only through an explicit `products(refs)` call:
  clearer about the network call, more to write in every template.
- **Markets beyond the address.** Recommended: culture to country only, with `<Price>` as a
  deferred part for a site that will not map countries to addresses. Or also a page cache
  varying by the CDN's country header, which serves each visitor their own prices at one
  address and multiplies what the cache and the CDN hold.

## Acceptance criteria

- [ ] A product picker's value is `Product[]` in a template, typed with no generated file, in the page's culture and its culture's country.
- [ ] A page and its blocks referencing twenty products make one call to the connector in a render.
- [ ] A product's description cannot carry script into the page.
- [ ] A product that is a draft, not offered, or gone is left out, and the page still renders.
- [ ] The Delivery API returns the reference expanded to the product, or left as the reference, by a parameter; `crombolo generate --delivery` types both.
- [ ] `<ProductJsonLd>` puts a product's structured data in the page's head.
- [ ] A visitor in another country is not redirected; `docs/commerce.md` says how a site suggests their own address.
- [ ] Unit tests cover typing, gathering, markets, sanitising and the Delivery API.
