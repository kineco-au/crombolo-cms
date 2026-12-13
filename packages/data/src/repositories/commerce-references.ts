/**
 * The pages in Shared holding a product or collection (story 574), read from their
 * current values as `ReferenceRepository` reads, so nothing is kept to go stale: a
 * property whose data type is one of the commerce pickers, and a block value holding
 * one, found by the picker's editor alias it stores.
 */
import {
  COMMERCE_COLLECTION_EDITOR,
  COMMERCE_EDITORS,
  COMMERCE_PRODUCTS_EDITOR,
  type CommerceRef,
  commerceRefOf,
  normaliseUuid,
  ObjectTypes,
  readCollectionReference,
  readProductReferences,
} from '@crombolo/core'
import type { Db } from '../database.ts'

export interface CommerceHolder {
  /** The page's key. */
  key: string
  name: string | null
  /** Each product and collection it holds, once, in the order found. */
  refs: CommerceRef[]
}

const refsOf = (editor: string, value: unknown): CommerceRef[] =>
  editor === COMMERCE_PRODUCTS_EDITOR
    ? readProductReferences(value).map((ref) => commerceRefOf('product', ref))
    : editor === COMMERCE_COLLECTION_EDITOR
      ? [readCollectionReference(value)]
          .filter((ref) => ref !== null)
          .map((ref) => commerceRefOf('collection', ref))
      : []

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Every commerce reference inside a block value: each element value names its editor. */
function refsInBlocks(value: unknown, into: CommerceRef[]): void {
  if (Array.isArray(value)) {
    for (const item of value) refsInBlocks(item, into)
    return
  }
  if (!isRecord(value)) return
  if (typeof value.editorAlias === 'string' && COMMERCE_EDITORS.has(value.editorAlias))
    into.push(...refsOf(value.editorAlias, value.value))
  for (const [key, inner] of Object.entries(value))
    if (key !== 'value' || !('editorAlias' in value)) refsInBlocks(inner, into)
}

const parsedJson = (text: string | null): unknown => {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The same item named twice, by id or by handle, kept once. */
export const commerceRefKey = (ref: CommerceRef): string =>
  `${ref.kind}:${ref.id ? `id:${ref.id}` : `handle:${ref.handle ?? ''}`}`

export class CommerceReferenceRepository {
  readonly #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** Every page in Shared, not in the recycle bin, holding a product or collection. */
  async holders(): Promise<CommerceHolder[]> {
    const rows = await this.#db.q
      .selectFrom('property_value as pv')
      .innerJoin('property_type as pt', 'pt.id', 'pv.property_type_id')
      .innerJoin('data_type as dt', 'dt.node_id', 'pt.data_type_id')
      .innerJoin('node as n', 'n.id', 'pv.node_id')
      .select([
        'n.unique_id as key',
        'n.text as name',
        'dt.editor_alias as editor',
        'pv.text_value as text',
        'pv.varchar_value as varchar',
      ])
      .where('pv.is_current', '=', this.#db.dialect.boolValue(true))
      .where('pv.workspace_id', 'is', null)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false))
      .where('n.node_object_type', '=', ObjectTypes.Document)
      .where((eb) =>
        eb.or([
          eb('dt.editor_alias', 'in', [...COMMERCE_EDITORS]),
          eb(eb.fn<string>('lower', ['pv.text_value']), 'like', '%crombolo.commerce.%'),
        ]),
      )
      .orderBy('n.text')
      .orderBy('n.id')
      .execute()
    const holders = new Map<string, CommerceHolder>()
    for (const row of rows) {
      const found: CommerceRef[] = []
      const value = parsedJson(row.text ?? row.varchar)
      if (COMMERCE_EDITORS.has(row.editor)) found.push(...refsOf(row.editor, value))
      else refsInBlocks(value, found)
      if (found.length === 0) continue
      const key = String(row.key).toLowerCase()
      const holder = holders.get(key) ?? { key, name: row.name, refs: [] }
      const seen = new Set(holder.refs.map(commerceRefKey))
      for (const ref of found)
        if (!seen.has(commerceRefKey(ref))) {
          seen.add(commerceRefKey(ref))
          holder.refs.push(ref)
        }
      holders.set(key, holder)
    }
    return [...holders.values()]
  }

  /** The keys of every page in Shared, out of the recycle bin, of these types (story 575). */
  async pagesOfTypes(typeKeys: readonly string[]): Promise<string[]> {
    if (typeKeys.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .innerJoin('node as tn', 'tn.id', 'c.content_type_id')
      .select('n.unique_id as key')
      .where('tn.unique_id', 'in', typeKeys.map(normaliseUuid))
      .where('n.trashed', '=', this.#db.dialect.boolValue(false))
      .where('n.node_object_type', '=', ObjectTypes.Document)
      .orderBy('n.path')
      .execute()
    return rows.map((row) => String(row.key).toLowerCase())
  }

  /** The pages holding each of `refs`, by `commerceRefKey`; an id or a handle matches. */
  async usedOn(refs: readonly CommerceRef[]): Promise<Map<string, CommerceHolder[]>> {
    const holders = await this.holders()
    const answer = new Map<string, CommerceHolder[]>()
    for (const ref of refs)
      answer.set(
        commerceRefKey(ref),
        holders.filter((holder) =>
          holder.refs.some(
            (held) =>
              held.kind === ref.kind &&
              ((ref.id !== undefined && held.id === ref.id) ||
                (ref.handle !== undefined && held.handle === ref.handle)),
          ),
        ),
      )
    return answer
  }
}
