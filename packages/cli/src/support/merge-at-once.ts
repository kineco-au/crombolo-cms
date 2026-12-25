/**
 * Story 703: `--to-main` on the content commands that save, publish or (story 778) unpublish.
 * Where Main takes changes only from a workspace, the change is made in a new workspace named after
 * the page and published at once as whoever is signed in, as `site import --to-main` publishes an import (story 700).
 * Refused, writing nothing, where a workflow covers it or the person may not publish it. Ignored
 * where Main takes changes of its own, as `site import --to-main` is: the change is made in Main.
 * Story 785: the site does it in one request, the one the back office's own code uses.
 */

import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { describeRefFailure, resolveNodeRef } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { problemOf } from '../remote/client.ts'
import { SCHEDULED_CHANGE } from './accept.ts'
import { approvalHint } from './acting.ts'
import { refusalWords } from './in-workspace.ts'
import { type Io, siteConfig } from './site.ts'
import { workSite } from './work-site.ts'

export const toMainFlags = {
  'to-main': Flags.boolean({
    summary:
      'when Main takes changes only from a workspace, make it in one named after the page and publish that at once; otherwise ignored',
    exclusive: ['workspace'],
  }),
}

export const publishedToMainField = {
  name: 'publishedToMain',
  type: 'object',
  nullable: true,
  description: 'with --to-main: the workspace published and the change it made',
  fields: [
    { name: 'workspace', type: 'string' },
    { name: 'changeId', type: 'string' },
  ],
} as const

/** Where the command publishes nothing else, so nothing else is called `published`. */
export const publishedField = { ...publishedToMainField, name: 'published' } as const

/** What `--to-main` made. */
export interface PublishedToMain {
  workspace: string
  changeId: string
}

interface Place {
  key: string
  name: string
}

/** The publishing request's answer (story 785), as the command line reads it. */
export type PublishingAnswer =
  | {
      outcome: 'done'
      route: 'workspace' | 'main' | 'to-main'
      name: string
      pages: Array<{ key: string; name: string; changed: boolean }>
      workspace: Place | null
      changeId: string | null
      takes: Place[]
      warnings: string[]
      dryRun?: true
    }
  | {
      outcome: 'sent' | 'needs-approval'
      name: string
      workflow: { name: string }
      workspace: Place | null
      pages: Array<{ key: string; name: string; changed: boolean }>
      dryRun?: true
    }
  | {
      outcome: 'refused'
      reasons: string[]
      keptIn: Place | null
      stage: 'check' | 'work' | 'publish'
      kind?: string
      errors?: Array<{ alias: string; culture: string | null; messages: string[] }>
      blocked?: Array<{ name: string; reasons: string[] }>
      covered?: { workflow: string; page: string }
    }

export type PublishingDone = Extract<PublishingAnswer, { outcome: 'done' }>

/** One action asked of the site in one request, and what the command says once it is done. */
export interface PublishingRequest<T> {
  action: 'save-draft' | 'publish' | 'schedule' | 'unpublish'
  body: Record<string, unknown>
  done(io: Io, answer: PublishingDone): T | Promise<T>
}

/** A Library item is not published at once: it is Main's, or a workspace's (story 684). */
export function refuseLibraryToMain(toMain: boolean | undefined): void {
  if (toMain) throw new CliError('usage', '--to-main is for pages, not Library items.')
}

/** The page's key in Main, by its path or key. */
export async function pageKeyInMain(ref: string): Promise<string> {
  const { db } = await bootstrapDatabase(await siteConfig())
  try {
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref)
    if (!resolved.ok) throw new CliError('not_found', describeRefFailure(ref, resolved))
    return resolved.node.key
  } finally {
    await db.close()
  }
}

/** Asks this folder's site for one publishing action, as the signed-in person. */
export async function askPublishing(
  action: string,
  body: Record<string, unknown>,
): Promise<PublishingAnswer> {
  const site = await workSite({})
  try {
    const response = await site.call('POST', `publishing/${action}`, body)
    const problem = response.ok ? undefined : await problemOf(response.clone())
    if (problem?.problem.code === SCHEDULED_CHANGE) throw problem
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok)
      throw new CliError(
        response.status === 400 ? 'usage' : response.status === 409 ? 'conflict' : 'refused',
        String(answer.message ?? answer.title ?? `refused (${response.status})`),
      )
    return answer as PublishingAnswer
  } finally {
    await site.close()
  }
}

