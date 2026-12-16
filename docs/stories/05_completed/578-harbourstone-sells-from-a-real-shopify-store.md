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
  `bySkus()`. An export from Umbraco Commerce, made by the Umbraco importer outside this
  repository (279), writes a catalogue file for it.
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
- **An app's client ID and secret, not only a token** (2026-12-16): Shopify gives apps made
  since 2026 no permanent Admin token, only ones that last 24 hours. The connector takes
  `app: { clientId, clientSecret }` and renews its own; `adminToken` stays for older apps. The
  command takes the writing app as `SHOPIFY_WRITE_CLIENT_ID` and `SHOPIFY_WRITE_CLIENT_SECRET`.
- **The store is for testing only** (2026-12-16): Shopify's terms give development stores for
  that. A public demo stays on the sample shop.
- **Credentials stay out of the repository** (2026-12-16): they are kept in a secrets manager
  and passed in the environment. Crombolo itself knows nothing of where they come from.
- **Images from files or URLs:** a product's `image` is a path beside the file or a public
  URL; files go through Shopify's staged uploads, and an image the product already has (by
  file name) is not uploaded again.
- **The real store's recordings replace the stand-in's.** The stand-in stays only for what a
  real store can't be made to answer on demand: throttling, a retired API version, errors.
  Where the two differed, the connector is fixed with a test.
- **The store comes later:** the code is built and tested on the sample connector and the
  stand-in; the criteria that need a real development store (stocking it, the demos against
  it, webhooks, sign-in, re-recording) stay open until one is set up, and the story with
  them.
- **Customer sign-in is in this story:** `customerAccount` as optional settings in
  Harbourstone's `shop.ts`, an Account page in `demo/harbourstone`, and 573's customer answers
  recorded from the real store. The Account pages of `-next` and `-spa` need a customer in the
  Delivery API, and moved to `610` (2026-12-16).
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
  set, and `demo/harbourstone` gains an Account page (`<Account>`, `<Orders>`, `<Addresses>`).
- **The demo against the store,** run by hand, each of the three demos:
  - a bottling's price and Add to cart, the Shop's filters and paging, and search;
  - the cart with a discount code, and the checkout opening on Shopify's page;
  - a price changed in Shopify's admin reaching the page through the webhook;
  - in `demo/harbourstone`, a customer signing in, seeing an order placed with Shopify's test
    gateway, and signing out.
- **Recordings:** `bun run shopify:record` against the stocked store, the session's names
  taken from Harbourstone's catalogue; the stand-in reduced to the edge cases; any
  difference from the stand-in fixed in the connector, with its test.
- **Docs:** `docs/commerce.md`: "Stocking the shop" (the command, the file, the write
  token and its scopes, what a rerun changes), and in "Harbourstone's shop" setting up the
  development store step by step: the Partners account, the store, the Headless channel, the
  two custom apps, the Customer Account API, the tunnel, stocking, `commerce connect`.
  `docs/testing.md`: where the recordings come from. Release notes.

## Acceptance criteria

- [x] `crombolo commerce stock` fills an empty development store with Harbourstone's
      catalogue (products, variants, prices, stock, collections, images), and a second run
      changes nothing.
- [x] A rerun after a price change updates it, leaves sold stock alone, and lists products
      the file doesn't name without touching them; `--dry-run` writes nothing.
- [x] It is refused for a connector without `stock`, and for a token missing a scope, naming
      the scope; the sample connector passes the capability's conformance checks.
- [x] The connector and `commerce stock` work with an app's client ID and secret, renewing
      tokens before they run out and once when one is refused; a permanent token still works.
- [x] Each Harbourstone demo shows prices, filters, search and a cart from the store, and its
      checkout opens on Shopify.
- [x] A price changed in Shopify reaches the page through the webhook.
- [x] A customer signs in through the store and sees their orders, in `demo/harbourstone`. The
      `-next` and `-spa` demos are `610`.
- [x] The suite's Shopify recordings come from the real store, and the connector is fixed
      where they differed from the stand-in.
- [x] `docs/commerce.md` says how to stock a shop and how to set the development store up.

## Built (part one, v0.99.1)

The code that needs no store, tested on the sample connector and the documented store
(`tests/support/shopify-documented.ts`). Every criterion above that needs a development
store stays open, and the story with them.

- **The capability:** `stock?(catalogue, options, { signal })` on `CommerceConnector`, in
  `OPTIONAL_CALLS`, with no time limit in `boundedCommerce` (`UNTIMED_CALLS`). The report:
  each collection and product `created`, `updated` (with what changed) or `unchanged`, each
  variant's stock `set`, `kept` or `differs`, each image `uploaded` or `kept`, and the
  shop's products the file does not name, as `untouched`. The conformance check, given
  `stock`, writes the catalogue, reads its first product back by handle and price, and
  writes it again expecting nothing changed.
- **The catalogue** (`packages/core/src/commerce-catalogue.ts`): `Catalogue` and its parts,
  `defineCatalogue`, `catalogueProblems` (each mistake named by its product), `StockOptions`
  and `StockReport`, exported from `@crombolo/crombolo`. `SampleCatalogue`, `SampleVariant`
  and `SampleCollection` are now its aliases; a variant's `stock` of 0 sells it out.
