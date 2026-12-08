/**
 * Reading the live site through this site (story 546): `<backoffice>/crombolo/api/live/…`, GET
 * only, and what a read that fails means for a live-side section. Shared by every section on
 * the live side that shows what the live site holds.
 */

/** @typedef {'needs-newer-release' | 'away' | 'forbidden' | 'missing' | 'failed'} LiveProblemKind */

const base = () =>
  (globalThis.document?.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )

/** This site's address for a read of the live site, with what is set of `query`. */
export function liveAddress(path, query = {}, root = `${base()}/crombolo/api/live`) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== null && value !== '') params.set(name, String(value))
  const search = params.toString()
  return `${root}/${path.replace(/^\//, '')}${search ? `?${search}` : ''}`
}

/** A read of the live site that gave no answer to show. */
export class LiveProblem extends Error {
  /**
   * @param {LiveProblemKind} kind
   * @param {string} [title] the words to show, where the answer gave them
   */
  constructor(kind, title) {
    super(title ?? kind)
    this.kind = kind
    this.title = title
  }
}

/**
 * What a failed answer means, from its status and body. Pure.
 *
 * @param {number} status
 * @param {{ code?: string, title?: string } | null | undefined} body
 * @returns {LiveProblem}
 */
export function problemOf(status, body) {
  if (status === 409 && body?.code === 'needs-newer-release')
    return new LiveProblem('needs-newer-release', body.title)
  if (body?.code === 'refused' || status === 502 || status === 503 || status === 504)
    return new LiveProblem('away')
  if (status === 403) return new LiveProblem('forbidden', 'You do not have permission for that.')
  if (status === 404) return new LiveProblem('missing')
  return new LiveProblem('failed')
}

/**
 * Reads the live site, answering its JSON or throwing a `LiveProblem`.
 *
 * @param {string} path below `live/`, e.g. `content/roots`
 * @param {Record<string, unknown>} [query]
 * @param {typeof fetch} [fetcher]
 */
export async function readLive(path, query = {}, fetcher = fetch) {
  const response = await fetcher(liveAddress(path, query), {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  if (!response) throw new LiveProblem('away')
  const body = await response.json().catch(() => null)
  if (!response.ok) throw problemOf(response.status, body)
  return body
}

/** The event a live-side view sends up when a read fails, for its section's frame to show. */
export const LIVE_PROBLEM_EVENT = 'crombolo-live-problem'

/**
 * Sends a failed read up to the section's frame.
 *
 * @param {EventTarget} from
 * @param {unknown} problem
 */
export const tellProblem = (from, problem) =>
  from.dispatchEvent(
    new CustomEvent(LIVE_PROBLEM_EVENT, {
      detail: problem instanceof LiveProblem ? problem : new LiveProblem('failed'),
      bubbles: true,
      composed: true,
    }),
  )

/**
 * Whether a problem may mean the live site stopped answering, so its section checks it afresh
 * and shows the page in its place if so. Pure.
 *
 * @param {LiveProblem | undefined} problem
 */
export const mayBeAway = (problem) => problem?.kind === 'away' || problem?.kind === 'failed'

/**
 * What a section says in place of everything where the live site's release lacks what it
 * reads: the live site's own words, or these. Pure.
 *
 * @param {LiveProblem | undefined} problem
 * @param {string} [live] the live site's name
 */
export const needsNewerWords = (problem, live) =>
  problem?.title ?? `${live ?? 'The live site'} needs a newer release to show this here`
