/** Story 1149: what a change does to each item, and all of it in a few words. docs/changes.md. */
import type { ChangeKind, Principal } from '@crombolo/api-management/domain'
import { REMOVED_PAGE_PREFIX } from '@crombolo/content'
import { isOutside, normaliseUuid, SystemNodes } from '@crombolo/core'
import {
  type Db,
  inChunks,
  NodeRepository,
  nodePlaces,
  type PagePlace,
  PLACE_PREFIX,
  type RemovedTop,
  textsOf,
  type Workspace,
  type WorkspaceChange,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { fileRefusals, itemsChanged, mayUse } from './workspaces.ts'

/** What is done to an item, the first said first. */
export const DOES = ['edited', 'new', 'brought back', 'moved', 'unpublished', 'deleted'] as const
export type Does = (typeof DOES)[number]

export interface DoneTo {
  key: string
  kind: ChangeKind
  did: Does
  /** Deleted for good, by the change or since. */
  forGood?: true
  /** The name it had, of one a recorded change deleted. */
  was?: string
}

const NOUNS: Array<[Array<ChangeKind | 'file'>, string, string]> = [
  [['document'], 'page', 'pages'],
  [['element'], 'Library item', 'Library items'],
  [['media'], 'media item', 'media items'],
  [['blueprint'], 'template', 'templates'],
  [['file'], 'file', 'files'],
]

/**
 * "3 pages edited, 1 new": each kind of item named once. One brought back is "restored" once it
 * is published. Pure.
 */
export function doesWords(
  done: ReadonlyArray<Pick<DoneTo, 'kind' | 'did'>>,
  files: readonly Does[] = [],
  published = false,
): string {
  const all: Array<{ kind: ChangeKind | 'file'; did: Does }> = [
    ...done,
    ...files.map((did) => ({ kind: 'file' as const, did })),
  ]
  return NOUNS.flatMap(([kinds, one, many]) => {
    const its = all.filter((item) => kinds.includes(item.kind))
    return DOES.map((did) => ({ did, n: its.filter((item) => item.did === did).length }))
      .filter(({ n }) => n > 0)
      .map(({ did, n }, at) => {
        const says = published && did === 'brought back' ? 'restored' : did
        return at === 0 ? `${n} ${n === 1 ? one : many} ${says}` : `${n} ${says}`
      })
  }).join(', ')
}

/** What was done to a file, from its text before and after. */
export const fileDid = (before: unknown, after: unknown): Does =>
  (before ?? null) === null ? 'new' : (after ?? null) === null ? 'deleted' : 'edited'

const PENDING: Partial<Record<WorkspaceChange['kind'], Does>> = {
  made: 'new',
  trash: 'deleted',
  delete: 'deleted',
  move: 'moved',
  sort: 'moved',
}

/** The items a workspace takes down, in a language or in all, and those it puts back up in either way or takes out of the bin, by key. */
async function takenIn(db: Db, workspace: number) {
  const yes = db.dialect.boolValue(true) as boolean
  const no = db.dialect.boolValue(false) as boolean
  const pages = (was: boolean, is: boolean) =>
    db.q
      .selectFrom('workspace_document as wd')
      .innerJoin('node as n', 'n.id', 'wd.node_id')
      .select('n.unique_id')
      .where('wd.workspace_id', '=', workspace)
      .where('wd.base_published', '=', was)
      .where('wd.published', '=', is)
      .execute()
  const languages = (was: boolean, is: boolean) =>
    db.q
      .selectFrom('workspace_document_culture as wc')
      .innerJoin('node as n', 'n.id', 'wc.node_id')
      .select('n.unique_id')
      .where('wc.workspace_id', '=', workspace)
      .where('wc.base_published', '=', was)
      .where('wc.published', '=', is)
      .execute()
  const [down, downIn, up, upIn, out] = await Promise.all([
    pages(yes, no),
    languages(yes, no),
    pages(no, yes),
    languages(no, yes),
    db.q
      .selectFrom('workspace_pending as p')
      .innerJoin('node as n', 'n.id', 'p.node_id')
      .select('n.unique_id')
      .where('p.workspace_id', '=', workspace)
      .where('p.kind', '=', 'move')
      .where('p.base_parent_id', '<', SystemNodes.Root)
      .execute(),
  ])
  const keys = (rows: typeof down) =>
    new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))
  return { down: keys([...down, ...downIn]), back: keys([...up, ...upIn, ...out]) }
}

