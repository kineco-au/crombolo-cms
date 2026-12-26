/**
 * A sample commerce platform (story 565): fourteen products in two collections,
 * held in memory, answering as a real connector does. A site names it as
 * `commerce` to build pickers and templates before it has a store; the suite
 * runs the conformance checks against it. docs/commerce.md, "The sample connector".
 */
import {
  type Cart,
  type CartLineInput,
  type Catalogue,
  type CatalogueCollection,
  type CatalogueProduct,
  type CatalogueVariant,
  type Collection,
  type CommerceCall,
  type CommerceChoice,
  type CommerceConnector,
  type CommerceContext,
  CommerceError,
  type CommerceFilter,
  type CommerceItem,
  type CommerceKind,
  type CommercePage,
  type CommercePaging,
  type CommerceRef,
  type CommerceWebhook,
  type CommerceWebhookRequest,
  type CustomerSignIn,
  catalogueProblems,
  commerceBusy,
  commerceRange,
  type Money,
  type Product,
  type ProductQuery,
  type StockedProduct,
  type StockedVariant,
  type StockReport,
  type Variant,
} from '@crombolo/core'

export interface SampleMarket {
  currency: string
  /** Prices in this market are the catalogue's times this, to the cent. */
  rate: number
}

export interface SampleCommerceOptions {
  /** The catalogue's currency. AUD by default. */
  currency?: string
  /** Prices by the visitor's country (ISO 3166), for trying markets out. */
  markets?: Record<string, SampleMarket>
  /** The secret webhooks are signed with; `signSampleWebhook` signs with the same. */
  webhookSecret?: string
  timeoutMs?: number
  /** Asked before every call: a number of milliseconds makes the call refused as busy. */
  busy?: () => number | undefined
  /** Where `subscribeWebhooks` records each address it is given. */
  subscribed?: Set<string>
  /** The carts, by id: a test deletes one to stand for a cart paid for. */
  carts?: Map<string, SampleCart>
  /** SKUs sold out since the catalogue was written, checked as each cart is read. */
  soldOut?: Set<string>
  /** How long a cart lasts after its last change: ten days by default. */
  cartTtlMs?: number
  now?: () => number
  /** Story 576: the products and collections sold; the sample's coffee unless given. */
  catalogue?: SampleCatalogue
  /**
   * Story 573: customers sign in through this issuer. The sample reads who a token is
   * for from its claims without checking its signature, as no real shop would: a
   * token that is not a JWT, or has expired, is refused.
   */
  customers?: {
    issuer: string
    clientId: string
    clientSecret?: string
    signOut?: boolean
  }
}

/** A cart as the sample keeps it. */
export interface SampleCart {
  id: string
  lines: { id: string; sku: string; quantity: number }[]
  codes: string[]
  changedAt: number
  /** The customer it was made theirs, by their e-mail (story 573). */
  customer?: string
}

/** The discount code the sample takes: ten per cent off. */
export const SAMPLE_DISCOUNT_CODE = 'SAMPLE10'
export const SAMPLE_CHECKOUT = 'https://checkout.sample.invalid/cart/'

export const SAMPLE_WEBHOOK_SECRET = 'sample-webhook-secret'
export const SAMPLE_SIGNATURE_HEADER = 'x-sample-hmac-sha256'
export const SAMPLE_TOPIC_HEADER = 'x-sample-topic'
export const SAMPLE_DELIVERY_HEADER = 'x-sample-webhook-id'
/** The version `about` answers: the sample has one, and it never ends. */
export const SAMPLE_VERSION = '1'

/** The topics `subscribeWebhooks` answers. */
export const SAMPLE_TOPICS = ['products/update', 'collections/update'] as const

/** A variant as the sample keeps it: a catalogue's (story 578). */
export type SampleVariant = CatalogueVariant

/**
 * A product as the sample keeps it, in one collection, by handle. Its `image` is shown
 * when it is an address (`https:`, `/`, `data:`); a path, for stocking a real shop, and
 * none draw a plain square with its name on it.
 */
export interface SampleProduct extends CatalogueProduct {
  tags: readonly string[]
  created: number
}

/** A collection as the sample keeps it. */
export type SampleCollection = CatalogueCollection

/** Story 576: what a sample shop sells, in place of its coffee; a catalogue (story 578). */
export type SampleCatalogue = Catalogue

const COFFEE_COLLECTIONS: readonly SampleCollection[] = [
  {
    handle: 'coffee',
    title: 'Coffee',
    description: 'Beans roasted each week, whole or ground.',
  },
  {
    handle: 'kitchen',
    title: 'Kitchen',
    description: 'What to brew it with, and drink it from.',
  },
]

const bag = (sku: string, small: number, large: number, available = true): SampleVariant[] => [
  { title: '250 g', sku: `${sku}-250`, price: small, available },
  { title: '1 kg', sku: `${sku}-1000`, price: large, available },
]

