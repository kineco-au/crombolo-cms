/**
 * The form an entry is of (story 744), whichever way it was made: a component over a type, a
 * form's file, a type whose entry no form sent, or one since deleted; what may be seen of the
 * answers, and what a list shows of them. docs/forms.md, "Entries".
 */
import {
  ACCOUNT_FIELDS,
  type AskedField,
  bareDictionaryWord,
  dictionaryWord,
  type FormTypes,
  formFieldType,
  type SchemaForm,
  type SchemaFormField,
  type SiteForm,
  type StoresOf,
  storingFormFields,
  withExtensionStores,
} from '@crombolo/core'
import type { FormEntry, FormEntryQuery, FormEntryRepository, FormEntryValue } from '@crombolo/data'
import {
  askedFields,
  type SchemaContentType,
  type SchemaSet,
  type SchemaTypeKind,
  typeKeyFor,
} from '@crombolo/schema'
import { entryTypeKey } from './site-entries.ts'

/** How an answer reads: a date's or a yes or no's words are the screen's. */
export type AnswerShows = 'text' | 'number' | 'yesNo' | 'date' | 'time' | 'file'

export interface EntryField {
  alias: string
  /** What the form calls it. */
  label: string
  sensitive: boolean
  shows: AnswerShows
  /** Whether it is short enough for a column. */
  short: boolean
}

export interface EntryForm {
  /** What its entries are kept under. */
  key: string
  alias: string
  name: string
  /** Its fields in their order; undefined once it is deleted. */
  fields?: readonly EntryField[]
  /** Whether its entries keep only the fields an action named, of all its type has. */
  some?: true
  /** Whether it waits for someone to approve its entries. */
  reviewed: boolean
}

/** An answer as a list or an open entry shows it. */
export interface ShownAnswer {
  fieldAlias: string
  label: string
  values: string[]
  labels?: string[]
  /** Withheld: sensitive, or not known not to be. */
  redacted: boolean
  shows: AnswerShows
  file?: true
}

/** A column of a form's entries. */
export interface EntryColumn {
  field: string
  label: string
  shows: AnswerShows
}

const COLUMNS = 4
/** The longest text an answer to a deleted form may be and still stand in a column. */
const SHORT = 80
const MEDIA = '/media/'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export const entryFormKey = (form: { key?: string; alias: string }) => form.key ?? form.alias

const SHOWS: Partial<Record<AskedField['input'], AnswerShows>> = {
  number: 'number',
  checkbox: 'yesNo',
  date: 'date',
  upload: 'file',
}

const ofAsked = (field: AskedField, word: (text: string) => string): EntryField => ({
  alias: field.alias,
  label: word(field.caption) || field.alias,
  sensitive: field.sensitive,
  shows: field.input === 'date' && field.time ? 'time' : (SHOWS[field.input] ?? 'text'),
  short: field.input !== 'textarea' && field.input !== 'upload',
})

const LONG = ['longAnswer', 'fileUpload', 'hidden']

function ofWritten(
  field: SchemaFormField,
  types: FormTypes,
  word: (text: string) => string,
): EntryField {
  const stores = formFieldType(field.type, types)?.stores
  return {
    alias: field.alias,
    label: word(field.caption ?? '') || field.alias,
    sensitive: field.sensitive === true,
    shows:
      field.type === 'date'
        ? 'date'
        : stores === 'files'
          ? 'file'
          : stores === 'number'
            ? 'number'
            : stores === 'boolean'
              ? 'yesNo'
              : 'text',
    short: !LONG.includes(field.type),
  }
}

/** A form's file, as its entries know it. Pure. */
export const writtenEntryForm = (
  form: SchemaForm,
  types: FormTypes,
  word = (text: string) => text,
): EntryForm => ({
  key: entryFormKey(form),
  alias: form.alias,
  name: form.name,
  fields: storingFormFields(form, types).map((field) => ofWritten(field, types, word)),
  reviewed: form.requiresApproval === true,
})

/** A form that is a component, as its entries know it; a password is in none. Pure. */
export const componentEntryForm = (form: SiteForm, word = (text: string) => text): EntryForm => ({
  key: entryFormKey(form),
  alias: form.alias,
  name: form.name,
  fields: form.fields
    .filter((field) => field.input !== 'password')
    .map((field) => ofAsked(field, word)),
  reviewed: form.type.requiresApproval === true,
})

const kindsIn = (
  set: SchemaSet,
): ReadonlyArray<readonly [SchemaTypeKind, readonly SchemaContentType[]]> => [
  ['document', set.contentTypes],
  ['member', set.memberTypes ?? []],
  ['media', set.mediaTypes ?? []],
]

