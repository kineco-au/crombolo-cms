/**
 * What Settings, Commerce says of the shop's health (story 574), kept in `key_value`
 * so every node's answer is the same: failed calls counted per minute and per node, so
 * two nodes never write one row, each webhook topic's last arrival, and answers kept a
 * few minutes. No migration.
 */
import type { Db } from './database.ts'
import { now } from './query.ts'

export const COMMERCE_FAILURES_PREFIX = 'crombolo:commerce-failures:'
export const COMMERCE_ARRIVAL_PREFIX = 'crombolo:commerce-webhook:'
export const COMMERCE_KEPT_PREFIX = 'crombolo:commerce-kept:'

export interface CommerceFailure {
  call: string
  message: string
  /** ISO time. */
  at: string
}

export interface CommerceFailureMinute {
  count: number
  last?: CommerceFailure
}

const HOUR_MS = 60 * 60 * 1000

async function put(db: Db, key: string, value: string): Promise<void> {
  await db.transaction(async (tx) => {
    const updated = await tx.q
      .updateTable('key_value')
      .set({ value, update_date: now(tx) })
      .where('key', '=', key)
      .returning('key')
      .execute()
    if (updated.length === 0)
      await tx.q
        .insertInto('key_value')
        .values({ key, value, update_date: now(tx) })
        .execute()
  })
}

async function startingWith(db: Db, prefix: string) {
  return db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where('key', 'like', `${prefix}%`)
    .execute()
}

const parsed = <T>(value: string | null): T | null => {
  try {
    return value ? (JSON.parse(value) as T) : null
  } catch {
    return null
  }
}

/** The minute a time falls in, as its key part: `2026-12-14T10:05`. */
export const failureMinute = (at: Date): string => at.toISOString().slice(0, 16)

/** Adds one node's failures in a minute to what it already wrote for that minute. */
export async function addCommerceFailures(
  db: Db,
  node: string,
  minute: string,
  add: CommerceFailureMinute,
): Promise<void> {
  const key = `${COMMERCE_FAILURES_PREFIX}${minute}:${node}`
  const rows = await db.q.selectFrom('key_value').select('value').where('key', '=', key).execute()
  const held = parsed<CommerceFailureMinute>(rows[0]?.value ?? null) ?? { count: 0 }
  const last = add.last ?? held.last
  await put(db, key, JSON.stringify({ count: held.count + add.count, ...(last ? { last } : {}) }))
}

/** Every node's failures in the hour before `at`, and the latest; older minutes are removed. */
export async function commerceFailures(
  db: Db,
  at = new Date(),
): Promise<{ count: number; last?: CommerceFailure }> {
  const since = failureMinute(new Date(at.getTime() - HOUR_MS))
  let count = 0
  let last: CommerceFailure | undefined
  const old: string[] = []
  for (const row of await startingWith(db, COMMERCE_FAILURES_PREFIX)) {
    const minute = row.key.slice(
      COMMERCE_FAILURES_PREFIX.length,
      COMMERCE_FAILURES_PREFIX.length + 16,
    )
    if (minute < since) {
      old.push(row.key)
      continue
    }
    const held = parsed<CommerceFailureMinute>(row.value)
    if (!held) continue
    count += held.count
    if (held.last && (!last || held.last.at > last.at)) last = held.last
  }
  if (old.length > 0) await db.q.deleteFrom('key_value').where('key', 'in', old).execute()
  return { count, ...(last ? { last } : {}) }
}

/** Stamps a webhook topic's arrival. */
export async function stampCommerceArrival(db: Db, topic: string, at = new Date()): Promise<void> {
  await put(db, `${COMMERCE_ARRIVAL_PREFIX}${topic}`, at.toISOString())
}

/** Each topic's last arrival, ISO, by topic. */
export async function commerceArrivals(db: Db): Promise<Record<string, string>> {
  const arrivals: Record<string, string> = {}
  for (const row of await startingWith(db, COMMERCE_ARRIVAL_PREFIX))
    if (row.value) arrivals[row.key.slice(COMMERCE_ARRIVAL_PREFIX.length)] = row.value
  return arrivals
}

/** An answer kept with when it was made, by name. */
export async function keepCommerceAnswer(
  db: Db,
  name: string,
  value: unknown,
  at = new Date(),
): Promise<void> {
  await put(db, `${COMMERCE_KEPT_PREFIX}${name}`, JSON.stringify({ at: at.toISOString(), value }))
}

export async function keptCommerceAnswer<T>(
  db: Db,
  name: string,
): Promise<{ at: string; value: T } | null> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', `${COMMERCE_KEPT_PREFIX}${name}`)
    .execute()
  return parsed<{ at: string; value: T }>(rows[0]?.value ?? null)
}
