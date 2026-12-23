/**
 * A form as its file, `<alias>.form.ts`, said it until 0.109.0 (story 503): the model the
 * conversion reads one into. Nothing else knows it.
 */
import {
  bareDictionaryWord,
  type ChoiceSource,
  dictionaryWord,
  type FormSettingValue,
} from '@crombolo/core'

/** A field type's name: one of `FIELD_TYPES`, or one a bundle added. */
export type FormFieldType = string

const FIELD_TYPES = [
  'shortAnswer',
  'longAnswer',
  'email',
  'number',
  'date',
  'checkbox',
  'dropdown',
  'singleChoice',
  'multipleChoice',
  'fileUpload',
  'dataConsent',
  'titleAndDescription',
  'richText',
  'hidden',
]

export type FormConditionOperator =
  | 'is'
  | 'isNot'
  | 'contains'
  | 'doesNotContain'
  | 'startsWith'
  | 'endsWith'
  | 'greaterThan'
  | 'lessThan'
  | 'isEmpty'
  | 'isNotEmpty'

export const FORM_CONDITION_OPERATORS: readonly FormConditionOperator[] = [
  'is',
  'isNot',
  'contains',
  'doesNotContain',
  'startsWith',
  'endsWith',
  'greaterThan',
  'lessThan',
  'isEmpty',
  'isNotEmpty',
]

/** The two operators that take no value, because the value is the emptiness. */
export const VALUELESS_OPERATORS: readonly FormConditionOperator[] = ['isEmpty', 'isNotEmpty']

export interface FormConditionRule {
  /** Another field's alias, which must appear before this one. */
  field: string
  operator: FormConditionOperator
  value?: string
}

export interface FormCondition {
  action: 'show' | 'hide'
  match: 'all' | 'any'
  rules: FormConditionRule[]
}

export interface SchemaFormField {
  key?: string
  alias: string
  type: FormFieldType
  /** A bundle type's own settings, as it declares them; never set on a built-in type. */
  settings?: Record<string, FormSettingValue>
  caption: string
  helpText?: string
  mandatory: boolean
  mandatoryMessage?: string
  /** A regular expression the value must match, and what to say when it does not. */
  pattern?: string
  patternMessage?: string
  /** Hidden from anyone without the sensitive-data permission, in the API and in exports. */
  sensitive: boolean
  cssClass?: string
  autocomplete?: string
  /** A choice list, for the types that take one. */
  values: string[]
  /** Where the choice list comes from instead, kept once rather than in every form. */
  source?: ChoiceSource
  placeholder?: string
  defaultValue?: string
  content?: string
  maxlength?: number
  rows?: number
  min?: number
  max?: number
  step?: number
  accept: string[]
  maxSizeKb?: number
  multiple?: boolean
  condition?: FormCondition
}

/**
 * The field types whose default value is words a visitor reads in the box, and so
 * may name a dictionary item. Any other type's default is a value it compares.
 */
const WORDY_DEFAULT_TYPES: readonly string[] = ['shortAnswer', 'longAnswer']

/** Each word a form shows a visitor, passed through `word`. */
function mapFormWords(form: SchemaForm, word: (text: string) => string): SchemaForm {
  const text = (value: string | undefined) => (value === undefined ? undefined : word(value))
  const given = <T extends object>(record: T) =>
    Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as T
  return {
    ...form,
    ...given({
      submitLabel: text(form.submitLabel),
      nextLabel: text(form.nextLabel),
      previousLabel: text(form.previousLabel),
      messageOnSubmit: text(form.messageOnSubmit),
    }),
    pages: form.pages.map((page) => ({
      ...page,
      ...given({ caption: text(page.caption) }),
      groups: page.groups.map((group) => ({
        ...group,
        ...given({ caption: text(group.caption) }),
        fields: group.fields.map((field) => ({
          ...field,
          caption: word(field.caption),
          ...given({
            helpText: text(field.helpText),
            placeholder: text(field.placeholder),
            content: text(field.content),
            mandatoryMessage: text(field.mandatoryMessage),
            patternMessage: text(field.patternMessage),
            defaultValue: WORDY_DEFAULT_TYPES.includes(field.type)
              ? text(field.defaultValue)
              : field.defaultValue,
          }),
        })),
      })),
    })),
  }
}

