/**
 * A form's type (story 740): what a visitor is asked, read from the type alone, and
 * what is wrong with one. `docs/forms.md`, "A form's type".
 */
import {
  ANSWER_OPERATORS,
  type AnswerKind,
  type AnswerOperator,
  type AskedField,
  answerCondition,
  CHOICE_SOURCE_KINDS,
  type ChoiceOption,
  EMPTINESS_OPERATORS,
  FORM_FIELD_SETTINGS,
  type FormFieldSettings,
  type FormInput,
  INPUT_SETTINGS,
  INPUT_WORDS,
  operatorOf,
  type RuleValue,
  type WrittenCondition,
  type WrittenRule,
  writtenRules,
} from '@crombolo/core'
import { BUILTIN_DATA_TYPES } from './builtin.ts'
import { composedProperties, placedProperties } from './compositions.ts'
import type { SchemaContentType, SchemaDataType, SchemaProperty, SchemaSet } from './model.ts'

/** The input a visitor gets for each editor; an editor that is not here cannot be asked. */
const INPUTS: Readonly<Record<string, FormInput>> = {
  'Umbraco.TextBox': 'text',
  'Umbraco.TextArea': 'textarea',
  'Umbraco.EmailAddress': 'email',
  'Umbraco.Integer': 'number',
  'Umbraco.Decimal': 'number',
  'Umbraco.DateTime': 'date',
  'Umbraco.DateOnly': 'date',
  'Umbraco.DateTimeUnspecified': 'date',
  'Umbraco.TrueFalse': 'checkbox',
  'Umbraco.DropDown.Single': 'dropdown',
  'Umbraco.DropDown.Flexible': 'dropdown',
  'Umbraco.RadioButtonList': 'radios',
  'Umbraco.CheckBoxList': 'checkboxes',
  'Umbraco.UploadField': 'upload',
}

const SEVERAL = 'Umbraco.DropDown.Flexible'

/**
 * The data type a field an extension makes is kept as: what it stores is the extension's to
 * say, and nothing reads this but a listing of the type's properties.
 */
export const EXTENSION_FIELD_TYPE = 'textstring'

const KINDS: Readonly<Record<FormInput, AnswerKind>> = {
  text: 'string',
  textarea: 'string',
  email: 'string',
  number: 'number',
  date: 'string',
  checkbox: 'boolean',
  dropdown: 'string',
  radios: 'string',
  checkboxes: 'strings',
  upload: 'files',
  password: 'string',
}

const dataTypeOf = (set: Pick<SchemaSet, 'dataTypes'>, alias: string) =>
  set.dataTypes.find((d) => d.alias === alias) ?? BUILTIN_DATA_TYPES.find((d) => d.alias === alias)

/** The kind of input a visitor gets for a property; undefined for one they cannot fill in. */
export function inputOf(
  set: Pick<SchemaSet, 'dataTypes'>,
  property: Pick<SchemaProperty, 'type'>,
): FormInput | undefined {
  const dataType = dataTypeOf(set, property.type)
  return dataType && INPUTS[dataType.editor]
}

const numberIn = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** What a data type's own settings say of a field that says nothing itself. */
function fromDataType(dataType: SchemaDataType, input: FormInput): FormFieldSettings {
  const { config } = dataType
  const range = (config.validationRange ?? {}) as { min?: unknown; max?: unknown }
  switch (input) {
    case 'text':
    case 'textarea':
      return { maxlength: numberIn(config.maxChars) }
    case 'number':
      return { min: numberIn(range.min), max: numberIn(range.max), step: numberIn(config.step) }
    case 'dropdown':
    case 'radios':
    case 'checkboxes':
      return {
        choices: (Array.isArray(config.items) ? config.items : []).flatMap((item: unknown) =>
          typeof item === 'string'
            ? [item]
            : typeof (item as { value?: unknown } | null)?.value === 'string'
              ? [(item as { value: string }).value]
              : [],
        ),
      }
    case 'upload':
      return {
        accept: (Array.isArray(config.fileExtensions) ? config.fileExtensions : [])
          .filter((extension): extension is string => typeof extension === 'string')
          .map((extension) => (extension.startsWith('.') ? extension : `.${extension}`)),
      }
    default:
      return {}
  }
}

