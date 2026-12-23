/**
 * The fields and handlers that extensions added to a form's file, by what those installed offer
 * now (stories 750, 751): a field becomes the extension's of the same name, and a handler is left.
 */
import {
  allFormFields,
  BUILT_IN_FORM_TYPES,
  type FormTypes,
  isBuiltInFieldType,
  isBuiltInHandlerType,
  type OfferedExtensionField,
  type SchemaForm,
  type SchemaFormField,
  type SchemaFormHandler,
  SITE_HANDLER_TYPE,
} from '@crombolo/core'
import { type ExtensionOffer, extensionFieldProblem, NOT_GRANTED } from '@crombolo/server'
import { FormLeft } from './left.ts'
import { quoted } from './words.ts'

/** The built-in types, and any other name as one an extension may have added. */
class AnyType<Info extends { type: string; label: string }> extends Map<string, Info> {
  constructor(
    known: ReadonlyMap<string, Info>,
    private readonly other: (type: string) => Info,
  ) {
    super(known)
  }
  override has(): boolean {
    return true
  }
  override get(type: string): Info {
    return super.get(type) ?? this.other(type)
  }
}

/** What the conversion alone reads a form's file with: the site refuses a type that is not built in. */
export const ANY_FORM_TYPES: FormTypes = {
  fields: new AnyType(BUILT_IN_FORM_TYPES.fields, (type) => ({
    type,
    label: type,
    stores: 'string' as const,
    choices: false,
    presentational: false,
    settings: [],
    declared: [],
  })),
  handlers: new AnyType(BUILT_IN_FORM_TYPES.handlers, (type) => ({
    type,
    label: type,
    declared: [],
  })),
}

const extensionsHandlers = (form: SchemaForm) =>
  form.handlers.filter(({ type }) => type !== SITE_HANDLER_TYPE && !isBuiltInHandlerType(type))
const extensionsFields = (form: SchemaForm) =>
  allFormFields(form).filter(({ type }) => !isBuiltInFieldType(type))

/** Whether any of the forms names a type that is not built in, so that extensions are to be asked. */
export const namesExtensions = (forms: readonly SchemaForm[]): boolean =>
  forms.some((form) => extensionsHandlers(form).length + extensionsFields(form).length > 0)

/** The kinds of field extensions added to a form. */
export const extensionKinds = (form: SchemaForm): string[] =>
  extensionsFields(form).map(({ type }) => type)

type Resolved = SchemaFormField & { offered?: OfferedExtensionField }

/** The extension's field that one becomes; undefined for a built-in one. */
export const offeredFor = (field: SchemaFormField): OfferedExtensionField | undefined =>
  (field as Resolved).offered

export const isNumber = (field: SchemaFormField | undefined): boolean =>
  field?.type === 'number' || (field !== undefined && offeredFor(field)?.stores === 'number')
export const isBox = (field: SchemaFormField | undefined): boolean =>
  field?.type === 'checkbox' ||
  field?.type === 'dataConsent' ||
  (field !== undefined && offeredFor(field)?.stores === 'boolean')

// ------------------------------------------------------------------ what may be a secret

const SECRET_NAME =
  /secret|token|pass(?:word|phrase|code)|pwd|credential|auth|signature|bearer|key|webhook|dsn/i
