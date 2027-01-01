/**
 * How the back office's screens reach the server: its address, a route's address, and one way
 * to call either. A refused call is thrown, with its `status` and `body` (docs/development.md).
 */
import { forScreen } from './screen-words.js'
import { currentSide } from './sides.js'
import { CHOSEN_KEY, readStored } from './workspace-contract.js'

/** The back office's address, without the slash at its end. */
export const base = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

/** The address of one of the back office's own routes; with no name, of them all. */
export const apiUrl = (name = '', path = '') => `${base()}/crombolo/api${name && `/${name}`}${path}`

/** An address in the Management API, `path` beginning with a slash. */
export const managementUrl = (path = '') => `${base()}/management/api/v1${path}`

export const WORKSPACE_HEADER = 'Crombolo-Workspace'

/** The header a Management API call goes with: the tab's workspace, none for Main. Pure. */
export const headerFor = (chosen) => (chosen?.key && chosen.key !== 'main' ? chosen.key : undefined)

/**
 * The header for Crombolo's own designer calls, forms and workflows (story 392), which
 * do not go through the Management API's client. None on the live side, which is in no
 * workspace (story 545).
 */
export const workspaceHeaders = (storage, side = currentSide()) => {
  if (side === 'live') return {}
  const header = headerFor(readStored(CHOSEN_KEY, storage))
  return header ? { [WORKSPACE_HEADER]: header } : {}
}

let refusedIn = async () => {}

/** Story 841: told the workspace a call was sent in where it is refused as if that had gone. */
export const onWorkspaceRefused = (told) => {
  refusedIn = told
}

const JSON_TYPE = 'application/json'

/** On the answer that stands in for a call the person stopped (`covered-prompt.js`). */
export const CANCELLED_HEADER = 'crombolo-cancelled'

/** The fields a refusal's words may be in, the first with any taken. */
const WORDS = ['detail', 'message', 'title', 'error']

/** A refusal's words, from its body; undefined where it has none. Pure. */
export const wordsOf = (body, fields = WORDS) =>
  fields.map((field) => body?.[field]).find((said) => typeof said === 'string' && said !== '')

/** The same of every text in a refusal's body. Pure. */
export const refusalForScreen = (body) =>
  Array.isArray(body)
    ? body.map(refusalForScreen)
    : body && typeof body === 'object'
      ? Object.fromEntries(Object.entries(body).map(([key, held]) => [key, refusalForScreen(held)]))
      : forScreen(body)

/** A refusal as it is thrown, by its status and its body. */
export const refusedWith = (status, answer, { reads = WORDS, otherwise } = {}) => {
  const refusal = refusalForScreen(answer)
  const fallback =
    typeof otherwise === 'function'
      ? otherwise(status)
      : (otherwise ?? `The server answered ${status}.`)
  return Object.assign(new Error(wordsOf(refusal, reads) ?? fallback), { status, body: refusal })
}

/**
 * @typedef {object} CallerOptions
 * @property {boolean} [workspace] sends the tab's workspace; without it a call is Main's
 * @property {Record<string, string | undefined>} [headers] over the usual ones; undefined leaves one out
 * @property {(url: string, init: RequestInit) => Promise<Response>} [send] in place of `fetch`
 * @property {string[]} [reads] the fields a refusal's words are read from, in order
 * @property {string | ((status: number) => string)} [otherwise] what a refusal without words
 *   says; '' leaves them to the screen
 * @property {boolean} [strict] throws for an answer that is not JSON, otherwise read as `{}`
 */

/**
 * @typedef {Omit<RequestInit, 'body' | 'headers'> & {
 *   body?: unknown, headers?: Record<string, string | undefined>
 * }} CallInit `body` is sent as JSON, or as it is where `headers` give it another content type
 */

/**
 * Calls below an address, answering the body. A refusal is thrown as an `Error` with `status`
 * and `body`; where no answer came, what `fetch` threw is.
 *
 * @param {() => string} address
 * @param {CallerOptions} [options]
 * @returns {(path?: string, init?: CallInit) => Promise<any>}
 */
export const callerAt =
  (address, options = {}) =>
  async (path = '', init = {}) => {
    const { send = fetch, reads = WORDS, otherwise } = options
    const { body, headers, ...rest } = init
    const given = Object.entries({
      accept: JSON_TYPE,
      ...(body === undefined ? {} : { 'content-type': JSON_TYPE }),
      ...(options.workspace ? workspaceHeaders() : {}),
      ...options.headers,
      ...headers,
    }).filter(([, value]) => value !== undefined)
    const sent = Object.fromEntries(given)
    const response = await send(`${address()}${path}`, {
      credentials: 'include',
      ...rest,
      headers: sent,
      ...(body === undefined
        ? {}
        : { body: sent['content-type'] === JSON_TYPE ? JSON.stringify(body) : body }),
    })
    // Story 1114: the person said no when asked where; there is nothing to say.
    if (response.headers.get(CANCELLED_HEADER))
      throw Object.assign(new Error(''), { status: response.status, body: {} })
    if (sent[WORKSPACE_HEADER] && (response.status === 404 || response.status === 409))
      await refusedIn(sent[WORKSPACE_HEADER])
    if (response.ok && options.strict) return response.json()
    const answer = response.status === 204 ? {} : await response.json().catch(() => ({}))
    if (response.ok) return answer
    throw refusedWith(response.status, answer, { reads, otherwise })
  }

/**
 * Calls a named set of the back office's own routes, e.g. `callerOf('releases')('/stuck')`.
 *
 * @param {string} name
 * @param {CallerOptions} [options]
 */
export const callerOf = (name, options) => callerAt(() => apiUrl(name), options)

/** For `otherwise`: what a 403 without words says, then what any other refusal does. */
export const notAllowedOr =
  (otherwise = '') =>
  (status) =>
    status === 403 ? 'You are not allowed to do that.' : otherwise

/**
 * What came of a call, for a screen that shows a refusal in place: `{ ok: true, body }` or
 * `{ ok: false, status, message, body }`, `message` undefined where there are no words. A call
 * that got no answer still throws, as does a refusal that `takes`, where given, says no to.
 *
 * @param {Promise<any>} call
 * @param {(refusal: { status: number, body: any }) => boolean} [takes]
 */
export const settled = (call, takes = () => true) =>
  call.then(
    (body) => ({ ok: true, body }),
    (error) => {
      if (error?.status === undefined || !takes(error)) throw error
      const message = error.message || undefined
      return { ok: false, status: error.status, message, body: error.body }
    },
  )

/**
 * For a call's `catch`: thrown again in these words, whether it was refused or got no answer.
 *
 * @param {string} words
 */
export const saying = (words) => (error) => {
  throw Object.assign(new Error(words), { status: error?.status, body: error?.body })
}

/** As `settled`, the body's own fields beside `ok` rather than in `body`. */
export const answered = async (call) => {
  const { ok, status, message, body } = await settled(call)
  return ok ? { ok, ...body } : { ok, status, ...body, message }
}
