/**
 * The approval screens' calls to <backoffice>/crombolo/api/approvals/ (story 028).
 * The cookie carries the session. Every answer resolves; a refusal carries the
 * server's own words in `message`.
 */
import { answered, callerOf, notAllowedOr } from './api.js'
import { changeJobs } from './change-jobs.js'
import { inboxChanged } from './inbox-count.js'

const ask = callerOf('approvals', { otherwise: notAllowedOr() })
const call = (path, init) => answered(ask(`/${path}`, init))

/** Where an approval's job is remembered, apart from its workspace's own. */
const approvalOf = (key) => `approval:${key}`

const post = (path, body = {}) => call(path, { method: 'POST', body })

/** Story 692: the workflows covering a page, for its Info tab. */
export const coveringPage = (key) => call(`covering/${encodeURIComponent(key)}`)
/** An answer passed on, the Inbox told to look again (story 595). */
const told = async (answer) => {
  const result = await answer
  if (result.ok) inboxChanged()
  return result
}
/** Story 666: a workspace's request, each workflow's items grouped, with the marks at your stage. */
export const workspaceRequestInFull = (key) => call(`workspace/${encodeURIComponent(key)}`)
/** Story 666: one item of it marked, `{ item, mark: 'accepted' | 'rejected' | null, note, workflow, accept }`, `accept` as it was shown. */
export const markWorkspaceItem = (key, body) =>
  post(`workspace/${encodeURIComponent(key)}/mark`, body)
/** Story 842: the pages one thing to accept takes something from; a refusal is thrown. */
export const losingInRequest = (key) => (item, skip, take) =>
  ask(`/workspace/${encodeURIComponent(key)}/losing?${new URLSearchParams({ item, skip, take })}`)
/** Story 666: a workspace's request approved or sent back, `{ workflow, note }`. */
export const decideWorkspace = (key, verb, body) =>
  told(post(`workspace/${encodeURIComponent(key)}/${verb}`, body))
/** Approved, waited for as a job where that publishes it (story 1262); `tell` as `changeJobs` has it. */
export const approveWorkspace = (key, body, tell) =>
  told(
    answered(
      changeJobs.wait({
        kind: 'publish',
        place: approvalOf(key),
        send: (headers) =>
          ask(`/workspace/${encodeURIComponent(key)}/approve`, { method: 'POST', body, headers }),
        tell,
      }),
    ),
  )
/** One approved here before the screen was left, followed to its end; undefined for none. */
export const approvalReturned = (key, tell) => {
  const ending = changeJobs.returned(approvalOf(key), tell)
  return ending && told(answered(ending))
}
export const listWorkflows = () => call('workflows')
/** Story 693: the workspaces in progress under a workflow, for administrators. */
export const workflowWorkspaces = (alias) =>
  call(`workflows/${encodeURIComponent(alias)}/workspaces`)
export const previewWorkflow = (alias, workflow) =>
  post(`workflows/${encodeURIComponent(alias)}/preview`, { workflow })
export const saveWorkflow = (alias, workflow, folder) =>
  call(`workflows/${encodeURIComponent(alias)}`, {
    method: 'PUT',
    body: { workflow, folder },
  })
/** The file a workflow is kept in, and its Source tab's save (story 503). */
export const workflowSource = (alias) => call(`workflows/${encodeURIComponent(alias)}/source`)
export const saveWorkflowSource = (alias, content) =>
  call(`workflows/${encodeURIComponent(alias)}/source`, {
    method: 'PUT',
    body: { content },
  })
/** `accept` names the findings the person accepted, as `workflow-requests-withdrawn`. */
export const deleteWorkflow = (alias, accept = []) =>
  call(`workflows/${encodeURIComponent(alias)}`, {
    method: 'DELETE',
    body: { accept },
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
