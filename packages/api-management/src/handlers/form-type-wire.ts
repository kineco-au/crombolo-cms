/**
 * A form's type in the type designer (story 747). Umbraco's client hands a type back as it
 * models it, dropping what it does not know, but keeps two objects whole: a type's `cleanup`
 * and a property's `validation`. What a form's type says of itself and of each field travels
 * in those, as `form`. `docs/forms.md`, "In the type designer".
 */
import {
  ANSWER_OPERATORS,
  CHOICE_SOURCE_KINDS,
  type ChoiceSourceKind,
  extensionFieldName,
  type FormSettingValue,
  type FormTypeSettings,
  type StoredFormField,
  type WrittenCondition,
  type WrittenRule,
} from '@crombolo/core'

type Said = Record<string, unknown>
const object = (value: unknown): Said | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Said) : undefined
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const texts = (value: unknown) => {
  const list = Array.isArray(value) ? value.flatMap((one) => text(one) ?? []) : []
  return list.length > 0 ? list : undefined
}

function rule(value: unknown): WrittenRule | undefined {
  const said = object(value)
  const field = text(said?.field)
  if (!said || !field) return undefined
  const out: WrittenRule = { field }
  for (const operator of ANSWER_OPERATORS) {
    const compared = said[operator]
    if (['string', 'number', 'boolean'].includes(typeof compared))
      out[operator] = compared as string | number | boolean
  }
  return out
}

/** A condition: one rule written alone, several under `all` or `any`. */
function condition(value: unknown): WrittenCondition | undefined {
  const said = object(value)
  if (!said) return undefined
  const any = Array.isArray(said.any)
  const several = any ? said.any : said.all
  if (!Array.isArray(several)) return rule(said)
  const rules = several.flatMap((one) => rule(one) ?? [])
  return rules.length < 2 ? rules[0] : any ? { any: rules } : { all: rules }
}

function source(value: unknown): StoredFormField['source'] {
  const said = object(value)
  const kind = said?.kind as ChoiceSourceKind
  const parent = text(said?.parent)
  return parent && CHOICE_SOURCE_KINDS.includes(kind) ? { kind, parent } : undefined
}

/** The field an extension makes, by its name, with the settings of a kind one may have (story 750). */
function extension(value: unknown): StoredFormField['extension'] {
  const said = object(value)
  const name = text(said?.name)
  if (!name || !extensionFieldName(name)) return undefined
  const settings = Object.fromEntries(
    Object.entries(object(said?.settings) ?? {}).filter(
      (entry): entry is [string, FormSettingValue] => {
        const [, one] = entry
        return (
          (typeof one === 'string' && one !== '') ||
          typeof one === 'boolean' ||
          number(one) !== undefined ||
          (Array.isArray(one) && one.every((item) => typeof item === 'string'))
        )
      },
    ),
  )
  return { name, ...(Object.keys(settings).length > 0 ? { settings } : {}) }
}

const kept = <T extends object>(record: T): T =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as T

/** What a type sent says of itself as a form's; undefined where it says nothing of forms. */
export function sentFormType(cleanup: unknown): FormTypeSettings | undefined {
  const said = object(object(cleanup)?.form)
  return said
    ? kept({
        minimumSubmitSeconds: number(said.minimumSubmitSeconds) || undefined,
        maxEntries: number(said.maxEntries) || undefined,
        requiresApproval: said.requiresApproval === true || undefined,
      })
    : undefined
}

/** What a property sent says as a form's field: null for nothing, undefined where it is not one. */
export function sentFormField(validation: unknown): StoredFormField | null | undefined {
  const said = object(object(validation)?.form)
  if (!said) return undefined
  const bound = (value: unknown) => number(value) ?? text(value)
  const field = kept<StoredFormField>({
    sensitive: said.sensitive === true || undefined,
    autocomplete: text(said.autocomplete),
    choices: texts(said.choices),
    source: source(said.source),
    min: bound(said.min),
    max: bound(said.max),
    step: number(said.step),
    maxlength: number(said.maxlength),
    accept: texts(said.accept),
    maxSizeKb: number(said.maxSizeKb),
    multiple: said.multiple === true || undefined,
    showWhen: condition(said.showWhen),
    hideWhen: condition(said.hideWhen),
    extension: extension(said.extension),
  })
  return Object.keys(field).length > 0 ? field : null
}