/**
 * The form with its words as `word` gives them, from the dictionary (story 293).
 * The same form when none changes.
 */
function withFormWords(form: SchemaForm, word: (text: string) => string): SchemaForm {
  let changed = false
  const next = mapFormWords(form, (text) => {
    const out = word(text)
    if (out !== text) changed = true
    return out
  })
  return changed ? next : form
}

/** The form with each `#key` that names an item written `{#key}`; the same form when none does. */
export function withBracedFormWords(
  form: SchemaForm,
  isItem: (name: string) => boolean,
): SchemaForm {
  return withFormWords(form, (text) => {
    const bare = bareDictionaryWord(text)
    return bare && isItem(bare) ? dictionaryWord(bare) : text
  })
}

export interface SchemaFormGroup {
  caption?: string
  /** A simple column count; the renderer lays the fields out across it. */
  columns: number
  fields: SchemaFormField[]
  condition?: FormCondition
}

export interface SchemaFormPage {
  caption?: string
  groups: SchemaFormGroup[]
  condition?: FormCondition
}

/** A handler type's name: a built-in one, or one a bundle added. */
export type FormHandlerType = string

/** The type of a handler the site writes in `handlers/` (story 503); no bundle may take it. */
export const SITE_HANDLER_TYPE = 'site'

export const isBuiltInFieldType = (type: string): boolean => FIELD_TYPES.includes(type)

export const isBuiltInHandlerType = (type: string): boolean => Object.hasOwn(HANDLER_SETTINGS, type)

/** The settings of each built-in handler type, by the key its tables have. */
export const HANDLER_SETTINGS: Readonly<Record<string, readonly string[]>> = {
  sendEmail: [
    'to',
    'subject',
    'cc',
    'bcc',
    'reply-to',
    'from',
    'body',
    'template',
    'attach-uploads',
    'include-sensitive',
  ],
  saveAsContent: ['content-type', 'parent', 'publish', 'name-field', 'map'],
  sendToUrl: ['url', 'method', 'headers', 'include-standard-fields'],
}

/** The state transition a handler runs on. */
export type FormHandlerTrigger = 'submit' | 'approve'

export interface SchemaFormHandler {
  key?: string
  type: FormHandlerType
  name: string
  on: FormHandlerTrigger
  settings: Record<string, unknown>
  /** A site handler's code: its file under `handlers/` and its export, `crm.ts#tellCrm`. */
  run?: string
}

export interface SchemaForm {
  key?: string
  alias: string
  name: string
  notes?: string
  /** Whether a submission is kept. Off makes the form fire handlers and store nothing. */
  storeEntries: boolean
  /** Entries wait as `submitted` until someone approves them. */
  requiresApproval: boolean
  /**
   * Shows one page at a time in the browser, checking each on the server before
   * the next. Without JavaScript every page shows at once, as when it is off.
   */
  stepPages?: boolean
  submitLabel?: string
  nextLabel?: string
  previousLabel?: string
  /** Shown in place of the form after a submission, when there is no redirect. */
  messageOnSubmit?: string
  /** A document key to send the visitor to instead of showing a message. */
  redirectTo?: string
  /** A theme directory under `components/Forms/`. */
  theme?: string
  /** A field real visitors never fill; a filled one is marked as spam. */
  honeypot: boolean
  /** A submission faster than this is marked as spam. */
  minimumSubmitSeconds?: number
  /** Refused once this many entries exist, for a form with a hard cap. */
  maxEntries?: number
  since?: string
  pages: SchemaFormPage[]
  handlers: SchemaFormHandler[]
  /** The site's check across the answers, as a handler's code is named (story 503). */
  validator?: string
}

/** Every field in a form, in the order a visitor meets them. */
export function allFormFields(form: SchemaForm): SchemaFormField[] {
  return form.pages.flatMap((page) => page.groups.flatMap((group) => group.fields))
}

/** What identifies a form to its entries and its Library forms: its key, or its alias. */
export const formIdOf = (form: Pick<SchemaForm, 'key' | 'alias'>): string => form.key ?? form.alias

/** The addresses of a Library form's recipients: separated by commas, semicolons or new lines. */
export const recipientsIn = (text: string): string[] =>
  text
    .split(/[,;\n]/)
    .map((address) => address.trim())
    .filter(Boolean)
