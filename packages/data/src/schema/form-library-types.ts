/**
 * The element types made from forms (story 239): one per form, allowed in the
 * Library, in a "Forms" folder. Derived from the forms, never from a file of
 * their own, so they are kept here rather than by the schema sync.
 *
 * A form removed retires its type when no Library form uses it; one still in
 * use stays, so its Library forms survive and show as using a missing form.
 */
import {
  type ContentTypeAggregate,
  LIBRARY_FORM_BLOCK_KEY,
  LIBRARY_FORM_BLOCK_PROPERTIES,
  LIBRARY_FORM_PROPERTIES,
  libraryFormId,
  libraryFormPropertyKey,
  libraryFormTypeAlias,
  libraryFormTypeKey,
  ObjectTypes,
  type SchemaForm,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { ContentTypeRepository } from '../repositories/content-types.ts'
import { DataTypeRepository } from '../repositories/data-types.ts'
import { FolderRepository } from '../repositories/folders.ts'

export const FORM_LIBRARY_FOLDER = 'Forms'

export interface FormLibraryTypesReport {
  created: string[]
  updated: string[]
  retired: string[]
  /** A form whose type's alias another type already has. */
  clashes: string[]
}

type FormLike = Pick<SchemaForm, 'key' | 'alias' | 'name'>

function aggregateFor(
  form: FormLike,
  dataTypeKeys: Map<string, string>,
  parentKey: string | null,
): ContentTypeAggregate {
  const formKey = libraryFormId(form)
  const key = libraryFormTypeKey(formKey)
  const tabKey = libraryFormPropertyKey(key, '#tab')
  return {
    key,
    alias: libraryFormTypeAlias(form),
    name: form.name,
    description: `Made from the ${form.name} form.`,
    icon: 'icon-inbox',
    allowedAsRoot: false,
    variesByCulture: false,
    variesBySegment: false,
    isElement: true,
    allowedInLibrary: true,
    collectionKey: null,
    cleanup: {
      preventCleanup: false,
      keepAllVersionsNewerThanDays: null,
      keepLatestVersionPerDayForDays: null,
    },
    containers: [
      { key: tabKey, name: 'Form', alias: 'form', type: 'Tab', sortOrder: 0, parentKey: null },
    ],
    properties: LIBRARY_FORM_PROPERTIES.map((p, sortOrder) => ({
      key: libraryFormPropertyKey(key, p.alias),
      alias: p.alias,
      name: p.name,
      description: p.description,
      dataTypeKey: dataTypeKeys.get(p.dataType) ?? '',
      containerKey: tabKey,
      sortOrder,
      variesByCulture: false,
      variesBySegment: false,
      mandatory: false,
      mandatoryMessage: null,
      regEx: null,
      regExMessage: null,
      labelOnTop: false,
    })),
    compositions: [],
    allowedContentTypes: [],
    parentKey,
    formKey,
  }
}

/** What a saved type would change: its name, alias, folder or fields. */
const differs = (a: ContentTypeAggregate, b: ContentTypeAggregate): boolean =>
  a.name !== b.name ||
  a.alias !== b.alias ||
  a.parentKey !== b.parentKey ||
  a.formKey !== b.formKey ||
  a.properties.length !== b.properties.length ||
  a.properties.some((p, i) => {
    const q = b.properties[i]
    return !q || q.key !== p.key || q.name !== p.name || q.dataTypeKey !== p.dataTypeKey
  })

/** Brings the types made from forms in line with `forms`. Idempotent. */
export async function ensureFormLibraryTypes(
  db: Db,
  forms: readonly FormLike[],
): Promise<FormLibraryTypesReport> {
  const report: FormLibraryTypesReport = { created: [], updated: [], retired: [], clashes: [] }
  const types = new ContentTypeRepository(db, { kind: 'document' })
  const dataTypes = new DataTypeRepository(db)
  const dataTypeKeys = new Map<string, string>()
  for (const { dataType } of LIBRARY_FORM_PROPERTIES) {
    const found = await dataTypes.byAlias(dataType)
    if (found) dataTypeKeys.set(dataType, found.key)
  }
  const folders = new FolderRepository(
    db,
    ObjectTypes.DocumentTypeContainer,
    ObjectTypes.DocumentType,
  )
  const parentKey = forms.length > 0 ? await folders.ensurePath([FORM_LIBRARY_FOLDER]) : null

  const wanted = new Set<string>()
  for (const form of forms) {
    const aggregate = aggregateFor(form, dataTypeKeys, parentKey)
    wanted.add(aggregate.key)
    const taken = await types.byAlias(aggregate.alias)
    if (taken && taken.key !== aggregate.key) {
      report.clashes.push(form.alias)
      continue
    }
    const existing = await types.byKey(aggregate.key)
    // `taken` is only a live type: a retired one is revived by saving it.
    if (existing && taken && !differs(existing, aggregate)) continue
    await types.save(aggregate)
    if (existing) report.updated.push(aggregate.alias)
    else report.created.push(aggregate.alias)
  }

  const made = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select(['n.unique_id', 'ct.alias', 'ct.node_id'])
    .where('ct.form_key', 'is not', null)
    .where('ct.retired_at', 'is', null)
    // A workspace's copies are its own (story 376).
    .where('ct.workspace_id', 'is', null)
    .execute()
  for (const row of made) {
    const key = String(row.unique_id).toLowerCase()
    if (wanted.has(key)) continue
    if ((await types.contentCount(key)) > 0) continue
    await db.q
      .updateTable('content_type')
      .set({ retired_at: DbDate.toDb(new Date()) })
      .where('node_id', '=', row.node_id)
      .execute()
    report.retired.push(String(row.alias))
  }
  return report
}

/** One Library form, as a picker and the entries filter list it. */
export interface LibraryFormItem {
  key: string
  name: string
  /** The form it is made from. */
  formKey: string
  published: boolean
}

/** Every Library form not in the recycle bin, by name. */
export async function listLibraryForms(db: Db): Promise<LibraryFormItem[]> {
  const rows = await db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('document as d', 'd.node_id', 'n.id')
    .select(['n.unique_id', 'n.text', 'ct.form_key', 'd.published'])
    .where('n.node_object_type', '=', ObjectTypes.Element)
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .where('ct.form_key', 'is not', null)
    .orderBy('n.text')
    .execute()
  return rows.map((row) => ({
    key: String(row.unique_id).toLowerCase(),
    name: row.text ?? '',
    formKey: String(row.form_key),
    published: fromDbBool(row.published),
  }))
}

/**
 * Makes each Library form whose form is no longer in a form's file an element of the site's own
 * type (story 751), its words as they were in every version of it, picking the form it was made
 * from. Nothing where the site's code has no such type yet; run again, it finds none left. Its
 * form's own type then goes with the next sync, as one nothing uses.
 */
export async function adoptLibraryForms(db: Db, forms: readonly FormLike[]): Promise<string[]> {
  const written = new Set(forms.map(libraryFormId))
  const held = (
    await db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .select(['n.id', 'n.text', 'ct.node_id as type_id', 'ct.form_key'])
      .where('ct.form_key', 'is not', null)
      .execute()
  ).filter((row) => !written.has(String(row.form_key)))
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
