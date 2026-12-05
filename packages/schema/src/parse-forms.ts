/**
 * TOML → a form definition. Strict in the same way as the type parser: an
 * unknown key is an error, because a misspelt one hides what someone meant.
 *
 * Separate from `parse.ts` only because a form has a deeper tree than a content
 * type and the two share nothing but the reader.
 */
import {
  BUILT_IN_FORM_TYPES,
  type ChoiceSource,
  type ChoiceSourceKind,
  FORM_CONDITION_OPERATORS,
  type FormCondition,
  type FormConditionOperator,
  type FormConditionRule,
  type FormFieldType,
  type FormHandlerTrigger,
  type FormHandlerType,
  type FormSettingValue,
  type FormTypes,
  formFieldType,
  type SchemaForm,
  type SchemaFormField,
  type SchemaFormGroup,
  type SchemaFormHandler,
  type SchemaFormPage,
  SITE_HANDLER_TYPE,
} from '@crombolo/core'
import { type ParseResult, Reader, type Toml, toml } from './reader.ts'

const FORM_KEYS = [
  'key',
  'alias',
  'name',
  'notes',
  'store-entries',
  'requires-approval',
  'step-pages',
  'submit-label',
  'next-label',
  'previous-label',
  'message-on-submit',
  'redirect-to',
  'theme',
  'honeypot',
  'minimum-submit-seconds',
  'max-entries',
  'since',
] as const

const PAGE_KEYS = ['caption', 'group', 'condition'] as const
const GROUP_KEYS = ['caption', 'columns', 'field', 'condition'] as const
const FIELD_KEYS = [
  'key',
  'alias',
  'type',
  'caption',
  'help-text',
  'mandatory',
  'mandatory-message',
  'pattern',
  'pattern-message',
  'sensitive',
  'css-class',
  'autocomplete',
  'values',
  'source',
  'placeholder',
  'default-value',
  'content',
  'maxlength',
  'rows',
  'min',
  'max',
  'step',
  'accept',
  'max-size-kb',
  'multiple',
  'settings',
  'condition',
] as const
const CONDITION_KEYS = ['action', 'match', 'rule'] as const
const RULE_KEYS = ['field', 'operator', 'value'] as const
const SOURCE_KEYS = ['kind', 'parent'] as const
const HANDLER_KEYS = ['key', 'type', 'name', 'on', 'settings', 'run'] as const
/** A site handler or validator is code, which only a form in TypeScript can import. */
const IN_CODE = 'is named in a form written in TypeScript, which imports it from handlers/'

function condition(r: Reader, value: unknown, path: string): FormCondition | undefined {
  if (value === undefined) return undefined
  const t = r.table(value, path)
  if (!t) return undefined
  r.unknown(t, CONDITION_KEYS, path)

  const action = r.str(t, 'action', path) ?? 'show'
  if (action !== 'show' && action !== 'hide')
    r.problem(`${path}.action`, "expected 'show' or 'hide'")
  const match = r.str(t, 'match', path) ?? 'all'
  if (match !== 'all' && match !== 'any') r.problem(`${path}.match`, "expected 'all' or 'any'")

  const rules: FormConditionRule[] = r.tables(t.rule, `${path}.rule`).map((rule, index) => {
    const rulePath = `${path}.rule[${index}]`
    r.unknown(rule, RULE_KEYS, rulePath)
    const operator = r.str(rule, 'operator', rulePath, true) ?? 'is'
    if (!FORM_CONDITION_OPERATORS.includes(operator as FormConditionOperator))
      r.problem(
        `${rulePath}.operator`,
        `unknown operator; expected one of ${FORM_CONDITION_OPERATORS.join(', ')}`,
      )
    return {
      field: r.str(rule, 'field', rulePath, true) ?? '',
      operator: operator as FormConditionOperator,
      value: r.str(rule, 'value', rulePath),
    }
  })
  if (rules.length === 0) r.problem(`${path}.rule`, 'a condition needs at least one rule')

  return {
    action: action === 'hide' ? 'hide' : 'show',
    match: match === 'any' ? 'any' : 'all',
    rules,
  }
}

/** Kept as written: the validator names an unknown kind, as it does an unknown type. */
function source(r: Reader, value: unknown, path: string): ChoiceSource | undefined {
  if (value === undefined) return undefined
  const t = r.table(value, path)
  if (!t) return undefined
  r.unknown(t, SOURCE_KEYS, path)
  return {
    kind: (r.str(t, 'kind', path, true) ?? '') as ChoiceSourceKind,
    parent: r.str(t, 'parent', path, true) ?? '',
  }
}

