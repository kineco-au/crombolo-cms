/**
 * What `content publish`, `unpublish` and `unschedule` take and say; the work is done by
 * `@crombolo/server/content-commands`.
 */

import { looksLikeKey } from '@crombolo/data'
import {
  type Published as PublishDone,
  scheduleTimes,
  type Unscheduled,
} from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import type { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { acceptFlag } from './accept.ts'
import type { AskedFlags } from './asked.ts'
import { type ContentSite, contentSite } from './content-site.ts'
import { many } from './flags.ts'
import {
  heldIn,
  reasonFlag,
  skipApprovalFlag,
  withoutApprovalFlag,
  workspaceField,
  workspaceFlag,
} from './in-workspace.ts'
import { libraryPath, needSection, refersToLibrary } from './library.ts'
import {
  dryRunAtOnce,
  type PublishingRequest,
  pageInMain,
  refuseLibraryToMain,
  withPublishAtOnce,
} from './merge-at-once.ts'
import { saying } from './refusals.ts'
import { profileFlags } from './remote.ts'
import type { Io } from './site.ts'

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
const FOR_APPROVAL_RETIRED =
  '--for-approval is retired: make the change with --workspace <name>, then send it with `crombolo workspace send <name>`.'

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
function sayPublished(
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
  env?: string
}

/** Whether a page or a Library item is named; a hosted site is asked of a key that is no page. */
async function inLibraryOf(site: ContentSite, ref: string): Promise<boolean> {
  if (!site.hosted) return refersToLibrary(ref)
  if (libraryPath(ref) !== undefined) return true
  if (!looksLikeKey(ref.trim())) return false
  const asked = { ref, publishing: true, descendants: false, cultures: [], dryRun: true }
  return pageInMain(site, ref).then(
    () => false,
    () =>
      site.publishContent(asked).then(
        ({ library }) => library,
        () => false,
      ),
  )
}

/** `content publish` and `content unpublish`. */
export async function publishAsked(
  command: BaseCommand,
  publishing: boolean,
  ref: string,
  flags: PublishFlags,
): Promise<object> {
  if (flags['for-approval']) throw new CliError('usage', FOR_APPROVAL_RETIRED)
  const site = await contentSite(command, flags)
  const run = async (io: Io, workspace: string | undefined) => {
    const input = {
      ref,
      publishing,
      descendants: flags.descendants,
      cultures: flags.culture,
      at: timeAsked(flags.at),
      until: timeAsked(flags.until),
      dryRun: flags['dry-run'] === true,
    }
    const scheduled = (done: PublishDone) => {
      for (const page of done.pages) sayScheduled(io, page.name, done.publishAt, done.unpublishAt)
    }
    const done = await saying(
      site.in(workspace).publishContent(input),
      (done) => {
        if (done.scheduled) scheduled(done)
        else if (!done.library) sayPublished(io, publishing, done.pages, done.cultures)
        else
          io.say(
            `  ${flags['dry-run'] ? (publishing ? 'would publish' : 'would take down') : publishing ? 'published' : 'unpublished'} ${done.path}${done.cultures.length > 0 ? ` in ${done.cultures.join(', ')}` : ''}`,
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
    site.hosted?.needs('content-publish')
    if (await inLibraryOf(site, ref)) refuseLibraryToMain(flags['to-main'])
    else {
      needSection(false)
      const request = () => publishRequest(site, publishing, ref, flags)
      return flags['dry-run']
        ? dryRunAtOnce(command, site, flags, request, publishing ? 'publish' : 'take down')
        : withPublishAtOnce(command, site, flags, pagesRun, request)
    }
  }
  const { library, published, workspace } = await run(command, flags.workspace)
  return library ? published : { ...published, workspace, published: null }
}

/** `content unschedule`: a page's times cleared. */
export async function unscheduleAsked(
  io: BaseCommand,
  ref: string,
  flags: AskedFlags & {
    profile?: string
    env?: string
    descendants: boolean
    culture: string[]
    only?: string
    'dry-run': boolean
  },
): Promise<Unscheduled> {
  type Times = Unscheduled['pages'][number]['cleared'][number]
  const timed = (does: string, name: string, times: readonly Times[]) => {
    for (const { culture, publishAt, unpublishAt } of times)
      io.say(
        `  ${does} ${name}${culture ? ` (${culture})` : ''}${publishAt ? `  publish ${publishAt}` : ''}${unpublishAt ? `  unpublish ${unpublishAt}` : ''}`,
      )
  }
  const cleared = ({ pages }: Unscheduled) => {
    for (const page of pages)
      timed(flags['dry-run'] ? 'would clear' : 'cleared', page.name, page.cleared)
  }
  const site = await contentSite(io, flags)
  const answered = await saying(
    site.unscheduleContent({
      ref,
      descendants: flags.descendants,
      cultures: flags.culture,
      ...(flags.only === undefined ? {} : { only: flags.only as 'publish' | 'unpublish' }),
      dryRun: flags['dry-run'],
    }),
    cleared,
    cleared,
  )
  // A site from before story 865 does not say.
  const done = { ...answered, scheduledInMain: answered.scheduledInMain ?? [] }
  for (const page of done.scheduledInMain) timed('scheduled in Main', page.name, page.scheduled)
  if (done.scheduledInMain.length > 0)
    io.say('  The same command without --workspace clears it in Main.')
  else if (done.pages.length === 0) io.say('Nothing was scheduled.')
  if (done.changed && done.workspace !== null) io.say(heldIn({ name: done.workspace }))
  return done
}

/**
 * Story 785: `content publish` and `content unpublish` with `--merge`, as the site's one request
 * asks them, said as they are said done in a workspace.
 */
export async function publishRequest(
  site: ContentSite,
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
      page: (await pageInMain(site, ref)).key,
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
