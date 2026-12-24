/**
 * Story 703: `--merge` on the content commands that save, publish or (story 778) unpublish.
 * Where Main takes changes only by a merge, the change is made in a new workspace named after
 * the page and merged into Main at once as whoever is signed in, as `site import --merge` merges an import (story 700).
 * Refused, writing nothing, where a workflow covers it or the person may not merge it. Ignored
 * where Main is not merge-only, as `site import --merge` is: the change is made in Main.
 * Story 785: the site does it in one request, the one the back office's own code uses.
 */

import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { describeRefFailure, resolveNodeRef } from '@crombolo/data'
import { bootstrapDatabase } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { approvalHint } from './acting.ts'
import { heldIn, refusalWords } from './in-workspace.ts'
import { DRAFT_HERE, DRAFT_THERE } from './pages.ts'
import { type Io, siteConfig } from './site.ts'
import { workSite } from './work-site.ts'

export const mergeAtOnceFlags = {
  merge: Flags.boolean({
    summary:
      'when Main takes changes only by a merge, make it in a workspace named after the page and merge that into Main at once; otherwise ignored',
    exclusive: ['workspace'],
  }),
}

export const mergedField = {
  name: 'merged',
  type: 'object',
  nullable: true,
  description: 'with --merge: the workspace merged into Main and the change it made',
  fields: [
    { name: 'workspace', type: 'string' },
    { name: 'changeId', type: 'string' },
  ],
} as const

/** What `--merge` made. */
export interface Merged {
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
      route: 'workspace' | 'main' | 'merge'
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
      stage: 'check' | 'work' | 'merge'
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

/** A Library item is not merged at once: it is Main's, or a workspace's (story 684). */
export function refuseLibraryMerge(merge: boolean | undefined): void {
  if (merge) throw new CliError('usage', '--merge is for pages, not Library items.')
}

/** Says what `work` says, but not that the change waits in its workspace: it is merged next. */
const quieter = (io: Io, workspace: Place): Io => ({
  ...io,
  say: (line?: string) => {
    if (line === heldIn(workspace)) return
    io.say(line === DRAFT_THERE ? DRAFT_HERE : line)
  },
  progress: (line) => io.progress(line),
  warning: (line) => io.warning(line),
})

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

/** A refusal as the command's failure, in the words `--merge` has always used. */
export function refusedError(answer: Extract<PublishingAnswer, { outcome: 'refused' }>): CliError {
  const said = answer.reasons.join(' ')
  if (answer.covered)
    return new CliError(
      'refused',
      `${answer.covered.workflow} covers "${answer.covered.page}": make the change in a workspace. Nothing was written.`,
      {
        hint: 'Use --workspace <name> in place of --merge, then `crombolo workspace send <name>`.',
      },
    )
  if (answer.stage === 'merge' && answer.keptIn)
    return new CliError(
      'conflict',
      `Not published to Main: ${said} Your change is kept in the workspace "${answer.keptIn.name}".`,
      {
        hint: `\`crombolo workspace merge "${answer.keptIn.name}"\` merges it once that is settled.`,
      },
    )
  if (answer.stage === 'merge') return new CliError('refused', `${said} Nothing was written.`)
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

/** What a dry run found of the route: by a merge, and the drafts in Main it takes. */
export function sayRoute(io: Io, answer: PublishingAnswer): void {
  if (answer.outcome !== 'done') return
  for (const page of answer.takes)
    io.say(
      `  Publishing "${page.name}" also publishes changes made to it in Main that were not published.`,
    )
  if (answer.route === 'merge') io.say('  It would go into Main by a merge.')
}

/**
 * Runs `work` in the workspace `--workspace` names; with `--merge`, where Main takes changes
 * only by a merge, the site does what `request` asks in one request, through a workspace named
 * after the page merged into Main at once. A dry run asks the site what it would do, and runs
 * `work` as the dry run it is.
 */
export async function withMergeAtOnce<T extends object>(
  io: Io,
  flags: {
    merge?: boolean
    workspace?: string
    'dry-run'?: boolean
  },
  work: (io: Io, workspace: string | undefined) => Promise<T>,
  request: () => Promise<PublishingRequest<T>>,
): Promise<T & { merged: Merged | null }> {
  if (!flags.merge) return { ...(await work(io, flags.workspace)), merged: null }
  const config = await siteConfig()
  if (!config.mainMergeOnly) return { ...(await work(io, undefined)), merged: null }
  const asked = await request()
  const body = { ...asked.body, ifCovered: 'refuse' }
  if (flags['dry-run']) {
    const answer = await askPublishing(asked.action, { ...body, dryRun: true })
    if (answer.outcome === 'refused') throw refusedError(answer)
    const done = await work(io, undefined)
    sayRoute(io, answer)
    return { ...done, merged: null }
  }
  const answer = await askPublishing(asked.action, body)
  if (answer.outcome === 'refused') throw refusedError(answer)
  if (answer.outcome !== 'done' || !answer.workspace)
    throw new CliError('refused', 'It was not merged into Main.')
  const done = await asked.done(quieter(io, answer.workspace), answer)
  io.say(`\n  ${answer.workspace.name} was merged into Main.`)
  return {
    ...done,
    merged: { workspace: answer.workspace.name, changeId: answer.changeId ?? '' },
  }
}

/**
 * `--dry-run` on a command that publishes: what the site would do, asked of it as the real one
 * would be, writing nothing.
 */
export async function dryRunAtOnce<T extends object>(
  io: Io,
  flags: { merge?: boolean },
  request: () => Promise<PublishingRequest<T>>,
  verb: string,
): Promise<{ pages: Array<{ key: string; name: string }>; merged: null; dryRun: true }> {
  const config = await siteConfig()
  const atOnce = flags.merge === true && config.mainMergeOnly === true
  if (config.mainMergeOnly && !atOnce)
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
  return { pages, merged: null, dryRun: true }
}