const OPAQUE = /(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{16,}/

/** Whether a setting may hold a secret, by its name or what it looks like. */
function maybeSecret(name: string, value: unknown): boolean {
  if (SECRET_NAME.test(name)) return true
  if (Array.isArray(value)) return value.some((one) => maybeSecret('', one))
  if (typeof value === 'object') return value !== null
  if (typeof value !== 'string') return false
  if (OPAQUE.test(value)) return true
  if (!URL.canParse(value)) return false
  const { username, password, search } = new URL(value)
  return Boolean(username || password || search)
}

/** `said` without the value of any setting that may be a secret. */
const withoutSecrets = (said: string, settings: Readonly<Record<string, unknown>>): string =>
  Object.entries(settings)
    .filter(([name, value]) => maybeSecret(name, value))
    .reduce((out, [, value]) => out.replaceAll(JSON.stringify(value), 'a value not shown'), said)

// ------------------------------------------------------------------ why one is left

interface Left {
  reason: string
  write: string
}

const listed = (names: readonly string[]) => names.join(' and ')

/** What stands in the way where an extension that may offer it cannot be asked; undefined for none. */
function unasked(what: string, offers: readonly ExtensionOffer[]): Left | undefined {
  const silent = offers.filter(({ unknown }) => unknown !== undefined)
  if (silent.length === 0) return undefined
  const steps = silent.map(({ id, unknown }) =>
    unknown === NOT_GRANTED
      ? `grant ${id} what it asks for (\`crombolo extension grant ${id}\`), or turn it on (\`crombolo extension enable ${id}\`)`
      : `put right what stops ${id}, which \`crombolo extension show ${id}\` says`,
  )
  return {
    reason: `${what}, and what may offer it cannot be asked: ${silent.map(({ id, unknown }) => `${id}, ${unknown}`).join('; ')}`,
    write: `nothing yet: ${steps.join('; ')}, then run this again`,
  }
}

/** What a built-in field may say in its file, and an extension's never could. */
const NOT_ITS_OWN = ['placeholder', 'defaultValue', 'rows', 'content', 'step'] as const

function fieldOffered(
  field: SchemaFormField,
  offers: readonly ExtensionOffer[],
): { offered: OfferedExtensionField } | { left: Left } {
  const what = `"${field.alias}" is a field of the kind "${field.type}", which is not built in`
  const found = offers.flatMap(({ id, fields }) =>
    fields.filter(({ name }) => name === `${id}/${field.type}`),
  )
  const [offered] = found
  if (!offered)
    return {
      left: unasked(what, offers) ?? {
        reason: `${what}, and no extension here offers it`,
        write:
          "nothing yet: install a release of its extension that offers the field, then run this again; or write the form with a field of the site's own",
      },
    }
  if (found.length > 1)
    return {
      left: {
        reason: `${what}, and ${listed(found.map(({ name }) => name.split('/')[0] as string))} each offer one`,
        write: `the form by hand, with the one it had: ${found.map(({ name }) => `\`extensionField('${name}')\``).join(' or ')}`,
      },
    }
  const settings = field.settings ?? {}
  const { problem } = extensionFieldProblem(offers, { name: offered.name, settings })
  const extra = NOT_ITS_OWN.find((setting) => field[setting] !== undefined)
  if (problem || extra)
    return {
      left: {
        reason: problem
          ? `"${field.alias}": ${withoutSecrets(problem, settings)}`
          : `"${field.alias}" has \`${extra}\`, which an extension's field does not take`,
        write: `the field's \`${problem ? 'settings' : extra}\` as \`${offered.name}\` takes them, which \`crombolo extension show ${offered.name.split('/')[0]}\` lists, then run this again`,
      },
    }
  return { offered }
}

const literal = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(literal).join(', ')}]`
    : typeof value === 'string'
      ? quoted(value)
      : String(value)

/** The call that stands for a handler, with the settings it had but for what may be a secret. */
function callOf(id: string, { type, settings }: SchemaFormHandler, sensitive: boolean): string {
  const given = Object.entries(settings).map(([name, value]) => {
    const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : quoted(name)
    const variable = name
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/\W+/g, '_')
      .toUpperCase()
    return `${key}: ${maybeSecret(name, value) ? `process.env.${variable}` : literal(value)}`
  })
  return `await site().extension('${id}').${type}({ ${['entry', ...given].join(', ')} }${sensitive ? ', { includeSensitive: true }' : ''})`
}

function handlerLeft(
  form: SchemaForm,
  handler: SchemaFormHandler,
  offers: readonly ExtensionOffer[],
): Left {
  const { name, type, settings } = handler
  const what = `its handler "${name}" is of the kind "${type}", which is not built in`
  const ids = offers.filter(({ functions }) => functions.includes(type)).map(({ id }) => id)
  const place = handler.on === 'approve' ? "the form's `onApproved`" : "the form's action"
  if (ids.length === 0)
    return (
      unasked(what, offers) ?? {
        reason: `${what}, and no extension here offers a function of that name`,
        write: `what it did in ${place}: a call of a function its extension offers, once a release of it has one, or code of the site's own`,
      }
    )
  const sensitive = allFormFields(form).some((field) => field.sensitive)
  const hidden = Object.entries(settings).filter(([key, value]) => maybeSecret(key, value))
  return {
    reason: `${what}; ${listed(ids)} ${ids.length === 1 ? 'offers' : 'each offer'} a function of that name now, which takes what its author chose`,
    write: [
      `${ids.map((id) => `\`${callOf(id, handler, sensitive)}\``).join(' or ')} in ${place}, once you have checked what the function takes`,
      ...(hidden.length > 0
        ? [
            `the value of ${listed(hidden.map(([key]) => `\`${key}\``))} may be a secret and is not shown`,
          ]
        : []),
    ].join('; '),
  }
}

/**
 * The form with each field of an extension's as the one offered in its place. One that has none,
 * or a handler of an extension's, is left, with every reason.
 */
export function withOfferedFields(form: SchemaForm, offers: readonly ExtensionOffer[]): SchemaForm {
  const left: Left[] = []
  const pages = form.pages.map((page) => ({
    ...page,
    groups: page.groups.map((group) => ({
      ...group,
      fields: group.fields.map((field): Resolved => {
        if (isBuiltInFieldType(field.type)) return field
        const found = fieldOffered(field, offers)
        if ('offered' in found) return { ...field, offered: found.offered }
        left.push(found.left)
        return field
      }),
    })),
  }))
  for (const handler of extensionsHandlers(form)) left.push(handlerLeft(form, handler, offers))
  if (left.length > 0)
    throw new FormLeft(
      left.map(({ reason }) => reason).join('; '),
      [...new Set(left.map(({ write }) => write))].join('; '),
    )
  return { ...form, pages }
}