const said = <T extends object>(record: T): T =>
  Object.fromEntries(
    Object.entries(record).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
    ),
  ) as T

/**
 * One property as a visitor is asked it; undefined for an editor they cannot fill in.
 * What the field says stands over what its data type does.
 */
export function askedField(
  set: Pick<SchemaSet, 'dataTypes'>,
  property: SchemaProperty,
): AskedField | undefined {
  const dataType = dataTypeOf(set, property.type)
  const input = dataType && INPUTS[dataType.editor]
  if (!dataType || !input) return undefined
  const own = property.formField ?? {}
  const { choices, showWhen, hideWhen, autocomplete, source, ...limits }: FormFieldSettings =
    own.extension ? said(own) : { ...said(fromDataType(dataType, input)), ...said(own) }
  const several = dataType.editor === SEVERAL
  const chosen = INPUT_SETTINGS[input].includes('choices')
  const condition = showWhen
    ? answerCondition('show', showWhen)
    : hideWhen
      ? answerCondition('hide', hideWhen)
      : undefined
  const options: ChoiceOption[] = source
    ? []
    : (choices ?? []).map((value) => ({ value, label: value }))
  return {
    alias: property.alias,
    input,
    kind: several ? 'strings' : KINDS[input],
    caption: property.name,
    ...(property.description ? { help: property.description } : {}),
    mandatory: property.mandatory,
    ...(property.mandatoryMessage ? { mandatoryMessage: property.mandatoryMessage } : {}),
    ...(property.regex ? { regex: property.regex } : {}),
    ...(property.regexMessage ? { regexMessage: property.regexMessage } : {}),
    sensitive: property.sensitive === true,
    ...(autocomplete ? { autocomplete } : {}),
    ...(chosen ? { choices: options } : {}),
    ...(chosen && source ? { source } : {}),
    ...limits,
    ...(dataType.editor === 'Umbraco.Integer' ? { whole: true } : {}),
    ...(several ? { multiple: true } : {}),
    ...(input === 'date' && hasTime(dataType) ? { time: true } : {}),
    ...(condition ? { condition } : {}),
  }
}

const hasTime = (dataType: SchemaDataType): boolean =>
  dataType.editor === 'Umbraco.DateTimeUnspecified' ||
  (dataType.editor === 'Umbraco.DateTime' && /[Hh]/.test(String(dataType.config.format ?? '')))

/**
 * A form's type's properties in the order a visitor meets them: its compositions'
 * first, so that its own may have a condition on one.
 */
const inOrder = (set: SchemaSet, type: SchemaContentType) => [
  ...composedProperties(set, type).map(({ property, from }) => ({ property, from })),
  ...placedProperties(type).map(({ property }) => ({ property, from: undefined })),
]

/**
 * What a type asks a visitor, in order. Of a type that is not a form's, the
 * properties a visitor could fill in, for a form to name the ones it asks.
 */
export const askedFields = (set: SchemaSet, type: SchemaContentType): AskedField[] =>
  inOrder(set, type).flatMap(({ property }) => askedField(set, property) ?? [])

/** The site's form's types. */
export const formTypesOf = (set: SchemaSet): SchemaContentType[] =>
  set.contentTypes.filter((type) => type.formType !== undefined)

// ------------------------------------------------------------------ rules as they are typed

const SHORT = { '=': 'equals', '!=': 'notEquals', '>': 'greaterThan', '<': 'lessThan' } as const

