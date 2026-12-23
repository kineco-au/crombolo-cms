/** A form's file's fields as the properties of a form's type (story 751). */
import {
  allFormFields,
  type FormFieldSettings,
  isBuiltInFieldType,
  type SchemaForm,
  type SchemaFormField,
} from '@crombolo/core'
import type { SchemaContentType, SchemaDataType, SchemaProperty } from '@crombolo/schema'
import { whenAll } from './conditions.ts'
import { FormLeft } from './left.ts'

/** A number a visitor may give with decimals, which no built-in data type takes. */
export const DECIMAL: SchemaDataType = {
  alias: 'decimalNumber',
  name: 'Decimal number',
  editor: 'Umbraco.Decimal',
  editorUi: 'Umb.PropertyEditorUi.Decimal',
  config: {},
}

const DATA_TYPES: Readonly<Record<string, string>> = {
  shortAnswer: 'textstring',
  longAnswer: 'textarea',
  email: 'email',
  number: DECIMAL.alias,
  date: 'datePicker',
  checkbox: 'trueFalse',
  dropdown: 'dropdown',
  singleChoice: 'radiobox',
  multipleChoice: 'checkboxList',
  fileUpload: 'upload',
  dataConsent: 'trueFalse',
  hidden: 'textstring',
}

export const isWords = (field: SchemaFormField): boolean =>
  field.type === 'titleAndDescription' || field.type === 'richText'

/** The fields that are answered, in the order a visitor meets them. */
export const answered = (form: SchemaForm): SchemaFormField[] =>
  allFormFields(form).filter((field) => !isWords(field))

/** A date's limit, which a form's file holds as a year. */
function dateLimit(field: SchemaFormField, limit: 'min' | 'max'): string | undefined {
  const value = field[limit]
  if (value === undefined) return undefined
  if (Number.isInteger(value) && value >= 1000 && value <= 9999)
    return `${value}-${limit === 'min' ? '01-01' : '12-31'}`
  throw new FormLeft(
    `"${field.alias}" is a date with ${limit} ${value}, which is no year`,
    `the date itself on the type, as \`${limit}: '2026-12-31'\``,
  )
}

function settingsOf(field: SchemaFormField): FormFieldSettings {
  const date = field.type === 'date'
  const settings: FormFieldSettings = {
    autocomplete: field.autocomplete,
    choices: field.values.length > 0 ? field.values : undefined,
    source: field.source,
    min: date ? dateLimit(field, 'min') : field.min,
    max: date ? dateLimit(field, 'max') : field.max,
    maxlength: field.maxlength,
    accept: field.accept.length > 0 ? field.accept : undefined,
    maxSizeKb: field.maxSizeKb,
    multiple: field.multiple || undefined,
  }
  return Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value !== undefined),
  ) as FormFieldSettings
}

/** The type a form's file becomes, under the alias it is given. */
export function formTypeOf(form: SchemaForm, alias: string): SchemaContentType {
  const fields = answered(form)
  const properties = form.pages.flatMap((page) =>
    page.groups.flatMap((group) =>
      group.fields
        .filter((field) => !isWords(field))
        .map((field): SchemaProperty => {
          if (!isBuiltInFieldType(field.type)) throw extensionsField(field)
          const when = whenAll([page.condition, group.condition, field.condition], fields)
          const formField = { ...settingsOf(field), ...when }
          return {
            alias: field.alias,
            name: field.caption || field.alias,
            ...(field.helpText ? { description: field.helpText } : {}),
            type: DATA_TYPES[field.type] as string,
            mandatory: field.mandatory,
            ...(field.mandatoryMessage ? { mandatoryMessage: field.mandatoryMessage } : {}),
            ...(field.pattern ? { regex: field.pattern } : {}),
            ...(field.patternMessage ? { regexMessage: field.patternMessage } : {}),
            variesByCulture: false,
            variesBySegment: false,
            labelOnTop: false,
            ...(field.sensitive ? { sensitive: true } : {}),
            ...(Object.keys(formField).length > 0 ? { formField } : {}),
          }
        }),
    ),
  )
  return {
    alias,
    name: form.name,
    ...(form.notes ? { notes: form.notes } : {}),
    icon: 'icon-document',
    ...(form.since ? { since: form.since } : {}),
    allowAtRoot: false,
    isElement: false,
    allowInLibrary: false,
    variesByCulture: false,
    variesBySegment: false,
    compositions: [],
    allowChildren: [],
    cleanup: { prevent: false },
    properties,
    tabs: [],
    formType: {
      ...(form.minimumSubmitSeconds ? { minimumSubmitSeconds: form.minimumSubmitSeconds } : {}),
      ...(form.maxEntries === undefined ? {} : { maxEntries: form.maxEntries }),
      ...(form.requiresApproval ? { requiresApproval: true as const } : {}),
    },
  }
}

/**
 * Where story 750's new declaration of an extension's field will be asked for: until then a form
 * with one is left.
 */
export const extensionsField = (field: SchemaFormField): FormLeft =>
  new FormLeft(
    `"${field.alias}" is a field of the kind "${field.type}", which an extension adds`,
    "the field over the extension's new data type, once a release of the extension has one",
  )

/** The same for an extension's handler. */
export const extensionsHandler = (name: string, type: string): FormLeft =>
  new FormLeft(
    `its handler "${name}" is of the kind "${type}", which an extension adds`,
    "a call of the extension's new function in the form's action, once a release of the extension has one",
  )
