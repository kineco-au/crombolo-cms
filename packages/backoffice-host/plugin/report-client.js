/** The change report the server keeps, and the content bundles waiting on it. */
import { answered, apiUrl, callerOf } from './api.js'

const read = callerOf('change-report', {
  reads: [],
  otherwise: (status) => `change report responded ${status}`,
  strict: true,
})
const act = callerOf('transfers', { otherwise: '' })

export const fetchReport = () => read()

/** Where a pending import's answers download as the file the bundle can carry. */
export const answersUrl = (bundleId) =>
  apiUrl('transfers', `/${encodeURIComponent(bundleId)}/resolutions`)

/** Answers, re-checks or imports a pending content bundle; the body says how it went. */
export async function transferAction(bundleId, verb, body = {}) {
  const result = await answered(
    act(`/${encodeURIComponent(bundleId)}/${verb}`, { method: 'POST', body }),
  )
  return result.status === 403
    ? { ok: false, message: 'You are not allowed to import content.' }
    : result
}
