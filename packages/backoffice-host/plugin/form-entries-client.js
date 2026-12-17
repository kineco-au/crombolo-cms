/**
 * Form entries in Approvals (story 542): the server's `<backoffice>/crombolo/api/form-entries`,
 * this site's own, and on the live side (story 547) `…/api/live/form-entries`, the live site's,
 * read and decided there through this site. Each call names its side; this site's by default.
 */
import { downloadFile } from './download.js'
import { inboxHref } from './inbox-model.js'
import { problemOf } from './live-reads.js'

/** @typedef {'here' | 'live'} Side */

const backOffice = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/** @param {Side} side */
const base = (side) => `${backOffice()}/crombolo/api/${side === 'live' ? 'live/' : ''}form-entries`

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
  const response = await fetch(address(side, path, query), {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    ...init,
  })
  const body = await response.json().catch(() => ({}))
  const problem = side === 'live' && !response.ok ? problemOf(response.status, body) : undefined
  if (response.status === 403)
    throw new EntriesUnavailable('You do not have permission for that.', problem)
  if (!response.ok)
    throw new EntriesUnavailable(body.message ?? 'Form entries could not be read.', problem)
  return body
}

/** The forms with their counts, and what the person may do. */
export const entriesOverview = (side = 'here') => call(side, '', {})

/** The entries waiting for review, newest first. */
export const entriesToReview = (query = {}, side = 'here') => call(side, '/review', query)

/** One form's entries, filtered. */
export const formEntries = (key, query = {}, side = 'here') =>
  call(side, `/forms/${encodeURIComponent(key)}`, query)

/** Approves, rejects or reopens an entry. */
export const setEntryState = (id, state, side = 'here') =>
  call(
    side,
    `/entries/${encodeURIComponent(id)}/state`,
    {},
    {
      method: 'POST',
      body: JSON.stringify({ state }),
    },
  )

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
