/**
 * Form entries: what visitors submitted. `docs/forms.md`.
 *
 * Keyed by the form's UUID rather than a foreign key, because the definition is
 * a file. An entry outlives its definition on purpose.
 *
 * Values are stored as text whatever the field collects — a number as its
 * decimal string, a checkbox as `true`/`false`, a multiple choice as one row
 * per selection. The field type in the definition says how to read it back,
 * which keeps this table free of a type column that could disagree with the
 * file.
 */
import { randomUUID } from 'node:crypto'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { sql } from '../query.ts'
import { dropScratchEmailsOf } from '../scratch-records.ts'
import { deleteEntryJobs, forgetEntryWork } from './entry-work.ts'

/** Where an entry is in its life: approval is the only transition. */
export type FormEntryState = 'submitted' | 'approved' | 'rejected'

export const FORM_ENTRY_STATES: readonly FormEntryState[] = ['submitted', 'approved', 'rejected']

export interface FormEntryValue {
  fieldAlias: string
  /** One row per selection for a multi-value field, in the order submitted. */
  values: string[]
  /**
   * What the visitor saw for each value, when the choice came from a source and
   * the value is a key; present only then.
   */
  labels?: string[]
  /**
   * Whether its field was sensitive as it was answered. Left out where nothing says, as in an
   * entry from before 0.109.0 (story 744), which is read as sensitive once its field is gone.
   */
  sensitive?: boolean
}

export interface FormEntry {
  id: string
  formKey: string
  /** The alias the form had when this was submitted, for an orphaned entry. */
  formAlias: string
  state: FormEntryState
  culture: string | null
  /** The page the form was submitted from, when it was on one. */
  pageKey: string | null
  /** The Library form it came through (story 239); null for a form picked directly. */
  libraryKey: string | null
  /** A salted hash, never an address: enough to rate-limit, not a liability. */
  ipHash: string | null
  userAgent: string | null
  spam: boolean
  createDate: Date
  updateDate: Date
  values: FormEntryValue[]
}

export type FormEntryInput = Omit<
  FormEntry,
  'id' | 'createDate' | 'updateDate' | 'state' | 'spam' | 'libraryKey'
> & {
  state?: FormEntryState
  spam?: boolean
  libraryKey?: string | null
}

export interface FormEntryQuery {
  /** One form, several, or every form when left out. */
  formKey?: string | readonly string[]
  /** Only the entries that came through this Library form; `null` for those that came through none. */
  libraryKey?: string | null
  /** Only the entries sent from this page (story 749); `null` for those sent from none. */
  pageKey?: string | null
  state?: FormEntryState | readonly FormEntryState[]
  /** Only the entries filled in in this language. */
  culture?: string
  /** Inclusive; the entries view defaults to the last month. */
  from?: Date
  to?: Date
  /** Matched against any value, which is what the list's search box does. */
  search?: string
  /**
   * For someone who may not see sensitive answers, what `search` may match, each field by form
   * key, lower-cased: an answer stored as not sensitive, unless its field is `closed`, and one
   * nothing is said of where its field is `open`. Left out, every answer.
   */
  searchable?: {
    open: ReadonlyMap<string, Iterable<string>>
    closed?: ReadonlyMap<string, Iterable<string>>
  }
  includeSpam?: boolean
  skip?: number
  take?: number
}

interface EntryRow {
  id: string
  form_key: string
  form_alias: string
  state: string
  culture: string | null
  page_key: string | null
  library_key: string | null
  ip_hash: string | null
  user_agent: string | null
  spam: unknown
  create_date: unknown
  update_date: unknown
}

interface ValueRow {
  entry_id: string
  field_alias: string
  sort_order: number
  value: string | null
  label: string | null
  sensitive: unknown
}

const COLUMNS = [
  'id',
  'form_key',
  'form_alias',
  'state',
  'culture',
  'page_key',
  'library_key',
  'ip_hash',
  'user_agent',
  'spam',
  'create_date',
  'update_date',
] as const

const state = (value: string): FormEntryState =>
  FORM_ENTRY_STATES.includes(value as FormEntryState) ? (value as FormEntryState) : 'submitted'

const hydrate = (row: EntryRow, values: FormEntryValue[]): FormEntry => ({
  id: row.id,
  formKey: row.form_key,
  formAlias: row.form_alias,
  state: state(row.state),
  culture: row.culture,
  pageKey: row.page_key,
  libraryKey: row.library_key,
  ipHash: row.ip_hash,
  userAgent: row.user_agent,
  spam: fromDbBool(row.spam),
  createDate: DbDate.fromDb(row.create_date) ?? new Date(0),
  updateDate: DbDate.fromDb(row.update_date) ?? new Date(0),
  values,
})

