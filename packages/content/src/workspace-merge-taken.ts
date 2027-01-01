/**
 * Story 1011: what a publish takes away from Main, kept in its change as Main had it, whatever the
 * same publish did to it before or after. docs/changes.md, "Changed more than once by one publish".
 */
import { normaliseUuid, type ObjectType } from '@crombolo/core'
import {
  ACCESS_PREFIX,
  type BinnedWith,
  belowItems,
  binnedItems,
  binnedWith,
  type ChangeItemInput,
  type ContentKind,
  type Db,
  type DocumentRepository,
  goesWith,
  inBinFrom,
  inChunks,
  type KeptLimits,
  keptAbove,
  keptLimits,
  type NodeRow,
  type PagePlace,
  PLACE_PREFIX,
  type RemovedTop,
  type RemovedWith,
  removedAll,
  type ServedLanguage,
  type WorkspacePending,
} from '@crombolo/data'

/** A page's events before and after a merge, which its change records (story 381). */
export interface PageChange {
  key: string
  kind: ContentKind | 'element-folder' | 'blueprint-folder'
  action: 'create' | 'update' | 'recycle' | 'unrecycle'
  beforeEventId: number | null
  beforePublishedEventId: number | null
  servedBefore?: ServedLanguage[]
  eventId: number | null
}

/** Where a deleted page's state is kept among its change's items (story 383). */
export const REMOVED_PAGE_PREFIX = 'pages/'

/** Story 411: a page's place before and after, as its change keeps it. */
export const placeItem = (
  key: string,
  before: PagePlace,
  after: { parentKey: string | null; published: boolean; trashed?: boolean; down?: string[] },
): ChangeItemInput => ({
  path: `${PLACE_PREFIX}${normaliseUuid(key)}`,
  kind: 'page',
  class: 'none',
  before: JSON.stringify(before),
  after: JSON.stringify(after),
})

interface Stood {
  row: NodeRow
  kind: ContentKind
  /** Where it was, and its versions. */
  was: BinnedWith
  /** It whole, where it may go for good or the publish does more to it. */
  whole?: RemovedWith
}

/** What it did to one of them: rows and items it recorded before `from` are another workspace's. */
interface Recorded {
  pages: PageChange[]
  items: ChangeItemInput[]
  from: { pages: number; items: number }
}

const bare = ({ limits: _, ...whole }: RemovedWith) => whole

export class TakenFromMain {
  readonly #stood: ReadonlyMap<string, Stood>
  readonly #db: Db
  readonly #shared: DocumentRepository
  /** Deleted for good each by itself, with what was in the bin from it. */
  readonly #deleted = new Map<string, string[]>()

  private constructor(db: Db, shared: DocumentRepository, stood: ReadonlyMap<string, Stood>) {
    this.#db = db
    this.#shared = shared
    this.#stood = stood
  }

  /** Reads all a publish may take away, before it writes anything. */
  static async before(
    db: Db,
    shared: DocumentRepository,
    workspace: number,
    pending: readonly WorkspacePending[],
    /** Main's items it writes. */
    written: ReadonlySet<number>,
    kindOf: (objectType: string) => ContentKind | undefined,
  ): Promise<TakenFromMain> {
    const going = pending.filter(({ kind }) => kind === 'delete' || kind === 'trash')
    const stood = new Map<string, Stood>()
    if (going.length === 0) return new TakenFromMain(db, shared, stood)
    const deletes = new Set(going.flatMap((p) => (p.kind === 'delete' ? [p.nodeId] : [])))
    const tops = new Set(going.map((p) => p.nodeId))
    const with_ = await goesWith(db, workspace, pending)
    const rows = new Map<number, NodeRow>()
    /** Those it needs whole: what may go for good, each at the top, and what it does more to. */
    const whole = new Set([
      ...tops,
      ...written,
      ...pending.flatMap((p) => (p.kind === 'move' || p.kind === 'sort' ? [p.nodeId] : [])),
    ])
    for (const [id, below] of with_) if (deletes.has(id)) for (const each of below) whole.add(each)
    for (const ids of inChunks(new Set([...tops, ...[...with_.values()].flat()])))
      for (const node of await shared.nodes.byIds(ids)) rows.set(node.id, node)
    for (const id of tops) {
      const top = rows.get(id)
      if (!top || top.workspaceId) continue
      for (const node of await shared.nodes.below(top, [top.objectType as string])) {
        rows.set(node.id, node)
        if (deletes.has(id)) whole.add(node.id)
      }
    }
    const mains = [...rows.values()].filter((node) => !node.workspaceId)
    const limits = new Map<string, KeptLimits>()
    for (const some of inChunks(mains))
      for (const [key, each] of await keptLimits(db, some)) limits.set(key, each)
    const limited = async () => limits
    for (const [type, some] of Map.groupBy(mains, (node) => node.objectType as ObjectType)) {
      const kind = kindOf(type)
      if (!kind) continue
      const repo = shared.ofKind(kind)
      const docs = new Map(
        (
          await removedAll(
            repo,
            some.filter((node) => whole.has(node.id)),
            limited,
          )
        ).map(({ key, was }) => [key, was]),
      )
      const byKey = new Map(some.map((row) => [normaliseUuid(row.key), row]))
      for (const was of await binnedWith(db, repo, some, limited)) {
        const doc = docs.get(was.key)
        stood.set(was.key, {
          row: byKey.get(was.key) as NodeRow,
          kind,
          was,
          ...(doc ? { whole: doc } : {}),
        })
      }
    }
    return new TakenFromMain(db, shared, stood)
  }

