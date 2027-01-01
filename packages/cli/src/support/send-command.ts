/** Story 1148: what `workspace send` and `changes send` share: their flags, fields and work. */
import { Flags } from '@oclif/core'
import { acceptFlag } from './accept.ts'
import { jobTimeoutFlag } from './change-jobs.ts'
import { type LosingPages, lossLines, type ShownLoss, withPages } from './losses.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import { siteFlags, toAcceptField, whereField } from './workspace-commands.ts'
import {
  needsHolds,
  needsSchedules,
  needsUntil,
  requestCall,
  type ShownWorkspaceRequest,
  untilAsked,
  workspaceRequestFields,
  workspaceRequestLines,
} from './workspace-requests.ts'

export const sendFlags = {
  accept: acceptFlag,
  ...siteFlags,
  ...jobTimeoutFlag,
  note: Flags.string({ summary: 'what you say to the approvers', helpValue: '<text>' }),
  at: Flags.string({
    summary: 'when it goes live once approved, as an ISO date and time',
    helpValue: '<time>',
  }),
  until: Flags.string({
    summary:
      'unpublish the pages it puts up again at this time, as an ISO date and time; none for never',
    helpValue: '<time>|none',
  }),
  hold: Flags.boolean({ summary: 'hold it once approved, rather than publish it' }),
  'dry-run': Flags.boolean({ summary: 'make the checks sending makes, sending nothing' }),
  'without-approval': Flags.string({
    summary: 'a workflow to skip, by its name or alias, where it lets you; repeatable',
    multiple: true,
    helpValue: '<workflow>',
  }),
  'accept-lossy': Flags.string({
    summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
    multiple: true,
    helpValue: '<item>',
  }),
}

export const sendFields = [
  whereField,
  ...workspaceRequestFields,
  { ...toAcceptField, description: 'what publishing it takes away, for an approver to accept' },
] as const

export interface SendAsked {
  note?: string
  until?: string
  hold?: boolean
  'dry-run'?: boolean
  'without-approval'?: string[]
  'accept-lossy'?: string[]
}

/** Sends one for approval, or with `--dry-run` only makes the checks: `checked`, as nothing was sent. */
export async function sendChosen(
  io: Io,
  site: WorkSite,
  chosen: { key: string; name: string },
  flags: SendAsked,
  at?: Date,
) {
  const until = untilAsked(flags.until, at)
  const asked = {
    ...(flags.note ? { note: flags.note } : {}),
    ...(at ? { at: at.toISOString() } : {}),
    ...(until ? { until: until.toISOString() } : {}),
    accept: flags['accept-lossy'] ?? [],
    ...(flags.hold ? { hold: true } : {}),
    ...(flags['without-approval'] ? { skip: flags['without-approval'] } : {}),
  }
  if (flags.hold) needsHolds(site)
  if (at) needsSchedules(site)
  if (until) needsUntil(site)
  if (flags['dry-run']) {
    const checked = await requestCall<{
      workflows: Array<{ alias: string; name: string; maySkip: boolean }>
      toAccept?: ShownLoss[]
    }>(site, 'POST', `workspaces/${chosen.key}/send`, { ...asked, check: true })
    const skipped = new Set(flags['without-approval']?.map((w) => w.toLowerCase()) ?? [])
    const isSkipped = (w: { alias: string; name: string }) =>
      skipped.has(w.alias.toLowerCase()) || skipped.has(w.name.toLowerCase())
    const names = checked.workflows.filter((w) => !isSkipped(w)).map((w) => w.name)
    io.say(
      names.length > 0
        ? `  ${chosen.name}  would be sent to ${names.join(', ')}`
        : `  ${chosen.name}  would be published`,
    )
    for (const w of checked.workflows.filter(isSkipped)) io.say(`    ${w.name}  skipped`)
    const toAccept = await withPages(site, `workspaces/${chosen.key}`, checked.toAccept ?? [])
    sayToAccept(io, toAccept)
    return {
      checked: true as const,
      workspace: { key: chosen.key, name: chosen.name },
      workflows: checked.workflows.map((workflow) => ({ workflow })),
      ...(checked.toAccept ? { toAccept } : {}),
    }
  }
  const sent = await requestCall<ShownWorkspaceRequest>(
    site,
    'POST',
    `workspaces/${chosen.key}/send`,
    asked,
  )
  for (const line of workspaceRequestLines(sent)) io.say(line)
  const toAccept = await withPages(
    site,
    `workspaces/${chosen.key}`,
    sent.state === 'waiting' ? await askedToAccept(site, chosen.key) : [],
  )
  sayToAccept(io, toAccept)
  return { checked: false as const, ...sent, toAccept }
}

/** What the request just sent must have accepted; none from a site of before story 842. */
async function askedToAccept(site: WorkSite, key: string): Promise<ShownLoss[]> {
  const answer = await site
    .json<{ request?: { standing?: { toAccept?: ShownLoss[] } } | null }>(
      'GET',
      `workspaces/${key}/request`,
    )
    .catch(() => undefined)
  return answer?.request?.standing?.toAccept ?? []
}

/** What an approver is left to accept, and what the sender accepted for them. */
function sayToAccept(io: Io, losses: Array<ShownLoss & { losing?: LosingPages }>) {
  for (const [heading, some] of [
    ['For an approver to accept', losses.filter((l) => !l.accepted)],
    ['Accepted', losses.filter((l) => l.accepted)],
  ] as const) {
    if (some.length > 0) io.say(`    ${heading}`)
    for (const loss of some) for (const line of lossLines(loss, '      ')) io.say(line)
  }
}
