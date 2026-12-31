# Commerce

A site that sells names its commerce platform in `crombolo.config.ts`, and Crombolo talks to
the platform through one small interface, the **connector**. The platform keeps the
catalogue, the prices, the stock, the cart and the checkout; Crombolo keeps references to
its products and the pages around them. A site that names no platform has nothing of
commerce, and runs as it always has.

This is the start of Epic V, from the proposal
[`commerce-shopify.md`](proposals/commerce-shopify.md). Story
[`565`](stories/05_completed/565-a-site-names-its-commerce-platform.md) is the connector and
the sample platform; [`566`](stories/05_completed/566-an-editor-picks-products-and-collections.md)
the pickers; [`567`](stories/05_completed/567-a-template-reads-a-pages-products.md)
templates; [`568`](stories/05_completed/568-prices-and-stock-are-never-long-out-of-date.md)
freshness and webhooks; [`572`](stories/05_completed/572-a-visitor-fills-a-cart-and-checks-out.md)
the cart; [`569`](stories/05_completed/569-shopify-as-the-first-platform.md) Shopify;
[`574`](stories/05_completed/574-an-administrator-sees-how-the-shop-is-connected.md) the back office;
[`570`](stories/05_completed/570-every-product-has-a-page.md) a page for every product;
[`571`](stories/05_completed/571-visitors-browse-and-search-the-shop.md) listings and search;
[`573`](stories/05_completed/573-a-customer-signs-in-with-their-shop-account.md) customer accounts;
and [`576`](stories/05_completed/576-the-shop-is-documented-and-in-the-demo.md) the cart for a
front end built apart, and the shop in the Harbourstone demos, the worked example
([Harbourstone's shop](#harbourstones-shop)). Story `738` is
[the checkout off the live site](#checking-out-off-the-live-site). [`578`](stories/05_completed/578-harbourstone-sells-from-a-real-shopify-store.md),
in progress, stocks a shop from a catalogue file ([Stocking the shop](#stocking-the-shop))
and runs the demos against a real Shopify store.

What it does not do: subscriptions, business price lists, a store per region, and point of
sale are the platform's, and Crombolo has nothing of them.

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

Commerce is an optional extra. With no connector named, nothing of it shows: no picker,
page type, menu item or screen, except Settings, Commerce, which says how to name one
([In the back office](#in-the-back-office)).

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
| `createCart(lines)`, `cart(id)` | the cart | a cart; `cart` answers `null` for one the platform no longer has |
| `addLines`, `updateLines`, `removeLines`, `applyDiscountCodes` | the cart | the cart changed, or `null` when it is gone |
| `subscribeWebhooks(address)`, optional | `crombolo commerce connect` | the topics subscribed |
| `about()`, optional | the version check at start, and Settings, Commerce | the API version asked for, the one served, and its last supported day |
| `webhooks()`, optional | Settings, Commerce | the topics the site needs, and each one the platform sends with where it goes |
| `bySkus(skus)`, optional | `crombolo commerce match` | for each SKU, the products holding it, drafts included |
| `stock(catalogue, options)`, optional | `crombolo commerce stock` | each collection and product created, updated or unchanged, each variant's stock, and the store written to (`shop`) or that it was held in memory (`inMemory`) ([Stocking the shop](#stocking-the-shop)) |

A connector may also name `imageOrigins`, the addresses its images are served from: the back
office shows images from nowhere it was not told of
([Content security policy](backoffice-hosting.md#content-security-policy)); and `store`, the
store it sells from by its address (Shopify's `my-shop.myshopify.com`), which `crombolo
commerce show` names.

Every call but the webhook's takes a `context`: the page's `culture` and the visitor's
`country`, as prices and availability vary by market. Every call takes a `signal`.

A reference (`CommerceRef`) names a product or collection by the platform's `id`, its
`handle`, or both; the id wins when both are given, as a handle can be renamed. An item the
platform no longer has is left out of an answer rather than failing it. A webhook's notice
naming a kind but neither id nor handle stands for every item of that kind, for a platform
that cannot say which one changed.

`Product`, `Variant`, `Collection` and `Money` are Crombolo's own shapes, not a
platform's. Money is a decimal string and a currency (`{ amount: '19.95', currency:
'AUD' }`), never a float. `extra` holds fields of the platform's own that a site asks its
connector for by name.

A picker's item carries a `status`: `active`, `draft` (not yet published by the shop) or
`unlisted` (published, but not on this site's storefront), and a product its lowest
`price`. A connector whose platform throttles it throws `commerceBusy(platform, call,
retryAfterMs)`, a `CommerceError` with `busy`, so a caller can say so and ask again.

A cart call made for a visitor carries their address as `buyerIp`, for a platform that
limits carts by buyer. Customer sign-in is added by `573`.

### Every call is bounded

Crombolo never calls a connector directly: `boundedCommerce` wraps it, and each call runs
with a signal that fires when the caller's does or when the connector's time runs out,
three seconds unless the connector names its own `timeoutMs`. `subscribeWebhooks`, which no
page waits for, has thirty seconds; `stock`, which writes a whole catalogue, has no time limit but the caller's signal. The call settles by then
whether or not the connector honours the signal. One that throws, rejects or runs over is
a `CommerceError` naming the platform and the call ("Shopify: products took longer than
3000 ms"), never a hung request; a page leaves out what it could not read, and is not
kept ([In a template](#in-a-template)).

### The conformance checks

`commerceConnectorConformance` holds a connector to what the rest of Crombolo relies on:
search by title and kind, paging with cursors, order kept, missing items left out, an id
outranking a stale handle, a collection's products, finding by words and collection,
handles paged to the end, a cancelled signal honoured, a forged webhook refused, and,
given a variant to buy and a discount code, a cart made, read, added to, changed and
emptied, a missing cart answered `null`, and a wrong code kept but marked. It is
told what the connector's catalogue holds (a product, its collection and a word in several
titles) and answers a report, with no test framework, as the search providers' checks do
([search.md](search.md#providers)). Every connector in this repository passes it in
`tests/commerce.test.ts`, and Shopify in `tests/shopify.test.ts`; a connector written
elsewhere runs it in its own tests.

## In a template

A product picker's value is the products it names, and a collection picker's the
collection with a page of its products, typed from the type's file as every value is:

```tsx
import type { PageProps } from '@crombolo/crombolo'
import Price from '../shared/Price.tsx'
import type { shopPage } from './shopPage.type.ts'

export default async function ShopPage({ model }: PageProps<typeof shopPage>) {
  const products = (await model.value('featured')) ?? []
  const shelf = await model.value('shelf')
  return (
    <main>
      {products.map((p) => <p>{p.title} <Price product={p} /></p>)}
      {shelf?.products.items.map((p) => <p>{p.title}</p>)}
    </main>
  )
}
```

- **One call a page:** before a page is drawn, every product its values and its blocks
  name, at any depth, is asked of the shop in one call, and each `value()` answers from
  it. A collection is one call of its own. Both go through the product cache
  ([Freshness](#freshness)), so purge tags and the stale day hold.
- **Left out:** a product that is a draft, not on the storefront, or gone, and the page
  still renders. A shop that does not answer leaves them all out and the page is not kept.
- **References:** `model.references('featured')` (and a block's
  `content.references(...)`) is what was stored, `ProductReference[]` or
  `CollectionReference | null`, without asking the shop. `site().commerce` reads
  references from anywhere else.
- **The shop's markup:** `descriptionHtml`, the description as the shop formats it, has
  been through `sanitiseHtml` before a template sees it; `description` is plain text.
- **The Delivery API** answers a product or collection property as its references, and
  as the products and collection where `expand` names it
  (`?expand=properties[featured]`); an answer holding the shop's is never kept, as
  prices change without a publish. `crombolo generate --delivery` types it as
  `ApiProducts` and `ApiCollection`, either form.
- **`<Price>` and `<ProductJsonLd>`** are written by `crombolo commerce add` with the
  cart's parts: the price in the page's culture, with "From" and the price it was on
  sale; and schema.org's Product with an offer per variant, for the page's head beside
  `<SeoHead>`.

### Listings and search

Story 571. `site().commerce.listing(collection)` is a collection's page of products with
the filters the shop offers for it, each value counted, and `search(words?)` the same for
the shop's own search, its words the address's `q` when none are given:

```tsx
import { site } from '@crombolo/crombolo/server'
import Pager from '../shared/Pager.tsx'
import ProductFilters from '../shared/ProductFilters.tsx'

export default async function CoffeePage() {
  const listing = await site().commerce.listing('coffee', { first: 24 })
  if (!listing) return null
  return (
    <main>
      <ProductFilters listing={listing} />
      {listing.products.map((p) => <p>{p.title}</p>)}
      <Pager listing={listing} />
    </main>
  )
}
```

- **The filters are the shop's:** availability, options, tags, price, and any the merchant
  sets up (on Shopify, in Search & Discovery), with no code. Each has a short `name` and
  values made for an address; a range is chosen as `min-max`, either end left out.
- **The address:** `?size=1-kg&size=250-g&price=10-50&sort=price-ascending&after=…`.
  `sort`, `after` and `q` are Crombolo's; a shop's filter named one of those, or `page`,
  is chosen by `filter-<name>`. `listing.href(change)` is the address with one change made:
  a value toggled (`{ filter, value }`), a range set, `{ sort }`, `{ after: listing.next }`
  for the next page, or `{ clear: true }`. Any change but a page's starts again at the
  first page; parameters that are not the listing's are kept.
- **Caching:** a page whose address chooses nothing is kept as any page, carrying the
  collection's and its products' purge tags, so the collection's notice refreshes it. One
  whose address chooses a filter, a sort or a page is the visitor's and never kept; its
  answer still comes from the product cache. Only the first listing on a page reads the
  address; another shows its first page.
- **Search** is the shop's own, with the same filters. Site search does not index
  products: its index holds published pages, so a results page lists the two apart, and a
  product with a page of its own ([A page for every product](#a-page-for-every-product)) is
  found as any page is.
- **`<ProductFilters>`** (a plain GET form, each value with its count, a price range and
  the sort, sent on a change when JavaScript runs) and **`<Pager>`** are written by
  `crombolo commerce add`.
- **Connectors:** `collection()` and `find()` take `filters` (a `CommerceChoice`) and
  answer `filters` (`CommerceFilter[]`) on the page; a connector offering none leaves them
  out, and a name or value it does not know is ignored, never refused. Shopify reads a
  choice back into its own inputs from the listing's filters as last answered unfiltered,
  kept five minutes, so a filtered read costs one call; its search sorts only by relevance
  and price, so words with another sort are matched as before, without filters.
- **The Delivery API:** `commerce/listing` and `commerce/search`
  ([delivery-api.md](delivery-api.md#the-shops-listings)).

### Markets

Prices differ by country, and a page kept by a CDN is one answer for everyone, so the
country comes from the address: a culture's region is its country (`es-ES` is Spain),
and a culture without one takes what `commerceMarkets` maps it to, or the shop's
default. A page that does not vary by language is in the site's default language's.

```ts
export default defineConfig({
  commerce: sampleCommerce(),
  commerceMarkets: { en: 'AU' },
})
```

No visitor is sent elsewhere by where they are. A site that wants to suggest a
visitor's own address shows a link to it in a deferred part
([rendering.md](rendering.md#deferred-parts)), which can read the visitor's country from a header the
CDN adds, while the page itself stays the same for everyone.

## Pickers

Two data types, drawn by the back office for whichever connector the site names, and
offered only when it names one:

```ts
// components/data-types/featured.type.ts
export const featured = dataType({
  name: 'Featured products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
  config: { min: 1, max: 4, collection: 'coffee' }, // all optional; max 0 for no limit
})

// components/data-types/shelf.type.ts
export const shelf = dataType({
  name: 'Shelf',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
  config: { sort: ['newest'], pageSize: 24 },
})
```

- **A page stores references only,** never a title or a price: `{ handle, id }[]` for
  products, `{ handle, id, sort?, pageSize? } | null` for a collection, holding the order
  and page size only where the page changed them from the data type's. A reference is found
  by id in this store, and by handle where the id is unknown here, so content moved between
  a production store and a development store's staging site needs nothing rewritten.
- **The picker** searches the shop as the editor types, shows each product's image, title,
  price and status ("Draft", "Not on this storefront"), keeps the editor's order, and holds
  the data type's fewest and most. A product the shop no longer has is shown as "Missing".
  A busy shop: "The shop is busy. Trying again…", asked again when it says, with nothing
  picked lost.
- **Validation:** fewest and most, a product picked twice, a collection's order and page
  size (1 to 250). A product that has gone never refuses a publish.
- **In a template** the value is the products the references name, and `references()`
  the references as stored ([In a template](#in-a-template)); the Delivery API gives them
  as stored unless `expand` names the property.
- **In content files,** a handle or a list of handles is enough: `featured: ['ceramic-mug']`.
- **The API** the pickers call, for a signed-in user with Pages: `GET
  <backoffice>/crombolo/api/commerce/search?q&kind&collection&after` and `POST
  …/commerce/items`; a busy shop is a `503` with `Retry-After`, another failure a `502`.
- A site whose data types use the pickers with no connector named says so in its log as it
  starts; the editor shows nothing for them.

## Freshness

What a page reads from the shop is kept by each node, so a busy page does not ask the
shop on every visit, and a price change still shows within moments.

```tsx
import { site } from '@crombolo/crombolo/server'

export default async function ShopPage({ model }) {
  const products = await model.value('featured')
  const more = await site().commerce.products(model.references('related'))
  // …
}
```

- **A minute fresh:** an answer is used for `commerceCache.seconds` (60;
  `CROMBOLO_COMMERCE_CACHE_SECONDS`), by the call, the references and the culture, then
  the shop is asked again. Reads at once share one call. Each node keeps at most
  `commerceCache.entries` (10,000) answers, the least read dropped first.
- **A webhook drops it at once,** on every node: the shop posts to
  `/crombolo/commerce/webhooks`, the connector checks the signature over the raw body (a
  wrong one is `401`), and each node is told through a `commerce` cache instruction, which
  moves no content checkpoint, so no page snapshot is rebuilt. A notice says "look again",
  never what changed, so order cannot matter; the same delivery within a day is answered
  and ignored. A locked site takes webhooks too: they change caches, not content.
  So does a site open only to its users (`siteAccess: 'users'`, story 580): the notice
  carries its own signature, so a `POST` there needs no session. A `GET`, a site with no
  shop, and a workspace's address stay closed.
- **And again half a minute later** (story 578): for up to 20 seconds after a change Shopify answers
  some calls with the old product, so what is read on the notice may be old. Each notice waits in
  the event queue for a second look, 30 seconds on (`COMMERCE_LOOK_AGAIN_MS`) and run at the
  jobs' next tick, within 15 more. Every node drops the item again, and the event is raised again.
- **A stale answer beats none:** when the shop fails or is slow, an answer up to a day old
  is used, and the page is `no-store`. With nothing kept, the product is left out, and the
  page is `no-store` too. A node restarted during an outage keeps nothing.
- **Left out:** a draft, a product not on this storefront, and one the shop no longer has.
- **Behind a CDN:** a page that read the shop lists `commerce-product:<id>` and
  `commerce-collection:<id>` among its purge tags, and its ETag is over its body whatever
  `validator` says, since it changes without a publish.
- **Events:** `Crombolo.CommerceProductChanged` and `Crombolo.CommerceCollectionChanged`,
  to webhooks and bundles, twice per notice (at once, and at the second look), with `{ Id, Commerce: { Kind, Id, Handle, Tags
  } }`: `Tags` are the purge tags to purge ([`webhooks.md`](webhooks.md)). A notice naming
  only a handle carries the tag when this node has read the item. They are offered only on
  a site that names a shop.
- **Subscribing:** `crombolo commerce connect` asks the shop to send its notices to
  `CROMBOLO_APPLICATION_URL` (or `--url`), for a connector with `subscribeWebhooks`;
  another is subscribed by hand. A site on a developer's machine relies on the minute.

## A page for every product

Story 570. A **Product catalogue** (`productCatalogue`), a page type Crombolo ships and
offers only on a site that names a shop, goes at the root or under any page, with any page
beneath it. Every address beneath it that no page answers is a product's, by its handle:

- **Its templates are the site's:** `components/content-types/productCatalogue.tsx` for the
  page itself, and `components/content-types/productCatalogue/product.tsx` for each product,
  given the catalogue as `model` and the product as `product`. A handle the shop does not
  offer, or no longer answers, is the not-found page. Public access is the catalogue's.
- **The handles are kept** in `commerce_handle`, ids and handles only: read whole at start
  when it is empty and once a day, and again for each product a notice names. A product
  the storefront stops offering loses its address.
- **A page of its own:** a product picker whose data type has "Page takes its product's
  address" on (`config: { ownsAddress: true }`), holding one product, makes a page beneath
  a catalogue answer at that product's handle, whatever its name, with its own template.
- **One address a product:** `await site().commerce.productUrl(product)` is its handle beneath
  the first published catalogue in tree order, in the page's language; another catalogue
  renders the product too, with that as its canonical address.
- **The sitemap** becomes an index once a catalogue is published: `/sitemap-pages.xml`, as
  `/sitemap.xml` was, and `/sitemap-products-<n>.xml`, ten thousand products a file, each in
  the catalogue's other languages, read from the index a page at a time.
- **Renames:** a product whose handle changes is redirected from its old address beneath
  each catalogue; a catalogue renamed or moved records one rule for every address beneath it.

## Customers

Story 573. A customer signs in with their account at the shop, and is a member of the
site: members-only pages, groups and segments work for customers as for anyone.

```ts
export default defineConfig({
  commerce: shopify({ …, customerAccount: { shopId, clientId } }),
  memberIdentityProviders: [shopCustomers()],
})
```

- **The member** holds a name and e-mail only. A first sign-in makes one, or links one by
  verified e-mail where `shopCustomers({ linkByEmail: true })` says so.
- **The shop's tokens** are kept on the server, one row a sign-in on one device, in
  `commerce_customer_sign_in`, each sealed with `CROMBOLO_SECRET_KEY`; the member's ticket
  names its row. Never sent to the browser. Refreshed when within a minute of running
  out; a refused refresh, or a token that no longer opens because the key changed, ends
  the shop's part, and the visitor stays signed in to the site with no orders shown.
  Deleted at sign-out, when the member's stamp changes, and hourly once older than the
  member session.
- **The cart:** at sign-in, a cart already in the cookie is made the customer's, its lines
  kept, and a cart made while signed in is theirs.
- **`await site().commerce.customer()`** is the customer's name, e-mail, orders and
  addresses, read from the shop each time and never kept; null for anyone else. Reading
  it makes the page the visitor's own. `crombolo commerce add` writes `<Account>`,
  `<Orders>` and `<Addresses>`.
- **Signing out** of the site ends the shop's session too where the shop offers it
  (Shopify does). It takes the sign-in's ID token, kept with the others; a sign-in from before
  0.102.0 has none, and ends on the site alone.
- **Connectors:** `customerSignIn` is optional: `provider()` (issuer, client, scopes),
  `customer(token)` and `identifyCart(cartId, token)`. The conformance suite checks it given
  a customer's token. Shopify's is the Customer Account API, with `customerAccount` set; the
  sample's reads who a token is for from its claims, given `customers: { issuer, clientId }`.

## The cart

The cart is the platform's: Crombolo holds only its id, in one cookie, and asks the
platform for the rest each time, never caching it. The checkout is the platform's too: on the
live site the cart's `checkoutUrl` sends the visitor there, and anywhere else to
[Crombolo's own](#checking-out-off-the-live-site).

- **The cookie:** `__Host-crombolo-cart`, HttpOnly, Secure, SameSite=Lax, for thirty days.
  Without `secureCookies` (a developer's machine over http) it is `crombolo-cart`, not
  Secure. A cart the platform has forgotten (paid for, or expired) is dropped, and the next
  add starts another.
- **`cart(context?)`,** from `@crombolo/crombolo/server`: `read()`, `count()`, and in an
  action, given its `context`, `add`, `update`, `remove` and `discount`. A change answers
  `{ ok, cart }`, or `{ ok: false, status, message }`: 403 for a post from another site
  (its `Origin` or `Sec-Fetch-Site` says so; the cart is changed by anyone who has the
  cookie, signed in or not, so it checks this itself), 503 with "The shop is not answering.
  Try again in a moment." when the platform fails. Reading it on a page makes the page
  private.
- **The Cart page type:** a built-in `commerceCart`, made and offered (at the root and
  under any page) only on a site that names a shop. An editor places and names it. Its page
  is always `private, no-store`. `site().commerce.cartPath()` answers the first published
  one's address in the page's language. A site that later drops its shop keeps the type,
  unused.
- **`crombolo commerce add`** writes the parts into the site, the site's to change:
  `components/actions/cart.ts`, `<AddToCart>`, `<Cart>`, `<CartLink>`, `<Price>`, `<ProductJsonLd>`
  and the Cart page's template,
  with their browser parts as plain modules (`components/client/`), or as React `'use
  client'` components with `--react`. Run again, it refreshes a file it wrote that has not
  been changed, and names, and leaves, one that has (`.crombolo/commerce-files.json` holds
  what it wrote). The cart's actions answer as `cart.add` and the rest as soon as the file is
  there, as any module under `components/actions/` does (story 644).
- **Every part works without JavaScript:** each is a form posting to an action and coming
  back. With it, `<AddToCart>` adds without leaving the page and says "Added", and
  `<CartLink>` asks for its count after the page has loaded, so neither makes a product
  page private. They tell each other through a `crombolo:cart` event on `document`.
- Browser code imports actions' types, and `reviveActions`, from
  `@crombolo/crombolo/client`, the one part of the package besides React's mount it may.
- **A front end built apart** (Next.js, a single-page app) has the same cart through the
  Delivery API, `commerce/cart` ([`delivery-api.md`](delivery-api.md#the-shops-cart)): the app
  keeps the cart's id in a cookie of its own, and the site keeps nothing (story 576).

## Checking out off the live site

On a workspace's site, in its preview and in Main's preview, an editor's or a preview link's,
checking out makes a **temporary
order** instead of reaching the shop's checkout, so buying can be tried without paying (story
738). Nothing is paid, no stock moves, and the shop is not told: it is asked for the cart, and
nothing else.

- **Every cart given there** has Crombolo's own address as its `checkoutUrl`,
  `/crombolo/scratch/checkout?cart=<id>` on the address the visitor is on, with the page's culture
  where it has one: `cart()` on a page and in an action, the cart an action answers an island, and
  the Delivery API's `commerce/cart`. A template changes nothing for it. The live site's is the
  shop's, and there is nothing at Crombolo's address there.
- **Following it** makes the order and goes to it, at `/crombolo/scratch/orders/<id>`. A cart
  makes one order however often its link is followed, until what it holds changes; a reload shows
  the same one. A browser reading ahead (`Sec-Purpose: prefetch`), or a script fetching the
  address, makes none and is answered 503, as is any method but GET (405).
- **The cart is emptied** as a placed order leaves it: its cookie goes, and the shop's own cart is
  left to expire. An empty cart, or one the shop has forgotten, goes to the Cart page.
- **An item sold out since it was added refuses the checkout** (409): the page names it, no order
  is made, and the cart is kept.
- **The order is a record of the visit's scratch store**
  ([actions](actions.md#a-whole-action-and-its-scratch-store)), of kind `order`: listed on the
  card as "Place an order", on the workspace's *Temporary records* tab under *Orders* and by
  `crombolo workspace records <name> --kind order`. Its page is its visit's alone, a 404 to
  another visit, another workspace and the live site, and goes with the visit.

### From an app

Someone previewing a shop in an app of its own (Next's Draft Mode, a single-page app) is previewing
there, not on Crombolo's host, where the order's page is. So the `checkoutUrl` the Delivery API
gives a `Preview: true` request, or one with a workspace's link in its header, carries a **pass**
(story 756), and the app does nothing but link to it:

- **What it is.** `&pass=<token>`, signed with a key of its own derived from the preview key, naming
  the cart, the workspace if the app is previewing one, and a single-use id
  (`packages/server/src/order-pass.ts`). It lasts 10 minutes; every read of the cart gives a new one.
- **What it opens.** Following it makes the cart's order and goes to it, on a closed site too. It
  leaves a cookie, `crombolo_order_visit`, sent to `/crombolo/scratch/` alone, which names a visit
  of its own: that browser sees the orders it made, on a reload as well, until the visit's hour is
  over or its workspace is published or discarded. It is no preview of the site: every other page is the live
  site's, no draft is shown, and what it does there is performed.
- **Used once.** The order it makes uses it (`single_use_token`). A browser reading ahead, an item
  sold out and a shop that is down do not. Followed again in the same browser it goes to the order
  it made. Changed, run out, used, for another cart, or on another workspace's address or Main's
  when it is a workspace's, it is answered 404: "This checkout link has run out. Check out again
  from the shop."
- **"Back to the shop"** goes to the app: the scheme and host of its preview address
  (`deliveryApi.preview.url`, or `urls.commerceCart`, else another type's). With none set it is
  the site's shop, and is left out where the site is closed or it is a workspace's order.
- **The app's cart stays full,** as the app keeps its id itself.
- **The page** is the site's template on an open site, for Main. On a closed site, and for a
  workspace's order, it is Crombolo's plain page: a layout's styles, scripts and links are not open
  to that browser.
- **On no list.** Nobody is signed in, so it is on no one's *Temporary records* tab.

### The order's template

The page is drawn by `components/content-types/commerceCart/temporaryOrder.tsx`, beside the Cart's
template, where the site has one, and as Crombolo's own plain page where it has none, or where it
fails. `crombolo components new commerceCart/temporaryOrder` writes one to start from, with
Crombolo's words. Its `model` is the first published Cart page, else the home page, so the site's
layout works as on any page; its `order` is a `TemporaryOrder`:

```tsx
import type { PageProps } from '@crombolo/crombolo'
import { Layout } from '../../shared/layout.tsx'

export default function TemporaryOrder({ model, nav, order }: PageProps) {
  if (!order) return null
  return (
    <Layout model={model} nav={nav}>
      <h1>Order not placed</h1>
      {order.soldOut.map((item) => (
        <p>{item} is sold out. Take it out of your cart to check out.</p>
      ))}
      …
    </Layout>
  )
}
```

| `order` | |
|---|---|
| `id` | the end of its address; `null` where the checkout was refused |
| `soldOut` | the titles of the items sold out, for a refused checkout; empty for an order |
| `lines` | each `title` (the product's, with its variant's), `quantity`, `price` for the line, and the cart's `product` and `variant` |
| `quantity`, `subtotal`, `total` | as the cart gives them |
| `discount` | `codes`, those that applied, and `amount`, what they took off; `null` for no discount |
| `shopUrl` | the way back: the first Product catalogue, else the home page; the Cart page for a refused checkout; [the app](#from-an-app) for an app's |

**What a code took off.** A cart says which codes applied and its two totals, never what each
code took, so `discount` is every code and the one difference between subtotal and total.
`amount` is `null` where they are the same, as when Shopify takes a product's discount off its
line and the subtotal both. Tax and shipping are the shop's checkout's, so they are not in it.

**A front end built apart** keeps the cart's id itself, so the site cannot empty its cart: checked
out again unchanged, it shows the same order. Its visitor sees the order where their browser is
let into the workspace's site, or is in the preview, at Crombolo's address; anywhere else the
address is a 404. The shop's checkout is reached from neither.

## Privacy

- **Before the checkout,** the platform sees the cart's calls, made from the server: the
  lines, the discount codes, the request's language and market, and, where the platform
  takes it (Shopify's buyer IP), the visitor's address, for its own fraud checks. It sees
  no page views: Crombolo sends the platform's storefront analytics nothing.
- **At and after the checkout,** the visitor is the platform's: what they enter there, and
  the order, are kept by it, under its terms. Crombolo learns nothing of the order.
- **The one cookie** Crombolo sets for the shop is the cart's id (`__Host-crombolo-cart`),
  HttpOnly, for thirty days. A customer signed in through the shop ([Customers](#customers))
  has the shop's tokens kept sealed on the server, never in the browser.
- **Nothing of a customer is stored** but the member's name and e-mail; their orders and
  addresses are read from the shop each time.

## When the shop is down

Each call is bounded ([Every call is bounded](#every-call-is-bounded)). A page leaves out
what it could not read and is not kept; the cart says "The shop is not answering. Try again
in a moment." and keeps its id; the product cache answers what it holds
([Freshness](#freshness)).

## Harbourstone's shop

The three Harbourstone demos (`demo/harbourstone`, `-next` and `-spa`) sell their bottlings
(story 576), the worked example of all of this. Choosing one is the opt-in: `demo/crombolo`
and the starter have no commerce.

- **The shop:** `shop.ts` names a Shopify store when `SHOPIFY_STORE`,
  `SHOPIFY_STOREFRONT_TOKEN`, `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` are set,
  and otherwise the sample, given Harbourstone's catalogue: twelve bottlings, a tasting set
  and a glass, in Single malts and Gifts. A store selling the same handles works unchanged.
  `crombolo commerce set --store <name> --storefront-token <token> --client-id <id>
  --client-secret <secret>` (story 641) writes the four into the site's `.env`, replacing
  them if there and keeping every other line; `--stdin` reads the token and the secret, one
  per line, to keep them out of the shell's history. They are the Shopify connector's
  settings, read by a site's own config as Harbourstone's `shop.ts` does, so the command is
  Shopify's alone, and it writes the local `.env`: a hosted site's settings are its host's.
  `crombolo commerce show` then says the site sells from the store, and whether it answers.
- **Each bottling's page** holds its product in a picker, so it shows its price and Add to
  cart. The bottlings stay under Bottlings, so their pages are not the catalogue's: a page
  takes its product's address only directly beneath a catalogue
  ([A page for every product](#a-page-for-every-product)).
- **The Shop** is a Product catalogue: the single malts with the shop's filters and sort,
  each linking to its bottling's page, then the gifts, which have pages beneath it.
- **Search** lists the shop's products apart from the site's pages. **The Cart** is the
  header's link, with its count.
- **Customer accounts** (`demo/harbourstone`, story 578) come with `SHOPIFY_SHOP_ID` and
  `SHOPIFY_CUSTOMER_CLIENT_ID`, with `SHOPIFY_CUSTOMER_CLIENT_SECRET` for a confidential client.
  The site then needs `CROMBOLO_SECRET_KEY`, and its menu links the Account page. Without them the
  page is not linked, and offers no sign-in.
- **`catalogue.ts`** is what it sells, the same file in each demo: the sample sells it,
  and `crombolo commerce stock catalogue.ts` writes it into a store, with the photographs
  of the four bottlings that have one.
- **`demo/harbourstone`** draws all of it in templates, with the parts
  `crombolo commerce add` writes. **`-next`** reads it through the Delivery API and changes
  the cart in server actions, keeping its id in its own cookie. **`-spa`** does the same in
  the browser.

## Stocking the shop

Story 578. A catalogue file is a module whose default export is `defineCatalogue(...)`,
from `@crombolo/crombolo`: collections, and products in them, each matched by its handle
and each variant by its SKU.

```ts
import { defineCatalogue } from '@crombolo/crombolo'

export default defineCatalogue({
  collections: [{ handle: 'single-malts', title: 'Single malts', description: '' }],
  products: [
    {
      handle: 'haar',
      title: 'Haar',
      description: 'Ten years, peated at 12 ppm.',
      collection: 'single-malts',
      tags: ['peated'],
      image: 'content/media/bottle-haar.jpg', // a path beside the file, or an https address
      option: 'Size', // what the variants differ by; left out for one variant
      variants: [
        { title: '700 ml', sku: 'HAAR-700', price: 89, stock: 24 },
        { title: '200 ml', sku: 'HAAR-200', price: 34, compareAt: 38 },
      ],
    },
  ],
})
```

```sh
crombolo commerce stock catalogue.ts --dry-run
crombolo commerce stock catalogue.ts
```

- **What it writes:** a collection or product the shop does not have is added; one that
  differs in title, description, tags, status, variants, prices, collection or image is
  updated; one that agrees is left alone, so a second run changes nothing. Nothing the file
  does not name is changed or removed: the report counts those.
- **Stock** is set from the file when a variant is added. One the shop already has keeps
  its stock, as orders move it, and the report says where the file's differs;
  `--reset-stock` sets every variant's stock to the file's. A variant with no `stock` is
  not counted by the shop.
- **Images** from a path are uploaded once; one already on the product, by its file name,
  is not sent again. An `https` address is fetched by the shop itself.
- **A catalogue with mistakes** (a handle not in lower-case words, a SKU used twice, a
  product in a collection not in the file, several variants with no `option`) is refused
  before anything is written, each mistake named by its product.
- **The platform's own:** the command calls the connector's optional `stock()`; a platform
  without it is refused. The report's first line names the store written to. The sample
  connector writes into its memory, for trying a catalogue out, and says nothing is kept; it sells a catalogue file given as `catalogue`. A store brought from
  elsewhere writes its products into a catalogue file, and `crombolo commerce match` then
  points its pages at them ([Coming from Umbraco Commerce](#coming-from-umbraco-commerce)).

## Shopify

`@crombolo/shopify` is a connector over Shopify's Storefront and Admin APIs.

```ts
import { defineConfig } from '@crombolo/crombolo'
import { shopify } from '@crombolo/shopify'

export default defineConfig({
  commerce: shopify({
    store: 'my-shop', // or my-shop.myshopify.com
    storefrontToken: process.env.SHOPIFY_STOREFRONT_TOKEN ?? '',
    app: {
      clientId: process.env.SHOPIFY_CLIENT_ID ?? '',
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET ?? '',
    },
    publication: 'gid://shopify/Publication/123456789', // optional
    metafields: ['custom.material'], // optional
  }),
})
```

A token or the app's secret not set no longer stops the site starting (story 602): every call
is refused until it is, and Settings marks the Commerce card, "Commerce needs an access token",
as `crombolo status` says too. `store` not set still stops it.

### Setting a store up

1. **The Headless channel** (Shopify's app of that name) gives the **private Storefront
   token**. Publish the products the site sells to it. The token stays on the server: it is
   sent from Crombolo's calls only, never to a browser.
2. **An app** made in Shopify's Dev Dashboard, in the same organisation as the store, with
   the scopes `read_products`, `read_inventory` and `read_publications`, and installed on the
   store. Its **client ID** and **client secret** are `app`
   ([The app's tokens](#the-apps-tokens)). Shopify signs the app's webhooks with the secret.
3. **`publication`,** optional: the Headless channel's publication id. With it, the picker
   marks a product not published there as not on the storefront.
4. **`crombolo commerce connect`** subscribes the site to `products/update`,
   `products/delete`, `collections/update`, `collections/delete` and
   `inventory_levels/update`.
5. **Stocking it** from a catalogue file (story 578) takes a second app, with the scopes
   `write_products`, `write_inventory` and `write_publications`. It is given to
   `crombolo commerce stock` as `SHOPIFY_WRITE_CLIENT_ID` and `SHOPIFY_WRITE_CLIENT_SECRET`
   (or `--client-id` and `--client-secret`), never to the site: the site's own app only
   reads. An older app's permanent token is `SHOPIFY_ADMIN_WRITE_TOKEN` or `--token`
   instead. The command checks the scopes before writing,
   writes each product with `productSet`, publishes what it adds to the Headless channel
   (`publication`, or the channel named Headless), stocks a new variant at the store's
   first location, uploads images through staged uploads, and waits out throttling.
   A new variant's stock is written with the variant, so a run that stops partway can be run
   again.

### The app's tokens

Since 2026 an app made for a store has no permanent Admin API token. The connector asks
Shopify for one with the app's client ID and secret (the client credentials grant), and:

- keeps it in memory only, and asks again ten minutes before it runs out, after 24 hours;
- asks once for all the calls waiting, however many there are;
- asks again, once, if the store refuses a token before then, as it does when the app is
  installed again.

An app not installed on the store, or in another organisation, is refused by Shopify, and the
error says which.

**An app made in the store's own admin before then** keeps its permanent token, given as
`adminToken` in place of `app`, with the app's API secret as `webhookSecret`.

### What it reads where

- **Pages, collections and the cart** come from the Storefront API, in the page's market
  and language (`@inContext`). The Storefront API answers only with what is published to
  the Headless channel.
- **The picker** searches the Admin API, which sees drafts and products not on the
  storefront, so an editor can pick one before it goes on sale; the picker marks it.
- **A product's id is Shopify's** (`gid://shopify/Product/…`). A reference whose id this
  store does not know, as a page brought from another store holds, is found by its handle.
- **Metafields** named in `metafields` (`namespace.key`) land in `extra` under that name,
  parsed where Shopify stores JSON.
- **The visitor's address** goes with a call made for one visitor, the cart's, as
  `Shopify-Storefront-Buyer-IP`, as Shopify asks of a server calling for many visitors.
  Calls for the shared product cache go without it.
- **Throttling:** a throttled call is `busy`, for as long as Shopify's cost and restore
  rate say, or its `Retry-After`; the picker says the shop is busy.
- **A stock change** names an inventory item, not a product: the connector asks the Admin
  API which product it belongs to, and only that product is dropped. If it cannot tell,
  every product is.

### The API version

Shopify releases an API version a quarter and serves each for at least a year.
`apiVersion` is the release of this package's pinned version (`SHOPIFY_API_VERSION`)
unless the site names its own. At start the server asks once: a version Shopify no longer
serves answers with a newer one, and the log says so. Each Crombolo release moves the
pinned version on at least once a year, said in its upgrade notes.

Settings, Commerce lists the webhooks the Admin API knows of. Webhooks declared in an
app's own configuration file are not among them, so they show as not sent.

### Its tests

`tests/shopify.test.ts` runs the conformance suite against answers recorded under
`packages/shopify/test/recorded/<version>/`, with no store called. They come from
a real development store (story 578). `bun run shopify:record` records them again, running the
conformance suite against the store live, given `SHOPIFY_STORE`, `SHOPIFY_STOREFRONT_TOKEN`,
`SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` and the store's own `SHOPIFY_PRODUCT`, `SHOPIFY_COLLECTION`,
`SHOPIFY_WORD`, `SHOPIFY_VARIANT` and `SHOPIFY_INVENTORY_ITEM` (and optionally
`SHOPIFY_DISCOUNT_CODE` and `SHOPIFY_METAFIELD`). Checking a customer also takes `SHOPIFY_SHOP_ID`,
`SHOPIFY_CUSTOMER_CLIENT_ID` and `SHOPIFY_CUSTOMER_TOKEN`, a signed-in customer's token.
`SHOPIFY_RECORD_TO` writes somewhere else, to be read before it is kept. `--documented` records
from Shopify's documented shapes instead (`tests/support/shopify-documented.ts`).

**Nothing of a person's is kept:** `scrubbed()` in `tests/support/shopify-replay.ts` replaces the
customer's name, e-mail, addresses and ids, every token, the store's name and each cart's key
before a file is written.

`tests/commerce-stock.test.ts` writes a catalogue into the documented store, which keeps
what it is sent and answers the Storefront API from it, so what was written is read back;
it is not among the recordings, as recording it would write into the store.

## In the back office

**Settings, Commerce** (Health) shows on every site, the one part of commerce that does.
With no shop named, it says so and how to name one. With one:

- **From the command line** (story 641), `crombolo commerce show` names the shop, asks it for
  its products and counts them, and says why when it does not answer (exit 20), as a call
  bounded by the connector's time; no secret is printed.
- **The connection:** whether the shop answers, the version it is read with and the day
  that version stops being supported, said as a warning in its last three months, and
  plainly when the shop no longer offers it.
- **Changes from the shop:** each topic the site needs, whether the shop sends it here,
  elsewhere or not at all (from `webhooks()`, asked at most every five minutes), and when
  it last arrived. A button asks the shop to send them to `CROMBOLO_APPLICATION_URL`, as
  `crombolo commerce connect` does.
- **The hour's failures:** every call that failed or ran over, on any server, and the
  last one's words. `boundedCommerce` reports each to a recorder that writes at most every
  five seconds, each server to its own row for the minute.
- **Pages with missing products:** every page in Main, out of the recycle bin, holding
  a product or collection that is gone, a draft or not offered on the storefront, each
  linking to its editor. The pages are read from their current values and blocks, and the
  shop asked with `items()` in hundreds; the answer is kept five minutes, and "Check
  again" asks now.
- **Products in use,** each with the pages holding it.

In the pickers, each picked row says **"Used on n other pages"** when other pages hold it,
opening a list of them.

All of it is kept in `key_value` (`crombolo:commerce-failures:`, `-webhook:`, `-kept:`), so
every server answers alike; there is no migration. The routes are
`<backoffice>/crombolo/api/commerce/status`, `references` (`?fresh=true`),
`webhooks/subscribe` (Settings section), and `used-on` (whoever edits pages).

## A development store for Harbourstone

For trying the connector against Shopify itself. Shopify gives development stores for testing
only: one stays behind a password, takes test orders only and never becomes a live store, so a
public demo sells the sample.

1. **The store and the apps,** in one organisation of Shopify's Dev Dashboard: a development
   store whose currency is the catalogue's (AUD), an app that reads and an app that writes
   ([Setting a store up](#setting-a-store-up)). Install both on the store.
2. **The Headless channel,** from Shopify's App Store, before stocking: products are published to
   it as they are added. Create a storefront, and keep its private token.
3. **The settings** are in the environment: `SHOPIFY_STORE`, `SHOPIFY_STOREFRONT_TOKEN`,
   `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`, and for stocking `SHOPIFY_WRITE_CLIENT_ID`
   and `SHOPIFY_WRITE_CLIENT_SECRET`. Keep them in a secrets manager, not the repository.
   For a site of your own, `crombolo commerce set` writes the first four into its `.env`
   ([Harbourstone's shop](#harbourstones-shop)).
4. **Stock it:** `crombolo commerce stock catalogue.ts --dry-run`, then without `--dry-run`.
5. **Run the demo:** `bun run site demo/harbourstone`, which runs a copy of the site.
6. **The checkout** opens the store's password page first. The password is under Online Store,
   Preferences. Entering it leads to the store's own home page: go back to the demo's cart and check
   out again. Before that, turn on "(for testing) Bogus Gateway" under Settings, Payments, or the
   checkout says the store can't accept payments. Pay with card number 1.
7. **Changes from the shop** need an address Shopify can reach. A tunnel (`cloudflared tunnel
   --url …`) gives one, and `crombolo commerce connect --url <address>` subscribes it. Let
   only `POST /crombolo/commerce/webhooks` through, so that the back office is not on the
   internet, and delete the subscriptions when the tunnel closes: each new one has another
   address.
8. **Customers signing in** (`demo/harbourstone`) need a public `https` address too, with the site's
   pages, its cart and its sign-in let through and the back office kept shut. In Headless, your
   storefront, Customer Account API:
   - add the callback address, `https://<address>/umbraco/members/external/shop/callback`;
   - add the sign-out address, `https://<address>/account`;
   - copy the client ID to `SHOPIFY_CUSTOMER_CLIENT_ID`, and the client secret, if it shows one, to
     `SHOPIFY_CUSTOMER_CLIENT_SECRET`.

   Set `SHOPIFY_SHOP_ID` to the store's number (the end of `shop { id }` in the Storefront API) and
   `CROMBOLO_SECRET_KEY` to 32 or more characters of your own. Sign in at `/account`: Shopify
   e-mails a code. An order shows for the customer whose e-mail address it was placed with.

## Coming from Umbraco Commerce

Moving an Umbraco site brings a store's product pages as pages; it does not make the
shop's catalogue, and no orders or customers move. The catalogue goes into the new
shop with the platform's own import, or `crombolo commerce stock` from a catalogue file
([Stocking the shop](#stocking-the-shop)). Once the
products are in the shop, each page is pointed at its products by the SKUs it holds:

```sh
crombolo commerce match --by sku --property sku --into products --dry-run \
  --workspace "My changes" --new
crombolo commerce match --by sku --property sku --into products --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
```

- **Which pages:** every page in Main, published or not, whose type has both properties
  (`--type` for one type only). `--into` must be a product picker.
- **The SKUs:** the `--property` value as text, several separated by commas or lines; each
  product once, in order. The shop is asked fifty SKUs a call through `bySkus()`, which
  sees drafts and products not on the storefront. A platform without it is refused.
- **The report:** each page matched, already set, kept because it holds other products,
  without a SKU, or not found, with each SKU no product holds and each SKU on more than one
  product, which is never guessed. `-o json` gives the same.
- **Run again,** it changes only pages whose picker is empty. A page holding other
  products is kept and reported; `--replace` sets those too.
- **Where it writes:** a matched page is saved, not published. On a site requiring a
  workspace, each run that changes something opens one of its own, "Products matched
  <date>", to be looked at and published; `--workspace <name>` writes into one already open.
  `--dry-run` writes nothing and opens nothing.

## The sample connector

`@crombolo/commerce-sample` is a platform held in memory: fourteen products in a Coffee and
a Kitchen collection, with sizes and colours, sale prices, variants sold out, one product a
draft and one not on the storefront. Its images
are plain squares carrying each product's name, so it needs nothing from the network.

- `markets`: prices by country, for trying markets out:
  `sampleCommerce({ markets: { NZ: { currency: 'NZD', rate: 1.1 } } })`.
- `subscribed`: a set `subscribeWebhooks` records each address in; it answers
  `SAMPLE_TOPICS`. A signed notice carries `x-sample-webhook-id`, its delivery id.
- `busy`: asked before each call; a number of milliseconds refuses it as busy.
- `carts`: the map its carts are kept in, for a test to forget one. A cart expires ten days
  after its last change. `SAMPLE10` takes 10% off; its checkout is `SAMPLE_CHECKOUT` and the
  cart's id. `soldOut` names SKUs that cannot be added.
- `webhookSecret`, and `signSampleWebhook(topic, body)` to sign a notice as the platform
  would.

- `catalogue`: what it sells in place of the coffee, `{ collections, products }` in its own
  shape (story 576); Harbourstone passes its bottlings.

The suite runs against it, so nothing needs a store's credentials. It is a package of its
own rather than part of `@crombolo/crombolo`, so a site installs it only to try commerce
out. The Harbourstone demos name it ([Harbourstone's shop](#harbourstones-shop)).
