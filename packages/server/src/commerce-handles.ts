/**
 * The shop's handles (story 570): read whole when the index is empty and once a day,
 * and again for each product a notice names. A handle that changed for an id the
 * index knew is redirected from its old address beneath every published Product
 * catalogue, as a renamed page is.
 */
import {
  type CommerceConnector,
  type CommerceRef,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
} from '@crombolo/core'
import {
  CommerceHandleRepository,
  type CommerceRename,
  type Db,
  RedirectRepository,
} from '@crombolo/data'
import type { PublishedCache } from '@crombolo/render'
import { logger } from './logging.ts'

const log = logger('Commerce')

const PAGE = 250
const DAY_MS = 24 * 60 * 60_000

export interface CommerceHandleIndexOptions {
  db: Db
  shop: CommerceConnector
  cache: PublishedCache
  /** Tells every node the redirects changed, so each snapshot is built again. */
  instruct?: () => Promise<unknown>
}

const call = () => ({ context: { culture: '' }, signal: new AbortController().signal })

export class CommerceHandleIndex {
  readonly #options: CommerceHandleIndexOptions
  readonly #handles: CommerceHandleRepository
  #timer: ReturnType<typeof setInterval> | undefined
  #reading: Promise<{ products: number; removed: number }> | undefined

  constructor(options: CommerceHandleIndexOptions) {
    this.#options = options
    this.#handles = new CommerceHandleRepository(options.db)
  }

  /** The product a handle names, by the index alone. */
  async productAt(handle: string): Promise<{ id: string; handle: string } | undefined> {
    const row = await this.#handles.byHandle('product', handle)
    return row ? { id: row.id, handle: row.handle } : undefined
  }

  /** Reads the whole index now if it is empty, and again every day. */
  start(): void {
    if (this.#timer) return
    void this.#handles
      .count('product')
      .then((n) => (n === 0 ? this.readAll() : undefined))
      .catch((error: unknown) =>
        log.warning("The shop's handles could not be read: {error}", { error }),
      )
    this.#timer = setInterval(
      () =>
        void this.readAll().catch((error: unknown) =>
          log.warning("The shop's handles could not be read: {error}", { error }),
        ),
      DAY_MS,
    )
    this.#timer.unref?.()
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = undefined
  }

  /** Every handle the shop offers, written; those it no longer offers taken out. */
  readAll(): Promise<{ products: number; removed: number }> {
    this.#reading ??= this.#readAll().finally(() => {
      this.#reading = undefined
    })
    return this.#reading
  }

  async #readAll(): Promise<{ products: number; removed: number }> {
    const started = new Date(Date.now() - 1000)
    let after: string | undefined
    let products = 0
    const renames: CommerceRename[] = []
    do {
      const page = await this.#options.shop.handles(
        'product',
        { first: PAGE, ...(after ? { after } : {}) },
        call(),
      )
      renames.push(
        ...(await this.#handles.put(page.items.map((item) => ({ kind: 'product', ...item })))),
      )
      products += page.items.length
      after = page.next
    } while (after)
    const removed = await this.#handles.removeUnseen('product', started)
    await this.#redirect(renames)
    return { products, removed }
  }

  /** What a notice names, read again: written when offered, taken out when not. */
  async noticed(items: readonly CommerceRef[]): Promise<void> {
    const products = items.filter((item) => item.kind === 'product')
    if (products.some((item) => !item.id && !item.handle)) {
      await this.readAll()
      return
    }
    if (products.length === 0) return
    const found = await this.#options.shop.items([...products], call())
    const offered = found.filter((item) => item.kind === 'product' && item.status === 'active')
    const renames = await this.#handles.put(
      offered.map((item) => ({ kind: 'product', id: item.id, handle: item.handle })),
    )
    const kept = new Set(offered.map((item) => item.id))
    const gone: string[] = []
    for (const item of products) {
      const id =
        item.id ??
        (item.handle ? (await this.#handles.byHandle('product', item.handle))?.id : undefined)
      if (id && !kept.has(id)) gone.push(id)
    }
    await this.#handles.remove('product', gone)
    await this.#redirect(renames)
  }

  /** A renamed product's old address beneath each catalogue, sent to its new one. */
  async #redirect(renames: readonly CommerceRename[]): Promise<void> {
    if (renames.length === 0) return
    const { cache } = this.#options
    const snapshot = await cache.snapshot()
    const catalogues = new Set<string>()
    for (const view of snapshot.views.values())
      for (const content of view.byKey.values())
        if (content.contentType.alias === PRODUCT_CATALOGUE_TYPE_ALIAS) catalogues.add(content.key)
    const redirects = new RedirectRepository(this.#options.db)
    for (const key of catalogues)
      for (const route of await cache.routes(key)) {
        const page = await cache.byKey(key, route.culture)
        if (!page || page.url === '#') continue
        const base = route.path.replace(/\/+$/, '')
        const url = page.url.replace(/\/+$/, '')
        for (const rename of renames)
          await redirects.save({
            source: 'tracked',
            matchKind: 'exact',
            pattern: `${base}/${rename.from}`,
            rootKey: route.rootKey,
            culture: route.culture,
            targetKind: 'path',
            target: `${url}/${rename.to}`,
            statusCode: 301,
            sortOrder: 0,
          })
      }
    if (catalogues.size === 0) return
    await this.#options.instruct?.()
    cache.invalidate()
  }
}
