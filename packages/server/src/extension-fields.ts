/**
 * The fields and functions the site's extensions offer its forms (story 750), on the node that
 * runs them. An extension's code is not trusted: its input is held to markup with no script, its
 * check to a time limit, and whatever goes wrong with either refuses the field.
 * docs/forms.md, "A field from an extension".
 */
import {
  type AskedField,
  type CheckedAnswers,
  type ExtensionFieldStores,
  type ExtensionFieldValue,
  extensionFieldName,
  extensionFieldValue,
  type FormFieldError,
  isExtensionFieldStores,
  type NamedExtensionField,
  type OfferedExtensionField,
  settingsProblems,
  withExtensionStores,
} from '@crombolo/core'
import { type Db, now } from '@crombolo/data/store'
import {
  EXTENSION_FIELD_UNCHECKED,
  type ExtensionFieldReady,
  type ExtensionFieldsPort,
  renderToString,
  sanitiseFieldHtml,
} from '@crombolo/render'
import { type BundleField, type BundleFunction, FIELD_TIMEOUT_MS } from './bundle-fields.ts'
import type { BundleLog, ServerBundle } from './bundles.ts'

/** The longest message of an extension's that a visitor is shown. */
const MOST_MESSAGE = 300

/** What a bundle offers the site's forms' types. Pure. */
export const offeredFields = (
  bundle: Pick<ServerBundle, 'id' | 'fields'>,
): OfferedExtensionField[] =>
  Object.entries(bundle.fields ?? {}).map(([name, { name: label, stores, settings }]) => ({
    name: `${bundle.id}/${name}`,
    label,
    stores,
    settings: settings ?? [],
  }))

