/**
 * The History tab's calls to <backoffice>/crombolo/api/history/ (story 592). The cookie
 * carries the session, and the header the tab's workspace (story 691). Every answer
 * resolves; a refusal carries the server's own words in `message`.
 */
import { workspaceHeaders } from './workspace-client.js'

const apiBase = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/history`

async function call(path, init = {}) {
  const response = await fetch(`${apiBase()}/${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...workspaceHeaders(),
      ...init.headers,
    },
  }).catch(() => undefined)
  if (!response) return { ok: false, message: 'The site could not be reached.' }
  const body = await response.json().catch(() => ({}))
  if (response.status === 403 && !body.message)
    return { ok: false, message: 'You are not allowed to do that.' }
  return { ok: response.ok, status: response.status, ...body }
}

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
    body: JSON.stringify(body),
  })
/** Story 691: what rolling back to a version changes, Main's changes since marked. */
export const rollsBack = (id) => call(`content/versions/${encodeURIComponent(id)}/rolls-back`)
export const restoreVersion = (id, body) =>
  call(`content/versions/${encodeURIComponent(id)}/rollback`, {
    method: 'POST',
    body: JSON.stringify(body),
  })

/** Story 675: what changed a page, newest first, a page of them at a time. */
export const pageChanges = (key, skip, take) =>
  call(`content/${encodeURIComponent(key)}/changes${query({ skip, take })}`)
/** One of them with every field before and after. */
export const pageChange = (key, id) =>
  call(`content/${encodeURIComponent(key)}/changes/${encodeURIComponent(id)}`)
/** The threads a merge kept. */
export const pageChangeComments = (key, id) =>
  call(`content/${encodeURIComponent(key)}/changes/${encodeURIComponent(id)}/comments`)
