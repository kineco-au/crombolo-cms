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
  for rendering; `handles` for addresses and the sitemap; `cart`; `verifyWebhook`; and
  `customerSignIn`. Every call takes a `context` (culture, country).
- `Product` and `Collection` shapes of Crombolo's own: id, handle, title, description,
  images, options, variants (SKU, price, compare-at price, available), price range, tags,
  and `extra` for fields a site asks for by name.
- One store a site. A store per region is out of this epic.

## Decisions before implementation

- **What tests and the demo run against.** Recommended: a fake connector in the repository,
  holding a small catalogue in memory, used by the suite and by `demo/crombolo` alike, so
  nothing needs a store's credentials. Or a Shopify development store for the demo and the
  browser tests, which then need its credentials in CI.

## Acceptance criteria

- [ ] A site's config names a connector as `commerce`; with none named, nothing of commerce is offered, and the site boots as before.
- [ ] The interface, and the `Product` and `Collection` shapes, are exported from `@crombolo/crombolo` and documented in `docs/commerce.md`.
- [ ] Every call is bounded (three seconds by default) and cancelled with the caller's `signal`; one that fails or runs over is an error naming the platform, never a hung request.
- [ ] A fake connector with a small catalogue passes a conformance suite every connector must pass (as `remote-conformance` is for remotes).
- [ ] Unit tests cover the config, the bound and the conformance suite.
