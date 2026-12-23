/** What only a form's type says (story 740), from its tables: strict, as the rest of a type is read. */
import {
  ANSWER_OPERATORS,
  type ChoiceSourceKind,
  extensionFieldName,
  type FormFieldSettings,
  type FormSettingValue,
  type FormTypeSettings,
  type WrittenCondition,
  type WrittenRule,
} from '@crombolo/core'
import type { Reader, Table } from './reader.ts'

export const FORM_TYPE_KEYS = [
  'is-form',
  'minimum-submit-seconds',
  'max-entries',
  'requires-approval',
] as const

export const FORM_FIELD_KEYS = [
  'autocomplete',
  'choices',
  'source',
  'min',
  'max',
  'step',
  'maxlength',
  'accept',
  'max-size-kb',
  'multiple',
  'show-when',
  'hide-when',
  'extension',
] as const

function rule(r: Reader, value: unknown, path: string): WrittenRule | undefined {
  const t = r.table(value, path)
  if (!t) return undefined
  r.unknown(t, ['field', ...ANSWER_OPERATORS], path)
  const field = r.str(t, 'field', path, true)
  const out: WrittenRule = { field: field ?? '' }
  for (const operator of ANSWER_OPERATORS) {
    const compared = t[operator]
    if (compared === undefined) continue
    if (typeof compared === 'string' || typeof compared === 'boolean') out[operator] = compared
    else if (typeof compared === 'number') out[operator] = compared
    else r.problem(`${path}.${operator}`, 'expected text, a number, or true or false')
  }
  return field === undefined ? undefined : out
}

function condition(r: Reader, t: Table, key: string, path: string): WrittenCondition | undefined {
  if (t[key] === undefined) return undefined
  const at = `${path}.${key}`
  const written = r.table(t[key], at)
  if (!written) return undefined
  const several = (['all', 'any'] as const).filter((match) => written[match] !== undefined)
  const match = several[0]
  if (!match) return rule(r, written, at)
  r.unknown(written, [match], at)
  const rules = r
    .tables(written[match], `${at}.${match}`)
    .flatMap((one, i) => rule(r, one, `${at}.${match}[${i}]`) ?? [])
  return match === 'all' ? { all: rules } : { any: rules }
}

/** A limit that is a number, or a date for a field that asks for one. */
function bound(r: Reader, t: Table, key: string, path: string): number | string | undefined {
  const value = t[key]
  if (value === undefined || typeof value === 'number' || typeof value === 'string') return value
  r.problem(`${path}.${key}`, 'expected a number or a date')
  return undefined
}

function source(r: Reader, t: Table, path: string): FormFieldSettings['source'] {
  if (t.source === undefined) return undefined
  const at = `${path}.source`
  const written = r.table(t.source, at)
  if (!written) return undefined
  r.unknown(written, ['kind', 'parent'], at)
  return {
    kind: (r.str(written, 'kind', at, true) ?? '') as ChoiceSourceKind,
    parent: r.str(written, 'parent', at, true) ?? '',
  }
}

const isSetting = (value: unknown): value is FormSettingValue =>
  ['string', 'number', 'boolean'].includes(typeof value) ||
  (Array.isArray(value) && value.every((item) => typeof item === 'string'))

function extension(r: Reader, t: Table, path: string): FormFieldSettings['extension'] {
  if (t.extension === undefined) return undefined
  const at = `${path}.extension`
  const written = r.table(t.extension, at)
  if (!written) return undefined
  r.unknown(written, ['name', 'settings'], at)
  const name = r.str(written, 'name', at, true) ?? ''
  if (name && !extensionFieldName(name))
    r.problem(
      at,
      `"${name}" does not name an extension's field, which is written \`acme-forms/postcode\``,
    )
  const given = written.settings === undefined ? undefined : r.table(written.settings, at)
  const settings: Record<string, FormSettingValue> = {}
  for (const [key, value] of Object.entries(given ?? {}))
    if (isSetting(value)) settings[key] = value
    else r.problem(at, `"${key}" is not text, a number, true or false, or a list of text`)
  return { name, ...(Object.keys(settings).length > 0 ? { settings } : {}) }
}

/** A property's settings as a form's field; undefined where it says none. */
export function formFieldFromTable(
  r: Reader,
  t: Table,
  path: string,
): FormFieldSettings | undefined {
  if (!FORM_FIELD_KEYS.some((key) => t[key] !== undefined)) return undefined
  const settings: FormFieldSettings = {
    autocomplete: r.str(t, 'autocomplete', path),
    choices: t.choices === undefined ? undefined : r.strs(t, 'choices', path),
    source: source(r, t, path),
    min: bound(r, t, 'min', path),
    max: bound(r, t, 'max', path),
    step: r.num(t, 'step', path),
    maxlength: r.num(t, 'maxlength', path),
    accept: t.accept === undefined ? undefined : r.strs(t, 'accept', path),
    maxSizeKb: r.num(t, 'max-size-kb', path),
    multiple: t.multiple === undefined ? undefined : r.bool(t, 'multiple', path, false),
    showWhen: condition(r, t, 'show-when', path),
    hideWhen: condition(r, t, 'hide-when', path),
    extension: extension(r, t, path),
  }
  return Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value !== undefined),
  ) as FormFieldSettings
}

/** What a form's type says of itself; undefined for any other type. */
export function formTypeFromTable(r: Reader, t: Table, path: string): FormTypeSettings | undefined {
  if (!r.bool(t, 'is-form', path, false)) return undefined
  const minimumSubmitSeconds = r.num(t, 'minimum-submit-seconds', path)
  const maxEntries = r.num(t, 'max-entries', path)
  return {
    ...(minimumSubmitSeconds === undefined ? {} : { minimumSubmitSeconds }),
    ...(maxEntries === undefined ? {} : { maxEntries }),
    ...(r.bool(t, 'requires-approval', path, false) ? { requiresApproval: true as const } : {}),
  }
}
