# 568 — Prices and stock are never long out of date

**Epic:** V — Commerce · **Priority:** should · **Size:** L
**Depends on:** 565

## Story

As a shop's owner, I want a price or stock change in my shop to show on the site within moments, and the site to keep answering when the shop does not, so that visitors never see yesterday's price, or an error page because the platform is slow.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **The product cache:** what a render reads is kept by product and market, fresh for a
  minute by default, and dropped at once by the platform's webhook, on every node, by the
  cache instructions content uses.
- **The page cache:** a page that read a product carries the product's purge tag, so the
  webhook purges it from the published cache and a CDN (`docs/operations.md`, "Behind a
  CDN") as a publish would.
- **A stale answer beats none:** an entry past its minute is kept for a day and served when
  the platform fails or is slow, while it is fetched again behind. With nothing cached, the
  product is left out, the component's fallback is rendered, and that page is not cached.
- **The webhook route,** `/crombolo/commerce/webhooks`: the signature is checked over the
  raw body by the connector. A webhook says "look again", never what changed, so delivery
  out of order cannot matter; a repeat (the same delivery id within a day) is ignored.
- **Crombolo's own events** (`Crombolo.CommerceProductChanged` and others) for
  `docs/webhooks.md`'s subscribers and bundles.
- A site that takes no edits (`CROMBOLO_CONTENT=locked`) still takes webhooks: they change
  caches, not content. A site on a developer's machine relies on the minute.

## Decisions before implementation

- **The cache's default lifetime, and whether a page reading a product is cached.**
  Recommended: a minute, and the page cached, purged by webhook. Or the page never cached
  by default, with `<Price>` a deferred part.

## Acceptance criteria

- [ ] A product read twice within its lifetime calls the connector once; a webhook for it makes the next read call again, on every node.
- [ ] A webhook for a product purges the pages that read it from the published cache, with the purge tag a CDN is sent.
- [ ] With the connector failing, a product cached within the day is still rendered; one never cached is left out and the page is not cached.
- [ ] A webhook with a wrong signature is refused, and a repeated delivery changes nothing.
- [ ] A product change raises `Crombolo.CommerceProductChanged` once, to webhooks and bundles.
- [ ] A locked site takes a webhook; `crombolo commerce connect` subscribes this environment's address to the topics the connector names.
- [ ] Tests cover the cache, the stale day, purging, the route and the events on both dialects.
