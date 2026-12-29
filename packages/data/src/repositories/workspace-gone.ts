/**
 * Story 1011: what a workspace has deleted, with all that goes with it, which is in it no more:
 * the one place its trees, lists, searches and writes ask. docs/workspaces.md, "How it is stored".
 */
import type { ExpressionBuilder } from 'kysely'
import type { Db } from '../database.ts'
import { sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import type { CoreTables } from '../tables.gen.ts'
import { placesIn } from './workspace-places.ts'

export interface Gone {
  /** What goes, with all that is below each. */
  tops: number[]
  /** What was moved or binned out from below one of those, with all that is below each. */
  kept: number[]
  has(node: { path: string }): boolean
}

const idsIn = (path: string) => path.split(',').map(Number)

/** Undefined where it has deleted nothing of Main's, and for Main. */
export async function goneIn(db: Db, workspace: number | undefined): Promise<Gone | undefined> {
  if (workspace === undefined) return undefined
  const deleted = await db.q
    .selectFrom('workspace_pending')
    .select('node_id')
    .where('workspace_id', '=', workspace)
    .where('kind', '=', 'delete')
    .execute()
  if (deleted.length === 0) return undefined
  const places = await placesIn(db, workspace)
  const goes = (path: string) => places.of({ path }).gone
  const given = [...places.given]
  const tops = given.flatMap(([id, { path }]) => (goes(path) ? [id] : []))
  const top = new Set(tops)
  const kept = given.flatMap(([id, { path }]) =>
    !top.has(id) && idsIn(path).some((above) => top.has(above)) ? [id] : [],
  )
  return { tops, kept, has: (node) => goes(node.path) }
}

/** Of a query of nodes, those a workspace has not deleted. */
export const notGone = (gone: Gone | undefined) => (eb: ExpressionBuilder<CoreTables, 'node'>) => {
  if (!gone) return eb.lit(true)
  const { tops, kept } = gone
  const beneath = (path: string, above: string) =>
    sql<boolean>`${sql.ref(path)} || ',' like ${sql.ref(above)} || ',%'`
  return eb.and(
    [...inChunks(tops)].map((some) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('node as top')
            .select('top.id')
            .where('top.id', 'in', some)
            .where(beneath('node.path', 'top.path'))
            .$if(kept.length > 0, (q) =>
              q.where((w) =>
                w.and(
                  [...inChunks(kept)].map((out) =>
                    w.not(
                      w.exists(
                        w
                          .selectFrom('node as out')
                          .select('out.id')
                          .where('out.id', 'in', out)
                          .where(beneath('node.path', 'out.path'))
                          .where(beneath('out.path', 'top.path')),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ),
      ),
    ),
  )
}
