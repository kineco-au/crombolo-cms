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
import { acceptFlag } from './accept.ts'
import { approvalHint, commandActor } from './acting.ts'
import { many } from './flags.ts'
import {
  heldIn,
  reasonFlag,
  refusalWords,
  skipApprovalFlag,
  withoutApprovalFlag,
  workspaceField,
  workspaceFlag,
  workspaceForPages,
} from './in-workspace.ts'
import { libraryHint } from './library.ts'
import { type PublishingRequest, pageKeyInMain } from './merge-at-once.ts'
import { profileFlags } from './remote.ts'
import { type Io, siteConfig } from './site.ts'

export const publishArgs = {
  page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
}

export const publishFlags = {
  accept: acceptFlag,
  descendants: Flags.boolean({ summary: 'the branch below it too' }),
  culture: many('only this culture; repeatable', '<iso>'),
  at: Flags.string({ summary: 'schedule it for this time instead', helpValue: '<time>' }),
  until: Flags.string({ summary: 'schedule the opposite for this time', helpValue: '<time>' }),
  'skip-approval': skipApprovalFlag,
  'without-approval': withoutApprovalFlag,
  reason: reasonFlag,
  // Story 669: retired; answered with what to use instead.
  'for-approval': Flags.boolean({
    summary: 'retired: make the change with --workspace, then `crombolo workspace send` it',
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

/** Story 669: what `--for-approval` answers now. */
export const FOR_APPROVAL_RETIRED =
  '--for-approval is retired: make the change with --workspace <name>, then send it with `crombolo workspace send <name>`.'

/** Story 240: a hosted site is never published directly from here. */
export function refuseHostedPublish(flags: { profile?: string }) {
  const site = chooseSite(flags, { mayDefault: false })
  if (site?.kind === 'hosted')
    throw new CliError('usage', 'A hosted site is not published from here.', {
      hint: 'Publish it in its back office.',
    })
}

/** A page's schedule, as it was set. */
export function sayScheduled(
  io: Io,
  name: string,
  publishTime: Date | null,
  unpublishTime: Date | null,
): void {
  io.say(
    `  scheduled ${name}${publishTime ? `  publish ${publishTime.toISOString()}` : ''}${unpublishTime ? `  unpublish ${unpublishTime.toISOString()}` : ''}`,
  )
}

/** The pages a publish or take-down changed, and how many it went through. */
export function sayPublished(
  io: Io,
  publishing: boolean,
  pages: ReadonlyArray<{ name: string; changed: boolean }>,
  cultures: readonly string[],
): void {
  for (const page of pages)
    if (page.changed) io.say(`  ${publishing ? 'published' : 'unpublished'} ${page.name}`)
  io.say(
    `\n${pages.length} page(s) ${publishing ? 'published' : 'unpublished'}${cultures.length > 0 ? ` in ${cultures.join(', ')}` : ''}.`,
  )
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
    'without-approval'?: boolean
    reason?: string
    workspace?: string
  },
): Promise<Published> {
  const cultures = flags.culture
  const { publishTime, unpublishTime } = scheduleTimes(publishing, flags)
  // The rules a backoffice publish follows, as the person at this command line
  // (stories 170, 350, 672): an administrator's --without-approval --reason is audited.
  const actor = commandActor({
    skipApproval: flags['skip-approval'],
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  })
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, flags.workspace)
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
    if (!resolved.ok)
      throw new CliError('not_found', describeRefFailure(ref, resolved), {
        hint: await libraryHint(db, ref),
      })
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    // Parents before children, which is the order publishing has to happen in.
    const { nodes } = operations.repository
    const below = flags.descendants
      ? await nodes.descendants(resolved.node, [ObjectTypes.Document], workspace?.id)
      : []
    const targets = [resolved.node, ...(await nodes.namedIn(below, workspace?.id))]
    const nameOf = (key: string) => targets.find((node) => node.key === key)?.text ?? key
    const refused = (result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> }) =>
      new CliError(
        result.kind === 'notFound' ? 'not_found' : 'refused',
        result.kind === 'needsApproval' ? approvalHint(result.reason) : refusalWords(result),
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
        sayScheduled(io, node.text ?? node.key, publishTime, unpublishTime)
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
    for (const node of targets)
      items.push({ key: node.key, name: node.text ?? node.key, changed: changed.has(node.key) })
    sayPublished(io, publishing, items, cultures)
    if (workspace) io.say(heldIn(workspace))
    return { pages: items, scheduled: false, cultures, workspace: workspace?.name ?? null }
  } finally {
    await db.close()
  }
}

