# Commerce: products from a commerce platform, Shopify first

**Status:** accepted 2026-12-13, as stories `565`–`576` (Epic V) · **Date:** 2026-12-13

The work is in the stories from here on; where a story and this document differ, the
story is right. Each open decision below is recorded in the story it belongs to, to be
settled before that story starts.

Let a site sell what a commerce platform holds. The platform keeps products, prices,
stock, the cart, checkout, payments, tax and orders; Crombolo keeps the pages around them
and lets an editor put a product, or a collection, into any page. Shopify is the first
platform, through a first-party package, `@crombolo/shopify`, built on a small connector
interface in core that a second platform can implement later.

## The problem

Crombolo has no commerce. [`features.md`](../features.md) lists Umbraco Commerce as out
of scope, and nothing replaced it. A site that sells today has to:

- **keep product details twice,** typed into pages by hand, with nothing to say when a
  product is renamed, repriced, sold out or deleted on the platform;
- **write its own cart,** calling the platform from a route handler and an island, with its
  own cookie, error handling and cache rules for each page that shows a price;
- **keep prices out of the published cache by hand,** or serve stale ones from a CDN.

The headless CMSs Crombolo is measured against (Contentful, Sanity, Storyblok, Payload,
Strapi) mostly don't run a store either. They let an editor pick products from Shopify,
BigCommerce or commercetools and leave the rest to the platform. That is the gap: a
product picker, typed product data in templates, a page for every product, and a cart
that works, rather than a second commerce engine.

## The proposal

### What is where

| | Where |
|---|---|
| Products, variants, prices, stock, collections, markets and currencies | Shopify |
| Cart, checkout, payments, tax, shipping, discounts, gift cards, orders, refunds | Shopify |
| Customer accounts (sign-in, addresses, order history) | Shopify's Customer Account API, signed into as a member (below) |
| Pages, landing pages, editorial content, navigation, SEO, translations | Crombolo |
| Which products and collections a page shows, and in what order | Crombolo: a reference in the page's values |
| How a product is shown, and at what address | The site's templates and a catalogue page, with typed product data |

Nothing is copied from Shopify into Crombolo's content. A page stores a reference; what
it shows is read from Shopify when the page renders, through a cache the platform's
webhooks keep fresh.

### In and out of the first version

- **In:** products, variants and options; collections; listings with filters, sorting and
  paging; product search; prices by market; the cart, with discount codes; checkout on
  Shopify; customer sign-in; a page for every product.
- **Left to Shopify's checkout,** with nothing built here: gift cards, payment, tax,
  shipping.
- **Out, each a later proposal if wanted:** subscriptions (selling plans), business
  customers with their own price lists (which would make every product page personal),
  a store per region, point of sale, and sending storefront analytics to Shopify.

### A connector in core, Shopify as its first implementation

Core gains a small interface, `CommerceConnector`, which a site names in
`crombolo.config.ts`:

```ts
import { shopify } from '@crombolo/shopify'

export default defineConfig({
  commerce: shopify({
    store: 'example.myshopify.com',
    storefrontToken: process.env.SHOPIFY_STOREFRONT_PRIVATE_TOKEN!,
    adminToken: process.env.SHOPIFY_ADMIN_TOKEN!, // webhooks, and the back office's search
    webhookSecret: process.env.SHOPIFY_WEBHOOK_SECRET!,
    apiVersion: '2026-10',
    markets: { 'en-GB': 'GB', 'es-ES': 'ES' }, // a culture's country; see "Markets"
  }),
})
```

The connector answers what core needs, and nothing Shopify-shaped leaks past it:

- `search(kind, text)` and `items(kind, refs)`: for the picker, products and collections;
- `products(refs, context)`, `collection(ref, query, context)`, `find(text, query,
  context)`: for rendering, a listing and product search, in a market and language;
- `handles(cursor)`: every product's handle, for the catalogue's routes and the sitemap;
- `cart`: create, add, change, remove, apply a discount code, read, and its checkout
  address;
- `verifyWebhook(request)` and what a webhook invalidates;
- `customerSignIn`: the OpenID Connect settings for the platform's customer accounts.

Every call takes a `context` (culture, country) so a store per region can be added later
without changing a template. The first version is one store a site.

