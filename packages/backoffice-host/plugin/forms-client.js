/**
 * Reads and drives the Forms endpoints the server keeps at
 * <backoffice>/crombolo/api/forms/*. The session cookie carries the auth.
 */
import { downloadFile } from './download.js'
import { workspaceHeaders } from './workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/forms`
}

const call = async (path, init) => {
  const response = await fetch(`${base()}${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...workspaceHeaders(),
    },
    ...init,
  })
  if (response.status === 403) throw new Error('You do not have permission for that.')
  const body = await response.json().catch(() => ({}))
  if (!response.ok && response.status !== 400 && response.status !== 409)
    throw new Error(`forms responded ${response.status}`)
  return { ok: response.ok, status: response.status, body }
}

export const listForms = async () => (await call('')).body.items ?? []

/** The forms with their folders, and why they cannot be changed here, if they cannot. */
export const formsTree = async () => (await call('')).body

const treeCall = async (path, method, body) => {
  const result = await call(path, { method, body: JSON.stringify(body) })
  return { ok: result.ok, message: result.body.message }
}

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export const sendFormFolder = (method, body) => treeCall('/tree-folders', method, body)

export const moveForm = (alias, folder) => treeCall('/tree-move', 'POST', { alias, folder })

/** The content types made from forms (story 239), by key, with each form's name. */
export const listLibraryTypes = async () => (await call('/library-types')).body.items ?? []

/** Every Library form (story 239), with the form each is made from. */
export const listLibraryForms = async () => (await call('/library-forms')).body.items ?? []

/** The field and handler types this site has, built in and from its bundles. */
export const listFormTypes = async () => (await call('/available-types')).body

/** The site's e-mail templates, for a Send email handler's "E-mail design". */
export const listEmailTemplates = async () => (await call('/email-templates')).body.items ?? []

export const readForm = async (key) => (await call(`/${encodeURIComponent(key)}`)).body

/** The form's Source tab: its file saved as written (story 503). */
export const saveFormSource = (key, content) =>
  call(`/${encodeURIComponent(key)}/source`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  })

export const saveForm = (definition, folder) =>
  call(folder ? `?folder=${encodeURIComponent(folder)}` : '', {
    method: 'PUT',
    body: JSON.stringify(definition),
  })

/** The options a choice source offers right now, as a visitor would see them. */
export const previewChoices = (source) =>
  call('/choices', { method: 'POST', body: JSON.stringify({ source }) })

/** Every dictionary item, with its words in the default language. */
export const listWords = async () => (await call('/words')).body.words ?? []

/** Sets a send-to-URL handler's secret header (story 304), or with no value removes it. */
export const setSecretHeader = (form, handler, header, value) =>
  call(
    `/${encodeURIComponent(form)}/handlers/${encodeURIComponent(handler)}/secrets/${encodeURIComponent(header)}`,
    value === undefined ? { method: 'DELETE' } : { method: 'PUT', body: JSON.stringify({ value }) },
  )

export const deleteForm = (key) => call(`/${encodeURIComponent(key)}`, { method: 'DELETE' })

export const listEntries = async (key, query = {}) => {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(name, String(value))
  const suffix = params.toString() ? `?${params}` : ''
  return (await call(`/${encodeURIComponent(key)}/entries${suffix}`)).body
}

export const setEntryState = (id, state) =>
  call(`/entries/${encodeURIComponent(id)}/state`, {
    method: 'POST',
    body: JSON.stringify({ state }),
  })

export const deleteEntry = (id) => call(`/entries/${encodeURIComponent(id)}`, { method: 'DELETE' })

/** The CSV is a download, so it is a link rather than a fetch. */
export const entriesCsvUrl = (key) => `${base()}/${encodeURIComponent(key)}/entries.csv`

/** Downloads a form's entries as CSV. */
export const downloadEntriesCsv = (key) => downloadFile(entriesCsvUrl(key), 'entries.csv')

/** The form's Template tab (story 096): its component, the path it is kept at, and its fields. */
export const readFormTemplate = (key) => call(`/${encodeURIComponent(key)}/template`)

/** Makes the form's component from the scaffold. */
export const newFormTemplate = (key) =>
  call(`/${encodeURIComponent(key)}/template/new`, { method: 'POST' })

/** Saves the form's component; one that does not compile is refused with its line. */
export const saveFormTemplate = (key, content) =>
  call(`/${encodeURIComponent(key)}/template`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  })
