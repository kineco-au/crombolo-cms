/**
 * Story 675: everything that changed a page, as its Info tab lists it, newest first: each
 * workspace merged into it, and each save or publish made directly in Main. A merge's versions
 * are those between the page's events before and after it; every other version of Main's is
 * its own entry. docs/comments.md, "Merged".
 */
import { normaliseUuid } from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  DbDate,
  DocumentRepository,
  NodeRepository,
  PageCommentRepository,
} from '@crombolo/data'
import { type Compared, compareVersions, type HistoryVersion, itemHistory } from './page-history.ts'
import { schemaLookup } from './seed/values.ts'
import { userNames, type Who } from './undo.ts'

export interface PageChange {
  /** `merge-<change>` or `version-<version>`. */
  id: string
  kind: 'merge' | 'saved' | 'published'
  /** The merged workspace's name; null for a save or publish in Main. */
  name: string | null
  at: string
  /** Who sent the merged workspace, or merged it when nobody sent it; who saved or published. */
  by: Who
  /** How many fields it changed, a publish counted as one. */
  changes: number
  /** How many threads its merge kept; 0 for a save or publish. */
  comments: number
}

export interface PageChangeInFull {
  change: PageChange
  /** Every field before and after: `from` the version before it, `to` its last. */
  compared: Compared
  /** What it did to the page's publishing: published it, or set when it goes live. */
  live: { at: string | null } | null
  /** When the versions compared were made: the one before it, none for a new page, and its last. */
  fromAt: string | null
  toAt: string
}

interface Merge {
  id: string
  name: string
  at: Date
  by: Who
  before: number | null
  after: number | null
  publishAt: Date | null
  changeKey: string | null
}

async function mergesOf(db: Db, key: string): Promise<Merge[]> {
  const rows = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select([
      'r.id',
      'r.name',
      'r.bundle_label',
      'r.finished_at',
      'r.started_at',
      'r.applied_by',
      'r.change_key',
      'c.before_event_id',
      'c.event_id',
    ])
    .where('c.node_key', '=', normaliseUuid(key))
    .where('r.change_kind', '=', 'merge')
    .where('r.status', '!=', 'failed')
    .execute()
  if (rows.length === 0) return []
  const changeKeys = rows.flatMap((row) => (row.change_key ? [String(row.change_key)] : []))
  const requests =
    changeKeys.length > 0
      ? await db.q
          .selectFrom('workspace_request')
          .select(['change_key', 'sent_by', 'publish_at'])
          .where('change_key', 'in', changeKeys)
          .execute()
      : []
  const people = await userNames(db, [
    ...rows.flatMap((row) => (row.applied_by ? [normaliseUuid(String(row.applied_by))] : [])),
    ...requests.map((r) => normaliseUuid(String(r.sent_by))),
  ])
  const who = (key: string | null): Who =>
    key ? { key: normaliseUuid(key), name: people.get(normaliseUuid(key)) ?? key } : null
  return rows.map((row) => {
    const request = requests.find((r) => String(r.change_key) === String(row.change_key))
    return {
      id: String(row.id),
      name: String(row.name ?? row.bundle_label ?? ''),
      at: DbDate.fromDb(row.finished_at ?? row.started_at) ?? new Date(0),
      by: who(request ? String(request.sent_by) : row.applied_by ? String(row.applied_by) : null),
      before: row.before_event_id === null ? null : Number(row.before_event_id),
      after: row.event_id === null ? null : Number(row.event_id),
      publishAt: request ? (DbDate.fromDb(request.publish_at) ?? null) : null,
      changeKey: row.change_key ? String(row.change_key) : null,
    }
  })
}

const inMerge = (merge: Merge, version: HistoryVersion) => {
  const id = Number(version.id)
  return merge.after !== null && id <= merge.after && (merge.before === null || id > merge.before)
}

const fieldsOf = (versions: readonly HistoryVersion[]) =>
  new Set(versions.flatMap((v) => v.changes.map((c) => `${c.property}|${c.culture ?? ''}`))).size

interface Gathered {
  change: PageChange
  /** Its versions, oldest first. */
  versions: HistoryVersion[]
  merge?: Merge
}

async function gathered(db: Db, key: string): Promise<Gathered[] | undefined> {
  const history = await itemHistory(db, key)
  if (history?.page.kind !== 'document') return undefined
  const node = await new NodeRepository(db).byKey(normaliseUuid(key))
  const merges = await mergesOf(db, key)
  const kept = node ? await new PageCommentRepository(db).mergedCounts(node.id) : new Map()
  const versions = [...history.versions].reverse()
  const taken = new Set<string>()
  const out: Gathered[] = []
  for (const merge of merges) {
    const own = versions.filter((v) => inMerge(merge, v))
    for (const v of own) taken.add(v.id)
    const published = own.some((v) => v.kind === 'publish')
    out.push({
      merge,
      versions: own,
      change: {
        id: `merge-${merge.id}`,
        kind: 'merge',
        name: merge.name,
        at: merge.at.toISOString(),
        by: merge.by,
        changes: fieldsOf(own) + (published || merge.publishAt ? 1 : 0),
        comments: kept.get(merge.id) ?? 0,
      },
    })
  }
  for (const v of versions) {
    if (taken.has(v.id)) continue
    const published = v.kind === 'publish'
    out.push({
      versions: [v],
      change: {
        id: `version-${v.id}`,
        kind: published ? 'published' : 'saved',
        name: null,
        at: v.date,
        by: v.by,
        changes: fieldsOf([v]) + (published ? 1 : 0),
        comments: 0,
      },
    })
  }
  return out.sort((a, b) => b.change.at.localeCompare(a.change.at))
}

