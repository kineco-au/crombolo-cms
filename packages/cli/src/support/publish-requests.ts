/**
 * Story 1138: what `workspace request` and `changes request` share, and the two that send one back:
 * someone who may not publish all of it asks the groups that may.
 */
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import type { Io } from './site.ts'
import type { WorkSite } from './work-site.ts'
import { minute, siteFlags, whereField } from './workspace-commands.ts'
import {
  needsSchedules,
  needsUntil,
  requestCall,
  timeAsked,
  untilAsked,
  untilField,
} from './workspace-requests.ts'

export const requestFlags = {
  ...siteFlags,
  notify: Flags.string({
    summary:
      'a user group to ask, by its name, alias or key; repeatable. Without it, those you asked last',
    multiple: true,
    helpValue: '<group>',
  }),
  note: Flags.string({ summary: 'what you say to them', helpValue: '<text>' }),
  at: Flags.string({
    summary: 'when it is to go live, as an ISO date and time',
    helpValue: '<time>',
  }),
  until: Flags.string({
    summary:
      'when the pages it puts up are to be unpublished again, as an ISO date and time; none for never',
    helpValue: '<time>|none',
  }),
  'dry-run': Flags.boolean({ summary: 'say who would be asked, asking nobody' }),
}

export const noteFlag = Flags.string({
  summary: 'what you say to whoever requested it',
  helpValue: '<text>',
})

export const requestFields = [
  whereField,
  { name: 'workspace', type: 'object' },
  { name: 'requested', type: 'boolean' },
  {
    name: 'groups',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'key', type: 'string' },
        { name: 'name', type: 'string' },
        { name: 'chosen', type: 'boolean' },
      ],
    },
    description: 'every group that may publish all of it; chosen, those asked, or that would be',
  },
  { name: 'note', type: 'string', nullable: true },
  { name: 'publishAt', type: 'string', nullable: true },
  untilField,
] as const

export const sentBackFields = [
  whereField,
  { name: 'workspace', type: 'object' },
  { name: 'sentBack', type: 'boolean' },
  { name: 'note', type: 'string', nullable: true },
] as const

/** Refused where the site would not know a request. */
export function needsPublishRequests(site: WorkSite): void {
  if (!site.offers('publish-requests'))
    throw new CliError('refused', 'This site needs a newer crombolo to request a publish.', {
      hint: `${site.site} has to be upgraded first.`,
    })
}

interface Chosen {
  key: string
  name: string
}
interface Group {
  key: string
  name: string
  chosen: boolean
}

export async function requestChosen(
  io: Io,
  site: WorkSite,
  { key, name }: Chosen,
  flags: { notify?: string[]; note?: string; at?: string; until?: string; 'dry-run'?: boolean },
) {
  needsPublishRequests(site)
  const at = flags.at === undefined ? undefined : timeAsked(flags.at)
  const until = untilAsked(flags.until, at)
  if (at) needsSchedules(site)
  if (until) needsUntil(site)
  const note = flags.note?.trim() || null
  const asked = {
    ...(flags.notify ? { groups: flags.notify } : {}),
    ...(note ? { note } : {}),
    ...(at ? { at: at.toISOString() } : {}),
    ...(until ? { until: until.toISOString() } : {}),
  }
  const route = `workspaces/${key}/request-publish`
  const { groups } = await requestCall<{ groups: Group[] }>(site, 'POST', route, {
    ...asked,
    check: true,
  })
  const requested = !flags['dry-run']
  if (requested) await requestCall(site, 'POST', route, asked)
  const names = groups.filter((group) => group.chosen).map((group) => group.name)
  io.say(`  ${name}  ${requested ? 'requested' : 'would be requested'} of ${names.join(', ')}`)
  if (at) io.say(`    to go live ${minute(at.toISOString())}`)
  if (until) io.say(`    unpublished again ${minute(until.toISOString())}`)
  return {
    workspace: { key, name },
    requested,
    groups,
    note,
    publishAt: at?.toISOString() ?? null,
    until: until?.toISOString() ?? null,
  }
}

/** One requested, sent back by someone who may publish it. */
export async function sendBackRequested(
  io: Io,
  site: WorkSite,
  { key, name }: Chosen,
  said: string | undefined,
) {
  needsPublishRequests(site)
  const note = said?.trim() || null
  await requestCall(site, 'POST', `workspaces/${key}/decline`, note ? { note } : {})
  io.say(`  ${name}  sent back${note ? `: ${note}` : ''}`)
  return { workspace: { key, name }, sentBack: true, note }
}

/** The times one was requested with that are still ahead, for whoever publishes it to keep to. */
export async function timesRequested(
  site: WorkSite,
  key: string,
): Promise<{ at?: Date; until?: Date }> {
  if (!site.offers('publish-requests')) return {}
  const { asks, until } = await site
    .json<{ asks?: { publishAt: string | null }; until?: string }>('GET', `workspaces/${key}`)
    .catch(() => ({ asks: undefined, until: undefined }))
  if (!asks) return {}
  const ahead = (time: string | null | undefined) =>
    time && new Date(time).getTime() > Date.now() ? new Date(time) : undefined
  const [publishAt, down] = [ahead(asks.publishAt), ahead(until)]
  return { ...(publishAt ? { at: publishAt } : {}), ...(down ? { until: down } : {}) }
}