const COFFEE: readonly SampleProduct[] = [
  {
    handle: 'house-blend-coffee',
    title: 'House blend coffee',
    description: 'Chocolate and toasted nuts: the blend we drink ourselves.',
    collection: 'coffee',
    tags: ['blend', 'espresso', 'filter'],
    option: 'Size',
    variants: bag('HOUSE', 16, 52),
    extra: { origin: 'Brazil and Colombia' },
    created: 1,
  },
  {
    handle: 'colombia-coffee',
    title: 'Colombia single origin coffee',
    description: 'Red apple and caramel, from a cooperative in Huila.',
    collection: 'coffee',
    tags: ['single-origin', 'filter'],
    option: 'Size',
    variants: bag('COL', 19, 64),
    extra: { origin: 'Colombia' },
    created: 2,
  },
  {
    handle: 'ethiopia-coffee',
    title: 'Ethiopia single origin coffee',
    description: 'Jasmine and bergamot, washed, from Yirgacheffe.',
    collection: 'coffee',
    tags: ['single-origin', 'filter'],
    option: 'Size',
    variants: [
      { title: '250 g', sku: 'ETH-250', price: 21, compareAt: 24 },
      { title: '1 kg', sku: 'ETH-1000', price: 70, available: false },
    ],
    extra: { origin: 'Ethiopia' },
    created: 3,
  },
  {
    handle: 'decaf-coffee',
    title: 'Decaf coffee',
    description: 'Decaffeinated with water alone, and still sweet.',
    collection: 'coffee',
    tags: ['decaf', 'espresso'],
    option: 'Size',
    variants: bag('DECAF', 17, 56),
    extra: { origin: 'Peru' },
    created: 4,
  },
  {
    handle: 'espresso-blend-coffee',
    title: 'Espresso blend coffee',
    description: 'Dark chocolate and molasses, roasted for milk.',
    collection: 'coffee',
    tags: ['blend', 'espresso'],
    option: 'Size',
    variants: bag('ESP', 16, 50),
    extra: { origin: 'Brazil, Guatemala and India' },
    created: 5,
  },
  {
    handle: 'cold-brew-coffee',
    title: 'Cold brew coffee pack',
    description: 'Coarse ground, in bags that steep overnight.',
    collection: 'coffee',
    tags: ['cold-brew'],
    variants: [{ title: 'Default', sku: 'COLD-6', price: 18, available: false }],
    created: 6,
  },
  {
    handle: 'pour-over-dripper',
    title: 'Pour-over dripper',
    description: 'Porcelain, for one or two cups.',
    collection: 'kitchen',
    tags: ['brewing', 'filter'],
    option: 'Colour',
    variants: [
      { title: 'White', sku: 'DRIP-W', price: 38 },
      { title: 'Black', sku: 'DRIP-B', price: 38 },
    ],
    created: 7,
  },
  {
    handle: 'ceramic-mug',
    title: 'Ceramic mug',
    description: 'Thrown by hand; each one a little different.',
    collection: 'kitchen',
    tags: ['cups'],
    option: 'Colour',
    variants: [
      { title: 'Sand', sku: 'MUG-S', price: 32 },
      { title: 'Slate', sku: 'MUG-G', price: 32, available: false },
    ],
    created: 8,
  },
  {
    handle: 'glass-carafe',
    title: 'Glass carafe',
    description: 'Holds 600 ml, and goes in the dishwasher.',
    collection: 'kitchen',
    tags: ['brewing', 'filter'],
    variants: [{ title: 'Default', sku: 'CARAFE', price: 45, available: false }],
    created: 9,
  },
  {
    handle: 'burr-grinder',
    title: 'Burr coffee grinder',
    description: 'Steel burrs, forty settings, from espresso to French press.',
    collection: 'kitchen',
    tags: ['brewing', 'espresso', 'filter'],
    variants: [{ title: 'Default', sku: 'GRIND', price: 249, compareAt: 299 }],
    created: 10,
  },
  {
    handle: 'gooseneck-kettle',
    title: 'Gooseneck kettle',
    description: 'A slow, steady pour, and a thermometer in the lid.',
    collection: 'kitchen',
    tags: ['brewing', 'filter'],
    variants: [{ title: 'Default', sku: 'KETTLE', price: 89 }],
    created: 11,
  },
  {
    handle: 'seasonal-blend-coffee',
    title: 'Seasonal blend coffee',
    description: 'Next season’s blend, still being cupped.',
    collection: 'coffee',
    tags: ['blend', 'filter'],
    option: 'Size',
    variants: bag('SEASON', 18, 60),
    created: 13,
    status: 'draft',
  },
  {
    handle: 'wholesale-coffee',
    title: 'Wholesale coffee, 5 kg',
    description: 'For cafés with an account; not sold on the site.',
    collection: 'coffee',
    tags: ['blend', 'wholesale'],
    variants: [{ title: 'Default', sku: 'WHOLE-5000', price: 210 }],
    created: 14,
    status: 'unlisted',
  },
  {
    handle: 'tea-towel',
    title: 'Linen tea towel',
    description: 'For the drying up afterwards.',
    collection: 'kitchen',
    tags: ['kitchen'],
    variants: [{ title: 'Default', sku: 'TOWEL', price: 14 }],
    created: 12,
  },
]

