/**
 * Story 1161: what a change found live and left live, and something since took down, which undoing
 * the change leaves down. docs/changes.md, "Reverting".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { type ChangeItem, PLACE_PREFIX } from './changes.ts'
import type { DocumentRepository } from './documents.ts'
import { textsOf } from './kept-texts.ts'
import { BINNED_BELOW, type BinnedWith } from './removed-below.ts'
import { keptServed, type ServedLanguage } from './served-before.ts'
import type { TransferChange } from './transfer-runs.ts'

/** The kinds of change that keep a place of each item they took down, in one language or in all. */
const SAYS_TAKEN_DOWN: ReadonlySet<string> = new Set(['edit', 'merge', 'approval'])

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
  items: ReadonlyArray<Pick<ChangeItem, 'path' | 'class'>>,
  pagesOf: (kind: string) => DocumentRepository | undefined,
): Promise<TransferChange[]> {
  const binned = new Set(
    items.flatMap((i) => (i.class === BINNED_BELOW ? [i.path.slice('pages/'.length)] : [])),
  )
  const down = new Map<string, Set<number | null>>()
  for (const row of rows) {
    const key = normaliseUuid(row.nodeKey)
    if (row.action !== 'update' || binned.has(key)) continue
    if (!row.servedBefore?.some((each) => each.eventId !== null)) continue
    const pages = pagesOf(row.kind)
    const node = await pages?.nodes.byKey(key)
    if (!pages || !node || node.trashed) continue
    const now = (await pages.eventMarkers(key))?.served ?? []
    const gone = row.servedBefore.flatMap(({ languageId, eventId }) =>
      eventId !== null &&
      now.some((each) => each.languageId === languageId && each.eventId === null)
        ? [languageId]
        : [],
    )
    if (gone.length > 0) down.set(key, new Set(gone))
  }
  if (down.size === 0) return [...rows]
  const next = await servedNext(db, run.id, [...down.keys()])
  const placed = new Set(items.map((i) => i.path))
  const leftLive = (key: string, languageId: number | null): boolean => {
    const then = next.get(key)?.find((each) => each.languageId === languageId)
    if (then) return then.eventId !== null
    // Taken down since by its time or by the site's code, which are in no change.
    return SAYS_TAKEN_DOWN.has(run.kind ?? '') && !placed.has(`${PLACE_PREFIX}${key}`)
  }
  return rows.map((row) => {
    const key = normaliseUuid(row.nodeKey)
    const gone = down.get(key)
    if (!gone || !row.servedBefore) return row
    return {
      ...row,
      servedBefore: row.servedBefore.map((each) =>
        gone.has(each.languageId) && leftLive(key, each.languageId)
          ? { ...each, eventId: null }
          : each,
      ),
    }
  })
}
