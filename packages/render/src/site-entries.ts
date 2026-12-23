/**
 * `site().entries` (story 743): what was sent kept as an entry, in one call from an action, a
 * route, a job or an event handler. This is the side the site's code calls: it says which type
 * it was handed, lays the answers out by field and settles whether to intercept, wherever the
 * code runs; a port keeps the entry. docs/forms.md, "Storing an entry from an action".
 */
import { Outcome, ok, type Result } from '@crombolo/core'
import type { TypeDefinition } from './definitions.ts'
import { interceptsHere } from './interceptable.ts'
import { type EntrySent, sayEntry } from './site-sends.ts'
import { type CarriedFile, carried } from './visit-scratch.ts'

/** A kind of type whose fields and entries' name the call says. */
export type OtherTypeKind = 'page' | 'block' | 'composition' | 'media' | 'member'

/** What a field may be given in place of a posted form. */
export type AnswerGiven =
  | string
  | number
  | boolean
  | Date
  | File
  | readonly (string | number | File)[]
  | null

/** An answer as an entry keeps it, by its field's kind; an upload is its address. */
export type StoredAnswer = string | number | boolean | string[]

/** The answers of a form's type, each as the type says or not given. */
export type AnswersGiven<Properties> = unknown extends Properties
  ? Readonly<Record<string, AnswerGiven | undefined>>
  : {
      readonly [K in keyof Properties]?:
        | Properties[K]
        | null
        | (NonNullable<Properties[K]> extends readonly unknown[]
            ? readonly (string | File)[]
            : NonNullable<Properties[K]> extends string
              ? Date | File
              : never)
    }

/** The properties of another kind of type an entry may keep; a member's account's too, but no password. */
export type EntryField<Kind, Properties> =
  | (unknown extends Properties ? string : Exclude<Extract<keyof Properties, string>, 'password'>)
  | (Kind extends 'member' ? 'name' | 'email' | 'username' : never)

/** An entry just kept. */
export interface StoredEntry<Values = Record<string, StoredAnswer>> {
  key: string
  /** What it holds, each answer as its field's kind; one left empty is not there. */
  values: Values
}

/** Entries of the site's forms and types, as the Inbox lists them. */
export interface SiteEntries {
  /**
   * Keeps an entry of a form's type, from the form an action was posted, whole, or from values.
   * Refused with what is wrong with each field. `name` is what it is listed under in place of
   * the type's own.
   */
  store<Properties>(
    type: TypeDefinition<'form', Properties>,
    answers: FormData | AnswersGiven<Properties>,
    options?: { name?: string },
  ): Promise<Result<StoredEntry<Properties>, 400 | 403 | 422>>
  /** The same of a type that is not a form's, which keeps the `fields` named, under `name`. */
  store<
    Kind extends OtherTypeKind,
    Properties,
    const Field extends EntryField<Kind, Properties> = EntryField<Kind, Properties>,
  >(
    type: TypeDefinition<Kind, Properties>,
    answers: FormData | { readonly [F in Field]?: AnswerGiven },
    options: { fields: readonly Field[]; name: string },
  ): Promise<Result<StoredEntry<{ [F in Field]?: StoredAnswer }>, 400 | 403 | 422>>
}

/**
 * What a definition says of itself, plain enough to find its file by: it is handed over as the
 * object its file exports, which knows neither its alias nor its kind.
 */
export interface TypeSaid {
  key?: string
  name: string
  /** Its own properties, sorted, those in its groups and tabs among them. */
  properties: string[]
}

/** An entry as it is asked for, laid out by field. */
export interface EntryAsked {
  type: TypeSaid | { alias: string }
  /** Each answer by its field, in the order given; one of several has its field again. */
  answers: Array<[field: string, answer: string | File | CarriedFile]>
  /** `form` is what a visitor posted; `values` what the site's code made of it. */
  from: 'form' | 'values'
  /** The fields given something that is no answer. */
  unusable?: string[]
  fields?: string[]
  name?: string
  /** Kept as the visit's temporary record, and never among the live site's. */
  intercepted?: boolean
}