/** Value rows into one entry per id, each field's selections in order. */
function group(rows: readonly ValueRow[]): Map<string, FormEntryValue[]> {
  const byEntry = new Map<string, Map<string, ValueRow[]>>()
  for (const row of rows) {
    const fields = byEntry.get(row.entry_id) ?? new Map<string, ValueRow[]>()
    byEntry.set(row.entry_id, fields)
    const values = fields.get(row.field_alias) ?? []
    fields.set(row.field_alias, values)
    values.push(row)
  }
  const out = new Map<string, FormEntryValue[]>()
  for (const [id, fields] of byEntry)
    out.set(
      id,
      [...fields].map(([fieldAlias, list]) => {
        const values = list.map((row) => row.value ?? '')
        const known = list.every((row) => row.sensitive !== null)
        return {
          fieldAlias,
          values,
          ...(list.some((row) => row.label !== null)
            ? { labels: list.map((row, i) => row.label ?? (values[i] as string)) }
            : {}),
          ...(known ? { sensitive: list.some((row) => fromDbBool(row.sensitive)) } : {}),
        }
      }),
    )
  return out
}

/** A form's field as one text, its alias in lower case. */
const fieldOf = (formKey: string, alias: string) => `${formKey}/${alias}`

export class FormEntryRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** The values for a page of entries, in one query rather than one each. */
  async #valuesFor(ids: readonly string[]): Promise<Map<string, FormEntryValue[]>> {
    if (ids.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('form_entry_value')
      .select(['entry_id', 'field_alias', 'sort_order', 'value', 'label', 'sensitive'])
      .where('entry_id', 'in', [...ids])
      .orderBy('field_alias')
      .orderBy('sort_order')
      .execute()
    return group(rows)
  }

  async byId(id: string): Promise<FormEntry | undefined> {
    const row = await this.#db.q
      .selectFrom('form_entry')
      .select(COLUMNS)
      .where('id', '=', id)
      .executeTakeFirst()
    if (!row) return undefined
    return hydrate(row, (await this.#valuesFor([id])).get(id) ?? [])
  }

  /** The languages a form's entries were filled in. */
  async languages(formKey: string): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('form_entry')
      .select('culture')
      .distinct()
      .where('form_key', '=', formKey)
      .where('culture', 'is not', null)
      .orderBy('culture')
      .execute()
    return rows.flatMap((row) => (row.culture ? [row.culture] : []))
  }

  /** The pages a form's entries were sent from, null among them where some were from none. */
  async pages(formKey: string): Promise<Array<string | null>> {
    const rows = await this.#db.q
      .selectFrom('form_entry')
      .select('page_key')
      .distinct()
      .where('form_key', '=', formKey)
      .execute()
    return rows.map((row) => row.page_key)
  }

  async list(query: FormEntryQuery): Promise<{ total: number; items: FormEntry[] }> {
    const search = query.search ? `%${query.search.toLowerCase()}%` : undefined
    const forms = query.formKey === undefined ? undefined : [query.formKey].flat()
    const states = query.state ? [query.state].flat() : undefined
    if (forms?.length === 0 || states?.length === 0) return { total: 0, items: [] }
    const asked = forms && new Set(forms)
    const named = (fields: ReadonlyMap<string, Iterable<string>> | undefined) =>
      this.#db.dialect.textRows(
        [...(fields ?? [])].flatMap(([key, aliases]) =>
          !asked || asked.has(key) ? [...aliases].map((alias) => fieldOf(key, alias)) : [],
        ),
      )
    const { searchable } = query
    const field = sql<string>`e.form_key || '/' || lower(v.field_alias)`
    const matching = this.#db.q
      .selectFrom('form_entry')
      .$if(forms !== undefined, (q) => q.where('form_key', 'in', forms as string[]))
      .$if(query.libraryKey !== undefined, (q) =>
        query.libraryKey === null
          ? q.where('library_key', 'is', null)
          : q.where('library_key', '=', query.libraryKey as string),
      )
      .$if(query.pageKey !== undefined, (q) =>
        query.pageKey === null
          ? q.where('page_key', 'is', null)
          : q.where('page_key', '=', query.pageKey as string),
      )
      .$if(states !== undefined, (q) => q.where('state', 'in', states as FormEntryState[]))
      .$if(Boolean(query.culture), (q) => q.where('culture', '=', query.culture as string))
      .$if(Boolean(query.from), (q) =>
        q.where('create_date', '>=', DbDate.toDb(query.from as Date)),
      )
      .$if(Boolean(query.to), (q) => q.where('create_date', '<=', DbDate.toDb(query.to as Date)))
      // Spam is stored and flagged rather than dropped — a false positive that
      // silently discarded an enquiry is worse than one to review — so it is
      // hidden from the list by default rather than absent from the table.
      .$if(!query.includeSpam, (q) => q.where('spam', '=', this.#db.dialect.boolValue(false)))
      .$if(search !== undefined, (q) =>
        q.where('id', 'in', (eb) =>
          eb
            .selectFrom('form_entry_value as v')
            .innerJoin('form_entry as e', 'e.id', 'v.entry_id')
            .select('v.entry_id')
            .where((v) =>
              v.or([
                v(v.fn('lower', ['v.value']), 'like', search as string),
                v(v.fn('lower', ['v.label']), 'like', search as string),
              ]),
            )
            .$if(searchable !== undefined, (q) =>
              q
                .where(field, 'not in', named(searchable?.closed))
                .where((v) =>
                  v.or([
                    v('v.sensitive', '=', this.#db.dialect.boolValue(false)),
                    v.and([v('v.sensitive', 'is', null), v(field, 'in', named(searchable?.open))]),
                  ]),
                ),
            ),
        ),
      )

    const counted = await matching.select(sql<number>`count(*)`.as('total')).executeTakeFirst()
    const rows = await matching
      .select(COLUMNS)
      .orderBy('create_date', 'desc')
      .orderBy('id')
      .limit(query.take ?? 100)
      .offset(query.skip ?? 0)
      .execute()
    const values = await this.#valuesFor(rows.map((row) => row.id))
    return {
      total: Number(counted?.total ?? 0),
      items: rows.map((row) => hydrate(row, values.get(row.id) ?? [])),
    }
  }

  /** How many entries a form has, for a form with a hard cap. */
  async count(formKey: string, options: { includeSpam?: boolean } = {}): Promise<number> {
    const row = await this.#db.q
      .selectFrom('form_entry')
      .select(sql<number>`count(*)`.as('total'))
      .where('form_key', '=', formKey)
      .$if(!options.includeSpam, (q) => q.where('spam', '=', this.#db.dialect.boolValue(false)))
      .executeTakeFirst()
    return Number(row?.total ?? 0)
  }

  async create(input: FormEntryInput, id: string = randomUUID()): Promise<FormEntry> {
    const now = new Date()
    await this.#db.q
      .insertInto('form_entry')
      .values({
        id,
        form_key: input.formKey,
        form_alias: input.formAlias,
        state: input.state ?? 'submitted',
        culture: input.culture,
        page_key: input.pageKey,
        library_key: input.libraryKey ?? null,
        ip_hash: input.ipHash,
        user_agent: input.userAgent,
        spam: this.#db.dialect.boolValue(input.spam ?? false),
        create_date: DbDate.toDb(now),
        update_date: DbDate.toDb(now),
      })
      .execute()
    await this.#writeValues(id, input.values)
    await inboxChanged(this.#db)
    return (await this.byId(id)) as FormEntry
  }

  async #writeValues(id: string, values: readonly FormEntryValue[]): Promise<void> {
    for (const value of values) {
      // An empty list still means "this field was answered with nothing", which
      // is different from the field being absent; one empty row records it.
      const list = value.values.length === 0 ? [''] : value.values
      for (const [sort, text] of list.entries())
        await this.#db.q
          .insertInto('form_entry_value')
          .values({
            entry_id: id,
            field_alias: value.fieldAlias,
            sort_order: sort,
            value: text,
            label: value.labels?.[sort] ?? null,
            sensitive:
              value.sensitive === undefined ? null : this.#db.dialect.boolValue(value.sensitive),
          })
          .execute()
    }
  }

  /**
   * Approve or reject. Returns undefined when there is no such entry, so a
   * caller can tell "gone" from "done".
   */
  async setState(id: string, next: FormEntryState): Promise<FormEntry | undefined> {
    return (await this.decide(id, next))?.entry
  }

  /** The same, saying whether it was in another state: of two at once, one changed it. */
  async decide(
    id: string,
    next: FormEntryState,
  ): Promise<{ entry: FormEntry; changed: boolean } | undefined> {
    const rows = await this.#db.q
      .updateTable('form_entry')
      .set({ state: next, update_date: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('state', '<>', next)
      .returning('id')
      .execute()
    const changed = rows.length > 0
    if (changed) await inboxChanged(this.#db)
    const entry = await this.byId(id)
    return entry && { entry, changed }
  }

  /** Marks an entry as spam, or clears the mark after a person looked. */
  async setSpam(id: string, spam: boolean): Promise<FormEntry | undefined> {
    const existing = await this.byId(id)
    if (!existing) return undefined
    await this.#db.q
      .updateTable('form_entry')
      .set({ spam: this.#db.dialect.boolValue(spam), update_date: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
    await inboxChanged(this.#db)
    return this.byId(id)
  }

  /** Replaces an entry's values, for the backoffice's edit of one. */
  async setValues(id: string, values: readonly FormEntryValue[]): Promise<FormEntry | undefined> {
    const existing = await this.byId(id)
    if (!existing) return undefined
    // An edit sends values only: an answer stays sensitive, and a label still describes a value
    // left as it was.
    const before = new Map(existing.values.map((value) => [value.fieldAlias, value]))
    const kept = values.map((value) => {
      const old = before.get(value.fieldAlias)
      const marked = value.sensitive === undefined ? { ...value, sensitive: old?.sensitive } : value
      if (value.labels || !old?.labels) return marked
      const labels = value.values.map((v) => old.labels?.[old.values.indexOf(v)] ?? v)
      return { ...marked, labels }
    })
    await this.#db.q.deleteFrom('form_entry_value').where('entry_id', '=', id).execute()
    await this.#writeValues(id, kept)
    await this.#db.q
      .updateTable('form_entry')
      .set({ update_date: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
    return this.byId(id)
  }

  /** Deletes an entry and every copy of its answers: with it go the jobs that were handed them. */
  async remove(id: string): Promise<boolean> {
    return this.#db.transaction(async (tx) => {
      const gone = await new FormEntryRepository(tx).#delete(id)
      await deleteEntryJobs(tx, id)
      await dropScratchEmailsOf(tx, id)
      return gone
    })
  }

  /** Takes back an entry whose post was refused after it was kept; what its code queued still runs. */
  async takeBack(id: string): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await new FormEntryRepository(tx).#delete(id)
      await forgetEntryWork(tx, id)
    })
  }

  async #delete(id: string): Promise<boolean> {
    const existing = await this.byId(id)
    if (!existing) return false
    // Explicit rather than relying on the cascade: SQLite enforces foreign keys
    // only when the pragma is on, and this must not depend on that.
    await this.#db.q.deleteFrom('form_entry_value').where('entry_id', '=', id).execute()
    await this.#db.q.deleteFrom('form_entry').where('id', '=', id).execute()
    await inboxChanged(this.#db)
    return true
  }

  /** Whether any entry but these holds this very answer, as two may the address of one upload. */
  async heldByOthers(value: string, ids: readonly string[]): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('form_entry_value')
      .select('entry_id')
      .distinct()
      .where('value', '=', value)
      .execute()
    return rows.some((row) => !ids.includes(row.entry_id))
  }

  /** Every form that has entries, with how many and the alias it had last, deleted ones too. */
  async forms(): Promise<{ formKey: string; formAlias: string; total: number }[]> {
    const rows = await this.#db.q
      .selectFrom('form_entry')
      .select((eb) => [
        'form_key',
        'form_alias',
        sql<number>`count(*)`.as('total'),
        eb.fn.max('create_date').as('last'),
      ])
      .groupBy(['form_key', 'form_alias'])
      .execute()
    const at = (row: (typeof rows)[number]) => DbDate.fromDb(row.last)?.getTime() ?? 0
    const forms = new Map<string, { formKey: string; formAlias: string; total: number }>()
    for (const row of rows.sort((a, b) => at(b) - at(a))) {
      const { total } = forms.get(row.form_key) ?? { total: 0 }
      forms.set(row.form_key, {
        formKey: row.form_key,
        formAlias: forms.get(row.form_key)?.formAlias ?? row.form_alias,
        total: total + Number(row.total),
      })
    }
    return [...forms.values()].sort((a, b) => a.formAlias.localeCompare(b.formAlias))
  }

  /** How many entries of these forms there are, or of those with an answer to a field that isn't blank. */
  async countOver(formKeys: readonly string[], field?: string): Promise<number> {
    if (formKeys.length === 0) return 0
    const row = await this.#db.q
      .selectFrom('form_entry as e')
      .select(sql<number>`count(*)`.as('n'))
      .where('e.form_key', 'in', [...formKeys])
      .$if(field !== undefined, (q) =>
        q.where('e.id', 'in', (eb) =>
          eb
            .selectFrom('form_entry_value as v')
            .select('v.entry_id')
            .where((v) => v(v.fn('lower', ['v.field_alias']), '=', (field as string).toLowerCase()))
            .where('v.value', '<>', ''),
        ),
      )
      .executeTakeFirst()
    return Number(row?.n ?? 0)
  }

  /** The fields a form's entries hold an answer to, whether or not it still has them. */
  async fields(formKey: string): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('form_entry_value as v')
      .innerJoin('form_entry as e', 'e.id', 'v.entry_id')
      .select('v.field_alias')
      .distinct()
      .where('e.form_key', '=', formKey)
      .orderBy('v.field_alias')
      .execute()
    return rows.map((row) => row.field_alias)
  }
}
