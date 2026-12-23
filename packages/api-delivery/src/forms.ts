/**
 * A form as data, for an app that draws it itself (stories 056, 748): what a visitor
 * sees and answers, and what a submission must carry. Never its action or workflows, its
 * notes or its storage rules, which are the site's business and can hold
 * addresses and secrets. docs/delivery-api.md, "Forms".
 */
import {
  type AskedField,
  allFormFields,
  choiceOptions,
  FORM_HONEYPOT_FIELD,
  FORM_LIBRARY_FIELD,
  FORM_PAGE_FIELD,
  FORM_RENDERED_FIELD,
  FORM_TOKEN_FIELD,
  type FormTypes,
  formFieldType,
  type PickedForm,
  type SchemaForm,
  type SchemaFormField,
  type SiteForm,
} from '@crombolo/core'

export interface ApiFormContext {
  types: FormTypes
  /** Where a submission is posted: absolute, since an app is somewhere else. */
  action: string
  /** Signed for this form and `renderedAt`, as a rendered form's is. */
  token: string
  renderedAt: number
  /** The address of the page `redirectTo` names, if it has one. */
  redirectUrl: string | undefined
}

/** A form picker's value when it is not expanded: enough to fetch the rest. */
export const apiFormReference = (form: PickedForm) => ({
  id: form.key ?? form.alias,
  alias: form.alias,
  name: form.name,
})

const defined = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined))

function apiField(field: SchemaFormField): Record<string, unknown> {
  return defined({
    key: field.key,
    alias: field.alias,
    type: field.type,
    caption: field.caption,
    helpText: field.helpText,
    mandatory: field.mandatory,
    mandatoryMessage: field.mandatoryMessage,
    pattern: field.pattern,
    patternMessage: field.patternMessage,
    cssClass: field.cssClass,
    autocomplete: field.autocomplete,
    // A source's choices already resolved; the stored list otherwise.
    options: field.source || field.values.length > 0 ? choiceOptions(field) : undefined,
    placeholder: field.placeholder,
    defaultValue: field.defaultValue,
    content: field.content,
    maxlength: field.maxlength,
    rows: field.rows,
    min: field.min,
    max: field.max,
    step: field.step,
    accept: field.accept.length > 0 ? field.accept : undefined,
    maxSizeKb: field.maxSizeKb,
    multiple: field.multiple,
    settings: field.settings,
    condition: field.condition,
  })
}

/** The form an app draws and submits. Pure. */
export function apiForm(form: SchemaForm, context: ApiFormContext): Record<string, unknown> {
  const used = new Set(allFormFields(form).map((field) => field.type))
  const types: Record<string, unknown> = {}
  for (const type of used) {
    const info = formFieldType(type, context.types)
    if (!info) continue
    types[type] = defined({
      label: info.label,
      stores: info.stores,
      choices: info.choices,
      presentational: info.presentational,
      // A bundle's type says what it is and what it takes, so an app can recognise one it does not know.
      bundle: info.bundle,
      settings: info.declared.length > 0 ? info.declared : undefined,
    })
  }
  return defined({
    ...apiFormReference(form),
    stepPages: form.stepPages ?? false,
    // A Library form's own words (story 239); its recipients stay on the server.
    heading: form.library?.heading,
    introduction: form.library?.introduction,
    submitLabel: form.submitLabel,
    nextLabel: form.nextLabel,
    previousLabel: form.previousLabel,
    messageOnSubmit: form.messageOnSubmit,
    redirectTo: context.redirectUrl,
    pages: form.pages.map((page) =>
      defined({
        caption: page.caption,
        condition: page.condition,
        groups: page.groups.map((group) =>
          defined({
            caption: group.caption,
            columns: group.columns,
            condition: group.condition,
            fields: group.fields.map(apiField),
          }),
        ),
      }),
    ),
    types,
    submit: {
      action: context.action,
      method: 'POST',
      // Post these with the answers, as multipart or URL-encoded form data.
      fields: defined({
        [FORM_TOKEN_FIELD]: context.token,
        [FORM_RENDERED_FIELD]: String(context.renderedAt),
        [FORM_LIBRARY_FIELD]: form.library?.key,
      }),
      // Sent empty: a bot fills it. Absent when the form has no honeypot.
      honeypot: form.honeypot ? FORM_HONEYPOT_FIELD : undefined,
      // Set to a page's index to check that page alone, for a stepped form.
      page: FORM_PAGE_FIELD,
    },
  })
}

// ------------------------------------------------------------------ a component's

/** One form as a request may be given it: what a picker holds, and the whole of it. */
export interface NamedForm {
  reference: ReturnType<typeof apiFormReference>
  whole(): Promise<Record<string, unknown>>
}

function askedField(field: AskedField): Record<string, unknown> {
  const { extension } = field
  return defined({
    alias: field.alias,
    input: field.input,
    // An extension's (story 750): the app draws an input of its own, and the check is the extension's.
    extension: extension && {
      name: extension.name,
      stores: field.kind,
      settings: extension.settings ?? {},
    },
    caption: field.caption,
    help: field.help,
    mandatory: field.mandatory,
    mandatoryMessage: field.mandatoryMessage,
    regex: field.regex,
    regexMessage: field.regexMessage,
    autocomplete: field.autocomplete,
    choices: field.choices,
    multiple: field.multiple,
    maxlength: field.maxlength,
    min: field.min,
    max: field.max,
    step: field.step,
    whole: field.whole,
    time: field.time,
    accept: field.accept,
    maxSizeKb: field.maxSizeKb,
    condition: field.condition,
  })
}

/**
 * A form made by `defineForm` (story 748), its fields in the words and with the choices of the
 * request's language, and how it is checked and sent. Pure.
 */
export function apiSiteForm(
  form: SiteForm,
  fields: readonly AskedField[],
  submit: { action: string; fields: Record<string, string>; check: string },
): Record<string, unknown> {
  return {
    ...apiFormReference(form),
    fields: fields.map(askedField),
    submit: {
      action: submit.action,
      method: 'POST',
      // Post these with the answers, as multipart or URL-encoded form data.
      fields: submit.fields,
      // Sent empty: a bot fills it.
      honeypot: FORM_HONEYPOT_FIELD,
      // Posted once for each field to check, by name: nothing is sent.
      check: submit.check,
    },
  }
}
