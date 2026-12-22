/**
 * Story 645: the site's server actions: listed and read from Main through the back office's
 * own API, saved through the components' file API as any component is.
 */
import { tellWorkspacesChanged, workspaceHeaders } from './workspace-client.js'

/**
 * Told on `window` once a module or folder is saved, made, renamed or deleted, so the tree and
 * screens read it again; a rename's `detail` is `{ from, to }`.
 */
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

/** What a new module starts as. */
export const readNewAction = () => call(`${base()}/crombolo/api/actions?new`)

const refused = (answer, otherwise) => ({
  ok: false,
  message:
    answer.detail ??
    answer.message ??
    (answer.status === 403 ? 'You are not allowed to do that.' : otherwise),
})

/** A change; once made, the workspace's marks and counts are read again. */
async function send(url, method, body) {
  const answer = await call(url, {
    method,
    ...(body
      ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  if (answer.ok) tellWorkspacesChanged()
  return answer
}

const fileApi = (path = '') =>
  `${base()}/management/api/v1/partial-view${path && `/${encodeURIComponent(`/actions/${path}`)}`}`

/** Saves a module in Main: refused unless the person may change code and it is not locked. */
export async function saveActionModule(path, content) {
  const answer = await send(fileApi(path), 'PUT', { content })
  return answer.ok ? { ok: true } : refused(answer, 'It could not be saved.')
}

/** Makes a module in `folder`, `''` the top. */
export async function createActionModule(folder, name, content) {
  const parent = { path: folder ? `/actions/${folder}` : '/actions' }
  const answer = await send(fileApi(), 'POST', { name, parent, content })
  return answer.ok ? { ok: true } : refused(answer, 'It could not be saved.')
}

const NOT_DONE = 'That could not be done.'

export async function renameActionModule(path, name) {
  const answer = await send(`${fileApi(path)}/rename`, 'PUT', { name })
  return answer.ok ? { ok: true } : refused(answer, NOT_DONE)
}

export async function deleteActionModule(path) {
  const answer = await send(fileApi(path), 'DELETE')
  return answer.ok ? { ok: true } : refused(answer, NOT_DONE)
}

/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`), as Forms' are. */
export async function sendActionFolder(method, body) {
  const answer = await send(`${base()}/crombolo/api/actions/folders`, method, body)
  return answer.ok ? { ok: true } : refused(answer, NOT_DONE)
}
