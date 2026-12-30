/**
 * Story 1161: what a change found live and left live, and something since took down, which undoing
 * the change leaves down. docs/changes.md, "Reverting".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { type ChangeItem, type PagePlace, PLACE_PREFIX } from './changes.ts'
import type { DocumentRepository } from './documents.ts'
import { textsOf } from './kept-texts.ts'
import { BINNED_BELOW, type BinnedWith } from './removed-below.ts'
import { keptServed, type ServedLanguage } from './served-before.ts'
import type { TransferChange } from './transfer-runs.ts'

/** The kinds of change that keep a place of each item they took down, in one language or in all. */
const SAYS_TAKEN_DOWN: ReadonlySet<string> = new Set(['edit', 'merge', 'approval'])

/** Whether a change took an item down in a language, by the place it keeps; undefined where that can't tell. */
function tookDown(
  item: Pick<ChangeItem, 'before' | 'after'> | undefined,
  culture: string | null,
): boolean | undefined {
  if (!item) return false
  const [was, is] = [item.before, item.after].map(
    (text) => JSON.parse(text ?? 'null') as PagePlace | null,
  )
  if (!was || !is) return undefined
  if (was.published && !is.published) return true
  if (is.down) return is.down.some((each) => each.toLowerCase() === culture?.toLowerCase())
  return was.parentKey === is.parentKey && !was.trashed === !is.trashed ? true : undefined
}

/** What each item served as the first change after this one came to it, by key. */
async function servedNext(
  db: Db,
  runId: string,
  keys: readonly string[],
): Promise<Map<string, ServedLanguage[]>> {
  const found: Array<{ key: string; at: number; served: ServedLanguage[] }> = []
  const note = (key: string, at: unknown, served: ServedLanguage[] | undefined) => {
    if (served) found.push({ key, at: DbDate.fromDb(at)?.getTime() ?? 0, served })
  }
  for (const some of inChunks(keys)) {
    const later = db.q
      .selectFrom('content_transfer_run as r')
      .innerJoin('content_transfer_run as self', (join) => join.on('self.id', '=', runId))
      .select('r.finished_at')
      .where('r.id', '<>', runId)
      .whereRef('r.finished_at', '>=', 'self.finished_at')
    const rows = await later
      .innerJoin('content_transfer_change as c', 'c.run_id', 'r.id')
      .select(['c.id', 'c.node_key'])
      .where('c.node_key', 'in', some)
      .execute()
    const kept = await keptServed(
      db,
      rows.map((row) => Number(row.id)),
    )
    for (const row of rows)
      note(normaliseUuid(String(row.node_key)), row.finished_at, kept.get(Number(row.id)))
    const items = await later
      .innerJoin('change_item as i', 'i.run_id', 'r.id')
      .select(['i.path', 'i.before_hash'])
      .where('i.class', '=', BINNED_BELOW)
      .where(
        'i.path',
        'in',
        some.map((key) => `pages/${key}`),
      )
      .execute()
    const texts = await textsOf(
      db,
      items.map((item) => item.before_hash),
    )
    for (const item of items) {
      const text = texts.get(String(item.before_hash))
      const was = text === undefined ? undefined : (JSON.parse(text) as BinnedWith)
      note(String(item.path).slice('pages/'.length), item.finished_at, was?.served)
    }
  }
  const next = new Map<string, ServedLanguage[]>()
  for (const { key, served } of found.sort((a, b) => a.at - b.at))
    if (!next.has(key)) next.set(key, served)
  return next
}

/**
 * A change's rows as undoing it puts them back: a language it left live, and that is down now, is
 * as if it had been down before. One the change took down itself, or put in the bin, is as it was.
 */
export async function leavingDown(
  db: Db,
  run: { id: string; kind: string | null | undefined },
  rows: readonly TransferChange[],
  items: ReadonlyArray<Pick<ChangeItem, 'path' | 'class' | 'before' | 'after'>>,
  pagesOf: (kind: string) => DocumentRepository | undefined,
): Promise<{
  rows: TransferChange[]
  /** The items it says it took down in a language that is down still, by key (story 1162). */
  again: Set<string>
}> {
  const binned = new Set(
    items.flatMap((i) => (i.class === BINNED_BELOW ? [i.path.slice('pages/'.length)] : [])),
  )
  const down = new Map<string, Map<number | null, string | null>>()
  for (const row of rows) {
    const key = normaliseUuid(row.nodeKey)
    if (row.action !== 'update' || binned.has(key)) continue
    if (!row.servedBefore?.some((each) => each.eventId !== null)) continue
    const pages = pagesOf(row.kind)
    const node = await pages?.nodes.byKey(key)
    if (!pages || !node || node.trashed) continue
    const now = (await pages.eventMarkers(key))?.served ?? []
    const gone = row.servedBefore.flatMap(({ languageId, culture, eventId }) =>
      eventId !== null &&
      now.some((each) => each.languageId === languageId && each.eventId === null)
        ? [[languageId, culture] as const]
        : [],
    )
    if (gone.length > 0) down.set(key, new Map(gone))
  }
  const again = new Set<string>()
  if (down.size === 0) return { rows: [...rows], again }
  const next = await servedNext(db, run.id, [...down.keys()])
  const placed = new Map(items.map((i) => [i.path, i]))
  const stays = new Map<string, Set<number | null>>()
  for (const [key, gone] of down)
    for (const [languageId, culture] of gone) {
      const took = SAYS_TAKEN_DOWN.has(run.kind ?? '')
        ? tookDown(placed.get(`${PLACE_PREFIX}${key}`), culture)
        : undefined
      const then = next.get(key)?.find((each) => each.languageId === languageId)
      const leftLive = took === undefined ? then !== undefined && then.eventId !== null : !took
      if (leftLive) stays.set(key, (stays.get(key) ?? new Set()).add(languageId))
      else if (took) again.add(key)
    }
  const back = rows.map((row) => {
    const key = normaliseUuid(row.nodeKey)
    const staying = stays.get(key)
    if (!staying || !row.servedBefore) return row
    return {
      ...row,
      servedBefore: row.servedBefore.map((each) =>
        staying.has(each.languageId) ? { ...each, eventId: null } : each,
      ),
    }
  })
  return { rows: back, again }
}
