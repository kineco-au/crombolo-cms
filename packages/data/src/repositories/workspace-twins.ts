/**
 * Story 1039: what a workspace made and Main then gains under the same key is one item from then
 * on: the workspace's own copy becomes its change of Main's. docs/workspaces.md, "How it is stored".
 */
import { normaliseUuid, ObjectTypes, SystemNodes, threeWay } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { type ContentKind, type DocumentRepository, deleteNodeRows } from './documents.ts'
import { NodeRepository, type NodeRow, SHARED_OBJECT_TYPES } from './nodes.ts'
import { keptApart } from './recast-fields.ts'
import { WorkspaceRepository } from './workspaces.ts'

const KIND_OF: Record<string, ContentKind> = {
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.WorkspaceDocumentBlueprint]: 'blueprint',
}

interface Twin {
  workspace: number
  own: NodeRow
  main: NodeRow
  kind: ContentKind
}

/** Each workspace's own copy of an item of Main's: of one kind and one type. Parents first. */
async function twinsOf(db: Db, keys: readonly string[]): Promise<Twin[]> {
  const out: Twin[] = []
  for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
    const rows = await db.q
      .selectFrom('node as own')
      .innerJoin('node as main', (join) =>
        join.onRef('main.unique_id', '=', 'own.unique_id').on('main.workspace_id', 'is', null),
      )
      .innerJoin('content as oc', 'oc.node_id', 'own.id')
      .innerJoin('content as mc', 'mc.node_id', 'main.id')
      .leftJoin('content_type as ot', 'ot.node_id', 'oc.content_type_id')
      .leftJoin('node as mt', 'mt.id', 'mc.content_type_id')
      .select([
        'own.id as own_id',
        'main.id as main_id',
        'oc.content_type_id as own_type',
        'mc.content_type_id as main_type',
        'ot.origin_key',
        'mt.unique_id as main_type_key',
      ])
      .where('own.unique_id', 'in', some)
      .where('own.workspace_id', 'is not', null)
      .execute()
    if (rows.length === 0) continue
    const nodes = new Map(
      (
        await new NodeRepository(db).byIds(
          rows.flatMap((row) => [Number(row.own_id), Number(row.main_id)]),
        )
      ).map((node) => [node.id, node]),
    )
    for (const row of rows) {
      const [own, main] = [nodes.get(Number(row.own_id)), nodes.get(Number(row.main_id))]
      const sameType =
        Number(row.own_type) === Number(row.main_type) ||
        (row.origin_key !== null &&
          normaliseUuid(String(row.origin_key)) === normaliseUuid(String(row.main_type_key)))
      if (!own?.workspaceId || !main || !sameType) continue
      if (SHARED_OBJECT_TYPES[own.objectType ?? ''] !== main.objectType) continue
      const kind = KIND_OF[own.objectType ?? '']
      if (kind) out.push({ workspace: own.workspaceId, own, main, kind })
    }
  }
  return out.sort((a, b) => a.own.level - b.own.level || a.own.id - b.own.id)
}

/**
 * Before what a workspace made joins Main's: what is in its own copy of an item of Main's goes into
 * Main's, as the copy goes once it is published.
 */
export async function intoMains(db: Db, nodeIds: readonly number[]): Promise<void> {
  const nodes = new NodeRepository(db)
  for (const some of inChunks(nodeIds)) {
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('node as own', 'own.id', 'n.parent_id')
      .innerJoin('node as main', (join) =>
        join.onRef('main.unique_id', '=', 'own.unique_id').on('main.workspace_id', 'is', null),
      )
      .select(['n.id', 'own.id as own_id', 'main.id as main_id'])
      .where('n.id', 'in', some)
      .where('own.workspace_id', 'is not', null)
      .orderBy('n.level')
      .execute()
    const going = new Set(nodeIds)
    for (const row of rows)
      if (!going.has(Number(row.own_id))) await nodes.move(Number(row.id), Number(row.main_id))
  }
}

/** Makes each open workspace's own copy of these items, which Main has just gained, a change of Main's. */
export async function settleTwins(
  db: Db,
  documents: DocumentRepository,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return
  const twins = await twinsOf(db, keys)
  for (const [workspace, own] of Map.groupBy(twins, (twin) => twin.workspace)) {
    const inPlace: Twin[] = []
    for (const twin of own) if (await settle(db, documents, twin)) inPlace.push(twin)
    await keepOrder(db, workspace, inPlace)
  }
}