/** The type an entry no form sent is of, with the name it was kept under. Pure. */
function typeEntryForm(
  set: SchemaSet,
  entry: Pick<FormEntry, 'formKey' | 'formAlias'>,
  word: (text: string) => string,
  storesOf: StoresOf,
): EntryForm | undefined {
  const typeKey = entryTypeKey(entry.formKey)
  if (!typeKey) return undefined
  for (const [kind, types] of kindsIn(set)) {
    const type = types.find((one) => same(one.key ?? typeKeyFor(kind, one.alias), typeKey))
    if (!type) continue
    const member = kind === 'member'
    const asked = askedFields(
      member ? { ...set, contentTypes: [...set.contentTypes, ...types] } : set,
      type,
    )
    return {
      key: entry.formKey,
      alias: entry.formAlias,
      name: entry.formKey === typeKey ? type.name : entry.formAlias,
      fields: [
        ...(member ? ACCOUNT_FIELDS.filter((field) => field.input !== 'password') : []),
        ...withExtensionStores(asked, storesOf),
      ].map((field) => ofAsked(field, word)),
      ...(type.formType ? {} : { some: true as const }),
      reviewed: type.formType?.requiresApproval === true,
    }
  }
  return undefined
}

/** The forms a site's entries may be of. */
export interface EntryForms {
  /** The forms there are, each with a key and an alias of its own. */
  readonly all: readonly EntryForm[]
  /** Whether an entry no form sent may wait for approval, as its type asks. */
  readonly typesReviewed: boolean
  /** The one an entry is of, whatever has become of it. */
  of(entry: Pick<FormEntry, 'formKey' | 'formAlias'>): EntryForm
}

export interface EntryFormsSource {
  /** The forms in files of the forms designer's. */
  written(): readonly SchemaForm[]
  types(): FormTypes
  /** The forms that are components. */
  components(): readonly SiteForm[]
  definitions(): SchemaSet
  /** What an extension's field stores, its extension here or gone (story 750). */
  storesOf: StoresOf
  /** A text with its dictionary words, in the site's own language. */
  word(): Promise<(text: string) => string>
}

/** The site's forms as they are now. */
export async function entryForms(source: EntryFormsSource): Promise<EntryForms> {
  const word = await source.word()
  const types = source.types()
  // A form's file may still name an item as `#key` alone.
  const written = (text: string) => {
    const bare = bareDictionaryWord(text)
    const braced = bare === undefined ? text : dictionaryWord(bare)
    const said = word(braced)
    return bare !== undefined && said === braced ? text : said
  }
  return entryFormsOf(
    [
      ...source.written().map((form) => writtenEntryForm(form, types, written)),
      ...source
        .components()
        .map((form) =>
          componentEntryForm(
            { ...form, fields: withExtensionStores(form.fields, source.storesOf) },
            word,
          ),
        ),
    ],
    (entry) => typeEntryForm(source.definitions(), entry, word, source.storesOf),
    source.definitions().contentTypes.some((type) => type.formType?.requiresApproval),
  )
}

/** Entries' forms from those there are and how to find a type's. Pure. */
export function entryFormsOf(
  all: readonly EntryForm[],
  typed: (entry: Pick<FormEntry, 'formKey' | 'formAlias'>) => EntryForm | undefined = () =>
    undefined,
  typesReviewed = false,
): EntryForms {
  const byKey = new Map(all.map((form) => [form.key, form]))
  const others = new Map<string, EntryForm>()
  return {
    all,
    typesReviewed,
    of(entry) {
      const { formKey: key, formAlias: alias } = entry
      const known = byKey.get(key) ?? others.get(`${key}/${alias}`)
      if (known) return known
      const form = typed(entry) ?? { key, alias, name: alias, reviewed: false }
      others.set(`${key}/${alias}`, form)
      return form
    },
  }
}

/** Every form there is, then every other that has entries, with how many of those. */
export async function formsWithEntries(
  forms: EntryForms,
  entries: FormEntryRepository,
): Promise<EntryForm[]> {
  const known = new Set(forms.all.map((form) => form.key))
  const others = (await entries.forms()).filter((left) => !known.has(left.formKey))
  return [...forms.all, ...others.map((left) => forms.of(left))]
}

/** The forms someone approves the entries of, with what no form sent and its type says waits. */
export async function reviewedForms(
  forms: EntryForms,
  entries: FormEntryRepository,
): Promise<EntryForm[]> {
  const all = forms.typesReviewed ? await formsWithEntries(forms, entries) : forms.all
  return all.filter((form) => form.reviewed)
}

