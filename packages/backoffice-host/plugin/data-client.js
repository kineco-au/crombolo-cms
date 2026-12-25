/**
 * Reading the Data section (story 549): this site's tables under `<backoffice>/crombolo/api/data/`,
 * the live site's under `…/api/live/data/`, GET only.
 */
import { apiUrl, callerAt } from './api.js'
import { dataAddress } from './data-model.js'
import { LiveProblem, problemOf } from './live-reads.js'

/**
 * Reads Data on a side, answering its JSON or throwing a `LiveProblem`; one marked `inPlace`
 * is said where the read was made.
 */
export async function readData(side, path, query = {}) {
  try {
    return await callerAt(() => dataAddress(side, path, query, apiUrl()))()
  } catch (error) {
    const { status, body } = error
    if (status === undefined) throw new LiveProblem('away')
    // A sort or filter refused, or a table not set up yet: said in place, not the frame's.
    if (body?.code === 'invalid' || body?.code === 'not-ready')
      throw Object.assign(new LiveProblem('failed', body.title), { inPlace: true, status, body })
    throw Object.assign(problemOf(status, body), { status, body })
  }
}
