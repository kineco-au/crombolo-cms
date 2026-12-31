/**
 * What the commands that send a workspace for approval and decide it share (story 664): the
 * request as the site answers it, as lines of text, and a refusal with what stands in the way.
 */
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import { type LosingPages, lossLines, type ShownLoss } from './losses.ts'
import type { WorkSite } from './work-site.ts'
import { minute, type ToAccept, toAcceptField } from './workspace-commands.ts'

/** A workspace's request as the site's routes answer it. */
export interface ShownWorkspaceRequest {
  key: string
  workspace: { key: string; name: string }
  state: 'waiting' | 'approved' | 'published' | 'sent-back' | 'withdrawn'
  sentBy: { key: string; name: string }
  sentAt: string
  note: string | null
  publishAt: string | null
  /** Story 1117: absent where nothing it puts up is unpublished again. */
  until?: string
  outcome: string | null
  changeKey: string | null
  /** Story 787: absent from a site of before it. */
  heldBy?: { key: string; name: string } | null
  approvedAt?: string | null
  passedAt?: string | null
  changedInMain?: string[]
  workflows: Array<{
    key: string
    workflow: { alias: string; name: string }
    state: string
    stages: Array<{ alias: string; name: string; state: string; approvals: number; needed: number }>
    waitingOn: string[]
    /** The stages your approval would be taken at. */
    can?: { approve: string[] }
  }>
}

export const untilField = {
  name: 'until',
  type: 'string',
  nullable: true,
  description: 'when the pages it puts up are unpublished again (story 1117)',
} as const

/** When what is put up is unpublished, as a line of a request. Pure. */
const untilLines = (request: ShownWorkspaceRequest): string[] =>
  request.until ? [`    unpublished again at ${minute(request.until)}`] : []

export const workspaceRequestFields = [
  { name: 'key', type: 'string' },
  { name: 'workspace', type: 'object' },
  { name: 'state', type: 'string' },
  { name: 'sentBy', type: 'object' },
  { name: 'sentAt', type: 'string' },
  { name: 'publishAt', type: 'string', nullable: true },
  untilField,
  { name: 'outcome', type: 'string', nullable: true },
  {
    name: 'heldBy',
    type: 'object',
    nullable: true,
    description: 'who holds it once approved, so its last approval does not publish it',
  },
  {
    name: 'approvedAt',
    type: 'string',
    nullable: true,
    description: 'since when it is approved, for one that waits, or waited, to be published',
  },
  {
    name: 'passedAt',
    type: 'string',
    nullable: true,
    description: 'the time it was to go live at, where that passed before it was published',
  },
  { name: 'workflows', type: 'array', items: { type: 'object' } },
] as const

const STATES: Record<ShownWorkspaceRequest['state'], string> = {
  waiting: 'waiting for approval',
  approved: 'approved',
  published: 'approved and published',
  'sent-back': 'sent back',
  withdrawn: 'withdrawn',
}

/** Story 787: who holds a request, and what stands in the way of publishing it. Pure. */
const heldLines = (request: ShownWorkspaceRequest): string[] => [
  ...(request.state === 'approved' && request.approvedAt
    ? [`    approved since ${minute(request.approvedAt)}`]
    : []),
  ...(request.heldBy
    ? [
        `    ${request.state === 'waiting' ? 'held once approved' : 'held'} by ${request.heldBy.name}`,
      ]
    : []),
  ...((request.changedInMain ?? []).length > 0
    ? [`    Main has changed since: ${request.changedInMain?.join(', ')}`]
    : []),
  ...(request.state === 'approved' && request.passedAt
    ? [`    its time has passed: ${minute(request.passedAt)}`]
    : []),
]

