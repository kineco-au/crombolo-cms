# 579 — An Umbraco Commerce catalogue moves to the new shop

**Epic:** V — Commerce · **Priority:** could · **Size:** L
**Depends on:** 575, 578

## Story

As a developer moving a site off Umbraco Commerce, I want its catalogue exported in a form
the new platform imports, so that I don't re-enter every product, variant, price and stock
level by hand before `crombolo commerce match` can point the pages at them.

## Context

- Today the Umbraco importer brings a store's product pages across as pages, and
  `docs/commerce.md`, "Coming from Umbraco Commerce", leaves the catalogue to the
  platform's own import: the developer builds it themselves. `crombolo commerce match
  --by sku` (575) then joins pages to products by the SKUs the pages hold.
- In Umbraco Commerce a product is a content node: its SKU, prices (one per currency the
  store has), stock, tax class and variants are properties, with stock and product
  attributes held in Commerce's own tables. The export reads them from the same Umbraco
  database the importer reads.
- What a catalogue needs on the platform: a product per product page, by handle; its
  title, description and images; its options and variants, each with SKU, price and stock;
  and its collections, from where the products sit in the tree.
- `docs/development.md` says `tests/fixtures/umbraco/` holds the Umbraco Commerce demo
  store's database, which 575's tests run against. The folder is not in the repository,
  and `tests/commerce-match.test.ts` runs on the sample shop. This story adds the fixture,
  or corrects the doc.
- Story 578 stocks a Shopify development store through the Admin API; this story can write
  through the same code.

## Plan

- **`crombolo commerce export --from-umbraco <database>`** reads the store's products and
  writes the catalogue:
  - one product per product page, with its handle from the page's URL segment, so the
    page and the product line up after the import;
  - variants from Commerce's variants, their options named by the product attributes;
    a product with no variants is a product with one;
  - each SKU, price and stock level, the price in one currency the developer names
    (`--currency`), the other currencies reported;
  - collections from the product's place in the tree (a category page's children);
  - images as the media they reference, by URL or as files beside the export.
- **The report:** each product exported, and each thing it could not carry with why: a
  price missing in the chosen currency, a SKU repeated, a gift card, a bundle, a tax
  class, a discount. Nothing is guessed; `-o json` gives the same.
- **Then** `crombolo commerce match --by sku` works unchanged, and the walkthrough in
  `docs/commerce.md`, "Coming from Umbraco Commerce", becomes export, import, match.
- **Tests:** the demo store's database as a fixture (MIT licensed, its licence beside it),
  exported and checked product by product; the export imported into the sample connector
  and matched, end to end.

## Decisions to settle before starting

- **What it writes:** Shopify's product CSV, which a store imports from its admin; or the
  store directly through the Admin API, as 578's script does; or a neutral file that a
  connector writes into its platform, so a second platform needs no second exporter.
- **Prices in several currencies:** one currency exported and the rest reported, or
  carried as the platform's market prices where it has them (Shopify Markets).
- **Stock:** carried as a one-off level, or left out because it will have moved by the time
  the shop goes live.
- **Where it reads from:** the Umbraco database itself, or the staging copy the importer
  already makes.

## Acceptance criteria

- [ ] The demo store's catalogue exports with every product, variant, SKU and price, and
      the report names everything it left out.
- [ ] The export imports into the new platform, and `crombolo commerce match --by sku`
      then matches every product page.
- [ ] `docs/commerce.md`, "Coming from Umbraco Commerce", walks through export, import and
      match; `docs/development.md` describes the fixture as it is.
