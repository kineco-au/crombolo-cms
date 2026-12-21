/**
 * The approval workflows as last synced from `components/workflows/` (story 028),
 * each with its version, so a running node reads them without the files and a
 * sync can tell which changed. docs/workflows.md.
 */
import { type SchemaWorkflow, startStages } from '@crombolo/core'
import type { Db } from './database.ts'
import { now } from './query.ts'
import { ApprovalRepository } from './repositories/approvals.ts'
import { WorkspaceRequestRepository } from './repositories/workspace-requests.ts'

export const WORKFLOWS_KEY = 'crombolo:workflows'

export interface StoredWorkflow {
  workflow: SchemaWorkflow
  version: string
}

/** Stored workflows read leniently: anything unreadable is none. Pure. */
export function parseStoredWorkflows(value: string | undefined): StoredWorkflow[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed)
      ? parsed.filter(
          (w): w is StoredWorkflow =>
            !!w && typeof w === 'object' && 'workflow' in w && 'version' in w,
        )
      : []
  } catch {
    return []
  }
}

/** Every workflow kept, on or off: what the Workflows card lists and a sync compares. */
export async function readAllWorkflows(db: Db): Promise<StoredWorkflow[]> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', WORKFLOWS_KEY)
    .executeTakeFirst()
  return parseStoredWorkflows(row?.value ?? undefined)
}

/**
 * The workflows that apply (story 687): none while workflows are off for the site, and never
 * one whose file says `enabled: false`. Everything that covers, refuses or asks reads these.
 */
export async function readWorkflows(db: Db): Promise<StoredWorkflow[]> {
  if (!(await workflowsAreOn(db))) return []
  return (await readAllWorkflows(db)).filter((s) => s.workflow.enabled !== false)
}

/** Story 687: whether workflows are on for the site, and what set it. */
export const WORKFLOWS_SWITCH_KEY = 'crombolo:workflows-switch'

export interface WorkflowsSwitch {
  /** What applies: the configuration's setting where it has one, else the toggle. */
  on: boolean
  /** The toggle on the Workflows card, or `crombolo workflows off|on`. */
  toggle: boolean
  /** Set by `crombolo.config.ts` or the environment, which wins over the toggle. */
  fixed: boolean | null
}

/** The switch as stored, read leniently: anything unreadable is on. Pure. */
export function parseWorkflowsSwitch(value: string | undefined): WorkflowsSwitch {
  let stored: { toggle?: unknown; fixed?: unknown } = {}
  try {
    stored = value ? (JSON.parse(value) as typeof stored) : {}
  } catch {
    stored = {}
  }
  const toggle = stored.toggle !== false
  const fixed = typeof stored.fixed === 'boolean' ? stored.fixed : null
  return { on: fixed ?? toggle, toggle, fixed }
}

export async function readWorkflowsSwitch(db: Db): Promise<WorkflowsSwitch> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', WORKFLOWS_SWITCH_KEY)
    .executeTakeFirst()
  return parseWorkflowsSwitch(row?.value ?? undefined)
}

export const workflowsAreOn = async (db: Db): Promise<boolean> => (await readWorkflowsSwitch(db)).on

async function writeSwitch(db: Db, toggle: boolean, fixed: boolean | null): Promise<void> {
  const value = JSON.stringify({ toggle, ...(fixed === null ? {} : { fixed }) })
  const updated = await db.q
    .updateTable('key_value')
    .set({ value, update_date: now(db) })
    .where('key', '=', WORKFLOWS_SWITCH_KEY)
    .returning('key')
    .execute()
  if (updated.length === 0)
    await db.q
      .insertInto('key_value')
      .values({ key: WORKFLOWS_SWITCH_KEY, value, update_date: now(db) })
      .execute()
}

/** The toggle turned, keeping what the configuration fixes. */
export async function setWorkflowsToggle(db: Db, on: boolean): Promise<void> {
  const current = await readWorkflowsSwitch(db)
  await writeSwitch(db, on, current.fixed)
}

/**
 * What the configuration fixes, written as the server starts, so every node and command
 * reading the database agrees; `undefined` leaves it to the toggle.
 */
export async function fixWorkflowsSwitch(db: Db, fixed: boolean | undefined): Promise<void> {
  const current = await readWorkflowsSwitch(db)
  if (current.fixed === (fixed ?? null)) return
  await writeSwitch(db, current.toggle, fixed ?? null)
}

/** Stores the workflows; answers what was there before. */
export async function writeWorkflows(
  db: Db,
  workflows: readonly StoredWorkflow[],
): Promise<StoredWorkflow[]> {
  return db.transaction(async (tx) => {
    const before = await readAllWorkflows(tx)
    const value = JSON.stringify(workflows)
    const updated = await tx.q
      .updateTable('key_value')
      .set({ value, update_date: now(tx) })
      .where('key', '=', WORKFLOWS_KEY)
      .returning('key')
      .execute()
    if (updated.length === 0)
      await tx.q
        .insertInto('key_value')
        .values({ key: WORKFLOWS_KEY, value, update_date: now(tx) })
        .execute()
    return before
  })
}

