/**
 * What the approvals commands share (story 240): the site's approval routes, reached in this
 * process for this folder's site or over the remote protocol with `--profile`, always as the
 * person signed in; and a request as a line of text.
 */
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import { type ShownWorkspaceRequest, workspaceRequestLines } from './workspace-requests.ts'

/** The capability a site offers its page approvals under. */
export const APPROVAL_REQUESTS = 'approval-requests'

/** `--profile` and `--env`: a hosted site, or this folder's when left out. */
export const approvalSiteFlags = profileFlags

/** A request as the site's approval routes answer it. */
export interface ShownRequest {
  key: string
  page: { key: string; name: string }
  action: 'publish' | 'unpublish'
  cultures: string[] | null
  state: string
  workflow: { alias: string; name: string }
  stages: Array<{ alias: string; name: string; state: string; approvals: number; needed: number }>
  waitingOn: string[]
  sentBy: { key: string; name: string }
  sentAt: string
  history: Array<{
    kind: string
    stage: string | null
    by: { key: string; name: string } | null
    comment: string | null
    at: string
  }>
  can: { approve: string[]; sendBack: string[]; withdraw: boolean }
}

export const requestFields = [
  { name: 'key', type: 'string' },
  { name: 'page', type: 'object' },
  { name: 'action', type: 'string' },
  { name: 'state', type: 'string' },
  { name: 'workflow', type: 'object' },
  { name: 'waitingOn', type: 'array', items: { type: 'string' } },
  { name: 'sentBy', type: 'object' },
  { name: 'sentAt', type: 'string' },
] as const

/** A request as one line: the page, what it asks, its workflow and stage, who sent it, when. */
export function requestLine(request: ShownRequest): string {
  const stage = request.stages
    .filter((s) => request.waitingOn.includes(s.alias))
    .map((s) => `${s.name} (${s.approvals}/${s.needed})`)
    .join(', ')
  const asks = request.action === 'publish' ? 'to publish' : 'to take down'
  return `  ${request.page.name}  ${asks}  ${request.workflow.name}${stage ? ` › ${stage}` : ''}  ${request.state}  sent by ${request.sentBy.name}, ${request.sentAt.slice(0, 16).replace('T', ' ')}`
}

/** Opens the site's approval routes as the person signed in, runs `work`, and closes it. */
export async function onApprovals<T extends object>(
  io: Io,
  flags: { profile?: string; env?: string },
  work: (site: WorkSite) => Promise<T>,
): Promise<T & { where: string }> {
  // Loaded as the command runs, so declaring one loads no site package.
  const { workSite } = await import('./work-site.ts')
  const site = await workSite(flags, { needsPerson: 'Approvals act as you.' })
  try {
    if (!site.offers(APPROVAL_REQUESTS))
      throw new CliError(
        'refused',
        'This site needs a newer crombolo to handle approvals from the command line.',
        { hint: `${site.site} has to be upgraded first.` },
      )
    const where = site.where()
    io.say(`  ${where}`)
    return { where, ...(await work(withRefusals(site))) }
  } finally {
    await site.close()
  }
}

/**
 * The site's answers as JSON, its refusals as errors: a 403 here is a rule of the workflow
 * or a permission, which is a refusal, not a sign-in to renew.
 */
export function withRefusals(site: WorkSite): WorkSite {
  return {
    ...site,
    async json<T>(method: string, path: string, body?: unknown): Promise<T> {
      const response = await site.call(method, path, body)
      if (response.ok) return (await response.json()) as T
      throw withRefusalsError(response.status, (await problemOf(response)).message)
    },
  }
}

/** The approval route for a page and what is done to it. */
export const pageRoute = (page: string, verb: string) =>
  `approvals/pages/${encodeURIComponent(page)}/${verb}`

/** Story 664: the capability a site offers a workspace's request under. */
export const WORKSPACE_APPROVALS = 'workspace-approvals'

/** Story 664: the page or the workspace a decision is about. */
export const approvalSubjectArg = Args.string({
  required: true,
  description:
    'the workspace sent for approval, by its name or key; or a page with a request from before, by its path or uuid',
})

/** Story 664: `--workflow` and `--note`, for a workspace's request. */
export const workspaceDecisionFlags = {
  workflow: Flags.string({
    summary: 'for a workspace, the workflow you decide it in, where you may decide several',
    helpValue: '<name>',
  }),
  note: Flags.string({ summary: 'what you say with it', helpValue: '<text>' }),
}

/** Story 664: what a decision answers, a page's request or a workspace's. */
export const decisionFields = [
  ...requestFields,
  { name: 'workspace', type: 'object', description: 'for a workspace: its key and name' },
  { name: 'workflows', type: 'array', items: { type: 'object' }, description: 'for a workspace' },
] as const

/**
 * Story 664: approves or sends back a page's request, or a workspace's: a path is a page; a
 * name or a key is a workspace waiting for approval, or failing that a page. Story 676:
 * withdraws one the same way. A page has a request only from before workspaces were sent.
 */
export async function decide(
  io: Io,
  site: WorkSite,
  subject: string,
  verb: 'approve' | 'send-back' | 'withdraw',
  flags: { stage?: string; comment?: string; note?: string; workflow?: string },
): Promise<object> {
  const said = flags.note ?? flags.comment
  if (!subject.startsWith('/') && site.offers(WORKSPACE_APPROVALS)) {
    const response = await site.call(
      'POST',
      `approvals/workspaces/${encodeURIComponent(subject)}/${verb}`,
      {
        ...(flags.workflow ? { workflow: flags.workflow } : {}),
        ...(flags.stage ? { stage: flags.stage } : {}),
        ...(said ? { note: said } : {}),
      },
    )
    const problem = response.ok ? undefined : await problemOf(response)
    if (response.ok || problem?.problem.code !== 'no-such-workspace' || flags.workflow) {
      if (problem) throw withRefusalsError(response.status, problem.message)
      const done = (await response.json()) as ShownWorkspaceRequest
      for (const line of workspaceRequestLines(done)) io.say(line)
      return done
    }
  }
  if (flags.workflow)
    throw new CliError('usage', '--workflow is for a workspace sent for approval.')
  const done = await site.json<ShownRequest>(
    'POST',
    pageRoute(subject, verb),
    verb === 'withdraw'
      ? {}
      : {
          ...(flags.stage ? { stage: flags.stage } : {}),
          ...(said ? { comment: said } : {}),
        },
  )
  io.say(requestLine(done))
  return done
}

/** A refusal as `withRefusals` words it, by the status the site answered. */
function withRefusalsError(status: number, message: string): CliError {
  return new CliError(
    status === 401
      ? 'auth'
      : status === 404
        ? 'not_found'
        : status === 409
          ? 'conflict'
          : 'refused',
    message,
  )
}
