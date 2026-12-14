/** Shopify's answers as Crombolo's shapes (story 569). */
import {
  type Cart,
  type Collection,
  type CommerceChoice,
  type CommerceFilter,
  type CommerceImage,
  type CommerceItem,
  type CommerceStatus,
  commerceRange,
  type Money,
  type Product,
} from '@crombolo/core'

export interface ShopifyMoney {
  amount: string
  currencyCode: string
}

export interface ShopifyImage {
  url: string
  altText?: string | null
  width?: number | null
  height?: number | null
}

export interface ShopifyMetafield {
  namespace: string
  key: string
  value: string
  type: string
}

export interface ShopifyProduct {
  id: string
  handle: string
  title: string
  description: string
  descriptionHtml?: string
  tags: string[]
  availableForSale: boolean
  images: { nodes: ShopifyImage[] }
  options: Array<{ name: string; optionValues: Array<{ name: string }> }>
  priceRange: { minVariantPrice: ShopifyMoney; maxVariantPrice: ShopifyMoney }
  variants: {
    nodes: Array<{
      id: string
      sku?: string | null
      title: string
      availableForSale: boolean
      selectedOptions: Array<{ name: string; value: string }>
      price: ShopifyMoney
      compareAtPrice?: ShopifyMoney | null
      image?: ShopifyImage | null
    }>
  }
  metafields?: Array<ShopifyMetafield | null>
}

export interface ShopifyCollection {
  id: string
  handle: string
  title: string
  description: string
  image?: ShopifyImage | null
}

export interface AdminProduct {
  __typename?: string
  id: string
  handle: string
  title: string
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED'
  published?: boolean
  featuredMedia?: { preview?: { image?: ShopifyImage | null } | null } | null
  priceRangeV2?: { minVariantPrice: ShopifyMoney } | null
}

export interface AdminCollection {
  __typename?: string
  id: string
  handle: string
  title: string
  published?: boolean
  image?: ShopifyImage | null
}

export interface ShopifyCart {
  id: string
  checkoutUrl: string
  totalQuantity: number
  cost: { subtotalAmount: ShopifyMoney; totalAmount: ShopifyMoney }
  discountCodes: Array<{ code: string; applicable: boolean }>
  lines: {
    nodes: Array<{
      id: string
      quantity: number
      cost: { totalAmount: ShopifyMoney }
      merchandise: {
        id: string
        title: string
        availableForSale: boolean
        selectedOptions: Array<{ name: string; value: string }>
        price: ShopifyMoney
        image?: ShopifyImage | null
        product: { id: string; handle: string; title: string }
      }
    }>
  }
}

export const money = (m: ShopifyMoney): Money => ({ amount: m.amount, currency: m.currencyCode })

export const image = (i: ShopifyImage): CommerceImage => ({
  url: i.url,
  alt: i.altText ?? '',
  ...(i.width ? { width: i.width } : {}),
  ...(i.height ? { height: i.height } : {}),
})

const optionsOf = (selected: Array<{ name: string; value: string }>) =>
  Object.fromEntries(selected.map((o) => [o.name, o.value]))

/** A metafield's value, parsed where Shopify stores it as JSON. */
const metafieldValue = (field: ShopifyMetafield): unknown => {
  if (!field.type.startsWith('list.') && !field.type.endsWith('json') && field.type !== 'boolean')
    return field.value
  try {
    return JSON.parse(field.value)
  } catch {
    return field.value
  }
}

/** A product from the Storefront API, which only answers with those offered on it. */
export function product(p: ShopifyProduct): Product {
  const extra: Record<string, unknown> = {}
  for (const field of p.metafields ?? [])
    if (field) extra[`${field.namespace}.${field.key}`] = metafieldValue(field)
  const variants = p.variants.nodes.map((v) => ({
    id: v.id,
    ...(v.sku ? { sku: v.sku } : {}),
    title: v.title,
    options: optionsOf(v.selectedOptions),
    price: money(v.price),
    ...(v.compareAtPrice ? { compareAtPrice: money(v.compareAtPrice) } : {}),
    available: v.availableForSale,
    ...(v.image ? { image: image(v.image) } : {}),
  }))
  return {
    id: p.id,
    handle: p.handle,
    title: p.title,
    description: p.description,
    ...(p.descriptionHtml !== undefined ? { descriptionHtml: p.descriptionHtml } : {}),
    images: p.images.nodes.map(image),
    options: p.options.map((o) => ({ name: o.name, values: o.optionValues.map((v) => v.name) })),
    variants,
    priceRange: {
      min: money(p.priceRange.minVariantPrice),
      max: money(p.priceRange.maxVariantPrice),
    },
    available: variants.some((v) => v.available),
    status: 'active',
    tags: p.tags,
    extra,
  }
}

export const collection = (c: ShopifyCollection): Collection => ({
  id: c.id,
  handle: c.handle,
  title: c.title,
  description: c.description,
  ...(c.image ? { image: image(c.image) } : {}),
  extra: {},
})

