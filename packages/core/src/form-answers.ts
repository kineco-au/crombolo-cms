/**
 * What a visitor is asked, field by field, and whether what they answered is
 * acceptable. The server is the only authority on both: a condition is worked out
 * again from the posted answers, and an answer to a field that does not apply is
 * discarded. `docs/forms.md`, "A form's type".
 */
import { dictionaryWordNames } from './dictionary-words.ts'
import type { NamedExtensionField } from './extension-fields.ts'
import type { ChoiceOption, ChoiceSource } from './form-choices.ts'
import {
  type AnswerCondition,
  conditionApplies,
  type SubmittedValues,
  type WrittenCondition,
} from './form-conditions.ts'
import { DEFAULT_PASSWORD_CONFIGURATION, isValidEmail, isValidPassword } from './users.ts'

export interface FormFieldError {
  field: string
  message: string
}

export interface FormValueToStore {
  fieldAlias: string
  values: string[]
  /**
   * What the visitor saw for each value, for a choice drawn from a source: the
   * value is a key, and the label keeps the entry readable once that key is gone.
   */
  labels?: string[]
  /** Whether the field was sensitive as it was answered: an entry outlives its form (story 744). */
  sensitive?: boolean
}

/** How an answer is held, which decides how an entry reads it back. */
export type AnswerKind = 'string' | 'strings' | 'number' | 'boolean' | 'files'

// ------------------------------------------------------------------ one answer

/** What one answer is held to. */
export interface AnswerRules {
  /** What a message calls the field. */
  label: string
  kind: AnswerKind
  mandatory: boolean
  mandatoryMessage?: string
  pattern?: string
  patternMessage?: string
  maxlength?: number
  /** A number, or a date as `2026-12-31`. */
  min?: number | string
  max?: number | string
  step?: number
  whole?: boolean
  /** File extensions with their dot, `.pdf`. */
  accept?: readonly string[]
  maxSizeKb?: number
  multiple?: boolean
  email?: boolean
  date?: boolean
  /** Held to the site's password rules, spaces and all. */
  password?: boolean
  /** Given for a field answered from a list, however short. */
  choices?: readonly ChoiceOption[]
  /** An extension's own field, whose list is the extension's to check (story 750). */
  unlisted?: boolean
}

export interface CheckedAnswer {
  values: string[]
  problems: string[]
}

const DATE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?$/

/** A checkbox posts its value when ticked and nothing when not. */
export const isTicked = (values: readonly string[]): boolean =>
  values.some((value) => value === 'true' || value === 'on' || value === '1')

/** Whether `value` is a whole number of steps from `from`, allowing for how decimals are held. */
const inSteps = (value: number, step: number, from: number): boolean => {
  const steps = (value - from) / step
  return Math.abs(steps - Math.round(steps)) < 1e-9 * Math.max(1, Math.abs(steps))
}

/** A pattern that does not compile is the definition's problem, so it refuses nobody. */
const matches = (pattern: string, value: string): boolean => {
  try {
    return new RegExp(pattern).test(value)
  } catch {
    return true
  }
}

function numberProblems(rules: AnswerRules, posted: string): string[] {
  const { label, min, max, step } = rules
  const value = Number(posted)
  if (!Number.isFinite(value)) return [`${label} must be a number`]
  const problems: string[] = []
  if (rules.whole && !Number.isInteger(value)) problems.push(`${label} must be a whole number`)
  if (min !== undefined && value < Number(min)) problems.push(`${label} cannot be less than ${min}`)
  if (max !== undefined && value > Number(max)) problems.push(`${label} cannot be more than ${max}`)
  const from = min === undefined ? 0 : Number(min)
  if (step !== undefined && step > 0 && problems.length === 0 && !inSteps(value, step, from))
    problems.push(`${label} must go up in steps of ${step}${from === 0 ? '' : ` from ${from}`}`)
  return problems
}

