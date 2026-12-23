/**
 * The Library's elements that show a form (story 751), and the Library forms of before 0.109.0
 * (story 239) as they become some. docs/packaging-and-upgrades.md, "Forms as they were before".
 */
import { LIBRARY_FORM_BLOCK_KEY, LIBRARY_FORM_BLOCK_PROPERTIES, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'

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

/**
 * Makes each Library form an element of the site's own type, its words as they were in every
 * version of it, picking the form it was made from; the type it was made of then goes, as one
 * nothing uses. Nothing where the site's code has no such type yet; run again, it finds none left.
 */
export async function adoptLibraryForms(db: Db): Promise<string[]> {
  const held = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .select(['n.id', 'n.text', 'ct.node_id as type_id', 'ct.form_key'])
    .where('ct.form_key', 'is not', null)
    .execute()
  if (held.length === 0) return []
  const type = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select('ct.node_id')
    .where('n.unique_id', '=', LIBRARY_FORM_BLOCK_KEY)
    .where('ct.retired_at', 'is', null)
    .executeTakeFirst()
  if (!type) return []
  const typeId = Number(type.node_id)
  await db.transaction(async (tx) => {
    const propertiesOf = async (id: number) =>
      new Map(
        (
          await tx.q
            .selectFrom('property_type')
            .select(['id', 'alias'])
            .where('content_type_id', '=', id)
            .where('retired_at', 'is', null)
            .execute()
        ).map((row) => [String(row.alias), Number(row.id)]),
      )
    const now = await propertiesOf(typeId)
    const picker = now.get('form')
    for (const was of new Set(held.map((row) => Number(row.type_id)))) {
      const before = await propertiesOf(was)
      for (const { alias, was: named } of LIBRARY_FORM_BLOCK_PROPERTIES) {
        const from = named === undefined ? undefined : before.get(named)
        const to = now.get(alias)
        if (from !== undefined && to !== undefined)
          await tx.q
            .updateTable('property_value')
            .set({ property_type_id: to })
            .where('property_type_id', '=', from)
            .execute()
      }
    }
    for (const row of held) {
      const nodeId = Number(row.id)
      if (picker !== undefined) await pickForm(tx, nodeId, picker, String(row.form_key))
      await tx.q
        .updateTable('content')
        .set({ content_type_id: typeId })
        .where('node_id', '=', nodeId)
        .execute()
    }
  })
  return held.map((row) => row.text ?? '')
}

/** Retires each type made from a form of before that nothing is of any more; how many. */
export async function retireLibraryFormTypes(db: Db): Promise<number> {
  const done = await db.q
    .updateTable('content_type')
    .set({ retired_at: DbDate.toDb(new Date()) })
    .where('form_key', 'is not', null)
    .where('retired_at', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('content')
            .select('content.node_id')
            .whereRef('content.content_type_id', '=', 'content_type.node_id'),
        ),
      ),
    )
    .executeTakeFirst()
  return Number(done?.numUpdatedRows ?? 0)
}

/** The Library forms of before that are yet to become elements, by name. */
export async function heldLibraryFormNames(db: Db): Promise<string[]> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .select('n.text')
    .where('ct.form_key', 'is not', null)
    .orderBy('n.text')
    .execute()
  return rows.map((row) => row.text ?? '')
}

/** The form picked, as if from the first version there was, Main's and each workspace's. */
async function pickForm(db: Db, nodeId: number, picker: number, form: string): Promise<void> {
  const events = await db.q
    .selectFrom('content_version')
    .select(['id', 'workspace_id'])
    .where('node_id', '=', nodeId)
    .orderBy('id')
    .execute()
  const state = await db.q
    .selectFrom('property_value')
    .select((eb) => eb.fn.min('schema_state_id').as('id'))
    .where('node_id', '=', nodeId)
    .executeTakeFirst()
  const current = await db.q
    .selectFrom('schema_state')
    .select((eb) => eb.fn.min('id').as('id'))
    .executeTakeFirst()
  const firsts = new Map<number | null, number>()
  for (const event of events) {
    const workspace = event.workspace_id === null ? null : Number(event.workspace_id)
    if (!firsts.has(workspace)) firsts.set(workspace, Number(event.id))
  }
  for (const [workspace, event] of firsts) {
    // A workspace's copy of an element of Main's reads Main's value.
    if (workspace !== null && firsts.has(null)) continue
    await db.q
      .insertInto('property_value')
      .values({
        node_id: nodeId,
        property_type_id: picker,
        language_id: null,
        segment: null,
        event_id: event,
        schema_state_id: Number(state?.id ?? current?.id ?? 1),
        is_current: db.dialect.boolValue(workspace === null),
        int_value: null,
        decimal_value: null,
        date_value: null,
        varchar_value: form,
        text_value: null,
        sortable_value: null,
        environment: null,
        workspace_id: workspace,
      })
      .execute()
  }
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
