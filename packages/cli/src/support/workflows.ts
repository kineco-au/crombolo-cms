/**
 * What the approval-workflow and webhook commands share (story 251): finding a
 * definition the site keeps, the user groups an approver may name, and what is
 * waiting on a workflow, read from the site's database only when it has one.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { hasSection } from '@crombolo/api-management/domain'
import type { SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalRepository,
  BUILT_IN_GROUPS,
  connect,
  type Db,
  UserGroupRepository,
} from '@crombolo/data'
import { DefinitionWriteError, setupPlacesOf, setupText, WORKFLOWS_DIR } from '@crombolo/schema'
import { type CromboloConfig, refuseWhereLocked } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'
import { definitionsThere, type ThereFlags } from './definitions-there.ts'
import { type Io, siteConfig } from './site.ts'
import { thereFlags } from './site-flags.ts'
import {
  commitDefinitionEdit,
  type DefinitionChange,
  type EditOutcome,
  editFlags,
  type LocalEditFlags,
  localOnly,
} from './type-edit.ts'
import { loadTypes, needSchemaDir, refuseProblems } from './types.ts'
import type { TypesConfig } from './workspace-types.ts'

/** Runs `work` on the site's database when it has one; undefined when it has none yet. */
export async function withSiteDb<T>(
  config: CromboloConfig,
  work: (db: Db) => Promise<T>,
): Promise<T | undefined> {
  if (
    config.dialect === 'sqlite' &&
    config.sqliteFile !== ':memory:' &&
    !existsSync(config.sqliteFile)
  )
    return undefined
  let db: Db
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  } catch {
    return undefined
  }
  try {
    return await work(db)
  } catch {
    return undefined
  } finally {
    await db.close()
  }
}

export interface FoundWorkflow {
  config: TypesConfig
  workflow: SchemaWorkflow
  file: string
  all: SchemaWorkflow[]
}

/** The site a `--profile` names, with its workflows; undefined where the command acts here. */
export async function workflowsThere(flags: ThereFlags): Promise<TypesConfig | undefined> {
  const there = await definitionsThere(flags, 'workflow')
  if (there) process.once('exit', () => rmSync(there.root, { recursive: true, force: true }))
  return there?.config
}

/** Every approval workflow the site keeps, with the config. */
export async function siteWorkflows(flags: ThereFlags = {}) {
  const config: TypesConfig = (await workflowsThere(flags)) ?? (await siteConfig())
  needSchemaDir(config)
  const loaded = loadTypes(config)
  refuseProblems(loaded.problems, config.schemaDir)
  return { config, loaded, workflows: loaded.set.workflows ?? [] }
}

/** The approval workflow an alias names. */
export async function findWorkflow(alias: string, flags: ThereFlags = {}): Promise<FoundWorkflow> {
  const { config, loaded, workflows } = await siteWorkflows(flags)
  const workflow = workflows.find((w) => w.alias.toLowerCase() === alias.toLowerCase())
  if (!workflow)
    throw new CliError('not_found', `The site has no approval workflow called "${alias}".`, {
      hint: '`crombolo workflows list` lists them.',
    })
  return {
    config,
    workflow,
    all: workflows,
    file:
      loaded.files.get(`workflow:${workflow.alias}`) ??
      join(config.componentsDir, WORKFLOWS_DIR, `${workflow.alias}.ts`),
  }
}

/** The user groups an approver may name: the built-in ones, the site's own, and this environment's. */
export async function knownGroups(config: CromboloConfig): Promise<Set<string>> {
  const groups = new Set<string>(BUILT_IN_GROUPS.map((g) => g.alias))
  for (const group of loadTypes(config).set.userGroups ?? []) groups.add(group.alias)
  const fromDb = await withSiteDb(config, async (db) =>
    (await new UserGroupRepository(db).all()).map((g) => g.alias),
  )
  for (const alias of fromDb ?? []) groups.add(alias)
  return groups
}

/** Refused, naming them, when a stage names a group the site does not have. */
export async function refuseUnknownApprovers(
  config: TypesConfig,
  workflow: SchemaWorkflow,
): Promise<void> {
  // The hosted site refuses one it lacks.
  if (config.there) return
  const groups = await knownGroups(config)
  const unknown = [...new Set(workflow.stages.flatMap((s) => s.approvers))].filter(
    (a) => !groups.has(a),
  )
  if (unknown.length > 0)
    throw new CliError(
      'refused',
      `Nothing was changed: there is no user group ${unknown.map((g) => `"${g}"`).join(', ')}.`,
      {
        hint: '`crombolo users groups list` lists them.',
      },
    )
}

/** How many workspaces wait on a workflow; undefined when the site has no database yet. */
export const openRequests = async (config: TypesConfig, workflow: SchemaWorkflow) =>
  config.there
    ? (await config.there.workflows()).waiting[workflow.alias]
    : withSiteDb(
        config,
        async (db) =>
          (await new ApprovalRepository(db).waitingPartsUnder(workflow.key ?? workflow.alias))
            .length,
      )