`@crombolo/shopify` is site code, imported by the config as `@crombolo/entra` is, not an
extension in its own process: it adds routes and back-office screens as a server bundle
does, the picker is host code in `backoffice-host`, and it holds secrets the site already
trusts it with.

### Products in pages: two data types

- **Product picker** (`Crombolo.Commerce.Products`): one product or several, with a
  minimum and maximum, optionally limited to a collection. It stores references only,
  never a title or a price. The picker searches Shopify as the editor types and shows
  each product's image, title, price and status.
- **Collection picker** (`Crombolo.Commerce.Collection`): one collection, for a listing,
  with a default sort and page size.

Both are core back-office UI, drawn for whichever connector the site names. With no
connector configured they aren't offered.

**A reference that works in every environment.** A product's id differs between a
production store and the development store a staging site uses; its handle is the same
where the catalogue was copied. So a reference is `{ handle, id }`: found by id in this
store, and where the id is unknown here, by handle. A rename in Shopify changes the
handle and keeps the id, so the same store still finds it. Content moves between
environments, in bundles and by change, with nothing rewritten. (Open decision 2.)

**A product that is gone, or not for sale.** The picker searches Shopify's admin, which
also holds drafts and products not offered to the storefront. Each is marked in the
picker ("Draft", "Not on this storefront"), may still be chosen, and is left out when
the page renders. A product deleted since is shown as missing in the editor. Page
validation has no warning level and a publish is not refused for it, since the platform
can change at any time; **Settings, Commerce** lists every page holding a reference that
does not resolve, which is where an editor finds them.

A reference is content like any other value: it goes through workspaces, approval,
scheduled publishing, version history, bundles and content transfer as it is. A
"Spring sale" workspace can choose the products a landing page features and be merged
when the sale starts.

### A page for every product

A store with thousands of products cannot have an editor make a page for each.

- **A catalogue page:** a page type marked `catalogue` (in its type file) answers every
  address beneath it that no page of its own does: `/shop/<handle>` renders the
  catalogue's product template with that product, and is a 404 where Shopify has no
  such product for sale.
- **A product with a page of its own:** a child page of the catalogue holding a product
  picker marked as "its product" takes that product's address, at the product's handle,
  and renders its own template: the product plus whatever content the editor adds.
- **The sitemap** lists every product the storefront offers, per culture, from
  `handles()`, cached and refreshed by webhook.
- **A renamed handle:** the product webhook carries the new one; the redirect tracker
  records the old address, as it does for a renamed page.
- **Canonical addresses:** a product reached in a collection's listing links to its one
  address under the catalogue.

How this is declared is open decision 1.

### In templates

The value of a product picker is typed from the type's own file, as every value is
([`rendering.md`](../rendering.md), "Typed pages"), and resolved when it is read:

```tsx
export default async function ProductPage({ model }: PageProps<typeof productPage>) {
  const [product] = await model.value('product') // Product[], read from Shopify
  return (
    <main>
      <h1>{product.title}</h1>
      <Price money={product.priceRange.min} />
      <AddToCart variants={product.variants} />
    </main>
  )
}
```

- **One request per render,** however many products a page and its blocks reference:
  references are gathered and fetched together, in the page's market and language.
- **A `Product` shape of Crombolo's own,** not Shopify's GraphQL: id, handle, title,
  description, images, options, variants (with SKU, price, compare-at price, available),
  price range, tags, and `extra` for metafields a site asks for by name. A second
  connector maps to the same shape.
- **Shopify's HTML is not trusted.** A product's description arrives as HTML written in
  Shopify's admin; the connector passes it through `sanitiseHtml` (`@crombolo/render`),
  as an extension's component is, before a template sees it.
- **What the Delivery API returns:** a product reference expanded the same way, so a
  front end built apart from the site gets product data with the page
  ([`delivery-api.md`](../delivery-api.md)), or left as the reference, by a parameter.
- **Components for the site:** `<Price>`, `<AddToCart>`, `<CartLink>`, `<Cart>`,
  `<ProductFilters>` and `<ProductJsonLd>` (for `<SeoHead>`). Islands are built from the
  site's own components folder, so `crombolo commerce add` copies them into it, as the
  starter template's components are the site's to change. If islands from a package are
  supported later, they can be imported instead.