const productId = (handle: string) => `sample:product:${handle}`
const collectionId = (handle: string) => `sample:collection:${handle}`
/** Whether the sample can show an image: an address, not a file. */
const isShown = (src: string | undefined): src is string =>
  src !== undefined && /^(https?:|\/|data:)/.test(src)
/** A plain square with the product's name on it, so the sample needs no image host. */
const imageOf = (handle: string, title: string, src?: string) => {
  if (isShown(src)) return { url: src, alt: title, width: 1200, height: 1200 }
  const hue = [...handle].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 360
  const name = title.replace(/[&<>"]/g, '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200"><rect width="1200" height="1200" fill="hsl(${hue} 35% 82%)"/><text x="600" y="620" font-family="sans-serif" font-size="64" text-anchor="middle" fill="hsl(${hue} 40% 25%)">${name}</text></svg>`
  return {
    url: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    alt: title,
    width: 1200,
    height: 1200,
  }
}

const words = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Every word of the query is the start of a word of the text. */
const matches = (text: string, query: string) => {
  const have = words(text)
  const want = words(query)
  return want.length > 0 && want.every((w) => have.some((h) => h.startsWith(w)))
}

const page = <T>(all: T[], { first, after }: CommercePaging): CommercePage<T> => {
  const start = after === undefined ? 0 : Number(after)
  if (!Number.isInteger(start) || start < 0) throw new Error(`"${after}" is not a cursor`)
  const end = start + Math.max(0, first)
  const items = all.slice(start, end)
  return end < all.length ? { items, next: String(end) } : { items }
}

const stopIfCancelled = (signal: AbortSignal) => {
  if (signal.aborted) throw signal.reason ?? new Error('cancelled')
}

const offered = (p: SampleProduct) => (p.status ?? 'active') === 'active'

const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const lowest = (p: SampleProduct) => Math.min(...p.variants.map((v) => v.price))
/** Sold out when marked so, or when it keeps a stock of none. */
const variantAvailable = (v: CatalogueVariant) =>
  v.available ?? (v.stock === undefined || v.stock > 0)
const inStock = (p: SampleProduct) => p.variants.some(variantAvailable)
const stockValue = (p: SampleProduct) => (inStock(p) ? 'in-stock' : 'out-of-stock')

/** Story 571: availability, each option and a price range, counted over a listing's products. */
function filtersOf(products: readonly SampleProduct[]): CommerceFilter[] {
  if (products.length === 0) return []
  const count = (
    values: Map<string, { label: string; count: number }>,
    value: string,
    label: string,
  ) => {
    const seen = values.get(value)
    if (seen) seen.count += 1
    else values.set(value, { label, count: 1 })
  }
  const stock = new Map<string, { label: string; count: number }>()
  for (const p of products) count(stock, stockValue(p), inStock(p) ? 'In stock' : 'Out of stock')
  const options = new Map<
    string,
    { label: string; values: Map<string, { label: string; count: number }> }
  >()
  for (const p of products) {
    if (!p.option) continue
    const name = slug(p.option)
    const option = options.get(name) ?? { label: p.option, values: new Map() }
    options.set(name, option)
    for (const title of new Set(p.variants.map((v) => v.title)))
      count(option.values, slug(title), title)
  }
  const listed = (values: Map<string, { label: string; count: number }>) =>
    [...values].map(([value, { label, count }]) => ({ value, label, count }))
  const prices = products.map(lowest)
  return [
    { name: 'available', label: 'Availability', kind: 'values', values: listed(stock) },
    ...[...options].map(
      ([name, option]): CommerceFilter => ({
        name,
        label: option.label,
        kind: 'values',
        values: listed(option.values),
      }),
    ),
    {
      name: 'price',
      label: 'Price',
      kind: 'range',
      range: { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) },
    },
  ]
}

/** The products a choice keeps; a name or value the listing does not offer is ignored. */
function chosenOf(
  products: readonly SampleProduct[],
  choice: CommerceChoice | undefined,
): SampleProduct[] {
  if (!choice) return [...products]
  const offeredFilters = new Map(filtersOf(products).map((f) => [f.name, f]))
  const tests: Array<(p: SampleProduct) => boolean> = []
  for (const [name, wanted] of Object.entries(choice)) {
    const filter = offeredFilters.get(name)
    if (!filter) continue
    if (filter.kind === 'range') {
      const range = wanted.map(commerceRange).find((r) => r !== undefined)
      if (range)
        tests.push(
          (p) => lowest(p) >= (range.min ?? -Infinity) && lowest(p) <= (range.max ?? Infinity),
        )
      continue
    }
    const known = wanted.filter((v) => filter.values?.some((offered) => offered.value === v))
    if (known.length === 0) continue
    tests.push((p) =>
      name === 'available'
        ? known.includes(stockValue(p))
        : p.option !== undefined &&
          slug(p.option) === name &&
          p.variants.some((v) => known.includes(slug(v.title))),
    )
  }
  return products.filter((p) => tests.every((test) => test(p)))
}

/** A webhook body signed as the sample platform signs one, for tests and the demo. */
export async function signSampleWebhook(
  topic: string,
  body: string,
  secret: string = SAMPLE_WEBHOOK_SECRET,
  deliveryId: string = crypto.randomUUID(),
): Promise<CommerceWebhookRequest> {
  const headers = new Headers({
    [SAMPLE_TOPIC_HEADER]: topic,
    [SAMPLE_SIGNATURE_HEADER]: await hmac(secret, body),
    [SAMPLE_DELIVERY_HEADER]: deliveryId,
    'content-type': 'application/json',
  })
  return { headers, body }
}

async function hmac(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return Buffer.from(signature).toString('base64')
}

function sameText(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  if (left.length !== right.length) return false
  let difference = 0
  for (let i = 0; i < left.length; i++) difference |= (left[i] ?? 0) ^ (right[i] ?? 0)
  return difference === 0
}

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** The sample platform: fourteen products in a Coffee and a Kitchen collection. */
export function sampleCommerce(options: SampleCommerceOptions = {}): CommerceConnector {
  // Kept as the shop's own, so `stock` can change them (story 578).
  const given = options.catalogue?.products ?? COFFEE
  const CATALOGUE: SampleProduct[] = given.map((p, i) => ({
    ...p,
    tags: [...(p.tags ?? [])],
    created: p.created ?? given.length - i,
  }))
  const COLLECTIONS: CatalogueCollection[] = [
    ...(options.catalogue?.collections ?? COFFEE_COLLECTIONS),
  ]
  const currency = options.currency ?? 'AUD'
  const secret = options.webhookSecret ?? SAMPLE_WEBHOOK_SECRET
  const subscribed = options.subscribed ?? new Set<string>()

  const money = (amount: number, context: CommerceContext): Money => {
    const market = context.country ? options.markets?.[context.country.toUpperCase()] : undefined
    const value = market ? Math.round(amount * market.rate * 100) / 100 : amount
    return { amount: value.toFixed(2), currency: market?.currency ?? currency }
  }

  const toProduct = (sample: SampleProduct, context: CommerceContext): Product => {
    const variants: Variant[] = sample.variants.map((v) => ({
      id: `sample:variant:${v.sku}`,
      sku: v.sku,
      title: v.title,
      options: sample.option ? { [sample.option]: v.title } : {},
      price: money(v.price, context),
      ...(v.compareAt === undefined ? {} : { compareAtPrice: money(v.compareAt, context) }),
      available: variantAvailable(v),
    }))
    const prices = sample.variants.map((v) => v.price)
    return {
      id: productId(sample.handle),
      handle: sample.handle,
      title: sample.title,
      description: sample.description,
      descriptionHtml: `<p>${escapeHtml(sample.description)}</p>`,
      images: [imageOf(sample.handle, sample.title, sample.image)],
      options: sample.option
        ? [{ name: sample.option, values: sample.variants.map((v) => v.title) }]
        : [],
      variants,
      priceRange: {
        min: money(Math.min(...prices), context),
        max: money(Math.max(...prices), context),
      },
      available: variants.some((v) => v.available),
      status: sample.status ?? 'active',
      tags: [...sample.tags],
      extra: { ...sample.extra },
    }
  }

  const carts = options.carts ?? new Map<string, SampleCart>()
  const soldOut = options.soldOut ?? new Set<string>()
  const ttl = options.cartTtlMs ?? 10 * 24 * 60 * 60_000
  const now = options.now ?? Date.now
  const variantOf = (variantId: string) => {
    const sku = variantId.startsWith('sample:variant:') ? variantId.slice(15) : ''
    for (const product of CATALOGUE) {
      const variant = product.variants.find((v) => v.sku === sku)
      if (variant) return { product, variant }
    }
    return undefined
  }
  const buyable = (sku: string) => {
    const found = variantOf(`sample:variant:${sku}`)
    return (
      found !== undefined &&
      offered(found.product) &&
      variantAvailable(found.variant) &&
      !soldOut.has(sku)
    )
  }
  const liveCart = (id: string) => {
    const kept = carts.get(id)
    if (kept && now() - kept.changedAt > ttl) carts.delete(id)
    return carts.get(id)
  }
  const toCart = (kept: SampleCart, context: CommerceContext): Cart => {
    const discounted = kept.codes.some((code) => code.toUpperCase() === SAMPLE_DISCOUNT_CODE)
    const rate = discounted ? 0.9 : 1
    let subtotal = 0
    let total = 0
    const lines = kept.lines.flatMap((line) => {
      const found = variantOf(`sample:variant:${line.sku}`)
      if (!found) return []
      const { product, variant } = found
      const price = money(variant.price, context)
      const cost = Number(price.amount) * line.quantity
      subtotal += cost
      total += Math.round(cost * rate * 100) / 100
      return [
        {
          id: line.id,
          quantity: line.quantity,
          product: { id: productId(product.handle), handle: product.handle, title: product.title },
          variant: {
            id: `sample:variant:${variant.sku}`,
            title: variant.title,
            options: product.option ? { [product.option]: variant.title } : {},
            price,
            image: imageOf(product.handle, product.title, product.image),
          },
          cost: {
            amount: (Math.round(cost * rate * 100) / 100).toFixed(2),
            currency: price.currency,
          },
          available: buyable(line.sku),
        },
      ]
    })
    const currencyOf = money(0, context).currency
    return {
      id: kept.id,
      lines,
      quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
      subtotal: { amount: subtotal.toFixed(2), currency: currencyOf },
      total: { amount: total.toFixed(2), currency: currencyOf },
      discountCodes: kept.codes.map((code) => ({
        code,
        applicable: code.toUpperCase() === SAMPLE_DISCOUNT_CODE,
      })),
      checkoutUrl: `${SAMPLE_CHECKOUT}${kept.id}`,
    }
  }
  /** Adds what can be bought; a variant sold out, or not sold here, is left out. */
  const addTo = (kept: SampleCart, lines: CartLineInput[]) => {
    for (const input of lines) {
      const sku = input.variantId.startsWith('sample:variant:') ? input.variantId.slice(15) : ''
      const quantity = Math.floor(input.quantity)
      if (!buyable(sku) || !(quantity > 0)) continue
      const line = kept.lines.find((l) => l.sku === sku)
      if (line) line.quantity += quantity
      else kept.lines.push({ id: `sample:line:${crypto.randomUUID()}`, sku, quantity })
    }
    kept.changedAt = now()
  }
  const changing =
    (call: string, change: (kept: SampleCart) => void) =>
    async (id: string, { context, signal }: CommerceCall): Promise<Cart | null> => {
      ready(call, signal)
      const kept = liveCart(id)
      if (!kept) return null
      change(kept)
      kept.changedAt = now()
      return toCart(kept, context)
    }

  const toCollection = (handle: string): Collection => {
    const found = COLLECTIONS.find((c) => c.handle === handle)
    if (!found) throw new Error(`no collection ${handle}`)
    return {
      id: collectionId(found.handle),
      handle: found.handle,
      title: found.title,
      description: found.description,
      image: imageOf(found.handle, found.title),
      extra: {},
    }
  }

  const productItem = (p: SampleProduct, context: CommerceContext): CommerceItem => ({
    kind: 'product',
    id: productId(p.handle),
    handle: p.handle,
    title: p.title,
    status: p.status ?? 'active',
    image: imageOf(p.handle, p.title, p.image),
    price: money(Math.min(...p.variants.map((v) => v.price)), context),
  })

  const collectionItem = (handle: string): CommerceItem => {
    const c = toCollection(handle)
    return {
      kind: 'collection',
      id: c.id,
      handle: c.handle,
      title: c.title,
      status: 'active',
      image: c.image,
    }
  }

  /** The handle a reference names: by id first, as a handle can be renamed. */
  const resolve = (ref: CommerceRef): string | undefined => {
    const handles: readonly string[] =
      ref.kind === 'product' ? CATALOGUE.map((p) => p.handle) : COLLECTIONS.map((c) => c.handle)
    const id = ref.kind === 'product' ? productId : collectionId
    const byId = ref.id === undefined ? undefined : handles.find((h) => id(h) === ref.id)
    if (byId) return byId
    return ref.handle !== undefined && handles.includes(ref.handle) ? ref.handle : undefined
  }

  const productByHandle = (handle: string) => CATALOGUE.find((p) => p.handle === handle)

  const sorted = (list: SampleProduct[], sort: ProductQuery['sort']) => {
    const copy = [...list]
    const low = (p: SampleProduct) => Math.min(...p.variants.map((v) => v.price))
    if (sort === 'title') copy.sort((a, b) => a.title.localeCompare(b.title))
    if (sort === 'price-ascending') copy.sort((a, b) => low(a) - low(b))
    if (sort === 'price-descending') copy.sort((a, b) => low(b) - low(a))
    if (sort === 'newest') copy.sort((a, b) => b.created - a.created)
    return copy
  }

  const ready = (call: string, signal: AbortSignal) => {
    stopIfCancelled(signal)
    const wait = options.busy?.()
    if (wait !== undefined) throw commerceBusy('Sample', call, wait)
  }

  // Story 573: who a token is for, from its claims; null for one that is not current.
  const claimsOf = (token: string): { sub: string; email: string; name: string } | null => {
    try {
      const payload = JSON.parse(
        Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'),
      ) as { sub?: unknown; email?: unknown; name?: unknown; exp?: unknown }
      if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') return null
      if (typeof payload.exp === 'number' && payload.exp * 1000 <= now()) return null
      return {
        sub: payload.sub,
        email: payload.email,
        name: typeof payload.name === 'string' ? payload.name : payload.email,
      }
    } catch {
      return null
    }
  }
  const customers = options.customers
  const customerSignIn: CustomerSignIn | undefined = customers && {
    provider: () => ({
      issuer: customers.issuer,
      clientId: customers.clientId,
      ...(customers.clientSecret ? { clientSecret: customers.clientSecret } : {}),
      name: 'Sample shop',
      ...(customers.signOut ? { signOut: true } : {}),
    }),
    async customer(token, { context, signal }) {
      ready('customer', signal)
      const who = claimsOf(token)
      if (!who) return null
      const order = (n: number, sku: string, quantity: number, status: string) => {
        const product = CATALOGUE.find((p) => p.variants.some((v) => v.sku === sku))
        const variant = product?.variants.find((v) => v.sku === sku)
        const total = money((variant?.price ?? 0) * quantity, context)
        return {
          id: `sample:order:${who.sub}:${n}`,
          number: `#${1000 + n}`,
          date: new Date(Date.UTC(2026, 10, n)).toISOString(),
          total,
          status,
          lines: [{ title: product?.title ?? sku, quantity, total }],
        }
      }
      return {
        name: who.name,
        email: who.email,
        orders: { items: [order(2, 'MUG-S', 2, 'Paid'), order(1, 'HOUSE-1000', 1, 'Fulfilled')] },
        addresses: [
          {
            id: `sample:address:${who.sub}`,
            name: who.name,
            lines: ['1 Sample Street'],
            city: 'Hobart',
            region: 'TAS',
            postcode: '7000',
            country: 'Australia',
            isDefault: true,
          },
        ],
      }
    },
    async identifyCart(cartId, token, { context, signal }) {
      ready('identifyCart', signal)
      const who = claimsOf(token)
      const kept = liveCart(cartId)
      if (!kept || !who) return null
      kept.customer = who.email
      kept.changedAt = now()
      return toCart(kept, context)
    },
  }

  return {
    name: 'Sample',
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(customerSignIn ? { customerSignIn } : {}),

    async search(query, paging, { context, signal }: CommerceCall) {
      ready('search', signal)
      const kinds: CommerceKind[] = paging.kinds ?? ['product', 'collection']
      const found: CommerceItem[] = [
        ...(kinds.includes('collection') && paging.collection === undefined
          ? COLLECTIONS.filter((c) => matches(c.title, query)).map((c) => collectionItem(c.handle))
          : []),
        ...(kinds.includes('product')
          ? CATALOGUE.filter(
              (p) =>
                matches(p.title, query) &&
                (paging.collection === undefined || p.collection === paging.collection),
            ).map((p) => productItem(p, context))
          : []),
      ]
      return page(found, paging)
    },

    async items(refs, { context, signal }) {
      ready('items', signal)
      return refs.flatMap((ref) => {
        const handle = resolve(ref)
        if (handle === undefined) return []
        if (ref.kind === 'collection') return [collectionItem(handle)]
        const product = productByHandle(handle)
        return product ? [productItem(product, context)] : []
      })
    },

    async stock(catalogue, stockOptions, { signal }) {
      ready('stock', signal)
      return { ...stockInto(CATALOGUE, COLLECTIONS, catalogue, stockOptions, now), inMemory: true }
    },

    async bySkus(skus, { context, signal }) {
      ready('bySkus', signal)
      return new Map(
        skus.map((sku) => [
          sku,
          CATALOGUE.filter((p) => p.variants.some((v) => v.sku === sku)).map((p) =>
            productItem(p, context),
          ),
        ]),
      )
    },

    async products(refs, { context, signal }) {
      ready('products', signal)
      return refs.flatMap((ref) => {
        if (ref.kind !== 'product') return []
        const handle = resolve(ref)
        const product = handle === undefined ? undefined : productByHandle(handle)
        return product ? [toProduct(product, context)] : []
      })
    },

    async collection(ref, paging, { context, signal }) {
      ready('collection', signal)
      const handle = resolve({ ...ref, kind: 'collection' })
      if (handle === undefined) return null
      const all = CATALOGUE.filter((p) => p.collection === handle && offered(p))
      const inIt = sorted(chosenOf(all, paging.filters), paging.sort)
      const products = page(inIt, paging)
      return {
        collection: toCollection(handle),
        products: {
          ...products,
          items: products.items.map((p) => toProduct(p, context)),
          filters: filtersOf(all),
        },
      }
    },

    async find(query, { context, signal }) {
      ready('find', signal)
      const found = CATALOGUE.filter(
        (p) =>
          offered(p) &&
          (query.text === undefined ||
            matches(`${p.title} ${p.description} ${p.tags.join(' ')}`, query.text)) &&
          (query.collection === undefined || p.collection === query.collection) &&
          (query.tags === undefined || query.tags.every((tag) => p.tags.includes(tag))),
      )
      const result = page(sorted(chosenOf(found, query.filters), query.sort), query)
      return {
        ...result,
        items: result.items.map((p) => toProduct(p, context)),
        filters: filtersOf(found),
      }
    },

    async handles(kind, paging, { signal }) {
      ready('handles', signal)
      const all =
        kind === 'product'
          ? CATALOGUE.filter(offered).map((p) => ({ id: productId(p.handle), handle: p.handle }))
          : COLLECTIONS.map((c) => ({ id: collectionId(c.handle), handle: c.handle }))
      return page(all, paging)
    },

    async createCart(lines, { context, signal }) {
      ready('createCart', signal)
      const kept: SampleCart = {
        id: `sample:cart:${crypto.randomUUID()}`,
        lines: [],
        codes: [],
        changedAt: now(),
      }
      addTo(kept, lines)
      carts.set(kept.id, kept)
      return toCart(kept, context)
    },

    async cart(id, { context, signal }) {
      ready('cart', signal)
      const kept = liveCart(id)
      return kept ? toCart(kept, context) : null
    },

    addLines: (id, lines, call) => changing('addLines', (kept) => addTo(kept, lines))(id, call),

    updateLines: (id, updates, call) =>
      changing('updateLines', (kept) => {
        for (const update of updates) {
          const line = kept.lines.find((l) => l.id === update.id)
          if (line) line.quantity = Math.max(0, Math.floor(update.quantity))
        }
        kept.lines = kept.lines.filter((line) => line.quantity > 0)
      })(id, call),

    removeLines: (id, lineIds, call) =>
      changing('removeLines', (kept) => {
        kept.lines = kept.lines.filter((line) => !lineIds.includes(line.id))
      })(id, call),

    applyDiscountCodes: (id, codes, call) =>
      changing('applyDiscountCodes', (kept) => {
        kept.codes = [...new Set(codes.map((code) => code.trim()).filter(Boolean))]
      })(id, call),

    async verifyWebhook(request, { signal }): Promise<CommerceWebhook | null> {
      stopIfCancelled(signal)
      const given = request.headers.get(SAMPLE_SIGNATURE_HEADER)
      const topic = request.headers.get(SAMPLE_TOPIC_HEADER)
      if (!given || !topic || !sameText(given, await hmac(secret, request.body))) return null
      const body = JSON.parse(request.body) as { kind?: CommerceKind; handle?: string; id?: string }
      const kind: CommerceKind = body.kind === 'collection' ? 'collection' : 'product'
      const item: CommerceRef = {
        kind,
        ...(body.id === undefined ? {} : { id: body.id }),
        ...(body.handle === undefined ? {} : { handle: body.handle }),
      }
      const deliveryId = request.headers.get(SAMPLE_DELIVERY_HEADER) ?? undefined
      return {
        topic,
        items: item.id || item.handle ? [item] : [],
        ...(deliveryId ? { deliveryId } : {}),
      }
    },

    async subscribeWebhooks(address, { signal }) {
      stopIfCancelled(signal)
      if (!/^https?:\/\//.test(address)) throw new Error(`"${address}" is not an address`)
      subscribed.add(address)
      return [...SAMPLE_TOPICS]
    },

    async about({ signal }) {
      stopIfCancelled(signal)
      return { version: SAMPLE_VERSION }
    },

    async webhooks({ signal }) {
      stopIfCancelled(signal)
      return {
        needed: [...SAMPLE_TOPICS],
        subscribed: [...subscribed].flatMap((address) =>
          SAMPLE_TOPICS.map((topic) => ({ topic, address })),
        ),
      }
    },
  }
}