export interface WorkflowSyncReport {
  /** Aliases whose meaning changed, or that are new or gone. */
  changed: string[]
  /** What `on-change` did to requests in flight, by request key. */
  requests: Array<{
    key: string
    workflow: string
    outcome: 'kept' | 'restarted' | 'withdrawn'
    /** Story 674: the workspace's request a part belongs to, by its key. */
    workspaceRequest?: string
  }>
}

/**
 * Stores the workflows and applies each changed one's `on-change` to the
 * requests in flight under it: `keep` leaves them on the version they started
 * with, `restart` starts them again from the first stage of the new one, and
 * `withdraw` ends them. A workflow that is gone covers nothing, so its requests
 * are withdrawn whatever it said: approving one would only publish a page its
 * author may publish already.
 */
export async function syncWorkflows(
  db: Db,
  workflows: readonly StoredWorkflow[],
): Promise<WorkflowSyncReport> {
  const report: WorkflowSyncReport = { changed: [], requests: [] }
  const before = await writeWorkflows(db, workflows)
  const identity = (w: SchemaWorkflow) => w.key ?? w.alias
  const previous = new Map(before.map((s) => [identity(s.workflow), s]))
  const current = new Map(workflows.map((s) => [identity(s.workflow), s]))
  for (const id of new Set([...previous.keys(), ...current.keys()])) {
    const was = previous.get(id)
    const now = current.get(id)
    if (was && now && was.version === now.version) continue
    report.changed.push((now ?? was)?.workflow.alias ?? id)
    const rule = now ? (now.workflow.onChange ?? 'keep') : 'withdraw'
    const comment = now ? 'the workflow changed' : 'the workflow was removed'
    // Story 705: each under its row's lock, read again there, as a decision takes it.
    for (const waiting of await new ApprovalRepository(db).waitingUnder(id)) {
      const outcome = await db.transaction(async (tx) => {
        const requests = new ApprovalRepository(tx)
        const request = await requests.locked(waiting.id)
        if (request?.state !== 'waiting' || request.workflowVersion === now?.version)
          return undefined
        if (rule === 'keep') return 'kept' as const
        if (rule === 'restart' && now) {
          await requests.rebase(request.id, now.workflow, now.version)
          for (const stage of startStages(now.workflow)) await requests.addStep(request.id, stage)
          await requests.record(request.id, { kind: 'restarted', comment: 'the workflow changed' })
          return 'restarted' as const
        }
        await requests.setState(request.id, 'withdrawn')
        await requests.record(request.id, { kind: 'withdrawn', comment })
        return 'withdrawn' as const
      })
      if (outcome) report.requests.push({ key: waiting.key, workflow: id, outcome })
    }
    // Story 674: a workspace's part, likewise; withdrawn, the whole workspace's request ends.
    // Story 705: the workspace's request's row first, then the part's.
    for (const waiting of await new ApprovalRepository(db).waitingPartsUnder(id)) {
      if (waiting.workspaceRequestId === null) continue
      const workspaceRequestId = waiting.workspaceRequestId
      const done = await db.transaction(async (tx) => {
        const requests = new ApprovalRepository(tx)
        const records = new WorkspaceRequestRepository(tx)
        const workspaceRequest = await records.locked(workspaceRequestId)
        if (workspaceRequest?.state !== 'waiting') return undefined
        const part = await requests.locked(waiting.id)
        if (part?.state !== 'waiting' || part.workflowVersion === now?.version) return undefined
        const said = { workflow: id, workspaceRequest: workspaceRequest.key }
        if (rule === 'keep') return { ...said, outcome: 'kept' as const }
        if (rule === 'restart' && now) {
          await requests.rebase(part.id, now.workflow, now.version)
          for (const stage of startStages(now.workflow)) await requests.addStep(part.id, stage)
          await requests.record(part.id, { kind: 'restarted', comment: 'the workflow changed' })
          return { ...said, outcome: 'restarted' as const }
        }
        for (const each of await requests.ofWorkspaceRequest(workspaceRequest.id)) {
          if (each.state !== 'waiting') continue
          await requests.setState(each.id, 'withdrawn')
          await requests.record(each.id, { kind: 'withdrawn', comment })
        }
        const name = (now ?? was)?.workflow.name ?? id
        await records.finish(
          workspaceRequest.id,
          'withdrawn',
          `Withdrawn: the workflow "${name}" ${now ? 'changed' : 'was removed'}.`,
        )
        return { ...said, outcome: 'withdrawn' as const }
      })
      if (done) report.requests.push({ key: waiting.key, ...done })
    }
  }
  return report
}
