/**
 * Taking a page or a branch live, and back off again, without the backoffice.
 *
 * A publish can be refused per node — an unpublished ancestor, an unpublished
 * mandatory language, an empty mandatory property — so the whole selection is
 * checked before any of it is written. Half a published branch is a state
 * nobody asked for and nobody can reason about. It goes through the same
 * document operations as a backoffice publish (story 170).
 */

import type { Refusal } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { describeRefFailure, resolveNodeRef } from '@crombolo/data'
import { bootstrapDatabase, siteDocumentOperations } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { chooseSite } from '../profiles/choose.ts'
import { commandActor } from './acting.ts'
import { onApprovals, pageRoute, requestLine, type ShownRequest } from './approvals.ts'
import { many } from './flags.ts'
import { heldIn, workspaceField, workspaceFlag, workspaceForPages } from './in-workspace.ts'
import { libraryHint } from './library.ts'
import { profileFlags } from './remote.ts'
import { type Io, siteConfig } from './site.ts'

export const publishArgs = {
  page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
}

export const publishFlags = {
  descendants: Flags.boolean({ summary: 'the branch below it too' }),
  culture: many('only this culture; repeatable', '<iso>'),
  at: Flags.string({ summary: 'schedule it for this time instead', helpValue: '<time>' }),
  until: Flags.string({ summary: 'schedule the opposite for this time', helpValue: '<time>' }),
  'skip-approval': Flags.boolean({
    summary: 'go ahead without the approval a page needs; the audit log records it',
  }),
  // Story 240: through the page's workflow instead, here or on a hosted site.
  'for-approval': Flags.boolean({
    summary: 'send it for approval through its workflow instead',
    exclusive: ['skip-approval', 'descendants', 'workspace'],
  }),
  comment: Flags.string({
    summary: 'what its approvers read, with --for-approval',
    helpValue: '<text>',
    dependsOn: ['for-approval'],
  }),
  workspace: workspaceFlag,
  ...profileFlags,
}

export const publishSpec = {
  effects: 'idempotent',
  cardinality: 'bounded',
  outputFields: [
    {
      name: 'pages',
      type: 'array',
      items: {
        type: 'object',
        fields: [
          { name: 'key', type: 'string' },
          { name: 'name', type: 'string' },
          { name: 'changed', type: 'boolean' },
        ],
      },
    },
    { name: 'scheduled', type: 'boolean' },
    { name: 'cultures', type: 'array', items: { type: 'string' } },
    { name: 'request', type: 'object', nullable: true },
    workspaceField,
  ],
  errors: ['not_found', 'refused', 'usage'],
} as const

const when = (value: string | undefined, what: string): Date | null => {
  if (value === undefined) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime()))
    throw new CliError('usage', `${what} "${value}" is not a date I can read.`, {
      hint: 'Try 2026-10-01T09:00.',
    })
  return date
}

/** `--at` is when the command's own action happens and `--until` when its opposite does. */
export function scheduleTimes(
  publishing: boolean,
  flags: { at?: string; until?: string },
): { publishTime: Date | null; unpublishTime: Date | null } {
  const at = when(flags.at, '--at')
  const until = when(flags.until, '--until')
  return publishing
    ? { publishTime: at, unpublishTime: until }
    : { publishTime: until, unpublishTime: at }
}

/**
 * Story 240: the page sent for approval through its workflow, as the person signed in or
 * their token, here or on a hosted site: its publish or unpublish, and when.
 */
