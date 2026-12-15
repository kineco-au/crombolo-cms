/**
 * The Workflow screens' calls to <backoffice>/crombolo/api/approvals/ (story 028).
 * The cookie carries the session. Every answer resolves; a refusal carries the
 * server's own words in `message`.
 */
import { inboxChanged } from './inbox-count.js'
import { workspaceHeaders } from './workspace-client.js'

const apiBase = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/approvals`

async function call(path, init = {}) {
  const response = await fetch(`${apiBase()}/${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      // Story 392: setting up a workflow happens in the tab's workspace.
      ...(path.startsWith('workflows') ? workspaceHeaders() : {}),
      ...init.headers,
    },
  })
  const body = await response.json().catch(() => ({}))
  if (response.status === 403 && !body.message)
    return { ok: false, message: 'You are not allowed to do that.' }
  return { ok: response.ok, status: response.status, ...body }
}

const post = (path, body = {}) => call(path, { method: 'POST', body: JSON.stringify(body) })

export const pageApproval = (key) => call(`page/${encodeURIComponent(key)}`)
/** An answer passed on, the Inbox told to look again (story 595). */
const told = async (answer) => {
  const result = await answer
  if (result.ok) inboxChanged()
  return result
}
export const sendForApproval = (key, action, comment, schedule) =>
  told(post(`page/${encodeURIComponent(key)}/send`, { action, comment, schedule }))
export const decide = (requestKey, verb, body) =>
  told(post(`request/${encodeURIComponent(requestKey)}/${verb}`, body))
export const waitingForMe = () => call('waiting')
export const inFlight = () => call('in-flight')
export const finished = (skip = 0, take = 25) => call(`history?skip=${skip}&take=${take}`)
/** A page of requests: the pending, the decided, or both. */
export const requestList = ({ pending, decided }, skip = 0, take = 25) =>
  call(`requests?pending=${pending}&decided=${decided}&skip=${skip}&take=${take}`)
export const listWorkflows = () => call('workflows')
export const previewWorkflow = (alias, workflow) =>
  post(`workflows/${encodeURIComponent(alias)}/preview`, { workflow })
export const saveWorkflow = (alias, workflow, folder) =>
  call(`workflows/${encodeURIComponent(alias)}`, {
    method: 'PUT',
    body: JSON.stringify({ workflow, folder }),
  })
/** A folder made (`POST`), renamed (`PUT`) or deleted (`DELETE`). */
export const sendWorkflowFolder = (method, body) =>
  call('workflows/tree-folders', { method, body: JSON.stringify(body) })
export const moveWorkflow = (alias, folder) =>
  call('workflows/tree-move', { method: 'POST', body: JSON.stringify({ alias, folder }) })
/** The file a workflow is kept in, and its Source tab's save (story 503). */
export const workflowSource = (alias) => call(`workflows/${encodeURIComponent(alias)}/source`)
export const saveWorkflowSource = (alias, content) =>
  call(`workflows/${encodeURIComponent(alias)}/source`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  })
export const deleteWorkflow = (alias) =>
  call(`workflows/${encodeURIComponent(alias)}`, { method: 'DELETE' })
export const previewDelete = (alias) =>
  call(`workflows/${encodeURIComponent(alias)}/preview`, { method: 'DELETE' })
export const approvalsActive = () => call('active')
