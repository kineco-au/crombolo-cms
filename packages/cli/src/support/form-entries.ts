/**
 * What the form entries commands share (story 243): the site's entry routes, reached in this
 * process for this folder's site or over the remote protocol with `--profile`, as the person
 * signed in, since entries are personal data; and an entry as a line of text.
 */
import { writeFileSync } from 'node:fs'
import { CliError } from '../errors.ts'
import { withRefusals } from './approvals.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

/** The capability a site offers its form entries under. */
export const FORM_ENTRIES = 'form-entries'

/** The capability a site offers its entries read under whichever form they are of (story 744). */
export const FORM_ENTRY_READS = 'form-entry-reads'

/** An entry as the site's routes answer it. */
export interface ShownEntry {
  id: string
  formAlias: string
  formName?: string
  state: string
  culture: string | null
  /** Where it was sent from; only in one read in full. */
  sentFrom?: { kind: 'page' | 'library'; key: string; name: string | null } | null
  spam: boolean
  /** What was to happen once it was decided has failed; why, for someone who may review it. */
  failed?: { reason?: string }
  createDate: string
  values: Array<{
    fieldAlias: string
    /** What its form calls it. */
    label?: string
    values: string[]
    labels?: string[]
    redacted: boolean
  }>
}

/** Says a command goes, and what is in its place, where neither text nor JSON is read. */
export const sayDeprecated = (io: Io, use: string) =>
  io.warning(`This command is deprecated: use \`crombolo ${use}\`.`)

/** A page of entries, a line each, and how many there are beside it. */
export function entriesFound(
  io: Io,
  found: { total: number; items: ShownEntry[] },
  line = entryLine,
): void {
  for (const entry of found.items) io.say(line(entry))
  if (found.items.length === 0) io.say('  No entries.')
  else if (found.total > found.items.length)
    io.say(`  ${found.items.length} of ${found.total}; --skip and --take for the rest`)
}

/** Writes a form's entries as the site's CSV, and says how many. */
export async function writeEntriesCsv(
  io: Io,
  site: WorkSite,
  form: string,
  query: URLSearchParams,
  file: string,
): Promise<number> {
  const path = `form-entries/${encodeURIComponent(form)}/csv?${query}`
  const response = await site.call('GET', path)
  if (!response.ok) await site.json('GET', path)
  const text = await response.text()
  try {
    writeFileSync(file, text)
  } catch (error) {
    throw new CliError('io', `${file} could not be written: ${String(error)}`)
  }
  const rows = Math.max(0, text.split('\r\n').length - 1)
  io.say(`  ${rows} entries written to ${file}`)
  return rows
}

/** Refuses a site whose release reads entries by a form's file alone. */
export function needEntryReads(site: WorkSite): void {
  if (site.offers(FORM_ENTRY_READS)) return
  throw new CliError(
    'refused',
    'This site needs a newer crombolo to read its entries with this command.',
    { hint: `${site.site} has to be upgraded first.` },
  )
}

/** An entry as one line: when, its state, and what each field holds. */
export function entryLine(entry: ShownEntry): string {
  const held = entry.values
    .map((v) => `${v.fieldAlias}=${v.redacted ? '(hidden)' : (v.labels ?? v.values).join('; ')}`)
    .join('  ')
  return `  ${entry.id}  ${entry.createDate.slice(0, 16).replace('T', ' ')}  ${stateWords(entry)}  ${held}`
}

/** An entry's state, and what else its list says of it. */
export const stateWords = (entry: Pick<ShownEntry, 'state' | 'spam' | 'failed'>): string =>
  `${entry.state}${entry.failed ? ' (failed)' : ''}${entry.spam ? ' (spam)' : ''}`

/** Opens the site's entry routes as the person signed in, runs `work`, and closes it. */
export async function onFormEntries<T extends object>(
  io: Io,
  flags: { profile?: string; env?: string },
  work: (site: WorkSite) => Promise<T>,
): Promise<T & { where: string }> {
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags, { needsPerson: 'Form entries are read and deleted as you.' })
  try {
    if (!site.offers(FORM_ENTRIES))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to read form entries from the command line.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const where = site.where()
    io.say(`  ${where}`)
    return { where, ...(await work(withRefusals(site))) }
  } finally {
    await site.close()
  }
}

/** The capability a site offers approving and rejecting entries under (story 542). */
export const FORM_ENTRY_DECISIONS = 'form-entry-decisions'

/** What approving or rejecting entries answers. */
export interface Decided {
  decided: Array<{ id: string; state: string }>
  missing: string[]
}

/** Approves or rejects the entries `flags.id` names, saying each, and refusing when none was. */
export async function decideEntries(
  io: Io,
  flags: { profile?: string; env?: string; id: string[] },
  state: 'approved' | 'rejected',
): Promise<Decided & { where: string }> {
  return onFormEntries(io, flags, async (site) => {
    if (!site.offers(FORM_ENTRY_DECISIONS))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to approve or reject form entries from the command line.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const done = await site.json<Decided>('POST', 'form-entries/state', { ids: flags.id, state })
    for (const entry of done.decided) io.say(`  ${entry.id}  ${entry.state}`)
    if (done.missing.length > 0 && done.decided.length === 0)
      throw new CliError('not_found', `There is no entry ${done.missing.join(', ')}.`)
    for (const id of done.missing) io.say(`  ${id}  not found`)
    return done
  })
}

/** The capability a site offers trying what failed again under (story 745). */
const FORM_ENTRY_RETRIES = 'form-entry-retries'

/** Refuses a site whose release runs nothing of an entry's type once it is decided. */
export function needEntryRetries(site: WorkSite): void {
  if (site.offers(FORM_ENTRY_RETRIES)) return
  throw new CliError(
    'refused',
    'This site needs a newer crombolo to try an entry again from the command line.',
    { hint: `${site.site} has to be upgraded first.` },
  )
}
