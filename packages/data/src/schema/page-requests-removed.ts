/**
 * Migration 152 — a page is no longer sent for approval on its own (story 692): the requests
 * that belong to a page go, with their stages and history, and a workspace's stay as they were.
 * Refused while one is still open, naming each; `crombolo upgrade check` names them first
 * (`pageRequestsOpen`). The audit log keeps who decided each, when and at which stage.
 * docs/workflows.md.
 */
import type { SchemaWorkflow } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_WEBHOOKS_IN_DATABASE } from './webhooks-in-database.ts'

export const STATE_PAGE_REQUESTS_REMOVED = '{5d2a9c71-0152-4e8b-a3f6-7c1e0b9d0152}'

/** A page's own request still open: its page, workflow and where it waits. */
export interface OpenPageRequest {
  key: string
  page: string
  workflow: string
  action: string
  state: string
  /** The stages it waits at, by name; none when approved and waiting for its time. */
  stages: string[]
}

/** "Terms" waits at Legal review in Policy sign-off. Pure. */
export function openPageRequestSays(open: OpenPageRequest): string {
  const where =
    open.stages.length > 0 ? `waits at ${open.stages.join(' and ')}` : 'waits for its time'
  return `"${open.page}" ${where} in ${open.workflow}`
}

/** Why the upgrade stops while any is open, naming each. Pure. */
export function openPageRequestsRefusal(open: readonly OpenPageRequest[]): string {
  return `A page's own request is still open: ${open.map(openPageRequestSays).join('; ')}. Approve, send back or withdraw each on the release before, then upgrade.`
}

/** Each page's own request still waiting or scheduled, oldest first, with its waiting stages. */
export async function pageRequestsOpen(db: Db): Promise<OpenPageRequest[]> {
  const rows = await db.q
    .selectFrom('approval_request as r')
    .leftJoin('node as n', 'n.unique_id', 'r.node_key')
    .select(['r.id', 'r.key', 'r.workflow', 'r.action', 'r.state', 'r.node_key', 'n.text'])
    .where('r.workspace_request_id', 'is', null)
    .where('r.node_key', 'is not', null)
    .where('r.state', 'in', ['waiting', 'scheduled'])
    .orderBy('r.requested_at')
    .execute()
  const out: OpenPageRequest[] = []
  for (const row of rows) {
    const workflow = (
      typeof row.workflow === 'string' ? JSON.parse(row.workflow) : row.workflow
    ) as SchemaWorkflow
    const steps =
      row.state === 'waiting'
        ? await db.q
            .selectFrom('approval_step')
            .select('stage')
            .where('request_id', '=', Number(row.id))
            .where('state', '=', 'waiting')
            .orderBy('id')
            .execute()
        : []
    out.push({
      key: String(row.key),
      page: row.text ? String(row.text) : String(row.node_key),
      workflow: workflow?.name ?? '',
      action: String(row.action),
      state: String(row.state),
      stages: steps.map(
        (s) => workflow?.stages?.find((st) => st.alias === s.stage)?.name ?? String(s.stage),
      ),
    })
  }
  return out
}

export const pageRequestsRemovedMigration: Migration = {
  from: STATE_WEBHOOKS_IN_DATABASE,
  to: STATE_PAGE_REQUESTS_REMOVED,
  name: 'RemoveRequestsForOnePage',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    const open = await pageRequestsOpen(db)
    if (open.length > 0) throw new Error(openPageRequestsRefusal(open))
    const ofPages = db.q
      .selectFrom('approval_request')
      .select('id')
      .where('workspace_request_id', 'is', null)
    await db.q.deleteFrom('approval_history').where('request_id', 'in', ofPages).execute()
    await db.q.deleteFrom('approval_step').where('request_id', 'in', ofPages).execute()
    await db.q.deleteFrom('approval_request').where('workspace_request_id', 'is', null).execute()
  },
}