export async function sendForApproval(
  io: Io,
  publishing: boolean,
  ref: string,
  flags: {
    culture: string[]
    at?: string
    until?: string
    comment?: string
    profile?: string
    env?: string
  },
) {
  const { publishTime, unpublishTime } = scheduleTimes(publishing, flags)
  const timed = publishTime || unpublishTime
  const schedule = timed
    ? (flags.culture.length > 0 ? flags.culture : [null]).map((culture) => ({
        culture,
        publishTime: publishTime?.toISOString() ?? null,
        unpublishTime: unpublishTime?.toISOString() ?? null,
      }))
    : null
  return onApprovals(io, flags, async (site) => {
    const request = await site.json<ShownRequest>('POST', pageRoute(ref, 'send'), {
      action: publishing ? 'publish' : 'unpublish',
      cultures: flags.culture,
      ...(flags.comment ? { comment: flags.comment } : {}),
      ...(schedule ? { schedule } : {}),
    })
    io.say(requestLine(request))
    return {
      pages: [{ key: request.page.key, name: request.page.name, changed: false }],
      scheduled: Boolean(timed),
      cultures: flags.culture,
      request,
    }
  })
}

/** Story 240: a hosted site is published through its workflow, never directly from here. */
export function refuseHostedPublish(flags: { profile?: string }) {
  const site = chooseSite(flags, { mayDefault: false })
  if (site?.kind === 'hosted')
    throw new CliError('usage', 'A hosted site is published here only through its workflow.', {
      hint: 'Add --for-approval, or publish it in its back office.',
    })
}

export async function publishPages(
  io: Io,
  publishing: boolean,
  ref: string,
  flags: {
    descendants: boolean
    culture: string[]
    at?: string
    until?: string
    'skip-approval'?: boolean
    workspace?: string
  },
) {
  const cultures = flags.culture
  const { publishTime, unpublishTime } = scheduleTimes(publishing, flags)
  // The rules a backoffice publish follows, as the person at this command line
  // (stories 170, 350): approvals apply unless --skip-approval, which the audit records.
  const actor = commandActor({ skipApproval: flags['skip-approval'] })
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, flags.workspace)
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
    if (!resolved.ok)
      throw new CliError('not_found', describeRefFailure(ref, resolved), await libraryHint(db, ref))
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    // Parents before children, which is the order publishing has to happen in.
    const targets = [
      resolved.node,
      ...(flags.descendants
        ? await operations.repository.nodes.descendants(
            resolved.node,
            [ObjectTypes.Document],
            workspace?.id,
          )
        : []),
    ]
    const nameOf = (key: string) => targets.find((node) => node.key === key)?.text ?? key
    const refused = (result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> }) =>
      new CliError(
        result.kind === 'notFound' ? 'not_found' : 'refused',
        result.kind === 'needsApproval'
          ? `${result.reason} To go ahead anyway, add --skip-approval; the audit log records that you did.`
          : result.reason,
        result.blocked
          ? {
              details: result.blocked.map(
                (entry) => `${nameOf(entry.key)}  ${entry.reasons.join('; ')}`,
              ),
            }
          : undefined,
      )
    const items: { key: string; name: string; changed: boolean }[] = []

    if (publishTime || unpublishTime) {
      // A schedule is a statement about the future, so today's blockers are not
      // the question: the background job checks them when the time comes. One
      // entry per culture named, or one for the whole page.
      const entries = (cultures.length > 0 ? cultures : [null]).map((culture) => ({
        culture,
        publishTime,
        unpublishTime,
      }))
      for (const node of targets) {
        const result = await operations.schedule(actor, node.key, entries)
        if (!result.ok) throw refused(result)
        items.push({ key: node.key, name: node.text ?? node.key, changed: true })
        io.say(
          `  scheduled ${node.text ?? node.key}${publishTime ? `  publish ${publishTime.toISOString()}` : ''}${unpublishTime ? `  unpublish ${unpublishTime.toISOString()}` : ''}`,
        )
      }
      if (workspace) io.say(heldIn(workspace))
      return { pages: items, scheduled: true, cultures, workspace: workspace?.name ?? null }
    }

    // Every page is checked first and all are written in one transaction: half a
    // published branch is a state nobody asked for and nobody can reason about.
    const result = await operations.publishMany(
      actor,
      targets.map((node) => node.key),
      cultures.length > 0 ? cultures : null,
      publishing ? 'publish' : 'unpublish',
    )
    if (!result.ok) throw refused(result)
    const changed = new Set(result.changed)
    for (const node of targets) {
      items.push({ key: node.key, name: node.text ?? node.key, changed: changed.has(node.key) })
      if (changed.has(node.key))
        io.say(`  ${publishing ? 'published' : 'unpublished'} ${node.text ?? node.key}`)
    }
    io.say(
      `\n${targets.length} page(s) ${publishing ? 'published' : 'unpublished'}${cultures.length > 0 ? ` in ${cultures.join(', ')}` : ''}.`,
    )
    if (workspace) io.say(heldIn(workspace))
    return { pages: items, scheduled: false, cultures, workspace: workspace?.name ?? null }
  } finally {
    await db.close()
  }
}

