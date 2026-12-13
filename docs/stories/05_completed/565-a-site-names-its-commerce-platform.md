# 565 — A site names its commerce platform

**Epic:** V — Commerce · **Priority:** should · **Size:** M
**Depends on:** —

## Story

As a developer, I want to name a commerce platform in my site's config through one small interface, so that pickers, templates and the cart are built once, for whichever platform the site sells through.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

Crombolo has no commerce, and a site that sells writes its own calls to its platform. This
story is the interface everything else in the epic is built on, and a fake platform to
build and test against. No real platform is called yet (569).

- `CommerceConnector` in core, named as `commerce` in `crombolo.config.ts`.
- What it answers: `search` and `items` for the picker; `products`, `collection` and `find`
  for rendering; `handles` for addresses and the sitemap; and `verifyWebhook`. Every call
  takes a `context` (culture, country) and a `signal`. The cart is added by 572 and
  customer sign-in by 573, each with its own conformance checks.
- `Product` and `Collection` shapes of Crombolo's own: id, handle, title, description,
  images, options, variants (SKU, price, compare-at price, available), price range, tags,
  and `extra` for fields a site asks for by name.
- One store a site. A store per region is out of this epic.

## Decisions

Settled 2026-12-13:

- **What tests and the demo run against: both.** The unit suite and the conformance suite
  run against the sample connector, with no credentials. The demo runs on it too until
  569, which lets the demo use a Shopify development store when its credentials are set.
- **The sample connector is its own package,** `@crombolo/commerce-sample`, versioned and
  published with the rest, rather than in `@crombolo/crombolo`.
- **The cart and customer sign-in are not in this story's interface:** 572 and 573 add
  them, as no connector outside this repository exists yet to break.

## Plan

- `packages/core/src/commerce.ts`: `CommerceConnector` (`name`, the calls above, an
  optional `timeoutMs`), `CommerceContext`, `Product`, `Variant`, `Collection`, `Money`,
  `Image`, `ProductOption`, `CommerceError`; re-exported from `@crombolo/crombolo`.
- `packages/core/src/commerce-conformance.ts`, as `search-conformance.ts` is: no test
  framework, a report of checks. It is given a connector and what its catalogue holds
  (a product handle, a collection handle, a search word, a signed and a forged webhook)
  and checks search, items in the order asked, unknown ids left out, products by handle
  and id, a collection's products and paging, `find`, `handles` paging through all,
  context passed through, a cancelled signal honoured, and webhook verification.
- `commerce` in `CromboloConfig` (`packages/server/src/config.ts`), as `email` is;
  unset, nothing of commerce exists and the site boots as before.
- The bound, in the server: each call runs with `AbortSignal.any([signal,
  AbortSignal.timeout(timeoutMs ?? 3000)])`; one that throws, rejects or runs over
  becomes a `CommerceError` naming the platform and the call.
- `packages/commerce-sample`: `sampleCommerce()`, a dozen products in two collections,
  in memory, with a webhook secret; added to the release's package list and the npm
  checks.
- The demo site names `sampleCommerce()` once there is something to show: see Built.
- `tests/commerce.test.ts`: the config, the bound (slow, failing, cancelled) and the
  sample connector against the conformance suite. SQLite only: no data layer.
- `docs/commerce.md`; the key in `docs/configuration.md`; the package in
  `docs/development.md`.

## Acceptance criteria

- [x] A site's config names a connector as `commerce`; with none named, nothing of commerce is offered, and the site boots as before.
- [x] The interface, and the `Product` and `Collection` shapes, are exported from `@crombolo/crombolo` and documented in `docs/commerce.md`.
- [x] Every call is bounded (three seconds by default) and cancelled with the caller's `signal`; one that fails or runs over is an error naming the platform, never a hung request.
- [x] `@crombolo/commerce-sample`, a connector with a small catalogue, passes a conformance suite every connector must pass (as `remote-conformance` is for remotes).
- [x] Unit tests cover the config, the bound and the conformance suite.

## Built

- `packages/core/src/commerce.ts`: `CommerceConnector`, the shapes, `CommerceError`,
  `boundedCommerce` and `commerceConnectorProblems`; `commerce-conformance.ts`:
  `commerceConnectorConformance`, nine checks. Both exported from `@crombolo/crombolo`
  (the API snapshot updated).
- `commerce` in `CromboloConfig`; a value that is not a connector is refused at boot,
  saying what it lacks. The server holds it bounded as `commerce` on the core and on the
  server handle, `null` when none is named.
- The bound settles a call by its time even when the connector ignores the signal, and
  tells a cancelled call from one that ran over.
- `packages/commerce-sample`: `sampleCommerce({ currency, markets, webhookSecret,
  timeoutMs })` and `signSampleWebhook`; twelve products in two collections, with sale
  prices, sold-out variants and images drawn inline. Opt-in, like `remote-conformance`:
  not a dependency of `@crombolo/crombolo`.
- **Not wired into the demo yet.** `demo/crombolo` ships as a template `crombolo init`
  copies, and naming the connector there would give every new site a dependency that does
  nothing until 567 renders a product. The story that first shows one wires it.
- `tests/commerce.test.ts`: the config (none named, named, refused), the bound (over time
  and cancelled, ignoring its signal, failing, throwing, every call), the conformance
  checks (the sample passes; a broken connector and a hanging one fail, saying where), and
  the sample's markets, finding and webhooks. SQLite only: no data layer.
- `docs/commerce.md`; `commerce` in `configuration.md` and in the full example config;
  the package and the doc in `development.md`.

