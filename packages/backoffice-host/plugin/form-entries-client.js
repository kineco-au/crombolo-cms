/**
 * Form entries in Approvals (story 542): the server's `<backoffice>/crombolo/api/form-entries`,
 * this site's own, and on the live side (story 547) `…/api/live/form-entries`, the live site's,
 * read and decided there through this site. Each call names its side; this site's by default.
 */
import { apiUrl, base as backOffice, callerAt } from './api.js'
import { downloadFile } from './download.js'
import { inboxHref } from './inbox-model.js'
import { problemOf } from './live-reads.js'

/** @typedef {'here' | 'live'} Side */

/** @param {Side} side */
const base = (side) => apiUrl(side === 'live' ? 'live/form-entries' : 'form-entries')

const address = (side, path, query = {}) => {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== '' && value !== false) params.set(name, String(value))
  const suffix = params.toString()
  return `${base(side)}${path}${suffix ? `?${suffix}` : ''}`
}

/**
 * An answer that wasn't one: its words, and on the live side what it means for the section
 * (`problem`, a `LiveProblem`).
 */
export class EntriesUnavailable extends Error {
  constructor(message, problem) {
    super(message)
    this.problem = problem
  }
}

const call = async (side, path, query, init) => {
  try {
    return await callerAt(() => address(side, path, query), {
      otherwise: 'Form entries could not be read.',
    })('', init)
  } catch (error) {
    const { status, body } = error
    if (status === undefined) throw error
    const problem = side === 'live' ? problemOf(status, body) : undefined
    const words = status === 403 ? 'You do not have permission for that.' : error.message
    throw Object.assign(new EntriesUnavailable(words, problem), { status, body })
  }
}

/** The forms with their counts, and what the person may do. */
export const entriesOverview = (side = 'here') => call(side, '', {})

/** Approves, rejects or reopens an entry. */
export const setEntryState = (id, state, side = 'here') =>
  call(
    side,
    `/entries/${encodeURIComponent(id)}/state`,
    {},
    {
      method: 'POST',
      body: { state },
    },
  )

/** Tries again what failed once an entry was decided (story 745). */
export const retryEntry = (id, side = 'here') =>
  call(side, `/entries/${encodeURIComponent(id)}/retry`, {}, { method: 'POST' })

export const deleteEntry = (id, side = 'here') =>
  call(side, `/entries/${encodeURIComponent(id)}`, {}, { method: 'DELETE' })

/** A file sent with an entry, read through the site that holds it. */
export const entryFileUrl = (id, src, side = 'here') =>
  address(side, `/entries/${encodeURIComponent(id)}/file`, { src })

/** Downloads a form's entries as CSV. */
export const downloadEntriesCsv = (key, side = 'here') =>
  downloadFile(address(side, `/forms/${encodeURIComponent(key)}/csv`), 'entries.csv')

/** Entries of every form, or one, as the Inbox lists them (story 632). */
export const heldEntries = (query = {}, side = 'here') => call(side, '/entries', query)

/** One entry in full. */
export const entryInFull = (id, side = 'here') => call(side, `/entries/${encodeURIComponent(id)}`)

/** The Inbox at one form's entries. `root` stands in for the back office's own address. */
export const formEntriesHref = (form, side = 'here', root = backOffice()) =>
  inboxHref({ kind: 'entry', show: 'everything', form }, side, root)
