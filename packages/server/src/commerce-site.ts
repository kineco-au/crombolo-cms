/**
 * `site().commerce` (story 568): the shop read through the node's product cache,
 * in the page's culture. Each read notes its items' purge tags on the render, and
 * an answer that is old or missing, so the page is tagged for a CDN or not kept.
 */
import {
  commerceRefOf,
  type Product,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import { currentCulture, noteCommerceRead, type SiteCommerce } from '@crombolo/render'
import type { CommerceCache } from './commerce-cache.ts'
import { logger } from './logging.ts'

const log = logger('Commerce')

export const DEFAULT_COLLECTION_PAGE = 24

const NO_SHOP: SiteCommerce = {
  products: async () => [],
  collection: async () => null,
}

const forSale = (product: Product) => product.status === 'active'

export function siteCommerce(cache: CommerceCache | null): SiteCommerce {
  if (!cache) return NO_SHOP
  const context = () => ({ culture: currentCulture() ?? '' })
  const unread = (error: unknown) => {
    noteCommerceRead([], false)
    log.warning('The shop could not be read, and nothing was kept: {error}', { error })
  }
  return {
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
