/**
 * What the approvals commands share (story 240): the site's approval routes, reached in this
 * process for this folder's site or over the remote protocol with `--profile`, always as the
 * person signed in. Since story 692 they name a workspace, never a page.
 */
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import { itemsAccepted } from './accept.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import {
  deletionsDecided,
  itemLine,
  needsHolds,
  needsLosses,
  requestCall,
  type ShownRequestInFull,
  type ShownWorkspaceRequest,
  workspaceRequestLines,
} from './workspace-requests.ts'

/** The capability a site offers its approval routes under. */
export const APPROVAL_REQUESTS = 'approval-requests'

/** `--profile` and `--env`: a hosted site, or this folder's when left out. */
export const approvalSiteFlags = profileFlags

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

/** Story 664: the capability a site offers a workspace's request under. */
export const WORKSPACE_APPROVALS = 'workspace-approvals'

/** Story 664: the workspace a decision is about. */
export const approvalSubjectArg = Args.string({
  required: true,
  description: 'the workspace sent for approval, by its name or key',
})

/** Story 664: `--workflow`, `--stage` and `--note`, for a workspace's request. */
export const workspaceDecisionFlags = {
  workflow: Flags.string({
    summary: 'the workflow you decide it in, where you may decide several',
    helpValue: '<name>',
  }),
  stage: Flags.string({
    summary: 'the stage, where you can decide several',
    helpValue: '<alias>',
  }),
  note: Flags.string({ summary: 'what you say with it', helpValue: '<text>' }),
  // Story 692: a page's request took a comment; a workspace's takes a note.
  comment: Flags.string({ summary: 'use --note', hidden: true }),
}

/** Story 664: what a decision answers. */
export const decisionFields = [
  { name: 'key', type: 'string' },
  { name: 'state', type: 'string' },
  { name: 'workspace', type: 'object', description: 'its key and name' },
  { name: 'workflows', type: 'array', items: { type: 'object' } },
] as const

/**
 * Story 664: approves or sends back a workspace's request, by its name or key; story 676:
 * withdraws one the same way. A page is never sent on its own (story 692).
 */
export async function decide(
  io: Io,
  site: WorkSite,
  subject: string,
  verb: 'approve' | 'send-back' | 'withdraw',
  flags: {
    stage?: string
    comment?: string
    note?: string
    workflow?: string
    hold?: boolean
    accept?: string[]
  },
): Promise<object> {
  if (flags.comment !== undefined)
    throw new CliError('usage', '--comment is gone: say it with --note.')
  if (!site.offers(WORKSPACE_APPROVALS))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to decide a workspace from the command line.',
    )
  if (flags.hold) needsHolds(site)
  const accept = itemsAccepted(flags.accept)
  if (accept.length > 0) needsLosses(site)
  if (verb === 'approve' && site.offers('workspace-marks')) {
    // One that can't be read is refused by the approval itself.
    const shown = await requestCall<ShownRequestInFull>(
      site,
      'GET',
      `approvals/workspaces/${encodeURIComponent(subject)}`,
    ).catch(() => undefined)
    const going = shown ? deletionsDecided(shown, flags.workflow) : []
    for (const item of going) io.say(itemLine(item))
    const named = (id: string) => accept.some((a) => a === id || a.startsWith(`${id}@`))
    for (const { goes } of going) if (goes?.accept && !named(goes.id)) accept.push(goes.accept)
  }
  const done = await requestCall<ShownWorkspaceRequest>(
    site,
    'POST',
    `approvals/workspaces/${encodeURIComponent(subject)}/${verb}`,
    {
      ...(flags.workflow ? { workflow: flags.workflow } : {}),
      ...(flags.stage ? { stage: flags.stage } : {}),
      ...(flags.note ? { note: flags.note } : {}),
      ...(flags.hold ? { hold: true } : {}),
      ...(accept.length > 0 ? { accept } : {}),
    },
  )
  for (const line of workspaceRequestLines(done)) io.say(line)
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
