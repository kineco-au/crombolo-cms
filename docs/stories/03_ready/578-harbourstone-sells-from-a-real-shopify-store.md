# 578 — Harbourstone sells from a real Shopify store

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 576

## Story

As the maintainer, I want the Harbourstone demo running against a real Shopify development
store, stocked from the CLI, so that the Shopify connector is proven against Shopify itself,
not only its recordings, and a site can fill its shop without re-entering its catalogue.

## Context

- The Shopify answers the suite replays (569, 571, 573) were recorded from a local stand-in
  answering in Shopify's documented shapes (`tests/support/shopify-documented.ts`), not from
  Shopify. No Crombolo code has talked to a real store.
- The Harbourstone demos name Shopify when `SHOPIFY_STORE`, `SHOPIFY_STOREFRONT_TOKEN`,
  `SHOPIFY_ADMIN_TOKEN` and `SHOPIFY_WEBHOOK_SECRET` are set (`shop.ts`, story 576), and
  sell by handle: the bottling pages' slugs (`haar`, `neap-tide`, …) with Size 700 ml and
  200 ml, `tide-tasting-set`, and `harbourstone-glass` with Pack One and Pair.
- Crombolo only reads a shop today: `commerce add` writes the site's parts, `commerce
  connect` subscribes the webhooks, and `commerce match` (575) points pages at products
  already in the shop. The products, prices and collections are made in Shopify's admin.
- Customer sign-in (573) needs Shopify's Customer Account API client, which the demos do
  not set (576's departures).
- Webhooks and the sign-in redirect need a public HTTPS address; a development store is
  free through a Shopify Partners account and takes no real payments.

## Decisions

- **The CLI stocks a shop:** `crombolo commerce stock <file>`, for any site, rather than a
  maintainer's script or setting the store up by hand.
- **A connector capability:** an optional `stock(catalogue, options)` on the connector,
  beside `bySkus()`. Shopify writes through its Admin API, the sample connector fills its
  memory, and the command refuses a connector without it, as `commerce match` does without
  `bySkus()`. Story 579's export writes through the same capability.
- **The file is a TypeScript module:** it exports a catalogue made with
  `defineCatalogue({ collections, products })` from `@crombolo/crombolo`, in the shape the
  sample connector takes. Harbourstone's `shop.ts` holds one, so the sample and Shopify sell
  from the same file.
- **Add and update, never delete:** products are matched by handle; new ones are created,
  ones in the file updated to it, and products the file doesn't name left alone and listed
  in the report. `--dry-run` shows the plan.
- **Stock is set on create only:** an existing variant keeps the quantity the shop has, so a
  rerun never undoes sales; `--reset-stock` sets every variant to the file's quantity, and
  the report shows where the two differ.
- **A separate write token:** the command takes Admin write scopes from
  `SHOPIFY_ADMIN_WRITE_TOKEN` or `--token`, never the site's read-only `adminToken`, so the
  running server holds no token that can change the catalogue. It checks the token's scopes
  first and names any missing.
- **Images from files or URLs:** a product's `image` is a path beside the file or a public
  URL; files go through Shopify's staged uploads, and an image the product already has (by
  file name) is not uploaded again.
- **The real store's recordings replace the stand-in's.** The stand-in stays only for what a
  real store can't be made to answer on demand: throttling, a retired API version, errors.
  Where the two differed, the connector is fixed with a test.
- **Customer sign-in is in this story:** `customerAccount` as optional settings in
  Harbourstone's `shop.ts`, an Account page in the demos, and 573's customer answers
  recorded from the real store.
- **A tunnel gives the public address:** the demo runs locally behind Cloudflare's
  `cloudflared` quick tunnel, named by `CROMBOLO_PUBLIC_URL`; the webhooks are subscribed
  again and the sign-in redirect updated for each new address.
- **CI never calls Shopify:** the suite replays the recordings, as since 569.

## Plan

- **The capability** (`packages/core/src/commerce.ts`): `stock?(catalogue, options)` in
  `OPTIONAL_CALLS`, answering a plan or a result per product (created, updated, unchanged,
  left alone), per variant (stock set, kept, differing) and per image (uploaded, kept).
  `options`: `dryRun`, `resetStock`, `token` (opaque, the platform's own credential),
  `baseDir` for image paths. The conformance suite checks it where a connector has it:
  stocking twice changes nothing the second time, and the catalogue it wrote reads back.
- **`defineCatalogue`** and its types in `@crombolo/crombolo`, the shape
  `sampleCommerce({ catalogue })` takes (`SampleCatalogue` becomes its alias), with stock
  quantities and image paths.
- **The sample connector** implements `stock` over its memory, so the command and its report
  are tested without a store.
- **Shopify** (`@crombolo/shopify`): `stock` through the Admin API. It checks the token's
  scopes (`write_products`, `write_inventory`, `write_publications`) first. It writes each
  product with `productSet` by handle, its options, variants, SKUs and prices, collections
  by handle, and publication to the Headless channel. It stages and attaches images, and sets
  inventory at the store's location on create or with `resetStock`. Throttling is honoured
  as the connector's reads honour it.
- **`crombolo commerce stock <file>`** (`packages/cli/src/commands/commerce/stock.ts`):
  imports the module, checks it, and runs the connector's `stock`. `--dry-run`,
  `--reset-stock` and `--token`, and `-o json`. The report: each product created, updated,
  unchanged, or in the shop but not the file; stock that differs; images uploaded. It is
  refused, in words, for a site with no shop, a connector without `stock`, a token missing
  scopes, or a file that is not a catalogue.
- **Harbourstone:** its catalogue moves into a `catalogue.ts` beside `shop.ts`, with the
  bottle photographs from its media as images. `shop.ts` reads it for the sample;
  `crombolo commerce stock catalogue.ts` fills the store. `customerAccount` is read from
  `SHOPIFY_SHOP_ID`, `SHOPIFY_CUSTOMER_CLIENT_ID` and `SHOPIFY_CUSTOMER_CLIENT_SECRET` when
  set, and each demo gains an Account page (`<Account>`, `<Orders>`, `<Addresses>` in the
  template demo; the same through the Delivery API in `-next` and `-spa`).
- **The demo against the store,** run by hand, each of the three demos:
  - a bottling's price and Add to cart, the Shop's filters and paging, and search;
  - the cart with a discount code, and the checkout opening on Shopify's page;
  - a price changed in Shopify's admin reaching the page through the webhook;
  - a customer signing in, seeing an order placed with Shopify's test gateway, and signing
    out.
- **Recordings:** `bun run shopify:record` against the stocked store, the session's names
  taken from Harbourstone's catalogue; the stand-in reduced to the edge cases; any
  difference from the stand-in fixed in the connector, with its test.
- **Docs:** `docs/commerce.md`: "Stocking the shop" (the command, the file, the write
  token and its scopes, what a rerun changes), and in "Harbourstone's shop" setting up the
  development store step by step: the Partners account, the store, the Headless channel, the
  two custom apps, the Customer Account API, the tunnel, stocking, `commerce connect`.
  `docs/testing.md`: where the recordings come from. Release notes.

## Acceptance criteria

- [ ] `crombolo commerce stock` fills an empty development store with Harbourstone's
      catalogue (products, variants, prices, stock, collections, images), and a second run
      changes nothing.
- [ ] A rerun after a price change updates it, leaves sold stock alone, and lists products
      the file doesn't name without touching them; `--dry-run` writes nothing.
- [ ] It is refused for a connector without `stock`, and for a token missing a scope, naming
      the scope; the sample connector passes the capability's conformance checks.
- [ ] Each Harbourstone demo shows prices, filters, search and a cart from the store, and its
      checkout opens on Shopify.
- [ ] A price changed in Shopify reaches the page through the webhook.
- [ ] A customer signs in through the store and sees their orders, in each demo.
- [ ] The suite's Shopify recordings come from the real store, and the connector is fixed
      where they differed from the stand-in.
- [ ] `docs/commerce.md` says how to stock a shop and how to set the development store up.
