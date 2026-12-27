/**
 * Story 747: a field of a form's type in the type designer. Umbraco's client keeps a property's
 * `validation` whole, so what a form's type says of a field is in it, as `form`; a type's own
 * is in its `cleanup` (`docs/forms.md`, "In the type designer"). Pure.
 */
import { kindOfNewTypeHref, kindOfType } from './type-tree-model.js'

/** What each kind of input is called. */
export const INPUT_NAMES = {
  text: 'Text',
  textarea: 'Long text',
  email: 'E-mail',
  number: 'Number',
  date: 'Date',
  checkbox: 'True or false',
  dropdown: 'Dropdown',
  radios: 'Radio buttons',
  checkboxes: 'Checkbox list',
  upload: 'Upload',
}

/** The limits each kind of input takes: `kind` says how each is typed. */
const MAX_LENGTH = { key: 'maxlength', label: 'Maximum length', kind: 'number' }
export const LIMITS = {
  text: [MAX_LENGTH],
  textarea: [MAX_LENGTH],
  email: [MAX_LENGTH],
  number: [
    { key: 'min', label: 'Minimum', kind: 'number' },
    { key: 'max', label: 'Maximum', kind: 'number' },
    { key: 'step', label: 'Step', kind: 'number' },
  ],
  date: [
    { key: 'min', label: 'Earliest', kind: 'date' },
    { key: 'max', label: 'Latest', kind: 'date' },
  ],
  upload: [
    { key: 'accept', label: 'Accepted file types', kind: 'list' },
    { key: 'maxSizeKb', label: 'Largest file (KB)', kind: 'number' },
    { key: 'multiple', label: 'Allow several files', kind: 'boolean' },
  ],
}

export const takesChoices = (input) => ['dropdown', 'radios', 'checkboxes'].includes(input)

/** What a browser may fill an answer in as, by its name in HTML. */
export const AUTOCOMPLETE = [
  { value: '', label: 'None' },
  { value: 'name', label: 'Name' },
  { value: 'given-name', label: 'First name' },
  { value: 'family-name', label: 'Last name' },
  { value: 'email', label: 'E-mail' },
  { value: 'tel', label: 'Phone' },
  { value: 'organization', label: 'Organisation' },
  { value: 'organization-title', label: 'Job title' },
  { value: 'street-address', label: 'Street address' },
  { value: 'address-level2', label: 'Town or city' },
  { value: 'address-level1', label: 'Region' },
  { value: 'postal-code', label: 'Postcode' },
  { value: 'country-name', label: 'Country' },
  { value: 'bday', label: 'Date of birth' },
  { value: 'url', label: 'Website' },
  { value: 'off', label: 'Off' },
]

/** The choices for one a file names that is not listed, itself among them. */
export const autocompleteFor = (value) =>
  !value || AUTOCOMPLETE.some((one) => one.value === value)
    ? AUTOCOMPLETE
    : [...AUTOCOMPLETE, { value, label: value }]

const OPERATORS = [
  { operator: 'equals', label: 'is' },
  { operator: 'notEquals', label: 'is not' },
  { operator: 'contains', label: 'contains' },
  { operator: 'notContains', label: 'does not contain' },
  { operator: 'startsWith', label: 'starts with' },
  { operator: 'endsWith', label: 'ends with' },
  { operator: 'greaterThan', label: 'is greater than' },
  { operator: 'lessThan', label: 'is less than' },
  { operator: 'isEmpty', label: 'is empty' },
  { operator: 'isNotEmpty', label: 'is not empty' },
]
const EMPTINESS = ['isEmpty', 'isNotEmpty']

/** The ways a field's answer may be compared: a true or false only as itself. */
export const operatorsFor = (input) =>
  input === 'checkbox'
    ? OPERATORS.filter(({ operator }) => ['equals', 'notEquals'].includes(operator))
    : OPERATORS

export const comparesValue = (operator) => !EMPTINESS.includes(operator)

