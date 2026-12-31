/**
 * The times pages and Library items had of their own before 0.118.0, read to be moved (story 1122).
 * Nothing sets one now. docs/workspaces.md, "Times moved at the upgrade".
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import type { ItemWithDraft } from './main-drafts.ts'

/** One item's times that say the same of each of its languages; null for the whole item. */
export interface PageTime {
  cultures: string[] | null
  publish: Date | null
  unpublish: Date | null
  /** The change that set it, where one did. */
  changeKey: string | null
}

export interface TimedItem extends ItemWithDraft {
  trashed: boolean
  times: PageTime[]
}

const KINDS: Readonly<Record<string, ItemWithDraft['kind']>> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
}

/** The items with a time, in Main or in a workspace, or only one of them. */
export async function itemsTimed(
  db: Db,
  { workspace = null, node }: { workspace?: number | null; node?: number } = {},
): Promise<TimedItem[]> {
  const rows = await db.q
    .selectFrom('content_schedule as s')
    .innerJoin('node as n', 'n.id', 's.node_id')
    .leftJoin('language as l', 'l.id', 's.language_id')
    .select(['s.node_id', 's.action', 's.date', 's.change_key', 'l.iso_code'])
    .select(['n.unique_id', 'n.text', 'n.node_object_type', 'n.trashed'])
    .where('s.workspace_id', workspace === null ? 'is' : '=', workspace)
    .$if(node !== undefined, (q) => q.where('s.node_id', '=', node as number))
    .orderBy('n.level')
    .orderBy('n.id')
    .orderBy('s.language_id')
    .orderBy('s.id')
    .execute()
  const items = new Map<number, TimedItem & { by: Map<string, PageTime> }>()
  for (const row of rows) {
    const kind = KINDS[normaliseUuid(String(row.node_object_type ?? ''))]
    if (!kind) continue
    const id = Number(row.node_id)
    const item = items.get(id) ?? {
      nodeId: id,
      key: normaliseUuid(String(row.unique_id)),
      name: String(row.text ?? ''),
      kind,
      trashed: fromDbBool(row.trashed),
      times: [],
      by: new Map(),
    }
    items.set(id, item)
    const culture = row.iso_code ?? ''
    const time = item.by.get(culture) ?? {
      cultures: culture ? [culture] : null,
      publish: null,
      unpublish: null,
      changeKey: null,
    }
    time[row.action === 'Release' ? 'publish' : 'unpublish'] =
      DbDate.fromDb(row.date) ?? new Date(0)
    time.changeKey ??= row.change_key
    item.by.set(culture, time)
  }
  return [...items.values()].map(({ by, ...item }) => ({
    ...item,
    times: together([...by.values()]),
  }))
}

/** Languages with the same times as one. Pure. */
function together(times: readonly PageTime[]): PageTime[] {
  const same = Map.groupBy(times, ({ cultures, publish, unpublish, changeKey }) =>
    [cultures === null, publish?.getTime(), unpublish?.getTime(), changeKey].join('|'),
  )
  return [...same.values()]
    .map((some) => ({
      ...(some[0] as PageTime),
      cultures: some[0]?.cultures === null ? null : some.flatMap((each) => each.cultures ?? []),
    }))
    .sort((a, b) => first(a) - first(b))
}

const first = ({ publish, unpublish }: PageTime) =>
  Math.min(...[publish, unpublish].flatMap((at) => (at ? [at.getTime()] : [])))

/** Takes the times off one item, in Main or in a workspace. */
export async function takeTimesOff(
  db: Db,
  nodeId: number,
  workspace: number | null = null,
): Promise<void> {
  await db.q
    .deleteFrom('content_schedule')
    .where('node_id', '=', nodeId)
    .where('workspace_id', workspace === null ? 'is' : '=', workspace)
    .execute()
  if (workspace !== null)
    await db.q
      .deleteFrom('workspace_schedule')
      .where('node_id', '=', nodeId)
      .where('workspace_id', '=', workspace)
      .execute()
}

/** The open workspaces that hold a time for one of their items, or the taking off of one. */
export async function workspacesTimed(db: Db): Promise<number[]> {
  const rows = await db.q
    .selectFrom('workspace')
    .select('id')
    .where('state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb('id', 'in', eb.selectFrom('workspace_schedule').select('workspace_id')),
        eb(
          'id',
          'in',
          eb
            .selectFrom('content_schedule')
            .select('workspace_id')
            .where('workspace_id', 'is not', null)
            .$castTo<{ workspace_id: number }>(),
        ),
      ]),
    )
    .orderBy('id')
    .execute()
  return rows.map((row) => Number(row.id))
}

/**
 * Who set an item's time: whoever applied the change that did, or as the audit log has it.
 * Undefined where neither says, or the site itself did.
 */
export async function timeSetBy(
  db: Db,
  item: Pick<ItemWithDraft, 'nodeId' | 'key'>,
  changeKey: string | null,
): Promise<{ key: string; name: string | null } | undefined> {
  if (changeKey) {
    const run = await db.q
      .selectFrom('content_transfer_run')
      .select(['applied_by', 'made_by'])
      .where('change_key', '=', changeKey)
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    const by = run?.applied_by ?? run?.made_by
    if (by) return { key: normaliseUuid(by), name: null }
  }
  // A time to publish was logged as a publish is: one that published wrote a version as well.
  const published = (
    await db.q
      .selectFrom('content_version')
      .select('version_date')
      .where('node_id', '=', item.nodeId)
      .where('workspace_id', 'is', null)
      .where('kind', '=', 'publish')
      .execute()
  ).map((row) => DbDate.fromDb(row.version_date)?.getTime() ?? 0)
  for (const entry of await db.q
    .selectFrom('audit_entry')
    .select(['action', 'detail', 'user_key', 'user_name', 'occurred_at'])
    .where('entity_key', '=', item.key)
    .where('action', 'in', ['Schedule', 'Publish'])
    .orderBy('id', 'desc')
    .execute()) {
    const at = DbDate.fromDb(entry.occurred_at)?.getTime() ?? 0
    if (entry.action === 'Publish' && published.some((then) => Math.abs(then - at) < 2_000))
      continue
    if (entry.action === 'Schedule' && entry.detail === 'Schedule cleared') continue
    return entry.user_key
      ? { key: normaliseUuid(entry.user_key), name: entry.user_name }
      : undefined
  }
  return undefined
}

/** Whoever last saved an item, or else last wrote it at all. */
export async function lastSavedBy(db: Db, nodeId: number): Promise<number | null> {
  const rows = await db.q
    .selectFrom('content_version')
    .select(['user_id', 'kind'])
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .where('user_id', 'is not', null)
    .orderBy('id', 'desc')
    .execute()
  const last = rows.find((row) => row.kind === 'save' || row.kind === 'rollback') ?? rows[0]
  return last?.user_id == null ? null : Number(last.user_id)
}
