/**
 * What a render reads from the shop, kept by each node (story 568): an answer is
 * used for `freshMs`, then asked for again; when the shop fails or is slow, an
 * answer up to a day old is used instead. A webhook drops what it names on every
 * node, through the `commerce` cache instruction. docs/commerce.md, "Freshness".
 */
import {
  type Collection,
  type CommerceAbout,
  type CommerceChoice,
  type CommerceConnector,
  type CommerceContext,
  type CommerceKind,
  type CommerceListingPage,
  type CommercePage,
  type CommercePaging,
  type CommerceRef,
  type CommerceSort,
  commercePurgeTag,
  type Product,
  type ProductQuery,
} from '@crombolo/core'
import { sanitiseHtml } from '@crombolo/render'

export const COMMERCE_STALE_MS = 24 * 60 * 60_000

/** An answer, the purge tags of what it holds, and whether it is older than it should be. */
export interface CommerceRead<T> {
  value: T
  tags: string[]
  stale: boolean
}

export interface CommerceCacheOptions {
  freshMs: number
  entries: number
  staleMs?: number
  now?: () => number
}

export type CollectionAnswer = { collection: Collection; products: CommerceListingPage } | null

type Held = { kind: CommerceKind; id: string; handle: string }

interface Entry {
  value: unknown
  at: number
  expired: boolean
  /** Each item the answer holds. */
  items: Held[]
  /** What was asked for, so a webhook naming one the shop did not have is heard too. */
  asked: CommerceRef[]
  tags: string[]
}

const tagsOf = (items: Held[]) => items.map((item) => commercePurgeTag(item.kind, item.id))
/** A reference naming neither id nor handle stands for every item of its kind (story 569). */
const every = (ref: CommerceRef) => !ref.id && !ref.handle
const holds = (held: Held, ref: CommerceRef) =>
  held.kind === ref.kind &&
  (every(ref) || (ref.id ? held.id === ref.id : held.handle === ref.handle))
const product = (p: Product): Held => ({ kind: 'product', id: p.id, handle: p.handle })

/** A product with the shop's description markup made safe, before anything reads it (story 567). */
const cleaned = (product: Product): Product =>
  product.descriptionHtml === undefined
    ? product
    : { ...product, descriptionHtml: sanitiseHtml(product.descriptionHtml) }

export class CommerceCache {
  readonly #connector: CommerceConnector
  readonly #freshMs: number
  readonly #staleMs: number
  readonly #limit: number
  readonly #now: () => number
  readonly #entries = new Map<string, Entry>()
  readonly #pending = new Map<string, Promise<unknown>>()
  #lastExpiry = Number.NEGATIVE_INFINITY

  constructor(connector: CommerceConnector, options: CommerceCacheOptions) {
    this.#connector = connector
    this.#freshMs = options.freshMs
    this.#staleMs = options.staleMs ?? COMMERCE_STALE_MS
    this.#limit = options.entries
    this.#now = options.now ?? Date.now
  }

  get size(): number {
    return this.#entries.size
  }

