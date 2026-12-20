/**
 * Story 645: the site's server actions: listed and read from Main through the back office's
 * own API, saved through the components' file API as any component is.
 */
import { workspaceHeaders } from './workspace-client.js'

/** Told on `window` once a module is saved, so the tree and screens read it again. */
export const ACTIONS_CHANGED = 'crombolo:actions-changed'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

async function call(url, init = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: { accept: 'application/json', ...workspaceHeaders(), ...init.headers },
  })
  const body = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, ...body }
}

/** Every action module, with its actions and where each is used. */
export const listActions = () => call(`${base()}/crombolo/api/actions`)

/** One module's text, as Main has it. */
export const readActionModule = (path) =>
  call(`${base()}/crombolo/api/actions?module=${encodeURIComponent(path)}`)

/** Saves a module in Main: refused unless the person may change code and it is not locked. */
export async function saveActionModule(path, content) {
  const answer = await call(
    `${base()}/management/api/v1/partial-view/${encodeURIComponent(`/actions/${path}`)}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    },
  )
  if (answer.ok) return { ok: true }
  return {
    ok: false,
    message:
      answer.detail ??
      (answer.status === 403 ? 'You are not allowed to do that.' : 'It could not be saved.'),
  }
}
