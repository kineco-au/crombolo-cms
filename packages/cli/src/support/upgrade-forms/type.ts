/** A form's file's fields as the properties of a form's type (story 751). */
import type { FormFieldSettings } from '@crombolo/core'
import {
  EXTENSION_FIELD_TYPE,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaProperty,
} from '@crombolo/schema'
import { whenAll } from './conditions.ts'
import { offeredFor } from './extensions.ts'
import { allFormFields, type SchemaForm, type SchemaFormField } from './form-file.ts'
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
  const offered = offeredFor(field)
  const given = Object.keys(field.settings ?? {}).length > 0 ? { settings: field.settings } : {}
  const settings: FormFieldSettings = {
    ...(offered ? { extension: { name: offered.name, ...given } } : {}),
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
          const when = whenAll([page.condition, group.condition, field.condition], fields)
          const formField = { ...settingsOf(field), ...when }
          return {
            alias: field.alias,
            name: field.caption || field.alias,
            ...(field.helpText ? { description: field.helpText } : {}),
            type: offeredFor(field) ? EXTENSION_FIELD_TYPE : (DATA_TYPES[field.type] as string),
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
