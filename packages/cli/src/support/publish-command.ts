/** Story 1148: what `workspace publish` and `changes publish` share: their flags, fields and work. */
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { acceptFlag } from './accept.ts'
import { jobTimeoutFlag } from './change-jobs.ts'
import { type LosingPages, losingLines, withPages } from './losses.ts'
import { timesRequested } from './publish-requests.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import {
  type AcceptPlan,
  type ChangedActions,
  type ChangedMiddleware,
  type ChangedRoutes,
  goesFields,
  minute,
  type Published,
  publishWithoutApproval,
  publishWorkspaces,
  sayActions,
  sayMiddleware,
  sayRoutes,
  scheduledFields,
  siteFlags,
  type ToAccept,
  toAcceptField,
  toAcceptOf,
  whereField,
} from './workspace-commands.ts'
import {
  needsSchedules,
  needsUntil,
  requestCall,
  type ShownGoLive,
  timeAsked,
  untilAsked,
} from './workspace-requests.ts'

export const publishFlags = {
  accept: acceptFlag,
  ...siteFlags,
  ...jobTimeoutFlag,
  'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
  yes: Flags.boolean({ summary: 'publish, rather than only saying what would' }),
  at: Flags.string({
    summary:
      'schedule it for this time instead, as an ISO date and time; now for one requested for a time',
    helpValue: '<time>|now',
    exclusive: ['without-approval'],
  }),
  until: Flags.string({
    summary:
      'unpublish the pages it puts up again at this time, as an ISO date and time; none for never',
    helpValue: '<time>|none',
  }),
  'accept-lossy': Flags.string({
    summary: 'a change that loses data, removes or renames, by its id or kind; repeatable',
    multiple: true,
    helpValue: '<item>',
  }),
  settle: Flags.string({
    summary:
      'with --at: settle a conflict with one scheduled before it, by its id, or all=mine|theirs; repeatable',
    multiple: true,
    helpValue: '<conflict>=mine|theirs',
    dependsOn: ['at'],
  }),
  'without-approval': Flags.boolean({
    summary: 'an administrator publishes it without the approval it waits for; needs --reason',
    dependsOn: ['reason'],
  }),
  reason: Flags.string({
    summary: 'why it is published without approval; recorded, and told to its approvers',
    helpValue: '<text>',
    dependsOn: ['without-approval'],
  }),
}

/** `--at` of a publish: a time still to come, or `now`. */
export const publishTime = (value: string | undefined): Date | 'now' | undefined =>
  value === undefined ? undefined : value.trim().toLowerCase() === 'now' ? 'now' : timeAsked(value)

export const publishFields = [
  whereField,
  { name: 'published', type: 'boolean' },
  { name: 'blockers', type: 'array', items: { type: 'string' } },
  { name: 'changeId', type: 'string', nullable: true },
  {
    name: 'goesLiveAt',
    type: 'string',
    nullable: true,
    description: 'with --at: when it goes live, or would (story 788)',
  },
  {
    name: 'until',
    type: 'string',
    nullable: true,
    description: 'with --until: when the pages it puts up are unpublished, or would be',
  },
  ...goesFields,
  ...scheduledFields,
  {
    ...toAcceptField,
    description:
      'in a dry run, each thing to accept as it is published (story 832), by its id or kind',
  },
  // Story 769: the addresses it adds, takes away or changes, or would.
  { name: 'routes', type: 'array', items: { type: 'object' } },
  // Story 771: the middleware it adds, takes away or changes, or would, and the order they run in.
  { name: 'middleware', type: 'array', items: { type: 'object' } },
  // Story 723: the action modules it publishes, or would, with their actions' ids.
  { name: 'actions', type: 'array', items: { type: 'object' } },
  {
    name: 'warnings',
    type: 'array',
    items: { type: 'string' },
    description: 'the names pages could not have, and what they are called (story 739)',
  },
  {
    name: 'nothingToDo',
    type: 'boolean',
    description: 'there when it changes nothing in Main (story 782)',
  },
] as const

export interface PublishAsked {
  'dry-run'?: boolean
  yes?: boolean
  'accept-lossy'?: string[]
  settle?: string[]
  'without-approval'?: boolean
  reason?: string
  until?: string
}

