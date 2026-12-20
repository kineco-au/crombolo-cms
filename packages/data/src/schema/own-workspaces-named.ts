/**
 * Migration 147 — the workspace of one's own goes (story 670): each person's own unnamed
 * workspace holding changes becomes a named workspace of theirs, "<Name>'s changes, <date>",
 * dated the day of the upgrade; one holding nothing is removed. Comments written in one were
 * Main's and stay so. docs/workspaces.md.
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { Migration } from '../migrations.ts'
import { dropWorkspaceSchema } from '../repositories/workspaces.ts'
import { STATE_APPROVAL_NOTICES } from './approval-notices.ts'

export const STATE_OWN_WORKSPACES_NAMED = '{9b1d6e37-0147-4c2a-8d5f-3e7a2c9b0147}'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Priya Nair's changes, 19 Dec 2026": a migrated workspace's name, by the day it ran. Pure. */
export const ownWorkspaceName = (person: string, at: Date): string =>
  `${person}'s changes, ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`

/** The rows that make a workspace hold something: a change, or work that names it. */
const HOLDING = [
  'content_version',
  'workspace_pending',
  'workspace_schedule',
  'content_schedule',
  'translation_job',
  'workspace_request',
] as const

/** What the workspace holds besides its schema: pages, media, Library items and their rows. */
async function holdsChanges(db: Db, id: number): Promise<boolean> {
  for (const table of HOLDING) {
    const row = await db.q
      .selectFrom(table)
      .select('workspace_id')
      .where('workspace_id', '=', id)
      .limit(1)
      .executeTakeFirst()
    if (row) return true
  }
  const made = await db.q
    .selectFrom('node')
    .select('id')
    .where('workspace_id', '=', id)
    .where('id', 'not in', (eb) =>
      eb.selectFrom('content_type').select('node_id').where('workspace_id', '=', id),
    )
    .where('id', 'not in', (eb) =>
      eb.selectFrom('data_type').select('node_id').where('workspace_id', '=', id),
    )
    .limit(1)
    .executeTakeFirst()
  if (made) return true
  const files = await db.q
    .selectFrom('workspace_file')
    .select(['base_hash', 'hash'])
    .where('workspace_id', '=', id)
    .execute()
  return files.some((f) => (f.base_hash ?? null) !== (f.hash ?? null))
}

/** An empty one goes, with the copy of the schema it took as it opened. */
async function remove(db: Db, id: number): Promise<void> {
  for (const table of [
    'property_value',
    'workspace_document_culture',
    'workspace_document',
    'workspace_member',
    'workspace_group',
    'workspace_link',
    'workspace_conflict_raised',
    'workspace_mark',
    'workspace_handover',
    'change_source_staged',
  ] as const)
    await db.q.deleteFrom(table).where('workspace_id', '=', id).execute()
  await dropWorkspaceSchema(db, id)
  await db.q.deleteFrom('workspace').where('id', '=', id).execute()
}

export const ownWorkspacesNamedMigration: Migration = {
  from: STATE_APPROVAL_NOTICES,
  to: STATE_OWN_WORKSPACES_NAMED,
  name: 'NameOwnWorkspaces',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const now = new Date()
    const own = await db.q
      .selectFrom('workspace as w')
      .leftJoin('user_account as u', 'u.key', 'w.owner_key')
      .select(['w.id', 'w.name', 'u.user_name'])
      .where('w.personal', '=', db.dialect.boolValue(true) as boolean)
      .execute()
    for (const row of own) {
      const id = Number(row.id)
      if (!(await holdsChanges(db, id))) {
        await remove(db, id)
        continue
      }
      const person = row.user_name
        ? String(row.user_name)
        : String(row.name).replace(/^Changes by /, '')
      await db.q
        .updateTable('workspace')
        .set({
          name: ownWorkspaceName(person, now),
          personal: db.dialect.boolValue(false) as boolean,
          updated_at: DbDate.toDb(now),
        })
        .where('id', '=', id)
        .execute()
    }
  },
}
