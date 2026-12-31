/**
 * What content imports have been applied here, and what each one touched.
 *
 * The rows exist so that reverting is a lookup rather than a guess: each change
 * remembers the event its node was at beforehand and the published event it was
 * serving, which together *are* the previously-live state.
 */

import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import { ChangeRepository } from './changes.ts'
import { keepServed, keptServed, type PageMarkers, type ServedLanguage } from './served-before.ts'

export type TransferDirection = 'import' | 'revert'
export type TransferRunStatus = 'applied' | 'reverted' | 'failed' | 'expected'
/**
 * What a run did to one node.
 *
 * `unchanged` is recorded too: a run that decided to do nothing still owns the
 * node. `recycle` is what a *revert* does to a node the import created, and it
 * is recorded so that reverting the revert knows to bring it back out of the
 * bin rather than only restoring its values. `unrecycle` is what a replace
 * does to a node it takes back out of the bin (story 476), so reverting the
 * run puts it back in.
 */
export type TransferAction = 'create' | 'update' | 'unchanged' | 'skip' | 'recycle' | 'unrecycle'

export interface TransferRun {
  id: string
  bundleId: string
  bundleLabel: string | null
  /** The npm package the content arrived in, and its version. */
  packageName: string | null
  packageVersion: string | null
  /** A site package's, an extension's (story 306) or a members file's (477); null for a run before that was recorded. */
  bundleType: 'site' | 'extension' | 'members' | 'users' | null
  /** Who signed its bundle, a key's fingerprint or a CI source's repository (story 316); null when nobody did. */
  signedBy?: string | null
  direction: TransferDirection
  revertsRunId: string | null
  schemaStateId: number
  startedAt: Date
  finishedAt: Date | null
  appliedBy: string | null
  nodeCount: number
  status: TransferRunStatus
  /**
   * What kind of run it is: a bundle or a replace, or (story 477) `members`, a members
   * file's import or its revert, which `site runs` and the Upgrades and imports dashboard leave out.
   */
  changeKind?: string
}

export interface TransferChange {
  id: number
  runId: string
  nodeKey: string
  kind: string
  action: TransferAction
  /** The node's latest event before this run, or null when the run created it. */
  beforeEventId: number | null
  /** The event it was serving before this run, or null if it was not published. */
  beforePublishedEventId: number | null
  /** What each language served before this run (story 594); absent on one from before it was kept. */
  servedBefore?: ServedLanguage[]
  /** The event this run appended, when it appended one. */
  eventId: number | null
}

/** A run as the content commands list it: a bundle, a whole site, or a bundle's revert. */
const BUNDLE_KINDS = ['bundle', 'replace']

