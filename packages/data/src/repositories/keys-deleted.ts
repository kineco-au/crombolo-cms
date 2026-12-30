/** Which of these keys were an item of Main's that was deleted for good, as its changes say (story 1110). */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'

const KEPT = 'pages/'

export async function keysDeleted(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
    const kept = await db.q
      .selectFrom('change_item')
      .select('path')
      .distinct()
      .where(
        'path',
        'in',
        some.map((key) => `${KEPT}${key}`),
      )
      .where('before_hash', 'is not', null)
      .execute()
    for (const { path } of kept) out.add(String(path).slice(KEPT.length))
    const binned = await db.q
      .selectFrom('content_transfer_change')
      .select('node_key')
      .distinct()
      .where('node_key', 'in', some)
      .where('action', '=', 'recycle')
      .execute()
    for (const { node_key } of binned) out.add(normaliseUuid(String(node_key)))
  }
  return out
}
