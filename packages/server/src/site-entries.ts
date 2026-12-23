/**
 * Keeping an entry (story 743), for `site().entries.store` and `crombolo entries add`: the type
 * found and its fields read, what was sent converted and checked by them, and the entry kept in
 * `form_entry`, or, off the live site, in the visit's scratch store.
 * docs/forms.md, "Storing an entry from an action".
 */
import { createHash } from 'node:crypto'
import {
  type AskedField,
  checkAnswers,
  DEFAULT_UPLOAD_SETTINGS,
  FORM_HONEYPOT_FIELD,
  type FormFieldError,
  type FormValueToStore,
  isUploadAllowed,
  Outcome,
  ok,
  type Result,
  resolveDictionaryWords,
  type SubmittedValues,
  typedAnswers,
  type UploadSettings,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'
import {
  type Db,
  dropScratchRecord,
  FormEntryRepository,
  type FormEntryState,
  keepScratchRecord,
  type ScratchPlace,
  scratchRecords,
} from '@crombolo/data'
import {
  type CarriedFile,
  dictionaryWordIn,
  type EntryAsked,
  type EntryKept,
  type EntrySent,
  type ExtensionFieldsPort,
  isCarriedFile,
  listIntercepted,
  type PublishedCache,
  requestValues,
  type TypeSaid,
} from '@crombolo/render'
import {
  askedFields,
  effectiveProperties,
  placedProperties,
  type SchemaContentType,
  type SchemaSet,
  type SchemaTypeKind,
  typeKeyFor,
} from '@crombolo/schema'
import { askable, extensionErrors, NOT_OFFERED } from './extension-fields.ts'
import { heldSends } from './held-sends.ts'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'
import { keepFile } from './scratch-own.ts'
import { temporaryIn, temporaryRefusal } from './scratch-refusals.ts'
import { hashIp } from './signing.ts'
import { type SentFrom, siteWriteScope } from './site-content.ts'

const log = logger('forms')

/** An entry as a visit's scratch store holds it. */
export interface HeldEntry {
  made: true
  formKey: string
  formAlias: string
  /** What it is listed under. */
  formName: string
  state: FormEntryState
  /** Judged so before the form's action was run (story 742). */
  spam?: true
  culture: string | null
  pageKey: string | null
  values: FormValueToStore[]
}

/** What the card lists an entry as. */
export const entryWords = (name: string): string => `Store an entry in ${name}`

export const FULL = 'This form is no longer accepting entries.'
export const NOT_ACCEPTED = 'Some answers are missing or not valid.'
const NOT_IN_A_RENDER =
  'A page render reads the site and never changes it: write from an action, a route, a job or an event.'

const MOST_NAME = 255
/** What a password's field is called, `confirmPassword` as well: never kept, whatever asks. */
export const PASSWORD = /password$/i
/** The fields Crombolo's own markup adds to a form. */
const isCrombolos = (field: string) => field.startsWith('__') || field === FORM_HONEYPOT_FIELD

const account = (alias: string, caption: string, rest: Partial<AskedField> = {}): AskedField => ({
  alias,
  input: 'text',
  kind: 'string',
  caption,
  mandatory: true,
  sensitive: false,
  autocomplete: alias,
  ...rest,
})
/** What a member has that is no property of their type, but for the password. */
const ACCOUNT: readonly AskedField[] = [
  account('name', 'Name'),
  account('email', 'Email address', { input: 'email' }),
  account('username', 'Sign-in name', { mandatory: false }),
]

export interface FoundType {
  kind: SchemaTypeKind
  type: SchemaContentType
}

export const typesIn = (set: SchemaSet): FoundType[] => [
  ...set.contentTypes.map((type) => ({ kind: 'document' as const, type })),
  ...(set.memberTypes ?? []).map((type) => ({ kind: 'member' as const, type })),
  ...(set.mediaTypes ?? []).map((type) => ({ kind: 'media' as const, type })),
]

export const keyOf = ({ kind, type }: FoundType) =>
  (type.key ?? typeKeyFor(kind, type.alias)).toLowerCase()

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((one, at) => one === b[at])

/**
 * The types a definition handed over may be: by its key, else by its name and properties, and
 * where a file was changed since it was loaded, by its name alone. Pure.
 */
export function typesSaid(set: SchemaSet, said: TypeSaid): FoundType[] {
  const types = typesIn(set)
  if (said.key !== undefined)
    return types.filter((found) => keyOf(found) === said.key?.toLowerCase())
  const named = types.filter(({ type }) => type.key === undefined && type.name === said.name)
  const same = named.filter(({ type }) =>
    sameList(
      placedProperties(type)
        .map(({ property }) => property.alias)
        .sort(),
      said.properties,
    ),
  )
  return same.length === 0 && named.length === 1 ? named : same
}

/**
 * What an entry no form sent is kept under: its type's key and alias, or for one with a name of
 * its own that name, its key beginning with the type's (`entryTypeKey`). Pure.
 */
export function entryFormOf(
  typeKey: string,
  typeAlias: string,
  name?: string,
): { key: string; alias: string } {
  const key = typeKey.toLowerCase()
  if (name === undefined) return { key, alias: typeAlias }
  const hash = createHash('sha256').update(name.trim().toLowerCase()).digest('hex').slice(0, 24)
  return { key: `${key}.${hash}`, alias: name.trim() }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The key of the type an entry no form sent is of; undefined where the key is no type's. Pure. */
export function entryTypeKey(formKey: string): string | undefined {
  const [key = '', hash, ...rest] = formKey.split('.')
  return UUID.test(key) && rest.length === 0 && /^(?:[0-9a-f]{24})?$/.test(hash ?? '')
    ? key
    : undefined
}

/** A member type is composed of member types, which are kept apart from the rest. */
const withMembers = (set: SchemaSet): SchemaSet => ({
  ...set,
  contentTypes: [...set.contentTypes, ...(set.memberTypes ?? [])],
})

/** Every property a type has, by alias, whether or not a visitor could fill it in. */
const propertiesOf = (set: SchemaSet, { kind, type }: FoundType): Set<string> =>
  new Set([
    ...effectiveProperties(kind === 'member' ? withMembers(set) : set, type).map((p) => p.alias),
    ...(kind === 'member' ? ACCOUNT.map((field) => field.alias) : []),
  ])

/** The fields an entry of a type keeps, or why it cannot be said. Pure. */
export function entryFields(
  set: SchemaSet,
  { kind, type }: FoundType,
  named: readonly string[] | undefined,
): AskedField[] | string {
  const all = askedFields(kind === 'member' ? withMembers(set) : set, type)
  if (type.formType) return all.filter((field) => !PASSWORD.test(field.alias))
  const password = named?.find((alias) => PASSWORD.test(alias))
  if (password !== undefined)
    return `A password is never kept in an entry: leave out "${password}".`
  const known = new Map(
    [...(kind === 'member' ? ACCOUNT : []), ...all].map((field) => [field.alias, field]),
  )
  const fields: AskedField[] = []
  for (const alias of new Set(named)) {
    const field = known.get(alias)
    if (!field) return `"${alias}" is not a property of "${type.name}" a visitor can fill in.`
    fields.push(field)
  }
  return fields
}

export interface SiteEntriesDeps {
  db: Db
  /** The definitions as they are where the call is made: a workspace's own, in its action. */
  definitions(): Promise<SchemaSet>
  /** The same read from the files again, for a type written a moment ago. */
  refreshed(): Promise<SchemaSet>
  /** The pages as they are where the call is made, for the page it was sent from and its choices. */
  cache(): PublishedCache
  mediaFiles: Pick<MediaFileStore, 'saveTemporary' | 'place' | 'remove'>
  uploads?: UploadSettings
  /** The site's signing secret, which an address is hashed with. */
  secret: string
  scratch: {
    here(start: boolean): ScratchPlace | undefined
    visiting(): ScratchPlace | undefined
  }
  /** What checks the fields an extension makes (story 750). */
  extensionFields: ExtensionFieldsPort
  /** Whether to say which posted fields were left out: a site in development. */
  development: boolean
}

/** 404 is a type named by an alias no type has. */
type Kept = Result<EntryKept, 400 | 403 | 404 | 422>

/** What the command line says of an entry beside its fields. */
export interface EntryExtras {
  culture?: string | null
}

/** An entry of a form's post (story 742), its answers checked already: what is left is to keep it. */
export interface FormEntryToKeep {
  /** The form's own key, or its alias where it has none, which its entries are listed by. */
  form: { key: string; alias: string; name: string }
  /** The language of the page that drew it. */
  culture: string | null
  values: FormValueToStore[]
  /** Each upload's file, by its field; one crossing from a workspace's process by its bytes. */
  files: Array<[field: string, file: File | CarriedFile]>
  spam?: true
  intercepted: boolean
}

/** An entry just kept, with what it takes to take it back. */
export interface KeptFormEntry {
  key: string
  /** Its answers, each upload's address in place of its name. */
  values: FormValueToStore[]
  intercepted: boolean
  files: string[]
}

/** What a form's post keeps its entry through. */
export interface FormEntries {
  /** Whether a form with a cap has all the entries it takes. */
  full(asked: { key: string; most: number; intercepted: boolean }): Promise<boolean>
  keep(asked: FormEntryToKeep): Promise<Result<KeptFormEntry, 403 | 422>>
  /** Takes back an entry whose action went on to refuse or fail, its uploads with it. */
  drop(kept: KeptFormEntry): Promise<void>
}

/**
 * An entry as it may be sent on (story 746): what each field was answered, in the form's order,
 * and never a password. Pure.
 */
export function entrySent(
  of: Omit<EntrySent, 'fields'>,
  fields: readonly AskedField[],
  values: readonly FormValueToStore[],
): EntrySent {
  const answered = new Map(values.map((value) => [value.fieldAlias, value]))
  return {
    ...of,
    fields: fields
      .filter(({ alias, input }) => input !== 'password' && !PASSWORD.test(alias))
      .map(({ alias, caption, input, sensitive }) => {
        const answer = answered.get(alias)
        return {
          alias,
          caption: caption || alias,
          input,
          sensitive,
          ...(answer ? { values: answer.values } : {}),
          ...(answer?.labels ? { labels: answer.labels } : {}),
        }
      }),
  }
}

export type StoreEntry = ((asked: EntryAsked, extras?: EntryExtras) => Promise<Kept>) & {
  /** The same store for a form's own post. */
  readonly forms: FormEntries
}

const extensionOf = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.')
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : ''
}

/** What was sent, as the check takes it: files by name and size, and what is wrong already. */
function sorted(
  { answers, from, unusable }: Pick<EntryAsked, 'answers' | 'from' | 'unusable'>,
  fields: readonly AskedField[],
  uploads: UploadSettings = DEFAULT_UPLOAD_SETTINGS,
) {
  const byAlias = new Map(fields.map((field) => [field.alias, field]))
  const submitted: SubmittedValues = {}
  const sizes: Record<string, number[]> = {}
  const files = new Map<string, File[]>()
  const wrong: FormFieldError[] = []
  for (const alias of unusable ?? []) {
    const field = byAlias.get(alias)
    if (field) wrong.push({ field: alias, message: `${field.caption || alias} is not valid` })
  }
  const push = <T>(into: Record<string, T[]>, alias: string, value: T) => {
    into[alias] = [...(into[alias] ?? []), value]
  }
  for (const [alias, sent] of answers) {
    const field = byAlias.get(alias)
    if (!field) continue
    const file = isCarriedFile(sent) ? fileOf(sent['crombolo:file']) : sent
    if (typeof file === 'string') {
      // An upload posted as text is no upload, and would be shown as a link to anywhere.
      if (field.input === 'upload' && from === 'form') continue
      const plain = field.input === 'date' && !field.time && from === 'values'
      push(submitted, alias, plain ? file.replace(/T.*$/, '') : file)
    } else if (field.input === 'upload') {
      if (file.size === 0) continue
      push(submitted, alias, file.name)
      push(sizes, alias, file.size)
      files.set(alias, [...(files.get(alias) ?? []), file])
      if (!isUploadAllowed(file.name, uploads))
        wrong.push({
          field: alias,
          message: `${field.caption || alias} cannot be a ${extensionOf(file.name)} file`,
        })
    } else if (from === 'values')
      wrong.push({ field: alias, message: `${field.caption || alias} is not valid` })
  }
  return { submitted, sizes, files, wrong }
}

/**
 * What was sent, checked against the fields: what is wrong with each that applies, what to keep,
 * and the files. `only` is the fields a step checks.
 */
export function checkSent(
  fields: readonly AskedField[],
  sent: Pick<EntryAsked, 'answers' | 'from' | 'unusable'>,
  options: { uploads?: UploadSettings; only?: readonly string[] } = {},
) {
  const { submitted, sizes, files, wrong } = sorted(sent, fields, options.uploads)
  const { only } = options
  const checked = checkAnswers(fields, submitted, { sizes, ...(only ? { only } : {}) })
  const errors: FormFieldError[] = [
    ...wrong.filter(
      ({ field }) => checked.applies.includes(field) && (!only || only.includes(field)),
    ),
    ...checked.errors.filter(({ field }) => !wrong.some((w) => w.field === field)),
  ]
  return { errors, applies: checked.applies, values: checked.values, submitted, files }
}

const isForms = (found: FoundType) => found.type.formType !== undefined

export function createSiteEntries(deps: SiteEntriesDeps): StoreEntry {
  const { db } = deps

  async function find(asked: EntryAsked['type']) {
    const look = (set: SchemaSet) => ({
      set,
      found:
        'alias' in asked
          ? typesIn(set)
              .filter(({ type }) => type.alias === asked.alias)
              // A form's type first, where a member type has its alias.
              .sort((a, b) => Number(isForms(b)) - Number(isForms(a)))
              .slice(0, 1)
          : typesSaid(set, asked),
    })
    const now = look(await deps.definitions())
    return now.found.length > 0 ? now : look(await deps.refreshed())
  }

  /** The page an action was posted from, and its language; undefined where it is no page's. */
  async function pageOf(sent: SentFrom | undefined) {
    if (!sent) return undefined
    const cache = deps.cache()
    const { host, pathname } = new URL(sent.url)
    const at = await cache.resolve(host, pathname)
    // A preview's address is its page's key, which anyone may post: only a page's is recorded.
    const named = pathname.replace(/^\/|\/$/g, '').toLowerCase()
    const page = at?.content ?? (UUID.test(named) ? await cache.byKey(named) : undefined)
    if (!page) return undefined
    return { pageKey: page.key, culture: at?.culture ?? (await cache.cultureFor(host, pathname)) }
  }

  /** The same, with the visitor's own language where there is no page. */
  async function sentFrom(sent: SentFrom | undefined) {
    const page = await pageOf(sent)
    if (page) return page
    const asked = requestValues()?.headers.get('accept-language')?.trim()
    const known = asked && /^[\w-]+$/.test(asked) && (await deps.cache().hasCulture(asked))
    return { pageKey: null, culture: known ? asked : null }
  }

  /** The fields as a page in a language asks them: their choices from wherever they are, their words. */
  async function asAsked(fields: readonly AskedField[], culture: string | null) {
    const cache = deps.cache()
    const options = new Map<string, Awaited<ReturnType<PublishedCache['choiceOptions']>>>()
    for (const { source } of fields)
      if (source) options.set(JSON.stringify(source), await cache.choiceOptions(source, culture))
    const word = dictionaryWordIn(await cache.snapshot(), culture)
    return withFieldWords(
      withFieldChoices(fields, (source) => options.get(JSON.stringify(source)) ?? []),
      (text) => resolveDictionaryWords(text, word),
    )
  }

  /** Each upload put where `put` says, and the values with its address in place of its name. */
  async function withAddresses(
    values: readonly FormValueToStore[],
    files: ReadonlyMap<string, File[]>,
    put: (file: File) => Promise<string>,
  ): Promise<FormValueToStore[]> {
    const out: FormValueToStore[] = []
    for (const value of values) {
      const sent = [...(files.get(value.fieldAlias) ?? [])]
      if (sent.length === 0) {
        out.push(value)
        continue
      }
      const addresses: string[] = []
      for (const text of value.values) {
        const at = sent.findIndex((file) => file.name.trim() === text)
        const file = at >= 0 ? sent.splice(at, 1)[0] : undefined
        addresses.push(file ? await put(file) : text)
      }
      out.push({ ...value, values: addresses })
    }
    return out
  }

  /** Kept with the visit; with none, as in a job, it lasts no longer than what is running. */
  async function keepForVisit(
    form: Omit<HeldEntry, 'made' | 'values' | 'state'>,
    values: readonly FormValueToStore[],
    files: ReadonlyMap<string, File[]>,
  ): Promise<KeptFormEntry> {
    const place = deps.scratch.here(true)
    const held: string[] = []
    const kept = await withAddresses(values, files, async (file) => {
      if (!place) return file.name
      const { url } = await keepFile(db, place, await heldFile(file))
      held.push(url.split('/').at(-2) as string)
      return url
    })
    const key = crypto.randomUUID()
    if (place) {
      const entry: HeldEntry = { made: true, ...form, state: 'submitted', values: kept }
      await keepScratchRecord(db, place, { kind: 'entry', key, data: entry })
    }
    listIntercepted({ does: entryWords(form.formName) })
    return { key, values: kept, intercepted: true, files: held }
  }

  async function keepForGood(
    form: Omit<HeldEntry, 'made' | 'values' | 'state'>,
    values: readonly FormValueToStore[],
    files: ReadonlyMap<string, File[]>,
  ): Promise<KeptFormEntry> {
    const placed: string[] = []
    let stored: KeptFormEntry
    try {
      const kept = await withAddresses(values, files, async (file) => {
        const id = crypto.randomUUID()
        await deps.mediaFiles.saveTemporary(id, file)
        const at = await deps.mediaFiles.place(id)
        if (!at) throw new Error(`${file.name} could not be stored.`)
        placed.push(at.src)
        return at.src
      })
      const request = requestValues()
      const entry = await new FormEntryRepository(db).create({
        formKey: form.formKey,
        formAlias: form.formAlias,
        culture: form.culture,
        pageKey: form.pageKey,
        ipHash: hashIp(deps.secret, request?.address),
        userAgent: request?.headers.get('user-agent')?.slice(0, 500) ?? null,
        ...(form.spam ? { spam: true } : {}),
        values: kept,
      })
      log.info('{form} received an entry{spam}', {
        form: form.formAlias,
        spam: form.spam ? ' (marked as spam)' : '',
      })
      stored = { key: entry.id, values: kept, intercepted: false, files: placed }
    } catch (error) {
      await unplaced(placed)
      throw error
    }
    await heldSends()?.work.kept(db, stored.key)
    return stored
  }

  const unplaced = async (files: readonly string[]) => {
    for (const src of files) await deps.mediaFiles.remove(src).catch(() => {})
  }

  /** What is wrong with an answer that names a temporary record of the visit's. */
  async function namesTemporary(values: readonly FormValueToStore[]): Promise<FormFieldError[]> {
    const errors: FormFieldError[] = []
    for (const { fieldAlias, values: given } of values) {
      const temporary = await temporaryIn(db, deps.scratch.visiting(), given)
      if (temporary) errors.push({ field: fieldAlias, message: temporaryRefusal(temporary) })
    }
    return errors
  }

  /** Whether as many entries as a cap allows are kept under a key, the visit's own with them. */
  async function full(key: string, most: number, intercepted: boolean): Promise<boolean> {
    const visit = intercepted ? deps.scratch.here(false) : undefined
    const held = visit ? await scratchRecords<HeldEntry>(db, visit, 'entry') : []
    const count =
      (await new FormEntryRepository(db).count(key)) +
      held.filter(({ data }) => data.formKey === key && !data.spam).length
    return count >= most
  }

  const forms: FormEntries = {
    full: ({ key, most, intercepted }) => full(key, most, intercepted),
    async keep({ form, culture, values, files: sent, spam, intercepted }) {
      const scope = siteWriteScope()
      if (!scope) return Outcome.forbidden(NOT_IN_A_RENDER)
      const errors = intercepted ? [] : await namesTemporary(values)
      if (errors.length > 0) return Outcome.unprocessableContent(errors, NOT_ACCEPTED)
      const page = await pageOf(scope.sent)
      const files = new Map<string, File[]>()
      for (const [field, given] of sent) {
        const file = isCarriedFile(given) ? fileOf(given['crombolo:file']) : given
        files.set(field, [...(files.get(field) ?? []), file])
      }
      const keep = intercepted ? keepForVisit : keepForGood
      return ok(
        await keep(
          {
            formKey: form.key,
            formAlias: form.alias,
            formName: form.name,
            // Never the visitor's `Accept-Language`: they read the page, and answered in its words.
            culture: culture ?? page?.culture ?? null,
            pageKey: page?.pageKey ?? null,
            ...(spam ? { spam } : {}),
          },
          values,
          files,
        ),
      )
    },
    async drop({ key, intercepted, files }) {
      if (!intercepted) {
        await new FormEntryRepository(db).takeBack(key)
        return unplaced(files)
      }
      const place = deps.scratch.here(false)
      if (!place) return
      await dropScratchRecord(db, place, 'entry', key)
      for (const id of files) await dropScratchRecord(db, place, 'file', id)
    },
  }

  const store = async (asked: EntryAsked, extras?: EntryExtras): Promise<Kept> => {
    const scope = siteWriteScope()
    if (!scope) return Outcome.forbidden(NOT_IN_A_RENDER)
    const { set, found } = await find(asked.type)
    const [one] = found
    if (!one)
      return 'alias' in asked.type
        ? Outcome.notFound(`There is no type "${asked.type.alias}".`)
        : Outcome.badRequest(`"${asked.type.name}" is not one of this site's types.`)
    if (found.length > 1)
      return Outcome.badRequest(
        `${found.map(({ type }) => type.alias).join(' and ')} say the same, so "${one.type.name}" could be either: give each a \`key\`.`,
      )
    const { type } = one
    const name = asked.name?.trim()
    if (!type.formType && (!asked.fields?.length || !name))
      return Outcome.badRequest(
        `"${type.name}" is not a form's type, so say which of its fields to keep and what its entries are called: \`{ fields: ['email'], name: 'Newsletter' }\`.`,
      )
    if (type.formType && asked.fields)
      return Outcome.badRequest(
        `"${type.name}" is a form's type, whose entries keep every field: leave out \`fields\`.`,
      )
    if (asked.name !== undefined && (!name || name.length > MOST_NAME))
      return Outcome.badRequest(
        `What entries are called is text, of at most ${MOST_NAME} characters.`,
      )
    const chosen = entryFields(set, one, asked.fields)
    if (typeof chosen === 'string') return Outcome.badRequest(chosen)

    const from = await sentFrom(scope.sent)
    const culture = extras?.culture ?? from.culture
    const fields = await askable(deps.extensionFields, await asAsked(chosen, culture))
    if (!fields) return Outcome.unprocessableContent([], NOT_OFFERED)
    const known = new Set([...fields.map((field) => field.alias), ...(asked.fields ?? [])])
    const given = [...asked.answers.map(([alias]) => alias), ...(asked.unusable ?? [])]
    const ignored = [...new Set(given)].filter((alias) => !known.has(alias) && !isCrombolos(alias))
    if (deps.development && ignored.length > 0) {
      const properties = propertiesOf(set, one)
      const unknown = ignored.filter((alias) => !properties.has(alias))
      if (unknown.length > 0)
        log.warning('{type} has no {fields}, so what was sent for it is left out of the entry', {
          type: type.alias,
          fields: unknown.map((alias) => `"${alias}"`).join(', '),
        })
    }

    const { key: formKey, alias: formAlias } = entryFormOf(keyOf(one), type.alias, name)
    const most = type.formType?.maxEntries
    if (most !== undefined && (await full(formKey, most, asked.intercepted === true)))
      return Outcome.unprocessableContent([], FULL)

    const checked = checkSent(fields, asked, { uploads: deps.uploads })
    const { errors, values, files } = checked
    errors.push(...(await extensionErrors(deps.extensionFields, fields, checked)))
    if (!asked.intercepted) errors.push(...(await namesTemporary(values)))
    if (errors.length > 0) return Outcome.unprocessableContent(errors, NOT_ACCEPTED)

    const form = {
      formKey,
      formAlias,
      formName: name ?? type.name,
      culture,
      pageKey: from.pageKey,
    }
    const kept = asked.intercepted
      ? await keepForVisit(form, values, files)
      : await keepForGood(form, values, files)
    return ok({
      key: kept.key,
      values: typedAnswers(fields, kept.values),
      ignored,
      said: entrySent(
        {
          form: formAlias,
          formName: form.formName,
          id: kept.key,
          submittedAt: new Date().toISOString(),
        },
        fields,
        kept.values,
      ),
    })
  }
  return Object.assign(store, { forms })
}

const heldFile = async (file: File) => ({
  name: file.name,
  type: file.type,
  data: Buffer.from(await file.arrayBuffer()).toString('base64'),
})

const fileOf = ({ name, type, data }: { name: string; type: string; data: string }) =>
  new File([Buffer.from(data, 'base64')], name, { type })
