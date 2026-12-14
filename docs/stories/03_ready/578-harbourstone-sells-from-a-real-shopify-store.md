# 578 — Harbourstone sells from a real Shopify store

**Epic:** V — Commerce · **Priority:** should · **Size:** M
**Depends on:** 576

## Story

As the maintainer, I want the Harbourstone demo running against a real Shopify development
store, so that the Shopify connector is proven against Shopify itself, not only its
recordings.

## Context

- Every Shopify answer the suite replays (569, 571, 573) was recorded from Shopify's
  documented example store; none has run against a real one.
- The Harbourstone demos name Shopify when `SHOPIFY_STORE`, `SHOPIFY_STOREFRONT_TOKEN`,
  `SHOPIFY_ADMIN_TOKEN` and `SHOPIFY_WEBHOOK_SECRET` are set (`shop.ts`, story 576), and
  sell by handle: the bottling pages' slugs (`haar`, `neap-tide`, …) with Size 700 ml and
  200 ml, `tide-tasting-set`, and `harbourstone-glass` with Pack One and Pair. A store must
  sell exactly those for the pages to show prices.
- Customer sign-in needs the Customer Account API's client (`customerAccount`), which the
  demos do not set (576's departures).
- A development store is free through a Shopify Partners account, and takes no real
  payments.

## Plan

- **A script that stocks the store:** `bun run shopify:stock` creates Harbourstone's
  collections, products, variants, prices and images in a development store through the
  Admin API, from the same catalogue `shop.ts` passes the sample, and is safe to run again
  (matched by handle, nothing duplicated).
- **The demo against it:** each of the three Harbourstone demos run with the store's
  settings in `.env`: a bottling's price and Add to cart, the Shop's filters and paging,
  search, the cart and a discount code, and the checkout opening on Shopify's page.
- **Webhooks:** a price changed in Shopify's admin reaches the page through the signed
  webhook (568).
- **Customer sign-in,** if the store has the Customer Account API set up: `customerAccount`
  as an optional fifth set of settings in `shop.ts`, and an Account page.
- **Recordings:** re-record the suite's Shopify answers from this store
  (`bun run shopify:record`), and compare them with the documented store's; any difference
  is a connector fix, with its test.
- **Docs:** `docs/commerce.md`, "Harbourstone's shop": setting up the development store,
  step by step.

## Decisions to settle before starting

- Whether the re-recorded answers replace the documented store's, or sit beside them.
- Whether customer sign-in is in scope, or a story of its own.

## Acceptance criteria

- [ ] `bun run shopify:stock` fills an empty development store with Harbourstone's
      catalogue, and a second run changes nothing.
- [ ] Each Harbourstone demo shows prices, filters, search and a cart from the store, and
      its checkout opens on Shopify.
- [ ] A price changed in Shopify reaches the page through the webhook.
- [ ] The suite's Shopify recordings agree with a real store, or the connector is fixed
      where they did not.
- [ ] `docs/commerce.md` says how to set the store up.
