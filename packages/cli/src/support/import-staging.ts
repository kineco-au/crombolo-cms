/**
 * Story 695: an import carrying what a workflow covers, or any import where Main takes changes only from a workspace,
 * is staged whole into a workspace and sent for approval. Its flags, its output fields, its
 * words, and the stager a command in the site's folder uses.
 */

import type {
  CromboloConfig,
  FilesDeleted,
  FileToDelete,
  KeepingEdits,
  ServerHandle,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { importStager } from '../operations/import-stager.ts'
import { signedInPerson } from './acting.ts'
import type { Io } from './site.ts'

export const skipWorkflowsFlag = Flags.boolean({
  summary:
    'write everything to Main without approval, rather than a workspace; administrators only',
})

/** Story 700: an import nothing covers, published at once where Main takes changes only from a workspace. */
export const toMainFlag = Flags.boolean({
  summary:
    'when Main takes changes only from a workspace and no workflow covers the import, publish it at once',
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
}

/** Story 837: the files an import into a workspace deletes. */
export const deleteFileFlag = Flags.string({
  summary:
    'with --workspace: delete this file under components/ too, unless it was changed there since; =<sha256> says what you last sent; repeatable',
  helpValue: '<path>[=<sha256>]',
  multiple: true,
})

/** Story 877: into the same workspace again. */
export const keepEditsFlag = Flags.boolean({
  summary:
    "with --workspace: update that workspace and keep what people changed in it, or stage nothing where they conflict; what the last import brought and this one doesn't goes back to Main's, so import everything each time",
})

/** Whether edits are kept, refused without a workspace to keep them in. */
export function keepsEdits(flags: {
  'keep-edits'?: boolean
  workspace?: string
  'skip-workflows'?: boolean
}): boolean {
  if (!flags['keep-edits']) return false
  if (!flags.workspace?.trim() || flags['skip-workflows'])
    throw new CliError('usage', '--keep-edits is for an import into a workspace.', {
      hint: 'Name one with --workspace, and leave out --skip-workflows.',
    })
  return true
}

/** What `--delete-file` named, refused without a workspace to delete them in. */
export function filesNamed(flags: {
  'delete-file'?: string[]
  workspace?: string
  'skip-workflows'?: boolean
}): FileToDelete[] {
  const named = flags['delete-file'] ?? []
  if (named.length === 0) return []
  if (!flags.workspace || flags['skip-workflows'])
    throw new CliError('usage', '--delete-file is for an import into a workspace.', {
      hint: 'Name one with --workspace, and leave out --skip-workflows.',
    })
  return named.map((one) => {
    const [path = '', hash, ...rest] = one.split('=')
    if (!path || rest.length > 0 || (hash !== undefined && !/^[0-9a-f]{64}$/i.test(hash)))
      throw new CliError('usage', `"${one}" is not <path> or <path>=<sha256>.`)
    return { path, ...(hash ? { hash } : {}) }
  })
}

/** Each file deleted, kept or gone, on a line. */
export function sayDeletes(io: Io, deletes: FilesDeleted | null | undefined): void {
  for (const path of deletes?.deleted ?? []) io.say(`  deletes  ${path}`)
  for (const { says } of deletes?.kept ?? []) io.warning(`  ${says}`)
  for (const path of deletes?.gone ?? []) io.say(`  gone     ${path}`)
}

/** Story 837: what became of the files `--delete-file` named; null without it. */
export const deletesField = {
  name: 'deletes',
  type: 'object',
  nullable: true,
  description:
    'with --delete-file: the files deleted, kept (each with why: changed, unknown or pages, and how many pages) and already gone',
  fields: [
    { name: 'deleted', type: 'array', items: { type: 'string' } },
    { name: 'kept', type: 'array', items: { type: 'object' } },
    { name: 'gone', type: 'array', items: { type: 'string' } },
  ],
} as const

const EDITED = {
  type: 'array',
  items: {
    type: 'object',
    fields: [
      { name: 'kind', type: 'string', enum: ['page', 'file'] },
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
    ],
  },
} as const

/** Story 877: what `--keep-edits` did, or with `--dry-run` would do. */
export const keepingFields = [
  {
    name: 'opened',
    type: 'boolean',
    nullable: true,
    description: 'with --keep-edits: it is in a new workspace; false where it updated one',
  },
  {
    name: 'replaced',
    type: 'boolean',
    nullable: true,
    description: 'with --keep-edits: the new workspace replaced one nobody had opened',
  },
  { name: 'kept', ...EDITED },
  { name: 'backToMain', ...EDITED },
] as const

export const keepingResult = (edits: KeepingEdits | null | undefined) => ({
  opened: edits?.opened ?? null,
  replaced: edits?.replaced ?? null,
  kept: edits?.kept ?? [],
  backToMain: edits?.backToMain ?? [],
})

/** Each page and file that kept its edits, or went back to Main's, on a line. */
function sayKept(io: Io, edits: KeepingEdits): void {
  for (const { name } of edits.kept) io.say(`  kept     ${name}, as edited in the workspace`)
  for (const { name } of edits.backToMain) io.say(`  as Main  ${name}`)
}

const nothingToImport = (notes: readonly string[] = []) =>
  notes.length > 0 ? '  Nothing else to import.' : '  Nothing to import: this site has it already.'

/** Story 877: what `--keep-edits` would do, in the words `changes stage` says it in. */
export function sayWouldKeep(
  io: Io,
  staging: KeepingEdits & { into: string | null; notes: string[] },
): void {
  sayKept(io, staging)
  for (const note of staging.notes) io.warning(`  ${note}`)
  const { into } = staging
  if (into === null) {
    io.say(nothingToImport(staging.notes))
    return
  }
  const would = staging.replaced
    ? `it replaces ${into}, which nobody has opened`
    : staging.opened
      ? `it opens ${into}`
      : `it updates ${into}, which is not sent for approval`
  io.say(`  Nothing was staged: without --dry-run ${would}.`)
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
    name: 'publishedToMain',
    type: 'object',
    nullable: true,
    fields: [{ name: 'changeId', type: 'string' }],
  },
  { name: 'notes', type: 'array', items: { type: 'string' } },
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
  notes?: string[]
  /** Story 700: published at once. */
  publishedToMain?: { changeId: string } | null
  /** Story 877: with `--keep-edits`. */
  edits?: KeepingEdits | null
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
export function sayCovered(
  io: Io,
  covered: readonly Covered[],
  skipped: boolean,
  edits?: KeepingEdits | null,
): void {
  if (covered.length === 0) return
  io.say('  Workflows cover these')
  for (const item of covered) io.say(`    ${item.name}  ${item.workflow}`)
  io.say(
    skipped
      ? '  Everything is written to Main without approval.'
      : edits && !edits.opened
        ? '  The import goes into a workspace.'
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
  for (const note of staged.notes ?? []) io.warning(`  ${note}`)
  const { edits } = staged
  if (edits) {
    sayKept(io, edits)
    if (staged.workspace) {
      const at = staged.workspace.name
      io.say(
        edits.replaced
          ? `  replaced ${at}, which nobody had opened`
          : edits.opened
            ? `  opened   ${at}`
            : `  updated  ${at}, which is not sent for approval`,
      )
    }
  }
  if (!staged.workspace) {
    io.say(nothingToImport(staged.notes))
    return
  }
  const name = staged.workspace.name
  if (staged.publishedToMain) {
    io.say(`\n  ${name} was published.`)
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
  io.say(`\n  ${name} holds the import. Main is unchanged until it is published.`)
}

/** As `-o json` gives them. */
export const stagedResult = (
  staged: StagedAnswer | null | undefined,
  /** Where nothing was staged. */
  notes: string[] = [],
) => ({
  workspace: staged?.workspace ?? null,
  request: staged?.request ?? null,
  notSent: staged?.notSent ?? null,
  publishedToMain: staged?.publishedToMain ?? null,
  notes: staged?.notes ?? notes,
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
    /** Story 700: `--to-main`. */
    toMain?: boolean
  },
) {
  return importStager(config, asked)
}

/** Story 707: where Main takes changes only from a workspace, the stager's server, for the import to share. */
export async function sharedServer(
  config: CromboloConfig,
  stager: ReturnType<typeof localStager>,
): Promise<{ server?: ServerHandle }> {
  return config.mainWorkspaceOnly ? { server: await stager.server() } : {}
}

/** A staging refused, as the command line says it: nothing was staged. */
export async function orStagingRefused<T>(work: () => Promise<T>): Promise<T> {
  const { ImportStagingRefused, StagingUnavailable } = await import('@crombolo/server')
  try {
    return await work()
  } catch (error) {
    if (error instanceof StagingUnavailable)
      throw new CliError('unavailable', error.message, { details: { code: error.code } })
    if (!(error instanceof ImportStagingRefused)) throw error
    throw new CliError(
      error.status === 403 ? 'auth' : 'refused',
      `${error.message} Nothing was staged.`,
      error.items.length > 0 ? { details: error.items } : {},
    )
  }
}