/** Says a type is unknown by its name, and what is known: the built-ins, then each bundle's. */
function unknownType(kind: 'field' | 'handler', type: string, known: Iterable<string>): string {
  return `the ${kind} type "${type}" is not built in, and no wired bundle provides it; expected one of ${[...known].join(', ')}`
}

function field(r: Reader, t: Toml, path: string, types: FormTypes): SchemaFormField {
  r.unknown(t, FIELD_KEYS, path)
  const type = r.str(t, 'type', path, true) ?? ''
  if (type && !formFieldType(type, types))
    r.problem(`${path}.type`, unknownType('field', type, types.fields.keys()))
  const settings =
    t.settings === undefined ? undefined : (r.table(t.settings, `${path}.settings`) ?? {})
  // Consent is mandatory unless the form says otherwise: a consent box that can
  // be skipped records agreement nobody gave.
  const mandatoryByDefault = type === 'dataConsent'
  return {
    key: r.str(t, 'key', path),
    alias: r.str(t, 'alias', path, true) ?? '',
    type: type as FormFieldType,
    caption: r.str(t, 'caption', path, true) ?? '',
    helpText: r.str(t, 'help-text', path),
    mandatory: r.bool(t, 'mandatory', path, mandatoryByDefault),
    mandatoryMessage: r.str(t, 'mandatory-message', path),
    pattern: r.str(t, 'pattern', path),
    patternMessage: r.str(t, 'pattern-message', path),
    sensitive: r.bool(t, 'sensitive', path, false),
    cssClass: r.str(t, 'css-class', path),
    autocomplete: r.str(t, 'autocomplete', path),
    values: r.strs(t, 'values', path),
    ...(t.source !== undefined ? { source: source(r, t.source, `${path}.source`) } : {}),
    placeholder: r.str(t, 'placeholder', path),
    defaultValue: r.str(t, 'default-value', path),
    content: r.str(t, 'content', path),
    maxlength: r.num(t, 'maxlength', path),
    rows: r.num(t, 'rows', path),
    min: r.num(t, 'min', path),
    max: r.num(t, 'max', path),
    step: r.num(t, 'step', path),
    accept: r.strs(t, 'accept', path),
    maxSizeKb: r.num(t, 'max-size-kb', path),
    ...(t.multiple !== undefined ? { multiple: r.bool(t, 'multiple', path, false) } : {}),
    ...(settings ? { settings: settings as Record<string, FormSettingValue> } : {}),
    condition: condition(r, t.condition, `${path}.condition`),
  }
}

function group(r: Reader, t: Toml, path: string, types: FormTypes): SchemaFormGroup {
  r.unknown(t, GROUP_KEYS, path)
  return {
    caption: r.str(t, 'caption', path),
    columns: r.num(t, 'columns', path) ?? 1,
    fields: r
      .tables(t.field, `${path}.field`)
      .map((f, i) => field(r, f, `${path}.field[${i}]`, types)),
    condition: condition(r, t.condition, `${path}.condition`),
  }
}

function page(r: Reader, t: Toml, path: string, types: FormTypes): SchemaFormPage {
  r.unknown(t, PAGE_KEYS, path)
  return {
    caption: r.str(t, 'caption', path),
    groups: r
      .tables(t.group, `${path}.group`)
      .map((g, i) => group(r, g, `${path}.group[${i}]`, types)),
    condition: condition(r, t.condition, `${path}.condition`),
  }
}