/** A rule as a person types it: `guests>1`, `topic=Sales` or `email endsWith .nz`; undefined for none. */
function ruleTyped(
  text: string,
): { field: string; operator: AnswerOperator; value?: string } | undefined {
  const short = /^\s*([\w-]+)\s*(!=|=|>|<)\s*([\s\S]*?)\s*$/.exec(text)
  if (short)
    return {
      field: short[1] as string,
      operator: SHORT[short[2] as keyof typeof SHORT],
      value: short[3] as string,
    }
  const [field, named, ...rest] = text.trim().split(/\s+/)
  const operator = ANSWER_OPERATORS.find((one) => one.toLowerCase() === named?.toLowerCase())
  if (!field || !operator) return undefined
  if (EMPTINESS_OPERATORS.includes(operator))
    return rest.length > 0 ? undefined : { field, operator }
  return rest.length > 0 ? { field, operator, value: rest.join(' ') } : undefined
}

/**
 * A condition from rules as they are typed, each compared as its field is answered; else why
 * not, in words. One rule is written alone.
 */
export function conditionTyped(
  texts: readonly string[],
  match: 'all' | 'any',
  fields: readonly AskedField[],
): WrittenCondition | string {
  const rules: WrittenRule[] = []
  for (const text of texts) {
    const typed = ruleTyped(text)
    if (!typed)
      return `"${text}" is not a rule: write <field>=<value>, or with !=, > or <, or <field> <operator> <value> with one of ${ANSWER_OPERATORS.join(', ')}`
    const kind = fields.find((field) => field.alias === typed.field)?.kind
    rules.push({ field: typed.field, [typed.operator]: ruleValue(typed.value, kind) })
  }
  return rules.length === 1
    ? (rules[0] as WrittenRule)
    : match === 'any'
      ? { any: rules }
      : { all: rules }
}

/** What a rule compares with, as its field's kind of answer is written; `true` for emptiness. */
function ruleValue(typed: string | undefined, kind: AnswerKind | undefined): RuleValue {
  if (typed === undefined) return true
  if (kind === 'boolean' && (typed === 'true' || typed === 'false')) return typed === 'true'
  if (kind === 'number' && typed !== '' && Number.isFinite(Number(typed))) return Number(typed)
  return typed
}

// ------------------------------------------------------------------ what is wrong

/** A setting of the type itself that a form's type cannot hold; undefined for none. */
export function notForForms(type: SchemaContentType): string | undefined {
  if (type.tabs.length > 0 || (type.groups ?? []).length > 0)
    return "a form's type has no tabs or groups: the form's markup lays it out"
  if (type.isElement) return "a form's type is not a block type"
  if (type.allowAtRoot || type.allowChildren.length > 0 || type.collection)
    return "a form's type has no pages, so none at the root or beneath it"
  if (type.allowInLibrary) return "a form's type is not offered in the Library"
  if (type.variesByCulture || type.variesBySegment)
    return "a form's type does not vary by language or segment; its words are named as `{#key}`"
  if (type.siteSettings) return "only a page type is a site's settings"
  return undefined
}

/** The property settings a form's type has no use for, by the name a file gives each. */
export const NOT_FOR_FIELDS = [
  'variesByCulture',
  'variesBySegment',
  'variesByEnvironment',
  'labelOnTop',
  'memberCanView',
  'memberCanEdit',
  'searchable',
  'siteSearch',
  'default',
] as const satisfies ReadonlyArray<keyof SchemaProperty>

const isDefault = (property: SchemaProperty, setting: (typeof NOT_FOR_FIELDS)[number]) => {
  const value = property[setting]
  if (setting === 'searchable') return value !== false
  if (setting === 'siteSearch') return value === undefined || value === 'normal'
  return value === undefined || value === false
}

/** The first setting of a property that a form's field cannot hold. */
export const notForField = (property: SchemaProperty): string | undefined =>
  NOT_FOR_FIELDS.find((setting) => !isDefault(property, setting))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && DATE.test(value) && !Number.isNaN(new Date(value).getTime())

