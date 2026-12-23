/**
 * A form as data, for an app that draws it itself (story 748): what a visitor
 * sees and answers, and what a submission must carry. Never its action or
 * its notes, which are the site's business. docs/delivery-api.md, "Forms".
 */
import {
  type AskedField,
  FORM_HONEYPOT_FIELD,
  type PickedForm,
  type SiteForm,
} from '@crombolo/core'

/** A form picker's value when it is not expanded: enough to fetch the rest. */
export const apiFormReference = (form: PickedForm) => ({
  id: form.key ?? form.alias,
  alias: form.alias,
  name: form.name,
})

const defined = (record: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined))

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
 * A form as an app is given it, its fields in the words and with the choices of the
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
