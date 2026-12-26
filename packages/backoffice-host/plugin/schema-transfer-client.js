/**
 * Settings → Schema's calls (story 342): the waiting import, an upload, and
 * applying or discarding it. The cookie carries the session.
 */
import { apiUrl, callerOf, settled } from './api.js'
import { coveredFetch } from './covered-fetch.js'

export const exportUrl = () => apiUrl('schema-transfer', '/export')

const ask = callerOf('schema-transfer', {
  send: coveredFetch,
  otherwise: (status) => `The schema import answered ${status}.`,
})

async function call(path, init) {
  const { ok, message, body } = await settled(ask(path, init))
  return ok ? { ok, ...body } : { ok, message, problems: body?.problems ?? [] }
}

/** The import waiting for approval, if any, and whether this site takes imports. */
export const fetchPending = () => call('/import')

/** Sends a file to be checked and held for approval. */
export const uploadSchema = (file) =>
  call(`/import?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: file,
  })

export const applyImport = () => call('/import/apply', { method: 'POST' })

export const discardImport = () => call('/import', { method: 'DELETE' })
