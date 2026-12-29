/**
 * What an import last applied to each node (story 163): the base a later import
 * compares the bundle and the site against. Written inside the import's
 * transaction, with the state it replaced, so a revert can put it back.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository } from './nodes.ts'

/** One node as an import left it. Values are keyed by `appliedValueKey`, names by culture. */
export interface AppliedState {
  values: Record<string, unknown>
  /**
   * Story 982: each environment's value is under a key of its own. Absent before 0.117.0, when the
   * last of a field's values took the one key.
   */
  byEnvironment?: true
  names: Record<string, string>
  parent: string | null
  /** The order the bundle gave it among its siblings. */
  bundleSortOrder: number
  /** The order it had here once the import was done. */
  sortOrder: number
}

export const appliedValueKey = (
  alias: string,
  culture: string | null,
  segment: string | null,
  environment?: string | null,
) => `${alias}|${culture ?? ''}|${segment ?? ''}${environment ? `|${environment}` : ''}`

interface AppliedField {
  alias: string
  culture: string | null
  segment: string | null
  environment?: string | null
}

/**
 * Reads what an import remembered of a field, or undefined where that can't be told: an earlier
 * release's one value for a field that has any for an environment in `among`. Pure.
 */
export function appliedReader(
  state: AppliedState | undefined,
  among: readonly AppliedField[],
): (field: AppliedField) => { value: unknown } | undefined {
  if (!state) return () => undefined
  const shared = (v: AppliedField) => appliedValueKey(v.alias, v.culture, v.segment)
  const unsure = new Set(
    state.byEnvironment ? [] : among.filter((v) => v.environment).map((v) => shared(v)),
  )
  return (field) =>
    unsure.has(shared(field))
      ? undefined
      : {
          value:
            state.values[
              appliedValueKey(field.alias, field.culture, field.segment, field.environment)
            ],
        }
}

/**
 * Story 980: what a staged import brought of an item, by its key, held with its workspace until that
 * is published. A null state forgets it: what an undo held in a workspace puts back.
 */
export type BroughtItems = Record<string, BroughtItem>
export interface BroughtItem {
  state: AppliedState | null
  /** Its order here is what Main has once it is published. */
  orderHere?: true
}

/** A node's row as it is kept by the change that put another in its place (story 957). */
interface KeptRow {
  run: string
  state: string
  previousRun: string | null
  previous: string | null
}

type StoredRow = {
  run_id: string
  state: string
  previous_run_id: string | null
  previous_state: string | null
}

/** What a revert changed of it: the row there was and the one there is, null for none. */
export interface AppliedMove {
  key: string
  before: string | null
  after: string | null
}

const parse = (text: unknown): AppliedState | null =>
  text === null || text === undefined ? null : (JSON.parse(String(text)) as AppliedState)

