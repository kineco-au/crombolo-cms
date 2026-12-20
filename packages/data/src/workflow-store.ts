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

export async function readWorkflows(db: Db): Promise<StoredWorkflow[]> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', WORKFLOWS_KEY)
    .executeTakeFirst()
  return parseStoredWorkflows(row?.value ?? undefined)
}

/** Stores the workflows; answers what was there before. */
export async function writeWorkflows(
  db: Db,
  workflows: readonly StoredWorkflow[],
): Promise<StoredWorkflow[]> {
  return db.transaction(async (tx) => {
    const before = await readWorkflows(tx)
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
  const requests = new ApprovalRepository(db)
  for (const id of new Set([...previous.keys(), ...current.keys()])) {
    const was = previous.get(id)
    const now = current.get(id)
    if (was && now && was.version === now.version) continue
    report.changed.push((now ?? was)?.workflow.alias ?? id)
    const rule = now ? (now.workflow.onChange ?? 'keep') : 'withdraw'
    for (const request of await requests.waitingUnder(id)) {
      if (request.workflowVersion === now?.version) continue
      if (rule === 'keep') {
        report.requests.push({ key: request.key, workflow: id, outcome: 'kept' })
        continue
      }
      if (rule === 'restart' && now) {
        await requests.rebase(request.id, now.workflow, now.version)
        for (const stage of startStages(now.workflow)) await requests.addStep(request.id, stage)
        await requests.record(request.id, { kind: 'restarted', comment: 'the workflow changed' })
        report.requests.push({ key: request.key, workflow: id, outcome: 'restarted' })
        continue
      }
      await requests.setState(request.id, 'withdrawn')
      await requests.record(request.id, {
        kind: 'withdrawn',
        comment: now ? 'the workflow changed' : 'the workflow was removed',
      })
      report.requests.push({ key: request.key, workflow: id, outcome: 'withdrawn' })
    }
    // Story 674: a workspace's part, likewise; withdrawn, the whole workspace's request ends.
    for (const part of await requests.waitingPartsUnder(id)) {
      if (part.workflowVersion === now?.version || part.workspaceRequestId === null) continue
      const workspaceRequest = await new WorkspaceRequestRepository(db).byId(
        part.workspaceRequestId,
      )
      if (workspaceRequest?.state !== 'waiting') continue
      const said = { workflow: id, workspaceRequest: workspaceRequest.key }
      if (rule === 'keep') {
        report.requests.push({ key: part.key, ...said, outcome: 'kept' })
        continue
      }
      if (rule === 'restart' && now) {
        await requests.rebase(part.id, now.workflow, now.version)
        for (const stage of startStages(now.workflow)) await requests.addStep(part.id, stage)
        await requests.record(part.id, { kind: 'restarted', comment: 'the workflow changed' })
        report.requests.push({ key: part.key, ...said, outcome: 'restarted' })
        continue
      }
      const comment = now ? 'the workflow changed' : 'the workflow was removed'
      for (const each of await requests.ofWorkspaceRequest(workspaceRequest.id)) {
        if (each.state !== 'waiting') continue
        await requests.setState(each.id, 'withdrawn')
        await requests.record(each.id, { kind: 'withdrawn', comment })
      }
      const name = (now ?? was)?.workflow.name ?? id
      await new WorkspaceRequestRepository(db).finish(
        workspaceRequest.id,
        'withdrawn',
        `Withdrawn: the workflow "${name}" ${now ? 'changed' : 'was removed'}.`,
      )
      report.requests.push({ key: part.key, ...said, outcome: 'withdrawn' })
    }
  }
  return report
}