/** Story 793: a page taken down, set to go live with its workspace again. */
export async function bringBackPage(
  io: Io,
  ref: string,
  flags: { workspace: string; culture: string[] },
): Promise<{ key: string; name: string; cultures: string[]; workspace: string | null }> {
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, flags.workspace)
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
    if (!resolved.ok)
      throw new CliError('not_found', describeRefFailure(ref, resolved), {
        hint: await libraryHint(db, ref),
      })
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    const { key, text } = resolved.node
    const cultures = flags.culture.length > 0 ? flags.culture : null
    const back = await operations.bringBack(commandActor(), key, cultures)
    if (!back.ok)
      throw new CliError(back.kind === 'notFound' ? 'not_found' : 'refused', refusalWords(back))
    io.say(`  brought back ${text ?? key}${cultures ? ` in ${cultures.join(', ')}` : ''}`)
    if (workspace) io.say(heldIn(workspace))
    return { key, name: text ?? key, cultures: flags.culture, workspace: workspace?.name ?? null }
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
    'without-approval'?: boolean
    reason?: string
    workspace?: string
  },
): Promise<Unscheduled> {
  const actor = commandActor({
    skipApproval: flags['skip-approval'],
    withoutApproval: flags['without-approval'],
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
  })
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, flags.workspace)
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref, workspace?.id)
    if (!resolved.ok)
      throw new CliError('not_found', describeRefFailure(ref, resolved), {
        hint: await libraryHint(db, ref),
      })
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    const { nodes } = operations.repository
    const below = flags.descendants
      ? await nodes.descendants(resolved.node, [ObjectTypes.Document], workspace?.id)
      : []
    const targets = [resolved.node, ...(await nodes.namedIn(below, workspace?.id))]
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
              ? approvalHint(result.reason)
              : `${name}: ${refusalWords(result)}`,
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

/**
 * Story 785: `content publish` and `content unpublish` with `--merge`, as the site's one request
 * asks them, said as they are said done in a workspace.
 */
export async function publishRequest(
  publishing: boolean,
  ref: string,
  flags: { descendants: boolean; culture: string[]; at?: string; until?: string },
): Promise<PublishingRequest<Published>> {
  const { publishTime, unpublishTime } = scheduleTimes(publishing, flags)
  const scheduled = publishTime !== null || unpublishTime !== null
  const cultures = flags.culture
  return {
    action: scheduled ? 'schedule' : publishing ? 'publish' : 'unpublish',
    body: {
      page: await pageKeyInMain(ref),
      cultures: cultures.length > 0 ? cultures : null,
      below: flags.descendants,
      ...(publishTime ? { publishAt: publishTime.toISOString() } : {}),
      ...(unpublishTime ? { unpublishAt: unpublishTime.toISOString() } : {}),
    },
    done: (io, answer) => {
      const pages = answer.pages.map((p) => ({
        key: p.key,
        name: p.name,
        changed: scheduled || p.changed,
      }))
      if (scheduled) for (const p of pages) sayScheduled(io, p.name, publishTime, unpublishTime)
      else sayPublished(io, publishing, pages, cultures)
      return { pages, scheduled, cultures, workspace: answer.workspace?.name ?? null }
    },
  }
}

/** What `content publish` and `content unpublish` answer. */
export interface Published {
  pages: Array<{ key: string; name: string; changed: boolean }>
  scheduled: boolean
  cultures: string[]
  workspace: string | null
}
