/**
 * What a commerce platform answers (story 565): the one interface pickers,
 * templates and the cart are built on, whichever platform a site sells through.
 * A site names one connector as `commerce` in `crombolo.config.ts`; Crombolo
 * holds references to the platform's products and never a copy of the catalogue.
 * docs/commerce.md.
 */

/** Who is asking: prices, availability and language follow them. */
export interface CommerceContext {
  /** The page's culture, '' when the site has one language. */
  culture: string
  /** ISO 3166 country, for markets: prices and availability where the visitor is. */
  country?: string
}

/** What every call is given besides its own arguments. */
export interface CommerceCall {
  context: CommerceContext
  /** Cancelled when the caller gives up, or when Crombolo's bound runs out. */
  signal: AbortSignal
}

export type CommerceKind = 'product' | 'collection'

/** A product or collection named by the platform's id, its handle, or both. */
export interface CommerceRef {
  kind: CommerceKind
  id?: string
  handle?: string
}

/** A decimal amount as the platform gives it ("19.95"), never a float. */
export interface Money {
  amount: string
  /** ISO 4217. */
  currency: string
}

export interface CommerceImage {
  url: string
  alt: string
  width?: number
  height?: number
}

export interface ProductOption {
  name: string
  values: string[]
}

export interface Variant {
  id: string
  sku?: string
  title: string
  /** The value of each option this variant is, by the option's name. */
  options: Record<string, string>
  price: Money
  compareAtPrice?: Money
  available: boolean
  image?: CommerceImage
}

export interface Product {
  id: string
  handle: string
  title: string
  /** Plain text. */
  description: string
  images: CommerceImage[]
  options: ProductOption[]
  variants: Variant[]
  priceRange: { min: Money; max: Money }
  /** Whether any variant can be bought. */
  available: boolean
  tags: string[]
  /** Fields of the platform's own a site asks its connector for by name. */
  extra: Record<string, unknown>
}

export interface Collection {
  id: string
  handle: string
  title: string
  description: string
  image?: CommerceImage
  extra: Record<string, unknown>
}

/** What a picker lists: enough to name and show an item, no more. */
export interface CommerceItem {
  kind: CommerceKind
  id: string
  handle: string
  title: string
  image?: CommerceImage
}

/** One page of a longer list; `next` is the cursor for the following one. */
export interface CommercePage<T> {
  items: T[]
  next?: string
}

export interface CommercePaging {
  /** At most this many items. */
  first: number
  /** A previous page's `next`. */
  after?: string
}

export type CommerceSort = 'relevance' | 'title' | 'price-ascending' | 'price-descending' | 'newest'

export interface ProductQuery extends CommercePaging {
  /** Words to match, as the platform's search matches them. */
  text?: string
  tags?: string[]
  /** A collection's handle. */
  collection?: string
  sort?: CommerceSort
}

export interface CommerceHandle {
  id: string
  handle: string
}

/** A notice from the platform that something changed, once its signature is checked. */
export interface CommerceWebhook {
  topic: string
  /** What changed, as far as the notice says. */
  items: CommerceRef[]
}

/** The request a webhook arrived in, as the connector needs it to check the signature. */
export interface CommerceWebhookRequest {
  headers: Headers
  /** The body exactly as sent: a signature is over its bytes. */
  body: string
}

