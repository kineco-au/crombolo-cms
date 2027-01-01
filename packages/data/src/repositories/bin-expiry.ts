/** When what is in the recycle bin goes by itself (story 1152). docs/changes.md, "What goes by itself". */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { putMissingKeyValue } from '../key-value.ts'
import { readKeyValue } from '../migrations.ts'
import { now as nowIn } from '../query.ts'

const DAY_MS = 86_400_000
/** The day items began to go by themselves on this site; absent where they don't. */
const EXPIRES_FROM = 'Crombolo.RecycleBin.ExpiresFrom'
/** Which server is at it, and until when nobody else is. */
const EXPIRING = 'Crombolo.RecycleBin.Expiring'

export async function binExpiresFrom(db: Db): Promise<Date | undefined> {
  const at = Date.parse((await readKeyValue(db, EXPIRES_FROM)) ?? '')
  return Number.isNaN(at) ? undefined : new Date(at)
}

/** Notes that items go by themselves from `now`, unless they do already; answers since when. */
export async function binExpiryBegins(db: Db, now: Date): Promise<Date> {
  const from = await binExpiresFrom(db)
  if (from) return from
  await putMissingKeyValue(db, EXPIRES_FROM, now.toISOString())
  return (await binExpiresFrom(db)) ?? now
}

/** Turned on again, the days are counted from then. */
export async function binExpiryEnds(db: Db): Promise<void> {
  if ((await readKeyValue(db, EXPIRES_FROM)) !== undefined)
    await db.q.deleteFrom('key_value').where('key', '=', EXPIRES_FROM).execute()
}

/** When an item goes: its days are counted from its deletion, or from `from` where that is later. Pure. */
export const goesFromBin = (trashedAt: Date | undefined, from: Date, days: number): Date =>
  new Date(Math.max(trashedAt?.getTime() ?? 0, from.getTime()) + days * DAY_MS)

export interface TopInBin {
  id: number
  key: string
  name: string | null
  objectType: string
  /** Absent where that was not recorded. */
  trashedAt?: Date
}

/** What was put in Main's recycle bins, and not what went there with it; or one of them. */
export async function topsInBin(db: Db, key?: string): Promise<TopInBin[]> {
  const rows = await db.q
    .selectFrom('node as n')
    .leftJoin('document as d', 'd.node_id', 'n.id')
    .select([
      'n.id',
      'n.unique_id',
      'n.text',
      'n.node_object_type',
      'n.trashed_date as folder_date',
      'd.trashed_date as item_date',
    ])
    .where('n.parent_id', 'in', [
      SystemNodes.ContentRecycleBin,
      SystemNodes.MediaRecycleBin,
      SystemNodes.ElementRecycleBin,
    ])
    .where('n.node_object_type', 'in', [
      ObjectTypes.Document,
      ObjectTypes.Media,
      ObjectTypes.Element,
      ObjectTypes.ElementContainer,
    ])
    .where('n.trashed', '=', db.dialect.boolValue(true) as boolean)
    .where('n.workspace_id', 'is', null)
    .$if(key !== undefined, (q) => q.where('n.unique_id', '=', normaliseUuid(key as string)))
    .orderBy('n.id')
    .execute()
  return rows.map((row) => {
    const trashedAt = DbDate.fromDb(row.item_date ?? row.folder_date)
    return {
      id: Number(row.id),
      key: normaliseUuid(String(row.unique_id)),
      name: (row.text as string | null) ?? null,
      objectType: normaliseUuid(String(row.node_object_type)),
      ...(trashedAt ? { trashedAt } : {}),
    }
  })
}

/**
 * How many of these, or of what went with them, have a version from after the deletion, as up to
 * 0.117 what was in the bin could be edited (story 1155).
 */
export async function changedInBinSince(db: Db, tops: readonly TopInBin[]): Promise<number> {
  const binned = new Map(
    tops.flatMap(({ id, trashedAt }) => (trashedAt ? [[String(id), trashedAt.getTime()]] : [])),
  )
  if (binned.size === 0) return 0
  const rows = await db.q
    .selectFrom('node as n')
    .innerJoin('content_version as v', 'v.node_id', 'n.id')
    .select(['n.path', ({ fn }) => fn.max('v.version_date').as('newest')])
    .where('n.trashed', '=', db.dialect.boolValue(true) as boolean)
    .where('n.workspace_id', 'is', null)
    .where('v.workspace_id', 'is', null)
    .groupBy(['n.id', 'n.path'])
    .execute()
  const changed = new Set<string>()
  for (const { path, newest } of rows) {
    const top = String(path)
      .split(',')
      .find((id) => binned.has(id))
    const at = DbDate.fromDb(newest)?.getTime()
    if (top && at && at > (binned.get(top) as number)) changed.add(top)
  }
  return changed.size
}

/** Takes or keeps the turn for one server, until `ms` from now; false while another has it. */
export async function takeBinTurn(db: Db, by: string, ms: number): Promise<boolean> {
  const held = await readKeyValue(db, EXPIRING)
  const turn = held ? (JSON.parse(held) as { by: string; until: number }) : undefined
  if (turn && turn.by !== by && turn.until > Date.now()) return false
  const value = JSON.stringify({ by, until: Date.now() + ms })
  if (held === undefined) {
    await putMissingKeyValue(db, EXPIRING, value)
    return (await readKeyValue(db, EXPIRING)) === value
  }
  const taken = await db.q
    .updateTable('key_value')
    .set({ value, update_date: nowIn(db) })
    .where('key', '=', EXPIRING)
    .where('value', '=', held)
    .executeTakeFirst()
  return Number(taken.numUpdatedRows) === 1
}

export async function leaveBinTurn(db: Db, by: string): Promise<void> {
  const held = await readKeyValue(db, EXPIRING)
  if (held && (JSON.parse(held) as { by: string }).by === by)
    await db.q
      .deleteFrom('key_value')
      .where('key', '=', EXPIRING)
      .where('value', '=', held)
      .execute()
}
