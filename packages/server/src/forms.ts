/**
 * What the backoffice reads about forms. `docs/forms.md`.
 *
 * Non-contract, under the plugin path, because there is no form operation in
 * the vendored OpenAPI document — Umbraco Forms ships its own API and its own
 * client, and neither is here.
 *
 * Definitions come from the loaded schema rather than the database: the files
 * are the truth, and reading them here means the picker cannot disagree with
 * what a render would use.
 */

import type { FormTypes } from '@crombolo/core'
import type { FormEntry, FormEntryState } from '@crombolo/data'
import { allFormFields, type SchemaForm, storingFormFields } from '@crombolo/schema'
import { type EntryField, type EntryForm, heldBack } from './entry-forms.ts'

/** A form as the picker and the tree list it. */
export interface FormSummary {
  key: string
  alias: string
  name: string
  /** How many fields collect something, which is the useful size of a form. */
  fieldCount: number
  pageCount: number
  storeEntries: boolean
  requiresApproval: boolean
  handlerCount: number
}

export function formSummary(form: SchemaForm, types?: FormTypes): FormSummary {
  return {
    // A form with no key in its file still has to be addressable, and its alias
    // is unique within the set, so it stands in until a key is written.
    key: form.key ?? form.alias,
    alias: form.alias,
    name: form.name,
    fieldCount: storingFormFields(form, types).length,
    pageCount: form.pages.length,
    storeEntries: form.storeEntries,
    requiresApproval: form.requiresApproval,
    handlerCount: form.handlers.length,
  }
}

/** The full definition, for the designer and for an entries view's columns. */
export function formDetail(form: SchemaForm): Record<string, unknown> {
  return {
    ...formSummary(form),
    notes: form.notes ?? null,
    theme: form.theme ?? null,
    submitLabel: form.submitLabel ?? null,
    messageOnSubmit: form.messageOnSubmit ?? null,
    redirectTo: form.redirectTo ?? null,
    honeypot: form.honeypot,
    maxEntries: form.maxEntries ?? null,
    fields: allFormFields(form).map((field) => ({
      alias: field.alias,
      type: field.type,
      caption: field.caption,
      mandatory: field.mandatory,
      sensitive: field.sensitive,
      values: field.values,
      source: field.source ?? null,
    })),
    handlers: form.handlers.map((handler) => ({
      type: handler.type,
      name: handler.name,
      on: handler.on,
    })),
  }
}

/** Which forms a site has, by key, so an entry can be matched to its definition. */
export function formsByKey(forms: readonly SchemaForm[]): Map<string, SchemaForm> {
  const out = new Map<string, SchemaForm>()
  for (const form of forms) out.set(form.key ?? form.alias, form)
  return out
}

/**
 * The fields whose answers anyone who reads entries may see, lower-cased: those the form has now
 * and does not mark sensitive. None of a form that is gone: nothing says any longer which were.
 */
export function openFields(form: SchemaForm | undefined): Set<string> {
  const fields = form ? allFormFields(form) : []
  const sensitive = new Set(fields.filter((f) => f.sensitive).map((f) => f.alias.toLowerCase()))
  return new Set(fields.map((f) => f.alias.toLowerCase()).filter((alias) => !sensitive.has(alias)))
}

/** The states the entries view may filter by, validated off the query string. */
export function parseEntryState(value: string | null): FormEntryState | undefined {
  return value === 'submitted' || value === 'approved' || value === 'rejected' ? value : undefined
}

// ------------------------------------------------------------------ export

/** A CSV cell: quoted when it has to be, and never able to start a formula. */
function csvCell(value: string): string {
  // A leading =, +, - or @ makes a spreadsheet treat the cell as a formula, so
  // an exported answer could run when somebody opens the file.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export type EntriesCsvResult =
  | { ok: true; csv: string; fileName: string }
  | { ok: false; reason: string }

/**
 * A form's entries as CSV, one row per entry and a column per field.
 *
 * An answer its reader may not see makes the whole export refuse rather than exporting
 * blanks: a file that looks complete and quietly is not is worse than an error, because
 * somebody will act on it. The permission, not the column, is the thing to fix.
 */
export function entriesCsv(
  form: EntryForm,
  fields: readonly EntryField[],
  entries: readonly Pick<FormEntry, 'createDate' | 'state' | 'spam' | 'values'>[],
  options: { includeSensitive: boolean },
): EntriesCsvResult {
  const answer = (entry: Pick<FormEntry, 'values'>, field: EntryField) =>
    entry.values.find((value) => value.fieldAlias === field.alias)
  const sensitive = options.includeSensitive
    ? []
    : fields.filter(
        (field) =>
          field.sensitive ||
          entries.some((entry) => {
            const value = answer(entry, field)
            return value !== undefined && heldBack(form, value)
          }),
      )
  if (sensitive.length > 0)
    return {
      ok: false,
      reason: `This form has sensitive fields (${sensitive
        .map((field) => field.label)
        .join(', ')}), so exporting it needs sensitive-data access.`,
    }

  const header = ['Submitted', 'State', 'Spam', ...fields.map((field) => field.label)]
  const rows = entries.map((entry) => [
    entry.createDate.toISOString(),
    entry.state,
    String(entry.spam),
    ...fields.map((field) => {
      const value = answer(entry, field)
      return (value?.labels ?? value?.values ?? []).join('; ')
    }),
  ])
  return {
    ok: true,
    // CRLF, which is what the format says and what Excel wants.
    csv: [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n'),
    fileName: `${form.alias.replace(/[^\w-]+/g, '-')}-entries.csv`,
  }
}
