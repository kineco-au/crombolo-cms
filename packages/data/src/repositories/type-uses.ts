/** What a site's text and open workspaces use of a type (story 972). */
import { normaliseUuid } from '@crombolo/core'
import { sql } from 'kysely'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import type { WorkspaceScope } from '../workspace-keys.ts'
import {
  type ContentTypeKind,
  ContentTypeRepository,
  type ItemNamed,
  itemsApart,
} from './content-types.ts'
import type { Leaving } from './goes-with.ts'
import { NodeRepository } from './nodes.ts'
import { ReferenceRepository } from './references.ts'

/** Whether anything stored, old versions included, has a block of a type. */
export async function anyBlockOf(db: Db, typeKey: string): Promise<boolean> {
  const rows = await db.q
    .selectFrom('property_value')
    .select('id')
    .where((eb) =>
      eb(eb.fn<string>('lower', ['text_value']), 'like', `%${normaliseUuid(typeKey)}%`),
    )
    .limit(1)
    .execute()
  return rows.length > 0
}

const sameSlot = sql<boolean>`later.node_id = v.node_id
  and later.property_type_id = v.property_type_id
  and later.id > v.id
  and coalesce(later.language_id, -1) = coalesce(v.language_id, -1)
  and coalesce(later.segment, '') = coalesce(v.segment, '')
  and coalesce(later.environment, '') = coalesce(v.environment, '')`

interface ItemWithBlocks {
  id: number
  text: string | null
  path: string
  trashed: unknown
}

export interface BlocksAsked {
  /** As one workspace has everything. */
  workspace?: number
  /** Main and every open workspace once this one is published: what it changes is read as it has it. */
  publishing?: number
  /** Main and every open workspace but this one. */
  except?: number
}

/**
 * The items with a block of a type in what is edited or published now, in a field their type has:
 * Main's and every open workspace's, or as `BlocksAsked` says.
 */
async function itemsWithBlocksOf(
  db: Db,
  typeKey: string,
  options: BlocksAsked = {},
): Promise<ItemWithBlocks[]> {
  const { workspace, publishing } = options
  if (workspace !== undefined) return itemsWithBlocksIn(db, typeKey, workspace)
  const yes = db.dialect.boolValue(true) as boolean
  const rows = await db.q
    .selectFrom('property_value as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
    .select(['n.id', 'n.text', 'n.path', 'n.trashed', 'p.unique_id', 'v.workspace_id'])
    .select(['v.language_id', 'v.segment', 'v.environment'])
    .where('p.retired_at', 'is', null)
    .where((eb) =>
      eb(eb.fn<string>('lower', ['v.text_value']), 'like', `%${normaliseUuid(typeKey)}%`),
    )
    .where((eb) =>
      eb.or([
        eb('v.is_current', '=', yes),
        eb.and([
          eb('v.workspace_id', 'is', null),
          eb.exists(
            eb
              .selectFrom('content_version as cv')
              .innerJoin('document_version as dv', 'dv.id', 'cv.id')
              .select('cv.id')
              .whereRef('cv.node_id', '=', 'v.node_id')
              .where('dv.published', '=', yes)
              .whereRef('v.event_id', '<=', 'cv.id')
              .where((live) =>
                live.not(
                  live.exists(
                    live
                      .selectFrom('property_value as later')
                      .select('later.id')
                      .where(sameSlot)
                      .where('later.workspace_id', 'is', null)
                      .whereRef('later.event_id', '<=', 'cv.id'),
                  ),
                ),
              ),
          ),
        ]),
        eb.and([
          eb(
            'v.workspace_id',
            'in',
            eb
              .selectFrom('workspace')
              .select('id')
              .where('state', '=', 'open')
              .where('id', '!=', options.except ?? 0),
          ),
          eb.not(
            eb.exists(
              eb
                .selectFrom('property_value as later')
                .select('later.id')
                .where(sameSlot)
                .whereRef('later.workspace_id', '=', 'v.workspace_id'),
            ),
          ),
        ]),
      ]),
    )
    .orderBy('n.id')
    .execute()
  const mine = publishing === undefined ? undefined : await changedIn(db, publishing, rows)
  return onceEach(
    rows.filter(
      (row) =>
        row.workspace_id !== null ||
        !mine ||
        !(mine.taken.has(normaliseUuid(String(row.unique_id))) || mine.slots.has(slotOf(row))),
    ),
  )
}

type Slot = Record<'id' | 'unique_id' | 'language_id' | 'segment' | 'environment', unknown>
const slotOf = (row: Slot) =>
  [row.id, normaliseUuid(String(row.unique_id)), row.language_id, row.segment, row.environment]
    .map((part) => part ?? '')
    .join('|')
const onceEach = (rows: ReadonlyArray<Record<keyof ItemWithBlocks, unknown>>): ItemWithBlocks[] => [
  ...new Map(
    rows.map((row) => [
      Number(row.id),
      {
        id: Number(row.id),
        text: row.text === null ? null : String(row.text),
        path: String(row.path),
        trashed: row.trashed,
      },
    ]),
  ).values(),
]

/** Main's fields, by key, that a workspace has taken away. */
async function fieldsTakenIn(db: Db, workspace: number): Promise<Set<string>> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .select(['p.origin_key', 'p.unique_id'])
    .where('ct.workspace_id', '=', workspace)
    .where('p.retired_at', 'is not', null)
    .execute()
  return new Set(rows.map((row) => normaliseUuid(String(row.origin_key ?? row.unique_id))))
}

