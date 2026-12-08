/**
 * What the form entries commands share (story 243): the site's entry routes, reached in this
 * process for this folder's site or over the remote protocol with `--profile`, as the person
 * signed in, since entries are personal data; and an entry as a line of text.
 */
import { CliError } from '../errors.ts'
import { withRefusals } from './approvals.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'

/** The capability a site offers its form entries under. */
export const FORM_ENTRIES = 'form-entries'

/** An entry as the site's routes answer it. */
export interface ShownEntry {
  id: string
  formAlias: string
  state: string
  culture: string | null
  spam: boolean
  createDate: string
  values: Array<{ fieldAlias: string; values: string[]; labels?: string[]; redacted: boolean }>
}

/** An entry as one line: when, its state, and what each field holds. */
export function entryLine(entry: ShownEntry): string {
  const held = entry.values
    .map((v) => `${v.fieldAlias}=${v.redacted ? '(hidden)' : (v.labels ?? v.values).join('; ')}`)
    .join('  ')
  return `  ${entry.id}  ${entry.createDate.slice(0, 16).replace('T', ' ')}  ${entry.state}${entry.spam ? ' (spam)' : ''}  ${held}`
}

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
