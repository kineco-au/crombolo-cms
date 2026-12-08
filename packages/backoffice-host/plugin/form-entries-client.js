/**
 * Form entries in Approvals (story 542): the server's `<backoffice>/crombolo/api/form-entries`,
 * which answers from this site or from the site that holds the entries. `here` asks for this
 * site's own, which are those sent to it while another site holds the rest.
 */
import { downloadFile } from './download.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/form-entries`
}

const address = (path, query = {}) => {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== '' && value !== false) params.set(name, String(value))
  const suffix = params.toString()
  return `${base()}${path}${suffix ? `?${suffix}` : ''}`
}

/** An answer that wasn't one: its words, and whether the site holding the entries is away. */
export class EntriesUnavailable extends Error {
  constructor(message, unavailable) {
    super(message)
    this.unavailable = unavailable
  }
}

const call = async (path, query, init) => {
  const response = await fetch(address(path, query), {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
    },
    ...init,
  })
  const body = await response.json().catch(() => ({}))
  if (response.status === 403) throw new EntriesUnavailable('You do not have permission for that.')
  if (!response.ok)
    throw new EntriesUnavailable(
      body.message ?? 'Form entries could not be read.',
      body.unavailable === true,
    )
  return body
}

const at = (here) => (here ? { here: 'true' } : {})

/** The forms with their counts, what the person may do, and where the entries are kept. */
export const entriesOverview = () => call('', {})

/** The entries waiting for review, newest first. */
export const entriesToReview = (query = {}) => call('/review', query)

/** One form's entries, filtered. */
export const formEntries = (key, query = {}, here = false) =>
  call(`/forms/${encodeURIComponent(key)}`, { ...query, ...at(here) })

/** Approves, rejects or reopens an entry. */
export const setEntryState = (id, state, here = false) =>
  call(`/entries/${encodeURIComponent(id)}/state`, at(here), {
    method: 'POST',
    body: JSON.stringify({ state }),
  })

export const deleteEntry = (id, here = false) =>
  call(`/entries/${encodeURIComponent(id)}`, at(here), { method: 'DELETE' })

/** A file sent with an entry, read through the site that holds it. */
export const entryFileUrl = (id, src, here = false) =>
  address(`/entries/${encodeURIComponent(id)}/file`, { src, ...at(here) })

/** Downloads a form's entries as CSV. */
export const downloadEntriesCsv = (key, here = false) =>
  downloadFile(address(`/forms/${encodeURIComponent(key)}/csv`, at(here)), 'entries.csv')

/** Where Approvals shows entries: to review, one form's, or those sent here. */
export const entriesHref = (query) => {
  const href = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${href}/section/approvals/view/entries?${new URLSearchParams(query)}`
}