  has(key: string): boolean {
    return this.#stood.has(normaliseUuid(key))
  }

  /** An item of Main's is about to go for good. */
  async goes(node: NodeRow): Promise<void> {
    this.#deleted.set(normaliseUuid(node.key), await inBinFrom(this.#db, node))
  }

  /**
   * Once all of it is done, puts in the change what became of each of them as Main had it, in place
   * of what was recorded of it on the way.
   */
  async record({ pages, items, from }: Recorded): Promise<void> {
    if (this.#stood.size === 0) return
    const now = new Map<string, NodeRow>()
    for (const keys of inChunks(this.#stood.keys()))
      for (const node of await this.#shared.nodes.byKeys(keys))
        now.set(normaliseUuid(node.key), node)
    const keyOf = new Map([...now].map(([key, node]) => [node.id, key]))
    /** Whether the bin holds it below another of them that this put there. */
    const coveredIn = (node: NodeRow) =>
      node.path.split(',').some((part) => {
        const above = keyOf.get(Number(part))
        return (
          above !== undefined && Number(part) !== node.id && !this.#stood.get(above)?.row.trashed
        )
      })
    const settled = new Set<string>()
    const rows: PageChange[] = []
    const kept: ChangeItemInput[] = []
    const row = ({ kind, was }: Stood, more: Pick<PageChange, 'action' | 'eventId'>) =>
      rows.push({
        key: was.key,
        kind,
        beforeEventId: was.head,
        beforePublishedEventId: was.published,
        servedBefore: was.served,
        ...more,
      })
    const top = (each: Stood, more: Partial<RemovedTop> = {}) => {
      if (each.whole) {
        const { kind: _, served: _served, ...doc } = each.whole
        kept.push({
          path: `${REMOVED_PAGE_PREFIX}${each.was.key}`,
          kind: 'page',
          class: 'none',
          before: JSON.stringify({ ...doc, isTrashed: each.row.trashed, ...more }),
          after: null,
        })
      }
      row(each, { action: 'recycle', eventId: null })
    }
    for (const [key, each] of this.#stood) {
      const node = now.get(key)
      if (!node) {
        settled.add(key)
        const inBin = this.#deleted.get(key)
        const above = each.was.parentKey ? normaliseUuid(each.was.parentKey) : null
        const wentWith = above !== null && this.#stood.has(above) && !now.has(above)
        // It goes back to the bin, with what was below it there.
        if (each.row.trashed && !wentWith) top(each, keptAbove({ inBin: [] }))
        else if (inBin && !each.row.trashed) top(each, keptAbove({ inBin }))
        else if (each.whole) kept.push(...belowItems({ items: [{ key, was: each.whole }] }))
      } else if (node.trashed) {
        settled.add(key)
        if (each.row.trashed) {
          // It was in the bin already: what matters is whether it stands there as it did.
          const head = (await this.#shared.ofKind(each.kind).eventMarkers(key))?.head ?? null
          if (each.row.parentId === node.parentId) {
            // Edited there all the same, which undoing it puts back.
            if (head !== each.was.head) row(each, { action: 'update', eventId: head })
            continue
          }
          const along = await this.#shared.nodes.below(node, [node.objectType as string])
          row(each, { action: 'update', eventId: head })
          kept.push(
            placeItem(
              key,
              {
                parentKey: each.was.parentKey,
                published: false,
                trashed: true,
                along: along.map((below) => normaliseUuid(below.key)),
              },
              { parentKey: keyOf.get(node.parentId) ?? null, published: false, trashed: true },
            ),
          )
        } else if (node.parentId > 0 && coveredIn(node))
          kept.push(
            ...binnedItems([{ ...each.was, ...(each.whole ? { was: bare(each.whole) } : {}) }]),
          )
        else top(each)
      }
    }
    const recorded = (path: string) =>
      [REMOVED_PAGE_PREFIX, PLACE_PREFIX].some(
        (prefix) =>
          path.startsWith(prefix) && settled.has(normaliseUuid(path.slice(prefix.length))),
      ) ||
      // Who might see one that is gone is kept with it.
      (path.startsWith(ACCESS_PREFIX) &&
        !now.has(normaliseUuid(path.slice(ACCESS_PREFIX.length))) &&
        settled.has(normaliseUuid(path.slice(ACCESS_PREFIX.length))))
    const stay = <T>(list: T[], start: number, is: (each: T) => boolean, more: readonly T[]) =>
      list.push(...list.splice(start).filter((each) => !is(each)), ...more)
    stay(pages, from.pages, ({ key }) => settled.has(normaliseUuid(key)), rows)
    stay(items, from.items, ({ path }) => recorded(path), kept)
  }
}
