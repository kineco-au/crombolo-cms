/**
 * Story 703: `--merge` on the content commands that save, publish or (story 778) unpublish.
 * Where Main takes changes only by a merge, the change is made in a new workspace named after
 * the page and merged into Main at once as whoever is signed in, as `site import --merge` merges an import (story 700).
 * Refused, writing nothing, where a workflow covers it or the person may not merge it. Ignored
 * where Main is not merge-only, as `site import --merge` is: the change is made in Main.
 */

import { ObjectTypes } from '@crombolo/core'
import { describeRefFailure, NodeRepository, resolveNodeRef, type Workspace } from '@crombolo/data'
import { bootstrapDatabase, coveredInMain, openWorkspaceFor } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { heldIn, ownerHere } from './in-workspace.ts'
import { choicesOf, type RecordedChoice, sayChoices } from './merge-choices.ts'
import { DRAFT_HERE, DRAFT_THERE } from './pages.ts'
import { type Io, siteConfig } from './site.ts'
import { workSite } from './work-site.ts'

export const mergeAtOnceFlags = {
  merge: Flags.boolean({
    summary:
      'when Main takes changes only by a merge, make it in a workspace named after the page and merge that into Main at once; otherwise ignored',
    exclusive: ['workspace'],
  }),
  choice: Flags.string({
    summary:
      'with --merge: a choice for the merge, as <choice>=<option>; repeatable; its default where left out',
    multiple: true,
    helpValue: '<choice>=<option>',
    dependsOn: ['merge'],
  }),
}

export const mergedField = {
  name: 'merged',
  type: 'object',
  nullable: true,
  description: 'with --merge: the workspace merged into Main, the change it made and its choices',
  fields: [
    { name: 'workspace', type: 'string' },
    { name: 'changeId', type: 'string' },
    { name: 'choices', type: 'array', items: { type: 'object' } },
  ],
} as const

/** What `--merge` made. */
export interface Merged {
  workspace: string
  changeId: string
  choices: RecordedChoice[]
}

/** A Library item is not merged at once: it is Main's, or a workspace's (story 684). */
export function refuseLibraryMerge(merge: boolean | undefined): void {
  if (merge) throw new CliError('usage', '--merge is for pages, not Library items.')
}

/** Says what `work` says, but not that the change waits in its workspace: it is merged next. */
const quieter = (io: Io, workspace: Workspace): Io => ({
  ...io,
  say: (line?: string) => {
    if (line === heldIn(workspace)) return
    io.say(line === DRAFT_THERE ? DRAFT_HERE : line)
  },
  progress: (line) => io.progress(line),
  warning: (line) => io.warning(line),
})

/**
 * Runs `work` in the workspace `--workspace` names, or with `--merge` in a new one named after
 * the page that is merged into Main once it is done. `dryRun` checks and opens nothing.
 */
export async function withMergeAtOnce<T extends object>(
  io: Io,
  ref: string,
  flags: {
    merge?: boolean
    choice?: string[]
    workspace?: string
    descendants?: boolean
    'dry-run'?: boolean
  },
  work: (io: Io, workspace: string | undefined) => Promise<T>,
): Promise<T & { merged: Merged | null }> {
  if (!flags.merge) return { ...(await work(io, flags.workspace)), merged: null }
  const config = await siteConfig()
  if (!config.mainMergeOnly) return { ...(await work(io, undefined)), merged: null }
  const choices = choicesOf(flags.choice)
  const opened = await openFor(config, ref, flags)
  if (!opened) return { ...(await work(io, undefined)), merged: null }
  const discard = async () => {
    const site = await workSite({})
    try {
      await site.call('DELETE', `workspaces/${opened.key}`)
    } finally {
      await site.close()
    }
  }
  let done: T
  try {
    done = await work(quieter(io, opened), opened.key)
  } catch (error) {
    await discard().catch(() => {})
    throw error
  }
  const site = await workSite({})
  let answer: {
    message?: string
    title?: string
    refusals?: string[]
    blockers?: string[]
    items?: string[]
    changeId?: string
    choices?: RecordedChoice[]
  }
  let status: number
  try {
    const response = await site.call('POST', `workspaces/${opened.key}/merge`, {
      // Story 778: the pages below go with the drafts they hold in Main, as published there.
      accept: flags.descendants ? ['publishes-shared-draft'] : [],
      ...(choices ? { choices } : {}),
    })
    status = response.status
    answer = (await response.json().catch(() => ({}))) as typeof answer
  } finally {
    await site.close()
  }
  const reasons = [...(answer.refusals ?? []), ...(answer.blockers ?? []), ...(answer.items ?? [])]
  const said = reasons.length > 0 ? reasons.join(' ') : (answer.message ?? answer.title ?? '')
  // Not theirs to merge, or a choice it does not know: nothing stays written.
  if (status === 400 || status === 403) {
    await discard().catch(() => {})
    throw new CliError(status === 400 ? 'usage' : 'refused', `${said} Nothing was written.`)
  }
  if (status < 200 || status >= 300)
    throw new CliError(
      'conflict',
      `Not published to Main: ${said} Your change is kept in the workspace "${opened.name}".`,
      { hint: `\`crombolo workspace merge "${opened.name}"\` merges it once that is settled.` },
    )
  io.say(`\n  ${opened.name} was merged into Main.`)
  sayChoices(io, answer.choices)
  return {
    ...done,
    merged: {
      workspace: opened.name,
      changeId: answer.changeId ?? '',
      choices: answer.choices ?? [],
    },
  }
}

/** The new workspace named after the page, once nothing covers it; none for a dry run. */
async function openFor(
  config: Awaited<ReturnType<typeof siteConfig>>,
  ref: string,
  flags: { descendants?: boolean; 'dry-run'?: boolean },
): Promise<Workspace | undefined> {
  const { db } = await bootstrapDatabase(config)
  try {
    const resolved = await resolveNodeRef(db, [ObjectTypes.Document], ref)
    if (!resolved.ok) throw new CliError('not_found', describeRefFailure(ref, resolved))
    const node = resolved.node
    const pages = [
      node,
      ...(flags.descendants
        ? await new NodeRepository(db).descendants(node, [ObjectTypes.Document])
        : []),
    ]
    const covered = await coveredInMain(
      db,
      pages.map((page) => ({ key: page.key, does: 'publish' as const })),
    )
    if (covered)
      throw new CliError(
        'refused',
        `${covered.workflow} covers "${covered.page}": make the change in a workspace. Nothing was written.`,
        {
          hint: 'Use --workspace <name> in place of --merge, then `crombolo workspace send <name>`.',
        },
      )
    if (flags['dry-run']) return undefined
    const owner = await ownerHere(db)
    if (!owner) throw new CliError('refused', 'Sign in first: `crombolo login`.')
    return await openWorkspaceFor(db, config, node.text ?? node.key, owner)
  } finally {
    await db.close()
  }
}