/** A page's changes, newest first, `take` of them from `skip`; undefined for no such page. */
export async function pageChanges(
  db: Db,
  key: string,
  { skip = 0, take = 5 }: { skip?: number; take?: number } = {},
): Promise<{ total: number; items: PageChange[] } | undefined> {
  const all = await gathered(db, key)
  if (!all) return undefined
  return { total: all.length, items: all.slice(skip, skip + take).map((g) => g.change) }
}

/** One of a page's changes with every field before and after it. */
export async function pageChange(
  db: Db,
  key: string,
  id: string,
): Promise<PageChangeInFull | undefined> {
  const all = await gathered(db, key)
  const found = all?.find((g) => g.change.id === id)
  const last = found?.versions.at(-1)
  const first = found?.versions[0]
  if (!found || !last || !first) return found ? emptyChange(db, key, found) : undefined
  const history = (await itemHistory(db, key))?.versions ?? []
  const before = [...history].reverse().filter((v) => Number(v.id) < Number(first.id))
  const compared = await compareVersions(db, key, before.at(-1)?.id, last.id)
  if (!compared) return undefined
  return {
    change: found.change,
    compared,
    live: liveOf(found),
    fromAt: before.at(-1)?.date ?? null,
    toAt: last.date,
  }
}

/** A merge that wrote no version of the page: only its publish, or its time. */
async function emptyChange(
  db: Db,
  key: string,
  found: Gathered,
): Promise<PageChangeInFull | undefined> {
  const history = (await itemHistory(db, key))?.versions ?? []
  const at = history.find((v) => v.date <= found.change.at)
  if (!at) return undefined
  const compared = await compareVersions(db, key, at.id, at.id)
  return compared
    ? { change: found.change, compared, live: liveOf(found), fromAt: at.date, toAt: at.date }
    : undefined
}

const liveOf = (found: Gathered): PageChangeInFull['live'] =>
  found.merge?.publishAt
    ? { at: found.merge.publishAt.toISOString() }
    : found.versions.some((v) => v.kind === 'publish')
      ? { at: null }
      : null

/** The merge a change of the page is, by its id, with its name and when. */
export async function mergeOfPage(
  db: Db,
  key: string,
  id: string,
): Promise<PageChange | undefined> {
  const found = (await gathered(db, key))?.find((g) => g.change.id === id)
  return found?.merge ? found.change : undefined
}

/** The merges into a page, by their change's id. */
export async function pageMerges(db: Db, key: string): Promise<Map<string, PageChange>> {
  return new Map(
    ((await gathered(db, key)) ?? []).flatMap((g) =>
      g.merge ? [[g.merge.id, g.change] as const] : [],
    ),
  )
}

/** A thread a merge kept, read only, with the merge it came in. */
export interface MergedThread {
  id: string
  merge: { id: string; name: string; at: string; by: Who }
  property: { alias: string; name: string } | null
  culture: string | null
  resolved: { by: Who; at: string } | null
  comments: Array<{
    id: string
    author: { key: string; name: string }
    text: string
    at: string
    editedAt: string | null
    mentions: Array<{ key: string; name: string }>
  }>
}

/**
 * The threads the merges into a page kept, newest merge first and each merge's oldest first:
 * of one merge, by its change's id, or of them all.
 */
export async function mergedThreads(
  db: Db,
  key: string,
  changeId?: string,
): Promise<MergedThread[] | undefined> {
  const node = await new NodeRepository(db).byKey(normaliseUuid(key))
  if (!node) return undefined
  const merges = await pageMerges(db, key)
  const threads = await new PageCommentRepository(db).mergedOf(
    node.id,
    changeId === undefined ? undefined : [changeId],
  )
  const names = new Map<string, string>()
  if (threads.some((t) => t.property)) {
    const state = await currentSchemaState(db)
    const doc = await new DocumentRepository(db, {
      nodeState: { version: state.version, revision: state.revision },
    }).byKey(key)
    if (doc)
      for (const p of await schemaLookup(db).repos.document.resolveProperties(doc.contentTypeKey))
        names.set(p.alias, p.name || p.alias)
  }
  return threads
    .flatMap((t) => {
      const merge = t.changeId ? merges.get(t.changeId) : undefined
      if (!merge || !t.changeId) return []
      return [
        {
          id: t.id,
          merge: { id: t.changeId, name: merge.name ?? '', at: merge.at, by: merge.by },
          property: t.property
            ? { alias: t.property, name: names.get(t.property) ?? t.property }
            : null,
          culture: t.culture,
          resolved: t.resolvedAt ? { by: t.resolvedBy, at: t.resolvedAt.toISOString() } : null,
          comments: t.comments.map((c) => ({
            id: c.id,
            author: c.author,
            text: c.text,
            at: c.createdAt.toISOString(),
            editedAt: c.editedAt?.toISOString() ?? null,
            mentions: c.mentions,
          })),
        },
      ]
    })
    .sort((a, b) => b.merge.at.localeCompare(a.merge.at))
}