export interface CommerceConnector {
  /** The platform's name, in errors and on the Settings screen: "Shopify". */
  readonly name: string
  /** How long a call may take before it is given up; three seconds when unset. */
  readonly timeoutMs?: number
  /** Products and collections whose title matches, for a picker. */
  search(
    query: string,
    options: CommercePaging & { kinds?: CommerceKind[] },
    call: CommerceCall,
  ): Promise<CommercePage<CommerceItem>>
  /** The items named, in the order asked; one the platform no longer has is left out. */
  items(refs: CommerceRef[], call: CommerceCall): Promise<CommerceItem[]>
  /** The products named, in the order asked; one the platform no longer has is left out. */
  products(refs: CommerceRef[], call: CommerceCall): Promise<Product[]>
  /** A collection and a page of its products, or null if there is none by that reference. */
  collection(
    ref: CommerceRef,
    options: CommercePaging & { sort?: CommerceSort },
    call: CommerceCall,
  ): Promise<{ collection: Collection; products: CommercePage<Product> } | null>
  /** Products matching a query, for listings and search. */
  find(query: ProductQuery, call: CommerceCall): Promise<CommercePage<Product>>
  /** Every handle of one kind, paged: for addresses and the sitemap. */
  handles(
    kind: CommerceKind,
    options: CommercePaging,
    call: CommerceCall,
  ): Promise<CommercePage<CommerceHandle>>
  /** The notice a webhook carries, or null when its signature does not hold. */
  verifyWebhook(
    request: CommerceWebhookRequest,
    call: Pick<CommerceCall, 'signal'>,
  ): Promise<CommerceWebhook | null>
}

/** A call to the platform that failed or ran over: never a hung request. */
export class CommerceError extends Error {
  constructor(
    readonly platform: string,
    readonly call: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`${platform}: ${call} ${message}`, options)
    this.name = 'CommerceError'
  }
}

export const COMMERCE_TIMEOUT_MS = 3000

const CALLS = [
  'search',
  'items',
  'products',
  'collection',
  'find',
  'handles',
  'verifyWebhook',
] as const satisfies readonly (keyof CommerceConnector)[]

/** What is wrong with something named as a connector: an empty list when nothing is. */
export function commerceConnectorProblems(connector: unknown): string[] {
  if (typeof connector !== 'object' || connector === null) return ['it is not an object']
  const c = connector as Record<string, unknown>
  const problems: string[] = []
  if (typeof c.name !== 'string' || c.name.trim() === '') problems.push('it has no name')
  for (const call of CALLS) if (typeof c[call] !== 'function') problems.push(`it has no ${call}()`)
  if (c.timeoutMs !== undefined && !(typeof c.timeoutMs === 'number' && c.timeoutMs > 0))
    problems.push('its timeoutMs is not a number of milliseconds')
  return problems
}

/**
 * The connector with every call bounded: each runs with a signal that fires
 * when the caller's does or when the connector's time runs out, and settles by
 * then, whether or not the connector honours the signal. A call that throws,
 * rejects or runs over is a `CommerceError` naming the platform and the call.
 */
export function boundedCommerce(connector: CommerceConnector): CommerceConnector {
  const ms = connector.timeoutMs ?? COMMERCE_TIMEOUT_MS
  const bound =
    (name: (typeof CALLS)[number]) =>
    (...args: unknown[]): Promise<unknown> => {
      const call = args.at(-1) as Partial<CommerceCall> | undefined
      const signals = [AbortSignal.timeout(ms), ...(call?.signal ? [call.signal] : [])]
      const signal = AbortSignal.any(signals)
      const fail = (message: string, cause?: unknown) =>
        new CommerceError(connector.name, name, message, { cause })
      const stopped = () =>
        call?.signal?.aborted
          ? fail('was cancelled', call.signal.reason)
          : fail(`took longer than ${ms} ms`)
      if (signal.aborted) return Promise.reject(stopped())
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(stopped())
        signal.addEventListener('abort', onAbort, { once: true })
        const method = connector[name] as (...a: unknown[]) => Promise<unknown>
        Promise.resolve()
          .then(() => method.apply(connector, [...args.slice(0, -1), { ...call, signal }]))
          .then(
            (value) => {
              if (signal.aborted) return reject(stopped())
              resolve(value)
            },
            (error: unknown) => {
              if (signal.aborted) return reject(stopped())
              reject(
                error instanceof CommerceError
                  ? error
                  : fail(
                      `failed: ${error instanceof Error ? error.message : String(error)}`,
                      error,
                    ),
              )
            },
          )
          .finally(() => signal.removeEventListener('abort', onAbort))
      })
    }
  const wrapped: Record<string, unknown> = { name: connector.name, timeoutMs: ms }
  for (const name of CALLS) wrapped[name] = bound(name)
  return wrapped as unknown as CommerceConnector
}
