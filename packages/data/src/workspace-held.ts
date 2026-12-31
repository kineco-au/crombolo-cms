/**
 * What a workspace has otherwise than Main, for a list or a search read in it (story 1120):
 * Main's items it changed or moved, and those it made. docs/workspaces.md, "Lists and searches".
 */
import type { DocumentAggregate } from '@crombolo/core'
import type { Db } from './database.ts'
import { type NodePlace, nodePlaces } from './node-places.ts'
import { type Expression, sql } from './query.ts'
import { DocumentRepository } from './repositories/documents.ts'
import { isOfType, NodeRepository, type NodeRow } from './repositories/nodes.ts'
import { placesIn, type WorkspacePlace } from './repositories/workspace-places.ts'
import { currentSchemaState } from './schema-state.ts'
import { escapeLike } from './search-text.ts'

export interface HeldItem {
  /** Named and ordered as the workspace has it. */
  node: NodeRow
  place: WorkspacePlace
  /** What a person's start and page permissions are asked of. */
  rights: NodePlace
  doc: DocumentAggregate
}

export interface Held {
  /** Each item whose rows in Main aren't as the workspace has it: left out of what is read there. */
  ids: number[]
  items: HeldItem[]
}

export async function heldIn(
  db: Db,
  workspace: number,
  kind: 'document' | 'media' | 'element',
  objectType: string,
): Promise<Held> {
  const nodes = new NodeRepository(db, { workspace })
  const ids = new Set<number>()
  const add = (rows: ReadonlyArray<{ id: unknown }>) => {
    for (const row of rows) ids.add(Number(row.id))
  }
  add(
    await db.q
      .selectFrom('workspace_document')
      .select('node_id as id')
      .where('workspace_id', '=', workspace)
      .execute(),
  )
  add(await db.q.selectFrom('node').select('id').where('workspace_id', '=', workspace).execute())
  // Main's of a key the workspace has its own of (story 436).
  add(
    await db.q
      .selectFrom('node as n')
      .innerJoin('node as own', 'own.unique_id', 'n.unique_id')
      .select('n.id')
      .where('own.workspace_id', '=', workspace)
      .where('n.workspace_id', 'is', null)
      .execute(),
  )
  const orders = new Map<number, number>()
  for (const row of await db.q
    .selectFrom('workspace_pending')
    .select(['node_id', 'sort_order'])
    .where('workspace_id', '=', workspace)
    .orderBy('id')
    .execute()) {
    ids.add(Number(row.node_id))
    if (row.sort_order !== null) orders.set(Number(row.node_id), Number(row.sort_order))
  }
  const places = await placesIn(db, workspace)
  for (const { path } of places.given.values())
    add(
      await db.q
        .selectFrom('node')
        .select('id')
        .where(sql<boolean>`path like ${`${escapeLike(path)},%`} escape '\\'`)
        .execute(),
    )

  const state = await currentSchemaState(db)
  const documents = new DocumentRepository(db, {
    kind,
    workspace,
    nodeState: { version: state.version, revision: state.revision },
  })
  const own = new Set<string>()
  const there = (await nodes.byIds([...ids])).filter(
    (node) => isOfType(node, objectType, workspace) && !places.of(node).gone,
  )
  for (const node of there) if (node.workspaceId === workspace) own.add(node.key)
  const rights = await nodePlaces(db, there, workspace)
  const items: HeldItem[] = []
  for (const node of await nodes.namedIn(there, workspace)) {
    if (node.workspaceId !== workspace && own.has(node.key)) continue
    const doc = await documents.load(node)
    if (doc)
      items.push({
        node: { ...node, sortOrder: orders.get(node.id) ?? node.sortOrder },
        place: places.standing(node),
        rights: rights.get(node.id) ?? { chain: [], trashed: true },
        doc,
      })
  }
  return { ids: [...ids], items }
}

/** Rows as a table of `id` and `k`, in one parameter however many there are. */
function rowsOf(
  db: Db,
  rows: ReadonlyArray<readonly [number, string]>,
  as: 'text' | 'date' | 'number',
) {
  const json = JSON.stringify(rows)
  if (db.dialect.name === 'postgres') {
    const type = sql.raw({ text: 'text', date: 'timestamptz', number: 'int' }[as])
    return sql`select (r.value ->> 0)::int as id, (r.value ->> 1)::${type} as k
      from jsonb_array_elements((${json}::text)::jsonb) as r(value)`
  }
  const k = sql`json_extract(r.value, '$[1]')`
  return sql`select json_extract(r.value, '$[0]') as id,
    ${as === 'number' ? sql`cast(${k} as integer)` : k} as k from json_each(${json}) as r`
}

/** Leaves out of a query of Main's what the workspace has otherwise. */
export const notHeld = (db: Db, held: Held, id: string) =>
  sql<boolean>`${sql.ref(id)} not in (select h.id from (${rowsOf(
    db,
    held.ids.map((each) => [each, ''] as const),
    'text',
  )}) as h)`

/** A page of Main's ids and the workspace's together, in the database's own order. */
export async function pageTogether(
  db: Db,
  main: Expression<unknown>,
  own: ReadonlyArray<readonly [number, string]>,
  options: { as: 'text' | 'date' | 'number'; dir: 'asc' | 'desc'; skip: number; take: number },
): Promise<number[]> {
  const dir = sql.raw(options.dir)
  const { rows } = await sql<{ id: unknown }>`
    select p.id from (
      select m.id, m.k from (${main}) as m
      union all select o.id, o.k from (${rowsOf(db, own, options.as)}) as o
    ) as p order by p.k ${dir}, p.id ${dir} limit ${options.take} offset ${options.skip}
  `.execute(db.q)
  return rows.map((row) => Number(row.id))
}
