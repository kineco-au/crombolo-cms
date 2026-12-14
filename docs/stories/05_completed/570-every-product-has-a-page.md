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

## Decisions

Settled 2026-12-13:

- **A built-in page type, "Product catalogue" (`productCatalogue`),** shipped as
  `fileFolder` is and offered only where a connector is named. A site needs no type file;
  it adds fields by overriding the type, as it may Image. Its templates are the site's:
  `components/content-types/productCatalogue.tsx` for the page itself and
  `components/content-types/productCatalogue/product.tsx` for each product.
- **A handle index in the database, ids and handles only:** what lets a rename be
  redirected after the shop has forgotten the old handle, and the sitemap list ten
  thousand products without calling the shop. No titles, prices or stock: 568's cache stays
  in each node's memory.

## Plan

- **Migration:** `commerce_handle` (`kind`, `id`, `handle`, `seen_at`), unique on kind and
  id, indexed on kind and handle; both dialects; its `release` the version it ships in.
  Filled from `handles()` at boot when empty, once a day by a job, and by every webhook
  (568), which reads the item again and writes what it answers. A product the storefront
  no longer offers is removed.
- **The type:** `productCatalogue` among the built-in page types, with a shipped key,
  allowed at the root and under any page, its children any page type. A schema that holds a
  `productCatalogue` page on a site with no connector is told so at sync.
- **Content finding:** after "by URL" finds nothing, a path whose parent is a published
  Product catalogue and whose last segment is a handle in the index renders
  `productCatalogue/product.tsx` with that product, read through 568's reader in the
  page's market; the model's page is the catalogue's. A handle not in the index, or one
  the connector no longer answers, falls through to the not-found page. Public access is
  the catalogue's.
- **A product's own page:** the product picker's data type gains `ownsAddress` (566's
  config); a child of a catalogue whose picker so marked holds one product answers at that
  product's handle, whatever its name, and renders its own template. Its URL segment is
  computed from the index, so a rename in the shop moves it too.
- **One address a product:** `productUrl(product)` in templates (567's helpers): the
  address under the first published catalogue in tree order, per culture. Another catalogue
  renders it with that address as canonical.
- **The sitemap becomes an index** when a catalogue is published: `/sitemap.xml` lists
  `/sitemap-pages.xml` (today's) and `/sitemap-products-<n>.xml`, ten thousand handles a
  file, read from the index a page at a time, each with its culture alternates.
- **Renames:** a webhook that finds a known id with another handle records a tracked
  redirect from the old address under each catalogue to the new one. **A catalogue moved
  or renamed** records one rule for its addresses beneath it, keeping the rest of the path,
  as a page's descendants get; if the redirect engine has no such rule yet, this story adds
  it.
- **Tests:** `tests/commerce-catalogue.test.ts`, on both dialects: routing under one and
  two catalogues, a handle not offered, a product's own page, culture, public access, the
  sitemap index and its paging over ten thousand handles, a rename, a moved catalogue, the
  migration's rewinds.
- `docs/commerce.md`, "A page for every product"; `rendering.md`, content finding;
  `seo.md`, the sitemap index; the migration in the release notes.

## Built

- **The type:** `productCatalogue` (`PRODUCT_CATALOGUE_TYPE_KEY` in `@crombolo/core`), built
  in, offered beside the Cart only on a site naming a shop, and exported as
  `productCatalogue` from `@crombolo/crombolo/schema`. Placement lets the Cart and a
  catalogue go anywhere a page may, and any page beneath a catalogue
  (`ContentTypeRepository.placementRefusal`): the Cart had been refused at the top level.
- **The index:** migration 120 `AddCommerceHandles` (release 0.99.0), table `commerce_handle`
  (kind, id, handle, seen_at), `CommerceHandleRepository` in `@crombolo/data`, and
  `CommerceHandleIndex` in `packages/server/src/commerce-handles.ts`: filled at start when
  empty and daily, a webhook's items re-read with `items()`. Undone in every rewind.
- **Routing:** `Renderer.render` falls back to the parent route; when that is a catalogue
  and `productAt(handle)` knows the handle, it renders `productCatalogue/product.tsx` (keyed
  specially in `templates.ts`, skipped by `components check`'s stray-template check) with
  the product as a prop, behind the catalogue's public access; a product the shop no longer
  answers is `notFound()`.
- **Own pages:** `ownedProductHandle` in the published cache gives a child of a catalogue
  the handle of the one product its `ownsAddress` picker holds; the setting is a toggle on
  the product picker in the back office.
- **`productUrl`:** on `site().commerce`.
- **Sitemap:** `SeoHost.sitemap(request, host, path)` answers the index, `sitemap-pages.xml`
  and `sitemap-products-<n>.xml` (`PRODUCTS_PER_SITEMAP`), routed in `server.ts`.
- **Redirects:** renames record exact tracked rules beneath each catalogue; a catalogue's
  own rename or move adds a prefix rule (`$1`) in `redirects.ts`.
- **Departures:** a catalogue with no shop is a warning at start, not at sync (there is no
  sync for it to be said in). The built-in catalogue does not vary by language, so culture
  is the page's market only and has no test of its own.
- **Tests:** `tests/commerce-catalogue.test.ts` (six, both dialects): one and two
  catalogues, handles not offered, an own page, public access, the sitemap index over ten
  thousand handles, a renamed product, a moved catalogue, a product no longer offered.
  Migration lists in the rewinds and upgrade tests; the `users-list` capability was also
  missing from `remote.test.ts` since 577.

## Acceptance criteria

- [x] Under a published catalogue page, a product's handle is an address rendering the catalogue's product template, cached and purged as 568 says.
- [x] A handle the storefront does not offer is the site's not-found page.
- [x] A child page marked with its product answers at that product's handle, in place of the catalogue's template.
- [x] The sitemap lists every offered product once, per culture, with pages of ten thousand products answered without reading them all at once.
- [x] A product renamed in the shop is redirected from its old address.
- [x] A catalogue moved or renamed in the tree moves every product's address, with redirects as a page's descendants get.
- [x] Tests cover routing, the override, the sitemap and redirects on both dialects; `docs/commerce.md` and `docs/rendering.md` say how a catalogue is declared.