/** What a rule is compared with is picked from, for a field answered from a list; else undefined. */
export const valuesFor = (field, operator) => {
  if (!['equals', 'notEquals'].includes(operator)) return undefined
  if (field?.input === 'checkbox')
    return [
      { value: 'true', label: 'ticked' },
      { value: 'false', label: 'not ticked' },
    ]
  return takesChoices(field?.input) && field.choices.length > 0
    ? field.choices.map((value) => ({ value, label: value }))
    : undefined
}

/** @returns {{ match: 'all' | 'any', rules: Array<{ field: string, operator: string, value: string }> }} */
function rulesOf(condition) {
  if (!condition) return { match: 'all', rules: [] }
  const several = condition.any ?? condition.all
  return {
    match: condition.any ? 'any' : 'all',
    rules: (several ?? [condition]).map((rule) => {
      const operator = OPERATORS.find((one) => rule[one.operator] !== undefined)?.operator
      return {
        field: rule.field,
        operator: operator ?? 'equals',
        value: operator && comparesValue(operator) ? String(rule[operator]) : '',
      }
    }),
  }
}

/** A value as its field's answer is written: a number, true or false, or text. */
const valueAs = (value, input) => {
  if (input === 'checkbox') return value !== 'false'
  if (input === 'number' && value.trim() !== '' && Number.isFinite(Number(value)))
    return Number(value)
  return value
}

/** The rules as a type's file writes them; undefined for none. */
function conditionOf({ match, rules }, fields) {
  const written = rules
    .filter((rule) => rule.field)
    .map(({ field, operator, value }) => ({
      field,
      [operator]: comparesValue(operator)
        ? valueAs(value, fields.find((one) => one.alias === field)?.input)
        : true,
    }))
  if (written.length < 2) return written[0]
  return match === 'any' ? { any: written } : { all: written }
}

const lines = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

const extensions = (text) =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((one) => (one.startsWith('.') ? one : `.${one}`))

/** A new field's property, as the client models one. */
export const newProperty = (unique, sortOrder) => ({
  unique,
  id: unique,
  container: null,
  sortOrder,
  alias: '',
  name: '',
  description: '',
  variesByCulture: false,
  variesBySegment: false,
  validation: {
    mandatory: false,
    mandatoryMessage: null,
    regEx: null,
    regExMessage: null,
    form: {},
  },
  appearance: { labelOnTop: false },
})

/** Whether a data type picked is an extension's field, by its name in place of a key (story 750). */
export const isExtensions = (dataType) => dataType.includes('/')

/** What a property is picked as: its data type, or the extension's field it is. */
const pickedAs = (property) =>
  property.validation.form?.extension?.name ?? property.dataType?.unique ?? ''

/** The kind of input a property has, among those there are. */
export const inputOf = (property, inputs) => inputs.find((one) => one.key === pickedAs(property))

/** What a field is listed as: its kind of input, or the extension's field it is. */
export const kindOf = (property, inputs) => {
  const input = inputOf(property, inputs)
  if (input?.unavailable) return UNAVAILABLE
  return (input?.extension ? input.name : INPUT_NAMES[input?.input]) ?? ''
}

/** Said of a field whose extension is off, or gone. */
const UNAVAILABLE = 'Unavailable'

/** What is picked as a data type, as it is shown: one no longer offered says so. */
export const pickedLabel = (input) =>
  input?.unavailable ? `${input.name} (${UNAVAILABLE.toLowerCase()})` : input?.name

/** A setting's value as it is typed. */
const typedOf = (value, { kind }) =>
  kind === 'boolean'
    ? value === true
    : kind === 'list'
      ? (value ?? []).join(', ')
      : String(value ?? '')

/** A setting as an extension takes it; undefined where nothing is said. */
const settingOf = (typed, { kind }) => {
  if (kind === 'boolean') return typed || undefined
  if (typed.trim() === '') return undefined
  if (kind === 'number') return Number(typed)
  return kind === 'list'
    ? typed
        .split(',')
        .map((one) => one.trim())
        .filter(Boolean)
    : typed.trim()
}

/** An extension's settings as typed, from what its field has: `settings` is what it takes. */
export const settingsDraft = (settings = [], has = {}) =>
  Object.fromEntries(settings.map((setting) => [setting.key, typedOf(has[setting.key], setting)]))