### Listings and search

- **A collection's listing:** `collection(ref, query, context)` answers a page of
  products with the filters Shopify offers for that collection (price, availability,
  options, tags), the sort, and a cursor. The address carries them
  (`?colour=red&sort=price&after=…`).
- **Caching:** a listing with nothing chosen is cached like any page. One with a filter
  or a cursor reads `searchParams`, which makes it personal, so it is rendered each time
  from the product cache.
- **Product search:** `find(text, …)` is Shopify's own search, with the same filters.
- **Site search does not index products** in the first version: Crombolo's index holds
  published pages, and a product has no page unless an editor made one. The starter's
  results page shows two lists, pages and products. A product's own page is found by
  site search as any page is.

### Markets: which prices a visitor sees

Prices differ by country, and a cached page is one answer for everyone who asks for it.
So the market comes from the address, never from where the visitor is:

- **A culture names its country** (`markets` in the config, above), and Crombolo already
  routes cultures by domain and path. `/es/…` shows Spain's prices in euros to everyone,
  and is cached as one page.
- **A visitor in another country** is not redirected. A site that wants to suggest their
  own country's address does so in the browser, from a deferred part.
- **A site that will not map countries to addresses** renders `<Price>` as a deferred
  part, fetched per visitor, and keeps the page cached without prices.

Open decision 3 is whether to offer a cache that varies by the CDN's country header as
well.

### Prices and stock that aren't stale

- **The product cache:** what a page reads from Shopify is kept by product and market,
  fresh for a minute by default, and dropped at once by a webhook, on every node, by the
  same cache instructions content uses.
- **The page cache:** a page that reads a product carries the product's purge tag, so
  the webhook purges it from the published cache and a CDN
  ([`operations.md`](../operations.md), "Behind a CDN") as a publish would.
- **`<Price>` and stock can be a deferred part** where a site would rather never cache
  them with the page.

### When Shopify is slow, busy or down

- **Every call is bounded** (three seconds by default) and cancelled with the render's
  `signal`, inside the render deadline.
- **A stale answer beats none:** an entry past its minute is kept for a day, and served
  when Shopify fails or is slow, while it is fetched again behind.
- **With nothing cached,** the product is left out and the component's fallback is
  rendered; that page is not cached, so the next request tries again.
- **The cart says so:** "The shop is not answering. Try again in a moment." Nothing is
  lost: the cart is Shopify's.
- **The picker's search** is debounced and its answers kept briefly; when the Admin API
  throttles it, the picker says the shop is busy and retries, as Shopify's answer asks.
- **Settings, Commerce** shows the last failure and how many calls failed in the hour.

### Cart and checkout

- **The cart is Shopify's** (the Storefront API's Cart): Crombolo holds only its id, in a
  host-only cookie, and asks Shopify for the rest.
- **`<AddToCart>` and `<Cart>` call server actions** in the package
  ([`rendering.md`](../rendering.md), "Server actions"). The private Storefront token
  stays on the server, and the visitor's IP is passed on as Shopify asks, so its bot
  protection works. A form without JavaScript still adds to the cart.
- **The count in the header never makes a page personal.** `<CartLink>` renders as a
  plain link; its island asks for the count once the page has loaded, so every page
  stays cacheable.
- **Discount codes** are entered in `<Cart>` and applied to Shopify's cart.
- **Checkout is Shopify's:** the cart's checkout address, on the store's checkout
  domain. Nothing about payment reaches Crombolo.
- **The cart page is personal,** never cached.

### Customer accounts

Shopify's Customer Account API signs a customer in with OpenID Connect. The package gives
the site's member sign-in a provider for it, through the existing `oidc()` support (story
`031`): a customer signs in once, is a member of the site (for members-only pages and
segments), and the cart is tied to them. Their orders and addresses are read from Shopify
for an account page; Crombolo stores none of it.

### Webhooks from Shopify

A route the package adds, `/crombolo/commerce/webhooks`, checks Shopify's HMAC signature
over the raw body, then invalidates as above and raises a Crombolo event
(`Crombolo.CommerceProductChanged` and others), which [`webhooks.md`](../webhooks.md)'s
subscribers and bundles can follow.