export class TransferRunRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** Story 690: the run expected for this bundle's import, which the import fills. */
  async expectedFor(bundleId: string): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('bundle_id', '=', bundleId)
      .where('status', '=', 'expected')
      .executeTakeFirst()
    return row ? String(row.id) : undefined
  }

  /** Starts a run; one expected under its id (story 690) is filled instead. */
  async start(run: Omit<TransferRun, 'finishedAt' | 'status'>): Promise<void> {
    const values = {
      change_key: (await this.#hasOwnKey(run)) ? run.id : null,
      bundle_id: run.bundleId,
      bundle_label: run.bundleLabel,
      package_name: run.packageName,
      package_version: run.packageVersion,
      bundle_type: run.bundleType,
      signed_by: run.signedBy ?? null,
      direction: run.direction,
      reverts_run_id: run.revertsRunId,
      schema_state_id: run.schemaStateId,
      started_at: DbDate.toDb(run.startedAt),
      applied_by: run.appliedBy,
      node_count: run.nodeCount,
      status: 'applied',
    }
    const expected = await this.#db.q
      .updateTable('content_transfer_run')
      .set({ ...values, change_kind: run.changeKind ?? 'bundle', finished_at: null })
      .where('id', '=', run.id)
      .where('status', '=', 'expected')
      .executeTakeFirst()
    if (Number(expected.numUpdatedRows) > 0) return
    await this.#db.q
      .insertInto('content_transfer_run')
      .values({ ...(run.changeKind ? { change_kind: run.changeKind } : {}), id: run.id, ...values })
      .execute()
  }

  /**
   * Story 1082: an import is known by its bundle's id, the same on each site that imports it. Its
   * undo, and another import of the same bundle, are changes of their own, known by their run's.
   */
  async #hasOwnKey(run: Pick<TransferRun, 'id' | 'bundleId' | 'direction' | 'changeKind'>) {
    if (run.changeKind && !BUNDLE_KINDS.includes(run.changeKind)) return false
    if (run.direction === 'revert') return true
    const earlier = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('bundle_id', '=', run.bundleId)
      .where('direction', '=', 'import')
      .where('status', '<>', 'expected')
      .where('id', '<>', run.id)
      .limit(1)
      .execute()
    return earlier.length > 0
  }

  async finish(id: string, nodeCount: number): Promise<void> {
    await this.#db.q
      .updateTable('content_transfer_run')
      .set({ finished_at: DbDate.toDb(new Date()), node_count: nodeCount })
      .where('id', '=', id)
      .execute()
    await new ChangeRepository(this.#db).closeEditsHolding(id)
  }

  async record(change: Omit<TransferChange, 'id'>): Promise<void> {
    const row = await this.#db.q
      .insertInto('content_transfer_change')
      .values({
        run_id: change.runId,
        node_key: change.nodeKey,
        kind: change.kind,
        action: change.action,
        before_event_id: change.beforeEventId,
        before_published_event_id: change.beforePublishedEventId,
        event_id: change.eventId,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    if (change.servedBefore)
      await keepServed(
        this.#db,
        change.servedBefore.map((served) => ({ changeId: Number(row.id), served })),
      )
  }

  /** Records what a run did to each of several pages, in order. */
  async recordAll(changes: ReadonlyArray<Omit<TransferChange, 'id'>>): Promise<void> {
    for (const some of inChunks(changes)) {
      // One with what each language served needs its own id back.
      const rows = await this.#db.q
        .insertInto('content_transfer_change')
        .values(
          some.map((change) => ({
            run_id: change.runId,
            node_key: change.nodeKey,
            kind: change.kind,
            action: change.action,
            before_event_id: change.beforeEventId,
            before_published_event_id: change.beforePublishedEventId,
            event_id: change.eventId,
          })),
        )
        .returning(['id', 'node_key'])
        .execute()
      const idOf = new Map(rows.map((row) => [String(row.node_key), Number(row.id)]))
      await keepServed(
        this.#db,
        some.flatMap((change) =>
          (change.servedBefore ?? []).map((served) => ({
            changeId: idOf.get(change.nodeKey) as number,
            served,
          })),
        ),
      )
    }
  }

  async byId(id: string): Promise<TransferRun | undefined> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
    return row ? mapRun(row) : undefined
  }

  /**
   * The import of this bundle that still stands here, if there is one. A run
   * that was reverted does not count: the content is gone, so importing again
   * is the right answer. This is what makes `start --bundle` import once.
   */
  async appliedFor(bundleId: string): Promise<TransferRun | undefined> {
    const row = await this.#standing().where('bundle_id', '=', bundleId).executeTakeFirst()
    return row ? mapRun(row) : undefined
  }

  /** The latest standing import of a package's content, whichever version brought it. */
  async appliedForPackage(packageName: string): Promise<TransferRun | undefined> {
    const row = await this.#standing().where('package_name', '=', packageName).executeTakeFirst()
    return row ? mapRun(row) : undefined
  }

  /** Story 462: the version of a package whose content stood here at a time, if any did. */
  async versionAt(packageName: string, at: Date): Promise<string | undefined> {
    const row = await this.#standing()
      .where('package_name', '=', packageName)
      .where('started_at', '<=', DbDate.toDb(at) as never)
      .executeTakeFirst()
    return (row?.package_version as string | null | undefined) ?? undefined
  }

  /** The versions of a package one signer's bundles brought, in applied imports (story 316). */
  async versionsSignedBy(signer: string, packageName: string): Promise<string[]> {
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .select('package_version')
      .where('direction', '=', 'import')
      .where('status', '=', 'applied')
      .where('signed_by', '=', signer)
      .where('package_name', '=', packageName)
      .execute()
    return rows.flatMap((row) => (row.package_version ? [row.package_version] : []))
  }

  /** The latest standing import, narrowed by the caller. */
  #standing() {
    return this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('direction', '=', 'import')
      .where('status', '=', 'applied')
      .orderBy('started_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
  }

  /** Story 639: the newest import `site runs` lists that has not been reverted. */
  async lastStanding(): Promise<TransferRun | undefined> {
    const row = await this.#standing().where('change_kind', 'in', BUNDLE_KINDS).executeTakeFirst()
    return row ? mapRun(row) : undefined
  }

  /** Runs, newest first. */
  /** The bundles applied here and their reverts: not merges, edits or reverted changes (stories 381, 388). */
  async recent(limit = 20, offset = 0): Promise<TransferRun[]> {
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('change_kind', 'in', BUNDLE_KINDS)
      .orderBy('started_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset(offset)
      .execute()
    return rows.map(mapRun)
  }

  async count(): Promise<number> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(sql<number>`count(*)`.as('n'))
      .where('change_kind', 'in', BUNDLE_KINDS)
      .executeTakeFirst()
    return Number(row?.n ?? 0)
  }

  /** Story 477: the runs of one kind that moved people, `members`, newest first, and how many. */
  async ofKind(
    kind: string,
    limit = 20,
    offset = 0,
  ): Promise<{ total: number; items: TransferRun[] }> {
    const row = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(sql<number>`count(*)`.as('n'))
      .where('change_kind', '=', kind)
      .executeTakeFirst()
    const rows = await this.#db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .where('change_kind', '=', kind)
      .orderBy('started_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset(offset)
      .execute()
    return { total: Number(row?.n ?? 0), items: rows.map(mapRun) }
  }

  /**
   * Story 1076: how each page stood once a change was done with it: as the next change to it found
   * it. Absent where nothing has changed it since, or what did kept no more than its event.
   */
  async standingAfter(changes: readonly TransferChange[]): Promise<Map<number, PageMarkers>> {
    const next = new Map<number, TransferChange>()
    for (const some of inChunks(changes)) {
      const rows = await this.#db.q
        .selectFrom('content_transfer_change')
        .selectAll()
        .where(
          'node_key',
          'in',
          some.map((change) => change.nodeKey),
        )
        .where('id', '>', Math.min(...some.map((change) => change.id)))
        .orderBy('id')
        .execute()
      const of = Map.groupBy(rows.map(mapChange), (change) => change.nodeKey)
      for (const change of some) {
        const found = of.get(change.nodeKey)?.find((each) => each.id > change.id)
        if (found) next.set(change.id, found)
      }
    }
    const kept = await keptServed(
      this.#db,
      [...next.values()].map((change) => change.id),
    )
    const out = new Map<number, PageMarkers>()
    for (const [id, found] of next) {
      const served = kept.get(found.id)
      if (served)
        out.set(id, {
          head: found.beforeEventId ?? undefined,
          published: found.beforePublishedEventId ?? undefined,
          served,
        })
    }
    return out
  }

  /** Story 1075: the versions the changes to each of these pages found and left. */
  async versionsLeft(keys: readonly string[]): Promise<Map<string, number[]>> {
    const out = new Map<string, Set<number>>()
    for (const some of inChunks(new Set(keys))) {
      const rows = await this.#db.q
        .selectFrom('content_transfer_change')
        .select(['node_key', 'before_event_id', 'event_id'])
        .where('node_key', 'in', some)
        .execute()
      for (const row of rows) {
        const key = normaliseUuid(String(row.node_key))
        const own = out.get(key) ?? new Set()
        for (const event of [row.before_event_id, row.event_id])
          if (event !== null) own.add(Number(event))
        out.set(key, own)
      }
    }
    return new Map([...out].map(([key, events]) => [key, [...events].sort((x, y) => x - y)]))
  }

  /** Story 1075: how the last change to put each page in the bin found it, at or before a version. */
  async binnedAt(
    found: ReadonlyArray<{ key: string; event: number }>,
  ): Promise<Map<string, PageMarkers>> {
    const last = new Map<string, TransferChange>()
    const eventOf = new Map(found.map(({ key, event }) => [key, event]))
    for (const keys of inChunks(eventOf.keys())) {
      const rows = await this.#db.q
        .selectFrom('content_transfer_change')
        .selectAll()
        .where('node_key', 'in', keys)
        .where('action', '=', 'recycle')
        .where('before_event_id', 'is not', null)
        .orderBy('id')
        .execute()
      for (const row of rows.map(mapChange))
        if ((row.beforeEventId ?? 0) <= (eventOf.get(row.nodeKey) ?? 0)) last.set(row.nodeKey, row)
    }
    const kept = await keptServed(
      this.#db,
      [...last.values()].map(({ id }) => id),
    )
    return new Map(
      [...last].map(([key, row]) => [
        key,
        {
          head: row.beforeEventId ?? undefined,
          published: row.beforePublishedEventId ?? undefined,
          served: kept.get(row.id) ?? [],
        },
      ]),
    )
  }

  async changes(runId: string): Promise<TransferChange[]> {
    return this.#withServed(
      await this.#db.q
        .selectFrom('content_transfer_change')
        .selectAll()
        .where('run_id', '=', runId)
        .orderBy('id')
        .execute(),
    )
  }

  async #withServed(rows: ReadonlyArray<Record<string, unknown>>): Promise<TransferChange[]> {
    const changes = rows.map(mapChange)
    const kept = await keptServed(
      this.#db,
      changes.map((c) => c.id),
    )
    return changes.map((c) => {
      const servedBefore = kept.get(c.id)
      return servedBefore ? { ...c, servedBefore } : c
    })
  }
}