/** Drafts and archived products are drafts; one not on the storefront's channel is unlisted. */
const statusOf = (
  status: AdminProduct['status'] | undefined,
  published?: boolean,
): CommerceStatus =>
  status && status !== 'ACTIVE' ? 'draft' : published === false ? 'unlisted' : 'active'

export function adminItem(
  node: AdminProduct | AdminCollection,
  kind: 'product' | 'collection',
): CommerceItem {
  const picture =
    kind === 'product'
      ? (node as AdminProduct).featuredMedia?.preview?.image
      : (node as AdminCollection).image
  const price =
    kind === 'product' ? (node as AdminProduct).priceRangeV2?.minVariantPrice : undefined
  return {
    kind,
    id: node.id,
    handle: node.handle,
    title: node.title,
    status: statusOf(
      kind === 'product' ? (node as AdminProduct).status : undefined,
      node.published,
    ),
    ...(picture ? { image: image(picture) } : {}),
    ...(price ? { price: money(price) } : {}),
  }
}

export const cart = (c: ShopifyCart): Cart => ({
  id: c.id,
  lines: c.lines.nodes.map((line) => ({
    id: line.id,
    quantity: line.quantity,
    product: {
      id: line.merchandise.product.id,
      handle: line.merchandise.product.handle,
      title: line.merchandise.product.title,
    },
    variant: {
      id: line.merchandise.id,
      title: line.merchandise.title,
      options: optionsOf(line.merchandise.selectedOptions),
      price: money(line.merchandise.price),
      ...(line.merchandise.image ? { image: image(line.merchandise.image) } : {}),
    },
    cost: money(line.cost.totalAmount),
    available: line.merchandise.availableForSale,
  })),
  quantity: c.totalQuantity,
  subtotal: money(c.cost.subtotalAmount),
  total: money(c.cost.totalAmount),
  discountCodes: c.discountCodes.map((d) => ({ code: d.code, applicable: d.applicable })),
  checkoutUrl: c.checkoutUrl,
})

/** A filter as the Storefront API answers it on a listing (story 571). */
export interface ShopifyFilter {
  id: string
  label: string
  type: string
  values: Array<{ id: string; label: string; count: number; input: string }>
}

const slugOf = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/**
 * A filter's name for an address: its id's last part (`filter.v.option.color` is
 * `color`), availability `available` and price `price`; one already taken keeps its
 * whole id instead.
 */
export function shopifyFilterNames(filters: readonly ShopifyFilter[]): Map<string, ShopifyFilter> {
  const named = new Map<string, ShopifyFilter>()
  for (const filter of filters) {
    const id = filter.id.replace(/^filter\./, '')
    const short =
      id === 'v.availability'
        ? 'available'
        : id === 'v.price'
          ? 'price'
          : (id.split('.').at(-1) ?? id)
    const name = named.has(slugOf(short)) ? slugOf(id) : slugOf(short)
    named.set(name, filter)
  }
  return named
}

const priceOf = (filter: ShopifyFilter) => {
  try {
    const input = JSON.parse(filter.values[0]?.input ?? '{}') as {
      price?: { min?: number; max?: number }
    }
    return { min: Math.floor(input.price?.min ?? 0), max: Math.ceil(input.price?.max ?? 0) }
  } catch {
    return { min: 0, max: 0 }
  }
}

/** Shopify's filters as Crombolo's: a value is its label made fit for an address. */
export function filtersOf(
  filters: readonly ShopifyFilter[] | undefined,
): CommerceFilter[] | undefined {
  if (!filters) return undefined
  return [...shopifyFilterNames(filters)].map(([name, filter]) =>
    filter.type === 'PRICE_RANGE'
      ? { name, label: filter.label, kind: 'range' as const, range: priceOf(filter) }
      : {
          name,
          label: filter.label,
          kind: 'values' as const,
          values: filter.values.map((v) => ({
            value: slugOf(v.label),
            label: v.label,
            count: v.count,
          })),
        },
  )
}

/**
 * A choice made Shopify's `ProductFilter` inputs again, from the listing's filters; a
 * name or value it does not offer is left out.
 */
export function filterInputs(
  choice: CommerceChoice,
  filters: readonly ShopifyFilter[],
): Array<Record<string, unknown>> {
  const named = shopifyFilterNames(filters)
  return Object.entries(choice).flatMap(([name, wanted]) => {
    const filter = named.get(name)
    if (!filter) return []
    if (filter.type === 'PRICE_RANGE') {
      const range = wanted.map(commerceRange).find((r) => r !== undefined)
      return range ? [{ price: range }] : []
    }
    return filter.values
      .filter((v) => wanted.includes(slugOf(v.label)))
      .flatMap((v) => {
        try {
          return [JSON.parse(v.input) as Record<string, unknown>]
        } catch {
          return []
        }
      })
  })
}
