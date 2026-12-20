/**
 * Reads and drives the tree of types the server keeps at
 * <backoffice>/crombolo/api/types (story 500). The session cookie carries the auth.
 */
import { coveredFetch } from './covered-fetch.js'
import { workspaceHeaders } from './workspace-client.js'

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/types`
}

const call = (path, init) =>
  coveredFetch(`${base()}${path}`, {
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

/** A type to a folder; `of` names a media type, member type or data type's row (story 525). */
export const moveType = (alias, folder, of) =>
  send('/tree-move', 'POST', { alias, folder, ...(of ? { of } : {}) })

/** What a type may become, and what each would take (story 510); null when it cannot be asked. */
export async function kindChoices(key) {
  const response = await call(`/${encodeURIComponent(key)}/kind`)
  return response.ok ? response.json() : null
}

/** The type made `to`; `template` is 'keep' or 'delete' for one becoming a composition. */
export const changeKind = (key, to, template) =>
  send(`/${encodeURIComponent(key)}/kind`, 'POST', { to, template })

/** A media, member or data type is asked for under its kind; a page or block type is not. */
const ofPath = (of) => (of && of !== 'document' ? `/${of}` : '')

/** What a type has on disk and what of it can be changed here, or null when it cannot be read. */
export async function typeFiles(key, of) {
  const response = await call(`${ofPath(of)}/${encodeURIComponent(key)}/files`)
  return response.ok ? response.json() : null
}

/**
 * Sends a type's template or file: `template/new`, `template/check`, `template` or
 * `source`. A refusal answers with its message and, where it has one, its line.
 */
export async function sendTypeFile(key, part, content, of) {
  const method = part === 'template' || part === 'source' ? 'PUT' : 'POST'
  const response = await call(`${ofPath(of)}/${encodeURIComponent(key)}/${part}`, {
    method,
    body: JSON.stringify(content === undefined ? {} : { content }),
  })
  const answer = await response.json().catch(() => ({}))
  return response.ok
    ? { ok: true, ...answer }
    : { ok: false, message: answer.message ?? 'It could not be saved.', line: answer.line }
}
