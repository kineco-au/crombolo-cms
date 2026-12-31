/**
 * Undoing a change (story 353): a page's history, one of its versions, and what
 * is in the recycle bin, read the same way for the command line on the site's
 * own database and for the remote protocol. The writes go through the content
 * and media operations, as the back office's do.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { inBinRefusal } from '@crombolo/content'
import {
  type DocumentAggregate,
  normaliseUuid,
  ObjectTypes,
  ROOT_ACCESS,
  SystemNodes,
} from '@crombolo/core'
import {
  type BinLacks,
  currentSchemaState,
  type Db,
  DbDate,
  DocumentRepository,
  FolderRepository,
  inChunks,
  isOfType,
  lackingInBin,
  NodeRepository,
  type NodeRow,
  type WorkspaceScope,
} from '@crombolo/data'
import { goesAtOf } from './bin-expiry.ts'
import { HIDDEN_ITEM } from './openable.ts'
import { type PathKind, schemaLookup, shorthandReader } from './seed/index.ts'

const OBJECT_TYPES: Record<PathKind, string> = {
  content: ObjectTypes.Document,
  library: ObjectTypes.Element,
  media: ObjectTypes.Media,
}

/** Of some nodes, the ids of those whoever asks may open. */
export type Opens = (nodes: readonly NodeRow[]) => Promise<ReadonlySet<number>>

/** A node's place by its names, `Home/Visit us`, as a path argument names it. */
export async function namedPath(
  db: Db,
  key: string,
  kind: PathKind,
  workspace?: number,
  /** Of these, those that may be named, by id; `…` stands for another. */
  opens?: Opens,
): Promise<string | undefined> {
  const nodes = new NodeRepository(db, { workspace })
  const node = await nodes.byKey(normaliseUuid(key))
  if (
    !node ||
    !(
      isOfType(node, OBJECT_TYPES[kind], workspace) ||
      (kind === 'library' && node.objectType === ObjectTypes.ElementContainer)
    )
  )
    return undefined
  const rows: NodeRow[] = []
  for (const id of node.path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)) {
    const row = await nodes.byId(id)
    if (!row) return undefined
    rows.push(row)
  }
  const theirs = await opens?.(rows)
  return (await nodes.namedIn(rows, workspace))
    .map((row) => (theirs && !theirs.has(row.id) ? '…' : (row.text ?? row.key)))
    .join('/')
}

/** Values as `content show` gives them: in the shorthand content files use. */
export function pageReader(db: Db, lookup = schemaLookup(db), workspace?: number) {
  const typeAliases = new Map<string, string>()
  const aliasOf = async (typeKey: string) => {
    const key = normaliseUuid(typeKey)
    if (!typeAliases.has(key))
      typeAliases.set(key, (await lookup.typeByKey('document', key))?.alias ?? key)
    return typeAliases.get(key) as string
  }
  return shorthandReader(lookup, aliasOf, (key, kind) => namedPath(db, key, kind, workspace))
}

export interface ShownValue {
  property: string
  culture: string | null
  /** The segment it is for, and the environment whose own it is, where it has one (story 1038). */
  segment?: string
  environment?: string
  value: unknown
}

/** What a value is of, as it is shown: its property, and its language, segment and environment. */
export const shownFor = (v: {
  alias: string
  culture?: string | null
  segment?: string | null
  environment?: string | null
}): Omit<ShownValue, 'value'> => ({
  property: v.alias,
  culture: v.culture ?? null,
  ...(v.segment ? { segment: v.segment } : {}),
  ...(v.environment ? { environment: v.environment } : {}),
})

async function shownValues(
  db: Db,
  doc: DocumentAggregate,
  workspace?: WorkspaceScope,
): Promise<ShownValue[]> {
  const lookup = schemaLookup(db, workspace)
  const reader = pageReader(db, lookup, workspace?.id)
  const type = await lookup.typeByKey('document', doc.contentTypeKey)
  const editors = type ? await lookup.editorsOf('document', type) : new Map()
  const out: ShownValue[] = []
  for (const v of doc.values)
    out.push({
      ...shownFor(v),
      value: await reader.shorthand(editors.get(v.alias)?.editor ?? '', v.value),
    })
  return out
}

/** Who made a change: a person by key and name, or null for the command line or the site. */
export type Who = { key: string; name: string } | null

