/**
 * Reads and drives the Forms endpoints the server keeps at
 * <backoffice>/crombolo/api/forms/*. The session cookie carries the auth.
 */
import { coveredFetch } from './covered-fetch.js'
import { workspaceHeaders } from './workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/forms`
}

const call = async (path, init) => {
  const response = await coveredFetch(`${base()}${path}`, {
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

/** The forms with their folders, and why they cannot be changed here, if they cannot. */
export const formsTree = async () => (await call('')).body

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export async function sendFormFolder(method, body) {
  const result = await call('/tree-folders', { method, body: JSON.stringify(body) })
  return { ok: result.ok, message: result.body.message }
}

/** What a page's form picker offers (story 749), each form with what it asks. */
export const listMadeForms = async () => {
  const { items = [], elements = [] } = (await call('/made-forms')).body
  return { made: items, elements }
}