/** Publishes these by their keys, now or at a time, saying first what they change of the site's code. */
export async function publishChosen(
  io: Io,
  site: WorkSite,
  keys: string[],
  flags: PublishAsked,
  given?: Date | 'now',
) {
  // Story 1138: one requested goes at the times it was requested with, unless others are given.
  const requested =
    keys.length === 1 && !flags['without-approval']
      ? await timesRequested(site, keys[0] as string)
      : {}
  const at = given === 'now' ? undefined : (given ?? requested.at)
  if (at && !given) io.say(`  requested for ${minute(at.toISOString())}`)
  const until = untilAsked(flags.until, at) ?? (flags.until ? null : requested.until)
  if (until !== undefined) {
    needsUntil(site)
    if (keys.length > 1) throw new CliError('usage', 'Give --until to one workspace at a time.')
  }
  const changes = await sayChanges(io, site, keys, flags)
  const done: Published = flags['without-approval']
    ? await publishWithoutApproval(io, site, keys[0] as string, {
        ...flags,
        reason: flags.reason as string,
        until,
      })
    : await publishWorkspaces(io, site, keys, { ...flags, until, now: given === 'now' }, at)
  if (done.published) await site.sayToRestart?.(io)
  if (!until || done.blockers.length > 0) return { ...done, ...changes }
  io.say(`  unpublished again ${minute(until.toISOString())}`)
  return { ...done, until: until.toISOString(), ...changes }
}

/** What they change of the site's routes, middleware and actions, said first (stories 723, 769, 771). */
async function sayChanges(io: Io, site: WorkSite, keys: string[], flags: PublishAsked) {
  const toAccept: Array<ToAccept & { losing?: LosingPages }> = []
  const routes: ChangedRoutes = []
  const middleware: ChangedMiddleware = []
  const actions: ChangedActions = []
  for (const key of keys) {
    const diff = await site
      .json<{
        routes?: ChangedRoutes
        middleware?: ChangedMiddleware
        actions?: ChangedActions
      }>('GET', `workspaces/${key}/diff`)
      .catch(() => undefined)
    routes.push(...(diff?.routes ?? []))
    middleware.push(...(diff?.middleware ?? []))
    actions.push(...(diff?.actions ?? []))
    if (flags['dry-run'] || !flags.yes) {
      const plan = await site
        .json<AcceptPlan>('GET', `workspaces/${key}/publish`)
        .catch(() => undefined)
      toAccept.push(...(await withPages(site, `workspaces/${key}`, toAcceptOf(plan ?? {}))))
    }
  }
  sayRoutes(io, routes)
  sayMiddleware(io, middleware)
  sayActions(io, actions)
  // One not accepted is said by the refusal.
  const accepted = flags['accept-lossy'] ?? []
  for (const { id, kind, says, title, losing } of toAccept)
    if (accepted.includes(id) || accepted.includes(kind)) {
      io.say(`  accept  ${says}`)
      for (const line of losingLines(losing, '    ')) io.say(line)
    } else if (losing) {
      io.say(`  ${title ?? says}`)
      for (const line of losingLines(losing, '    ')) io.say(line)
    }
  return { toAccept, routes, middleware, actions }
}

export const unscheduleFlags = {
  ...siteFlags,
  'dry-run': Flags.boolean({ summary: 'say what it would do, changing nothing' }),
  yes: Flags.boolean({ summary: 'take it off, rather than only saying what would happen' }),
}

export const unscheduleFields = [
  { name: 'wasAt', type: 'string', nullable: true, description: 'the time it had' },
  { name: 'unscheduled', type: 'boolean' },
  { name: 'approved', type: 'boolean', description: 'it is approved, and waits' },
] as const

/** Takes the time off one that is scheduled, or only says what it would. */
export async function takeTimeOff(
  io: Io,
  site: WorkSite,
  { key, name }: { key: string; name: string },
  flags: { 'dry-run'?: boolean; yes?: boolean },
) {
  needsSchedules(site)
  const now = await site.json<{ goLive?: ShownGoLive; approvedAt?: string | null }>(
    'GET',
    `workspaces/${key}`,
  )
  if (!now.goLive) throw new CliError('conflict', `"${name}" is not scheduled.`)
  const was = { wasAt: now.goLive.at, approved: Boolean(now.approvedAt) }
  if (flags['dry-run']) {
    io.say(`  ${name}  would not go live ${now.goLive.at}`)
    return { ...was, unscheduled: false }
  }
  if (!flags.yes)
    throw new CliError(
      'confirmation_required',
      `"${name}" goes live ${now.goLive.at}: --yes takes that time off.`,
    )
  await requestCall(site, 'POST', `workspaces/${key}/unschedule`)
  io.say(`  ${name}  not scheduled${was.approved ? ': approved, and waiting' : ''}`)
  return { ...was, unscheduled: true }
}