export interface HistoryEntry {
  /** The version's key, which names it to `show`, `keep` and `rollback`. */
  id: string
  date: string
  /** What made it: a save, a publish, a rollback, or an upgrade's migration. */
  kind: string
  by: Who
  /** The page's draft now. */
  draft: boolean
  /** What is published now. */
  live: boolean
  /** Kept from cleanup. */
  kept: boolean
}

/** User names by key, in one read. */
export async function userNames(db: Db, keys: readonly string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(keys)]
  if (wanted.length === 0) return new Map()
  const rows = await db.q
    .selectFrom('user_account')
    .select(['key', 'user_name'])
    .where('key', 'in', wanted)
    .execute()
  return new Map(rows.map((row) => [normaliseUuid(String(row.key)), String(row.user_name)]))
}

/** Pages read as of the schema the site is at now, as the site's own reads are. */
export async function documents(
  db: Db,
  kind: 'document' | 'media' | 'element' = 'document',
  workspace?: number,
) {
  const state = await currentSchemaState(db)
  return new DocumentRepository(db, {
    kind,
    nodeState: { version: state.version, revision: state.revision },
    workspace,
  })
}

const pageNode = async (db: Db, key: string, workspace?: number) => {
  const node = await new NodeRepository(db, { workspace }).byKey(normaliseUuid(key))
  return node && isOfType(node, ObjectTypes.Document, workspace) ? node : undefined
}

/** A page's versions, newest first; undefined when there is no such page. */
export async function pageHistory(
  db: Db,
  key: string,
): Promise<{ page: { key: string; name: string }; versions: HistoryEntry[] } | undefined> {
  const node = await pageNode(db, key)
  if (!node) return undefined
  const versions = await (await documents(db)).versions(node.key)
  const names = await userNames(
    db,
    versions.flatMap((v) => (v.userKey ? [v.userKey] : [])),
  )
  return {
    page: { key: node.key, name: node.text ?? node.key },
    versions: versions.map((v) => ({
      id: v.id,
      date: v.versionDate.toISOString(),
      kind: v.kind ?? 'save',
      by: v.userKey ? { key: v.userKey, name: names.get(v.userKey) ?? v.userKey } : null,
      draft: v.isCurrentDraft,
      live: v.isCurrentPublished,
      kept: v.preventCleanup,
    })),
  }
}

export interface ValueChange extends Omit<ShownValue, 'value'> {
  /** `added`: this version has it and the draft does not; `removed`, the other way round. */
  change: 'added' | 'removed' | 'changed'
  draft?: unknown
  version?: unknown
}

