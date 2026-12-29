/**
 * What was done to the items of Main since a time beside editing them (story 986): where each stood
 * then, by the changes recorded and the audit log. docs/changes.md, "Edits since a time".
 */
import { type DocumentAggregate, normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { MOVED_OUT_OF_BIN } from './binned-from.ts'
import {
  ChangeRepository,
  ORDER_PREFIX,
  type PagePlace,
  PLACE_PREFIX,
  SCHEDULE_PREFIX,
  SIBLINGS_PREFIX,
} from './changes.ts'

const DELETED_PREFIX = 'pages/'
const LOGGED = ['Trash', 'Restore', 'Move', 'Delete'] as const

/** Where an item stood then, as far as anything says. */
export interface StoodThen {
  trashed: boolean
  /** Undefined where nothing kept it. */
  parentKey?: string | null
  published?: boolean
  /** In the bin then and out since, what it had been in before; undefined where nothing kept it. */
  binnedFrom?: string | null | undefined
}

export interface ChangedSince {
  stood: Map<string, StoodThen>
  /** Each deleted item as it was kept. */
  deleted: Map<string, DocumentAggregate & { kind?: string }>
  /** What the log says was moved, restored or deleted, by name. */
  logged: Map<string, { name: string; moved: boolean; restored: boolean; made: boolean }>
  schedules: Map<string, unknown>
  /** A parent's children, by its key or `root`: as they stood then, and as last put in order. */
  orders: Map<string, { before: string[]; after: string[] }>
  siblings: Map<string, string[]>
}

export async function itemsChangedSince(db: Db, at: Date): Promise<ChangedSince> {
  const from = DbDate.toDb(at)
  const prefixes = [PLACE_PREFIX, DELETED_PREFIX, SCHEDULE_PREFIX, ORDER_PREFIX, SIBLINGS_PREFIX]
  const holding = await db.q
    .selectFrom('content_transfer_run as r')
    .select(['r.id', 'r.started_at'])
    .where((eb) => eb.or([eb('r.started_at', '>=', from), eb('r.finished_at', '>=', from)]))
    .where((eb) =>
      eb.or([
        eb.exists(
          eb
            .selectFrom('change_item as i')
            .select('i.id')
            .whereRef('i.run_id', '=', 'r.id')
            .where((of) => of.or(prefixes.map((prefix) => of('i.path', 'like', `${prefix}%`)))),
        ),
        eb.exists(
          eb
            .selectFrom('content_transfer_change as c')
            .select('c.id')
            .whereRef('c.run_id', '=', 'r.id')
            .where('c.action', 'in', ['recycle', 'unrecycle']),
        ),
      ]),
    )
    .orderBy('r.started_at')
    .execute()
  const out: ChangedSince = {
    stood: new Map(),
    deleted: new Map(),
    logged: new Map(),
    schedules: new Map(),
    orders: new Map(),
    siblings: new Map(),
  }
  const first = (key: string, stood: StoodThen) => {
    if (!out.stood.has(key)) out.stood.set(key, stood)
  }
  const changes = new ChangeRepository(db)
  for (const { id } of holding) {
    const run = String(id)
    for (const item of await changes.itemsOf(run, { pages: true })) {
      const prefix = prefixes.find((each) => item.path.startsWith(each))
      if (!prefix) continue
      const key = item.path.slice(prefix.length)
      const [before, after] = [item.before, item.after].map((text) => JSON.parse(text ?? 'null'))
      if (prefix === SCHEDULE_PREFIX) out.schedules.set(normaliseUuid(key), after)
      else if (prefix === SIBLINGS_PREFIX) out.siblings.set(key, after)
      else if (prefix === ORDER_PREFIX)
        out.orders.set(key, { before: out.orders.get(key)?.before ?? before, after })
      else if (before && prefix === PLACE_PREFIX) {
        const { parentKey, published, trashed, binnedFrom } = before as PagePlace
        first(normaliseUuid(key), { trashed: trashed === true, parentKey, published, binnedFrom })
      } else if (before) {
        const was = before as DocumentAggregate & { kind?: string }
        out.deleted.set(normaliseUuid(key), was)
        first(normaliseUuid(key), {
          trashed: was.isTrashed === true,
          parentKey: was.parentKey,
          published: was.published,
        })
      }
    }
    const rows = await db.q
      .selectFrom('content_transfer_change')
      .select(['node_key', 'kind', 'action'])
      .where('run_id', '=', run)
      .where('action', 'in', ['recycle', 'unrecycle'])
      .execute()
    for (const row of rows) {
      const key = normaliseUuid(String(row.node_key))
      const was = out.deleted.get(key)
      if (was) out.deleted.set(key, { ...was, kind: String(row.kind) })
      first(key, { trashed: row.action === 'unrecycle' })
    }
  }
  const entries = await db.q
    .selectFrom('audit_entry')
    .select(['entity_key', 'entity_name', 'action', 'detail'])
    .where('occurred_at', '>', from)
    .where('entity_type', 'in', ['Document', 'Media', 'Element', 'ElementFolder'])
    .where('action', 'in', [...LOGGED, 'Create', 'CreateAndPublish'])
    .where((eb) =>
      eb.or([eb('detail', 'is', null), eb('detail', 'not like', 'In the workspace "%')]),
    )
    .orderBy('occurred_at')
    .orderBy('id')
    .execute()
  for (const { entity_key, entity_name, action, detail } of entries) {
    if (!entity_key) continue
    const key = normaliseUuid(String(entity_key))
    const known = out.logged.get(key)
    const outOfBin = action === 'Restore' || (action === 'Move' && detail === MOVED_OUT_OF_BIN)
    const made = known?.made === true || action.startsWith('Create')
    if (!known && !made) {
      // A change that began before then may say where it stood earlier still: the log tells which.
      const trashed = outOfBin || (action === 'Delete' && !out.stood.has(key))
      const stood = out.stood.get(key)
      if (action !== 'Move' && action !== 'Delete') out.stood.set(key, { ...stood, trashed })
      else if (!stood) out.stood.set(key, { trashed })
    }
    out.logged.set(key, {
      name: entity_name ?? known?.name ?? key,
      moved: known?.moved === true || action === 'Move',
      restored: known?.restored === true || outOfBin,
      made,
    })
  }
  return out
}
