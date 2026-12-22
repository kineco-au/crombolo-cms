/**
 * What a commerce platform answers (story 565): the one interface pickers,
 * templates and the cart are built on, whichever platform a site sells through.
 * A site names one connector as `commerce` in `crombolo.config.ts`; Crombolo
 * holds references to the platform's products and never a copy of the catalogue.
 * docs/commerce.md.
 */

import type { Catalogue, StockOptions, StockReport } from './commerce-catalogue.ts'

/** Who is asking: prices, availability and language follow them. */
export interface CommerceContext {
  /** The page's culture, '' when the site has one language. */
  culture: string
  /** ISO 3166 country, for markets: prices and availability where the visitor is. */
  country?: string
  /** The visitor's address, on a call made for one visitor only, such as the cart's (story 572). */
  buyerIp?: string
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
  /** The description as the shop formats it; sanitised before a template sees it (story 567). */
  descriptionHtml?: string
  images: CommerceImage[]
  options: ProductOption[]
  variants: Variant[]
  priceRange: { min: Money; max: Money }
  /** Whether any variant can be bought. */
  available: boolean
  status: CommerceStatus
  tags: string[]
  /** Fields of the platform's own a site asks its connector for by name. */
  extra: Record<string, unknown>
}

/** A collection picker's value in a template: the collection and a page of its products. */
export interface CollectionWithProducts {
  collection: Collection
  products: CommercePage<Product>
}

/**
 * The country a culture's prices are in (story 567): its region (`es-ES` is Spain),
 * else what the site maps it, or its language, to; undefined for the shop's default.
 */
export function marketOf(
  culture: string | null | undefined,
  markets: Readonly<Record<string, string>> = {},
): string | undefined {
  if (!culture) return undefined
  const mapped =
    Object.entries(markets).find(([c]) => c.toLowerCase() === culture.toLowerCase())?.[1] ??
    Object.entries(markets).find(
      ([c]) => c.toLowerCase() === culture.split('-')[0]?.toLowerCase(),
    )?.[1]
  if (mapped) return mapped.toUpperCase()
  const region = culture.split('-')[1]
  return region && /^[A-Za-z]{2}$/.test(region) ? region.toUpperCase() : undefined
}

export interface Collection {
  id: string
  handle: string
  title: string
  description: string
  image?: CommerceImage
  extra: Record<string, unknown>
}

/**
 * Whether an item is for sale: `draft` is not yet published by the shop, and
 * `unlisted` is published but not offered on this site's storefront. A picker
 * marks both, and a page leaves them out.
 */
export type CommerceStatus = 'active' | 'draft' | 'unlisted'

