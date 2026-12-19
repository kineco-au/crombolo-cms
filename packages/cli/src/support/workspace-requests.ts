/**
 * What the commands that send a workspace for approval and decide it share (story 664): the
 * request as the site answers it, as lines of text, and a refusal with what stands in the way.
 */
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import type { WorkSite } from './work-site.ts'

/** A workspace's request as the site's routes answer it. */
export interface ShownWorkspaceRequest {
  key: string
  workspace: { key: string; name: string }
  state: 'waiting' | 'merged' | 'sent-back' | 'withdrawn'
  sentBy: { key: string; name: string }
  sentAt: string
  note: string | null
  publishAt: string | null
  outcome: string | null
  changeKey: string | null
  workflows: Array<{
    key: string
    workflow: { alias: string; name: string }
    state: string
    stages: Array<{ alias: string; name: string; state: string; approvals: number; needed: number }>
    waitingOn: string[]
  }>
}

export const workspaceRequestFields = [
  { name: 'key', type: 'string' },
  { name: 'workspace', type: 'object' },
  { name: 'state', type: 'string' },
  { name: 'sentBy', type: 'object' },
  { name: 'sentAt', type: 'string' },
  { name: 'publishAt', type: 'string', nullable: true },
  { name: 'outcome', type: 'string', nullable: true },
  { name: 'workflows', type: 'array', items: { type: 'object' } },
] as const

const STATES: Record<ShownWorkspaceRequest['state'], string> = {
  waiting: 'waiting for approval',
  merged: 'approved and merged',
  'sent-back': 'sent back',
  withdrawn: 'withdrawn',
}

/** A minute as a person reads it, in UTC. Pure. */
const minute = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`

/** One workflow's part as a line: its name, where it stands, and the stage waiting. Pure. */
export function workflowLine(part: ShownWorkspaceRequest['workflows'][number]): string {
  const stage = part.stages
    .filter((s) => part.waitingOn.includes(s.alias))
    .map((s) => `${s.name} (${s.approvals}/${s.needed})`)
    .join(', ')
  const state = part.state === 'waiting' ? 'waiting' : part.state
  return `    ${part.workflow.name}${stage ? ` › ${stage}` : ''}  ${state}`
}

/** A workspace's request as lines: the workspace, where it stands, who sent it, and each workflow. Pure. */
export function workspaceRequestLines(request: ShownWorkspaceRequest): string[] {
  return [
    `  ${request.workspace.name}  ${STATES[request.state]}  sent by ${request.sentBy.name}, ${minute(request.sentAt)}`,
    ...(request.publishAt ? [`    goes live at ${minute(request.publishAt)}`] : []),
    ...(request.outcome ? [`    ${request.outcome}`] : []),
    ...request.workflows.map(workflowLine),
  ]
}

/** Calls a route; a refusal says each thing in its way, then fails with the site's words. */
export async function requestCall<T>(
  site: WorkSite,
  say: (line: string) => void,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await site.call(method, path, body)
  if (response.ok) return (await response.json()) as T
  const problem = await problemOf(response)
  for (const item of problem.problem.items ?? []) say(`  ${item}`)
  throw new CliError(
    response.status === 401
      ? 'auth'
      : response.status === 404
        ? 'not_found'
        : response.status === 409
          ? 'conflict'
          : 'refused',
    problem.message,
  )
}