/** Story 693: a workspace in progress under a workflow, as the site's workflow route lists it. */
export interface InProgressRow {
  key: string
  name: string
  sentBy: string
  state: 'waiting' | 'sent-back' | 'approved' | 'scheduled'
  stages: Array<{ alias: string; name: string; approvals: number; needed: number }>
  sentAt: string
  publishAt: string | null
}

const STATE_WORDS = {
  waiting: 'Waiting',
  'sent-back': 'Sent back',
  approved: 'Approved',
  scheduled: 'Scheduled',
}

/** Story 693: a line for each workspace in progress: who sent it, its stage, its state, when. */
export function inProgressLine(row: InProgressRow): string {
  const stage =
    row.state === 'scheduled'
      ? 'Approved'
      : row.stages
          .map((s) =>
            row.state === 'waiting' ? `${s.name} · ${s.approvals} of ${s.needed}` : s.name,
          )
          .join(', ')
  const state =
    row.state === 'scheduled' && row.publishAt
      ? `Scheduled · ${row.publishAt.slice(0, 16).replace('T', ' ')}`
      : STATE_WORDS[row.state]
  return `    ${row.name.padEnd(24)} ${row.sentBy.padEnd(20)} ${stage.padEnd(20)} ${state.padEnd(16)} sent ${row.sentAt.slice(0, 10)}`
}

/**
 * Story 693: the workspaces in progress under a workflow, through the site's workflow route as
 * an administrator asks it; undefined where the site has no database yet or the person who
 * asks is not an administrator.
 */
export async function inProgressOf(
  config: TypesConfig,
  workflow: SchemaWorkflow,
): Promise<InProgressRow[] | undefined> {
  if (config.there) return config.there.inProgress(workflow.alias)
  const hasDb = await withSiteDb(config, async () => true)
  if (!hasDb) return undefined
  const { workSite } = await import('./work-site.ts')
  const site = await workSite({}).catch(() => undefined)
  if (!site) return undefined
  try {
    const response = await site.call('GET', `workflows/${encodeURIComponent(workflow.alias)}`)
    if (!response.ok) return undefined
    const read = (await response.json()) as { inProgress?: InProgressRow[] }
    return read.inProgress
  } catch {
    return undefined
  } finally {
    await site.close()
  }
}

/**
 * A workflow's file before and after a change, changed where it
 * differs, keeping its comments (story 503).
 */
export function workflowTexts(
  found: FoundWorkflow,
  next?: SchemaWorkflow,
): { current: string; next: string } {
  const current = readFileSync(found.file, 'utf8')
  if (!next) return { current, next: current }
  try {
    return {
      current,
      next: setupText(
        found.file,
        current,
        { kind: 'workflow', workflow: next },
        setupPlacesOf(loadTypes(found.config)),
      ),
    }
  } catch (error) {
    if (error instanceof DefinitionWriteError) throw new CliError('refused', error.message)
    throw error
  }
}

/** A stage requirement as typed: one, majority, all, or a number. */
export function requirementOf(value: string | undefined) {
  if (value === undefined) return undefined
  if (value === 'one' || value === 'majority' || value === 'all') return value
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1) return n
  throw new CliError(
    'usage',
    `--required is one, majority, all, or a number of approvers, not "${value}".`,
  )
}

/** Story 674: taken only to be refused, saying where workflows are set. */
export const workflowWorkspaceFlag = {
  workspace: Flags.string({
    summary: 'refused: workflows are set in Main',
    helpValue: '<name>',
    hidden: true,
  }),
}

/** `--dry-run` and `--no-apply`, as every definition edit takes them. */
export const workflowEditFlags = {
  'dry-run': editFlags['dry-run'],
  'no-apply': editFlags['no-apply'],
  ...thereFlags,
  ...workflowWorkspaceFlag,
}

/**
 * Story 674: a workflow is changed in Main, never a workspace, by someone with Settings
 * (the command's section) and Code.
 */
export async function refuseWorkflowChange(flags: {
  workspace?: string
  profile?: string
}): Promise<void> {
  if (flags.workspace !== undefined)
    throw new CliError(
      'refused',
      'Workflows are set in Main, in Settings, never in a workspace: nothing was changed.',
      { hint: 'Leave out --workspace.' },
    )
  // The hosted site says who may.
  if (flags.profile !== undefined) return
  refuseWhereLocked(await siteConfig())
  const person = signedInPerson()
  if (person && !person.isAdmin && !hasSection(person, 'code'))
    throw new CliError(
      'refused',
      "Changing a workflow needs the Code section as well as Settings, which your groups don't give you.",
    )
}

const WHERE = /^\s*\S+\.ts(?: \([^)]*\))?: /

/** A workflow change committed as any definition is; a refusal says why without naming a file. */
export async function commitWorkflowEdit(
  io: Io,
  definition: DefinitionChange,
  change: string[],
  flags: LocalEditFlags,
): Promise<EditOutcome> {
  try {
    return await commitDefinitionEdit(io, definition, change, localOnly(flags))
  } catch (error) {
    if (!(error instanceof CliError) || !Array.isArray(error.details)) throw error
    throw new CliError(error.kind, error.message, {
      hint: error.hint,
      details: error.details.map((detail) =>
        typeof detail === 'string' ? detail.replace(WHERE, '') : detail,
      ),
    })
  }
}
