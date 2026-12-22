/**
 * `site().commerce` (story 568): the shop read through the node's product cache,
 * in the page's culture. Each read notes its items' purge tags on the render, and
 * an answer that is old or missing, so the page is tagged for a CDN or not kept.
 */
import type { DeliveryCartPort } from '@crombolo/api-delivery'
import {
  type Cart,
  type CartLineInput,
  type CartLineUpdate,
  COMMERCE_CART_TYPE_ALIAS,
  type CollectionReference,
  type CommerceChoice,
  type CommerceConnector,
  type CommerceContext,
  type CommerceFilter,
  type CommerceListingPage,
  type CommerceSort,
  commerceRefOf,
  marketOf,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  type Product,
  type ProductQuery,
  type ProductReference,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import {
  commerceReads,
  currentCulture,
  currentPageUrl,
  type Listing,
  listingFilters,
  listingHref,
  markPersonal,
  noteCommerceRead,
  type PublishedCache,
  readListingAddress,
  requestValues,
  type SiteCarts,
  type SiteCommerce,
} from '@crombolo/render'
import type { CommerceCache } from './commerce-cache.ts'
import type { ShopCustomerSessions } from './commerce-customers.ts'
import { logger } from './logging.ts'

const log = logger('Commerce')

export const DEFAULT_COLLECTION_PAGE = 24

const NO_SHOP: SiteCommerce = {
  products: async () => [],
  prime: async () => {},
  collection: async () => null,
  carts: null,
  cartPath: async () => null,
  productUrl: async () => null,
  customer: async () => null,
  listing: async () => null,
  search: async (text) => ({
    ...(text ? { text } : {}),
    products: [],
    filters: [],
    href: () => currentPageUrl() ?? '/',
  }),
}

/** The cart's cookie: host-only and `__Host-` where cookies are secure, plain in development. */
export const cartCookieName = (secure: boolean) =>
  secure ? '__Host-crombolo-cart' : 'crombolo-cart'

/**
 * Story 738: where a cart checks out for the request being answered: Crombolo's own address off
 * the live site, undefined on it, where the shop's stands.
 */
export type CheckoutAddress = (cartId: string, culture: string) => Promise<string | undefined>

/** A cart as it is given out, its checkout the shop's on the live site alone. */
const givenCart = async <T extends Cart | null>(
  cart: T,
  culture: string,
  checkout: CheckoutAddress | undefined,
): Promise<T> => {
  const own = cart && (await checkout?.(cart.id, culture))
  return own ? { ...cart, checkoutUrl: own } : cart
}

/** The connector's cart calls, never cached, made for the visitor asking (story 572). */
export function siteCarts(
  connector: CommerceConnector,
  secure: boolean,
  markets: Readonly<Record<string, string>> = {},
  customers: Pick<ShopCustomerSessions, 'current' | 'identify'> | null = null,
  checkout?: CheckoutAddress,
): SiteCarts {
  const given = async <T extends Cart | null>(cart: Promise<T>) =>
    givenCart(await cart, currentCulture() ?? '', checkout)
  const call = () => {
    const address = requestValues()?.address
    return {
      context: {
        ...marketContext(markets),
        ...(address ? { buyerIp: address } : {}),
      },
      signal: new AbortController().signal,
    }
  }
  return {
    cookie: { name: cartCookieName(secure), secure },
    // Story 573: a cart made for a customer signed in through the shop is theirs.
    create: async (lines) => {
      const made = await connector.createCart(lines, call())
      const token = await customers?.current().catch(() => undefined)
      if (token) await customers?.identify(made.id, token).catch(() => {})
      return given(Promise.resolve(made))
    },
    get: (id) => given(connector.cart(id, call())),
    add: (id, lines) => given(connector.addLines(id, lines, call())),
    update: (id, lines) => given(connector.updateLines(id, lines, call())),
    remove: (id, lineIds) => given(connector.removeLines(id, lineIds, call())),
    discount: (id, codes) => given(connector.applyDiscountCodes(id, codes, call())),
  }
}

/** Story 738: a cart as its page read it, in the culture its checkout address says. */
export const cartToCheckOut = (
  connector: CommerceConnector,
  markets: Readonly<Record<string, string>>,
  id: string,
  culture: string,
  buyerIp: string | undefined,
): Promise<Cart | null> =>
  connector.cart(id, {
    context: { ...marketContext(markets, culture), ...(buyerIp ? { buyerIp } : {}) },
    signal: new AbortController().signal,
  })

const forSale = (product: Product) => product.status === 'active'

/** The page's culture, and the country its prices are in (story 567). */
function marketContext(
  markets: Readonly<Record<string, string>>,
  culture = currentCulture() ?? '',
): CommerceContext {
  const country = marketOf(culture, markets)
  return { culture, ...(country ? { country } : {}) }
}

/** How a fetched product is found again by a reference: its id wins, as the shop's does. */
const primedKey = (ref: { id?: string; handle?: string }) =>
  ref.id ? `id:${ref.id}` : `handle:${ref.handle ?? ''}`

/**
 * The shop for the Delivery API (story 567): a product or collection property
 * named in `expand`, in the request's culture and its market.
 */
export function deliveryCommerce(
  cache: CommerceCache,
  markets: Readonly<Record<string, string>>,
  connector?: CommerceConnector,
  checkout?: CheckoutAddress,
) {
  const given = async <T extends Cart | null>(cart: Promise<T>, culture: string | null) =>
    givenCart(await cart, culture ?? '', checkout)
  const shop = (culture: string | null) =>
    siteCommerce(cache, null, undefined, markets, async () => marketContext(markets, culture ?? ''))
  const call = (culture: string | null) => {
    const address = requestValues()?.address
    return {
      context: {
        ...marketContext(markets, culture ?? ''),
        ...(address ? { buyerIp: address } : {}),
      },
      signal: new AbortController().signal,
    }
  }
  return {
    /** Story 576: `v2/commerce/cart`, the connector's carts by id; never kept. */
    ...(connector
      ? {
          cart: {
            read: (id: string, culture: string | null) =>
              given(connector.cart(id, call(culture)), culture),
            // A cart the shop has forgotten is dropped, and another started.
            add: async (
              id: string | undefined,
              lines: readonly CartLineInput[],
              culture: string | null,
            ) => {
              const added = id ? await connector.addLines(id, [...lines], call(culture)) : null
              return given(
                added ? Promise.resolve(added) : connector.createCart([...lines], call(culture)),
                culture,
              )
            },
            update: (id: string, lines: readonly CartLineUpdate[], culture: string | null) =>
              given(connector.updateLines(id, [...lines], call(culture)), culture),
            remove: (id: string, lineIds: readonly string[], culture: string | null) =>
              given(connector.removeLines(id, [...lineIds], call(culture)), culture),
            discount: (id: string, codes: readonly string[], culture: string | null) =>
              given(connector.applyDiscountCodes(id, [...codes], call(culture)), culture),
          } satisfies DeliveryCartPort,
        }
      : {}),
    products: (refs: readonly ProductReference[], culture: string | null) =>
      shop(culture).products(refs),
    collection: (ref: CollectionReference, culture: string | null) => shop(culture).collection(ref),
    /**
     * Story 571: `v2/commerce/listing`, a collection by handle, and `v2/commerce/search`,
     * filtered, sorted and paged by the request's parameters; null for no such collection.
     */
    async listing(
      kind: 'collection' | 'search',
      params: URLSearchParams,
      culture: string | null,
    ): Promise<DeliveryListing | null> {
      const context = marketContext(markets, culture ?? '')
      const first = Math.min(
        100,
        Math.max(1, Number(params.get('first')) || DEFAULT_COLLECTION_PAGE),
      )
      if (kind === 'collection') {
        const handle = params.get('collection')?.trim()
        if (!handle) return null
        const ref = { kind: 'collection' as const, handle }
        const plain = await cache.collection(ref, { first }, context)
        if (!plain.value) return null
        const filters = plain.value.products.filters ?? []
        const address = readListingAddress(params, filters)
        const answer = address.chosen
          ? (
              await cache.collection(
                ref,
                {
                  first,
                  ...(address.sort ? { sort: address.sort } : {}),
                  ...(address.after ? { after: address.after } : {}),
                  ...(Object.keys(address.choice).length ? { filters: address.choice } : {}),
                },
                context,
              )
            ).value
          : plain.value
        if (!answer) return null
        return {
          collection: answer.collection,
          products: answer.products.items.filter(forSale),
          filters: listingFilters(filters, address.choice),
          ...(address.sort ? { sort: address.sort } : {}),
          ...(answer.products.next ? { next: answer.products.next } : {}),
        }
      }
      const text = params.get('q')?.trim() ?? ''
      if (!text) return { text, products: [], filters: [] }
      const plain = (await cache.find({ text, first }, context)).value
      const filters = plain.filters ?? []
      const address = readListingAddress(params, filters)
      const answer = address.chosen
        ? (
            await cache.find(
              {
                text,
                first,
                ...(address.sort ? { sort: address.sort } : {}),
                ...(address.after ? { after: address.after } : {}),
                ...(Object.keys(address.choice).length ? { filters: address.choice } : {}),
              },
              context,
            )
          ).value
        : plain
      return {
        text,
        products: answer.items.filter(forSale),
        filters: listingFilters(filters, address.choice),
        ...(address.sort ? { sort: address.sort } : {}),
        ...(answer.next ? { next: answer.next } : {}),
      }
    },
  }
}

/** A listing as the Delivery API answers it: a template's, without `href`. */
export type DeliveryListing = Omit<Listing, 'href'>

export function siteCommerce(
  cache: Pick<CommerceCache, 'products' | 'collection' | 'find'> | null,
  carts: SiteCarts | null = null,
  published?: Pick<PublishedCache, 'contentIn' | 'defaultCulture'>,
  markets: Readonly<Record<string, string>> = {},
  // A page that does not vary by language is in the site's default one, and its market.
  context: () => Promise<CommerceContext> = async () =>
    marketContext(markets, currentCulture() || ((await published?.defaultCulture()) ?? '')),
  customers: Pick<ShopCustomerSessions, 'customer'> | null = null,
): SiteCommerce {
  if (!cache) return NO_SHOP
  const unread = (error: unknown) => {
    noteCommerceRead([], false)
    log.warning('The shop could not be read, and nothing was kept: {error}', { error })
  }
  /**
   * Story 571: the address a listing reads, once a page: the first listing claims it,
   * and one reading a choice from it makes the page personal.
   */
  const claimAddress = () => {
    const url = currentPageUrl()
    const reads = commerceReads()
    if (!url || !reads || reads.listingRead) return undefined
    reads.listingRead = true
    return new URL(url, 'http://localhost')
  }
  const listingOf = (
    url: URL | undefined,
    filters: readonly CommerceFilter[],
    choice: CommerceChoice,
    sort: CommerceSort | undefined,
    page: CommerceListingPage,
    extra: Pick<Listing, 'collection' | 'text'>,
  ): Listing => ({
    ...extra,
    products: page.items.filter(forSale),
    filters: listingFilters(filters, choice),
    ...(sort ? { sort } : {}),
    ...(page.next ? { next: page.next } : {}),
    href: (change) =>
      listingHref(
        url ? `${url.pathname}${url.search}` : (currentPageUrl() ?? '/'),
        filters,
        change,
      ),
  })
  return {
    carts,
    async customer() {
      markPersonal()
      if (!customers) return null
      try {
        return await customers.customer()
      } catch (error) {
        log.warning('The shop could not say who the customer is: {error}', { error })
        return null
      }
    },
    async listing(ref, options = {}) {
      const chosen = readCollectionReference(ref)
      if (!chosen) return null
      const url = claimAddress()
      const first = options.first ?? chosen.pageSize ?? DEFAULT_COLLECTION_PAGE
      const ask = async (extra: {
        sort?: CommerceSort
        after?: string
        filters?: CommerceChoice
      }) => {
        const read = await cache.collection(
          commerceRefOf('collection', chosen),
          { first, ...extra },
          await context(),
        )
        noteCommerceRead(read.tags, !read.stale)
        return read.value
      }
      try {
        const plain = await ask(chosen.sort ? { sort: chosen.sort } : {})
        if (!plain) return null
        const filters = plain.products.filters ?? []
        const address = url ? readListingAddress(url.searchParams, filters) : undefined
        if (!address?.chosen)
          return listingOf(url, filters, {}, chosen.sort, plain.products, {
            collection: plain.collection,
          })
        markPersonal()
        const sort = address.sort ?? chosen.sort
        const narrowed = await ask({
          ...(sort ? { sort } : {}),
          ...(address.after ? { after: address.after } : {}),
          ...(Object.keys(address.choice).length ? { filters: address.choice } : {}),
        })
        if (!narrowed) return null
        return listingOf(url, filters, address.choice, sort, narrowed.products, {
          collection: narrowed.collection,
        })
      } catch (error) {
        unread(error)
        return null
      }
    },
    async search(text, options = {}) {
      const url = claimAddress()
      const fromAddress = text === undefined ? url?.searchParams.get('q')?.trim() : undefined
      if (fromAddress) markPersonal()
      const words = (text ?? fromAddress ?? '').trim()
      const first = options.first ?? DEFAULT_COLLECTION_PAGE
      const empty = listingOf(url, [], {}, undefined, { items: [] }, { text: words })
      if (!words) return empty
      const ask = async (extra: Partial<ProductQuery>) => {
        const read = await cache.find({ text: words, first, ...extra }, await context())
        noteCommerceRead(read.tags, !read.stale)
        return read.value
      }
      try {
        const plain = await ask({})
        const filters = plain.filters ?? []
        const address = url ? readListingAddress(url.searchParams, filters) : undefined
        if (!address?.chosen) return listingOf(url, filters, {}, undefined, plain, { text: words })
        markPersonal()
        const narrowed = await ask({
          ...(address.sort ? { sort: address.sort } : {}),
          ...(address.after ? { after: address.after } : {}),
          ...(Object.keys(address.choice).length ? { filters: address.choice } : {}),
        })
        return listingOf(url, filters, address.choice, address.sort, narrowed, { text: words })
      } catch (error) {
        unread(error)
        return empty
      }
    },
    async productUrl(product) {
      const pages = (await published?.contentIn(currentCulture())) ?? []
      const catalogue = pages.find(
        (page) => page.contentType.alias === PRODUCT_CATALOGUE_TYPE_ALIAS && page.url !== '#',
      )
      if (!catalogue || !product.handle) return null
      return `${catalogue.url.replace(/\/+$/, '')}/${encodeURIComponent(product.handle.toLowerCase())}`
    },
    async cartPath() {
      const pages = (await published?.contentIn(currentCulture())) ?? []
      const found = pages.find(
        (page) => page.contentType.alias === COMMERCE_CART_TYPE_ALIAS && page.url !== '#',
      )
      return found?.url ?? null
    },
    async prime(refs) {
      const reads = commerceReads()
      if (!reads) return
      const seen = new Set<string>()
      const wanted = readProductReferences(refs)
        .map((ref) => commerceRefOf('product', ref))
        .filter((ref) => !seen.has(primedKey(ref)) && seen.add(primedKey(ref)))
      if (wanted.length === 0) return
      const primed = new Map<string, Product | null>()
      try {
        const read = await cache.products(wanted, await context())
        noteCommerceRead(read.tags, !read.stale)
        for (const product of read.value) {
          primed.set(`id:${product.id}`, product)
          primed.set(`handle:${product.handle}`, product)
        }
      } catch (error) {
        unread(error)
      }
      for (const ref of wanted) if (!primed.has(primedKey(ref))) primed.set(primedKey(ref), null)
      reads.products = primed
    },
    async products(refs) {
      const wanted = readProductReferences(refs).map((ref) => commerceRefOf('product', ref))
      if (wanted.length === 0) return []
      const primed = commerceReads()?.products
      if (primed && wanted.every((ref) => primed.has(primedKey(ref))))
        return wanted
          .map((ref) => primed.get(primedKey(ref)))
          .filter((product): product is Product => product != null && forSale(product))
      try {
        const read = await cache.products(wanted, await context())
        noteCommerceRead(read.tags, !read.stale)
        return read.value.filter(forSale)
      } catch (error) {
        unread(error)
        return []
      }
    },
    async collection(ref, options = {}) {
      const chosen = readCollectionReference(ref)
      if (!chosen) return null
      const sort = options.sort ?? chosen.sort
      try {
        const read = await cache.collection(
          commerceRefOf('collection', chosen),
          {
            first: options.first ?? chosen.pageSize ?? DEFAULT_COLLECTION_PAGE,
            ...(options.after ? { after: options.after } : {}),
            ...(sort ? { sort } : {}),
          },
          await context(),
        )
        noteCommerceRead(read.tags, !read.stale)
        if (!read.value) return null
        return {
          collection: read.value.collection,
          products: { ...read.value.products, items: read.value.products.items.filter(forSale) },
        }
      } catch (error) {
        unread(error)
        return null
      }
    },
  }
}