- **A webhook says "look again", never what changed.** Shopify delivers at least once
  and in no promised order, so the body is used only to know which product or
  collection to drop from the cache; the next read fetches it. Order then cannot matter.
- **A repeat is ignored:** each delivery's id is kept for a day.
- **A missed one costs a minute:** the cache's lifetime is the fallback, and the
  sitemap's handles are read again daily.
- **Each environment subscribes its own address** to its own store, with
  `crombolo commerce connect` (the Admin token). A site on a developer's machine has no
  address Shopify can reach, and relies on the minute.
- **A site that takes no edits** (`CROMBOLO_CONTENT=locked`) still takes webhooks: they
  change caches, not content.

### Privacy and tracking

- **What Shopify knows:** from the checkout on, everything, as for any Shopify store.
  Before it, only the cart's calls, made from the server.
- **Storefront analytics are not sent** in the first version: page views and add-to-cart
  events don't reach Shopify's reports unless the site adds Shopify's own pixel, which
  is the site's choice and its consent banner's business.
- **Consent:** Crombolo sets one cookie, the cart's id, which is needed for the cart to
  work. `docs/commerce.md` will say what the checkout sets on its own domain.

### In the back office

- **Settings, Commerce:** whether the store answers, the API version and when it stops
  being supported, the webhooks subscribed and when one last arrived, recent failures,
  the pages holding references that don't resolve, and a button to subscribe again.
- **The product picker,** above.
- **"Used on":** a product's pages, from the references, so an editor can see what a
  product's removal touches.

### Coming from Umbraco Commerce

The importer brings a store's product pages as pages; it does not make a Shopify
catalogue, which is Shopify's own import. Once the products are in Shopify,
`crombolo commerce match --by sku --property <alias>` sets each imported page's product
reference from the SKU it holds, and reports the pages it could not match. Orders and
customers are not moved.

## Alternatives considered

- **B. Native commerce in Crombolo.** Products, prices, stock, cart, checkout, payment
  providers, tax and an Orders section of its own, as Craft Commerce or Payload's plugin
  do. It suits small stores wanting one system, and sites leaving Umbraco Commerce. It is
  many times the work, and payments, tax and order handling are a compliance burden kept
  forever. Not ruled out: once the connector exists, a native catalogue could be a
  second connector, written as a proposal of its own.
- **C. Do nothing: Shopify's own storefront reads Crombolo.** A Hydrogen storefront can
  call the Delivery API today. That suits teams already on Hydrogen, but leaves sites
  built with Crombolo's own rendering with no commerce, and gives editors no product
  picker.
- **D. Push content into Shopify** (as metaobjects) and let Shopify render it. That makes
  Crombolo a back office for Shopify's theme, and loses its templates, workspaces and
  routing.
- **E. A connector only, with no first platform.** Nobody can use an interface alone,
  and its shape would be guessed. Shopify first gives it a real implementation to be
  shaped by.
- **F. commercetools, BigCommerce or Medusa first.** commercetools suits large
  composable builds but few Crombolo sites would start there; Medusa is open source and
  self-hosted, an extra service to run. Shopify is where most stores already are, and its
  Storefront API is built for headless use. The connector keeps the others open.
- **G. A page made in Crombolo for every product, by a sync.** It would give every
  product version history and site search for free, but copies the catalogue into
  content, floods the tree and the workspaces, and has to be kept in step for ever. The
  catalogue page gives every product an address without it.

## Pros and cons

**For:**
- Closes the gap headless CMSs are judged on (pick products, render them, sell them)
  without taking on payments, tax or orders.
- Uses what exists: data types, typed values, islands, server actions, deferred parts,
  cache instructions and purge tags, the redirect tracker, OIDC members, webhooks, and
  workspaces, which give merchandising a preview-then-merge flow the others lack.
- A connector interface leaves room for other platforms and a native catalogue later.

**Against:**
- Pages depend on Shopify answering; a day of stale answers covers an outage, not more.
- Prices and stock follow Shopify, not the workspace: a workspace's preview of a sale
  shows today's prices unless the sale is set up in Shopify too.
