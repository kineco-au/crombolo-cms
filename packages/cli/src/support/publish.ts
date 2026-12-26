/**
 * What `content publish`, `unpublish` and `unschedule` take and say; the work of the first two is
 * done by `@crombolo/server/content-commands`.
 */

import { ObjectTypes } from '@crombolo/core'
import { describeRefFailure, resolveNodeRef } from '@crombolo/data'
import { bootstrapDatabase, siteDocumentOperations } from '@crombolo/server'
import {
  type Published as PublishDone,
  publishContent,
  scheduleTimes,
} from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { chooseSite } from '../profiles/choose.ts'
import { acceptFlag } from './accept.ts'
import { approvalHint, commandActor } from './acting.ts'
import { askedHere } from './asked.ts'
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
import { libraryHint, needSection, refersToLibrary } from './library.ts'
import {
  dryRunAtOnce,
  type PublishingRequest,
  pageKeyInMain,
  refuseLibraryToMain,
  withPublishAtOnce,
} from './merge-at-once.ts'
import { saying } from './refusals.ts'
import { profileFlags } from './remote.ts'
import { type Io, siteConfig } from './site.ts'

export { scheduleTimes } from '@crombolo/server/content-commands'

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
  publishAt: string | null,
  unpublishAt: string | null,
): void {
  io.say(
    `  scheduled ${name}${publishAt ? `  publish ${publishAt}` : ''}${unpublishAt ? `  unpublish ${unpublishAt}` : ''}`,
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

/** A time as it is asked for: read here, in this machine's time zone; one that is none, as typed. */
const timeAsked = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toISOString()
}

interface PublishFlags {
  descendants: boolean
  culture: string[]
  at?: string
  until?: string
  'for-approval'?: boolean
  'to-main'?: boolean
  'dry-run'?: boolean
  'skip-approval'?: boolean
  'without-approval'?: boolean
  reason?: string
  workspace?: string
  profile?: string
}

/** `content publish` and `content unpublish`. */
export async function publishAsked(
  io: Io,
  publishing: boolean,
  ref: string,
  flags: PublishFlags,
): Promise<object> {
  if (flags['for-approval']) throw new CliError('usage', FOR_APPROVAL_RETIRED)
  refuseHostedPublish(flags)
  const run = async (io: Io, workspace: string | undefined) => {
    const input = {
      ref,
      publishing,
      descendants: flags.descendants,
      cultures: flags.culture,
      at: timeAsked(flags.at),
      until: timeAsked(flags.until),
    }
    const scheduled = (done: PublishDone) => {
      for (const page of done.pages) sayScheduled(io, page.name, done.publishAt, done.unpublishAt)
    }
    const done = await saying(
      publishContent(askedHere({ ...flags, workspace }), input),
      (done) => {
        if (done.scheduled) scheduled(done)
        else if (!done.library) sayPublished(io, publishing, done.pages, done.cultures)
        else
          io.say(
            `  ${publishing ? 'published' : 'unpublished'} ${done.path}${done.cultures.length > 0 ? ` in ${done.cultures.join(', ')}` : ''}`,
          )
        if (done.workspace !== null) io.say(heldIn({ name: done.workspace }))
      },
      scheduled,
    )
    const { pages, cultures } = done
    return {
      library: done.library,
      published: { pages, scheduled: done.scheduled, cultures },
      workspace: done.workspace,
    }
  }
  const pagesRun = async (io: Io, workspace: string | undefined): Promise<Published> => {
    const { published, workspace: place } = await run(io, workspace)
    return { ...published, workspace: place }
  }
  if (flags['to-main'] || flags['dry-run']) {
    if (await refersToLibrary(ref)) refuseLibraryToMain(flags['to-main'])
    else {
      needSection(false)
      const request = () => publishRequest(publishing, ref, flags)
      return flags['dry-run']
        ? dryRunAtOnce(io, flags, request, publishing ? 'publish' : 'take down')
        : withPublishAtOnce(io, flags, pagesRun, request)
    }
  }
  const { library, published, workspace } = await run(io, flags.workspace)
  return library ? published : { ...published, workspace, published: null }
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
  const publishAt = publishTime?.toISOString() ?? null
  const unpublishAt = unpublishTime?.toISOString() ?? null
  const scheduled = publishAt !== null || unpublishAt !== null
  const cultures = flags.culture
  return {
    action: scheduled ? 'schedule' : publishing ? 'publish' : 'unpublish',
    body: {
      page: await pageKeyInMain(ref),
      cultures: cultures.length > 0 ? cultures : null,
      below: flags.descendants,
      ...(publishAt ? { publishAt } : {}),
      ...(unpublishAt ? { unpublishAt } : {}),
    },
    done: (io, answer) => {
      const pages = answer.pages.map((p) => ({
        key: p.key,
        name: p.name,
        changed: scheduled || p.changed,
      }))
      if (scheduled) for (const p of pages) sayScheduled(io, p.name, publishAt, unpublishAt)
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