function textProblems(rules: AnswerRules, value: string): string[] {
  const { label, maxlength, min, max, choices } = rules
  const problems: string[] = []
  if (maxlength !== undefined && value.length > maxlength)
    problems.push(`${label} cannot be longer than ${maxlength} characters`)
  if (rules.email && !isValidEmail(value)) problems.push(`${label} must be an email address`)
  if (rules.date) {
    if (!DATE.test(value) || Number.isNaN(new Date(value).getTime()))
      problems.push(`${label} must be a date`)
    else {
      if (min !== undefined && value < String(min))
        problems.push(`${label} cannot be before ${min}`)
      // A day's limit covers the whole of that day, for a date with a time.
      if (max !== undefined && value.slice(0, String(max).length) > String(max))
        problems.push(`${label} cannot be after ${max}`)
    }
  }
  if (choices && !choices.some((choice) => choice.value === value))
    problems.push(`${label} is not one of the choices`)
  if (rules.pattern && !matches(rules.pattern, value))
    problems.push(rules.patternMessage ?? `${label} is not valid`)
  return problems
}

function fileProblems(
  rules: AnswerRules,
  names: readonly string[],
  sizes: readonly number[],
): string[] {
  const { label, accept = [], maxSizeKb } = rules
  const problems: string[] = []
  if (!rules.multiple && names.length > 1) problems.push(`${label} takes one file`)
  if (accept.length > 0)
    for (const name of names) {
      const extension = `.${name.split('.').pop()?.toLowerCase() ?? ''}`
      if (!accept.some((allowed) => allowed.toLowerCase() === extension))
        problems.push(`${label} must be ${accept.join(' or ')}`)
    }
  if (maxSizeKb !== undefined && sizes.some((size) => size > maxSizeKb * 1024))
    problems.push(`${label} must be smaller than ${maxSizeKb}KB`)
  return problems
}

function checkPassword(rules: AnswerRules, password: string): CheckedAnswer {
  if (password === '')
    return {
      values: [],
      problems: rules.mandatory ? [rules.mandatoryMessage ?? `${rules.label} is required`] : [],
    }
  return {
    values: [password],
    problems: isValidPassword(password)
      ? []
      : [
          `${rules.label} must be at least ${DEFAULT_PASSWORD_CONFIGURATION.minimumPasswordLength} characters`,
        ],
  }
}

/**
 * One field's answer, and what is wrong with it. An upload is judged by its file
 * names, and by `sizes`, in bytes, where they are known.
 */
export function checkAnswer(
  rules: AnswerRules,
  posted: readonly string[],
  sizes: readonly number[] = [],
): CheckedAnswer {
  if (rules.password) return checkPassword(rules, posted[0] ?? '')
  const raw = posted.map((value) => value.trim())
  const present = raw.filter((value) => value !== '')
  const missing = rules.mandatory ? [rules.mandatoryMessage ?? `${rules.label} is required`] : []
  if (rules.kind === 'boolean') {
    const ticked = isTicked(raw)
    return { values: [String(ticked)], problems: ticked ? [] : missing }
  }
  if (present.length === 0) return { values: [], problems: missing }
  const value = present[0] as string
  switch (rules.kind) {
    case 'string':
      return { values: [value], problems: textProblems(rules, value) }
    case 'number':
      return { values: [value], problems: numberProblems(rules, value) }
    case 'strings': {
      if (rules.unlisted) return { values: present, problems: [] }
      const allowed = new Set((rules.choices ?? []).map((choice) => choice.value))
      return {
        values: present.filter((one) => allowed.has(one)),
        problems: present.every((one) => allowed.has(one))
          ? []
          : [`${rules.label} is not one of the choices`],
      }
    }
    case 'files':
      return { values: present, problems: fileProblems(rules, present, sizes) }
  }
}

/** What a visitor saw for each value, for a choice drawn from a source. */
export const labelsOf = (values: readonly string[], choices: readonly ChoiceOption[]): string[] =>
  values.map((value) => choices.find((choice) => choice.value === value)?.label ?? value)

// ------------------------------------------------------------------ a form's type

/** What a form's type says of itself, enforced by the server. */
export interface FormTypeSettings {
  /** A form sent sooner than this after it was drawn is marked as spam. */
  minimumSubmitSeconds?: number
  /** Refused once this many entries exist. */
  maxEntries?: number
  /** Its entries wait for someone to approve them. */
  requiresApproval?: true
}

