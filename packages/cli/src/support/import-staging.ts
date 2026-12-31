/**
 * Every import a command makes is staged whole, into the workspace named or as a change with no
 * workspace (story 1120), and sent for approval where a workflow covers it (story 695). Its
 * flags, its output fields, its words, and the stager a command in the site's folder uses.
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
import { changeField } from './change-commands.ts'
import { goneFlags } from './gone-flags.ts'
import { changeFlags } from './in-workspace.ts'
import type { Io } from './site.ts'
import {
  type NamedWorkspace,
  opensNew,
  type WorkspaceFlagValues,
  workspaceGiven,
  workspaceNamed,
} from './workspace-name.ts'

/** Where an import goes (story 1120): the workspace named, or a change of its own. */
export const importWorkspaceFlags = {
  ...changeFlags,
  editable: Flags.boolean({
    summary: 'with no workspace named: make a workspace to work in, rather than a change',
  }),
  ...goneFlags('to-main', 'skip-workflows'),
}

/** The workspace an import was given, by the flag or the environment; undefined for a change of its own. */
export function importInto(
  flags: WorkspaceFlagValues,
  asked: { command: string; argv: readonly string[] },
): NamedWorkspace {
  const given = workspaceGiven(flags)
  if (given.workspace !== undefined) return workspaceNamed(flags, { reading: false, ...asked })
  if (flags.new) throw new CliError('usage', '--new goes with --workspace <name>.')
  return given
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
export function keepsEdits(flags: { 'keep-edits'?: boolean; workspace?: string }): boolean {
  if (!flags['keep-edits']) return false
  if (!flags.workspace)
    throw new CliError('usage', '--keep-edits is for an import into a workspace.', {
      hint: 'Name one with --workspace.',
    })
  return true
}

/** What `--delete-file` named, refused without a workspace to delete them in. */
export function filesNamed(flags: {
  'delete-file'?: string[]
  workspace?: string
}): FileToDelete[] {
  const named = flags['delete-file'] ?? []
  if (named.length === 0) return []
  if (!flags.workspace)
    throw new CliError('usage', '--delete-file is for an import into a workspace.', {
      hint: 'Name one with --workspace.',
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

/** The workspace an import went into, or the change it made, and the request it was sent as. */
export const stagedFields = [
  { ...changeField, nullable: true, description: 'with no workspace named: the change it made' },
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
    name: 'staysDown',
    type: 'array',
    items: {
      type: 'object',
      fields: [
        { name: 'key', type: 'string' },
        { name: 'name', type: 'string' },
      ],
    },
    description: 'the pages live in it that are down here, and stay down',
  },
  {
    name: 'notStaged',
    type: 'array',
    items: { type: 'string' },
    description: 'the files it carries that were left out, by their path in it',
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
  /** Story 1120: where it is a change with no workspace. */
  change?: { id: string; name: string } | null
  staysDown?: Array<{ key: string; name: string }>
  /** Story 877: with `--keep-edits`. */
  edits?: KeepingEdits | null
}

/** Before an import: each item a workflow covers on a line, then where the import goes. */
export function sayCovered(io: Io, covered: readonly Covered[], edits?: KeepingEdits | null): void {
  if (covered.length === 0) return
  io.say('  Workflows cover these')
  for (const item of covered) io.say(`    ${item.name}  ${item.workflow}`)
  io.say(
    edits && !edits.opened
      ? '  The import goes into a workspace.'
      : '  They need approval before they are published.',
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
  sayDown(io, staged)
  const { change } = staged
  const name = staged.workspace.name
  const held = change ? `the change ${change.id}` : `the workspace "${name}"`
  if (staged.request) {
    io.say('\nSent for approval')
    io.say(
      `  ${name} is waiting for ${listed(staged.request.workflows)}. Main is unchanged until it is approved and published.`,
    )
    if (change) io.say(`  It is ${held}.`)
    return
  }
  if (staged.notSent) {
    io.warning(`  ${staged.notSent.message}`)
    for (const item of staged.notSent.items) io.warning(`    ${item}`)
  }
  const publish = change ? `changes publish ${change.id}` : `workspace publish "${name}"`
  io.say(`\nIn ${held}. Main is unchanged until \`crombolo ${publish}\`.`)
  if (change && staged.notSent)
    io.say(`  \`crombolo changes edit ${change.id}\` makes it a workspace, to settle that in.`)
}

/** Story 1120: what stays down here, with how it goes live too. */
function sayDown(io: Io, { staysDown = [], change, workspace }: StagedAnswer): void {
  if (staysDown.length === 0) return
  for (const { name } of staysDown) io.say(`  down     ${name}: it is down here and stays down`)
  const one = staysDown[0]?.key
  const brings = `\`crombolo content bring-back ${one} --workspace "${workspace?.name}"\``
  io.say(
    change
      ? `  To bring one back: \`crombolo changes edit ${change.id}\`, then ${brings}`
      : `  To bring one back: ${brings}`,
  )
}

/** As `-o json` gives them. */
export const stagedResult = (
  staged: StagedAnswer | null | undefined,
  /** Where nothing was staged. */
  notes: string[] = [],
  notStaged: string[] = [],
) => ({
  workspace: staged?.workspace ?? null,
  request: staged?.request ?? null,
  notSent: staged?.notSent ?? null,
  change: staged?.change ?? null,
  staysDown: staged?.staysDown ?? [],
  notStaged: staged?.notStaged ?? notStaged,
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
  },
) {
  return importStager(config, { ...asked, opens: opensNew() })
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
      error.status === 403 ? 'auth' : error.status === 404 ? 'not_found' : 'refused',
      `${error.message} Nothing was staged.`,
      error.items.length > 0 ? { details: error.items } : {},
    )
  }
}
