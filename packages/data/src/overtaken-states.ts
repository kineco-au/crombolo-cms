/**
 * What a site keeps when it goes to an earlier schema version: its types and fields are live at the
 * state it is now at, not waiting for the one that brought them. docs/schema-as-code.md, "since".
 */
import { appendCacheInstruction } from './cluster.ts'
import type { Db } from './database.ts'
import { allSchemaStates, compareStates, type SchemaStateRow } from './schema-state.ts'

/** Of a site's states, those it was at before `now` with a higher version. One only prepared never was. Pure. */
export const overtakenBy = (
  now: SchemaStateRow,
  states: readonly SchemaStateRow[],
): SchemaStateRow[] =>
  states.filter(
    (state) => state.status === 'current' && state.id < now.id && compareStates(state, now) > 0,
  )

/** Moves what overtaken states brought onto the newest current one. */
export async function moveOvertakenMarkers(db: Db): Promise<void> {
  const states = await allSchemaStates(db)
  const now = states.findLast(({ status }) => status === 'current')
  const overtaken = now ? overtakenBy(now, states).map(({ id }) => id) : []
  if (!now || overtaken.length === 0) return
  let moved = 0n
  for (const table of ['content_type', 'property_type'] as const) {
    const { numUpdatedRows } = await db.q
      .updateTable(table)
      .set({ since_state_id: now.id })
      .where('since_state_id', 'in', overtaken)
      .executeTakeFirst()
    moved += numUpdatedRows
  }
  // What is live is read again, by every server.
  if (moved > 0n) await appendCacheInstruction(db, { kind: 'content', payload: { types: true } })
}