export interface Unscheduled {
  pages: Array<{
    key: string
    name: string
    cleared: Array<{ culture: string | null; publishAt: string | null; unpublishAt: string | null }>
  }>
  changed: boolean
  workspace: string | null
}

/**
 * Story 591: a page's schedule cleared, for the languages named or all of them, both times
 * or one, through the same gate a schedule passes. A time not set is left as it is.
 */
export async function unschedulePages(
  io: Io,
  ref: string,
  flags: {
    descendants: boolean
    culture: string[]
    only?: string
    'dry-run': boolean
    'skip-approval': boolean
    workspace?: string
  },
): Promise<Unscheduled> {
  const actor = commandActor({ skipApproval: flags['skip-approval'] })
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, flags.workspace)
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
    if (!resolved.ok)
      throw new CliError('not_found', describeRefFailure(ref, resolved), await libraryHint(db, ref))
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    const targets = [
      resolved.node,
      ...(flags.descendants
        ? await operations.repository.nodes.descendants(
            resolved.node,
            [ObjectTypes.Document],
            workspace?.id,
          )
        : []),
    ]
    const named = new Set(flags.culture.map((c) => c.toLowerCase()))
    const clearPublish = flags.only !== 'unpublish'
    const clearUnpublish = flags.only !== 'publish'
    const pages: Unscheduled['pages'] = []
    for (const node of targets) {
      const name = node.text ?? node.key
      const entries = (await operations.repository.scheduleEntries(node.key)).filter(
        (entry) => named.size === 0 || named.has((entry.culture ?? '').toLowerCase()),
      )
      const cleared = entries
        .map((entry) => ({
          culture: entry.culture,
          publishAt: clearPublish ? entry.publishTime : null,
          unpublishAt: clearUnpublish ? entry.unpublishTime : null,
        }))
        .filter((entry) => entry.publishAt !== null || entry.unpublishAt !== null)
      if (cleared.length === 0) continue
      if (!flags['dry-run']) {
        const kept = entries.map((entry) => ({
          culture: entry.culture,
          publishTime: !clearPublish && entry.publishTime ? new Date(entry.publishTime) : null,
          unpublishTime:
            !clearUnpublish && entry.unpublishTime ? new Date(entry.unpublishTime) : null,
        }))
        const result = await operations.schedule(actor, node.key, kept)
        if (!result.ok)
          throw new CliError(
            result.kind === 'notFound' ? 'not_found' : 'refused',
            result.kind === 'needsApproval'
              ? `${result.reason} To go ahead anyway, add --skip-approval; the audit log records that you did.`
              : `${name}: ${result.reason}`,
          )
      }
      pages.push({ key: node.key, name, cleared })
      for (const entry of cleared)
        io.say(
          `  ${flags['dry-run'] ? 'would clear' : 'cleared'} ${name}${entry.culture ? ` (${entry.culture})` : ''}${entry.publishAt ? `  publish ${entry.publishAt}` : ''}${entry.unpublishAt ? `  unpublish ${entry.unpublishAt}` : ''}`,
        )
    }
    if (pages.length === 0) io.say('Nothing was scheduled.')
    const changed = !flags['dry-run'] && pages.length > 0
    if (changed && workspace) io.say(heldIn(workspace))
    return { pages, changed, workspace: workspace?.name ?? null }
  } finally {
    await db.close()
  }
}