/** A property as its settings are typed. */
export function draftOf(property, inputs = []) {
  const { validation } = property
  const form = validation.form ?? {}
  return {
    name: property.name,
    alias: property.alias,
    description: property.description ?? '',
    dataType: pickedAs(property),
    settings: settingsDraft(inputOf(property, inputs)?.settings, form.extension?.settings),
    mandatory: validation.mandatory === true,
    mandatoryMessage: validation.mandatoryMessage ?? '',
    regEx: validation.regEx ?? '',
    regExMessage: validation.regExMessage ?? '',
    sensitive: form.sensitive === true,
    autocomplete: form.autocomplete ?? '',
    from: form.source?.kind ?? '',
    choices: (form.choices ?? []).join('\n'),
    parent: form.source?.parent ?? '',
    limits: {
      min: String(form.min ?? ''),
      max: String(form.max ?? ''),
      step: String(form.step ?? ''),
      maxlength: String(form.maxlength ?? ''),
      accept: (form.accept ?? []).join(', '),
      maxSizeKb: String(form.maxSizeKb ?? ''),
      multiple: form.multiple === true,
    },
    hides: Boolean(form.hideWhen),
    ...rulesOf(form.showWhen ?? form.hideWhen),
  }
}

const limitOf = ({ kind }, typed) => {
  if (kind === 'boolean') return typed || undefined
  if (kind === 'list') {
    const list = extensions(typed)
    return list.length > 0 ? list : undefined
  }
  if (typed.trim() === '') return undefined
  return kind === 'number' ? Number(typed) : typed
}

/**
 * The property a draft makes of `property`: only what its input takes, and only what is said.
 * `fields` are those before it, and `offered` the extension's field it is, which keeps what it
 * has where the extension is not here to say what it takes.
 */
export function propertyOf(property, draft, input, fields, offered) {
  const condition = conditionOf(draft, fields)
  const extensions = isExtensions(draft.dataType)
  const own = extensions ? extensionOf(property, draft, offered) : undefined
  const form = {
    sensitive: draft.sensitive || undefined,
    autocomplete: draft.autocomplete || undefined,
    ...(own ? { extension: own } : {}),
    ...(takesChoices(input) && !extensions
      ? draft.from
        ? { source: draft.parent ? { kind: draft.from, parent: draft.parent } : undefined }
        : { choices: lines(draft.choices).length > 0 ? lines(draft.choices) : undefined }
      : {}),
    ...Object.fromEntries(
      (extensions ? [] : (LIMITS[input] ?? [])).map((limit) => [
        limit.key,
        limitOf(limit, draft.limits[limit.key]),
      ]),
    ),
    [draft.hides ? 'hideWhen' : 'showWhen']: condition,
  }
  return {
    ...property,
    name: draft.name.trim(),
    alias: draft.alias,
    description: draft.description.trim() || null,
    dataType: {
      unique: extensions ? (offered?.dataType ?? property.dataType.unique) : draft.dataType,
    },
    validation: {
      mandatory: draft.mandatory,
      mandatoryMessage: draft.mandatoryMessage.trim() || null,
      regEx: draft.regEx || null,
      regExMessage: draft.regExMessage.trim() || null,
      form: Object.fromEntries(Object.entries(form).filter(([, value]) => value !== undefined)),
    },
  }
}

/** The extension's field a draft is, with the settings said of it. */
function extensionOf(property, draft, offered) {
  if (!offered) return property.validation.form?.extension ?? { name: draft.dataType }
  const was = property.validation.form?.extension
  const has = (was?.name === draft.dataType && was.settings) || {}
  // In the order they are written, so that a save changes only what was changed.
  const place = ({ key }) => (key in has ? Object.keys(has).indexOf(key) : Infinity)
  const settings = Object.fromEntries(
    [...offered.settings]
      .sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
      .map((setting) => {
        const { key } = setting
        const typed = draft.settings[key]
        return [key, typed === typedOf(has[key], setting) ? has[key] : settingOf(typed, setting)]
      })
      .filter(([, value]) => value !== undefined),
  )
  return { name: draft.dataType, ...(Object.keys(settings).length > 0 ? { settings } : {}) }
}

