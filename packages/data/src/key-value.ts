/** Writing one row of `key_value` where others may be writing it first at the same moment (story 1042). */
import type { Db } from './database.ts'
import { now } from './query.ts'

/** Writes a setting, whether or not it is there. */
export async function putKeyValue(db: Db, key: string, value: string): Promise<void> {
  await db.q
    .insertInto('key_value')
    .values({ key, value, update_date: now(db) })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value, update_date: now(db) }))
    .execute()
}

/** Writes several settings, each named once, in one statement. */
export async function putKeyValues(
  db: Db,
  entries: ReadonlyArray<{ key: string; value: string }>,
): Promise<void> {
  if (entries.length === 0) return
  await db.q
    .insertInto('key_value')
    .values(entries.map((entry) => ({ ...entry, update_date: now(db) })))
    .onConflict((oc) =>
      oc.column('key').doUpdateSet((eb) => ({
        value: eb.ref('excluded.value'),
        update_date: eb.ref('excluded.update_date'),
      })),
    )
    .execute()
}

/** Writes a setting that is missing or empty, and leaves one that says something. */
export async function putMissingKeyValue(db: Db, key: string, value: string): Promise<void> {
  await db.q
    .insertInto('key_value')
    .values({ key, value, update_date: now(db) })
    .onConflict((oc) =>
      oc
        .column('key')
        .doUpdateSet({ value, update_date: now(db) })
        .where((eb) => eb.or([eb('key_value.value', 'is', null), eb('key_value.value', '=', '')])),
    )
    .execute()
}