  /** The products named, in order; one the shop no longer has is left out. */
  products(refs: CommerceRef[], context: CommerceContext): Promise<CommerceRead<Product[]>> {
    const key = JSON.stringify(['products', refs, context.culture, context.country ?? ''])
    return this.#read(
      key,
      (signal) =>
        this.#connector.products(refs, { context, signal }).then((found) => found.map(cleaned)),
      (products) => ({ items: products.map(product), asked: refs }),
    )
  }

  /** A collection and a page of its products, or null when the shop has none by that reference. */
  collection(
    ref: CommerceRef,
    options: CommercePaging & { sort?: CommerceSort; filters?: CommerceChoice },
    context: CommerceContext,
  ): Promise<CommerceRead<CollectionAnswer>> {
    const key = JSON.stringify(['collection', ref, options, context.culture, context.country ?? ''])
    return this.#read(
      key,
      (signal) =>
        this.#connector.collection(ref, options, { context, signal }).then((answer) =>
          answer
            ? {
                ...answer,
                products: { ...answer.products, items: answer.products.items.map(cleaned) },
              }
            : answer,
        ),
      (answer) =>
        answer
          ? {
              items: [
                { kind: 'collection', id: answer.collection.id, handle: answer.collection.handle },
                ...answer.products.items.map(product),
              ],
              asked: [ref],
            }
          : { items: [], asked: [ref] },
    )
  }

  /** Products for a query, with the filters offered for them (story 571). */
  find(query: ProductQuery, context: CommerceContext): Promise<CommerceRead<CommerceListingPage>> {
    const key = JSON.stringify(['find', query, context.culture, context.country ?? ''])
    return this.#read(
      key,
      (signal) =>
        this.#connector
          .find(query, { context, signal })
          .then((page) => ({ ...page, items: page.items.map(cleaned) })),
      (page) => ({
        items: page.items.map(product),
        asked: query.collection ? [{ kind: 'collection', handle: query.collection }] : [],
      }),
    )
  }

  /**
   * Marks every answer holding one of `items` as needing to be asked for again: it is
   * still used if the shop then fails. Answers the purge tags of the items, by the ids
   * this node knows for a handle.
   */
  expire(items: CommerceRef[]): string[] {
    this.#lastExpiry = this.#now()
    const tags = new Set(
      items.flatMap((item) => (item.id ? [commercePurgeTag(item.kind, item.id)] : [])),
    )
    for (const entry of this.#entries.values()) {
      for (const item of items) {
        const found = entry.items.filter((held) => holds(held, item))
        const asked = entry.asked.some(
          (ref) =>
            ref.kind === item.kind &&
            (every(item) ||
              (item.id !== undefined && ref.id === item.id) ||
              (item.handle !== undefined && ref.handle === item.handle)),
        )
        if (found.length === 0 && !asked) continue
        entry.expired = true
        for (const held of found) tags.add(commercePurgeTag(held.kind, held.id))
      }
    }
    return [...tags]
  }

  async #read<T>(
    key: string,
    fetch: (signal: AbortSignal) => Promise<T>,
    describe: (value: T) => { items: Held[]; asked: CommerceRef[] },
  ): Promise<CommerceRead<T>> {
    const entry = this.#entries.get(key)
    const now = this.#now()
    if (entry && !entry.expired && now - entry.at < this.#freshMs) {
      this.#touch(key, entry)
      return { value: entry.value as T, tags: entry.tags, stale: false }
    }
    try {
      const value = (await this.#shared(key, fetch, describe)) as T
      const stored = this.#entries.get(key)
      return { value, tags: stored?.tags ?? tagsOf(describe(value).items), stale: false }
    } catch (error) {
      if (entry && now - entry.at < this.#staleMs)
        return { value: entry.value as T, tags: entry.tags, stale: true }
      throw error
    }
  }

  /** One call for an answer, however many reads ask for it at once. */
  #shared<T>(
    key: string,
    fetch: (signal: AbortSignal) => Promise<T>,
    describe: (value: T) => { items: Held[]; asked: CommerceRef[] },
  ): Promise<T> {
    const running = this.#pending.get(key)
    if (running) return running as Promise<T>
    const started = this.#now()
    const call = fetch(new AbortController().signal)
      .then((value) => {
        const { items, asked } = describe(value)
        // Asked before a webhook said something changed: kept for a failing shop, not as fresh.
        const expired = started <= this.#lastExpiry
        this.#touch(key, { value, at: started, expired, items, asked, tags: tagsOf(items) })
        return value
      })
      .finally(() => this.#pending.delete(key))
    this.#pending.set(key, call)
    return call
  }

  #touch(key: string, entry: Entry) {
    this.#entries.delete(key)
    if (this.#limit <= 0) return
    this.#entries.set(key, entry)
    while (this.#entries.size > this.#limit) {
      const oldest = this.#entries.keys().next().value
      if (oldest === undefined) break
      this.#entries.delete(oldest)
    }
  }
}

/** The items a `commerce` cache instruction names; anything unreadable left out. Pure. */
export function commerceItemsOf(payload: Record<string, unknown>): CommerceRef[] {
  if (!Array.isArray(payload.items)) return []
  return payload.items.flatMap((item): CommerceRef[] => {
    if (typeof item !== 'object' || item === null) return []
    const { kind, id, handle } = item as Record<string, unknown>
    if (kind !== 'product' && kind !== 'collection') return []
    const ref: CommerceRef = {
      kind,
      ...(typeof id === 'string' && id ? { id } : {}),
      ...(typeof handle === 'string' && handle ? { handle } : {}),
    }
    return [ref]
  })
}

/**
 * Asks the platform once, at start, which API version it serves (story 569): one it no
 * longer serves is logged, and answered for Settings, Commerce (574). Never throws.
 */
export async function checkCommerceVersion(
  connector: CommerceConnector,
  log: { warning(message: string, properties: Record<string, unknown>): void },
): Promise<CommerceAbout | null> {
  try {
    const about = (await connector.about?.({ signal: AbortSignal.timeout(10_000) })) ?? null
    if (about?.served && about.served !== about.version)
      log.warning(
        '{platform} no longer serves version {version}; it answered with {served}. Set the version the site asks for to a supported one.',
        { platform: connector.name, version: about.version, served: about.served },
      )
    return about
  } catch {
    return null
  }
}