/**
 * Whether a draft can be submitted: named, of a data type, unlike the other fields, and with
 * every setting its extension must have.
 */
export const maySubmit = (draft, others, settings = []) =>
  Boolean(draft.name.trim() && draft.alias && draft.dataType) &&
  settings.every(
    (setting) => !setting.required || settingOf(draft.settings[setting.key], setting) !== undefined,
  ) &&
  !others.some((alias) => alias.toLowerCase() === draft.alias.toLowerCase())

/** A condition whose rules follow a field to its new alias. */
const following = (condition, from, to) => {
  if (!condition) return condition
  if (condition.all) return { all: condition.all.map((rule) => following(rule, from, to)) }
  if (condition.any) return { any: condition.any.map((rule) => following(rule, from, to)) }
  return condition.field === from ? { ...condition, field: to } : condition
}

/** The type's properties with the conditions naming a field following it to its new alias. */
export const renamedIn = (properties, from, to) =>
  from === to || !from
    ? properties
    : properties.map((property) => {
        const { form } = property.validation
        if (!form?.showWhen && !form?.hideWhen) return property
        const moved = { ...form }
        for (const key of ['showWhen', 'hideWhen'])
          if (form[key]) moved[key] = following(form[key], from, to)
        return { ...property, validation: { ...property.validation, form: moved } }
      })

/** The type's own properties in order. */
export const inOrder = (properties) =>
  [...(properties ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)

/** The properties with one moved up (-1) or down (1), numbered again. */
export function moved(properties, unique, by) {
  const list = inOrder(properties)
  const at = list.findIndex((property) => property.unique === unique)
  const to = at + by
  if (at < 0 || to < 0 || to >= list.length) return properties
  const [property] = list.splice(at, 1)
  list.splice(to, 0, property)
  return list.map((one, sortOrder) => ({ ...one, sortOrder }))
}

/** A property as a field a rule may name: its alias, name, input and choices. */
export const ruleField = (property, inputs) => ({
  alias: property.alias,
  name: property.name,
  input: inputOf(property, inputs)?.input,
  choices: property.validation.form?.choices ?? [],
})

/** Beside a field in the list: "Required", "Sensitive". */
export const fieldNotes = (property) =>
  [
    property.validation.mandatory ? 'Required' : '',
    property.validation.form?.sensitive ? 'Sensitive' : '',
  ]
    .filter(Boolean)
    .join(', ')

/** Whether a type, as the client models it, is a form's; a new one is what its address says. */
export const isFormType = (type, pathname = '') =>
  Boolean(type?.cleanup?.form) || kindOfNewTypeHref(pathname) === 'formTypes'

/** What an open type asks the compositions it is offered with: Umbraco's, and what it is as edited (story 923). */
export const compositionsAsked = (args, type, pathname = '') => ({
  id: args.unique,
  isElement: args.isElement,
  currentCompositeIds: args.currentCompositeUniques,
  currentPropertyAliases: args.currentPropertyAliases,
  variesByCulture: Boolean(type.variesByCulture),
  isForm: isFormType(type, pathname),
})

/** What a new type is given as it is first saved, for the server to make it a form's. */
export const asFormType = (type) => ({
  cleanup: { ...type.cleanup, form: { ...type.cleanup?.form } },
  icon: type.icon === 'icon-document' ? kindOfType('formTypes').icon : type.icon,
})

/** Whether entries of a form's type wait for someone to approve them (story 745). */
export function withApproval(cleanup, on) {
  const { requiresApproval: _, ...form } = cleanup?.form ?? {}
  return { ...cleanup, form: on ? { ...form, requiresApproval: true } : form }
}

/** A type's own settings changed; a limit of nothing, or 0, is taken away. */
export function withTypeLimit(cleanup, key, typed) {
  const form = { ...cleanup?.form }
  const value = Number(typed)
  if (typed.trim() === '' || !Number.isFinite(value) || value <= 0) delete form[key]
  else form[key] = value
  return { ...cleanup, form }
}
