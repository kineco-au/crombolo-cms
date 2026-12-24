/**
 * Migration 164 — a workspace is published whole (story 793): each open workspace keeps the
 * pages only saved in it, which now go live with it, to say so once; and each page made in one
 * staged from another site and not live there stays down. docs/workspaces.md, "Open at the upgrade".
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { hasColumn, type Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_WORKSPACE_HOLDS } from './workspace-holds.ts'

export const STATE_WORKSPACE_NOW_LIVE = '{4b7d2f96-0164-4c1a-9e53-7a0c6d1b0164}'

const LIVE_KINDS = [
  ObjectTypes.Document,
  ObjectTypes.WorkspaceDocument,
  ObjectTypes.Element,
  ObjectTypes.WorkspaceElement,
]

export const workspaceNowLiveMigration: Migration = {
  from: STATE_WORKSPACE_HOLDS,
  to: STATE_WORKSPACE_NOW_LIVE,
  name: 'AddWorkspaceNowLive',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('workspace', 'now_live', db.dialect.types.text)
    await arrivedStaysDown(db)
    for (const held of await savedOnly(db))
      await db.q
        .updateTable('workspace')
        .set({ now_live: JSON.stringify({ pages: held.pages.map((p) => p.key) }) })
        .where('id', '=', held.id)
        .execute()
  },
}

/** A page made in a staged workspace and not published there was not live where it came from. */
async function arrivedStaysDown(db: Db): Promise<void> {
  const no = db.dialect.boolValue(false) as boolean
  const made = await db.q
    .selectFrom('workspace_document as wd')
    .innerJoin('workspace as w', 'w.id', 'wd.workspace_id')
    .innerJoin('node as n', 'n.id', 'wd.node_id')
    .select(['wd.workspace_id', 'wd.node_id', 'wd.published'])
    .where('w.state', '=', 'open')
    .where('w.staged_changes', 'is not', null)
    .where('wd.created', '=', db.dialect.boolValue(true) as boolean)
    .where('n.node_object_type', 'in', LIVE_KINDS)
    .execute()
  for (const { workspace_id, node_id, published } of made) {
    if (!truthy(published))
      await db.q
        .updateTable('workspace_document')
        .set({ base_published: no })
        .where('workspace_id', '=', workspace_id)
        .where('node_id', '=', node_id)
        .execute()
    await db.q
      .updateTable('workspace_document_culture')
      .set({ base_published: no })
      .where('workspace_id', '=', workspace_id)
      .where('node_id', '=', node_id)
      .where('published', '=', no)
      .execute()
  }
}

const truthy = (value: unknown) => value === true || Number(value) === 1

/** The pages each open workspace changed since it last published them there, which were not to go live. */
async function savedOnly(
  db: Db,
): Promise<Array<{ id: number; name: string; pages: Array<{ key: string; name: string }> }>> {
  const yes = db.dialect.boolValue(true) as boolean
  const rows = await db.q
    .selectFrom('workspace_document as wd')
    .innerJoin('workspace as w', 'w.id', 'wd.workspace_id')
    .innerJoin('node as n', 'n.id', 'wd.node_id')
    .select([
      'w.id',
      'w.name',
      'wd.node_id',
      'n.unique_id',
      'n.text',
      'wd.created',
      'wd.published',
      'wd.published_event_id',
      'w.staged_changes',
    ])
    .where('w.state', '=', 'open')
    .where('n.node_object_type', 'in', LIVE_KINDS)
    .orderBy('w.name')
    .orderBy('n.level')
    .orderBy('n.id')
    .execute()
  const out = new Map<
    number,
    { id: number; name: string; pages: Array<{ key: string; name: string }> }
  >()
  for (const row of rows) {
    const here = { workspace: Number(row.id), node: Number(row.node_id) }
    const live = truthy(row.published)
    if (!live && (!truthy(row.created) || row.staged_changes !== null)) continue
    const saved = await db.q
      .selectFrom('content_version')
      .select((eb) => eb.fn.max('id').as('id'))
      .where('node_id', '=', here.node)
      .where('workspace_id', '=', here.workspace)
      .where('kind', '=', 'save')
      .executeTakeFirst()
    if (!saved?.id) continue
    const languages = await db.q
      .selectFrom('workspace_document_culture')
      .select('node_id')
      .where('workspace_id', '=', here.workspace)
      .where('node_id', '=', here.node)
      .where('edited', '=', yes)
      .execute()
    if (Number(saved.id) < Number(row.published_event_id ?? 0) && languages.length === 0) continue
    const goes = await db.q
      .selectFrom('workspace_pending')
      .select('id')
      .where('workspace_id', '=', here.workspace)
      .where('node_id', '=', here.node)
      .where('kind', 'in', ['trash', 'delete'])
      .execute()
    if (goes.length > 0) continue
    const held = out.get(here.workspace) ?? {
      id: here.workspace,
      name: String(row.name),
      pages: [],
    }
    held.pages.push({
      key: normaliseUuid(String(row.unique_id)),
      name: String(row.text ?? ''),
    })
    out.set(here.workspace, held)
  }
  return [...out.values()]
}

/** Each open workspace holding pages only saved, which go live with it from this release. */
export async function workspacesNowLive(
  db: Db,
): Promise<Array<{ workspace: string; pages: string[] }>> {
  // SQLite reads a quoted name it has no column for as text, so the column is looked for.
  if (!(await hasColumn(db, 'workspace', 'now_live')))
    return (await savedOnly(db).catch(() => [])).map((held) => ({
      workspace: held.name,
      pages: held.pages.map((p) => p.name),
    }))
  const kept = await db.q
    .selectFrom('workspace')
    .select(['id', 'name', 'now_live'])
    .where('state', '=', 'open')
    .where('now_live', 'is not', null)
    .orderBy('name')
    .execute()
  const out: Array<{ workspace: string; pages: string[] }> = []
  for (const row of kept) {
    const { pages, said } = nowLiveOf(row.now_live)
    if (said || pages.length === 0) continue
    const names = await db.q
      .selectFrom('node')
      .select('text')
      .where('unique_id', 'in', pages)
      .where((eb) => eb.or([eb('workspace_id', 'is', null), eb('workspace_id', '=', row.id)]))
      .orderBy('level')
      .orderBy('id')
      .execute()
    out.push({ workspace: String(row.name), pages: names.map((n) => String(n.text ?? '')) })
  }
  return out
}

/** What a workspace open at the upgrade keeps to say. */
export function nowLiveOf(stored: string | null | undefined): { pages: string[]; said: boolean } {
  if (!stored) return { pages: [], said: true }
  const held = JSON.parse(stored) as { pages?: string[]; said?: boolean }
  return { pages: held.pages ?? [], said: held.said === true }
}
