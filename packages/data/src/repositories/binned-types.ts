/**
 * Stories 1026, 1041: an item in the recycle bin whose type is deleted waits there for it, and comes
 * out by no way until the type is back. docs/schema-as-code.md, "What is only in the recycle bin".
 */
import { normaliseUuid, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { placesIn } from './workspace-places.ts'
import { WorkspaceRefusedError } from './workspace-refused.ts'

type InBin = Pick<NodeRow, 'id' | 'path' | 'text'>

/** A deleted type, by name, and the first item of it: null for the one asked about, else its name. */
interface Missing {
  type: string
  item: string | null
  key: string
}

/** The keys of Main's types, those deleted left out. */
export async function typesThere(db: Db): Promise<Set<string>> {
  const rows = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .select('t.unique_id')
    .where('ct.workspace_id', 'is', null)
    .where('ct.retired_at', 'is', null)
    .execute()
  return new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))
}

/** Each deleted type of an item and of what is below it, once. */
async function typesMissing(
  db: Db,
  node: InBin,
  workspace?: number,
  there?: ReadonlySet<string>,
): Promise<Missing[]> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .leftJoin('content_type as own', (join) =>
      join
        .onRef('own.origin_key', '=', 't.unique_id')
        .on('own.workspace_id', '=', workspace ?? null),
    )
    .select(['n.id', 'n.text', 'n.unique_id', 't.text as type', 't.unique_id as type_key'])
    .where((eb) => eb.or([eb('n.id', '=', node.id), eb('n.path', 'like', `${node.path},%`)]))
    .$if(there === undefined, (q) =>
      q.where((eb) =>
        eb.or([
          eb('own.retired_at', 'is not', null),
          eb.and([eb('own.node_id', 'is', null), eb('ct.retired_at', 'is not', null)]),
        ]),
      ),
    )
    .orderBy('n.level')
    .orderBy('n.id')
    .execute()
  const out = new Map<string, Missing>()
  for (const row of rows) {
    const key = normaliseUuid(String(row.type_key))
    if (there?.has(key) || out.has(key)) continue
    out.set(key, {
      type: row.type ?? '',
      item: Number(row.id) === node.id ? null : (row.text ?? ''),
      key: normaliseUuid(String(row.unique_id)),
    })
  }
  return [...out.values()]
}

/** Why an item, or a folder, can't come out of the bin: its type, or one's below it, is deleted. */
export async function whyNotOutOfBin(
  db: Db,
  node: InBin,
  /** Whose types are asked, where it comes out in a workspace. */
  workspace?: number,
  /** The keys of the types there will be, where those are not the ones there now. */
  there?: ReadonlySet<string>,
): Promise<string | undefined> {
  const missing = await typesMissing(db, node, workspace, there)
  return missing.length > 0 ? waitsForTypes(node, missing) : undefined
}

/** The same, with the items below it that it names, and how it is said without them. */
export async function whyNotOutOfBinTold(
  db: Db,
  node: InBin,
): Promise<{ says: string; tells?: { keys: string[]; untold: string } } | undefined> {
  const missing = await typesMissing(db, node)
  if (missing.length === 0) return undefined
  const says = waitsForTypes(node, missing)
  const keys = missing.flatMap(({ item, key }) => (item === null ? [] : [key]))
  return keys.length > 0
    ? { says, tells: { keys, untold: waitsForTypes(node, missing, false) } }
    : { says }
}

function waitsForTypes(node: InBin, missing: readonly Missing[], named = true): string {
  const why = missing.map(({ type, item }) =>
    item === null
      ? `its type "${type}" has been deleted`
      : `${named ? `"${item}"` : 'an item'} in it is of the type "${type}", which has been deleted`,
  )
  const last = why.pop()
  const said = why.length > 0 ? `${why.join(', ')}, and ${last}` : last
  const back =
    missing.length > 1
      ? 'Bring the types back first: revert what deleted them, or make types of those names again.'
      : 'Bring the type back first: revert the change that deleted it, or make a type of that name again.'
  return `"${node.text ?? ''}" can’t be restored, because ${said}. ${back}`
}

/** Refuses what `whyNotOutOfBin` says of an item, before anything is written. */
export async function assertOutOfBin(db: Db, node: InBin, workspace?: number): Promise<void> {
  const why = await whyNotOutOfBin(db, node, workspace)
  if (why) throw new WorkspaceRefusedError(why)
}

/** Refuses the same of what was taken out of the bin before its types were put back. */
export async function assertTypesBack(db: Db, keys: readonly string[]): Promise<void> {
  for (const node of await new NodeRepository(db, { mainOnly: true }).byKeys(keys))
    if (!node.trashed) await assertOutOfBin(db, node)
}

/** Whether an item is in the bin, and no open workspace takes it out. */
export async function waitingInBin(
  db: Db,
): Promise<(node: { path: string; trashed: unknown }) => boolean> {
  const moved = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('workspace as w', 'w.id', 'p.workspace_id')
    .select('p.workspace_id')
    .distinct()
    .where('w.state', '=', 'open')
    .where('p.kind', '=', 'move')
    .where('p.base_parent_id', '<', SystemNodes.Root)
    .execute()
  const places = await Promise.all(moved.map((row) => placesIn(db, Number(row.workspace_id))))
  return ({ path, trashed }) =>
    fromDbBool(trashed) &&
    places.every((one) => {
      const at = one.of({ path })
      return at.binned || at.gone
    })
}

export interface BinLacks {
  /** The names of the deleted types, its own or those of what is in the bin with it. */
  types: string[]
  /** What it uses that is in the recycle bin too, by name. */
  uses: string[]
}

const KEY = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi

/** What each of these items, in the bin by itself, would come back without; one that lacks nothing is absent. */
export async function lackingInBin(
  db: Db,
  tops: ReadonlyArray<Pick<NodeRow, 'id' | 'path' | 'key' | 'text'>>,
  /** What to call what one uses; its name, by default. */
  called: (used: readonly NodeRow[]) => Promise<readonly string[]> = async (used) =>
    used.map((node) => node.text ?? node.key),
): Promise<Map<string, BinLacks>> {
  const out = new Map<string, BinLacks>()
  const nodes = new NodeRepository(db, { mainOnly: true })
  for (const top of tops) {
    const branch = await db.q
      .selectFrom('node')
      .select('id')
      .where('workspace_id', 'is', null)
      .where((eb) => eb.or([eb('id', '=', top.id), eb('path', 'like', `${top.path},%`)]))
      .execute()
    const named = new Set<string>()
    for (const ids of inChunks(branch.map((row) => Number(row.id))))
      for (const row of await db.q
        .selectFrom('property_value')
        .select(['varchar_value', 'text_value'])
        .where('node_id', 'in', ids)
        .where('workspace_id', 'is', null)
        .where('is_current', '=', db.dialect.boolValue(true))
        .execute())
        for (const key of `${row.varchar_value ?? ''} ${row.text_value ?? ''}`.match(KEY) ?? [])
          named.add(dashed(key))
    const used = (await nodes.byKeys([...named])).filter(
      (node) => node.trashed && !`${node.path},`.startsWith(`${top.path},`),
    )
    const uses = new Set(await called(used))
    const types = [...new Set((await typesMissing(db, top)).map(({ type }) => type))].sort()
    if (types.length > 0 || uses.size > 0) out.set(top.key, { types, uses: [...uses].sort() })
  }
  return out
}

const dashed = (key: string) =>
  key
    .replaceAll('-', '')
    .toLowerCase()
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