/** A refusal as the command's failure, in the words `--to-main` has always used. */
export function refusedError(answer: Extract<PublishingAnswer, { outcome: 'refused' }>): CliError {
  const said = answer.reasons.join(' ')
  if (answer.covered)
    return new CliError(
      'refused',
      `${answer.covered.workflow} covers "${answer.covered.page}": make the change in a workspace. Nothing was written.`,
      {
        hint: 'Use --workspace <name> in place of --to-main, then `crombolo workspace send <name>`.',
      },
    )
  if (answer.stage === 'publish' && answer.keptIn)
    return new CliError(
      'conflict',
      `Not published to Main: ${said} Your change is kept in the workspace "${answer.keptIn.name}".`,
      {
        hint: `\`crombolo workspace publish "${answer.keptIn.name}"\` publishes it once that is settled.`,
      },
    )
  if (answer.stage === 'publish') return new CliError('refused', `${said} Nothing was written.`)
  if (answer.kind === undefined) return new CliError('refused', said)
  const reason = answer.reasons[0] ?? ''
  const details = [
    ...(answer.errors ?? []).map(
      (e) => `${e.alias}${e.culture ? ` (${e.culture})` : ''}: ${e.messages.join('; ')}`,
    ),
    ...(answer.blocked ?? []).map((b) => `${b.name}  ${b.reasons.join('; ')}`),
  ]
  return new CliError(
    answer.kind === 'notFound' ? 'not_found' : 'refused',
    answer.kind === 'needsApproval'
      ? approvalHint(reason)
      : answer.blocked
        ? reason
        : `Nothing was changed: ${refusalWords({ kind: answer.kind, reason })}`,
    details.length > 0 ? { details } : undefined,
  )
}

/** What a dry run found of the route: from a workspace, and the drafts in Main it takes. */
export function sayRoute(io: Io, answer: PublishingAnswer): void {
  if (answer.outcome !== 'done') return
  for (const page of answer.takes)
    io.say(
      `  Publishing "${page.name}" also publishes changes made to it in Main that were not published.`,
    )
  if (answer.route === 'to-main') io.say('  It would go into Main from a workspace.')
}

/**
 * Runs `work` in the workspace `--workspace` names; with `--to-main`, where Main takes changes
 * only from a workspace, the site does what `request` asks in one request, through a workspace named
 * after the page and published at once. A dry run asks the site what it would do, and runs
 * `work` as the dry run it is.
 */
export async function withMergeAtOnce<T extends object>(
  io: Io,
  flags: {
    'to-main'?: boolean
    workspace?: string
    'dry-run'?: boolean
  },
  work: (io: Io, workspace: string | undefined) => Promise<T>,
  request: () => Promise<PublishingRequest<T>>,
): Promise<T & { publishedToMain: PublishedToMain | null }> {
  if (!flags['to-main']) return { ...(await work(io, flags.workspace)), publishedToMain: null }
  const config = await siteConfig()
  if (!config.mainWorkspaceOnly) return { ...(await work(io, undefined)), publishedToMain: null }
  const asked = await request()
  const body = { ...asked.body, ifCovered: 'refuse' }
  if (flags['dry-run']) {
    const answer = await askPublishing(asked.action, { ...body, dryRun: true })
    if (answer.outcome === 'refused') throw refusedError(answer)
    const done = await work(io, undefined)
    sayRoute(io, answer)
    return { ...done, publishedToMain: null }
  }
  const answer = await askPublishing(asked.action, body)
  if (answer.outcome === 'refused') throw refusedError(answer)
  if (answer.outcome !== 'done' || !answer.workspace)
    throw new CliError('refused', 'It was not published.')
  const done = await asked.done(io, answer)
  io.say(`\n  ${answer.workspace.name} was published.`)
  return {
    ...done,
    publishedToMain: { workspace: answer.workspace.name, changeId: answer.changeId ?? '' },
  }
}

/** `withMergeAtOnce` for a command whose answer calls it `published`. */
export async function withPublishAtOnce<T extends object>(
  ...asked: Parameters<typeof withMergeAtOnce<T>>
): Promise<Omit<T, 'publishedToMain'> & { published: PublishedToMain | null }> {
  const { publishedToMain, ...rest } = await withMergeAtOnce(...asked)
  return { ...rest, published: publishedToMain }
}

/**
 * `--dry-run` on a command that publishes: what the site would do, asked of it as the real one
 * would be, writing nothing.
 */
export async function dryRunAtOnce<T extends object>(
  io: Io,
  flags: { 'to-main'?: boolean },
  request: () => Promise<PublishingRequest<T>>,
  verb: string,
): Promise<{ pages: Array<{ key: string; name: string }>; published: null; dryRun: true }> {
  const config = await siteConfig()
  const atOnce = flags['to-main'] === true && config.mainWorkspaceOnly === true
  if (config.mainWorkspaceOnly && !atOnce)
    throw new CliError(
      'refused',
      `Nothing was changed: ${refusalWords({ kind: 'covered', reason: MAIN_MERGE_ONLY_WORDS })}`,
    )
  const asked = await request()
  const answer = await askPublishing(asked.action, {
    ...asked.body,
    ...(atOnce ? { ifCovered: 'refuse' } : {}),
    dryRun: true,
  })
  if (answer.outcome === 'refused') throw refusedError(answer)
  const pages = answer.pages.map((p) => ({ key: p.key, name: p.name }))
  for (const page of pages) io.say(`  would ${verb} "${page.name}"`)
  if (answer.outcome !== 'done')
    io.say(`  ${answer.workflow.name} covers it: it would wait in a workspace for approval.`)
  sayRoute(io, answer)
  io.say('\nNothing was changed (--dry-run).')
  return { pages, published: null, dryRun: true }
}
