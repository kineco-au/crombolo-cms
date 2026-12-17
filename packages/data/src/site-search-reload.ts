/**
 * Site search indexed again from what is published (story 629), and how far that is: when it
 * began and how many pages it has are kept in the database, so every node says the same.
 */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { now } from './query.ts'
import { searchProvidersOf } from './search-providers.ts'

const KEY = 'Crombolo.SiteSearchReload'

/**
 * `down`: what answers site search does not respond; a reload under way waits for it.
 * `setting-up`: it has no index for this site to answer from yet (story 596).
 */
export type SiteSearchStatus = 'ready' | 'reloading' | 'setting-up' | 'down'

export interface SiteSearchState {
  provider: string
  status: SiteSearchStatus
  /** Pages visitors can find; null where the provider cannot say. */
  pages: number | null
  /** Pages waiting to be indexed, edits among them. */
  pending: number
  /** The reload under way: pages done, of all it began with. */
  reload: { done: number; total: number } | null
}

const pagesQueued = (db: Db) =>
  db.q
    .selectFrom('search_index_queue as q')
    .innerJoin('node as n', 'n.id', 'q.node_id')
    .where('n.node_object_type', '=', ObjectTypes.Document)

/** Marks the pages queued now as a reload. Call in the transaction that queued them. */
export async function markSiteSearchReload(tx: Db): Promise<void> {
  const queued = await pagesQueued(tx)
    .select((eb) => [eb.fn.countAll().as('total'), eb.fn.max('q.queued_at').as('last')])
    .executeTakeFirst()
  const last = DbDate.fromDb(queued?.last)
  // Postgres keeps microseconds, which a Date drops: the next millisecond holds them all.
  const until = DbDate.toDb(new Date((last ?? new Date()).getTime() + 1))
  const value = JSON.stringify({ until, total: Number(queued?.total ?? 0) })
  await tx.q
    .insertInto('key_value')
    .values({ key: KEY, value, update_date: now(tx) })
    .onConflict((oc) => oc.column('key').doUpdateSet({ value, update_date: now(tx) }))
    .execute()
}

async function reloadUnderWay(db: Db): Promise<SiteSearchState['reload']> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', KEY)
    .executeTakeFirst()
  if (!row?.value) return null
  const { until, total } = JSON.parse(row.value) as { until: string; total: number }
  // A page edited meanwhile is queued again later than this, and counts as done.
  const left = await pagesQueued(db)
    .select((eb) => eb.fn.countAll().as('n'))
    .where('q.queued_at', '<=', until)
    .executeTakeFirst()
  const waiting = Number(left?.n ?? 0)
  return waiting === 0 ? null : { done: Math.max(0, total - waiting), total }
}

/**
 * Ends a reload once a provider outside the database was given every page of it: what is left
 * is only what it refused (`outside_failed_at` later than the page was queued).
 */
export async function settleSiteSearchReload(db: Db): Promise<void> {
  const { site } = searchProvidersOf(db)
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', KEY)
    .executeTakeFirst()
  if (!row?.value) return
  const { until } = JSON.parse(row.value) as { until: string }
  const owed = await pagesQueued(db)
    .select('q.node_id')
    .where('q.queued_at', '<=', until)
    .where((eb) =>
      eb.or([
        eb('q.outside_failed_at', 'is', null),
        eb('q.outside_failed_at', '<=', eb.ref('q.queued_at')),
      ]),
    )
    .limit(1)
    .execute()
  if (owed.length > 0) return
  await site.filled?.()
  // Not one marked again meanwhile.
  await db.q.deleteFrom('key_value').where('key', '=', KEY).where('value', '=', row.value).execute()
}

export async function siteSearchState(db: Db): Promise<SiteSearchState> {
  const provider = searchProvidersOf(db).site
  const [reload, waiting, up, pages, prepared] = await Promise.all([
    reloadUnderWay(db),
    pagesQueued(db)
      .select((eb) => eb.fn.countAll().as('n'))
      .executeTakeFirst(),
    provider.health
      ? provider.health().then(
          (health) => health.ok,
          () => false,
        )
      : true,
    provider.stats().then(
      (stats) => stats.documentCount,
      () => null,
    ),
    provider.prepared?.().catch(() => undefined),
  ])
  const settingUp = up && prepared !== undefined && prepared !== 'ready'
  return {
    provider: provider.name,
    status: settingUp
      ? 'setting-up'
      : up && pages !== null
        ? reload
          ? 'reloading'
          : 'ready'
        : 'down',
    pages: settingUp ? 0 : pages,
    pending: Number(waiting?.n ?? 0),
    reload,
  }
}
