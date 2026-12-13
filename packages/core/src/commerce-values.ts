/**
 * The values of the commerce pickers (story 566): references to a platform's
 * products and collections, never a title or a price. A reference names the
 * platform's `id` and the item's `handle`, found by id in this store and by
 * handle where the id is unknown here. docs/commerce.md, "Pickers".
 */
import { COMMERCE_SORTS, type CommerceRef, type CommerceSort } from './commerce.ts'

export const COMMERCE_PRODUCTS_EDITOR = 'Crombolo.Commerce.Products'
export const COMMERCE_COLLECTION_EDITOR = 'Crombolo.Commerce.Collection'
export const COMMERCE_PRODUCTS_UI = 'Crombolo.PropertyEditorUi.CommerceProducts'
export const COMMERCE_COLLECTION_UI = 'Crombolo.PropertyEditorUi.CommerceCollection'

export const COMMERCE_EDITORS: ReadonlySet<string> = new Set([
  COMMERCE_PRODUCTS_EDITOR,
  COMMERCE_COLLECTION_EDITOR,
])

/** A picked product: the platform's id where known, and its handle. */
export interface ProductReference {
  handle: string
  id?: string
}

/** A picked collection, with the sort and page size a page chose over its data type's. */
export interface CollectionReference {
  handle: string
  id?: string
  sort?: CommerceSort
  pageSize?: number
}

/** The largest page a collection's listing may ask for. */
export const COLLECTION_PAGE_SIZE_MAX = 250

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === '') return null
  if (!text.startsWith('[') && !text.startsWith('{')) return value
  try {
    return JSON.parse(text)
  } catch {
    return value
  }
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

/** One reference from what is stored or written: an object, or a handle alone. */
function referenceOf(value: unknown): ProductReference | undefined {
  if (typeof value === 'string') {
    const handle = text(value)
    return handle ? { handle } : undefined
  }
  if (!isRecord(value)) return undefined
  const handle = text(value.handle)
  const id = text(value.id)
  if (!handle && !id) return undefined
  return { handle: handle ?? '', ...(id ? { id } : {}) }
}

/** The products a stored value picks, in its order; anything unreadable left out. */
export function readProductReferences(value: unknown): ProductReference[] {
  const data = parsed(value)
  const list = Array.isArray(data) ? data : data === null || data === undefined ? [] : [data]
  return list.flatMap((item) => {
    const ref = referenceOf(item)
    return ref ? [ref] : []
  })
}

/** The collection a stored value picks, or null. */
export function readCollectionReference(value: unknown): CollectionReference | null {
  const data = parsed(value)
  const ref = referenceOf(Array.isArray(data) ? data[0] : data)
  if (!ref) return null
  const record = isRecord(data) ? data : {}
  const sort = COMMERCE_SORTS.includes(record.sort as CommerceSort)
    ? (record.sort as CommerceSort)
    : undefined
  const pageSize =
    typeof record.pageSize === 'number' && Number.isInteger(record.pageSize)
      ? record.pageSize
      : undefined
  return { ...ref, ...(sort ? { sort } : {}), ...(pageSize ? { pageSize } : {}) }
}

/** A reference as the platform is asked for it. */
export const commerceRefOf = (
  kind: CommerceRef['kind'],
  ref: ProductReference | CollectionReference,
): CommerceRef => ({
  kind,
  ...(ref.id ? { id: ref.id } : {}),
  ...(ref.handle ? { handle: ref.handle } : {}),
})

const limit = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * What is wrong with a picker's value under its data type's settings: none for
 * another editor. A reference that no longer resolves is not wrong here: the
 * platform changes at any time, so a publish is never refused for one (574).
 */
export function commerceValueMessages(
  editorAlias: string,
  config: Record<string, unknown>,
  value: unknown,
): string[] {
  if (!COMMERCE_EDITORS.has(editorAlias)) return []
  const data = parsed(value)
  if (data === null || data === undefined) return []
  if (editorAlias === COMMERCE_PRODUCTS_EDITOR) {
    const list = Array.isArray(data) ? data : [data]
    const refs = readProductReferences(list)
    if (refs.length !== list.length) return ['Each product is named by its handle or its id.']
    const handles = refs.map((ref) => ref.id ?? ref.handle)
    if (new Set(handles).size !== handles.length) return ['A product is picked twice.']
    const min = limit(config.min)
    const max = limit(config.max)
    if (min !== undefined && refs.length > 0 && refs.length < min)
      return [`Pick at least ${plural(min, 'product')}.`]
    if (max !== undefined && max > 0 && refs.length > max)
      return [`Pick at most ${plural(max, 'product')}.`]
    return []
  }
  const ref = readCollectionReference(data)
  if (!ref) return ['A collection is named by its handle or its id.']
  const record = isRecord(data) ? data : {}
  if (record.sort !== undefined && ref.sort === undefined)
    return [`The order is one of ${COMMERCE_SORTS.join(', ')}.`]
  if (
    record.pageSize !== undefined &&
    !(ref.pageSize !== undefined && ref.pageSize >= 1 && ref.pageSize <= COLLECTION_PAGE_SIZE_MAX)
  )
    return [`Show between 1 and ${COLLECTION_PAGE_SIZE_MAX} products a page.`]
  return []
}