type Problem = { path: string; message: string }

const LIMITS = FORM_FIELD_SETTINGS.filter(
  (setting) => !['autocomplete', 'showWhen', 'hideWhen'].includes(setting),
)

function limitProblems(input: FormInput, own: FormFieldSettings): Problem[] {
  const out: Problem[] = []
  const add = (path: string, message: string) => out.push({ path, message })
  if (own.extension) {
    for (const setting of LIMITS)
      if (own[setting] !== undefined)
        add(setting, `an extension's field takes no \`${setting}\` but its own settings`)
    return out
  }
  const takes = INPUT_SETTINGS[input] as readonly string[]
  for (const setting of LIMITS)
    if (own[setting] !== undefined && !takes.includes(setting))
      add(setting, `${INPUT_WORDS[input]} takes no \`${setting}\``)
  if (out.length > 0) return out

  for (const setting of ['min', 'max'] as const) {
    const value = own[setting]
    if (value === undefined) continue
    if (input === 'date' ? !isDate(value) : typeof value !== 'number')
      add(setting, input === 'date' ? 'expected a date, such as 2026-12-31' : 'expected a number')
  }
  const { min, max } = own
  if (min !== undefined && max !== undefined && typeof min === typeof max && min > max)
    add('min', `${min} is greater than max ${max}`)
  if (own.step !== undefined && own.step <= 0) add('step', 'must be more than 0')
  for (const setting of ['maxlength', 'maxSizeKb'] as const) {
    const value = own[setting]
    if (value !== undefined && (!Number.isInteger(value) || value < 1))
      add(setting, 'must be a whole number, at least 1')
  }
  for (const extension of own.accept ?? [])
    if (!/^\.[A-Za-z0-9]+$/.test(extension))
      add('accept', `"${extension}" is not a file extension, such as .pdf`)
  return out
}

function choiceProblems(field: AskedField, own: FormFieldSettings): Problem[] {
  const out: Problem[] = []
  const add = (path: string, message: string) => out.push({ path, message })
  const { source } = own
  if (source && own.choices) add('source', 'a field takes `choices` or a `source`, not both')
  if (source) {
    if (!CHOICE_SOURCE_KINDS.includes(source.kind))
      add(
        'source',
        `"${source.kind}" is not a kind of source; expected one of ${CHOICE_SOURCE_KINDS.join(', ')}`,
      )
    if (source.kind === 'content' && !UUID.test(source.parent))
      add('source', 'a content source names its parent page by key')
    if (source.kind === 'dictionary' && source.parent.trim() === '')
      add('source', 'a dictionary source names its parent dictionary item')
  } else if ((field.choices ?? []).length === 0)
    add('choices', `${INPUT_WORDS[field.input]} needs \`choices\` or a \`source\``)
  const seen = new Set<string>()
  for (const { value } of field.choices ?? []) {
    if (seen.has(value)) add('choices', `"${value}" is there twice`)
    if (value.trim() !== value || value === '')
      add('choices', `"${value}" is empty or has a space at an end`)
    seen.add(value)
  }
  return out
}

