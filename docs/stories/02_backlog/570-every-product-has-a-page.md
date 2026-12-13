# 570 — Every product has a page

**Epic:** V — Commerce · **Priority:** should · **Size:** XL
**Depends on:** 567, 568

## Story

As a shop's owner with thousands of products, I want each to have an address on my site without anyone making a page for it, so that the whole catalogue can be visited, linked to and found, and an editor makes a page only where one adds something.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **A catalogue page:** a page type marked `catalogue` in its type file answers every
  address beneath it that no page of its own does. `/shop/<handle>` renders the catalogue's
  product template with that product, and is a 404 where the platform has no such product
  for sale.
- **A product with a page of its own:** a child of the catalogue holding a product picker
  marked as its product takes that product's address, at its handle, and renders its own
  template.
- **The sitemap** lists every product the storefront offers, per culture, from the
  connector's `handles()`, cached, refreshed by webhook and read again daily.
- **A renamed handle:** the webhook carries the new one, and the redirect tracker records
  the old address, as for a renamed page.
- **One address a product:** a product shown in a listing links to its address under the
  catalogue.

## Decisions before implementation

- **How a product gets its address.** Recommended: the catalogue page type, as above:
  editors place the shop in the tree, and a product's own page overrides it; it is new
  routing in core. Or a route the site writes (`routes/shop/[handle].tsx`) with a helper to
  load the product: no new routing, but the shop is not in the tree, an editor cannot move
  it, and a product's own page needs a rule of its own.

## Acceptance criteria

- [ ] Under a published catalogue page, a product's handle is an address rendering the catalogue's product template, cached and purged as 568 says.
- [ ] A handle the storefront does not offer is the site's not-found page.
- [ ] A child page marked with its product answers at that product's handle, in place of the catalogue's template.
- [ ] The sitemap lists every offered product once, per culture, with pages of ten thousand products answered without reading them all at once.
- [ ] A product renamed in the shop is redirected from its old address.
- [ ] A catalogue moved or renamed in the tree moves every product's address, with redirects as a page's descendants get.
- [ ] Tests cover routing, the override, the sitemap and redirects on both dialects; `docs/commerce.md` and `docs/rendering.md` say how a catalogue is declared.
