/**
 * `crombolo commerce match` (story 575): each page's product picker set from the
 * SKUs another of its properties holds, for a site brought from Umbraco Commerce.
 * A page already holding a product keeps it unless told to replace it; a SKU on two
 * products is reported, never guessed. docs/commerce.md, "Coming from Umbraco Commerce".
 */
import {
  COMMERCE_PRODUCTS_EDITOR,
  type CommerceConnector,
  type CommerceItem,
  type DocumentAggregate,
  type DocumentValue,
  type ProductReference,
  readProductReferences,
} from '@crombolo/core'

/** A SKU property's text as SKUs: separated by commas or lines, each once. */
export function skusIn(value: unknown): string[] {
  const text =
    typeof value === 'string'
      ? value
      : Array.isArray(value)
        ? value.filter((v) => typeof v === 'string').join(',')
        : typeof value === 'number'
          ? String(value)
          : ''
  return [
    ...new Set(
      text
        .split(/[,\n\r]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ]
}

export type MatchOutcome = 'matched' | 'replaced' | 'already' | 'differs' | 'no-sku' | 'not-found'

export interface PageMatch {
  key: string
  name: string
  outcome: MatchOutcome
  skus: string[]
  /** The products the SKUs name, in order. */
  products: Array<{ id: string; handle: string; title: string }>
  /** SKUs no product holds. */
  missing: string[]
  /** SKUs more than one product holds, with those products' titles. */
  ambiguous: Array<{ sku: string; products: string[] }>
  /** What the page held before, when it differs. */
  held?: ProductReference[]
}

const valuesOf = (doc: DocumentAggregate, alias: string): DocumentValue[] =>
  doc.values.filter((v) => v.alias === alias && v.segment === null && !v.environment)

/** What each page should hold, from its SKUs and the shop's answer. */
export function matchPage(
  doc: DocumentAggregate,
  name: string,
  property: string,
  into: string,
  found: ReadonlyMap<string, CommerceItem[]>,
  replace: boolean,
): PageMatch {
  const skus = [...new Set(valuesOf(doc, property).flatMap((v) => skusIn(v.value)))]
  const base = { key: doc.key, name, skus, products: [], missing: [], ambiguous: [] }
  if (skus.length === 0) return { ...base, outcome: 'no-sku' }
  const products: PageMatch['products'] = []
  const missing: string[] = []
  const ambiguous: PageMatch['ambiguous'] = []
  for (const sku of skus) {
    const items = (found.get(sku) ?? []).filter((item) => item.kind === 'product')
    if (items.length === 0) missing.push(sku)
    else if (items.length > 1) ambiguous.push({ sku, products: items.map((i) => i.title) })
    else {
      const [item] = items as [CommerceItem]
      if (!products.some((p) => p.id === item.id))
        products.push({ id: item.id, handle: item.handle, title: item.title })
    }
  }
  if (products.length === 0) return { ...base, outcome: 'not-found', missing, ambiguous }
  const held = valuesOf(doc, into).flatMap((v) => readProductReferences(v.value))
  const matched = { ...base, products, missing, ambiguous }
  if (held.length === 0) return { ...matched, outcome: 'matched' }
  const same =
    held.length === products.length &&
    held.every((ref, i) =>
      ref.id ? ref.id === products[i]?.id : ref.handle === products[i]?.handle,
    )
  if (same) return { ...matched, outcome: 'already' }
  return { ...matched, outcome: replace ? 'replaced' : 'differs', held }
}

/** The page's values with the picker set to the products matched. */
export function withProducts(
  doc: DocumentAggregate,
  into: string,
  variesByCulture: boolean,
  culture: string | null,
  products: PageMatch['products'],
): DocumentValue[] {
  const at = variesByCulture ? culture : null
  const value = products.map((p) => ({ handle: p.handle, id: p.id }))
  const kept = doc.values.filter(
    (v) => !(v.alias === into && v.culture === at && v.segment === null && !v.environment),
  )
  return [...kept, { alias: into, culture: at, segment: null, value }]
}

const SKU_CALL = 50

/** Every SKU asked of the shop, fifty a call, each call bounded as every call is. */
export async function shopSkus(
  shop: CommerceConnector,
  skus: readonly string[],
): Promise<Map<string, CommerceItem[]>> {
  const found = new Map<string, CommerceItem[]>()
  if (!shop.bySkus) return found
  for (let i = 0; i < skus.length; i += SKU_CALL) {
    const answer = await shop.bySkus(skus.slice(i, i + SKU_CALL), {
      context: { culture: '' },
      signal: new AbortController().signal,
    })
    for (const [sku, items] of answer) found.set(sku, items)
  }
  return found
}

export const isProductPicker = (editor: string | undefined) => editor === COMMERCE_PRODUCTS_EDITOR
