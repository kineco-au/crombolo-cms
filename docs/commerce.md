# Commerce

A site that sells names its commerce platform in `crombolo.config.ts`, and Crombolo talks to
the platform through one small interface, the **connector**. The platform keeps the
catalogue, the prices, the stock, the cart and the checkout; Crombolo keeps references to
its products and the pages around them. A site that names no platform has nothing of
commerce, and runs as it always has.

This is the start of Epic V, from the proposal
[`commerce-shopify.md`](proposals/commerce-shopify.md). Story
[`565`](stories/05_completed/565-a-site-names-its-commerce-platform.md) is the connector and
the sample platform. Still to come: pickers (`566`), templates (`567`), freshness and
webhooks (`568`), Shopify (`569`), a page for every product (`570`), listings and search
(`571`), the cart (`572`) and customer accounts (`573`).

## Naming a platform

```ts
import { sampleCommerce } from '@crombolo/commerce-sample'
import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({
  commerce: sampleCommerce(),
})
```

`commerce` takes one connector: one store for a site. Something that is not a connector
is refused at boot, saying what it lacks (`commerceConnectorProblems`).

## Connectors

`CommerceConnector`, exported from `@crombolo/crombolo`, is what a platform answers:

| Call | For | Answers |
| --- | --- | --- |
| `search(query, { first, after, kinds })` | the picker | products and collections whose title matches, paged |
| `items(refs)` | the picker, showing what was picked | each item named, in the order asked |
| `products(refs)` | rendering | whole products, in the order asked |
| `collection(ref, { first, after, sort })` | rendering | the collection and a page of its products, or `null` |
| `find({ text, tags, collection, sort, first, after })` | listings and search | products matching, paged |
| `handles(kind, { first, after })` | addresses and the sitemap | every handle of one kind, paged |
| `verifyWebhook({ headers, body })` | keeping prices fresh | what changed, or `null` when the signature does not hold |

Every call but the webhook's takes a `context`: the page's `culture` and the visitor's
`country`, as prices and availability vary by market. Every call takes a `signal`.

A reference (`CommerceRef`) names a product or collection by the platform's `id`, its
`handle`, or both; the id wins when both are given, as a handle can be renamed. An item the
platform no longer has is left out of an answer rather than failing it.

`Product`, `Variant`, `Collection` and `Money` are Crombolo's own shapes, not a
platform's. Money is a decimal string and a currency (`{ amount: '19.95', currency:
'AUD' }`), never a float. `extra` holds fields of the platform's own that a site asks its
connector for by name.

The cart is added to the interface by `572`, and customer sign-in by `573`.

### Every call is bounded

Crombolo never calls a connector directly: `boundedCommerce` wraps it, and each call runs
with a signal that fires when the caller's does or when the connector's time runs out,
three seconds unless the connector names its own `timeoutMs`. The call settles by then
whether or not the connector honours the signal. One that throws, rejects or runs over is
a `CommerceError` naming the platform and the call ("Shopify: products took longer than
3000 ms"), never a hung request; what a page does with that error is `567`'s.

### The conformance checks

`commerceConnectorConformance` holds a connector to what the rest of Crombolo relies on:
search by title and kind, paging with cursors, order kept, missing items left out, an id
outranking a stale handle, a collection's products, finding by words and collection,
handles paged to the end, a cancelled signal honoured, and a forged webhook refused. It is
told what the connector's catalogue holds (a product, its collection and a word in several
titles) and answers a report, with no test framework, as the search providers' checks do
([search.md](search.md#providers)). Every connector in this repository passes it in
`tests/commerce.test.ts`; a connector written elsewhere runs it in its own tests.

## The sample connector

`@crombolo/commerce-sample` is a platform held in memory: twelve products in a Coffee and
a Kitchen collection, with sizes and colours, sale prices, and variants sold out. Its images
are plain squares carrying each product's name, so it needs nothing from the network.

- `markets`: prices by country, for trying markets out:
  `sampleCommerce({ markets: { NZ: { currency: 'NZD', rate: 1.1 } } })`.
- `webhookSecret`, and `signSampleWebhook(topic, body)` to sign a notice as the platform
  would.

The suite runs against it, so nothing needs a store's credentials. It is a package of its
own rather than part of `@crombolo/crombolo`, so a site installs it only to try commerce
out. The demo site names it once there is something to show (`567`), and a Shopify
development store in its place when that store's credentials are set (`569`).