/** What a form's type says of a field beyond what every property says. */
export interface FormFieldSettings {
  /** What the answer is, as `autocomplete` in HTML names it. */
  autocomplete?: string
  choices?: string[]
  /** Where the choices come from instead. */
  source?: ChoiceSource
  min?: number | string
  max?: number | string
  step?: number
  maxlength?: number
  accept?: string[]
  maxSizeKb?: number
  multiple?: boolean
  showWhen?: WrittenCondition
  hideWhen?: WrittenCondition
  /** The field is an extension's, which draws and checks it (story 750). */
  extension?: NamedExtensionField
}

export const FORM_FIELD_SETTINGS = [
  'autocomplete',
  'choices',
  'source',
  'min',
  'max',
  'step',
  'maxlength',
  'accept',
  'maxSizeKb',
  'multiple',
  'showWhen',
  'hideWhen',
] as const satisfies ReadonlyArray<keyof FormFieldSettings>

export type FieldSetting = (typeof FORM_FIELD_SETTINGS)[number]

/** The kinds of input a visitor can fill in. */
export type FormInput =
  | 'text'
  | 'textarea'
  | 'email'
  | 'number'
  | 'date'
  | 'checkbox'
  | 'dropdown'
  | 'radios'
  | 'checkboxes'
  | 'upload'
  /** A member's, asked by a form over the member type alone (story 741). */
  | 'password'

type LimitSetting = Exclude<FieldSetting, 'autocomplete' | 'showWhen' | 'hideWhen'>

/** The settings each kind of input takes beside a condition and `autocomplete`. */
export const INPUT_SETTINGS: Readonly<Record<FormInput, readonly LimitSetting[]>> = {
  text: ['maxlength'],
  textarea: ['maxlength'],
  email: ['maxlength'],
  number: ['min', 'max', 'step'],
  date: ['min', 'max'],
  checkbox: [],
  dropdown: ['choices', 'source'],
  radios: ['choices', 'source'],
  checkboxes: ['choices', 'source'],
  upload: ['accept', 'maxSizeKb', 'multiple'],
  password: [],
}

/** What a message calls each kind of input. */
export const INPUT_WORDS: Readonly<Record<FormInput, string>> = {
  text: 'a text field',
  textarea: 'a long text field',
  email: 'an email field',
  number: 'a number',
  date: 'a date',
  checkbox: 'a true/false field',
  dropdown: 'a dropdown',
  radios: 'a radio button list',
  checkboxes: 'a checkbox list',
  upload: 'an upload',
  password: 'a password',
}

/** One field, everything a form and the server need to know of it. */
export interface AskedField {
  alias: string
  input: FormInput
  kind: AnswerKind
  caption: string
  help?: string
  mandatory: boolean
  mandatoryMessage?: string
  regex?: string
  regexMessage?: string
  sensitive: boolean
  autocomplete?: string
  /** A list's options; empty for a source until `withFieldChoices` has filled them in. */
  choices?: ChoiceOption[]
  source?: ChoiceSource
  min?: number | string
  max?: number | string
  step?: number
  /** A number that takes no decimals. */
  whole?: boolean
  maxlength?: number
  accept?: string[]
  maxSizeKb?: number
  /** An upload of several files, or a dropdown of several choices. */
  multiple?: boolean
  /** A date that has a time too. */
  time?: boolean
  condition?: AnswerCondition
  /** The extension's field it is; `input` and `kind` are then of what it stores, once known. */
  extension?: NamedExtensionField
}

/** The fields with each source's options filled in by `resolve`. */
export const withFieldChoices = (
  fields: readonly AskedField[],
  resolve: (source: ChoiceSource) => ChoiceOption[],
): AskedField[] =>
  fields.map((field) => (field.source ? { ...field, choices: resolve(field.source) } : field))

/** The fields with each word a visitor reads as `word` gives it, from the dictionary. */
export const withFieldWords = (
  fields: readonly AskedField[],
  word: (text: string) => string,
): AskedField[] =>
  fields.map((field) => ({
    ...field,
    caption: word(field.caption),
    ...(field.help === undefined ? {} : { help: word(field.help) }),
    ...(field.mandatoryMessage === undefined
      ? {}
      : { mandatoryMessage: word(field.mandatoryMessage) }),
    ...(field.regexMessage === undefined ? {} : { regexMessage: word(field.regexMessage) }),
  }))

