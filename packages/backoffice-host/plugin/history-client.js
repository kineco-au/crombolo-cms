/**
 * The History tab's calls to <backoffice>/crombolo/api/history/ (story 592). The cookie
 * carries the session, and the header the tab's workspace (story 691). Every answer
 * resolves; a refusal carries the server's own words in `message`.
 */
import { answered, callerOf, notAllowedOr } from './api.js'
import { coveredFetch } from './covered-fetch.js'

const ask = callerOf('history', {
  workspace: true,
  send: coveredFetch,
  reads: ['message', 'title'],
  otherwise: notAllowedOr(),
})

const reached = (answer) =>
  answered(answer).catch(() => ({ ok: false, message: 'The site could not be reached.' }))
const call = (path, init) => reached(ask(`/${path}`, init))

const askMedia = callerOf('media-history', {
  workspace: true,
  send: coveredFetch,
  reads: ['message', 'title'],
  otherwise: notAllowedOr(),
})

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

const ofItem = (key, path, init) => reached(askMedia(`/${encodeURIComponent(key)}/${path}`, init))
const ofVersion = (key, id, path = '', init = undefined) =>
  ofItem(key, `versions/${encodeURIComponent(id)}${path}`, init)

/** Story 846: a media item's History tab, by the item's key. */
export const mediaVersions = {
  history: (key, show) => ofItem(key, `history${query({ show })}`),
  /** A version beside the current one. */
  compare: (key, from, show) => ofItem(key, `compare${query({ from, show })}`),
  /** The files it shows, and which go with it. */
  version: (key, id) => ofVersion(key, id),
  plan: (key, id, cultures) =>
    ofVersion(
      key,
      id,
      `/plan${cultures.length ? `?${new URLSearchParams(cultures.map((c) => ['culture', c]))}` : ''}`,
    ),
  restore: (key, id, cultures) =>
    ofVersion(key, id, '/rollback', { method: 'POST', body: { cultures } }),
  remove: (key, id) => ofVersion(key, id, '', { method: 'DELETE' }),
}