/** Rejects where `run` takes longer than `ms`, whatever it is doing. */
export async function inTime<T>(ms: number, run: () => T | Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`It did not answer within ${ms / 1000} seconds.`)),
      ms,
    )
  })
  try {
    return await Promise.race([(async () => run())(), late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Asks an extension once more where its process ended before it answered, as it does when another
 * call has hung it: a visitor is not to lose what they typed for that.
 */
async function askedAgain<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ExtensionStoppedError') throw error
    return run()
  }
}

export interface ExtensionFieldsDeps {
  /** The bundles as they are now, those of the site's config with them. */
  bundles(): readonly ServerBundle[]
  /** Whether one runs now: granted, and not turned off. */
  isOn(id: string): boolean
  /** What one may use now. */
  granted(id: string): readonly string[]
  /** Whether one is the site's own code, imported by its config, which is granted nothing. */
  ownCode(id: string): boolean
  log(id: string): BundleLog
  /** What each field stored when it was last here. */
  remembered: ReadonlyMap<string, ExtensionFieldStores>
  timeoutMs?: number
}

export interface ExtensionFields extends ExtensionFieldsPort {
  /** Every field the site's extensions offer now. */
  offered(): OfferedExtensionField[]
  /** What a field stores, whether or not its extension is still here. */
  storesOf(name: string): ExtensionFieldStores | undefined
  /** A function an action may call now, or why it cannot. */
  function(extension: string, name: string): BundleFunction | string
}

export function createExtensionFields(deps: ExtensionFieldsDeps): ExtensionFields {
  const { timeoutMs = FIELD_TIMEOUT_MS } = deps
  /** What the log has said of each field, until it can be asked again. */
  const told = new Map<string, string>()
  const stripped = new Set<string>()

  const bundleOf = (id: string) => deps.bundles().find((bundle) => bundle.id === id)
  const own = <T>(of: Readonly<Record<string, T>> | undefined, name: string): T | undefined =>
    of && Object.hasOwn(of, name) ? of[name] : undefined
  const logOf = (name: string) => deps.log(extensionFieldName(name)?.extension ?? name)

  const absent = (id: string) =>
    !bundleOf(id)
      ? `the extension "${id}" is not running here`
      : deps.isOn(id)
        ? undefined
        : `the extension "${id}" is turned off, or waits for a grant`

  /** The field a form's type names, able to be asked; or why it is not. */
  function find({ name, settings = {} }: NamedExtensionField): BundleField | string {
    const named = extensionFieldName(name)
    if (!named) return `"${name}" names no extension's field`
    const { extension, field: alias } = named
    const gone = absent(extension)
    if (gone) return gone
    const field = own(bundleOf(extension)?.fields, alias)
    if (!field) return `the extension "${extension}" offers no field "${alias}"`
    if (!deps.ownCode(extension) && !deps.granted(extension).includes('templates'))
      return `the extension "${extension}" was not granted templates, so it draws no input`
    const [wrong] = settingsProblems(field.settings ?? [], settings, 'it')
    return wrong ?? field
  }

  const tell = (name: string, reason: string) => {
    if (told.get(name) === reason) return
    told.set(name, reason)
    logOf(name).warn(
      'The field {field} cannot be asked, so no form with it is offered or takes a post: {reason}',
      { field: name, reason },
    )
  }

  const failed = (name: string, doing: string, error: unknown) =>
    logOf(name).error('The field {field} could not {doing}: {error}', {
      field: name,
      doing,
      error: error instanceof Error ? error.message : String(error),
    })

  return {
    offered: () =>
      deps
        .bundles()
        .filter(({ id }) => deps.isOn(id))
        .flatMap(offeredFields),

    storesOf(name) {
      const { extension = '', field = '' } = extensionFieldName(name) ?? {}
      return own(bundleOf(extension)?.fields, field)?.stores ?? deps.remembered.get(name)
    },

    function: (extension, name) =>
      absent(extension) ??
      own(bundleOf(extension)?.functions, name) ??
      `the extension "${extension}" offers no function "${name}"`,

    async ready(fields) {
      return fields.map((named): ExtensionFieldReady => {
        const field = find(named)
        if (typeof field === 'string') {
          tell(named.name, field)
          return { unavailable: field }
        }
        told.delete(named.name)
        return { stores: field.stores }
      })
    },

    async draw(named, input) {
      const field = find(named)
      if (typeof field === 'string') throw new Error(field)
      try {
        const drawn = await inTime(timeoutMs, async () => {
          const props = { ...input, settings: named.settings ?? {} }
          const markup = await askedAgain(() => field.input(props))
          // An extension's process answers with HTML, the site's own code with markup.
          return typeof markup === 'string' ? markup : renderToString(markup as never)
        })
        const removed = new Set<string>()
        const html = sanitiseFieldHtml(drawn, input.name, (_kind, what) => removed.add(what))
        if (removed.size > 0 && !stripped.has(named.name)) {
          stripped.add(named.name)
          logOf(named.name).warn(
            "The field {field}'s input carried what a form may not: {names}. It was removed.",
            { field: named.name, names: [...removed].join(', ') },
          )
        }
        return html
      } catch (error) {
        failed(named.name, 'draw its input', error)
        throw error
      }
    },

    async check(named, value: ExtensionFieldValue) {
      const field = find(named)
      if (typeof field === 'string') {
        tell(named.name, field)
        return EXTENSION_FIELD_UNCHECKED
      }
      const { validate } = field
      if (!validate) return undefined
      try {
        const said: unknown = await inTime(timeoutMs, () =>
          askedAgain(() => validate(value, named.settings ?? {})),
        )
        if (said === undefined || said === null) return undefined
        // Whatever else it answers is no yes.
        return typeof said === 'string' && said.trim()
          ? said.slice(0, MOST_MESSAGE)
          : `${field.name} is not valid`
      } catch (error) {
        failed(named.name, 'check an answer', error)
        return EXTENSION_FIELD_UNCHECKED
      }
    },
  }
}

// ------------------------------------------------------------------ a post

/** What a form's sender is told where an extension that makes one of its fields is not here. */
export const NOT_OFFERED = 'This form cannot be sent at the moment. Please try again later.'

/** The fields as what each stores; undefined where one is an extension's and cannot be asked. */
export async function askable(
  port: Pick<ExtensionFieldsPort, 'ready'>,
  fields: readonly AskedField[],
): Promise<readonly AskedField[] | undefined> {
  const named = fields.flatMap(({ extension }) => extension ?? [])
  if (named.length === 0) return fields
  const ready = await port.ready(named)
  const stores = new Map<string, ExtensionFieldStores>()
  for (const [at, { name }] of named.entries()) {
    const one = ready[at]
    if (!one || one.unavailable !== undefined) return undefined
    stores.set(name, one.stores)
  }
  return withExtensionStores(fields, (name) => stores.get(name))
}

/**
 * What the extensions say is wrong with the answers to their fields, each asked of an answer
 * given that its kind has nothing against. `only` is the fields a step checks.
 */
export async function extensionErrors(
  port: ExtensionFieldsPort,
  fields: readonly AskedField[],
  { applies, errors, values }: Pick<CheckedAnswers, 'applies' | 'errors' | 'values'>,
  only?: readonly string[],
): Promise<FormFieldError[]> {
  const found = await Promise.all(
    fields.map(async ({ alias, kind, extension }): Promise<FormFieldError[]> => {
      if (!extension || kind === 'files' || !applies.includes(alias)) return []
      if ((only && !only.includes(alias)) || errors.some(({ field }) => field === alias)) return []
      const posted = values.find(({ fieldAlias }) => fieldAlias === alias)?.values ?? []
      const value = extensionFieldValue(kind, posted)
      const message = value === undefined ? undefined : await port.check(extension, value)
      return message === undefined ? [] : [{ field: alias, message }]
    }),
  )
  return found.flat()
}

// ------------------------------------------------------------------ what each stored

/** Where what each field stores is kept, so that its answers read the same once it is gone. */
const REMEMBERED_KEY = 'Crombolo.Forms.ExtensionFields'

/** What each field an extension has offered here stores. */
export async function rememberedStores(db: Db): Promise<Map<string, ExtensionFieldStores>> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', REMEMBERED_KEY)
    .executeTakeFirst()
  try {
    const kept = JSON.parse(row?.value ?? '{}') as Record<string, unknown>
    return new Map(
      Object.entries(kept).filter((entry): entry is [string, ExtensionFieldStores] =>
        isExtensionFieldStores(entry[1]),
      ),
    )
  } catch {
    return new Map()
  }
}

/** Keeps what the fields offered store, in `remembered` and in the database where it is new. */
export async function rememberStores(
  db: Db,
  remembered: Map<string, ExtensionFieldStores>,
  offered: readonly OfferedExtensionField[],
): Promise<void> {
  const fresh = offered.filter(({ name, stores }) => remembered.get(name) !== stores)
  if (fresh.length === 0) return
  for (const { name, stores } of fresh) remembered.set(name, stores)
  const value = JSON.stringify(Object.fromEntries([...remembered].sort()))
  await db.q
    .insertInto('key_value')
    .values({ key: REMEMBERED_KEY, value, update_date: now(db) })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value, update_date: now(db) }))
    .execute()
}
