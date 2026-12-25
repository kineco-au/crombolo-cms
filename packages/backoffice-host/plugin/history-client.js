/**
 * The History tab's calls to <backoffice>/crombolo/api/history/ (story 592). The cookie
 * carries the session, and the header the tab's workspace (story 691). Every answer
 * resolves; a refusal carries the server's own words in `message`.
 */
import { answered, callerOf, notAllowedOr } from './api.js'

const ask = callerOf('history', {
  workspace: true,
  reads: ['message', 'title'],
  otherwise: notAllowedOr(),
})

const call = (path, init) =>
  answered(ask(`/${path}`, init)).catch(() => ({
    ok: false,
    message: 'The site could not be reached.',
  }))

const query = (params) => {
  const q = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== 'all'),
  )
  return q.size ? `?${q}` : ''
}

export const itemHistory = (key, show, skip, take) =>
  call(`content/${encodeURIComponent(key)}/history${query({ show, skip, take })}`)
export const compareVersions = (key, from, to, show) =>
  call(`content/${encodeURIComponent(key)}/compare${query({ from, to, show })}`)
export const restorePlan = (id, body) =>
  call(`content/versions/${encodeURIComponent(id)}/plan`, {
    method: 'POST',
    body,
  })
/** Story 691: what rolling back to a version changes, Main's changes since marked. */
export const rollsBack = (id) => call(`content/versions/${encodeURIComponent(id)}/rolls-back`)
export const restoreVersion = (id, body) =>
  call(`content/versions/${encodeURIComponent(id)}/rollback`, {
    method: 'POST',
    body,
  })

/** Story 675: the threads a merge kept, by its change's id. */
export const mergeComments = (key, id) =>
  call(`content/${encodeURIComponent(key)}/changes/workspace-${encodeURIComponent(id)}/comments`)
