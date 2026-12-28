/**
 * Story 1011: what a workspace has deleted, with all that goes with it, which is in it no more:
 * the one place its trees, lists, searches and writes ask. docs/workspaces.md, "How it is stored".
 */
import type { ExpressionBuilder } from 'kysely'
import type { Db } from '../database.ts'
import { sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import type { CoreTables } from '../tables.gen.ts'

export interface Gone {
  /** What goes, with all that is below each. */
  tops: number[]
  /** What was moved out from below one of those before it went, with all that is below each. */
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
  const pending = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .leftJoin('node as t', 't.id', 'p.target_parent_id')
    .select(['p.node_id', 'p.kind', 'n.path', 't.path as into'])
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', 'in', ['move', 'delete'])
    .orderBy('p.id')
    .execute()
  /** Each it moved, by where it went; null for one it deleted. */
  const did = new Map<number, string | null>()
  const goes = (path: string, seen = new Set<number>()): boolean => {
    for (const id of idsIn(path).reverse()) {
      const into = did.get(id)
      if (into === undefined) continue
      if (into === null) return true
      if (seen.has(id)) return false
      return goes(into, seen.add(id))
    }
    return false
  }
  const paths = new Map<number, string>()
  for (const { node_id, kind, path, into } of pending) {
    const id = Number(node_id)
    paths.set(id, String(path))
    if (kind === 'delete') did.set(id, null)
    // Nothing moves once it is gone, nor into what is.
    else if (!goes(String(path)) && !goes(String(into ?? ''))) did.set(id, String(into ?? ''))
  }
  const tops = [...did.keys()].filter((id) => goes(paths.get(id) as string))
  const top = new Set(tops)
  const kept = [...did.keys()].filter(
    (id) => !top.has(id) && idsIn(paths.get(id) as string).some((above) => top.has(above)),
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
