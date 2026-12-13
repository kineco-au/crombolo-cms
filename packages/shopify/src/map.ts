/** Shopify's answers as Crombolo's shapes (story 569). */
import type {
  Cart,
  Collection,
  CommerceImage,
  CommerceItem,
  CommerceStatus,
  Money,
  Product,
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
