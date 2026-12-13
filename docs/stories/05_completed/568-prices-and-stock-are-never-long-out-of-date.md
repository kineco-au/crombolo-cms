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

## Decisions

Settled 2026-12-13:

- **A product is fresh for a minute** (`commerce.cacheSeconds`), and dropped at once on
  every node by a webhook. **A page that read one may be kept by a CDN** for the site's
  lifetime, carrying the product's purge tag, with its ETag over its body.
- **The stale copy is each node's own,** in memory and bounded by size: no migration, no
  copy of the catalogue in the database. A node restarted during an outage has none, and
  leaves those products out.

## What "purged" means here

Crombolo keeps no finished pages: the published cache holds content, and pages are kept
only by browsers and CDNs. So a product's webhook drops the product from every node's
product cache, and raises `Crombolo.CommerceProductChanged` carrying the product's purge
tag, which the outgoing webhook a site already purges its CDN with on a publish acts on
the same way (`docs/webhooks.md`).

## Plan

- **A cache instruction of its own,** `commerce`, that moves no content checkpoint (as
  `components` does not): a product's change must not rebuild every node's content
  snapshot. Its payload names the items; each node drops them from its product cache.
- **The product cache** (`packages/server/src/commerce-cache.ts`), over the bounded
  connector: entries by call, references and market (culture, country); fresh for
  `cacheSeconds` (60), then served stale for a day while one fetch behind refreshes it;
  concurrent reads of one entry share one call; bounded by entries, the least recently
  read dropped first. A connector failure with nothing cached is the error, which 567
  turns into the component's fallback.
- **What a render read:** the reader records, on the render, the purge tag of every
  product and collection it answered (`commerce-product:<id>`,
  `commerce-collection:<id>`), and whether any answer was stale or missing. The page's
  tags then carry them; a page that read commerce is validated over its body whatever
  `validator` says; a page with a product left out is `no-store`. 567 calls the reader
  from templates.
- **The webhook route,** `POST /crombolo/commerce/webhooks`, served on a locked site too:
  the raw body to `verifyWebhook`, a wrong signature `401`; the delivery id (from the
  connector's notice) recorded in `key_value` for a day, a repeat `200` and nothing more;
  otherwise the `commerce` instruction and the event, then `200`. The connector's notice
  gains `deliveryId`.
- **Events:** `Crombolo.CommerceProductChanged` and `Crombolo.CommerceCollectionChanged`,
  through the event outbox to webhooks and bundles, each with the item's id, handle and
  purge tag; listed in `docs/webhooks.md`.
- **`crombolo commerce connect`:** the connector gains an optional
  `subscribeWebhooks(address, call)`, answering the topics subscribed; the command calls
  it through the site, for this environment's address. The sample records the address.
- **Settings:** `commerce: { cacheSeconds, cacheEntries }` beside the connector;
  `CROMBOLO_COMMERCE_CACHE_SECONDS`.
- **Tests:** `tests/commerce-freshness.test.ts`, on both dialects: one call within the
  minute, a webhook making the next read call again on two nodes sharing a database, the
  stale day with the connector failing, nothing cached leaving the product out and the
  page `no-store`, the tags and the body ETag on a page that read a product, the route
  (signature, repeat, locked site), the events once, and `connect`.
- `docs/commerce.md`, "Freshness"; `operations.md`, "Behind a CDN", for the commerce tags.

## Acceptance criteria

- [x] A product read twice within its lifetime calls the connector once; a webhook for it makes the next read call again, on every node.
- [x] A page that read a product carries its purge tag and an ETag over its body; a webhook for the product raises the event carrying that tag, for a CDN's purge.
- [x] With the connector failing, a product cached within the day is still rendered; one never cached is left out and the page is not cached.
- [x] A webhook with a wrong signature is refused, and a repeated delivery changes nothing.
- [x] A product change raises `Crombolo.CommerceProductChanged` once, to webhooks and bundles.
- [x] A locked site takes a webhook; `crombolo commerce connect` subscribes this environment's address to the topics the connector names.
- [x] Tests cover the cache, the stale day, purging, the route and the events on both dialects.

## Built

- **`site().commerce`** (`packages/server/src/commerce-site.ts`): `products(refs)` and
  `collection(ref, options)`, in the page's culture, reading through the node's cache and
  leaving out drafts and unlisted products. 567 builds typed values on it; until then a
  template calls it. The market is the culture alone: countries are 567's.
- **The product cache** (`packages/server/src/commerce-cache.ts`): by call, references and
  culture; fresh for `commerceCache.seconds`; one call for reads at once; bounded by
  `commerceCache.entries`, the least read dropped first. **One change from the plan:** past
  its minute an answer is asked for again before the page is drawn, not served while
  fetched behind: a page shows the shop's price unless the shop fails or runs past the
  connector's three seconds, when the answer kept for a day is used. An answer fetched
  while a webhook arrived is kept for that, never as fresh. A webhook marks answers rather
  than deleting them, so the shop failing right after one still has something to show.
- **The page:** what a render read is noted on the render scope (`noteCommerceRead`);
  the page's purge tags gain `commerce-product:<id>` and `commerce-collection:<id>`
  (`commercePurgeTag` in core), its ETag is over the body and it is not remembered for
  `published` checks; an old or missing answer makes it `no-store`.
- **The `commerce` cache instruction** moves no checkpoint; each node expires the items its
  payload names. The node that took the webhook expires its own at once.
- **The route** (`packages/server/src/commerce-webhooks.ts`), on every node and on a locked
  site: `401` for a signature that does not hold, `503` when it could not be checked,
  `404` with no shop. The delivery id is claimed in `key_value` (hashed, pruned after a
  day) in the transaction that appends the instruction and records the events.
- **Events:** `Crombolo.CommerceProductChanged` and `CommerceCollectionChanged` through the
  outbox, payload `{ Id, Commerce: { Kind, Id, Handle, Tags } }`; event type `Commerce`,
  left out of the back office's event list without a shop. A bundle hears them with
  `events.content`, as every event.
- **`crombolo commerce connect`**, on the Operations page of the CLI reference: the
  connector's optional `subscribeWebhooks(address, call)`, for `CROMBOLO_APPLICATION_URL`
  or `--url`. **Settings** are `commerceCache: { seconds, entries }` beside `commerce`,
  not inside the connector, and `CROMBOLO_COMMERCE_CACHE_SECONDS`.
- `tests/commerce-freshness.test.ts`, 13 tests, on both dialects: two nodes over one
  database, the tags and the ETag, the stale day and a product never read, drafts left
  out, the route (signature, repeat, locked, no shop), the events to a webhook and a
  bundle once, the event list with and without a shop, `connect`, and the cache alone.

