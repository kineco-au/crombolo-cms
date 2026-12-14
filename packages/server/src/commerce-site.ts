/**
 * `site().commerce` (story 568): the shop read through the node's product cache,
 * in the page's culture. Each read notes its items' purge tags on the render, and
 * an answer that is old or missing, so the page is tagged for a CDN or not kept.
 */
import {
  COMMERCE_CART_TYPE_ALIAS,
  type CollectionReference,
  type CommerceConnector,
  type CommerceContext,
  commerceRefOf,
  marketOf,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  type Product,
  type ProductReference,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import {
  commerceReads,
  currentCulture,
  noteCommerceRead,
  type PublishedCache,
  requestValues,
  type SiteCarts,
  type SiteCommerce,
} from '@crombolo/render'
import type { CommerceCache } from './commerce-cache.ts'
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
}

/** The cart's cookie: host-only and `__Host-` where cookies are secure, plain in development. */
export const cartCookieName = (secure: boolean) =>
  secure ? '__Host-crombolo-cart' : 'crombolo-cart'

/** The connector's cart calls, never cached, made for the visitor asking (story 572). */
export function siteCarts(
  connector: CommerceConnector,
  secure: boolean,
  markets: Readonly<Record<string, string>> = {},
): SiteCarts {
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
    create: (lines) => connector.createCart(lines, call()),
    get: (id) => connector.cart(id, call()),
    add: (id, lines) => connector.addLines(id, lines, call()),
    update: (id, lines) => connector.updateLines(id, lines, call()),
    remove: (id, lineIds) => connector.removeLines(id, lineIds, call()),
    discount: (id, codes) => connector.applyDiscountCodes(id, codes, call()),
  }
}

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
export function deliveryCommerce(cache: CommerceCache, markets: Readonly<Record<string, string>>) {
  const shop = (culture: string | null) =>
    siteCommerce(cache, null, undefined, markets, async () => marketContext(markets, culture ?? ''))
  return {
    products: (refs: readonly ProductReference[], culture: string | null) =>
      shop(culture).products(refs),
    collection: (ref: CollectionReference, culture: string | null) => shop(culture).collection(ref),
  }
}

export function siteCommerce(
  cache: CommerceCache | null,
  carts: SiteCarts | null = null,
  published?: Pick<PublishedCache, 'contentIn' | 'defaultCulture'>,
  markets: Readonly<Record<string, string>> = {},
  // A page that does not vary by language is in the site's default one, and its market.
  context: () => Promise<CommerceContext> = async () =>
    marketContext(markets, currentCulture() || ((await published?.defaultCulture()) ?? '')),
): SiteCommerce {
  if (!cache) return NO_SHOP
  const unread = (error: unknown) => {
    noteCommerceRead([], false)
    log.warning('The shop could not be read, and nothing was kept: {error}', { error })
  }
  return {
    carts,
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
