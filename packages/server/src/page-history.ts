/**
 * Story 592: a page's or a Library item's history as the History tab, `content history`
 * and the remote protocol read it: what each version changed in each language, what is
 * live where, the saves cleanup removed, and any two versions compared.
 */
import {
  type BlockData,
  type BlockValue,
  blockShownIn,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import {
  blocksVaryByLanguage,
  currentSchemaState,
  type Db,
  DocumentRepository,
  isOfType,
  NodeRepository,
  type PageHistory,
} from '@crombolo/data'
import { inMerge, mergesOf, type PageMerge } from './page-merges.ts'
import { schemaLookup } from './seed/values.ts'
import { pageReader, userNames, type Who } from './undo.ts'

export type HistoryKind = 'document' | 'element' | 'media'

/** What a list shows: every language, what all languages share, or one language by code. */
export type HistoryShow = 'all' | 'shared' | string

export interface Changed {
  property: string
  /** The property's name; `@name` is the page's name. */
  name: string
  culture: string | null
}

export interface HistoryVersion {
  id: string
  date: string
  kind: string
  by: Who
  /** The draft now. */
  draft: boolean
  /** What the page serves now, as a whole. */
  live: boolean
  /** The languages this version is served in now. */
  liveIn: string[]
  /** Kept from cleanup by hand, as Umbraco's own box sets it. */
  kept: boolean
  /** What it changed from the version before it. */
  changes: Changed[]
  /** The languages it published or brought back. */
  cultures: string[]
  /** Story 691: read in a workspace, whose version it is: Main's or the workspace's own. */
  where?: 'main' | 'workspace'
  /** Story 691: for a rollback, when the version it brought back was made. */
  rolledBackTo?: string
  /** Story 714: the workspace that wrote it, by its id among `workspaces`. */
  workspace?: string
  /** The version before it, whatever the view lists; null for the first. */
  before: VersionBefore | null
}

export interface VersionBefore {
  id: string
  date: string
}

/** Story 714: a workspace merged into the page, whose versions are one entry. */
export interface HistoryMerge {
  /** The merge's change, by its id. */
  id: string
  name: string
  date: string
  /** Who merged it. */
  by: Who
  /** Who sent it for approval; null when nobody did. */
  sentBy: Who
  goesLiveAt: string | null
  /** The versions it wrote that are kept, newest first; none when it wrote none. */
  versions: string[]
  /** It wrote versions, and cleanup has removed them all. */
  cleaned: boolean
  /** The version before its first. */
  before: VersionBefore | null
  draft: boolean
  live: boolean
  liveIn: string[]
  changes: Changed[]
  cultures: string[]
}

export interface RemovedSave {
  date: string
  kind: string
  by: Who
  changes: Changed[]
  /** A record cleanup left: nothing to show, compare or restore. */
  restorable: false
  /** Story 714: the workspace that wrote it, by its id among `workspaces`. */
  workspace?: string
}

/** Something done to it that made no version: unpublished, scheduled, an approval's steps. */
export interface HistoryEvent {
  date: string
  /** What was done, as the audit log says it. */
  text: string
  /** The workflow or time it names, when it does. */
  detail: string | null
  by: Who
}

export interface ItemHistory {
  page: { key: string; name: string; kind: HistoryKind }
  /** Whether it varies by language, so its history is shown per language. */
  varies: boolean
  /** The site's languages, by code and name. */
  languages: Array<{ culture: string; name: string }>
  /** Newest first. */
  versions: HistoryVersion[]
  /** Newest first. */
  removed: RemovedSave[]
  /** Newest first. The log does not say which languages, so every language lists them. */
  events: HistoryEvent[]
  /** Every workspace merged into the page, newest first, whatever part of the rest is asked for. */
  workspaces: HistoryMerge[]
  /** How many entries of the other three the whole history holds, in the view asked for. */
  total: number
}

export interface HistoryPage {
  show?: HistoryShow
  skip?: number
  /** The most entries, of all three, newest first; all of them when left out. */
  take?: number
  /** Story 691: read in this workspace, by its id: Main's versions and its own. */
  workspace?: number
  /** Story 846: media is asked for as such, for who may see media; a page or Library item otherwise. */
  kind?: 'media'
}

/** Audit actions that mark something done to a page without a version of its own. */
const EVENT_ACTIONS = new Set([
  'Unpublish',
  'Published on approval',
  'Unpublished on approval',
  'Scheduled on approval',
  'Sent for approval',
  'Requested unpublish',
  'Approved',
  'Sent back',
  'Withdrew approval request',
  'Superseded approval request',
])
const EVENT_TEXT: Record<string, string> = {
  Unpublish: 'Unpublished',
  Publish: 'Publish scheduled',
}
/** How near a publish's audit entry is to the version it made. */
const SAME_MOMENT_MS = 5000

async function eventsOf(
  db: Db,
  key: string,
  publishedAt: readonly number[],
): Promise<HistoryEvent[]> {
  const rows = await db.q
    .selectFrom('audit_entry')
    .select(['action', 'detail', 'occurred_at', 'user_key', 'user_name'])
    .where('entity_key', '=', normaliseUuid(key))
    .where('category', '=', 'content')
    .orderBy('occurred_at', 'desc')
    .orderBy('id', 'desc')
    .execute()
  return rows.flatMap((row) => {
    const at = new Date(row.occurred_at as unknown as string)
    // A publish that made no version near it only set a time (story 417).
    const scheduled =
      row.action === 'Publish' &&
      !publishedAt.some((t) => Math.abs(t - at.getTime()) < SAME_MOMENT_MS)
    if (!EVENT_ACTIONS.has(row.action) && !scheduled) return []
    return [
      {
        date: at.toISOString(),
        text: EVENT_TEXT[row.action] ?? row.action,
        detail: row.detail,
        by: row.user_key ? { key: row.user_key, name: row.user_name ?? row.user_key } : null,
      },
    ]
  })
}

/** The items of a kind, as Main or a workspace has them. */
export async function historyRepository(db: Db, kind: HistoryKind, workspace?: number) {
  const state = await currentSchemaState(db)
  const repo = new DocumentRepository(db, {
    nodeState: { version: state.version, revision: state.revision },
  }).ofKind(kind)
  return workspace === undefined ? repo : repo.inWorkspace(workspace)
}

/** Which kind of item a key names, of those with a history here (in a workspace, its own too). */
export async function historyKindOf(
  db: Db,
  key: string,
  workspace?: number,
): Promise<'document' | 'element' | undefined> {
  const node = await new NodeRepository(db, { workspace }).byKey(normaliseUuid(key))
  const own = workspace !== undefined && node?.workspaceId === workspace
  if (node?.objectType === ObjectTypes.Document) return 'document'
  if (own && node?.objectType === ObjectTypes.WorkspaceDocument) return 'document'
  if (node?.objectType === ObjectTypes.Element) return 'element'
  if (own && node?.objectType === ObjectTypes.WorkspaceElement) return 'element'
  return undefined
}

async function kindAsked(
  db: Db,
  key: string,
  workspace: number | undefined,
  kind: 'media' | undefined,
): Promise<HistoryKind | undefined> {
  if (kind !== 'media') return historyKindOf(db, key, workspace)
  const node = await new NodeRepository(db, { workspace }).byKey(normaliseUuid(key))
  return node && isOfType(node, ObjectTypes.Media, workspace) ? 'media' : undefined
}

/** Which schema its types are in. */
const typesOf = (kind: HistoryKind) => (kind === 'media' ? 'media' : 'document')

const named =
  (names: Map<string, string>) =>
  (c: { alias: string; culture: string | null }): Changed => ({
    property: c.alias,
    name: c.alias === '@name' ? 'Name' : (names.get(c.alias) ?? c.alias),
    culture: c.culture,
  })

/** An item's history, newest first, as `show` asks for it; undefined when there is none. */
export async function itemHistory(
  db: Db,
  key: string,
  asked: HistoryShow | HistoryPage = 'all',
): Promise<ItemHistory | undefined> {
  const {
    show = 'all',
    skip = 0,
    take,
    workspace,
    kind: wanted,
  } = typeof asked === 'string' ? ({ show: asked } as HistoryPage) : asked
  const kind = await kindAsked(db, key, workspace, wanted)
  if (!kind) return undefined
  const repo = await historyRepository(db, kind, workspace)
  const history = await repo.history(key)
  if (!history) return undefined
  const doc = await repo.byKey(key)
  const properties = doc
    ? new Map(
        (await schemaLookup(db).repos[typesOf(kind)].resolveProperties(doc.contentTypeKey)).map(
          (p) => [p.alias, p.name || p.alias],
        ),
      )
    : new Map<string, string>()
  const name = named(properties)
  const users = await userNames(db, [
    ...history.versions.flatMap((v) => (v.userKey ? [v.userKey] : [])),
    ...history.records.flatMap((r) => (r.userKey ? [r.userKey] : [])),
  ])
  const who = (userKey: string | null): Who =>
    userKey ? { key: userKey, name: users.get(userKey) ?? userKey } : null
  const languages = (
    await db.q.selectFrom('language').select(['iso_code', 'culture_name']).orderBy('id').execute()
  ).map((l) => ({ culture: String(l.iso_code), name: String(l.culture_name) }))
  const merges = kind === 'document' ? await mergesOf(db, history.key) : []
  const mergeOf = (id: string) => {
    const merge = merges.find((m) => inMerge(m, id))
    return merge ? { workspace: merge.id } : {}
  }
  const before = versionsBefore(
    history,
    workspace === undefined ? null : await repo.workspaceBase(history.key),
  )
  const full: ItemHistory = {
    page: { key: history.key, name: history.name, kind },
    varies: history.varies,
    languages,
    versions: [...history.versions].reverse().map((v) => ({
      id: v.id,
      date: v.versionDate.toISOString(),
      kind: v.kind ?? 'save',
      by: who(v.userKey),
      draft: v.isCurrentDraft,
      live: v.isCurrentPublished,
      liveIn: liveIn(history, v.id),
      kept: v.preventCleanup,
      changes: v.changes.map(name),
      cultures: v.cultures,
      ...(workspace === undefined ? {} : { where: v.workspace ? 'workspace' : 'main' }),
      ...(v.rolledBackTo ? { rolledBackTo: v.rolledBackTo.toISOString() } : {}),
      ...(v.workspace ? {} : mergeOf(v.id)),
      before: before.get(v.id) ?? null,
    })),
    removed: [...history.records].reverse().map((r) => ({
      date: r.versionDate.toISOString(),
      kind: r.kind,
      by: who(r.userKey),
      changes: r.changes.map(name),
      restorable: false as const,
      ...mergeOf(r.versionId),
    })),
    events: await eventsOf(
      db,
      history.key,
      history.versions.filter((v) => v.kind === 'publish').map((v) => v.versionDate.getTime()),
    ),
    workspaces: [],
    total: 0,
  }
  full.workspaces = merges
    .map((merge) => mergeEntry(merge, full))
    .sort((a, b) => b.date.localeCompare(a.date))
  return pageOf(filterHistory(full, show), skip, take)
}

/** The version each follows: a workspace's own follow its own, the first of them its base in Main. */
function versionsBefore(history: PageHistory, base: string | null): Map<string, VersionBefore> {
  const out = new Map<string, VersionBefore>()
  const as = (v: { id: string; versionDate: Date }) => ({
    id: v.id,
    date: v.versionDate.toISOString(),
  })
  let main: VersionBefore | undefined
  let own: VersionBefore | undefined
  const copied = history.versions.find((v) => v.id === base)
  for (const v of [...history.versions].sort((a, b) => Number(a.id) - Number(b.id))) {
    const from = copied && Number(copied.id) < Number(v.id) ? as(copied) : main
    const last = v.workspace ? (own ?? from) : main
    if (last) out.set(v.id, last)
    if (v.workspace) own = as(v)
    else main = as(v)
  }
  return out
}

function mergeEntry(merge: PageMerge, history: ItemHistory): HistoryMerge {
  const own = history.versions.filter((v) => v.workspace === merge.id)
  const changes = new Map<string, Changed>()
  for (const { changes: some } of [
    ...own.toReversed(),
    ...history.removed.filter((r) => r.workspace === merge.id),
  ])
    for (const c of some) changes.set(`${c.property}|${c.culture ?? ''}`, c)
  return {
    id: merge.id,
    name: merge.name,
    date: merge.at.toISOString(),
    by: merge.by,
    sentBy: merge.sentBy,
    goesLiveAt: merge.publishAt?.toISOString() ?? null,
    versions: own.map((v) => v.id),
    cleaned: own.length === 0 && merge.after !== null && merge.after !== merge.before,
    before: own.at(-1)?.before ?? null,
    draft: own.some((v) => v.draft),
    live: own.some((v) => v.live),
    liveIn: [...new Set(own.flatMap((v) => v.liveIn))],
    changes: [...changes.values()],
    cultures: [...new Set(own.flatMap((v) => v.cultures))],
  }
}

/** One page of the history, its three lists cut at the same moments. */
export function pageOf(history: ItemHistory, skip: number, take: number | undefined): ItemHistory {
  const all = [
    ...history.versions.map((v) => ({ date: v.date, list: 'versions' as const, item: v })),
    ...history.removed.map((r) => ({ date: r.date, list: 'removed' as const, item: r })),
    ...history.events.map((e) => ({ date: e.date, list: 'events' as const, item: e })),
  ].sort((a, b) => b.date.localeCompare(a.date))
  const kept = new Set(
    all.slice(skip, take === undefined ? undefined : skip + take).map((e) => e.item),
  )
  return {
    ...history,
    versions: history.versions.filter((v) => kept.has(v)),
    removed: history.removed.filter((r) => kept.has(r)),
    events: history.events.filter((e) => kept.has(e)),
    total: all.length,
  }
}

const liveIn = (history: PageHistory, id: string) =>
  Object.entries(history.live.cultures)
    .filter(([, at]) => at === id)
    .map(([culture]) => culture)

const sameCulture = (a: string | null, b: string) =>
  a !== null && a.toLowerCase() === b.toLowerCase()

/**
 * The history as one view shows it: one language, its versions and changes alone; what
 * every language shares, those that changed it; everything. The draft is always listed. A
 * merge is listed in one language for what all share too, and in every view, as an event is,
 * when no change of it is known.
 */
export function filterHistory(history: ItemHistory, show: HistoryShow): ItemHistory {
  if (show === 'all' || !history.varies) return history
  const keep = (c: Changed) =>
    show === 'shared' ? c.culture === null : sameCulture(c.culture, show)
  const touches = (v: { changes: Changed[]; cultures?: string[]; liveIn?: string[] }) =>
    v.changes.some(keep) ||
    (show !== 'shared' &&
      ((v.cultures ?? []).some((c) => sameCulture(c, show)) ||
        (v.liveIn ?? []).some((c) => sameCulture(c, show))))
  return {
    ...history,
    versions: history.versions
      .filter((v) => v.draft || touches(v))
      .map((v) => ({
        ...v,
        changes: v.changes.filter(keep),
        cultures: v.cultures.filter((c) => show !== 'shared' && sameCulture(c, show)),
        liveIn: v.liveIn.filter((c) => show !== 'shared' && sameCulture(c, show)),
      })),
    removed: history.removed
      .filter((r) => r.changes.some(keep))
      .map((r) => ({ ...r, changes: r.changes.filter(keep) })),
    workspaces: history.workspaces
      .filter(
        (m) =>
          m.draft ||
          (m.changes.length === 0 && m.cultures.length === 0) ||
          m.changes.some((c) => c.culture === null) ||
          touches(m),
      )
      .map((m) => ({
        ...m,
        changes: m.changes.filter((c) => c.culture === null || keep(c)),
        cultures: m.cultures.filter((c) => show !== 'shared' && sameCulture(c, show)),
        liveIn: m.liveIn.filter((c) => show !== 'shared' && sameCulture(c, show)),
      })),
  }
}

export interface ComparedRow {
  property: string
  name: string
  culture: string | null
  from: unknown
  to: unknown
  same: boolean
  /** Its property is no longer on the page's type, so it can be read and not restored. */
  removed?: true
}

export interface Compared {
  page: { key: string; name: string; kind: HistoryKind }
  from: string
  /** The later version, or `draft` for the draft now. */
  to: string
  rows: ComparedRow[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Two versions of an item side by side, property by property, in one language (with what
 * every language shares) or all; `to` undefined compares with the draft. A shared block
 * list whose blocks vary is read as the language chosen sees it. `from` undefined compares
 * with nothing, as for a page not published yet.
 */
export async function compareVersions(
  db: Db,
  key: string,
  from: string | undefined,
  to: string | undefined,
  show: HistoryShow = 'all',
  workspace?: number,
  of?: 'media',
): Promise<Compared | undefined> {
  const kind = await kindAsked(db, key, workspace, of)
  if (!kind) return undefined
  const repo = await historyRepository(db, kind, workspace)
  const draft = await repo.byKey(key)
  const nothing = draft && {
    versionId: '',
    document: { ...draft, values: [], variants: [] },
    removed: [],
  }
  const a = from === undefined ? nothing : await repo.atVersion(from)
  const b = to
    ? await repo.atVersion(to)
    : draft
      ? { versionId: 'draft', document: draft, removed: [] }
      : undefined
  if (!a || !b || a.document.key !== normaliseUuid(key) || b.document.key !== normaliseUuid(key))
    return undefined
  const lookup = schemaLookup(db)
  const reader = pageReader(db, lookup)
  const type = await lookup.typeByKey(typesOf(kind), a.document.contentTypeKey)
  const editors = type ? await lookup.editorsOf(typesOf(kind), type) : new Map()
  const properties = type
    ? new Map(
        (await lookup.repos[typesOf(kind)].resolveProperties(type.key)).map((p) => [p.alias, p]),
      )
    : new Map()
  const shown = async (alias: string, value: unknown, culture: string | null) => {
    const seen = culture === null && show !== 'shared' ? blocksAsSeen(value, show) : value
    return reader.shorthand(editors.get(alias)?.editor ?? '', seen)
  }
  const wanted = (culture: string | null) =>
    show === 'all' || culture === null || (show !== 'shared' && sameCulture(culture, show))
  const keyOf = (v: { alias: string; culture: string | null }) =>
    `${v.alias}\u0000${v.culture ?? ''}`
  const rows = new Map<string, ComparedRow>()
  const put = async (
    alias: string,
    culture: string | null,
    side: 'from' | 'to',
    value: unknown,
  ) => {
    if (!wanted(culture) || (show === 'shared' && culture !== null)) return
    const id = keyOf({ alias, culture })
    const row = rows.get(id) ?? {
      property: alias,
      name: alias === '@name' ? 'Name' : (properties.get(alias)?.name ?? alias),
      culture,
      from: null,
      to: null,
      same: false,
    }
    row[side] = alias === '@name' ? value : await shown(alias, value, culture)
    rows.set(id, row)
  }
  const namesOf = async (side: { versionId: string; document: typeof a.document }) =>
    kind !== 'media' || side.versionId === 'draft' || side.versionId === ''
      ? Object.fromEntries(
          side.document.variants.flatMap((v) => (v.culture ? [[v.culture, v.name]] : [])),
        )
      : await repo.namesAt(side.versionId)
  for (const [side, version] of [
    ['from', a],
    ['to', b],
  ] as const) {
    for (const v of version.document.values)
      if (v.segment === null && !v.environment) await put(v.alias, v.culture, side, v.value)
    const names = await namesOf(version)
    if (Object.keys(names).length === 0 && version.document.variants.length > 0)
      await put('@name', null, side, version.document.variants[0]?.name ?? '')
    for (const [culture, name] of Object.entries(names)) await put('@name', culture, side, name)
  }
  // Story 599: what the earlier version held of a property no longer on the type.
  for (const v of a.removed) {
    if (v.segment !== null || v.environment || !wanted(v.culture)) continue
    if (show === 'shared' && v.culture !== null) continue
    const then = b.removed.find((w) => w.alias === v.alias && w.culture === v.culture)
    rows.set(`removed\u0000${keyOf(v)}`, {
      property: v.alias,
      name: v.name,
      culture: v.culture,
      from: await reader.shorthand(v.editorAlias ?? '', v.value),
      to: then ? await reader.shorthand(then.editorAlias ?? '', then.value) : null,
      same: false,
      removed: true,
    })
  }
  const ordered = [...rows.values()]
    .map((r) => ({ ...r, same: same(r.from, r.to) }))
    .sort(
      (x, y) =>
        (x.culture ?? '').localeCompare(y.culture ?? '') ||
        (x.property === '@name' ? -1 : y.property === '@name' ? 1 : 0) ||
        x.name.localeCompare(y.name),
    )
  return {
    page: { key: a.document.key, name: draft?.variants[0]?.name ?? '', kind },
    from: a.versionId,
    to: to ?? 'draft',
    rows: ordered,
  }
}

/** Story 691: one field a rollback changes: its value now, and the version's. */
export interface RollsBackRow {
  property: string
  /** The property's name; `Name` for the item's name. */
  name: string
  culture: string | null
  now: unknown
  atVersion: unknown
  /** Main has changed it since that version, in a workspace. */
  changedInMain: boolean
}

/**
 * Story 691: what rolling back to a version changes, as the draft stands in this scope: each
 * field whose value now differs from the version's, those Main changed since first.
 */
export async function rollsBack(
  db: Db,
  versionId: string,
  workspace?: number,
): Promise<{ key: string; version: string; rows: RollsBackRow[] } | undefined> {
  const owner = await db.q
    .selectFrom('content_version as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .select(['n.unique_id', 'v.workspace_id'])
    .where('v.id', '=', Number(versionId))
    .executeTakeFirst()
  if (!owner) return undefined
  if (owner.workspace_id !== null && Number(owner.workspace_id) !== workspace) return undefined
  const key = normaliseUuid(String(owner.unique_id))
  const kind = await historyKindOf(db, key, workspace)
  if (!kind) return undefined
  const compared = await compareVersions(db, key, versionId, undefined, 'all', workspace)
  if (!compared) return undefined
  const repo = await historyRepository(db, kind, workspace)
  const since = workspace === undefined ? [] : await repo.changedInMainSince(versionId)
  const names = await repo.namesRestored(versionId)
  const lower = (culture: string | null) => culture?.toLowerCase() ?? null
  const rows = compared.rows
    .filter((row) => !row.same && !row.removed)
    .filter((row) => row.property !== '@name' || !row.culture || names.has(row.culture))
    .map((row) => ({
      property: row.property,
      name: row.name,
      culture: row.culture,
      now: row.to,
      atVersion: row.from,
      changedInMain: since.some(
        (c) => c.alias === row.property && lower(c.culture) === lower(row.culture),
      ),
    }))
  return {
    key,
    version: versionId,
    rows: [...rows.filter((r) => r.changedInMain), ...rows.filter((r) => !r.changedInMain)],
  }
}

/** What publishing a page's draft would change, in these languages (null: every one it has). */
export async function compareWithLive(
  db: Db,
  key: string,
  cultures: readonly string[] | null,
): Promise<
  | (Pick<Compared, 'rows'> & {
      /** Not published yet, in any of them. */
      fresh: boolean
      languages: Array<{ culture: string; name: string }>
    })
  | undefined
> {
  const kind = await historyKindOf(db, key)
  if (!kind) return undefined
  const repo = await historyRepository(db, kind)
  const [history, draft] = [await repo.history(key), await repo.byKey(key)]
  if (!history || !draft) return undefined
  const asked = history.varies
    ? (cultures ?? draft.variants.flatMap((v) => (v.culture ? [v.culture] : [])))
    : [null]
  const rows = new Map<string, ComparedRow>()
  let fresh = true
  for (const culture of asked) {
    const live = history.versions.find((v) =>
      culture === null
        ? v.isCurrentPublished
        : liveIn(history, v.id).some((each) => sameCulture(each, culture)),
    )
    if (live) fresh = false
    const compared = await compareVersions(db, key, live?.id, undefined, culture ?? 'all')
    for (const row of compared?.rows ?? []) {
      const id = `${row.property}\u0000${row.culture ?? ''}\u0000${row.removed ?? ''}`
      if (!rows.has(id) || rows.get(id)?.same) rows.set(id, row)
    }
  }
  const languages = await db.q
    .selectFrom('language')
    .select(['iso_code', 'culture_name'])
    .orderBy('id')
    .execute()
  return {
    rows: [...rows.values()],
    fresh,
    languages: languages.map((l) => ({
      culture: String(l.iso_code),
      name: String(l.culture_name),
    })),
  }
}

interface SeenBlocks {
  contentData?: SeenData[]
  settingsData?: SeenData[]
  expose?: Array<{ contentKey: string; culture?: string | null }>
}
interface SeenData {
  key: string
  values?: Array<{ alias: string; culture?: string | null; value?: unknown }>
}

/**
 * A shared block list whose blocks vary, as one language sees it: the blocks shown there,
 * their values in it. For `all`, every block, each varying value named with its language
 * and the languages the block shows in.
 */
export function blocksAsSeen(value: unknown, show: HistoryShow): unknown {
  if (!blocksVaryByLanguage(value)) return value
  const blocks = (typeof value === 'string' ? safeParse(value) : value) as SeenBlocks
  const expose = blocks.expose ?? []
  const shownIn = (key: string) =>
    expose.filter((e) => e.contentKey.toLowerCase() === key.toLowerCase())
  const seenValues = (data: SeenData) =>
    show === 'all'
      ? (data.values ?? []).map((v) =>
          v.culture == null ? v : { ...v, alias: `${v.alias} (${v.culture})`, culture: null },
        )
      : (data.values ?? []).filter((v) => v.culture == null || sameCulture(v.culture, show))
  const hidden = (data: SeenData) =>
    show !== 'all' && !blockShownIn(blocks as BlockValue, data as BlockData, show)
  const withShown = (data: SeenData) => {
    const cultures = shownIn(data.key).flatMap((e) => (e.culture == null ? [] : [e.culture]))
    const values = seenValues(data)
    return show === 'all' && cultures.length > 0
      ? [...values, { alias: 'Shown in', culture: null, value: cultures.sort().join(', ') }]
      : values
  }
  const gone = new Set((blocks.contentData ?? []).filter(hidden).map((d) => d.key.toLowerCase()))
  return {
    ...blocks,
    layout: withoutBlocks((blocks as { layout?: unknown }).layout, gone),
    contentData: (blocks.contentData ?? [])
      .filter((d) => !gone.has(d.key.toLowerCase()))
      .map((d) => ({ ...d, values: withShown(d) })),
    settingsData: (blocks.settingsData ?? []).map((d) => ({ ...d, values: seenValues(d) })),
  }
}

/** A layout, its areas included, without the blocks named. */
function withoutBlocks(layout: unknown, gone: ReadonlySet<string>): unknown {
  if (Array.isArray(layout))
    return layout
      .filter((item) => !gone.has(String(item?.contentKey ?? '').toLowerCase()))
      .map((item) => withoutBlocks(item, gone))
  if (!layout || typeof layout !== 'object') return layout
  return Object.fromEntries(
    Object.entries(layout).map(([name, inner]) => [name, withoutBlocks(inner, gone)]),
  )
}

const safeParse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