const sameList = (a: readonly string[] = [], b: readonly string[] = []) =>
  [...a].sort().join('\n') === [...b].sort().join('\n')

/** The image a stocked product has: none, or a file the sample can't show, replaces no address. */
const stockedImage = (kept: SampleProduct | undefined, wanted: CatalogueProduct) =>
  isShown(kept?.image) && !isShown(wanted.image) ? kept.image : wanted.image

/** What differs between a product the sample keeps and the catalogue's, stock aside. */
function productChanges(kept: SampleProduct, wanted: CatalogueProduct): string[] {
  const changed: string[] = []
  if (kept.title !== wanted.title) changed.push('title')
  if (kept.description !== wanted.description) changed.push('description')
  if (kept.collection !== wanted.collection) changed.push('collection')
  if (!sameList(kept.tags, wanted.tags)) changed.push('tags')
  if ((kept.status ?? 'active') !== (wanted.status ?? 'active')) changed.push('status')
  if ((kept.option ?? '') !== (wanted.option ?? '')) changed.push('option')
  if ((kept.image ?? '') !== (stockedImage(kept, wanted) ?? '')) changed.push('image')
  const variant = (v: CatalogueVariant) => `${v.sku}|${v.title}`
  if (!sameList(kept.variants.map(variant), wanted.variants.map(variant))) changed.push('variants')
  const price = (v: CatalogueVariant) => `${v.sku}|${v.price}|${v.compareAt ?? ''}`
  if (!sameList(kept.variants.map(price), wanted.variants.map(price))) changed.push('price')
  return changed
}

