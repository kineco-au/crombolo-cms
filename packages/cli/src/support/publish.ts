/**
 * What `content publish` and `unpublish` take and say; the work is done by
 * `@crombolo/server/content-commands`.
 */

import { looksLikeKey } from '@crombolo/data'
import { Args, Flags } from '@oclif/core'
import type { BaseCommand } from '../base.ts'
import { CliError } from '../errors.ts'
import { acceptFlag } from './accept.ts'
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

export const publishArgs = {
  page: Args.string({ required: true, description: 'the page: a path or a uuid' }),
}

export const publishFlags = {
  accept: acceptFlag,
  descendants: Flags.boolean({ summary: 'the branch below it too' }),
  culture: many('only this culture; repeatable', '<iso>'),
  // Story 1122: gone; answered with what to use instead.
  at: Flags.string({ hidden: true }),
  until: Flags.string({ hidden: true }),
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
    { name: 'cultures', type: 'array', items: { type: 'string' } },
    workspaceField,
  ],
  errors: ['not_found', 'refused', 'usage'],
} as const

/** Story 669: what `--for-approval` answers now. */
const FOR_APPROVAL_RETIRED =
  '--for-approval is retired: make the change with --workspace <name>, then send it with `crombolo workspace send <name>`.'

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

/** Refuses the times a page had before 0.118.0. */
function refuseTimes(flags: { at?: string; until?: string }): void {
  const gone = flags.at !== undefined ? '--at' : flags.until !== undefined ? '--until' : undefined
  if (gone)
    throw new CliError(
      'usage',
      `${gone} has gone. A workspace is what is published at a time. Nothing was changed.`,
      {
        hint: 'Make the change with --workspace, then `crombolo workspace publish <name> --at <time>`.',
      },
    )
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
  refuseTimes(flags)
  if (flags['for-approval']) throw new CliError('usage', FOR_APPROVAL_RETIRED)
  const site = await contentSite(command, flags)
  const run = async (io: Io, workspace: string | undefined) => {
    const input = {
      ref,
      publishing,
      descendants: flags.descendants,
      cultures: flags.culture,
      dryRun: flags['dry-run'] === true,
    }
    const done = await saying(site.in(workspace).publishContent(input), (done) => {
      if (!done.library) sayPublished(io, publishing, done.pages, done.cultures)
      else
        io.say(
          `  ${flags['dry-run'] ? (publishing ? 'would publish' : 'would take down') : publishing ? 'published' : 'unpublished'} ${done.path}${done.cultures.length > 0 ? ` in ${done.cultures.join(', ')}` : ''}`,
        )
      if (done.workspace !== null) io.say(heldIn({ name: done.workspace }))
    })
    const { pages, cultures } = done
    return {
      library: done.library,
      published: { pages, cultures },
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

/**
 * Story 785: `content publish` and `content unpublish` with `--merge`, as the site's one request
 * asks them, said as they are said done in a workspace.
 */
export async function publishRequest(
  site: ContentSite,
  publishing: boolean,
  ref: string,
  flags: { descendants: boolean; culture: string[] },
): Promise<PublishingRequest<Published>> {
  const cultures = flags.culture
  return {
    action: publishing ? 'publish' : 'unpublish',
    body: {
      page: (await pageInMain(site, ref)).key,
      cultures: cultures.length > 0 ? cultures : null,
      below: flags.descendants,
    },
    done: (io, answer) => {
      const pages = answer.pages.map((p) => ({
        key: p.key,
        name: p.name,
        changed: p.changed,
      }))
      sayPublished(io, publishing, pages, cultures)
      return { pages, cultures, workspace: answer.workspace?.name ?? null }
    },
  }
}

/** What `content publish` and `content unpublish` answer. */
export interface Published {
  pages: Array<{ key: string; name: string; changed: boolean }>
  cultures: string[]
  workspace: string | null
}
