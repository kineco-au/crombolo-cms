/**
 * A field an extension makes (story 750): which one a form's type names, the settings it is
 * given, and what the extension says it stores. `docs/forms.md`, "A field from an extension".
 */
import { type AnswerKind, type AskedField, type FormInput, isTicked } from './form-answers.ts'

/** What a declared setting holds, which is also the editor drawn for it. */
export type FormSettingKind = 'text' | 'number' | 'boolean' | 'list'

export type FormSettingValue = string | number | boolean | string[]

/** One setting a field accepts. */
export interface FormSettingDeclaration {
  key: string
  label: string
  kind: FormSettingKind
  required?: boolean
  description?: string
}

const KIND_WORDS: Record<FormSettingKind, string> = {
  text: 'text',
  number: 'a number',
  boolean: 'true or false',
  list: 'a list of text',
}

export const FORM_SETTING_KINDS = Object.keys(KIND_WORDS) as readonly FormSettingKind[]

/**
 * Why `settings` does not satisfy `declared`: a setting it does not declare, a
 * required one missing, or a value of the wrong kind. Pure; `where` prefixes
 * each message.
 */
export function settingsProblems(
  declared: readonly FormSettingDeclaration[],
  settings: Readonly<Record<string, unknown>>,
  where: string,
): string[] {
  const problems: string[] = []
  const known = new Map(declared.map((setting) => [setting.key, setting]))
  for (const key of Object.keys(settings))
    if (!known.has(key))
      problems.push(
        `${where} has the setting "${key}", which it does not take${known.size > 0 ? `; it takes ${[...known.keys()].join(', ')}` : ''}.`,
      )
  for (const setting of declared) {
    const value = settings[setting.key]
    if (value === undefined || value === '') {
      if (setting.required) problems.push(`${where} needs the setting "${setting.key}".`)
      continue
    }
    const fits =
      setting.kind === 'text'
        ? typeof value === 'string'
        : setting.kind === 'number'
          ? typeof value === 'number' && Number.isFinite(value)
          : setting.kind === 'boolean'
            ? typeof value === 'boolean'
            : Array.isArray(value) && value.every((item) => typeof item === 'string')
    if (!fits)
      problems.push(
        `${where} has the setting "${setting.key}" as ${JSON.stringify(value)}, which is not ${KIND_WORDS[setting.kind]}.`,
      )
  }
  return problems
}

/** A form's type's field that an extension makes, as the type's file names it. */
export interface NamedExtensionField {
  /** `acme-forms/postcode`: the extension's id, and the field's name in it. */
  name: string
  settings?: Record<string, FormSettingValue>
}

export type ExtensionFieldSettings = Readonly<Record<string, FormSettingValue>>

/** An answer to one, as the kind it stores. */
export type ExtensionFieldValue = string | number | boolean | string[]

/** What an extension's field stores: a built-in kind, so that it is read without the extension. */
export type ExtensionFieldStores = Exclude<AnswerKind, 'files'>

/** What an extension says of a field it makes. */
export interface OfferedExtensionField {
  /** `acme-forms/postcode`. */
  name: string
  /** What the extension calls it: `Postcode`. */
  label: string
  stores: ExtensionFieldStores
  settings: readonly FormSettingDeclaration[]
}

/** The input a built-in field of each kind has, which is how one is read and shown again. */
export const EXTENSION_FIELD_INPUTS: Readonly<Record<ExtensionFieldStores, FormInput>> = {
  string: 'text',
  strings: 'checkboxes',
  number: 'number',
  boolean: 'checkbox',
}

export const EXTENSION_FIELD_STORES = Object.keys(
  EXTENSION_FIELD_INPUTS,
) as readonly ExtensionFieldStores[]

export const isExtensionFieldStores = (value: unknown): value is ExtensionFieldStores =>
  EXTENSION_FIELD_STORES.includes(value as ExtensionFieldStores)

const NAME = /^([a-z][a-z0-9-]{1,38})\/([a-z][A-Za-z0-9]{0,31})$/

/** The extension and the field a name is of; undefined for what is no such name. */
export function extensionFieldName(name: string): { extension: string; field: string } | undefined {
  const [, extension, field] = NAME.exec(name) ?? []
  return extension && field ? { extension, field } : undefined
}

/** What `name` is known to store; undefined for a field nothing has said it of, read as text. */
export type StoresOf = (name: string) => ExtensionFieldStores | undefined

/** The fields with each an extension makes read as the kind it stores. */
export const withExtensionStores = (
  fields: readonly AskedField[],
  storesOf: StoresOf,
): AskedField[] =>
  fields.map((field) => {
    const stores = field.extension && storesOf(field.extension.name)
    return stores ? { ...field, kind: stores, input: EXTENSION_FIELD_INPUTS[stores] } : field
  })

/** What was posted for a field, as the kind it stores; undefined for none. */
export function extensionFieldValue(
  stores: ExtensionFieldStores,
  values: readonly string[],
): ExtensionFieldValue | undefined {
  if (stores === 'strings') return values.length > 0 ? [...values] : undefined
  if (stores === 'boolean') return isTicked(values)
  const [value] = values
  if (value === undefined || stores === 'string') return value
  const number = Number(value)
  return value.trim() !== '' && Number.isFinite(number) ? number : value
}
