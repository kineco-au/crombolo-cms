/** The workspaces merged into a page (story 675), as its history (story 714) and its changes read them. */
import { normaliseUuid } from '@crombolo/core'
import { type Db, DbDate } from '@crombolo/data'
import { userNames, type Who } from './undo.ts'

export interface PageMerge {
  /** The merge's change, by its id. */
  id: string
  /** The merged workspace's name. */
  name: string
  at: Date
  /** Who merged it: its last approver, where it was approved, as its merge is made as its sender. */
  by: Who
  /** Who sent it for approval; null when nobody did. */
  sentBy: Who
  /** The page's newest event before the merge, and its newest after. */
  before: number | null
  after: number | null
  /** When it was set to go live. */
  publishAt: Date | null
}

export async function mergesOf(db: Db, key: string): Promise<PageMerge[]> {
  const rows = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select([
      'r.id',
      'r.name',
      'r.bundle_label',
      'r.finished_at',
      'r.started_at',
      'r.applied_by',
      'r.change_key',
      'c.before_event_id',
      'c.event_id',
    ])
    .where('c.node_key', '=', normaliseUuid(key))
    .where('r.change_kind', '=', 'merge')
    .where('r.status', '!=', 'failed')
    .execute()
  if (rows.length === 0) return []
  const changeKeys = rows.flatMap((row) => (row.change_key ? [String(row.change_key)] : []))
  const requests =
    changeKeys.length > 0
      ? await db.q
          .selectFrom('workspace_request')
          .select(['id', 'change_key', 'sent_by', 'publish_at'])
          .where('change_key', 'in', changeKeys)
          .where('asks', 'is', null)
          .execute()
      : []
  const decided =
    requests.length > 0
      ? await db.q
          .selectFrom('approval_history as h')
          .innerJoin('approval_request as a', 'a.id', 'h.request_id')
          .select(['a.workspace_request_id', 'h.kind', 'h.user_key'])
          .where(
            'a.workspace_request_id',
            'in',
            requests.map((r) => Number(r.id)),
          )
          .orderBy('h.id', 'desc')
          .execute()
      : []
  const people = await userNames(db, [
    ...rows.flatMap((row) => (row.applied_by ? [normaliseUuid(String(row.applied_by))] : [])),
    ...requests.map((r) => normaliseUuid(String(r.sent_by))),
    ...decided.flatMap((d) => (d.user_key ? [normaliseUuid(String(d.user_key))] : [])),
  ])
  const who = (person: unknown): Who => {
    if (!person) return null
    const personKey = normaliseUuid(String(person))
    return { key: personKey, name: people.get(personKey) ?? String(person) }
  }
  return rows.map((row) => {
    const request = requests.find((r) => String(r.change_key) === String(row.change_key))
    const steps = decided.filter((d) => Number(d.workspace_request_id) === Number(request?.id))
    const last = steps.find((d) => d.kind === 'approved' || d.kind === 'not-approved')
    // An administrator who merges one nobody sent has a request too, of that alone.
    const sent = steps.some((d) => d.kind !== 'not-approved')
    return {
      id: String(row.id),
      name: String(row.name ?? row.bundle_label ?? ''),
      at: DbDate.fromDb(row.finished_at ?? row.started_at) ?? new Date(0),
      by: who(last?.user_key ?? row.applied_by),
      sentBy: sent ? who(request?.sent_by) : null,
      before: row.before_event_id === null ? null : Number(row.before_event_id),
      after: row.event_id === null ? null : Number(row.event_id),
      publishAt: request ? (DbDate.fromDb(request.publish_at) ?? null) : null,
    }
  })
}

/** Whether a version of Main's, by its id, is one the merge wrote. */
export const inMerge = (merge: PageMerge, version: string): boolean => {
  const id = Number(version)
  return merge.after !== null && id <= merge.after && (merge.before === null || id > merge.before)
}
