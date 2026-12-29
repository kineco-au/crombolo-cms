/**
 * What an import last applied to each node (story 163): the base a later import
 * compares the bundle and the site against. Written inside the import's
 * transaction, with the state it replaced, so a revert can put it back.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { type ChangeItem, type ChangeItemInput, IMPORTED_PREFIX } from './changes.ts'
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
  /** Story 1018: its whole row as an undo held in a workspace found it, and as it goes back; null for none. */
  row?: { from: string | null; to: string | null }
}

/** The `class` of a change's item that keeps the row an import wrote over, whole (story 1018). */
export const IMPORTED_OVER = 'over'

const itemOf = (key: string, before: string | null, after: string | null, of = 'none') => ({
  path: `${IMPORTED_PREFIX}${key}`,
  kind: 'page',
  class: of,
  before,
  after,
})

/** What a change says of the rows it wrote over, and of those it put back. */
const importedIn = (items: readonly ChangeItem[], over: boolean) =>
  items.flatMap(({ path, class: of, before, after }) =>
    path.startsWith(IMPORTED_PREFIX) && (of === IMPORTED_OVER) === over
      ? [{ key: path.slice(IMPORTED_PREFIX.length), before, after }]
      : [],
  )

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

  /**
   * Records what a run applied to a node, keeping what it replaced. Answers what the run has to
   * keep beside it, where that replaced something in its turn.
   */
  async record(key: string, runId: string, state: AppliedState): Promise<ChangeItemInput[]> {
    const nodeKey = normaliseUuid(key)
    const was = await this.#db.q
      .selectFrom('content_applied')
      .select(['run_id', 'state', 'previous_run_id', 'previous_state'])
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
      return []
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
    return was.previous_state === null ? [] : [itemOf(nodeKey, kept(was), null, IMPORTED_OVER)]
  }

  /**
   * Story 980: records what a workspace brought as the change its publish made. An item whose record
   * says the same already keeps it, so that undoing the import that made it forgets it still.
   * Answers what the change has to keep of them.
   */
  published(brought: BroughtItems, runId: string): Promise<ChangeItemInput[]> {
    return this.#take(brought, (was) => ({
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
    keeping: (was: StoredRow | undefined) => Omit<StoredRow, 'state'>,
  ): Promise<ChangeItemInput[]> {
    const said: ChangeItemInput[] = []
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
      const forgotten: string[] = []
      const next = some.flatMap(({ key, item }) => {
        const row = rows.get(key)
        const was = before.get(key)
        const now = was ? kept(was) : null
        if (item.row && item.row.from === now) {
          if (!row && item.row.to) return []
          said.push(itemOf(key, now, item.row.to))
          if (item.row.to) return [{ node_key: key, applied_at, ...stored(item.row.to) }]
          forgotten.push(key)
          return []
        }
        if (!row && item.state) return []
        const state = JSON.stringify(
          item.state && item.orderHere && row
            ? { ...item.state, sortOrder: row.sortOrder }
            : item.state,
        )
        if (state === (was?.state ?? 'null')) return []
        const { run_id, previous_run_id, previous_state } = keeping(was)
        if (now && was?.previous_state && run_id !== was.run_id)
          said.push(itemOf(key, now, null, IMPORTED_OVER))
        return [{ node_key: key, run_id, state, applied_at, previous_run_id, previous_state }]
      })
      const written = [...forgotten, ...next.map((row) => row.node_key)]
      if (written.length === 0) continue
      await this.#db.q.deleteFrom('content_applied').where('node_key', 'in', written).execute()
      if (next.length > 0) await this.#db.q.insertInto('content_applied').values(next).execute()
    }
    return said
  }

  /** Story 980: each item a run changed the record of, as undoing the run puts it back. */
  async before(runId: string, items: readonly ChangeItem[]): Promise<BroughtItems> {
    const over = new Map(importedIn(items, true).map(({ key, before }) => [key, before]))
    const out: BroughtItems = {}
    const goesBack = (key: string, from: string | null, to: string | null) => {
      out[key] = { state: to ? parse(stored(to).state) : null, row: { from, to } }
    }
    for (const row of await this.#rows().where('run_id', '=', runId).execute()) {
      const key = normaliseUuid(String(row.node_key))
      goesBack(key, kept(row), over.get(key) ?? earlier(row))
    }
    const moved = importedIn(items, false).filter(({ key }) => !out[key])
    for (const some of inChunks(moved)) {
      const now = await this.#now(some.map(({ key }) => key))
      for (const { key, before, after } of some)
        if ((now.get(key) ?? null) === after) goesBack(key, after, before)
    }
    return out
  }

  async #now(keys: readonly string[]): Promise<Map<string, string>> {
    const rows = await this.#rows().where('node_key', 'in', keys).execute()
    return new Map(rows.map((row) => [normaliseUuid(String(row.node_key)), kept(row)]))
  }

  /**
   * Undoes what a run did to the records, `items` what its change keeps: each is as it was before
   * it, but for a node another import has recorded since. Answers each row it changed, for a
   * revert of this to put back.
   */
  async revert(runId: string, items: readonly ChangeItem[]): Promise<AppliedMove[]> {
    const over = new Map(importedIn(items, true).map(({ key, before }) => [key, before]))
    const own = (await this.#rows().where('run_id', '=', runId).orderBy('node_key').execute()).map(
      (row) => {
        const key = normaliseUuid(String(row.node_key))
        return { key, before: over.get(key) ?? earlier(row), after: kept(row) }
      },
    )
    return [...(await this.#putBack(own)), ...(await this.#putBack(importedIn(items, false)))]
  }

  #rows() {
    return this.#db.q
      .selectFrom('content_applied')
      .select(['node_key', 'run_id', 'state', 'previous_run_id', 'previous_state'])
  }

  async #putBack(moves: readonly AppliedMove[]): Promise<AppliedMove[]> {
    const out: AppliedMove[] = []
    for (const some of inChunks(moves)) {
      const now = await this.#now(some.map(({ key }) => key))
      for (const { key, before, after } of some) {
        if ((now.get(key) ?? null) !== after) continue
        await this.#db.q.deleteFrom('content_applied').where('node_key', '=', key).execute()
        if (before !== null)
          await this.#db.q
            .insertInto('content_applied')
            .values({ node_key: key, applied_at: DbDate.toDb(new Date()), ...stored(before) })
            .execute()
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

/** A row as it is stored, from how a change keeps it. */
const stored = (text: string): StoredRow => {
  const row = JSON.parse(text) as KeptRow
  return {
    run_id: row.run,
    state: row.state,
    previous_run_id: row.previousRun,
    previous_state: row.previous,
  }
}

/** The row before one, as far as that says: what was before it in its turn is with its change. */
const earlier = (row: Parameters<typeof kept>[0]): string | null =>
  row.previous_state === null
    ? null
    : kept({
        run_id: row.previous_run_id,
        state: row.previous_state,
        previous_run_id: null,
        previous_state: null,
      })