- **The sample** writes a catalogue into its memory, as the command's test platform.
- **Shopify** (`packages/shopify/src/stock.ts`): the scopes from `currentAppInstallation`;
  the first location and the Headless publication (named, or found by name); each
  collection by handle, created and published or updated; each product read by handle and
  compared, then `productSet` by handle only where it differs, published when added and
  joined to its collection; images through `stagedUploadsCreate` and the upload, an image
  already on the product (by file name) not sent again; `inventorySetQuantities` at the
  location for new variants, or all with `resetStock`; a throttled call waited out up to
  five times. Every call goes with the write token (`Transport.admin` takes one), never the
  site's. `--dry-run` reads and writes nothing.
- **`crombolo commerce stock <file>`**, with `--dry-run`, `--reset-stock` and `--token`
  (`SHOPIFY_ADMIN_WRITE_TOKEN`), refused in words for a site with no shop, a shop that
  cannot be stocked, a file not there, or one that is not a catalogue.
- **Harbourstone:** `catalogue.ts` in each demo, the same file, read by `shop.ts`, with the
  four bottlings that have a photograph given it as their image, and a stock for every
  variant. It is in each template's files.
- **Tests:** `tests/commerce-stock.test.ts`; `tests/harbourstone-shop.test.ts` checks the
  catalogue file and its images.

## Built (part two: tokens that run out)

- **`AdminToken`** (`packages/shopify/src/admin-token.ts`): a permanent token, or one asked for
  with the client credentials grant, kept in memory until ten minutes before it ends. Calls
  waiting share one request, which none of them can cancel. `Transport.admin` asks again once
  when the store answers 401. `storeDomain` and `PLATFORM` moved to `store.ts`.
- **`shopify({ app })`** in place of `adminToken`, not beside it; `webhookSecret` is the app's
  client secret unless given. `StockOptions.app` is the app that may write.
- **`commerce stock --client-id --client-secret`**, refused with one and not the other, or beside
  a token. `commerce connect` uses the site's `app` and needed nothing.
- **The demos' `shop.ts`** reads `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`, in place of
  `SHOPIFY_ADMIN_TOKEN` and `SHOPIFY_WEBHOOK_SECRET`.
- **The recorder** never keeps a request for a token.
- **Tests:** `tests/shopify-tokens.test.ts`, and the command's in `tests/commerce-stock.test.ts`.
  Shopify's refusals for an app not installed, a wrong secret and an unknown app are as it
  answered them on 2026-12-16.

## Against the store (2026-12-16)

- **Stocked:** 14 products, their stock, two collections and four images; the second run changed
  nothing. A changed price was written, stock that differed kept and named, a product left out of
  the file untouched, a dry run wrote nothing, and `--reset-stock` set every variant's.
- **Where Shopify differed from the stand-in:** `inventorySetQuantities` no longer takes
  `ignoreCompareQuantity`: each quantity names `changeFromQuantity`, and the call has an
  idempotency key. The stand-in now refuses the old shape.
- **A new variant's stock is written with it,** in `productSet`. Set by a call of its own, a run
  that stopped between the two left a product with none, which the next run took for the shop's.

- **`demo/harbourstone` sells from it:** the bottling's price, the Shop's price filter and sort,
  search, images from Shopify, and a cart with its totals.
- **The picker's photos were refused** by the back office's content security policy, which did not
  know Shopify's image address. A connector now names its `imageOrigins`.
- **A development store's password covers its checkout, not its APIs:** pages read the store
  freely, and Check out opens the store's password page first.

- **`-next` and `-spa` sell from it too:** prices, the price filter, sort, search, the cart, and
  Check out leading to the store. `-next` builds for production.
- **`commerce connect` said it failed** when Shopify took over three seconds, though it had
  subscribed. `subscribeWebhooks` has thirty now (`CALL_LIMITS`).
- **A cart id of another shape** is an error to Shopify, not a missing cart. The connector answers
  null for one without asking.
- **The conformance suite passes** against the store. It was not recorded yet: a recording without
  a customer and a discount code would drop their tests. Scrub the carts' keys from it.
- **A price changed in Shopify reached the page in 1.7 seconds,** but not every time. For 10 to 20
  seconds after a change, Shopify's Storefront API answers some calls with the old product and some
  with the new (`updatedAt` says which). The notice comes about a second after the change, so the
  read it causes can bring the old price back, kept as fresh for a minute, and for as long as they
  like by a CDN or a Next.js front end told to look again just once.

- **So each notice is acted on twice,** at once and 30 seconds later (`COMMERCE_LOOK_AGAIN_MS`),
  through the event queue. Six price changes on a page asked for constantly all ended right: three
  within 2 seconds, three at the second look, 33 to 43 seconds after the change. Tried on
  `demo/harbourstone`; not on `-next`, which keeps pages of its own.
- **A discount code works:** `TEST10`, made with `shopify store execute`, takes 10% off the total in
  the demo's cart, and a made-up code is said not to apply.

- **An order went through the checkout** from the demo's cart, with `TEST10` and the test gateway,
  once the store's password was entered and the gateway turned on.
- **A customer signs in** on `demo/harbourstone`'s Account page with their store account, and sees
  their orders.
- **Signing out was refused by Shopify,** "Invalid id_token": it wants the ID token it issued, which
  was checked at sign-in and not kept. It is now, sealed with the other tokens (migration 128,
  `AddCommerceIdTokens`). The stand-in refuses a sign-out without it, as Shopify does.

- **Recorded (2026-12-16)** from the store with a signed-in customer and a discount code, and the
  conformance suite passes replaying it. `scrubbed()` takes out the customer, the tokens, the
  store's name, the carts' keys and the visitor ids, and has a test.
- **The guide** in `docs/commerce.md`, "A development store for Harbourstone", covers the apps, the
  Headless channel, stocking, the checkout, the webhooks and customer sign-in.