// ------------------------------------------------------------------ what may be seen

const fieldOf = (form: EntryForm, alias: string) =>
  form.fields?.find((field) => same(field.alias, alias))

/**
 * Whether an answer is held back from someone who may not see sensitive ones: it was sensitive
 * as it was stored, its field is now, or nothing says and its field is gone. Pure.
 */
export function heldBack(
  form: EntryForm,
  value: Pick<FormEntryValue, 'fieldAlias' | 'sensitive'>,
): boolean {
  const field = fieldOf(form, value.fieldAlias)
  return value.sensitive === true || (field ? field.sensitive : value.sensitive === undefined)
}

/** An entries search as its reader may run it: over every answer, or over none held back. */
export async function searchFor(
  forms: EntryForms,
  entries: FormEntryRepository,
  search: string,
  maySeeSensitive: boolean,
): Promise<Pick<FormEntryQuery, 'search' | 'searchable'>> {
  if (maySeeSensitive) return { search }
  const all = await formsWithEntries(forms, entries)
  const fields = (sensitive: boolean) =>
    new Map(
      all.map((form) => [
        form.key,
        (form.fields ?? [])
          .filter((field) => field.sensitive === sensitive)
          .map((field) => field.alias.toLowerCase()),
      ]),
    )
  return { search, searchable: { open: fields(false), closed: fields(true) } }
}

/**
 * An entry's answers in its form's order and words, those the form no longer has after them.
 * What is held back is withheld here, on the way out, unless `sensitive`; a list never says so.
 * Pure.
 */
export function shownAnswers(
  form: EntryForm,
  entry: Pick<FormEntry, 'values'>,
  sensitive: boolean,
): ShownAnswer[] {
  const fields = form.fields ?? []
  const place = (alias: string) => {
    const at = fields.findIndex((field) => same(field.alias, alias))
    return at < 0 ? fields.length : at
  }
  return [...entry.values]
    .sort((a, b) => place(a.fieldAlias) - place(b.fieldAlias))
    .map((value) => {
      const field = fieldOf(form, value.fieldAlias)
      const redacted = !sensitive && heldBack(form, value)
      return {
        fieldAlias: value.fieldAlias,
        label: field?.label ?? value.fieldAlias,
        values: redacted ? [] : value.values,
        ...(value.labels && !redacted ? { labels: value.labels } : {}),
        redacted,
        shows: field?.shows ?? 'text',
        ...(field?.shows === 'file' && !redacted ? { file: true as const } : {}),
      }
    })
}

/** The fields its entries have: all it has, or those kept of a type that is not a form's. */
export async function keptFields(
  form: EntryForm,
  entries: FormEntryRepository,
): Promise<readonly EntryField[]> {
  if (!form.some || !form.fields) return form.fields ?? []
  const held = await entries.fields(form.key)
  return form.fields.filter((field) => held.some((alias) => same(alias, field.alias)))
}

const fits = (text: string) =>
  text.length <= SHORT && !text.includes('\n') && !text.startsWith(MEDIA)

/**
 * The columns of a form's entries: its first short answers, none sensitive. A deleted form's are
 * what is known not to be and is short in the entries shown.
 */
export async function entryColumns(
  form: EntryForm,
  entries: FormEntryRepository,
  shown: readonly Pick<FormEntry, 'values'>[],
): Promise<EntryColumn[]> {
  if (form.fields)
    return (await keptFields(form, entries))
      .filter((field) => field.short && !field.sensitive)
      .slice(0, COLUMNS)
      .map(({ alias, label, shows }) => ({ field: alias, label, shows }))
  const answers = shown.flatMap((entry) => entry.values)
  return [...new Set(answers.map((value) => value.fieldAlias))]
    .filter((alias) =>
      answers
        .filter((value) => value.fieldAlias === alias)
        .every((value) => value.sensitive === false && value.values.every(fits)),
    )
    .slice(0, COLUMNS)
    .map((alias) => ({ field: alias, label: alias, shows: 'text' }))
}

const SAYS = 120

/** The start of an entry's answers on one line, whoever reads it: none sensitive, no file. Pure. */
export function saysOf(entry: Pick<FormEntry, 'values'>, form: EntryForm): string {
  const line = shownAnswers(form, entry, false)
    .filter((value) => !value.redacted && !value.file)
    .map((value) => (value.labels ?? value.values).join(', ').replace(/\s+/g, ' ').trim())
    .filter((text) => text && (form.fields || !text.startsWith(MEDIA)))
    .join(' · ')
  return line.length > SAYS ? `${line.slice(0, SAYS - 1)}…` : line
}