/** The fields a workspace took away, and the values of these items it has its own of. */
async function changedIn(db: Db, workspace: number, items: ReadonlyArray<{ id: unknown }>) {
  const slots = new Set<string>()
  for (const ids of inChunks(new Set(items.map((item) => Number(item.id)))))
    for (const row of await db.q
      .selectFrom('property_value as v')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .select(['v.node_id as id', 'v.language_id', 'v.segment', 'v.environment'])
      .select((eb) => eb.fn.coalesce('p.origin_key', 'p.unique_id').as('unique_id'))
      .where('v.workspace_id', '=', workspace)
      .where('v.node_id', 'in', ids)
      .execute())
      slots.add(slotOf(row))
  return { taken: await fieldsTakenIn(db, workspace), slots }
}

async function itemsWithBlocksIn(
  db: Db,
  typeKey: string,
  workspace: number,
): Promise<ItemWithBlocks[]> {
  const { items } = await new ReferenceRepository(db, { workspace }).referencedBy(
    typeKey,
    0,
    Number.MAX_SAFE_INTEGER,
  )
  const taken = await fieldsTakenIn(db, workspace)
  const out: ItemWithBlocks[] = []
  for (const ids of inChunks(new Set(items.map(({ id }) => id)))) {
    const rows = await db.q
      .selectFrom('property_value as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .select(['n.id', 'n.text', 'n.path', 'n.trashed'])
      .select((eb) => eb.fn.coalesce('p.origin_key', 'p.unique_id').as('field'))
      .distinct()
      .where('n.id', 'in', ids)
      .where('p.retired_at', 'is', null)
      .where((eb) =>
        eb.or([eb('v.workspace_id', 'is', null), eb('v.workspace_id', '=', workspace)]),
      )
      .where((eb) =>
        eb(eb.fn<string>('lower', ['v.text_value']), 'like', `%${normaliseUuid(typeKey)}%`),
      )
      .orderBy('n.id')
      .execute()
    out.push(...onceEach(rows.filter((row) => !taken.has(normaliseUuid(String(row.field))))))
  }
  return out
}

export interface ItemsUsing {
  /** Made of the type. */
  made: ItemNamed[]
  /** With blocks of it, and not made of it. */
  blocks: ItemNamed[]
  /** In the recycle bin, made of it: they wait there for it. */
  waiting: ItemNamed[]
  /** In the recycle bin with blocks of it, which are kept with them. */
  binnedBlocks: ItemNamed[]
}

/** What a type's deletion is asked by, whichever way it goes: the items that use it (story 1063). */
export async function itemsUsing(
  db: Db,
  { key, kind }: { key: string; kind: ContentTypeKind },
  options: { workspace?: WorkspaceScope; leaving?: Leaving; blocks?: BlocksAsked } = {},
): Promise<ItemsUsing> {
  const { workspace, leaving = new Set() } = options
  const types = new ContentTypeRepository(db, { kind, ...(workspace ? { workspace } : {}) })
  const [made, waiting] = [
    await types.itemsStaying(key, leaving),
    await types.itemsWaiting(key, leaving),
  ]
  if (kind !== 'document') return { made, blocks: [], waiting, binnedBlocks: [] }
  const nodes = new NodeRepository(db, workspace ? { workspace: workspace.id } : {})
  const main = await new NodeRepository(db, { mainOnly: true }).byKey(key)
  const { stay, wait } = await itemsApart(
    db,
    nodes,
    await itemsWithBlocksOf(db, key, workspace ? { workspace: workspace.id } : options.blocks),
    leaving,
    main !== undefined,
  )
  const itself = new Set([...made, ...waiting].map(({ id }) => id))
  const others = (items: ItemNamed[]) => items.filter(({ id }) => !itself.has(id))
  return { made, blocks: others(stay), waiting, binnedBlocks: others(wait) }
}

export interface WorkspaceComposition {
  name: string
  workspace: { id: number; name: string }
}

/** The types of open workspaces' own that are composed of a type of Main's. */
export async function workspaceTypesComposedOf(
  db: Db,
  typeKey: string,
): Promise<WorkspaceComposition[]> {
  const key = normaliseUuid(typeKey)
  const rows = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .innerJoin('workspace as w', 'w.id', 'ct.workspace_id')
    .innerJoin('content_type_composition as c', 'c.child_content_type_id', 'ct.node_id')
    .select(['n.text', 'w.id', 'w.name'])
    .where('w.state', '=', 'open')
    .where('ct.retired_at', 'is', null)
    .where((eb) => eb.or([eb('ct.origin_key', 'is', null), eb('ct.origin_key', '!=', key)]))
    .where('c.parent_content_type_id', 'in', (eb) =>
      eb
        .selectFrom('content_type as t')
        .innerJoin('node as tn', 'tn.id', 't.node_id')
        .select('t.node_id')
        .where((of) => of.or([of('tn.unique_id', '=', key), of('t.origin_key', '=', key)])),
    )
    .orderBy('n.text')
    .execute()
  return rows.map((row) => ({
    name: String(row.text ?? ''),
    workspace: { id: Number(row.id), name: String(row.name) },
  }))
}
