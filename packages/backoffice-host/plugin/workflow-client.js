/**
 * The Workflow screens' calls to <backoffice>/crombolo/api/approvals/ (story 028).
 * The cookie carries the session. Every answer resolves; a refusal carries the
 * server's own words in `message`.
 */
import { inboxChanged } from './inbox-count.js'

const apiBase = () =>
  `${(document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')}/crombolo/api/approvals`

async function call(path, init = {}) {
  const response = await fetch(`${apiBase()}/${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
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
/** A request, with what it changes while it waits (story 632). */
export const requestInFull = (key) => call(`request/${encodeURIComponent(key)}`)
/** Story 666: a workspace's request, each workflow's items grouped, with the marks at your stage. */
export const workspaceRequestInFull = (key) => call(`workspace/${encodeURIComponent(key)}`)
/** Story 666: one item of it marked, `{ item, mark: 'accepted' | 'rejected' | null, note, workflow }`. */
export const markWorkspaceItem = (key, body) =>
  post(`workspace/${encodeURIComponent(key)}/mark`, body)
/** Story 696: its choices for the merge changed, `{ "<choice>": "<option>" }`. */
export const chooseWorkspace = (key, choices) =>
  post(`workspace/${encodeURIComponent(key)}/choices`, { choices })
/** Story 666: a workspace's request approved or sent back, `{ workflow, note }`. */
export const decideWorkspace = (key, verb, body) =>
  told(post(`workspace/${encodeURIComponent(key)}/${verb}`, body))
export const listWorkflows = () => call('workflows')
/** Story 693: the workspaces in progress under a workflow, for administrators. */
export const workflowWorkspaces = (alias) =>
  call(`workflows/${encodeURIComponent(alias)}/workspaces`)
export const previewWorkflow = (alias, workflow) =>
  post(`workflows/${encodeURIComponent(alias)}/preview`, { workflow })
export const saveWorkflow = (alias, workflow, folder) =>
  call(`workflows/${encodeURIComponent(alias)}`, {
    method: 'PUT',
    body: JSON.stringify({ workflow, folder }),
  })
/** The file a workflow is kept in, and its Source tab's save (story 503). */
export const workflowSource = (alias) => call(`workflows/${encodeURIComponent(alias)}/source`)
export const saveWorkflowSource = (alias, content) =>
  call(`workflows/${encodeURIComponent(alias)}/source`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  })
/** `accept` names the findings the person accepted, as `workflow-requests-withdrawn`. */
export const deleteWorkflow = (alias, accept = []) =>
  call(`workflows/${encodeURIComponent(alias)}`, {
    method: 'DELETE',
    body: JSON.stringify({ accept }),
  })
export const previewDelete = (alias) =>
  call(`workflows/${encodeURIComponent(alias)}/preview`, { method: 'DELETE' })
export const approvalsActive = () => call('active')
/** Story 687: whether workflows are on, and the workspaces to decide before turning them off. */
export const workflowsSwitch = (alias) =>
  call(alias ? `switch/${encodeURIComponent(alias)}` : 'switch')
/** Story 687: turned on, `{ on: true }`, or off with each waiting workspace decided. */
export const turnWorkflows = (alias, body) =>
  told(post(alias ? `switch/${encodeURIComponent(alias)}` : 'switch', body))
