# 574 — An administrator sees how the shop is connected

**Epic:** V — Commerce · **Priority:** should · **Size:** M
**Depends on:** 566, 568

## Story

As an administrator, I want one place that says whether the shop is answering and which pages point at products that are gone, so that I find a broken connection or a missing product before a visitor does.

## Context

From the proposal [`commerce-shopify.md`](../../proposals/commerce-shopify.md).

- **Settings, Commerce:** whether the store answers; the API version and when it stops being
  supported; the webhooks subscribed and when one last arrived; the last failure and how
  many calls failed in the hour; and a button to subscribe the webhooks again.
- **Pages holding a reference that does not resolve,** each linking to the page.
- **"Used on":** a product's pages, from the references, so an editor sees what removing a
  product touches.

## Decisions

Settled 2026-12-14:

- **The card shows on every site,** the one part of commerce that does: with no shop named,
  the screen says the site sells nothing yet, and in one line how to name a shop in the
  site's configuration. Nothing else of commerce shows without one.
- **Failures and arrivals are kept in the database,** so the screen speaks for the whole
  site whichever server answers: failures counted per minute in `key_value`, batched in
  memory and written at most every few seconds, pruned after the hour; each webhook
  topic's last arrival in one row. No migration.
- **Pages whose products are gone are found when the screen opens,** the answer kept five
  minutes in `key_value` with the time it was made, and "Check again" to run it now.
- **The webhooks are asked of the shop:** an optional connector call `webhooks(call)`
  answers each topic and the address it is sent to, read when the screen opens and kept
  five minutes. A topic missing, or sent to another address, is said so. A connector
  without it shows the arrivals alone. Shopify's (569) answers from the Admin API's
  subscriptions, which leaves out webhooks declared in an app's own configuration: those
  show as missing, and `docs/commerce.md` says so.
- **"Used on" is on each picked row,** "Used on 3 pages" when other pages hold it, opening
  a list of them, each linking to its editor. One request for every row when the editor
  opens, scanning stored values as media's references do. Search results are unchanged.

## Plan

- **The connector:** optional `about(call)`, answering the platform's API `version` and the
  date it stops being supported, and optional `webhooks(call)`, answering `{ topic,
  address }[]`. The sample answers both; conformance checks each when present.
- **Health** (`packages/server/src/commerce-health.ts`): `boundedCommerce` reports each
  failure (call, when, a message in words) to a recorder that batches into per-minute
  `key_value` rows (`crombolo:commerce-failures:<minute>`) and the last failure; the
  webhook route stamps `crombolo:commerce-webhook:<topic>` on each delivery that verifies.
- **The references** (`packages/data`): every page in Shared whose current values hold a
  product or collection reference, from the properties whose data type is one of the two
  commerce editors, read as `ReferenceRepository` reads, on both dialects; asked of the shop
  with `items(refs)` in batches; a page is listed for each reference missing, `draft` or
  `unlisted`. "Used on" is the same scan for given references.
- **The Management API** (Settings section only): `GET /commerce/status` (named or not,
  answering, version and end of support, webhooks with their last arrival and whether each
  goes to this site, failures in the hour and the last one), `GET /commerce/references`
  (`?fresh=true` for Check again), `GET /commerce/used-on?ref=…` (also open to editors of
  the page asking, for the picker), `POST /commerce/webhooks/subscribe` (as `crombolo
  commerce connect` does, for `CROMBOLO_APPLICATION_URL`; refused in words without one).
- **The screen** (`Crombolo.Dashboard.Commerce`, Settings, under Health): the connection,
  the version with its end date (said plainly when it is within three months), each
  webhook, the hour's failures and the last, a button to subscribe again, the pages
  holding a reference that does not resolve, each linking to its page, and the products in
  use with their pages. Words name the shop ("Shopify"), never an API, token or status.
- **The picker:** "Used on n pages" on each picked row, with the list in a popover.
- **Tests:** `tests/commerce-health.test.ts` on both dialects: the failure counts across two
  nodes, the arrival stamps, the references found and kept, Check again, Used on, the
  subscribe button, the card's answer with no shop; one browser test of the screen.
- `docs/commerce.md`, "In the back office".

## Acceptance criteria

- [x] Settings, Commerce is offered to those with the Settings section; where no shop is named it says how to name one, and nothing else of commerce shows.
- [x] It shows the connection, the version and its end of support, each webhook with its last arrival, and the hour's failures.
- [x] It lists every page, in Shared, holding a product or collection that is gone, a draft or not offered.
- [x] A product's "Used on" lists the pages referencing it, in the picker and by product in the screen.
- [x] Its words name the shop, never an API, a token or a status code.
- [x] Tests cover what the screen is answered with on both dialects.

## Built

- **The connector:** `about()` (from 569) and `webhooks()`, both optional and bounded
  (`OPTIONAL_CALLS`). `webhooks()` answers `{ needed, subscribed }` rather than the planned
  list alone, so a topic the site needs and the shop does not send can be named. The sample
  answers both; Shopify's `webhooks()` reads the Admin API's subscriptions. Conformance
  checks each when present.
- **Failures:** `boundedCommerce(connector, { onFailure })` reports each failed or overrun
  call once, never one its caller cancelled. `CommerceFailureRecorder`
  (`packages/server/src/commerce-health.ts`) counts in memory and writes every five seconds
  to `crombolo:commerce-failures:<minute>:<node>`, each node its own row so two never
  write one; `commerceFailures` sums the hour and removes older minutes. Flushed when the
  jobs stop.
- **Arrivals:** the webhook route stamps `crombolo:commerce-webhook:<topic>` on each notice
  whose signature holds.
- **References:** `CommerceReferenceRepository` (`packages/data`) reads every page in
  Shared, out of the recycle bin, whose current values hold a commerce picker's value, and
  every block value naming a commerce editor, on both dialects. `commerceReferences` asks
  the shop with `items()` in hundreds and keeps the answer five minutes
  (`crombolo:commerce-kept:references`); `?fresh=true` asks now.
- **Routes** under `<backoffice>/crombolo/api/commerce/`: `status` (answered on every
  site; Settings section), `references`, `webhooks/subscribe` (Settings section), `used-on`
  (whoever edits pages). The server always knows a public address (it defaults to
  localhost), so subscribing is refused in words only for a shop set up by hand.
- **The screen:** `Crombolo.Dashboard.Commerce` in the main manifest, on every site, a
  card under Health; its words in `commerce-dashboard-words.js`. "Products in use" opens
  each item's pages.
- **The picker:** "Used on n other pages" on each picked row, the page being edited left
  out, opening a list of links.
- **Tests:** `tests/commerce-health.test.ts` on SQLite and Postgres; the Settings cards,
  the manifest list and the conformance count updated; `tests/browser/settings-dashboards`
  opens the screen and reads its no-shop words. **The browser test was not run locally.**