/** Values written on a property only the workspace had are on Main's of it, where that is kept alike. */
async function valuesToMains(db: Db, workspace: number, nodeId: number): Promise<void> {
  const rows = await db.q
    .selectFrom('property_value as v')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('property_type as sp', 'sp.unique_id', 'p.origin_key')
    .innerJoin('data_type as sd', 'sd.node_id', 'sp.data_type_id')
    .select(['p.id', 'sp.id as main_id'])
    .distinct()
    .where('v.node_id', '=', nodeId)
    .where('v.workspace_id', '=', workspace)
    .whereRef('d.db_type', '=', 'sd.db_type')
    .whereRef('p.variations', '=', 'sp.variations')
    .execute()
  const apart = rows.length > 0 ? await keptApart(db, workspace) : new Set()
  for (const row of rows.filter(({ id }) => !apart.has(Number(id))))
    await db.q
      .updateTable('property_value')
      .set({ property_type_id: Number(row.main_id) })
      .where('node_id', '=', nodeId)
      .where('workspace_id', '=', workspace)
      .where('property_type_id', '=', Number(row.id))
      .execute()
}

/** The workspace's copy is no more: its versions, comments, times and what is in it are of Main's item. */
async function copyToMains(db: Db, { workspace, own, main }: Twin): Promise<void> {
  for (const table of ['content_version', 'content_version_record', 'property_value'] as const)
    await db.q.updateTable(table).set({ node_id: main.id }).where('node_id', '=', own.id).execute()
  for (const table of ['content_schedule', 'workspace_schedule', 'page_comment_thread'] as const)
    await db.q
      .updateTable(table)
      .set({ node_id: main.id })
      .where('node_id', '=', own.id)
      .where('workspace_id', '=', workspace)
      .execute()
  for (const column of ['target_parent_id', 'base_parent_id'] as const)
    await db.q
      .updateTable('workspace_pending')
      .set({ [column]: main.id })
      .where('workspace_id', '=', workspace)
      .where(column, '=', own.id)
      .execute()
  const below = await db.q.selectFrom('node').select('id').where('parent_id', '=', own.id).execute()
  for (const { id } of below) await new NodeRepository(db).move(Number(id), main.id)
  await deleteNodeRows(db, { ids: [own.id] })
}

/** What the workspace has live, named and open to whom, over the row its change of Main's began with. */
async function standingOf(db: Db, { workspace, own }: Twin) {
  const [document, languages] = [
    await db.q
      .selectFrom('workspace_document')
      .selectAll()
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', own.id)
      .executeTakeFirstOrThrow(),
    await db.q
      .selectFrom('workspace_document_culture')
      .selectAll()
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', own.id)
      .execute(),
  ]
  return async (nodeId: number) => {
    await db.q
      .updateTable('workspace_document')
      .set({
        edited: document.edited,
        ...(fromDbBool(document.published)
          ? { published: document.published, published_event_id: document.published_event_id }
          : {}),
        ...(document.access === null ? {} : { access: document.access, base_access: 'null' }),
      })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', nodeId)
      .execute()
    for (const row of languages) {
      const { name, available, edited, published, published_event_id, published_name } = row
      const changed = await db.q
        .updateTable('workspace_document_culture')
        .set({
          name,
          available,
          edited,
          ...(fromDbBool(published) ? { published, published_event_id, published_name } : {}),
        })
        .where('workspace_id', '=', workspace)
        .where('node_id', '=', nodeId)
        .where('language_id', '=', row.language_id)
        .executeTakeFirst()
      if (Number(changed.numUpdatedRows) === 0)
        await db.q
          .insertInto('workspace_document_culture')
          .values({ ...row, node_id: nodeId })
          .execute()
    }
  }
}

/** The folder of Main's a Library item staged in the workspace is to go in, where Main has it. */
async function filedIn(db: Db, { workspace, own }: Twin): Promise<number | undefined> {
  const staged = (await new WorkspaceRepository(db).byId(workspace))?.stagedChanges ?? []
  const filed = staged
    .flatMap((change) => change.filed ?? [])
    .findLast((item) => normaliseUuid(item.key) === normaliseUuid(own.key))
  const folder = filed?.folders.at(-1)
  if (!folder) return undefined
  const node = await new NodeRepository(db).byKey(folder.key)
  return node && !node.trashed && node.workspaceId === null ? node.id : undefined
}

