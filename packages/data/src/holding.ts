/**
 * Story 636: a breaking upgrade announced to the servers still on an older release, held in
 * `key_value` beside the pause on editing. Each such server reads it on its poll, collects its
 * holding page while the database is still as it knows it, and says so under a key of its own;
 * the upgrade waits for that before it changes anything they read.
 */
import type { Db } from './database.ts'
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
}

/** What a server that stepped aside says: when, on which release, and what it holds. */
export interface HoldingAck {
  at: string
  release: string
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