function ruleProblems(
  rule: WrittenRule,
  fields: ReadonlyMap<string, AskedField | undefined>,
  before: ReadonlySet<string>,
): string[] {
  const named = ANSWER_OPERATORS.filter((operator) => rule[operator] !== undefined)
  const operator = operatorOf(rule)
  if (named.length !== 1 || !operator)
    return [
      `a rule compares one way: \`field\` with one of ${ANSWER_OPERATORS.join(', ')}${named.length > 1 ? `, not ${named.join(' and ')}` : ''}`,
    ]
  if (!fields.has(rule.field)) return [`the type has no property "${rule.field}"`]
  if (!before.has(rule.field))
    return [`"${rule.field}" does not come before this one, so it has no answer yet`]
  const value = rule[operator]
  if (EMPTINESS_OPERATORS.includes(operator))
    return value === true ? [] : [`\`${operator}\` takes \`true\` and nothing else`]
  const target = fields.get(rule.field)
  const compares = operator === 'equals' || operator === 'notEquals'
  if (target?.kind === 'boolean' && (!compares || typeof value !== 'boolean'))
    return [
      `"${rule.field}" is true or false, so it is compared by \`equals\` or \`notEquals\` with \`true\` or \`false\``,
    ]
  if (
    compares &&
    target?.choices &&
    !target.source &&
    !target.choices.some((choice) => choice.value === String(value))
  )
    return [`"${value}" is not one of the choices of "${rule.field}"`]
  return []
}

function conditionProblems(
  own: FormFieldSettings,
  fields: ReadonlyMap<string, AskedField | undefined>,
  before: ReadonlySet<string>,
): Problem[] {
  if (own.showWhen && own.hideWhen)
    return [{ path: 'hideWhen', message: 'a field takes `showWhen` or `hideWhen`, not both' }]
  const path = own.showWhen ? 'showWhen' : 'hideWhen'
  const condition: WrittenCondition | undefined = own.showWhen ?? own.hideWhen
  if (!condition) return []
  const { rules } = writtenRules(condition)
  if (rules.length === 0) return [{ path, message: 'needs at least one rule' }]
  return rules.flatMap((rule) =>
    ruleProblems(rule, fields, before).map((message) => ({ path, message })),
  )
}

const compiles = (regex: string): string | undefined => {
  try {
    new RegExp(regex)
    return undefined
  } catch (error) {
    return (error as Error).message
  }
}

/** Everything wrong with a form's type, each at a property where it is about one. */
export function formTypeProblems(set: SchemaSet, type: SchemaContentType): Problem[] {
  const out: Problem[] = []
  const wrong = notForForms(type)
  if (wrong) out.push({ path: '', message: wrong })
  const { minimumSubmitSeconds, maxEntries } = type.formType ?? {}
  if (minimumSubmitSeconds !== undefined && minimumSubmitSeconds < 0)
    out.push({ path: 'minimum-submit-seconds', message: 'cannot be negative' })
  if (maxEntries !== undefined && (!Number.isInteger(maxEntries) || maxEntries < 1))
    out.push({ path: 'max-entries', message: 'must be a whole number, at least 1' })

  const ordered = inOrder(set, type)
  const fields = new Map(
    ordered.map(({ property }) => [property.alias, askedField(set, property)] as const),
  )
  const before = new Set<string>()
  for (const { property, from } of ordered) {
    const at = `property "${property.alias}"`
    const add = (path: string, message: string) =>
      out.push({
        path: path ? `${at}.${path}` : at,
        message: from ? `${message} (from "${from}")` : message,
      })
    const field = fields.get(property.alias)
    // An unknown data type is said for every kind of type.
    if (!field && dataTypeOf(set, property.type))
      add(
        'type',
        `a visitor cannot fill in "${property.type}": a form asks for text, long text, an email address, a number, a date, true or false, a dropdown, radio buttons, a checkbox list or an upload`,
      )
    const setting = from ? undefined : notForField(property)
    if (setting) add(setting, `\`${setting}\` is not for a form's type`)
    if (field) {
      const own = property.formField ?? {}
      const limits = limitProblems(field.input, own)
      for (const problem of limits) add(problem.path, problem.message)
      if (field.choices && limits.length === 0)
        for (const problem of choiceProblems(field, own)) add(problem.path, problem.message)
      for (const problem of conditionProblems(own, fields, before))
        add(problem.path, problem.message)
    }
    const broken = property.regex === undefined ? undefined : compiles(property.regex)
    if (broken) add('regex', `is not a valid regular expression: ${broken}`)
    before.add(property.alias)
  }
  return out
}