/** Refused where the site would not know a hold, and publish at the last approval instead. */
export function needsHolds(site: WorkSite): void {
  if (!site.offers('workspace-holds'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to hold a workspace once approved.',
      { hint: `${site.site} has to be upgraded first.` },
    )
}

/** Refused where the site would not know what an approver accepts. */
export function needsLosses(site: WorkSite): void {
  if (!site.offers('workspace-losses'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to accept what a workspace takes away.',
      { hint: `${site.site} has to be upgraded first.` },
    )
}

/** Refused where a time was its pages' alone, and the rest was live at once (story 788). */
export function needsSchedules(site: WorkSite): void {
  if (!site.offers('workspace-schedules'))
    throw new CliError('refused', 'This site needs a newer crombolo to schedule a workspace.', {
      hint: `${site.site} has to be upgraded first.`,
    })
}

/** Refused where the site would publish it and leave its pages up. */
export function needsUntil(site: WorkSite): void {
  if (!site.offers('workspace-until'))
    throw new CliError(
      'refused',
      'This site needs a newer crombolo to unpublish a workspace’s pages at a time.',
      { hint: `${site.site} has to be upgraded first.` },
    )
}

/** `--until` as a time after `at`: null for `none`, undefined where it is not given. */
export function untilAsked(value: string | undefined, at?: Date): Date | null | undefined {
  if (value === undefined) return undefined
  if (value.trim().toLowerCase() === 'none') return null
  const until = timeAsked(value, '--until')
  if (at && until.getTime() <= at.getTime())
    throw new CliError('usage', 'Pick a time to unpublish after the time to publish.')
  return until
}

/** `--at` as a time still to come. */
export function timeAsked(value: string, flag = '--at'): Date {
  const at = new Date(value)
  if (Number.isNaN(at.getTime()))
    throw new CliError(
      'usage',
      `Give ${flag} as an ISO date and time, such as 2027-03-01T09:00:00Z.`,
    )
  if (at.getTime() <= Date.now()) throw new CliError('usage', 'Pick a time in the future.')
  return at
}

/** Story 788: a workspace's time, as the site answers it. */
export interface ShownGoLive {
  at: string
  by: { key: string; name: string }
  state: 'scheduled' | 'cannot-publish' | 'not-published'
  reason: string | null
}

export const goLiveField = {
  name: 'goLive',
  type: 'object',
  nullable: true,
  description:
    'when it is scheduled (story 788): at, by, state (scheduled, cannot-publish or not-published) and reason',
} as const

/** What was not published, or can't be, first; then soonest first. Pure. */
export const byTime = (one: ShownGoLive, other: ShownGoLive): number =>
  Number(one.state === 'scheduled') - Number(other.state === 'scheduled') ||
  one.at.localeCompare(other.at)

/** A workspace's time in words. Pure. */
export const goLiveWords = (time: ShownGoLive): string =>
  time.state === 'not-published'
    ? `not published ${minute(time.at)}${time.reason ? `: ${time.reason}` : ''}`
    : `goes live ${minute(time.at)}, scheduled by ${time.by.name}${time.state === 'cannot-publish' ? `; can’t be published${time.reason ? `: ${time.reason}` : ''}` : ''}`

/** One workflow's part as a line: its name, where it stands, and the stage waiting. Pure. */
export function workflowLine(part: ShownWorkspaceRequest['workflows'][number]): string {
  const stage = part.stages
    .filter((s) => part.waitingOn.includes(s.alias))
    .map((s) => `${s.name} (${s.approvals}/${s.needed})`)
    .join(', ')
  // Story 672: a workflow an administrator published without.
  const state = part.state === 'not-approved' ? 'not approved' : part.state
  return `    ${part.workflow.name}${stage ? ` › ${stage}` : ''}  ${state}`
}

/** A workspace's request as lines: the workspace, where it stands, who sent it, and each workflow. Pure. */
export function workspaceRequestLines(request: ShownWorkspaceRequest): string[] {
  // Story 671: one whose every workflow was skipped was published, never approved.
  const skippedAll =
    request.state === 'published' && request.workflows.every((w) => w.state === 'skipped')
  // Story 672: one an administrator published without approval.
  const notApproved =
    request.state === 'published' && request.workflows.some((w) => w.state === 'not-approved')
  return [
    `  ${request.workspace.name}  ${notApproved ? 'published without approval' : skippedAll ? 'published' : STATES[request.state]}  sent by ${request.sentBy.name}, ${minute(request.sentAt)}`,
    ...(request.publishAt ? [`    goes live at ${minute(request.publishAt)}`] : []),
    ...untilLines(request),
    ...heldLines(request),
    ...(request.outcome ? [`    ${request.outcome}`] : []),
    ...request.workflows.map(workflowLine),
  ]
}

/** Calls a route; a refusal fails with the site's words, each thing in its way its details. */
export async function requestCall<T>(
  site: WorkSite,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await site.call(method, path, body)
  if (response.ok) return (await response.json()) as T
  const problem = await problemOf(response)
  const items = problem.problem.items ?? []
  throw new CliError(
    response.status === 401
      ? 'auth'
      : response.status === 404
        ? 'not_found'
        : response.status === 409
          ? 'conflict'
          : 'refused',
    problem.message,
    items.length > 0 ? { details: items } : {},
  )
}

/** Story 666: an item of a workspace's request: what it does, where, and the mark at your stage. */
export interface ShownRequestItem {
  kind: string
  key: string
  name: string
  does: string[]
  where: string[]
  mark: { mark: 'accepted' | 'rejected'; note: string | null; changedSince: boolean } | null
  /** Story 925: one deleted, and what goes with it; absent from a site of before it. */
  goes?: ToAccept
}

/** Story 666: a waiting request as its approvers decide it. */
export interface ShownRequestInFull extends ShownWorkspaceRequest {
  groups: Array<{
    key: string
    workflow: { alias: string; name: string }
    mine: boolean
    items: ShownRequestItem[]
  }>
  uncovered: ShownRequestItem[]
  rejected: number
  /** Story 842: absent from a site of before it. */
  toAccept?: Array<ShownLoss & { losing?: LosingPages }>
  stillToAccept?: number
  /** Story 924: each file whose text is lost, in words. */
  lost?: string[]
}

export const requestInFullFields = [
  ...workspaceRequestFields,
  {
    name: 'lost',
    type: 'array',
    items: { type: 'string' },
    description: 'each file whose text is lost, which refuses an approval; absent for none',
  },
  { name: 'note', type: 'string', nullable: true },
  {
    name: 'groups',
    type: 'array',
    items: { type: 'object' },
    description: 'each covering workflow with its items, mine where you decide it (story 666)',
  },
  { name: 'uncovered', type: 'array', items: { type: 'object' }, description: 'under no workflow' },
  { name: 'rejected', type: 'integer', description: 'items rejected at a stage you decide' },
  {
    ...toAcceptField,
    description:
      'what publishing it takes away (story 842), each with accepted and rejected (by, at, note), and was, what it was when it was accepted',
  },
  {
    name: 'stillToAccept',
    type: 'integer',
    description: 'how many of those nobody has accepted as they are now',
  },
] as const

/** What a change does to an item, in a word, as the Inbox says it. Pure. */
export function doesWords(does: readonly string[]): string {
  if (does.includes('delete')) return 'Deleted'
  if (does.includes('make')) return 'New'
  if (does.includes('unpublish')) return 'Taken down'
  return does.includes('move') && !does.includes('change') ? 'Moved' : 'Edited'
}

/** One item as a line: its name, where it is, what happens to it, and its mark. Pure. */
export function itemLine(item: ShownRequestItem): string {
  const where = item.where.length > 0 ? `  ${item.where.join(' › ')}` : ''
  const mark = item.mark
    ? `  ${item.mark.mark === 'rejected' ? 'Rejected' : 'Accepted'}${item.mark.note ? `: ${item.mark.note}` : ''}${item.mark.changedSince ? ' (changed since)' : ''}`
    : ''
  const goes = item.goes?.loses ? `  ${item.goes.loses}` : ''
  return `      ${item.name}${where}  ${doesWords(item.does)}${goes}${mark}`
}

/** Story 925: the deletions someone approves, in one workflow or each of theirs. Pure. */
export function deletionsDecided(
  request: ShownRequestInFull,
  workflow?: string,
): ShownRequestItem[] {
  const wanted = workflow?.trim().toLowerCase()
  return request.groups
    .filter(
      (g) =>
        g.mine &&
        (!wanted || [g.workflow.alias, g.workflow.name].some((n) => n.toLowerCase() === wanted)),
    )
    .flatMap((g) => g.items.filter((item) => item.goes))
}

/** Those as approving sends them: no more than was shown. Pure. */
export const approvalAgreed = (request: ShownRequestInFull, workflow?: string): string[] => [
  ...new Set(deletionsDecided(request, workflow).flatMap((item) => item.goes?.accept ?? [])),
]

/** Story 842: what a request must have accepted, as lines. Pure. */
export function toAcceptLines(request: ShownRequestInFull): string[] {
  const losses = request.toAccept ?? []
  if (losses.length === 0) return []
  const said = (loss: ShownLoss) => {
    const mark = loss.rejected ?? loss.accepted
    if (mark)
      return `${loss.rejected ? 'Rejected' : 'Accepted'} by ${mark.by.name}, ${minute(mark.at)}${mark.note ? `: ${mark.note}` : ''}`
    return loss.was ? `Was ${loss.was}` : ''
  }
  const left = request.stillToAccept ?? 0
  return [
    `    To accept${left > 0 ? `  ${left} still to accept` : ''}`,
    ...losses.flatMap((loss) => lossLines(loss, '      ', said(loss))),
  ]
}

/** Story 666: a request with its items grouped under each workflow, and what none covers. Pure. */
export function requestInFullLines(request: ShownRequestInFull): string[] {
  const parts = new Map(request.workflows.map((w) => [w.key, w]))
  return [
    `  ${request.workspace.name}  ${STATES[request.state]}  sent by ${request.sentBy.name}, ${minute(request.sentAt)}`,
    ...(request.note ? [`    ${request.note}`] : []),
    ...(request.publishAt ? [`    goes live at ${minute(request.publishAt)}`] : []),
    ...untilLines(request),
    ...heldLines(request),
    ...(request.lost ?? []).map((says) => `    lost  ${says}`),
    ...toAcceptLines(request),
    ...request.groups.flatMap((group) => {
      const part = parts.get(group.key)
      return [
        `${part ? workflowLine(part) : `    ${group.workflow.name}`}${(part?.can?.approve ?? []).length > 0 ? '  Yours to decide' : ''}`,
        ...group.items.map(itemLine),
      ]
    }),
    ...(request.uncovered.length > 0
      ? ['    Under no workflow', ...request.uncovered.map(itemLine)]
      : []),
  ]
}

/** Story 667: a change as a workspace's reviews left it, as `workspaces/{key}/marks` answers it. */
export interface ItemReview {
  kind: string
  key: string
  name: string
  workflows: Array<{ alias: string; name: string }>
  mark: {
    mark: 'accepted' | 'rejected'
    note: string | null
    by: { key: string; name: string }
    at: string
    workflow: { alias: string; name: string }
    changedSince: boolean
  } | null
}

/** Story 667: what `workspace status --json` says of a change's review. */
export const reviewRow = (item: ItemReview) => ({
  key: item.key,
  workflows: item.workflows.map((w) => w.name),
  mark: item.mark?.mark ?? null,
  note: item.mark?.note ?? null,
  by: item.mark?.by.name ?? null,
  at: item.mark?.at ?? null,
  changedSince: item.mark?.changedSince === true,
})

/** Story 667: "Rejected (Editorial review): Keep it up (changed since)", or "Not marked (Legal)". */
export function reviewWords(row: ReturnType<typeof reviewRow>): string {
  const flows = row.workflows.length > 0 ? ` (${row.workflows.join(', ')})` : ''
  const said =
    row.mark === 'rejected' ? 'Rejected' : row.mark === 'accepted' ? 'Accepted' : 'Not marked'
  return `${said}${flows}${row.note ? `: ${row.note}` : ''}${row.changedSince ? ' (changed since)' : ''}`
}

/** Story 697: where a workspace's approvals stand, as `workspaces/{key}/request` answers it. */
export interface ShownStanding {
  workflows: Array<{
    key: string
    workflow: { alias: string; name: string }
    state: string
    stages: Array<{
      alias: string
      name: string
      state: 'approved' | 'waiting' | 'to-come' | 'sent-back'
      column: number
      next: string[]
      after: string[]
      approvals: number
      needed: number
      approvedBy: Array<{ key: string; name: string; at: string }>
      sentBack: { key: string; name: string; at: string; note: string | null } | null
    }>
    items: Array<{
      kind: string
      key: string
      name: string
      where: string[]
      cells: Array<{
        stage: string
        says: 'accepted' | 'rejected' | 'passed' | 'not-yet' | 'to-come'
        by: { key: string; name: string } | null
        at: string | null
        note: string | null
      }>
    }>
  }>
  uncovered: Array<{ kind: string; key: string; name: string; where: string[] }>
}

const STAGE_WORDS = {
  approved: 'approved',
  waiting: 'waiting',
  'to-come': 'to come',
  'sent-back': 'sent back',
} as const

const CELL_WORDS = {
  accepted: 'accepted',
  rejected: 'rejected',
  passed: 'passed',
  'not-yet': 'not yet',
  'to-come': '–',
} as const

const andList = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Story 697: each workflow's stages in order with their state and approver, and each item's marks. Pure. */
export function standingLines(request: ShownWorkspaceRequest, standing: ShownStanding): string[] {
  const lines = [`  Approvals  ${STATES[request.state]}`, ...heldLines(request)]
  for (const flow of standing.workflows) {
    lines.push(
      `    ${flow.workflow.name}  ${flow.state === 'not-approved' ? 'not approved' : flow.state}`,
    )
    const names = new Map(flow.stages.map((s) => [s.alias, s.name]))
    const width = Math.max(...flow.stages.map((s) => s.name.length))
    for (const stage of flow.stages) {
      const detail =
        stage.state === 'approved'
          ? stage.approvedBy.map((a) => `${a.name}, ${minute(a.at)}`).join('; ')
          : stage.state === 'waiting'
            ? `${stage.approvals} of ${stage.needed} approved`
            : stage.state === 'sent-back' && stage.sentBack
              ? `${stage.sentBack.name}, ${minute(stage.sentBack.at)}${stage.sentBack.note ? `: ${stage.sentBack.note}` : ''}`
              : stage.after.length > 0
                ? `waits for ${andList(stage.after.map((a) => names.get(a) ?? a))}`
                : ''
      lines.push(
        `      ${stage.name.padEnd(width)}  ${STAGE_WORDS[stage.state]}${detail ? `  ${detail}` : ''}`,
      )
    }
    for (const item of flow.items) {
      const cells = item.cells.map((c) => {
        const said = `${names.get(c.stage) ?? c.stage} ${CELL_WORDS[c.says]}`
        return c.by
          ? `${said} by ${c.by.name}${c.at ? `, ${minute(c.at)}` : ''}${c.note ? `: ${c.note}` : ''}`
          : said
      })
      lines.push(`      ${item.name}  ${cells.join(' · ')}`)
    }
  }
  if (standing.uncovered.length > 0)
    lines.push('    Under no workflow', ...standing.uncovered.map((i) => `      ${i.name}`))
  return lines
}