/** What a picker lists: enough to name and show an item, no more. */
export interface CommerceItem {
  kind: CommerceKind
  id: string
  handle: string
  title: string
  status: CommerceStatus
  image?: CommerceImage
  /** A product's lowest price. */
  price?: Money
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

export const COMMERCE_SORTS = [
  'relevance',
  'title',
  'price-ascending',
  'price-descending',
  'newest',
] as const

export type CommerceSort = (typeof COMMERCE_SORTS)[number]

/**
 * A filter a listing offers (story 571), as the platform sets it up: `name` and each
 * `value` are short and stable, made for an address (`colour`, `red`).
 */
export interface CommerceFilter {
  name: string
  label: string
  kind: 'values' | 'range'
  /** For `values`: each with how many of the listing's products it holds. */
  values?: Array<{ value: string; label: string; count: number }>
  /** For `range`: the lowest and highest there are. */
  range?: { min: number; max: number }
}

/** Filter values chosen, by name; a range is `min-max`, either end left out. */
export type CommerceChoice = Record<string, string[]>

/** A range chosen as `min-max`, either end left out; undefined for one that is not. */
export function commerceRange(value: string): { min?: number; max?: number } | undefined {
  const match = /^(\d+(?:\.\d+)?)?-(\d+(?:\.\d+)?)?$/.exec(value.trim())
  if (!match || (match[1] === undefined && match[2] === undefined)) return undefined
  return {
    ...(match[1] === undefined ? {} : { min: Number(match[1]) }),
    ...(match[2] === undefined ? {} : { max: Number(match[2]) }),
  }
}

/** A page of a listing's products, with the filters the platform offers for it. */
export interface CommerceListingPage extends CommercePage<Product> {
  /** Left out by a platform offering none. */
  filters?: CommerceFilter[]
}

export interface ProductQuery extends CommercePaging {
  /** Words to match, as the platform's search matches them. */
  text?: string
  tags?: string[]
  /** A collection's handle. */
  collection?: string
  sort?: CommerceSort
  /** Filter values chosen; one the platform does not know is ignored, never refused. */
  filters?: CommerceChoice
}

export interface CommerceHandle {
  id: string
  handle: string
}

/** A variant to put in a cart, and how many. */
export interface CartLineInput {
  variantId: string
  quantity: number
}

/** A line's new quantity; 0 takes it out. */
export interface CartLineUpdate {
  id: string
  quantity: number
}

export interface CartLine {
  id: string
  quantity: number
  product: { id: string; handle: string; title: string }
  variant: {
    id: string
    title: string
    options: Record<string, string>
    price: Money
    image?: CommerceImage
  }
  /** What the line costs, its quantity times its price less any discount. */
  cost: Money
  /** Whether it can still be bought: a line sold out since it was added stays, saying so. */
  available: boolean
}

/**
 * The platform's cart (story 572): Crombolo holds its id in a cookie, and asks
 * for the rest. Payment, tax and shipping are the checkout's.
 */
export interface Cart {
  id: string
  lines: CartLine[]
  /** How many items, the lines' quantities summed. */
  quantity: number
  subtotal: Money
  total: Money
  discountCodes: { code: string; applicable: boolean }[]
  /** The platform's checkout for this cart; off the live site, Crombolo's own (story 738). */
  checkoutUrl: string
}

/** A line of a temporary order. */
export interface TemporaryOrderLine {
  /** The product's title, with the variant's where it has one. */
  title: string
  quantity: number
  /** What the line comes to; the lines add up to the subtotal wherever the shop's figures do. */
  price: Money
  product: CartLine['product']
  variant: CartLine['variant']
}

/**
 * What checking out off the live site makes in place of the shop's order (story 738), for the
 * site's template to draw: nothing was paid, and the shop was not told. Its figures are the
 * cart's; tax and shipping are the shop's checkout's.
 */
export interface TemporaryOrder {
  /** Null where the checkout was refused and no order was made: `soldOut` says of what. */
  id: string | null
  lines: TemporaryOrderLine[]
  quantity: number
  subtotal: Money
  /**
   * What was taken off, with every code that applied. A shop says what they took together, not
   * each: `amount` is that, or null where its totals do not show it. Null for no discount.
   */
  discount: { codes: string[]; amount: Money | null } | null
  total: Money
  /** The lines sold out since they were added, by title; empty for an order that was made. */
  soldOut: string[]
  /** The way back: the shop's page, or the cart's for a refused checkout. */
  shopUrl: string
}

/** A notice from the platform that something changed, once its signature is checked. */
export interface CommerceWebhook {
  topic: string
  /**
   * What changed, as far as the notice says. An item naming neither id nor handle
   * is every item of its kind, for a notice that cannot say which (story 569).
   */
  items: CommerceRef[]
  /** The platform's id for this delivery, the same on a retry: a repeat is ignored. */
  deliveryId?: string
}

/** The tag a page that read an item carries, for purging it from a CDN (story 568). */
export const commercePurgeTag = (kind: CommerceKind, id: string): string => `commerce-${kind}:${id}`

/** The request a webhook arrived in, as the connector needs it to check the signature. */
export interface CommerceWebhookRequest {
  headers: Headers
  /** The body exactly as sent: a signature is over its bytes. */
  body: string
}

/** What the site's member sign-in needs to sign a customer in through the shop (story 573). */
export interface CustomerSignInProvider {
  issuer: string
  clientId: string
  clientSecret?: string
  scopes?: readonly string[]
  /** On its sign-in button: "Sign in with {name}". */
  name?: string
  /** Whether signing out of the site ends the shop's own session too. */
  signOut?: boolean
}

export interface CustomerOrder {
  id: string
  /** The number the customer knows it by. */
  number: string
  /** ISO 8601. */
  date: string
  total: Money
  /** As the platform says it: "Paid", "Fulfilled". */
  status: string
  lines: Array<{ title: string; quantity: number; total?: Money }>
  /** The platform's own page for it. */
  url?: string
}

export interface CustomerAddress {
  id: string
  name?: string
  lines: string[]
  city?: string
  region?: string
  postcode?: string
  country?: string
  isDefault: boolean
}

/** A signed-in customer as the shop has them: read each time, never kept. */
export interface Customer {
  name: string
  email: string
  orders: CommercePage<CustomerOrder>
  addresses: CustomerAddress[]
}

/** A customer's sign-in through the shop: its provider, and calls made with their token. */
export interface CustomerSignIn {
  provider(): CustomerSignInProvider
  /** The customer the token is for, or null when the shop refuses it. */
  customer(token: string, call: CommerceCall): Promise<Customer | null>
  /** The cart made the customer's, its lines kept; null for a cart the shop no longer has. */
  identifyCart(cartId: string, token: string, call: CommerceCall): Promise<Cart | null>
}

export interface CommerceConnector {
  /** Story 573: signing customers in through the shop, where the platform offers it. */
  readonly customerSignIn?: CustomerSignIn
  /** The platform's name, in errors and on the Settings screen: "Shopify". */
  readonly name: string
  /** The store sold from, by its address: `my-shop.myshopify.com`; unset for one with none. */
  readonly store?: string
  /**
   * What it still needs before it works, said to a person, such as "Commerce needs an access
   * token"; undefined when nothing. Settings marks its card with it.
   */
  missing?(): string | undefined
  /** How long a call may take before it is given up; three seconds when unset. */
  readonly timeoutMs?: number
  /** Where its images are served from, so the back office may show them. */
  readonly imageOrigins?: readonly string[]
  /** Products and collections whose title matches, for a picker. */
  search(
    query: string,
    options: CommercePaging & {
      kinds?: CommerceKind[]
      /** Only products in the collection of this handle. */
      collection?: string
    },
    call: CommerceCall,
  ): Promise<CommercePage<CommerceItem>>
  /** The items named, in the order asked; one the platform no longer has is left out. */
  items(refs: CommerceRef[], call: CommerceCall): Promise<CommerceItem[]>
  /** The products named, in the order asked; one the platform no longer has is left out. */
  products(refs: CommerceRef[], call: CommerceCall): Promise<Product[]>
  /** A collection and a page of its products, or null if there is none by that reference. */
  collection(
    ref: CommerceRef,
    options: CommercePaging & { sort?: CommerceSort; filters?: CommerceChoice },
    call: CommerceCall,
  ): Promise<{ collection: Collection; products: CommerceListingPage } | null>
  /** Products matching a query, for listings and search, with the filters offered for them. */
  find(query: ProductQuery, call: CommerceCall): Promise<CommerceListingPage>
  /** Every handle of one kind, paged: for addresses and the sitemap. */
  handles(
    kind: CommerceKind,
    options: CommercePaging,
    call: CommerceCall,
  ): Promise<CommercePage<CommerceHandle>>
  /** A new cart holding `lines`. */
  createCart(lines: CartLineInput[], call: CommerceCall): Promise<Cart>
  /** The cart by its id, or null for one the platform no longer has (expired, or paid for). */
  cart(id: string, call: CommerceCall): Promise<Cart | null>
  /** Each of these calls answers the cart, or null for one the platform no longer has. */
  addLines(id: string, lines: CartLineInput[], call: CommerceCall): Promise<Cart | null>
  updateLines(id: string, lines: CartLineUpdate[], call: CommerceCall): Promise<Cart | null>
  removeLines(id: string, lineIds: string[], call: CommerceCall): Promise<Cart | null>
  /** Replaces the cart's codes; one that does not apply is kept, marked. */
  applyDiscountCodes(id: string, codes: string[], call: CommerceCall): Promise<Cart | null>
  /** The notice a webhook carries, or null when its signature does not hold. */
  verifyWebhook(
    request: CommerceWebhookRequest,
    call: Pick<CommerceCall, 'signal'>,
  ): Promise<CommerceWebhook | null>
  /**
   * Subscribes `address` to the platform's change notices, answering the topics
   * subscribed. Optional: a platform without it is subscribed by hand.
   */
  subscribeWebhooks?(address: string, call: Pick<CommerceCall, 'signal'>): Promise<string[]>
  /**
   * The platform's API version and when it stops being supported (stories 569, 574).
   * Optional: a platform without versions has none to report.
   */
  about?(call: Pick<CommerceCall, 'signal'>): Promise<CommerceAbout>
  /**
   * The change notices the platform sends, and where (story 574). Optional: without
   * it, Settings shows when each topic last arrived, and no more.
   */
  webhooks?(call: Pick<CommerceCall, 'signal'>): Promise<CommerceWebhooks>
  /**
   * For each SKU, the products holding a variant with it, drafts and products not on
   * the storefront included (story 575); an unknown SKU answers an empty list. Optional:
   * without it, pages cannot be matched to products by SKU.
   */
  bySkus?(skus: string[], call: CommerceCall): Promise<Map<string, CommerceItem[]>>
  /**
   * Writes a catalogue into the platform (story 578): products by handle created or
   * updated to it, a new variant's stock set, and nothing the catalogue does not name
   * changed. Optional: without it, `crombolo commerce stock` is refused. Not bound by
   * `timeoutMs`: a catalogue takes as long as it takes.
   */
  stock?(
    catalogue: Catalogue,
    options: StockOptions,
    call: Pick<CommerceCall, 'signal'>,
  ): Promise<StockReport>
}

/** A change notice the platform is set to send. */
export interface CommerceWebhookSubscription {
  /** As a notice names it, `products/update`. */
  topic: string
  /** Where it is sent. */
  address: string
}

/** The notices a site needs from its platform, and those the platform sends. */
export interface CommerceWebhooks {
  needed: string[]
  subscribed: CommerceWebhookSubscription[]
}

/** The API version a connector asks for, and what the platform says of it. */
export interface CommerceAbout {
  /** The version asked for. */
  version: string
  /** The version the platform answered with, when it is not the one asked for: no longer served. */
  served?: string
  /** The day the version stops being supported, `YYYY-MM-DD`, where the platform says. */
  supportedUntil?: string
}

export interface CommerceErrorOptions {
  cause?: unknown
  /** The platform is throttling: asked again after `retryAfterMs`, the call may answer. */
  busy?: boolean
  retryAfterMs?: number
}

/** A call to the platform that failed or ran over: never a hung request. */
export class CommerceError extends Error {
  readonly busy: boolean
  readonly retryAfterMs: number | undefined
  constructor(
    readonly platform: string,
    readonly call: string,
    message: string,
    options: CommerceErrorOptions = {},
  ) {
    super(`${platform}: ${call} ${message}`, { cause: options.cause })
    this.name = 'CommerceError'
    this.busy = options.busy ?? false
    this.retryAfterMs = options.retryAfterMs
  }
}

/** What a connector throws when its platform throttles it, for the caller to try again. */
export function commerceBusy(platform: string, call: string, retryAfterMs = 1000): CommerceError {
  return new CommerceError(platform, call, 'was refused: the shop is busy', {
    busy: true,
    retryAfterMs,
  })
}

export const COMMERCE_TIMEOUT_MS = 3000

/** The calls a connector may leave out. */
const OPTIONAL_CALLS = ['subscribeWebhooks', 'about', 'webhooks', 'bySkus', 'stock'] as const

/** Calls no page waits for, given longer than one: `stock` has only the caller's signal to end it. */
const CALL_LIMITS: Record<string, number> = {
  stock: Number.POSITIVE_INFINITY,
  subscribeWebhooks: 30_000,
}

const CALLS = [
  'search',
  'items',
  'products',
  'collection',
  'find',
  'handles',
  'createCart',
  'cart',
  'addLines',
  'updateLines',
  'removeLines',
  'applyDiscountCodes',
  'verifyWebhook',
] as const satisfies readonly (keyof CommerceConnector)[]

/** What is wrong with something named as a connector: an empty list when nothing is. */
export function commerceConnectorProblems(connector: unknown): string[] {
  if (typeof connector !== 'object' || connector === null) return ['it is not an object']
  const c = connector as Record<string, unknown>
  const problems: string[] = []
  if (typeof c.name !== 'string' || c.name.trim() === '') problems.push('it has no name')
  for (const call of CALLS) if (typeof c[call] !== 'function') problems.push(`it has no ${call}()`)
  for (const name of OPTIONAL_CALLS)
    if (c[name] !== undefined && typeof c[name] !== 'function')
      problems.push(`its ${name} is not a function`)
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
export interface BoundedCommerceOptions {
  /** Told of each call that failed or ran over; not of one its caller cancelled (story 574). */
  onFailure?: (failure: { call: string; message: string }) => void
}

export function boundedCommerce(
  connector: CommerceConnector,
  options: BoundedCommerceOptions = {},
): CommerceConnector {
  const ms = connector.timeoutMs ?? COMMERCE_TIMEOUT_MS
  const bound =
    (name: string, target: object = connector) =>
    (...args: unknown[]): Promise<unknown> => {
      const limit = Math.max(ms, CALL_LIMITS[name] ?? 0)
      const call = args.at(-1) as Partial<CommerceCall> | undefined
      const signals = [
        ...(Number.isFinite(limit) ? [AbortSignal.timeout(limit)] : []),
        ...(call?.signal ? [call.signal] : []),
      ]
      const signal = AbortSignal.any(signals)
      let reported = false
      const report = (error: CommerceError) => {
        if (reported || call?.signal?.aborted) return
        reported = true
        options.onFailure?.({ call: name, message: error.message })
      }
      const fail = (message: string, cause?: unknown) => {
        const error = new CommerceError(connector.name, name, message, { cause })
        report(error)
        return error
      }
      const stopped = () =>
        call?.signal?.aborted
          ? fail('was cancelled', call.signal.reason)
          : fail(`took longer than ${limit} ms`)
      if (signal.aborted) return Promise.reject(stopped())
      return new Promise((resolve, reject) => {
        const onAbort = () => reject(stopped())
        signal.addEventListener('abort', onAbort, { once: true })
        const method = (target as Record<string, unknown>)[name] as (
          ...a: unknown[]
        ) => Promise<unknown>
        Promise.resolve()
          .then(() => method.apply(target, [...args.slice(0, -1), { ...call, signal }]))
          .then(
            (value) => {
              if (signal.aborted) return reject(stopped())
              resolve(value)
            },
            (error: unknown) => {
              if (signal.aborted) return reject(stopped())
              if (error instanceof CommerceError) report(error)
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
  const wrapped: Record<string, unknown> = {
    name: connector.name,
    ...(connector.store ? { store: connector.store } : {}),
    timeoutMs: ms,
    ...(connector.imageOrigins ? { imageOrigins: connector.imageOrigins } : {}),
    ...(typeof connector.missing === 'function'
      ? { missing: connector.missing.bind(connector) }
      : {}),
  }
  for (const name of CALLS) wrapped[name] = bound(name)
  for (const name of OPTIONAL_CALLS)
    if (typeof connector[name] === 'function') wrapped[name] = bound(name)
  const customers = connector.customerSignIn
  if (customers)
    wrapped.customerSignIn = {
      provider: () => customers.provider(),
      customer: bound('customer', customers) as CustomerSignIn['customer'],
      identifyCart: bound('identifyCart', customers) as CustomerSignIn['identifyCart'],
    } satisfies CustomerSignIn
  return wrapped as unknown as CommerceConnector
}
