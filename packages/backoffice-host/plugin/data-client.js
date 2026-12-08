/**
 * Reading the Data section (story 549): this site's tables under `<backoffice>/crombolo/api/data/`,
 * the live site's under `…/api/live/data/`, GET only.
 */
import { dataAddress } from './data-model.js'
import { LiveProblem, problemOf } from './live-reads.js'

const apiRoot = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api`

/**
 * Reads Data on a side, answering its JSON or throwing a `LiveProblem`; one marked `inPlace`
 * is said where the read was made.
 */
export async function readData(side, path, query = {}) {
  const response = await fetch(dataAddress(side, path, query, apiRoot()), {
    credentials: 'include',
    headers: { accept: 'application/json' },
  }).catch(() => undefined)
  if (!response) throw new LiveProblem('away')
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    // A sort or filter refused, or a table not set up yet: said in place, not the frame's.
    if (body?.code === 'invalid' || body?.code === 'not-ready')
      throw Object.assign(new LiveProblem('failed', body.title), { inPlace: true })
    throw problemOf(response.status, body)
  }
  return body
}