/** What a workspace does to each of `items`, which are of what it `changes`. */
export async function doneIn<T extends { key: string; kind: ChangeKind }>(
  db: Db,
  workspace: number,
  changes: readonly WorkspaceChange[],
  items: readonly T[],
): Promise<Array<T & DoneTo>> {
  if (items.length === 0) return []
  const { down, back } = await takenIn(db, workspace)
  const kinds = Map.groupBy(changes, ({ key }) => normaliseUuid(key))
  return items.map((item) => {
    const its = new Set((kinds.get(item.key) ?? []).map(({ kind }) => kind))
    const did: Does =
      its.has('trash') || its.has('delete')
        ? 'deleted'
        : its.has('made')
          ? 'new'
          : back.has(item.key)
            ? 'brought back'
            : down.has(item.key)
              ? 'unpublished'
              : its.has('changed')
                ? 'edited'
                : (PENDING[[...its][0] ?? 'changed'] ?? 'edited')
    return { ...item, did, ...(its.has('delete') ? { forGood: true as const } : {}) }
  })
}

const WRITES = ['create', 'update', 'recycle', 'unrecycle']

export interface DoneByChange {
  items: DoneTo[]
  /** What it did to each file. */
  files: Does[]
}

/** What each of these recorded changes did to each item and file, by the change's id. */
export async function doneByChanges(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, DoneByChange>> {
  const out = new Map<string, DoneByChange>(ids.map((id) => [id, { items: [], files: [] }]))
  const places = new Map<string, { before: PagePlace | null; after: PagePlace | null }>()
  const removed = new Map<string, { name?: string; forGood: boolean }>()
  const under = (id: string, key: string) => `${id} ${normaliseUuid(key)}`
  for (const some of inChunks(new Set(ids))) {
    const items = await db.q
      .selectFrom('change_item')
      .select(['run_id', 'path', 'before_hash', 'after_hash'])
      .where('run_id', 'in', some)
      .where((eb) =>
        eb.or([
          eb('path', 'like', `${PLACE_PREFIX}%`),
          eb('path', 'like', `${REMOVED_PAGE_PREFIX}%`),
        ]),
      )
      .execute()
    const texts = await textsOf(
      db,
      items.flatMap((row) => [row.before_hash, row.after_hash]),
    )
    const read = (hash: string | null) => {
      const text = hash ? texts.get(hash) : undefined
      return text ? JSON.parse(text) : null
    }
    for (const { run_id, path, before_hash, after_hash } of items)
      if (path.startsWith(PLACE_PREFIX))
        places.set(under(String(run_id), path.slice(PLACE_PREFIX.length)), {
          before: read(before_hash),
          after: read(after_hash),
        })
      else {
        const was: Partial<RemovedTop> | null = after_hash === null ? read(before_hash) : null
        if (was)
          removed.set(under(String(run_id), path.slice(REMOVED_PAGE_PREFIX.length)), {
            name: was.variants?.find(({ name }) => name)?.name ?? undefined,
            // Its change keeps what was below it only once it has left the recycle bin.
            forGood: was.isTrashed === true || was.below === true,
          })
      }
    for (const row of await db.q
      .selectFrom('change_item')
      .select(['run_id', 'before_hash', 'after_hash'])
      .where('run_id', 'in', some)
      .where('kind', '!=', 'page')
      .execute())
      out.get(String(row.run_id))?.files.push(fileDid(row.before_hash, row.after_hash))
    for (const row of await db.q
      .selectFrom('content_transfer_change')
      .select(['run_id', 'node_key', 'kind', 'action', 'before_event_id', 'event_id'])
      .where('run_id', 'in', some)
      .where('action', 'in', WRITES)
      .orderBy('id')
      .execute()) {
      const at = under(String(row.run_id), String(row.node_key))
      const place = places.get(at)
      const did: Does =
        row.action === 'recycle'
          ? 'deleted'
          : row.action === 'create'
            ? 'new'
            : row.action === 'unrecycle' || (place?.before?.trashed && !place.after?.trashed)
              ? 'brought back'
              : (place?.before?.published && place.after && !place.after.published) ||
                  place?.after?.down?.length
                ? 'unpublished'
                : place && row.event_id === row.before_event_id
                  ? 'moved'
                  : 'edited'
      const key = normaliseUuid(String(row.node_key))
      const list = (out.get(String(row.run_id)) as DoneByChange).items
      const held = list.findIndex((one) => one.key === key)
      const gone = removed.get(at)
      const one: DoneTo = {
        key,
        kind: row.kind as ChangeKind,
        did,
        ...(did === 'deleted' && gone?.forGood ? { forGood: true as const } : {}),
        ...(did === 'deleted' && gone?.name ? { was: gone.name } : {}),
      }
      if (held < 0) list.push(one)
      else list[held] = one
    }
  }
  return out
}

/** The names of what each of these items is in, outermost first; only what `mayOpen` says may be named. */
export async function pathsOf(
  db: Db,
  keys: readonly string[],
  mayOpen: (keys: readonly string[]) => Promise<ReadonlySet<string>>,
  workspace?: number,
): Promise<Map<string, string[]>> {
  const nodes = new NodeRepository(db)
  const out = new Map<string, string[]>()
  const chains = new Map<string, string[]>()
  for (const some of inChunks(new Set(keys))) {
    const rows = await nodes.byKeys(some)
    const places = await nodePlaces(db, rows, workspace)
    for (const row of rows)
      chains.set(
        normaliseUuid(row.key),
        (places.get(row.id)?.chain ?? []).slice(0, -1).filter((above) => !isOutside(above)),
      )
  }
  const above = [...new Set([...chains.values()].flat().map(normaliseUuid))]
  const open = await mayOpen(above)
  const names = new Map<string, string>()
  for (const some of inChunks(above))
    for (const row of await nodes.byKeys(some)) names.set(normaliseUuid(row.key), row.text ?? '')
  for (const [key, chain] of chains)
    out.set(
      key,
      chain.map(normaliseUuid).flatMap((each) => (open.has(each) ? (names.get(each) ?? []) : [])),
    )
  return out
}

/** Which of these are live in Main. */
export async function liveAmong(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(new Set(keys)))
    for (const row of await db.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.unique_id'])
      .where('n.unique_id', 'in', some)
      .where('n.workspace_id', 'is', null)
      .where('d.published', '=', db.dialect.boolValue(true) as boolean)
      .execute())
      out.add(normaliseUuid(String(row.unique_id)))
  return out
}

/** What a workspace holds that `principal` may open, all of it with `whole`, and what that does. */
export async function readHeld(db: Db, principal: Principal, workspace: Workspace, whole: boolean) {
  const changes = await new WorkspaceRepository(db).changes(workspace.id)
  const files = await new WorkspaceFileRepository(db).changes(workspace.id)
  const open = await itemsChanged(db, principal, workspace, changes, whole)
  // Story 1117: what is down already is passed over.
  const up =
    workspace.changeOnly && workspace.takesDown
      ? await liveAmong(
          db,
          open.map(({ key }) => key),
        )
      : undefined
  const items = await doneIn(
    db,
    workspace.id,
    changes,
    up ? open.filter(({ key }) => up.has(key)) : open,
  )
  const shown = files.filter(
    ({ path }) =>
      whole ||
      mayUse(workspace, principal) ||
      fileRefusals(principal, { [path]: true }).length === 0,
  )
  return {
    changes,
    items,
    files: shown,
    held: files,
    does: doesWords(
      items,
      shown.map(({ base, now }) => fileDid(base, now)),
    ),
  }
}
