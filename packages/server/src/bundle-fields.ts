/**
 * What a bundle adds to the site's forms (story 750): fields for their types to name, and
 * functions for their actions to call. `docs/forms.md`, "A field from an extension" and "A
 * function of an extension".
 */
import {
  EXTENSION_FIELD_STORES,
  type ExtensionFieldSettings,
  type ExtensionFieldStores,
  type ExtensionFieldValue,
  extensionFieldName,
  FORM_SETTING_KINDS,
  type FormSettingDeclaration,
  type FormSettingValue,
  isExtensionFieldStores,
} from '@crombolo/core'
import type { ExtensionFieldInput } from '@crombolo/render'
import type { EmailMessage, EmailResult } from './email.ts'

export type {
  ExtensionFieldSettings,
  ExtensionFieldStores,
  ExtensionFieldValue,
  FormSettingDeclaration,
  FormSettingValue,
}

/** What a field's input is drawn from. */
export interface BundleFieldInputProps extends ExtensionFieldInput {
  /** What the form's type sets the field to. */
  settings: ExtensionFieldSettings
}

type Message = string | null | undefined

/** A field a form's type may name: `extensionField('acme-forms/postcode', { … })`. */
export interface BundleField {
  /** What a person calls it. */
  name: string
  /** The built-in kind its answers are, checked first and read by everything that reads entries. */
  stores: ExtensionFieldStores
  /** What a form's type may set, each held to its kind. */
  settings?: readonly FormSettingDeclaration[]
  /**
   * A message where an answer is wrong. It is asked only of an answer given, of the kind the
   * field stores; one it throws on, or does not answer in time, is refused.
   */
  // biome-ignore lint/suspicious/noExplicitAny: a value of the kind `stores` says
  validate?(value: any, settings: ExtensionFieldSettings): Message | Promise<Message>
  /** The input, whose script is taken out. The label, the help and the message are the form's. */
  input(props: BundleFieldInputProps): unknown
}

/** What a function is given beside what the action hands it. */
export interface BundleFunctionContext {
  /** Aborted with `signal` unless the call passes its own; held to the origins it was granted. */
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>
  /** Answers `ok: false` where the site has no e-mail. */
  sendEmail(message: EmailMessage): Promise<EmailResult>
  log: {
    info(message: string, properties?: Record<string, unknown>): void
    warn(message: string, properties?: Record<string, unknown>): void
    error(message: string, properties?: Record<string, unknown>): void
  }
  /** Aborted after a minute. */
  signal: AbortSignal
  /** Which try this is, from 1; there are up to five. */
  attempt: number
}

/** Not done: `retry` false says that trying again is no use. A throw is tried again. */
export interface BundleFunctionFailure {
  ok: false
  error: string
  retry?: boolean
}

export type BundleFunctionResult = BundleFunctionFailure | { ok: true } | undefined

/**
 * A function an action calls, `site().extension('acme-crm').handoff({ … })`, run in the
 * background once the action has answered. It is given plain data; an entry as `site().http.post`
 * sends one.
 */
export type BundleFunction = (
  // biome-ignore lint/suspicious/noExplicitAny: whatever the action hands it
  given: any,
  context: BundleFunctionContext,
) => BundleFunctionResult | Promise<BundleFunctionResult>

/** How long a field may take to draw its input, or to check an answer: a visitor is waiting. */
export const FIELD_TIMEOUT_MS = 5_000

/** How long a function may run before its signal aborts. */
export const FUNCTION_TIMEOUT_MS = 60_000

const FUNCTION_NAME = /^[a-z][A-Za-z0-9]{0,39}$/

/** What an action reads of an extension before it calls anything, so none may be a function. */
const RESERVED = ['then', 'constructor', 'toString', 'valueOf', 'toJSON']

/** Why a bundle's `fields` and `functions` cannot be used. Pure. */
export function bundleFieldProblems(bundle: {
  id: string
  fields?: Readonly<Record<string, BundleField>>
  functions?: Readonly<Record<string, BundleFunction>>
}): string[] {
  const problems: string[] = []
  for (const [name, field] of Object.entries(bundle.fields ?? {})) {
    const add = (message: string) => problems.push(`the field "${name}" ${message}`)
    if (!extensionFieldName(`${bundle.id}/${name}`))
      add('is not a name of letters and digits, starting with a small letter')
    if (typeof field?.name !== 'string' || !field.name.trim()) add('has no `name`')
    if (!isExtensionFieldStores(field?.stores))
      add(
        `says it stores ${JSON.stringify(field?.stores)}, not ${EXTENSION_FIELD_STORES.join(', ')}`,
      )
    if (typeof field?.input !== 'function') add('draws no `input`')
    if (field?.validate !== undefined && typeof field.validate !== 'function')
      add('has a `validate` that is no function')
    const keys = new Set<string>()
    for (const setting of field?.settings ?? []) {
      if (typeof setting?.key !== 'string' || !FORM_SETTING_KINDS.includes(setting.kind))
        add(
          `declares a setting without a \`key\` and a \`kind\` of ${FORM_SETTING_KINDS.join(', ')}`,
        )
      else if (keys.has(setting.key)) add(`declares the setting "${setting.key}" twice`)
      keys.add(setting?.key)
    }
  }
  for (const [name, fn] of Object.entries(bundle.functions ?? {}))
    if (typeof fn !== 'function') problems.push(`"${name}" in its functions is no function`)
    else if (!FUNCTION_NAME.test(name) || RESERVED.includes(name))
      problems.push(`an action cannot call a function named "${name}"`)
  return problems
}

// ------------------------------------------------------------------ `forms`, of before

/** What a bundle's `forms` held, until 0.109.0. */
export interface RetiredForms {
  fields: string[]
  handlers: string[]
}

const listed = (what: string, names: readonly string[]) =>
  names.length === 0
    ? []
    : [`the ${what}${names.length > 1 ? 's' : ''} ${names.map((name) => `"${name}"`).join(', ')}`]

const NAMED = /^[A-Za-z_$][\w$]*$/
const declared = (names: readonly string[]) =>
  names.length === 0 ? '…' : names.map((name) => (NAMED.test(name) ? name : `'${name}'`)).join(', ')

/** Why a bundle that declares `forms` is refused, naming what is in it and what takes its place. */
export function formsRetired({ fields, handlers }: RetiredForms): string {
  const holds = [...listed('field', fields), ...listed('handler', handlers)]
  const instead = [
    ...(fields.length > 0 || handlers.length === 0 ? [`\`fields: { ${declared(fields)} }\``] : []),
    ...(handlers.length > 0 || fields.length === 0
      ? [`\`functions: { ${declared(handlers)} }\``]
      : []),
  ]
  return `it declares \`forms\`${holds.length > 0 ? ` (${holds.join(' and ')})` : ''}, which 0.109.0 took out: declare ${instead.join(' and ')} in its place (docs/forms.md, "What a bundle adds")`
}

/** What a bundle that still declares `forms` has in it; undefined for one that does not. */
export function retiredFormsOf(bundle: object): RetiredForms | undefined {
  const { forms } = bundle as { forms?: Record<string, unknown> }
  if (forms === undefined || forms === null) return undefined
  const names = (list: unknown) =>
    Array.isArray(list) ? list.map((one) => String((one as { type?: unknown })?.type)) : []
  return {
    fields: names(forms.fields),
    handlers: [...names(forms.handlers), ...names(forms.workflows)],
  }
}
