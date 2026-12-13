/**
 * `site().commerce` (story 568): the shop read through the node's product cache,
 * in the page's culture. Each read notes its items' purge tags on the render, and
 * an answer that is old or missing, so the page is tagged for a CDN or not kept.
 */
import {
  COMMERCE_CART_TYPE_ALIAS,
  type CommerceConnector,
  commerceRefOf,
  type Product,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import {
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
  collection: async () => null,
  carts: null,
  cartPath: async () => null,
}

/** The cart's cookie: host-only and `__Host-` where cookies are secure, plain in development. */
export const cartCookieName = (secure: boolean) =>
  secure ? '__Host-crombolo-cart' : 'crombolo-cart'

/** The connector's cart calls, never cached, made for the visitor asking (story 572). */
export function siteCarts(connector: CommerceConnector, secure: boolean): SiteCarts {
  const call = () => {
    const address = requestValues()?.address
    return {
      context: { culture: currentCulture() ?? '', ...(address ? { buyerIp: address } : {}) },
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

export function siteCommerce(
  cache: CommerceCache | null,
  carts: SiteCarts | null = null,
  published?: Pick<PublishedCache, 'contentIn'>,
): SiteCommerce {
  if (!cache) return NO_SHOP
  const context = () => ({ culture: currentCulture() ?? '' })
  const unread = (error: unknown) => {
    noteCommerceRead([], false)
    log.warning('The shop could not be read, and nothing was kept: {error}', { error })
  }
  return {
    carts,
    async cartPath() {
      const pages = (await published?.contentIn(currentCulture())) ?? []
      const found = pages.find(
        (page) => page.contentType.alias === COMMERCE_CART_TYPE_ALIAS && page.url !== '#',
      )
      return found?.url ?? null
    },
    async products(refs) {
      const wanted = readProductReferences(refs).map((ref) => commerceRefOf('product', ref))
      if (wanted.length === 0) return []
      try {
        const read = await cache.products(wanted, context())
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
          context(),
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