/** The dictionary items the fields name with `{#key}`. */
export function fieldWordNames(fields: readonly AskedField[]): string[] {
  const names = new Set<string>()
  withFieldWords(fields, (text) => {
    for (const name of dictionaryWordNames(text)) names.add(name)
    return text
  })
  return [...names]
}

const rulesOf = (field: AskedField): AnswerRules => ({
  label: field.caption || field.alias,
  kind: field.kind,
  mandatory: field.mandatory,
  mandatoryMessage: field.mandatoryMessage,
  pattern: field.regex,
  patternMessage: field.regexMessage,
  maxlength: field.maxlength,
  min: field.min,
  max: field.max,
  step: field.step,
  whole: field.whole,
  accept: field.accept,
  maxSizeKb: field.maxSizeKb,
  multiple: field.multiple,
  email: field.input === 'email',
  date: field.input === 'date',
  password: field.input === 'password',
  choices: field.choices,
  unlisted: field.extension !== undefined,
})

/** The fields that apply, given what was answered, in their order. */
export function fieldsThatApply(
  fields: readonly AskedField[],
  submitted: SubmittedValues,
): AskedField[] {
  // However a ticked box was posted, a rule compares it with `true`.
  const answered: SubmittedValues = { ...submitted }
  for (const field of fields)
    if (field.kind === 'boolean')
      answered[field.alias] = isTicked(submitted[field.alias] ?? []) ? ['true'] : []
  return fields.filter((field) => conditionApplies(field.condition, answered))
}

export interface CheckedAnswers {
  ok: boolean
  errors: FormFieldError[]
  /** The fields that apply, in their order. */
  applies: string[]
  /** What to keep: an answer for each field that applies, `[]` for one left empty. Never a password. */
  values: FormValueToStore[]
}

export interface CheckAnswersOptions {
  /** Say what is wrong with these fields alone, as a step going forward does. */
  only?: readonly string[]
  /** The size of each file posted, in bytes, by the upload's alias. */
  sizes?: Readonly<Record<string, readonly number[]>>
}

/**
 * Checks what was posted against the fields: which of them apply, what is wrong,
 * and what to keep. Anything posted that is not one of them is left out.
 */
export function checkAnswers(
  fields: readonly AskedField[],
  submitted: SubmittedValues,
  options: CheckAnswersOptions = {},
): CheckedAnswers {
  const applying = fieldsThatApply(fields, submitted)
  const errors: FormFieldError[] = []
  const values: FormValueToStore[] = []
  for (const field of applying) {
    const { values: kept, problems } = checkAnswer(
      rulesOf(field),
      submitted[field.alias] ?? [],
      options.sizes?.[field.alias],
    )
    if (!options.only || options.only.includes(field.alias))
      for (const message of problems) errors.push({ field: field.alias, message })
    if (field.input === 'password') continue
    values.push({
      fieldAlias: field.alias,
      values: kept,
      ...(field.source && kept.length > 0 ? { labels: labelsOf(kept, field.choices ?? []) } : {}),
      sensitive: field.sensitive,
    })
  }
  return {
    ok: errors.length === 0,
    errors,
    applies: applying.map((field) => field.alias),
    values,
  }
}

export type TypedAnswer = string | number | boolean | string[]

/**
 * The answers kept, each as its kind: a number, true or false, a list where
 * several may be given, else text. One left empty is absent, except a list, which
 * is empty. What `PropertiesOfType` says of a form's type.
 */
export function typedAnswers(
  fields: readonly AskedField[],
  values: readonly FormValueToStore[],
): Record<string, TypedAnswer> {
  const out: Record<string, TypedAnswer> = {}
  for (const { fieldAlias, values: kept } of values) {
    const field = fields.find((candidate) => candidate.alias === fieldAlias)
    if (!field) continue
    if (field.kind === 'strings' || (field.kind === 'files' && field.multiple))
      out[fieldAlias] = [...kept]
    else if (field.kind === 'boolean') out[fieldAlias] = isTicked(kept)
    else if (kept[0] !== undefined)
      out[fieldAlias] = field.kind === 'number' ? Number(kept[0]) : kept[0]
  }
  return out
}