- Shopify's API changes every quarter, and each version is supported for about a year,
  so the package needs a release at least yearly to stay supported.
- Products are outside site search and version history unless an editor makes a page.
- A second commerce platform will push back on the connector's shape. That cost is the
  reason to keep the interface small.

## Recommendation

Accept, with Shopify as the first connector, built in the order below. Stop after
stories 1–6 (the connector, pickers, templates, cache, the Shopify package and the
catalogue page) to look at a real site before building the cart, accounts and the rest.

## Open decisions

1. **How a product gets its address.**
   - A catalogue page type, as above: editors place the shop in the tree, and a product's
     own page overrides it. New routing in core.
   - A route the site writes (`routes/shop/[handle].tsx`) with a helper to load the
     product: no new routing, but the shop is not in the tree, an editor cannot move it,
     and a product's own page needs its own rule.
2. **What a reference stores.**
   - Handle and id, found by id then by handle (as above): moves between environments
     with nothing to set up, at the risk of a handle meaning another product in a store
     whose catalogue was not copied.
   - Id only, with a property's value per environment
     ([`environments.md`](../environments.md)): exact, but every reference is set again in
     each environment.
3. **Markets beyond the address.** Culture to country only (as above); or also a page
   cache that varies by the CDN's country header, which serves each visitor their own
   prices at one address and multiplies what the cache and the CDN hold.
4. **Where references resolve.** In `model.value()` (as above, so templates read products
   as they read any value), or only through an explicit `products(refs)` call (clearer
   about the network call, more to write in every template).
5. **The product cache's default lifetime,** and whether a page reading a product is
   cached at all by default (cached, purged by webhook; or never, with `<Price>` deferred).
6. **The package's home:** `@crombolo/shopify` in this repository (built and released
   with the CMS, as `@crombolo/entra` is), or its own repository and release.
7. **Customer accounts as members:** a Shopify customer becoming a member on first sign-in
   (as `oidc()` auto-links today), or kept apart, with no member record.
8. **The demo:** whether `demo/crombolo` gets a small shop against a Shopify development
   store, which the browser tests would need credentials for, or a fake connector for tests
   and the demo alike.

## The work, in outline

Sizes as the stories' are (S, M, L, XL). About two XL, six L and four M in all.

1. **The connector interface and a fake one** (M): `CommerceConnector`, `commerce` in the
   config, the `Product` and `Collection` shapes, bounded calls, and a fake connector the
   suite and the demo run against.
2. **Product and collection pickers** (L): the two data types, the reference by handle
   and id, drafts and missing products marked, back-office UI in `backoffice-host`, and
   their place in workspaces, bundles and content transfer.
3. **Products in templates and the Delivery API** (L): typing, gathering a render's
   references into one fetch, markets from the culture, sanitised descriptions, the
   expanded Delivery API value, and `<ProductJsonLd>`.
4. **The product cache and webhooks** (L): the cache with its stale day, purge tags, the
   signed webhook route, repeats ignored, invalidation on every node, Crombolo's own
   events, and `crombolo commerce connect`.
5. **`@crombolo/shopify`** (L): the Storefront and Admin API clients, version pinning,
   throttling, the mapping to Crombolo's shapes, and the conformance tests every
   connector passes.
6. **A page for every product** (XL): the catalogue page, a product's own page, the
   sitemap, redirects on a renamed handle, canonical addresses.
7. **Listings and product search** (L): filters, sorting, paging, `<ProductFilters>`,
   and the results page's two lists.
8. **Cart and checkout** (XL): the cart cookie, server actions, `<AddToCart>`, `<Cart>`
   with discount codes, `<CartLink>`'s count loaded after the page, a cart page never
   cached, the checkout hand-off, and `crombolo commerce add`.
9. **Customer accounts** (L): the Customer Account API as an `oidc()` provider, the cart
   tied to the member, and an account page's orders and addresses.
10. **Settings, Commerce,** and "Used on" for a product (M).
11. **Matching imported product pages by SKU** (M): `crombolo commerce match`.
12. **Documentation** (M): `docs/commerce.md`, privacy and tracking included, a section
    in the starter template, and the demo shop if decision 8 says so.
