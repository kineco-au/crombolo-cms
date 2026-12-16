/**
 * Where a page stood before a write (story 594): its latest event, and what each language
 * served. A change keeps it, and reverting the change puts it back.
 */

import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'

/** What one language served, `culture` null for a page that does not vary; no event, not live. */
export interface ServedLanguage {
  languageId: number | null
  culture: string | null
  eventId: number | null
}

export interface PageMarkers {
  head: number | undefined
  /** The event the page serves as a whole, whose shared values it shows. */
  published: number | undefined
  served: ServedLanguage[]
}

/** A page a change made: nothing before it. */
export const NOTHING_BEFORE: PageMarkers = {
  head: undefined,
  published: undefined,
  served: [{ languageId: null, culture: null, eventId: null }],
}

export async function keepServed(
  db: Db,
  kept: ReadonlyArray<{ changeId: number; served: ServedLanguage }>,
): Promise<void> {
  for (const some of inChunks(kept))
    await db.q
      .insertInto('change_published_before')
      .values(
        some.map(({ changeId, served }) => ({
          change_id: changeId,
          language_id: served.languageId,
          event_id: served.eventId,
        })),
      )
      .execute()
}

/** What each change kept, by change; one made before migration 123 is not in it. */
export async function keptServed(
  db: Db,
  changeIds: readonly number[],
): Promise<Map<number, ServedLanguage[]>> {
  const kept = new Map<number, ServedLanguage[]>()
  for (let at = 0; at < changeIds.length; at += 500)
    for (const row of await db.q
      .selectFrom('change_published_before as b')
      .leftJoin('language as l', 'l.id', 'b.language_id')
      .select(['b.change_id', 'b.language_id', 'b.event_id', 'l.iso_code'])
      .where('b.change_id', 'in', changeIds.slice(at, at + 500))
      .execute()) {
      const id = Number(row.change_id)
      // A language removed since has nothing left to serve.
      const gone = row.language_id !== null && row.iso_code === null
      kept.set(id, [
        ...(kept.get(id) ?? []),
        {
          languageId: row.language_id === null ? null : Number(row.language_id),
          culture: row.iso_code === null ? null : String(row.iso_code),
          eventId: row.event_id === null || gone ? null : Number(row.event_id),
        },
      ])
    }
  return kept
}
