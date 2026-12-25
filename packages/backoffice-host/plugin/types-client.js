/**
 * Reads and drives the tree of types the server keeps at
 * <backoffice>/crombolo/api/types (story 500). The session cookie carries the auth.
 */
import { callerOf, settled } from './api.js'
import { coveredFetch } from './covered-fetch.js'

const read = callerOf('types', { workspace: true, send: coveredFetch, strict: true })
const change = callerOf('types', { workspace: true, send: coveredFetch, otherwise: '' })

/** The kinds with their folders and types, and whether they can be changed here. */
export async function listTypes() {
  const { ok, body } = await settled(read())
  return ok ? body : { kinds: {}, editable: false, creatable: false }
}

const send = async (path, method, body) => {
  const sent = await settled(change(path, { method, body }))
  return { ok: sent.ok, message: sent.ok ? sent.body?.message : sent.message }
}

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export const sendTypeFolder = (method, body) => send('/tree-folders', method, body)

/** A type to a folder; `of` names a media type, member type or data type's row (story 525). */
export const moveType = (alias, folder, of) =>
  send('/tree-move', 'POST', { alias, folder, ...(of ? { of } : {}) })

/** What a type may become, and what each would take (story 510); null when it cannot be asked. */
export async function kindChoices(key) {
  const { ok, body } = await settled(read(`/${encodeURIComponent(key)}/kind`))
  return ok ? body : null
}

/** The type made `to`; `template` is 'keep' or 'delete' for one becoming a composition. */
export const changeKind = (key, to, template) =>
  send(`/${encodeURIComponent(key)}/kind`, 'POST', { to, template })

/** A media, member or data type is asked for under its kind; a page or block type is not. */
const ofPath = (of) => (of && of !== 'document' ? `/${of}` : '')

/** What a type has on disk and what of it can be changed here, or null when it cannot be read. */
export async function typeFiles(key, of) {
  const { ok, body } = await settled(read(`${ofPath(of)}/${encodeURIComponent(key)}/files`))
  return ok ? body : null
}

/**
 * Sends a type's template or file: `template/new`, `template/check`, `template` or
 * `source`. A refusal answers with its message and, where it has one, its line.
 */
export async function sendTypeFile(key, part, content, of) {
  const method = part === 'template' || part === 'source' ? 'PUT' : 'POST'
  const sent = await settled(
    change(`${ofPath(of)}/${encodeURIComponent(key)}/${part}`, {
      method,
      body: content === undefined ? {} : { content },
    }),
  )
  return sent.ok
    ? { ok: true, ...sent.body }
    : { ok: false, message: sent.message ?? 'It could not be saved.', line: sent.body?.line }
}
