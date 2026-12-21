/** What this app's own routes answer the browser, for the parts of a page read per visit. */
import type { ApiListing } from '@crombolo/next-integration'
import type { crombolo } from './crombolo'

/** `/api/shop`: the single malts as the address chooses, and the gifts. */
export interface ShopAnswer {
  malts: ApiListing | null
  gifts: ApiListing | null
}

/** `/api/search`: the pages matching, and on the first page the shop's products. */
export interface SearchAnswer {
  results: Awaited<ReturnType<typeof crombolo.fresh.search>> & { unavailable?: true }
  products: Awaited<ReturnType<typeof crombolo.fresh.client.productSearch>> | null
}

/** How many matching pages a search answers at a time. */
export const PER_PAGE = 10
