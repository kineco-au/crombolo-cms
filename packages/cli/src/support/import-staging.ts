/**
 * Story 695: an import carrying what a workflow covers, or any import under Main merge-only,
 * is staged whole into a workspace and sent for approval. Its flags, its output fields, its
 * words, and the stager a command in the site's folder uses.
 */

import type { CromboloConfig, ServerHandle } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { importStager } from '../operations/import-stager.ts'
import { signedInPerson } from './acting.ts'
import { choiceFlag, choicesOf } from './merge-choices.ts'
import type { Io } from './site.ts'

export const skipWorkflowsFlag = Flags.boolean({
  summary:
    'write everything to Main without approval, rather than a workspace; administrators only',
})

/** Story 700: an import nothing covers, merged at once under Main merge-only. */
export const mergeFlag = Flags.boolean({
  summary:
    'when Main takes changes only by a merge and no workflow covers the import, merge it into Main at once',
})

export const importWorkspaceFlags = {
  workspace: Flags.string({
    summary:
      'the workspace the import goes into when a workflow covers it: a new one by this name, or one of yours still staged',
    helpValue: '<name>',
  }),
  editable: Flags.boolean({
    summary: 'open the workspace the import goes into to work in, rather than locked',
  }),
  choice: choiceFlag,
}

/** The workspace an import went into, and the request it was sent as. */
export const stagedFields = [
  {
    name: 'workspace',
    type: 'object',
    nullable: true,
    fields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
  {
    name: 'request',
    type: 'object',
    nullable: true,
    fields: [
      { name: 'key', type: 'string' },
      { name: 'workflows', type: 'array', items: { type: 'string' } },
    ],
  },
  {
    name: 'notSent',
    type: 'object',
    nullable: true,
    fields: [
      { name: 'message', type: 'string' },
      { name: 'items', type: 'array', items: { type: 'string' } },
    ],
  },
  {
    name: 'merged',
    type: 'object',
    nullable: true,
    fields: [{ name: 'changeId', type: 'string' }],
  },
] as const

/** A page, media or Library item or file a workflow covers, as the check names it. */
export interface Covered {
  key: string
  name: string
  workflow: string
}

/** What a staged import answers, as the site's routes give it. */
export interface StagedAnswer {
  workspace: { key: string; name: string } | null
  request: { key: string; workflows: string[] } | null
  notSent?: { message: string; items: string[] } | null
  notStaged?: string[]
  /** Story 700: merged into Main at once. */
  merged?: { changeId: string } | null
}

/** Refuses `--skip-workflows` to someone signed in who is not an administrator. */
export function maySkipWorkflows(skip: boolean | undefined): void {
  const person = signedInPerson()
  if (skip && person && !person.isAdmin)
    throw new CliError('refused', 'Only an administrator can skip the workflows.', {
      hint: 'Leave out --skip-workflows: the import goes into a workspace and is sent for approval.',
    })
}

/** Before an import: each item a workflow covers on a line, then where the import goes. */
export function sayCovered(io: Io, covered: readonly Covered[], skipped: boolean): void {
  if (covered.length === 0) return
  io.say('  Workflows cover these')
  for (const item of covered) io.say(`    ${item.name}  ${item.workflow}`)
  io.say(
    skipped
      ? '  Everything is written to Main without approval.'
      : '  The import goes into a workspace and is sent for approval.',
  )
}

const listed = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** After it: where it went, in the board's words. */
export function sayStaged(io: Io, staged: StagedAnswer): void {
  for (const path of staged.notStaged ?? []) io.warning(`  not staged  ${path}`)
  if (!staged.workspace) {
    io.say('  Nothing to import: this site has it already.')
    return
  }
  const name = staged.workspace.name
  if (staged.merged) {
    io.say(`\n  ${name} was merged into Main.`)
    return
  }
  if (staged.request) {
    io.say('\nSent for approval')
    io.say(
      `  ${name} is waiting for ${listed(staged.request.workflows)}. Main is unchanged until it is approved.`,
    )
    return
  }
  if (staged.notSent) {
    io.warning(`  ${staged.notSent.message}`)
    for (const item of staged.notSent.items) io.warning(`    ${item}`)
  }
  io.say(`\n  ${name} holds the import. Main is unchanged until it is merged.`)
}

/** As `-o json` gives them. */
export const stagedResult = (staged: StagedAnswer | null | undefined) => ({
  workspace: staged?.workspace ?? null,
  request: staged?.request ?? null,
  notSent: staged?.notSent ?? null,
  merged: staged?.merged ?? null,
})

/**
 * Stages for a command in the site's folder, as the person signed in, the site's administrator
 * or `owner`. Close it when done.
 */
export function localStager(
  config: CromboloConfig,
  asked: {
    workspace?: string
    editable?: boolean
    owner?: string
    server?: ServerHandle
    /** Story 696: `--choice` values, for the merge of the workspace it goes into. */
    choice?: readonly string[]
    /** Story 700: `--merge`. */
    merge?: boolean
  },
) {
  const { choice, ...rest } = asked
  const choices = choicesOf(choice)
  return importStager(config, { ...rest, ...(choices ? { choices } : {}) })
}

/** Story 707: under Main merge-only, the stager's server, for the import to share. */
export async function sharedServer(
  config: CromboloConfig,
  stager: ReturnType<typeof localStager>,
): Promise<{ server?: ServerHandle }> {
  return config.mainMergeOnly ? { server: await stager.server() } : {}
}

/** A staging refused, as the command line says it: nothing was staged. */
export async function orStagingRefused<T>(work: () => Promise<T>): Promise<T> {
  const { ImportStagingRefused } = await import('@crombolo/server')
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof ImportStagingRefused)) throw error
    throw new CliError(
      error.status === 403 ? 'auth' : 'refused',
      `${error.message} Nothing was staged.`,
      error.items.length > 0 ? { details: error.items } : {},
    )
  }
}