export interface PageVersion {
  id: string
  page: { key: string; name: string }
  /** The page's name in this version: the first language's, where it has several. */
  name: string
  /** Its name in each language it had, where it has any. */
  names?: Record<string, string>
  values: ShownValue[]
  /** What differs from the current draft, when asked for. */
  diff?: ValueChange[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** What a version holds against what the draft does, property by property. */
export function diffValues(draft: readonly ShownValue[], version: readonly ShownValue[]) {
  const id = (v: ShownValue) =>
    [v.property, v.culture, v.segment, v.environment].map((part) => part ?? '').join('\u0000')
  const now = new Map(draft.map((v) => [id(v), v]))
  const then = new Map(version.map((v) => [id(v), v]))
  const changes: ValueChange[] = []
  for (const [at, v] of then) {
    const current = now.get(at)
    const { value, ...of } = v
    if (!current) changes.push({ ...of, change: 'added', version: value })
    else if (!same(current.value, value))
      changes.push({ ...of, change: 'changed', draft: current.value, version: value })
  }
  for (const [at, { value, ...of }] of now)
    if (!then.has(at)) changes.push({ ...of, change: 'removed', draft: value })
  return changes.sort((a, b) => a.property.localeCompare(b.property))
}

/** One version of a page: its values as `content show` gives them, and with `diff` what differs from the draft. */
export async function pageVersion(
  db: Db,
  versionId: string,
  /** With a workspace, by its id, one of its own versions too, against its own draft (story 1018). */
  { diff, workspace }: { diff?: boolean; workspace?: number | undefined } = {},
): Promise<PageVersion | undefined> {
  // Story 592: a Library item's version as well as a page's.
  const found =
    (await (await documents(db, 'document', workspace)).atVersion(versionId)) ??
    (await (await documents(db, 'element', workspace)).atVersion(versionId))
  if (!found) return undefined
  const repo = await documents(
    db,
    (await new NodeRepository(db, { workspace }).byKey(found.document.key))?.objectType ===
      ObjectTypes.Element
      ? 'element'
      : 'document',
    workspace,
  )
  const doc = found.document
  const values = await shownValues(db, doc)
  const name = doc.variants.find((v) => v.culture === null)?.name ?? doc.variants[0]?.name ?? ''
  const names = doc.variants.flatMap((v) => (v.culture ? [[v.culture, v.name] as const] : []))
  const node = await new NodeRepository(db, { workspace }).byKey(normaliseUuid(doc.key))
  const out: PageVersion = {
    id: found.versionId,
    page: { key: doc.key, name: node?.text ?? name },
    name,
    ...(names.length > 0 ? { names: Object.fromEntries(names) } : {}),
    values,
  }
  if (diff) {
    const draft = await repo.byKey(doc.key)
    out.diff = diffValues(draft ? await shownValues(db, draft) : [], values)
  }
  return out
}

/** A page as `content show` gives it: its place, type, names in each language, and values. */
export interface ShownPage {
  key: string
  /** Its place by name, `/Home/Visit us`. */
  path: string
  type: string
  typeName: string
  variants: Array<{ culture: string | null; name: string; state: string }>
  values: ShownValue[]
  /** When it goes live and comes down, per language (story 591); empty when not scheduled. */
  schedule: Array<{ culture: string | null; publishAt: string | null; unpublishAt: string | null }>
}

/** A page's draft as `content show` gives it; undefined when there is no such page (story 355). */
export async function pageShown(
  db: Db,
  key: string,
  /** As this workspace has it (story 627). */
  workspace?: WorkspaceScope,
): Promise<ShownPage | undefined> {
  if (!(await pageNode(db, key, workspace?.id))) return undefined
  const repo = await documents(db, 'document', workspace?.id)
  const doc = await repo.byKey(normaliseUuid(key))
  if (!doc) return undefined
  const type = await schemaLookup(db, workspace).typeByKey('document', doc.contentTypeKey)
  return {
    key: doc.key,
    path: `/${(await namedPath(db, doc.key, 'content', workspace?.id)) ?? ''}`,
    type: type?.alias ?? doc.contentTypeAlias,
    typeName: type?.name ?? doc.contentTypeAlias,
    variants: doc.variants.map((v) => ({ culture: v.culture, name: v.name, state: v.state })),
    values: await shownValues(db, doc, workspace),
    schedule: (await repo.scheduleEntries(doc.key)).map((entry) => ({
      culture: entry.culture,
      publishAt: entry.publishTime,
      unpublishAt: entry.unpublishTime,
    })),
  }
}

export type BinKind = 'content' | 'media' | 'library'

export interface BinItem {
  key: string
  name: string
  kind: BinKind
  /** A folder of the Library (story 930). */
  folder?: true
  trashedAt: string | null
  by: Who
  /**
   * Where it came from: the place's key and path, a null key and `/` (`library:/` for the
   * Library) for the top level. `gone` when that place has been deleted or is itself in the bin,
   * when its path is null.
   */
  from: { key: string | null; path: string | null; gone: boolean }
  /** Story 1041: what it would come back without; absent where nothing. */
  lacks?: BinLacks
  /** Story 1152: when it goes by itself; null where nothing does. */
  goesAt: string | null
}

/** What a hosted site says that lists and restores the Library's recycle bin. */
export const LIBRARY_RECYCLE_BIN = 'library-recycle-bin'

/** The kind each bin's items are kept as, in the repositories and as start folders are given. */
export const BIN_ITEMS = { content: 'document', media: 'media', library: 'element' } as const

/** The section that opens each bin. */
export const BIN_SECTION = { content: 'site', media: 'media', library: 'library' } as const

export const BIN_KINDS = ['content', 'media', 'library'] as const

/** The recycle bins a person may see: theirs only who starts at the root. */
export const binKindsOf = (person: Principal): BinKind[] =>
  BIN_KINDS.filter(
    (kind) =>
      hasSection(person, BIN_SECTION[kind]) &&
      (person.startNodes[BIN_ITEMS[kind]] ?? ROOT_ACCESS).root,
  )

/** The Library's folders put in the bin, with since when and the id of the folder each was in. */
async function foldersInBin(db: Db) {
  const folders = new FolderRepository(db, ObjectTypes.ElementContainer, ObjectTypes.Element)
  const { items } = await new NodeRepository(db).childrenOf(
    SystemNodes.ElementRecycleBin,
    [ObjectTypes.ElementContainer],
    0,
    Number.MAX_SAFE_INTEGER,
    undefined,
    true,
  )
  return { items, binned: await folders.binned(items.map((node) => node.id)) }
}

/** Story 1150: why one that went to the bin with something else isn't restored by itself, for whoever sees that bin. */
export async function wentWith(
  db: Db,
  key: string,
  kinds: readonly BinKind[] = BIN_KINDS,
  opens?: Opens,
): Promise<{ kind: BinKind; says: string } | undefined> {
  const node = await new NodeRepository(db).byKey(normaliseUuid(key))
  const kind = kinds.find(
    (one) =>
      node?.objectType === OBJECT_TYPES[one] ||
      (one === 'library' && node?.objectType === ObjectTypes.ElementContainer),
  )
  if (!node || !kind || (opens && !(await opens([node])).has(node.id))) return undefined
  const repo = await documents(db, BIN_ITEMS[kind])
  const mayName = async (top: string) =>
    !opens || (await opens(await repo.nodes.byKeys([top]))).size > 0
  const says = await inBinRefusal(repo, [node], mayName, 'remove')
  return says ? { kind, says } : undefined
}

const BIN_NODES = {
  content: SystemNodes.ContentRecycleBin,
  media: SystemNodes.MediaRecycleBin,
  library: SystemNodes.ElementRecycleBin,
} as const

/** Something put in a recycle bin by itself, since when, and the id of what it was in. */
export interface BinTop {
  node: NodeRow
  trashedAt?: Date
  parentId: number | null
}

/** What was put in one recycle bin directly, not what went with it, as a workspace has it or Main. */
export async function binTops(db: Db, kind: BinKind, workspace?: number): Promise<BinTop[]> {
  const folders = kind === 'library' ? await foldersInBin(db) : undefined
  const repo = await documents(db, BIN_ITEMS[kind], workspace)
  const rows = await db.q
    .selectFrom('document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['d.node_id', 'd.trashed_date', 'd.original_parent_id'])
    .where('n.parent_id', '=', BIN_NODES[kind])
    .execute()
  const since = new Map(
    rows.map((row) => [
      Number(row.node_id),
      {
        at: DbDate.fromDb(row.trashed_date),
        from: row.original_parent_id === null ? null : Number(row.original_parent_id),
      },
    ]),
  )
  return [...(folders?.items ?? []), ...(await repo.trashedRoots())].map((node) => {
    const { at, from = null } = since.get(node.id) ?? folders?.binned.get(node.id) ?? {}
    return { node, parentId: from, ...(at ? { trashedAt: at } : {}) }
  })
}

/** Those as they are listed: by whom, from where, until when, and what each would come back without. */
export async function binDetails(
  db: Db,
  kind: BinKind,
  tops: readonly BinTop[],
  recycleBinDays = 0,
  opens?: Opens,
): Promise<BinItem[]> {
  if (tops.length === 0) return []
  const goesAt = await goesAtOf(db, recycleBinDays)
  const top = kind === 'library' ? 'library:/' : '/'
  const nodes = new NodeRepository(db)
  const places = new Map<number | null, BinItem['from']>([
    [null, { key: null, path: top, gone: false }],
  ])
  const placeOf = async (id: number | null): Promise<BinItem['from']> => {
    const known = places.get(id)
    if (known) return known
    const parent = await nodes.byId(id as number)
    const place = {
      key: parent?.key ?? null,
      path:
        !parent || parent.trashed
          ? null
          : `${top}${(await namedPath(db, parent.key, kind, undefined, opens)) ?? ''}`,
      gone: !parent || parent.trashed,
    }
    places.set(id, place)
    return place
  }
  const trashers = await trashedBy(
    db,
    tops.map(({ node }) => node.key),
  )
  const lacks = await lackingInBin(
    db,
    tops.map(({ node }) => node),
    opens &&
      (async (used) => {
        const theirs = await opens(used)
        return used.map((node) => (theirs.has(node.id) ? (node.text ?? node.key) : HIDDEN_ITEM))
      }),
  )
  const items: BinItem[] = []
  for (const { node, trashedAt, parentId } of tops)
    items.push({
      key: node.key,
      name: node.text ?? node.key,
      kind,
      ...(node.objectType === ObjectTypes.ElementContainer ? { folder: true } : {}),
      trashedAt: trashedAt?.toISOString() ?? null,
      by: trashers.get(node.key) ?? null,
      from: await placeOf(parentId),
      goesAt: goesAt(trashedAt),
      ...(lacks.has(node.key) ? { lacks: lacks.get(node.key) as BinLacks } : {}),
    })
  return items
}

export interface BinItemsAsked {
  kinds?: readonly BinKind[]
  olderThanDays?: number
  now?: number
  /** The site's own, for when each goes. */
  recycleBinDays?: number
  /** Whoever asks; all of it is theirs, by default. */
  opens?: Opens | undefined
}

/** What is in the recycle bin, newest first: what was trashed directly, not what went with it. */
export const binItems = async (db: Db, asked: BinItemsAsked = {}): Promise<BinItem[]> =>
  (await binTold(db, asked)).items

/** The same, with how many more whoever asks may not open. */
export async function binTold(
  db: Db,
  options: BinItemsAsked,
): Promise<{ items: BinItem[]; hidden: number }> {
  const { opens } = options
  const cutoff =
    options.olderThanDays === undefined
      ? undefined
      : (options.now ?? Date.now()) - options.olderThanDays * 86_400_000
  const items: BinItem[] = []
  let hidden = 0
  for (const kind of options.kinds ?? BIN_KINDS) {
    const tops = (await binTops(db, kind)).filter(
      ({ trashedAt }) =>
        cutoff === undefined || (trashedAt !== undefined && trashedAt.getTime() <= cutoff),
    )
    const theirs = await opens?.(tops.map(({ node }) => node))
    const told = theirs ? tops.filter(({ node }) => theirs.has(node.id)) : tops
    hidden += tops.length - told.length
    items.push(...(await binDetails(db, kind, told, options.recycleBinDays, opens)))
  }
  items.sort((a, b) => (b.trashedAt ?? '').localeCompare(a.trashedAt ?? ''))
  return { items, hidden }
}

/** Who put each item in the bin, from the audit log's latest Trash entry for it. */
async function trashedBy(db: Db, keys: readonly string[]): Promise<Map<string, Who>> {
  const read = (some: string[]) =>
    db.q
      .selectFrom('audit_entry')
      .select(['entity_key', 'user_key', 'user_name', 'occurred_at'])
      .where('action', '=', 'Trash')
      .where('entity_key', 'in', some)
      .orderBy('id', 'asc')
      .execute()
  const rows: Awaited<ReturnType<typeof read>> = []
  for (const some of inChunks(keys)) rows.push(...(await read(some)))
  const out = new Map<string, Who>()
  for (const row of rows) {
    const key = normaliseUuid(String(row.entity_key))
    out.set(
      key,
      row.user_key
        ? { key: normaliseUuid(String(row.user_key)), name: String(row.user_name ?? '') }
        : null,
    )
  }
  return out
}

/** The bin's items a name, path or key could mean: its key, the path it came from, or its name alone. */
export function binMatches(items: readonly BinItem[], ref: string): BinItem[] {
  const wanted = ref.trim()
  const byKey = items.filter((item) => item.key === wanted.toLowerCase())
  if (byKey.length > 0) return byKey
  const fold = (text: string) => text.replace(/^\/+|\/+$/g, '').toLowerCase()
  const at = ({ from: { path }, name }: BinItem) =>
    fold(path ? `${path}${path.endsWith('/') ? '' : '/'}${name}` : name)
  const byPath = items.filter((item) => at(item) === fold(wanted))
  if (byPath.length > 0) return byPath
  return items.filter((item) => fold(item.name) === fold(wanted))
}

/** Why an item cannot go back where it was, or undefined when it can. */
export function placeGone(item: BinItem): string | undefined {
  if (!item.from.gone) return undefined
  return `"${item.name}" came from a place that is ${item.from.key ? 'in the recycle bin too' : 'no longer there'}.`
}
