/** What a form's entries are asked for by, and their export. `docs/forms.md`, "Entries". */
import type { FormEntry, FormEntryState } from '@crombolo/data'
import { type EntryField, type EntryForm, heldBack } from './entry-forms.ts'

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
