/**
 * The Library's elements that show a form (story 751), and the Library forms of before 0.109.0
 * (story 239) that entries came through.
 */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'

/** A Library form of before that entries came through (story 239), by its name now. */
export interface EntriesLibraryForm {
  key: string
  name: string
  /** The form its entries are of. */
  formKey: string
}

/** Every Library form of before with entries, those since deleted by their key. */
export async function libraryFormsOfEntries(db: Db): Promise<EntriesLibraryForm[]> {
  const rows = await db.q
    .selectFrom('form_entry')
    .select(['library_key', 'form_key'])
    .distinct()
    .where('library_key', 'is not', null)
    .execute()
  if (rows.length === 0) return []
  const keys = [...new Set(rows.map((row) => String(row.library_key).toLowerCase()))]
  const named = await db.q
    .selectFrom('node')
    .select(['unique_id', 'text'])
    .where('unique_id', 'in', keys)
    // The live site's: a workspace's copy of one may be called something else.
    .where('workspace_id', 'is', null)
    .execute()
  const names = new Map(named.map((row) => [String(row.unique_id).toLowerCase(), row.text]))
  return rows
    .map((row) => {
      const key = String(row.library_key).toLowerCase()
      return { key, name: names.get(key) ?? key, formKey: String(row.form_key) }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

const FORM_PICKER = 'Crombolo.FormPicker'

/** Each published or draft Library element with a form picker of its own, by name (story 751). */
export async function listFormElements(
  db: Db,
): Promise<Array<{ key: string; name: string; form: string; published: boolean }>> {
  const rows = await db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('document as d', 'd.node_id', 'n.id')
    .innerJoin('property_type as p', 'p.content_type_id', 'c.content_type_id')
    .innerJoin('data_type as dt', 'dt.node_id', 'p.data_type_id')
    .innerJoin('property_value as v', (join) =>
      join.onRef('v.node_id', '=', 'n.id').onRef('v.property_type_id', '=', 'p.id'),
    )
    .select(['n.unique_id', 'n.text', 'd.published', 'v.varchar_value'])
    .where('n.node_object_type', '=', ObjectTypes.Element)
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .where('dt.editor_alias', '=', FORM_PICKER)
    .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
    .where('v.varchar_value', 'is not', null)
    .orderBy('n.text')
    .execute()
  return rows.map((row) => ({
    key: String(row.unique_id).toLowerCase(),
    name: row.text ?? '',
    form: String(row.varchar_value),
    published: fromDbBool(row.published),
  }))
}

/** Whether an element's type has a form picker, so that a page's own may name the element. */
export async function typeShowsForm(db: Db, typeKey: string): Promise<boolean> {
  const rows = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .innerJoin('property_type as p', 'p.content_type_id', 'ct.node_id')
    .innerJoin('data_type as dt', 'dt.node_id', 'p.data_type_id')
    .select('p.id')
    .where('n.unique_id', '=', typeKey)
    .where('dt.editor_alias', '=', FORM_PICKER)
    .where('p.retired_at', 'is', null)
    .limit(1)
    .execute()
  return rows.length > 0
}
