/** Story 1041: what an item in the recycle bin would come back without. docs/changes.md, "What is only in the recycle bin". */
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { WorkspaceRefusedError } from './workspace-refused.ts'

export interface BinLacks {
  /** The names of the types, its own or those of what is in the bin with it, that were removed. */
  types: string[]
  /** What it uses that is in the recycle bin too, by name. */
  uses: string[]
}

const KEY = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi

const branchOf = async (db: Db, top: Pick<NodeRow, 'id' | 'path'>) =>
  (
    await db.q
      .selectFrom('node')
      .select('id')
      .where('workspace_id', 'is', null)
      .where((eb) => eb.or([eb('id', '=', top.id), eb('path', 'like', `${top.path},%`)]))
      .execute()
  ).map((row) => Number(row.id))

/** The names of the types of an item, and of those below it, that were removed; not one a workspace has again. */
export async function typesRemoved(
  db: Db,
  top: Pick<NodeRow, 'id' | 'path'>,
  workspace?: number,
): Promise<string[]> {
  const names = new Set<string>()
  for (const ids of inChunks(await branchOf(db, top)))
    for (const row of await db.q
      .selectFrom('content as c')
      .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select(['t.alias', 'n.text', 'n.unique_id'])
      .distinct()
      .where('c.node_id', 'in', ids)
      .where('t.retired_at', 'is not', null)
      .execute()) {
      const again =
        workspace !== undefined &&
        (await db.q
          .selectFrom('content_type')
          .select('node_id')
          .where('workspace_id', '=', workspace)
          .where('origin_key', '=', row.unique_id)
          .executeTakeFirst())
      if (!again) names.add(row.text ?? String(row.alias))
    }
  return [...names].sort()
}

/** Why an item can't come out of the bin while its type is gone, and what to do first. */
export const typeRemovedSaid = (name: string, types: readonly string[]): string => {
  const [one, ...more] = types.map((type) => `"${type}"`)
  return `"${name}" can't be restored yet: ${
    more.length > 0 ? `its types ${[one, ...more].join(', ')} were` : `its type ${one} was`
  } removed. Undo the change that removed ${more.length > 0 ? 'them' : 'it'}, or add ${more.length > 0 ? 'them' : 'it'} again, then restore this.`
}

/** Nothing comes out of the bin with no type. */
export async function assertTypesThere(
  db: Db,
  top: Pick<NodeRow, 'id' | 'path' | 'key' | 'text'>,
  workspace?: number,
): Promise<void> {
  const types = await typesRemoved(db, top, workspace)
  if (types.length > 0) throw new WorkspaceRefusedError(typeRemovedSaid(top.text ?? top.key, types))
}

/** Asked of what an undo took out of the bin before it put the types back. */
export async function assertTypesBack(db: Db, keys: readonly string[]): Promise<void> {
  for (const node of await new NodeRepository(db, { mainOnly: true }).byKeys(keys))
    if (!node.trashed) await assertTypesThere(db, node)
}

/** What each of these items, in the bin by itself, lacks; one that lacks nothing is absent. */
export async function lackingInBin(
  db: Db,
  tops: ReadonlyArray<Pick<NodeRow, 'id' | 'path' | 'key'>>,
): Promise<Map<string, BinLacks>> {
  const out = new Map<string, BinLacks>()
  const nodes = new NodeRepository(db, { mainOnly: true })
  for (const top of tops) {
    const named = new Set<string>()
    for (const ids of inChunks(await branchOf(db, top)))
      for (const row of await db.q
        .selectFrom('property_value')
        .select(['varchar_value', 'text_value'])
        .where('node_id', 'in', ids)
        .where('workspace_id', 'is', null)
        .where('is_current', '=', db.dialect.boolValue(true))
        .execute())
        for (const key of `${row.varchar_value ?? ''} ${row.text_value ?? ''}`.match(KEY) ?? [])
          named.add(dashed(key))
    const uses = new Set<string>()
    for (const node of await nodes.byKeys([...named]))
      if (node.trashed && !`${node.path},`.startsWith(`${top.path},`))
        uses.add(node.text ?? node.key)
    const types = await typesRemoved(db, top)
    if (types.length > 0 || uses.size > 0) out.set(top.key, { types, uses: [...uses].sort() })
  }
  return out
}

const dashed = (key: string) =>
  key
    .replaceAll('-', '')
    .toLowerCase()
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
