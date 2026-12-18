/**
 * A catalogue as a file (story 578): what `crombolo commerce stock` writes into a shop,
 * through its connector's `stock`, and what the sample connector sells. Matched by
 * handle; a variant by its SKU.
 */
import type { CommerceStatus } from './commerce.ts'

export interface CatalogueVariant {
  /** The option's value, `700 ml`; `Default` for a product with no option. */
  title: string
  sku: string
  price: number
  compareAt?: number
  /** The quantity a new variant starts with; unset leaves it untracked. */
  stock?: number
  /** Sold out regardless of stock, as the sample keeps it. */
  available?: boolean
}

export interface CatalogueProduct {
  handle: string
  title: string
  /** Plain text: a paragraph to the shop. */
  description: string
  /** The handle of the collection it is in. */
  collection: string
  tags?: readonly string[]
  /** A path beside the catalogue file, or a public URL. */
  image?: string
  /** The name of its one option, `Size`, when its variants differ by one. */
  option?: string
  variants: readonly CatalogueVariant[]
  status?: CommerceStatus
  /** When it was added, for the sample's newest-first sort; the file's order otherwise. */
  created?: number
  extra?: Record<string, unknown>
}

export interface CatalogueCollection {
  handle: string
  title: string
  description: string
}

export interface Catalogue {
  collections: readonly CatalogueCollection[]
  products: readonly CatalogueProduct[]
}

/** A catalogue file's export, checked as it is written. */
export function defineCatalogue(catalogue: Catalogue): Catalogue {
  return catalogue
}

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** What is wrong with something given as a catalogue: an empty list when nothing is. */
export function catalogueProblems(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return ['it is not a catalogue']
  const { collections, products } = value as Partial<Catalogue>
  if (!Array.isArray(collections)) return ['it has no collections list']
  if (!Array.isArray(products)) return ['it has no products list']
  const problems: string[] = []
  const text = (v: unknown) => typeof v === 'string' && v.trim() !== ''
  const collectionHandles = new Set<string>()
  for (const [i, c] of collections.entries()) {
    const at = `collection ${text(c?.handle) ? `"${c.handle}"` : i + 1}`
    if (!text(c?.handle) || !HANDLE.test(c.handle))
      problems.push(`${at}: its handle is not lower-case words joined by hyphens`)
    else if (collectionHandles.has(c.handle)) problems.push(`${at}: its handle is used twice`)
    else collectionHandles.add(c.handle)
    if (!text(c?.title)) problems.push(`${at} has no title`)
  }
  const handles = new Set<string>()
  const skus = new Set<string>()
  for (const [i, p] of products.entries()) {
    const at = `product ${text(p?.handle) ? `"${p.handle}"` : i + 1}`
    if (!text(p?.handle) || !HANDLE.test(p.handle))
      problems.push(`${at}: its handle is not lower-case words joined by hyphens`)
    else if (handles.has(p.handle)) problems.push(`${at}: its handle is used twice`)
    else handles.add(p.handle)
    if (!text(p?.title)) problems.push(`${at} has no title`)
    if (typeof p?.description !== 'string') problems.push(`${at} has no description`)
    if (!collectionHandles.has(p?.collection))
      problems.push(`${at} is in "${p?.collection}", which is not a collection here`)
    if (!Array.isArray(p?.variants) || p.variants.length === 0) {
      problems.push(`${at} has no variants`)
      continue
    }
    if (p.variants.length > 1 && !text(p.option))
      problems.push(`${at} has several variants and no option naming what they differ by`)
    const titles = new Set<string>()
    for (const v of p.variants) {
      if (!text(v?.sku)) problems.push(`${at} has a variant with no SKU`)
      else if (skus.has(v.sku)) problems.push(`${at}: SKU "${v.sku}" is used twice`)
      else skus.add(v.sku)
      if (!text(v?.title)) problems.push(`${at} has a variant with no title`)
      else if (titles.has(v.title)) problems.push(`${at}: two variants are "${v.title}"`)
      else titles.add(v.title)
      if (!(typeof v?.price === 'number' && v.price >= 0))
        problems.push(`${at}: "${v?.sku}" has no price`)
      if (v?.compareAt !== undefined && !(typeof v.compareAt === 'number' && v.compareAt >= 0))
        problems.push(`${at}: "${v.sku}" has a compare-at price that is not a number`)
      if (v?.stock !== undefined && !(Number.isInteger(v.stock) && v.stock >= 0))
        problems.push(`${at}: "${v.sku}" has a stock that is not a whole number`)
    }
  }
  return problems
}

export interface StockOptions {
  /** Say what would change, and change nothing. */
  dryRun?: boolean
  /** Set every variant's stock to the file's, not only a new one's. */
  resetStock?: boolean
  /** The platform's own credential for writing, where it is not the site's. */
  token?: string
  /** In place of `token`: the platform's app that may write, by its id and secret. */
  app?: { clientId: string; clientSecret: string }
  /** Where an image path in the catalogue is read from. */
  baseDir?: string
}

export interface StockedVariant {
  sku: string
  /** Set to the file's; kept, as it agrees or the file names none; or differs, and kept. */
  stock: 'set' | 'kept' | 'differs'
  file?: number
  shop?: number
}

export interface StockedProduct {
  handle: string
  title: string
  outcome: 'created' | 'updated' | 'unchanged'
  /** What changed: title, description, price, variants, collection, image, … */
  changed: string[]
  variants: StockedVariant[]
  image?: 'uploaded' | 'kept'
}

export interface StockReport {
  /** The store written to, by its address: `my-shop.myshopify.com`. */
  shop?: string
  /** Held in the connector's memory only, so nothing written outlasts the process. */
  inMemory?: boolean
  products: StockedProduct[]
  collections: Array<{ handle: string; outcome: 'created' | 'updated' | 'unchanged' }>
  /** Products the shop has and the catalogue does not name, left as they are. */
  untouched: Array<{ handle: string; title: string }>
}
