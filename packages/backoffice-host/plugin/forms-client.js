/**
 * Reads and drives the Forms endpoints the server keeps at
 * <backoffice>/crombolo/api/forms/*. The session cookie carries the auth.
 */
import { callerOf, settled, wordsOf } from './api.js'
import { coveredFetch } from './covered-fetch.js'

const ask = callerOf('forms', {
  workspace: true,
  send: coveredFetch,
  reads: [],
  otherwise: (status) =>
    status === 403 ? 'You do not have permission for that.' : `forms responded ${status}`,
})

/** The answer; a 400 or a 409 is one too, any other refusal thrown. */
const call = (path, init) =>
  settled(ask(path, init), ({ status }) => status === 400 || status === 409)

/** The forms with their folders, and why they cannot be changed here, if they cannot. */
export const formsTree = async () => (await call('')).body

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export async function sendFormFolder(method, body) {
  const result = await call('/tree-folders', { method, body })
  return { ok: result.ok, message: wordsOf(result.body) }
}

/** What a page's form picker offers (story 749), each form with what it asks. */
export const listMadeForms = async () => {
  const { items = [], elements = [] } = (await call('/made-forms')).body
  return { made: items, elements }
}