/**
 * Binned there, it still is; in another place than Main has it, that is a move for the publish to
 * ask about, which began where it leads as neither place came of the other. True where Main has it too.
 */
async function place(db: Db, twin: Twin, head: number | null): Promise<boolean> {
  const { workspace, own, main } = twin
  const waiting = await db.q
    .selectFrom('workspace_pending')
    .select(['kind', 'user_id'])
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', own.id)
    .execute()
  const parentId =
    own.parentId === SystemNodes.Root ? ((await filedIn(db, twin)) ?? own.parentId) : own.parentId
  const binned = waiting.find((row) => row.kind === 'trash')
  const lost = waiting.some((row) => row.kind === 'orphaned')
  if (!binned && (lost || parentId === main.parentId)) return !lost
  await db.q
    .insertInto('workspace_pending')
    .values({
      workspace_id: workspace,
      node_id: main.id,
      kind: binned ? 'trash' : 'move',
      target_parent_id: binned ? null : parentId,
      sort_order: binned ? null : own.sortOrder,
      user_id: binned?.user_id ?? null,
      recorded_at: DbDate.toDb(new Date()),
      base_parent_id: binned ? main.parentId : parentId,
      base_sort_order: main.sortOrder,
      base_event_id: head,
      name: main.text,
    })
    .execute()
  return false
}

/** True where the workspace has it in the place Main does. */
async function settle(db: Db, documents: DocumentRepository, twin: Twin): Promise<boolean> {
  const { workspace, main, kind } = twin
  // As it is now: one it was in may have been made Main's just before.
  const own = await new NodeRepository(db).byId(twin.own.id)
  const here = documents.ofKind(kind).inWorkspace(workspace)
  const started = await db.q
    .selectFrom('workspace_document')
    .select('node_id')
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', main.id)
    .executeTakeFirst()
  const [merge] = own && !started ? await here.workspaceMergePages([own.id]) : []
  if (!own || merge?.twinNodeId !== main.id) return false
  const now = { ...twin, own }
  const stands = await standingOf(db, now)
  const inPlace = await place(db, now, merge.sharedHead)
  await valuesToMains(db, workspace, own.id)
  await copyToMains(db, now)
  await here.begin(main.key)
  await stands(main.id)
  // What each has otherwise is asked about, as neither came of the other.
  await here.compareWith(
    main.key,
    merge.fields.filter(
      ({ field, base, mine, theirs }) =>
        field !== '@access' && threeWay(mine, theirs, { value: base }) === 'ask',
    ),
  )
  return inPlace
}

/** The order the workspace had them in, where Main has them in another. */
async function keepOrder(db: Db, workspace: number, twins: readonly Twin[]): Promise<void> {
  for (const beside of Map.groupBy(twins, (t) => `${t.main.parentId}:${t.kind}`).values()) {
    const inOrder = (of: 'own' | 'main') =>
      beside.toSorted((a, b) => a[of].sortOrder - b[of].sortOrder || a[of].id - b[of].id)
    const sorted = await db.q
      .selectFrom('workspace_pending as p')
      .innerJoin('node as n', 'n.id', 'p.node_id')
      .select('p.id')
      .where('p.workspace_id', '=', workspace)
      .where('p.kind', '=', 'sort')
      .where('n.parent_id', '=', (beside[0] as Twin).main.parentId)
      .limit(1)
      .execute()
    const mains = inOrder('main')
    if (sorted.length === 0 && inOrder('own').every((twin, n) => twin === mains[n])) continue
    for (const { own, main } of beside)
      await db.q
        .insertInto('workspace_pending')
        .values({
          workspace_id: workspace,
          node_id: main.id,
          kind: 'sort',
          target_parent_id: null,
          sort_order: own.sortOrder,
          user_id: null,
          recorded_at: DbDate.toDb(new Date()),
          base_parent_id: main.parentId,
          base_sort_order: main.sortOrder,
          base_event_id: null,
          name: main.text,
        })
        .execute()
  }
}