export class ContentAppliedRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async byKeys(keys: readonly string[]): Promise<Map<string, AppliedState>> {
    const out = new Map<string, AppliedState>()
    for (let i = 0; i < keys.length; i += 500) {
      const chunk = keys.slice(i, i + 500).map(normaliseUuid)
      if (chunk.length === 0) continue
      const rows = await this.#db.q
        .selectFrom('content_applied')
        .select(['node_key', 'state'])
        .where('node_key', 'in', chunk)
        .execute()
      for (const row of rows) {
        const state = parse(row.state)
        if (state) out.set(normaliseUuid(String(row.node_key)), state)
      }
    }
    return out
  }

  /** Records what a run applied to a node, keeping what it replaced. */
  async record(key: string, runId: string, state: AppliedState): Promise<void> {
    const nodeKey = normaliseUuid(key)
    const was = await this.#db.q
      .selectFrom('content_applied')
      .select(['run_id', 'state'])
      .where('node_key', '=', nodeKey)
      .executeTakeFirst()
    const now = DbDate.toDb(new Date())
    if (!was) {
      await this.#db.q
        .insertInto('content_applied')
        .values({
          node_key: nodeKey,
          run_id: runId,
          state: JSON.stringify(state),
          applied_at: now,
          previous_run_id: null,
          previous_state: null,
        })
        .execute()
      return
    }
    await this.#db.q
      .updateTable('content_applied')
      .set({
        run_id: runId,
        state: JSON.stringify(state),
        applied_at: now,
        previous_run_id: String(was.run_id),
        previous_state: String(was.state),
      })
      .where('node_key', '=', nodeKey)
      .execute()
  }

  /**
   * Story 980: records what a workspace brought as the change its publish made. An item whose record
   * says the same already keeps it, so that undoing the import that made it forgets it still.
   */
  async published(brought: BroughtItems, runId: string): Promise<void> {
    await this.#take(brought, (was) => ({
      run_id: runId,
      previous_run_id: was?.run_id ?? null,
      previous_state: was?.state ?? null,
    }))
  }

  /**
   * Story 980: records what an import found the same here, which no change was made for: an item
   * remembered already stays the import's that brought it.
   */
  async found(brought: BroughtItems): Promise<void> {
    const run = crypto.randomUUID()
    await this.#take(
      brought,
      (was) => was ?? { run_id: run, previous_run_id: null, previous_state: null },
    )
  }

  async #take(
    brought: BroughtItems,
    kept: (was: StoredRow | undefined) => Omit<StoredRow, 'state'>,
  ): Promise<void> {
    const nodes = new NodeRepository(this.#db, { mainOnly: true })
    const applied_at = DbDate.toDb(new Date())
    const items = Object.entries(brought).map(([key, item]) => ({ key: normaliseUuid(key), item }))
    for (const some of inChunks(items)) {
      const keys = some.map(({ key }) => key)
      const rows = new Map((await nodes.byKeys(keys)).map((row) => [normaliseUuid(row.key), row]))
      const before = new Map(
        (await this.#rows().where('node_key', 'in', keys).execute()).map((row) => [
          normaliseUuid(String(row.node_key)),
          {
            run_id: String(row.run_id),
            state: String(row.state),
            previous_run_id: row.previous_run_id === null ? null : String(row.previous_run_id),
            previous_state: row.previous_state === null ? null : String(row.previous_state),
          },
        ]),
      )
      const next = some.flatMap(({ key, item }) => {
        const row = rows.get(key)
        const was = before.get(key)
        if (!row && item.state) return []
        const state = JSON.stringify(
          item.state && item.orderHere && row
            ? { ...item.state, sortOrder: row.sortOrder }
            : item.state,
        )
        if (state === (was?.state ?? 'null')) return []
        const { run_id, previous_run_id, previous_state } = kept(was)
        return [{ node_key: key, run_id, state, applied_at, previous_run_id, previous_state }]
      })
      if (next.length === 0) continue
      await this.#db.q
        .deleteFrom('content_applied')
        .where(
          'node_key',
          'in',
          next.map((row) => row.node_key),
        )
        .execute()
      await this.#db.q.insertInto('content_applied').values(next).execute()
    }
  }

  /** Story 980: each item a run recorded, as it was remembered before it. */
  async before(runId: string): Promise<BroughtItems> {
    const rows = await this.#rows().where('run_id', '=', runId).execute()
    return Object.fromEntries(
      rows.map((row) => [
        normaliseUuid(String(row.node_key)),
        { state: parse(row.previous_state) },
      ]),
    )
  }

  /**
   * Undoes what a run recorded: the state before it, or no record where it made the first. Answers
   * each row it changed, for a revert of this to put back.
   */
  async revert(runId: string): Promise<AppliedMove[]> {
    const rows = await this.#rows().where('run_id', '=', runId).orderBy('node_key').execute()
    await this.#db.q
      .deleteFrom('content_applied')
      .where('run_id', '=', runId)
      .where('previous_state', 'is', null)
      .execute()
    await this.#db.q
      .updateTable('content_applied')
      .set((eb) => ({
        run_id: eb.ref('previous_run_id').$notNull(),
        state: eb.ref('previous_state').$notNull(),
        previous_run_id: null,
        previous_state: null,
      }))
      .where('run_id', '=', runId)
      .execute()
    return rows.map((row) => ({
      key: normaliseUuid(String(row.node_key)),
      before: kept(row),
      after:
        row.previous_state === null
          ? null
          : kept({
              ...row,
              run_id: row.previous_run_id as string,
              state: row.previous_state,
              previous_run_id: null,
              previous_state: null,
            }),
    }))
  }

  #rows() {
    return this.#db.q
      .selectFrom('content_applied')
      .select(['node_key', 'run_id', 'state', 'previous_run_id', 'previous_state'])
  }

  /** Puts back what a revert changed, but for a node another import has recorded since. */
  async putBack(moves: readonly AppliedMove[]): Promise<AppliedMove[]> {
    const out: AppliedMove[] = []
    for (const some of inChunks(moves)) {
      const now = new Map(
        (
          await this.#rows()
            .where(
              'node_key',
              'in',
              some.map(({ key }) => key),
            )
            .execute()
        ).map((row) => [normaliseUuid(String(row.node_key)), kept(row)]),
      )
      for (const { key, before, after } of some) {
        if ((now.get(key) ?? null) !== after) continue
        await this.#db.q.deleteFrom('content_applied').where('node_key', '=', key).execute()
        if (before !== null) {
          const row = JSON.parse(before) as KeptRow
          await this.#db.q
            .insertInto('content_applied')
            .values({
              node_key: key,
              run_id: row.run,
              state: row.state,
              applied_at: DbDate.toDb(new Date()),
              previous_run_id: row.previousRun,
              previous_state: row.previous,
            })
            .execute()
        }
        out.push({ key, before: after, after: before })
      }
    }
    return out
  }
}

const kept = (row: {
  run_id: unknown
  state: unknown
  previous_run_id: unknown
  previous_state: unknown
}): string => {
  const text = (value: unknown) => (value === null ? null : String(value))
  const of: KeptRow = {
    run: String(row.run_id),
    state: String(row.state),
    previousRun: text(row.previous_run_id),
    previous: text(row.previous_state),
  }
  return JSON.stringify(of)
}