/**
 * Story 578: a catalogue written into the sample's own, as a platform's \`stock\` writes:
 * by handle, a new variant's stock set and an existing one's kept unless reset.
 */
function stockInto(
  products: SampleProduct[],
  collections: CatalogueCollection[],
  catalogue: Catalogue,
  options: { dryRun?: boolean; resetStock?: boolean },
  now: () => number,
): StockReport {
  const problems = catalogueProblems(catalogue)
  if (problems.length > 0)
    throw new CommerceError('Sample', 'stock', `was refused: ${problems.join('; ')}`)
  const write = !options.dryRun
  const report: StockReport = { products: [], collections: [], untouched: [] }
  for (const wanted of catalogue.collections) {
    const at = collections.findIndex((c) => c.handle === wanted.handle)
    const kept = collections[at]
    const outcome = !kept
      ? 'created'
      : kept.title === wanted.title && kept.description === wanted.description
        ? 'unchanged'
        : 'updated'
    if (write && outcome !== 'unchanged') {
      const copy = { handle: wanted.handle, title: wanted.title, description: wanted.description }
      if (kept) collections[at] = copy
      else collections.push(copy)
    }
    report.collections.push({ handle: wanted.handle, outcome })
  }
  for (const wanted of catalogue.products) {
    const at = products.findIndex((p) => p.handle === wanted.handle)
    const kept = products[at]
    const changed = kept ? productChanges(kept, wanted) : []
    const variants: StockedVariant[] = wanted.variants.map((v) => {
      const was = kept?.variants.find((x) => x.sku === v.sku)
      const file = v.stock
      if (!was || options.resetStock)
        return file === undefined
          ? { sku: v.sku, stock: 'kept' }
          : { sku: v.sku, stock: 'set', file }
      const shop = was.stock
      if (file === undefined || file === shop)
        return { sku: v.sku, stock: 'kept', ...(shop === undefined ? {} : { shop }) }
      return { sku: v.sku, stock: 'differs', file, ...(shop === undefined ? {} : { shop }) }
    })
    const outcome: StockedProduct['outcome'] = !kept
      ? 'created'
      : changed.length > 0
        ? 'updated'
        : 'unchanged'
    if (write && (outcome !== 'unchanged' || variants.some((v) => v.stock === 'set'))) {
      const image = stockedImage(kept, wanted)
      const next: SampleProduct = {
        ...wanted,
        ...(image ? { image } : {}),
        tags: [...(wanted.tags ?? [])],
        created: kept?.created ?? wanted.created ?? now(),
        variants: wanted.variants.map((v, i) => {
          const set = variants[i]?.stock === 'set'
          const was = kept?.variants.find((x) => x.sku === v.sku)
          const stock = set ? v.stock : was?.stock
          const { stock: _file, ...rest } = v
          return stock === undefined ? rest : { ...rest, stock }
        }),
      }
      if (kept) products[at] = next
      else products.push(next)
    }
    report.products.push({
      handle: wanted.handle,
      title: wanted.title,
      outcome,
      changed,
      variants,
      ...(wanted.image
        ? {
            image:
              kept?.image === stockedImage(kept, wanted)
                ? ('kept' as const)
                : ('uploaded' as const),
          }
        : {}),
    })
  }
  const named = new Set(catalogue.products.map((p) => p.handle))
  for (const p of products)
    if (!named.has(p.handle)) report.untouched.push({ handle: p.handle, title: p.title })
  return report
}