/** An entry kept, and the names it was given that are none of its fields. */
export type EntryKept = StoredEntry & {
  ignored: string[]
  /** The entry for a call that sends it on (story 746). */
  said: EntrySent
}

/** Keeps an entry: here, or on the node a workspace's process belongs to. */
export type EntriesPort = (asked: EntryAsked) => Promise<Result<EntryKept, 400 | 403 | 404 | 422>>

interface Part {
  properties?: object
  groups?: readonly Part[]
  tabs?: readonly Part[]
}
const aliasesIn = (part: Part): string[] => [
  ...Object.keys(part.properties ?? {}),
  ...(part.groups ?? []).flatMap(aliasesIn),
  ...(part.tabs ?? []).flatMap(aliasesIn),
]

/** What a type handed over says of itself; undefined for anything that is not one a site wrote. */
export function typeSaid(type: unknown): TypeSaid | undefined {
  if (typeof type !== 'object' || type === null) return undefined
  const { key, name } = type as { key?: unknown; name?: unknown }
  if (typeof name !== 'string') return undefined
  return {
    ...(typeof key === 'string' ? { key } : {}),
    name,
    properties: aliasesIn(type as Part).sort(),
  }
}

/** One value as the text a form would have posted; undefined for one no answer can be. */
function answerOf(value: unknown): string | File | undefined {
  if (value instanceof File) return value
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString()
  if (typeof value === 'string' || typeof value === 'boolean') return String(value)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

function laidOut(given: FormData | object): Pick<EntryAsked, 'answers' | 'from' | 'unusable'> {
  if (given instanceof FormData) return { answers: [...given.entries()], from: 'form' }
  const answers: EntryAsked['answers'] = []
  const unusable: string[] = []
  for (const [field, value] of Object.entries(given)) {
    if (value === undefined || value === null) continue
    const each = (Array.isArray(value) ? value : [value]).map(answerOf)
    if (each.includes(undefined)) unusable.push(field)
    else for (const answer of each) answers.push([field, answer as string | File])
  }
  return { answers, from: 'values', ...(unusable.length > 0 ? { unusable } : {}) }
}

const PORT = Symbol.for('crombolo.entries-port')

/** The port `site().entries` keeps its entries through, for a workspace's process to reach. */
export const entriesPortOf = (entries: SiteEntries): EntriesPort | undefined =>
  (entries as { [PORT]?: EntriesPort })[PORT]

/** `site().entries` over what keeps an entry. */
export function siteEntries(port: EntriesPort): SiteEntries {
  const store = async (
    type: unknown,
    given: unknown,
    options: { fields?: unknown; name?: unknown } = {},
  ): Promise<Result<StoredEntry, 400 | 403 | 422>> => {
    const said = typeSaid(type)
    if (!said) return Outcome.badRequest('An entry is stored with one of the site’s own types.')
    if (typeof given !== 'object' || given === null || Array.isArray(given))
      return Outcome.badRequest('An entry is stored from a posted form, or from values by field.')
    const { fields, name } = options ?? {}
    const kept = await port({
      type: said,
      ...laidOut(given),
      ...(Array.isArray(fields) ? { fields: fields.map(String) } : {}),
      ...(typeof name === 'string' ? { name } : {}),
      intercepted: await interceptsHere(),
    })
    if (!kept.isOk()) return kept as Outcome<400 | 403 | 422>
    const { key, values, said: sent } = kept.value
    return ok(sayEntry({ key, values }, () => sent))
  }
  return Object.defineProperty({ store } as SiteEntries, PORT, { value: port })
}

/** An entry asked for with its files carried by their bytes, to cross to another process. */
export const carriedEntry = async (asked: EntryAsked): Promise<EntryAsked> =>
  (await carried(asked)) as EntryAsked