function handler(
  r: Reader,
  t: Toml,
  path: string,
  types: FormTypes,
  code: boolean,
): SchemaFormHandler {
  r.unknown(t, HANDLER_KEYS, path)
  if (t.run !== undefined) {
    if (!code) r.problem(`${path}.run`, `a site handler ${IN_CODE}`)
    if (t.type !== undefined)
      r.problem(`${path}.type`, 'a site handler has no type: it is its code')
    if (t.settings !== undefined)
      r.problem(`${path}.settings`, 'a site handler has no settings: its code says what it does')
    const on = r.str(t, 'on', path) ?? 'submit'
    if (on !== 'submit' && on !== 'approve')
      r.problem(`${path}.on`, "expected 'submit' or 'approve'")
    return {
      key: r.str(t, 'key', path),
      type: SITE_HANDLER_TYPE,
      name: r.str(t, 'name', path, true) ?? '',
      on: on as FormHandlerTrigger,
      settings: {},
      run: r.str(t, 'run', path, true) ?? '',
    }
  }
  const type = r.str(t, 'type', path, true) ?? ''
  if (type === SITE_HANDLER_TYPE)
    r.problem(
      `${path}.type`,
      `"${SITE_HANDLER_TYPE}" is a handler the site writes, which ${IN_CODE}`,
    )
  else if (type && !types.handlers.has(type))
    r.problem(`${path}.type`, unknownType('handler', type, types.handlers.keys()))
  const on = r.str(t, 'on', path) ?? 'submit'
  if (on !== 'submit' && on !== 'approve') r.problem(`${path}.on`, "expected 'submit' or 'approve'")
  const settings = t.settings === undefined ? {} : r.table(t.settings, `${path}.settings`)
  return {
    key: r.str(t, 'key', path),
    type: type as FormHandlerType,
    name: r.str(t, 'name', path, true) ?? '',
    on: on as FormHandlerTrigger,
    settings: (settings ?? {}) as Record<string, unknown>,
  }
}

export function parseForm(
  file: string,
  source: string,
  types: FormTypes = BUILT_IN_FORM_TYPES,
  /** Read as a TypeScript form's tables are, which may name the site's code (story 503). */
  code = false,
): ParseResult<SchemaForm> {
  const r = new Reader(file)
  const root = toml(source, r)
  if (!root) return { value: undefined, problems: r.problems }
  return formFromTable(r, root, types, code)
}

/** A form from its tables, as its TOML gives them or its TypeScript is read into (story 503). */
export function formFromTable(
  r: Reader,
  root: Toml,
  types: FormTypes = BUILT_IN_FORM_TYPES,
  code = true,
): ParseResult<SchemaForm> {
  // `[[workflow]]` is what a form's handlers were written as before story 511.
  r.unknown(root, ['form', 'page', 'handler', 'workflow'], '')
  if (root.handler !== undefined && root.workflow !== undefined)
    r.problem('workflow', 'write the handlers as [[handler]] only, not [[workflow]] as well')
  const [handlerKey, handlerTables] =
    root.workflow !== undefined && root.handler === undefined
      ? ['workflow', root.workflow]
      : ['handler', root.handler]
  const t = r.table(root.form, 'form')
  if (!t) {
    r.problem('form', 'a [form] table is required')
    return { value: undefined, problems: r.problems }
  }
  const path = 'form'
  r.unknown(t, [...FORM_KEYS, 'validator'], path)
  if (t.validator !== undefined && !code) r.problem(`${path}.validator`, `a validator ${IN_CODE}`)
  const validator = r.str(t, 'validator', path)
  const value: SchemaForm = {
    key: r.str(t, 'key', path),
    alias: r.str(t, 'alias', path, true) ?? '',
    name: r.str(t, 'name', path, true) ?? '',
    notes: r.str(t, 'notes', path),
    // Entries are kept unless a form opts out: a form that quietly discarded
    // what people typed would be the worst possible default.
    storeEntries: r.bool(t, 'store-entries', path, true),
    requiresApproval: r.bool(t, 'requires-approval', path, false),
    ...(t['step-pages'] !== undefined ? { stepPages: r.bool(t, 'step-pages', path, false) } : {}),
    submitLabel: r.str(t, 'submit-label', path),
    nextLabel: r.str(t, 'next-label', path),
    previousLabel: r.str(t, 'previous-label', path),
    messageOnSubmit: r.str(t, 'message-on-submit', path),
    redirectTo: r.str(t, 'redirect-to', path),
    theme: r.str(t, 'theme', path),
    honeypot: r.bool(t, 'honeypot', path, true),
    minimumSubmitSeconds: r.num(t, 'minimum-submit-seconds', path),
    maxEntries: r.num(t, 'max-entries', path),
    since: r.str(t, 'since', path),
    pages: r.tables(root.page, 'page').map((p, i) => page(r, p, `page[${i}]`, types)),
    handlers: r
      .tables(handlerTables, handlerKey)
      .map((w, i) => handler(r, w, `${handlerKey}[${i}]`, types, code)),
    ...(validator !== undefined ? { validator } : {}),
  }
  return { value: r.problems.length === 0 ? value : undefined, problems: r.problems }
}
