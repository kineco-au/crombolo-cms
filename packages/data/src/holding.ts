/**
 * Story 636: a breaking upgrade announced to the servers still on an older release, held in
 * `key_value` beside the pause on editing. Each such server reads it on its poll, collects its
 * holding page while the database is still as it knows it, and says so under a key of its own;
 * the upgrade waits for that before it changes anything they read.
 */
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { deleteKeyValue, readKeyValue, writeKeyValue } from './migrations.ts'
import { compareVersions } from './schema-state.ts'

export const HOLDING_KEY = 'Crombolo.Upgrade.Holding'

const ackKey = (nodeId: string) => `${HOLDING_KEY}.${nodeId}`

export interface HoldingAnnouncement {
  /** The release the upgrade brings: a server on an earlier one steps aside. */
  release: string
  /** The breaking steps it is about to run. */
  steps: string[]
  by: string | null
  at: string
  /** Which upgrade's it is, for a server's answer to name; none from a release before story 966. */
  id?: string
  /** Counts up while the upgrade that made it runs, and when it last did by the upgrade's clock. */
  beat?: number
  beatAt?: string
  /** The newest ledger row as it was made: a breaking step ledgered since is in. */
  ledger?: number
  /** A breaking step is in: it stands, and `done` once the upgrade is finished. */
  broken?: true
  done?: true
  /** What stood before it, which stands again if this one is dropped. */
  before?: HoldingAnnouncement
}

/** What a server that stepped aside says: when, on which release, and what it holds. */
export interface HoldingAck {
  at: string
  release: string
  /** The announcement it answers; none from a release before story 966. */
  to?: string
  /** The holding pages it collected, and their size with everything they use. */
  pages: number
  bytes: number
  /** Why it answers the built-in page instead, when it does. */
  fallback: string | null
}

/** Whether a server on `release` steps aside for an upgrade to `announced`. Pure. */
export const stepsAsideFor = (release: string, announced: HoldingAnnouncement): boolean =>
  compareVersions(release, announced.release) < 0

function parse<T>(value: string | undefined): T | undefined {
  if (!value) return undefined
  try {
    return JSON.parse(value) as T
  } catch {
    return undefined
  }
}

export async function announceHolding(db: Db, announcement: HoldingAnnouncement): Promise<void> {
  await writeKeyValue(db, HOLDING_KEY, JSON.stringify(announcement))
}

export async function readHoldingAnnouncement(db: Db): Promise<HoldingAnnouncement | undefined> {
  return parse<HoldingAnnouncement>(await readKeyValue(db, HOLDING_KEY))
}

/** Says that the upgrade is still there, unless its announcement was dropped or replaced. */
export async function beatHolding(db: Db, id: string): Promise<void> {
  await changeHolding(db, (now) =>
    now?.id === id
      ? { ...now, beat: (now.beat ?? 0) + 1, beatAt: new Date().toISOString() }
      : undefined,
  )
}

/** Drops the announcement `id`: what stood before it stands again. Answers whether it was there. */
export const dropHolding = (db: Db, id: string): Promise<boolean> =>
  changeHolding(db, (now) => (now?.id === id ? (now.before ?? '') : undefined))

/** Writes what `next` makes of the announcement, unless another was written meanwhile. */
async function changeHolding(
  db: Db,
  next: (now: HoldingAnnouncement | undefined) => HoldingAnnouncement | '' | undefined,
): Promise<boolean> {
  const kept = await readKeyValue(db, HOLDING_KEY)
  const value = next(parse<HoldingAnnouncement>(kept))
  if (value === undefined || kept === undefined) return false
  const { numUpdatedRows } = await db.q
    .updateTable('key_value')
    .set({ value: value === '' ? '' : JSON.stringify(value) })
    .where('key', '=', HOLDING_KEY)
    .where('value', '=', kept)
    .executeTakeFirst()
  return Number(numUpdatedRows) > 0
}

/** Whether the announcement stands whatever became of its upgrade: a breaking step is in. */
export async function holdingStands(
  db: Db,
  { by, at, id, broken, done, ledger }: HoldingAnnouncement,
): Promise<boolean> {
  if (broken || done) return true
  // One from a release before story 966 names who made it only until its steps are in.
  if (id === undefined && by === null) return true
  const since = db.q.selectFrom('migration_history').select('id').where('kind', '=', 'contract')
  const row = await (ledger === undefined
    ? since.where('applied_at', '>=', DbDate.toDb(new Date(at)))
    : since.where('id', '>', ledger)
  )
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}

/** Withdraws the announcement and forgets each server's answer to it. */
export async function endHolding(db: Db, nodeIds: readonly string[]): Promise<void> {
  await writeKeyValue(db, HOLDING_KEY, '')
  await forgetHoldingAcks(db, nodeIds)
}

export async function forgetHoldingAcks(db: Db, nodeIds: readonly string[]): Promise<void> {
  for (const nodeId of nodeIds) await deleteKeyValue(db, ackKey(nodeId))
}

export async function acknowledgeHolding(db: Db, nodeId: string, ack: HoldingAck): Promise<void> {
  await writeKeyValue(db, ackKey(nodeId), JSON.stringify(ack))
}

export async function readHoldingAck(db: Db, nodeId: string): Promise<HoldingAck | undefined> {
  return parse<HoldingAck>(await readKeyValue(db, ackKey(nodeId)))
}