function mapRun(row: Record<string, unknown>): TransferRun {
  return {
    id: String(row.id),
    bundleId: String(row.bundle_id),
    bundleLabel: (row.bundle_label as string | null) ?? null,
    packageName: (row.package_name as string | null) ?? null,
    packageVersion: (row.package_version as string | null) ?? null,
    bundleType:
      row.bundle_type === 'site' ||
      row.bundle_type === 'extension' ||
      row.bundle_type === 'members' ||
      row.bundle_type === 'users'
        ? row.bundle_type
        : null,
    signedBy: (row.signed_by as string | null) ?? null,
    direction: String(row.direction) as TransferDirection,
    revertsRunId: (row.reverts_run_id as string | null) ?? null,
    schemaStateId: Number(row.schema_state_id),
    startedAt: DbDate.fromDb(row.started_at) ?? new Date(0),
    finishedAt: DbDate.fromDb(row.finished_at) ?? null,
    appliedBy: (row.applied_by as string | null) ?? null,
    nodeCount: Number(row.node_count),
    status: String(row.status) as TransferRunStatus,
    ...(row.change_kind ? { changeKind: String(row.change_kind) } : {}),
  }
}

function mapChange(row: Record<string, unknown>): TransferChange {
  const int = (value: unknown) => (value === null || value === undefined ? null : Number(value))
  return {
    id: Number(row.id),
    runId: String(row.run_id),
    nodeKey: String(row.node_key),
    kind: String(row.kind),
    action: String(row.action) as TransferAction,
    beforeEventId: int(row.before_event_id),
    beforePublishedEventId: int(row.before_published_event_id),
    eventId: int(row.event_id),
  }
}
