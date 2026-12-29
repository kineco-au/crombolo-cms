/**
 * The environments a site's values may vary for (story 387): the copies of the site
 * that exist, as `environments` in `schema/schema.ts` lists them. Synced
 * with the schema, so every copy edits the same set. docs/environments.md.
 */
import type { Db } from './database.ts'
import { putKeyValue } from './key-value.ts'

export const ENVIRONMENTS_KEY = 'crombolo:environments'

/** The environments the schema names, in its order; none when it names none. */
export async function readEnvironments(db: Db): Promise<string[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', ENVIRONMENTS_KEY)
    .execute()
  try {
    const parsed = JSON.parse(String(rows[0]?.value ?? '[]')) as unknown
    return Array.isArray(parsed) ? parsed.filter((n): n is string => typeof n === 'string') : []
  } catch {
    return []
  }
}

/** Stores the list; answers what it was before. */
export async function writeEnvironments(db: Db, names: readonly string[]): Promise<string[]> {
  return db.transaction(async (tx) => {
    const before = await readEnvironments(tx)
    const value = JSON.stringify([...names])
    await putKeyValue(tx, ENVIRONMENTS_KEY, value)
    return before
  })
}
