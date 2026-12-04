/**
 * Reads and drives the tree of types the server keeps at
 * <backoffice>/crombolo/api/types (story 500). The session cookie carries the auth.
 */
import { workspaceHeaders } from './workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/types`
}

const call = (path, init) =>
  fetch(`${base()}${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...workspaceHeaders(),
    },
    ...init,
  })

/** The kinds with their folders and types, and whether they can be changed here. */
export async function listTypes() {
  const response = await call('')
  return response.ok ? response.json() : { kinds: {}, editable: false, creatable: false }
}

const send = async (path, method, body) => {
  const response = await call(path, { method, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({}))
  return { ok: response.ok, message: answer.message }
}

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export const sendTypeFolder = (method, body) => send('/tree-folders', method, body)

export const moveType = (alias, folder) => send('/tree-move', 'POST', { alias, folder })
