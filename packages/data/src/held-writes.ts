/**
 * Writes held back and sent together, a statement or two for many pages (story 615).
 * docs/changes.md, "Many pages at once".
 */
import { type Expression, sql } from 'kysely'
import type { Db } from './database.ts'
import { queryFor } from './query.ts'
import type { CoreTables } from './tables.gen.ts'

/** The tables a page is written to, each after those it refers to, with what tells its rows apart. */
const TABLES = {
  node: ['id'],
  content: ['node_id'],
  document: ['node_id'],
  content_version: ['id'],
  document_version: ['id'],
  content_version_culture_variation: ['version_id', 'language_id'],
  content_version_language: ['version_id', 'language_id'],
  workspace_document: ['workspace_id', 'node_id'],
  workspace_document_culture: ['workspace_id', 'language_id', 'node_id'],
  document_culture_variation: ['language_id', 'node_id'],
  property_value: ['id'],
} as const

type Table = keyof typeof TABLES
type Row = Record<string, unknown>
/** Writes to the pages of `ids`, on the transaction itself. */
type Run = (ids: readonly number[], tx: Db) => Promise<void>
type Identified = 'node' | 'content_version' | 'property_value'

/** Within SQLite's 32,766 bound values to a statement, and Postgres's 65,535. */
const MOST_PARAMETERS = 20_000

const READS = /^\s*(select|with|values)\b/i

const runs = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, n) =>
    items.slice(n * size, (n + 1) * size),
  )

const holders = new WeakMap<Db, HeldWrites>()

/** What holds the writes made through `db`, where it is a handle `holdingWrites` gave. */
export const heldWritesOf = (db: Db): HeldWrites | undefined => holders.get(db)

/**
 * A handle on the open transaction `tx` whose pages' writes are held. Any other statement sent
 * through it sends them first, so it finds the database as if nothing had been held.
 */
export function holdingWrites(tx: Db): { db: Db; writes: HeldWrites } {
  const writes = new HeldWrites(tx)
  const db: Db = {
    dialect: tx.dialect,
    locks: tx.locks,
    get q() {
      return queryFor(db)
    },
    async query<T>(statement: string, params?: unknown[]) {
      await writes.before(statement)
      return tx.query<T>(statement, params)
    },
    async exec(statement, params) {
      await writes.before(statement)
      return tx.exec(statement, params)
    },
    async run(statement, params) {
      await writes.before(statement)
      return tx.run(statement, params)
    },
    transaction: (fn) => fn(db),
    readSnapshot: (fn) => fn(db),
    close: () => tx.close(),
  }
  holders.set(db, writes)
  return { db, writes }
}

export class HeldWrites {
  readonly #tx: Db
  readonly #rows = new Map<Table, Map<string, Row>>()
  readonly #changes = new Map<Table, Map<string, { key: Row; set: Row }>>()
  readonly #first = new Map<string, { ids: Set<number>; run: Run }>()
  readonly #ids = new Map<string, { free: number[]; size: number; last?: number }>()
  readonly #places = new Map<string, number>()
  readonly #made = new Set<number>()
  /** The names in each language of the versions written, by version. */
  readonly names = new Map<
    number,
    Array<{ version_id: number; language_id: number; name: string; date: string }>
  >()

  constructor(tx: Db) {
    this.#tx = tx
  }

  /** The id the next row of `table` is to have: reserved, as nothing else could know it yet. */
  async nextId(table: Identified): Promise<number> {
    let reserved = this.#ids.get(table)
    if (!reserved) {
      reserved = { free: [], size: 100 }
      this.#ids.set(table, reserved)
    }
    // SQLite has one writer, so its ids only run on from the last until anyone else inserts.
    if (reserved.last !== undefined && this.#tx.dialect.name === 'sqlite') {
      reserved.last += 1
      return reserved.last
    }
    if (reserved.free.length === 0) {
      const { sql: statement, params } = this.#tx.dialect.reserveIds(table, reserved.size)
      reserved.free = (await this.#tx.query<{ id: number }>(statement, params))
        .map((row) => Number(row.id))
        .sort((a, b) => a - b)
      reserved.size = Math.min(reserved.size * 2, 1000)
    }
    reserved.last = reserved.free.shift() as number
    return reserved.last
  }

  /** The place after the last child of `parentId`: `read` where nothing is known of them yet. */
  async nextPlace(
    parentId: number,
    objectType: string,
    read: () => Promise<number>,
  ): Promise<number> {
    const key = `${parentId}:${objectType}`
    const place = this.#places.get(key) ?? (this.#made.has(parentId) ? 0 : await read())
    this.#places.set(key, place + 1)
    return place
  }

  insert<T extends Table>(table: T, row: { [C in keyof CoreTables[T]]?: unknown }): void {
    const rows = this.#rows.get(table) ?? new Map<string, Row>()
    this.#rows.set(table, rows)
    const key = keyOf(table, row)
    if (rows.has(key)) throw new Error(`A row of ${table} was written twice: ${key}.`)
    rows.set(key, { ...row })
    if (table === 'node') this.#made.add(Number((row as Row).id))
  }

  /** Changes the one row `key` names, whether it is held or in the database. */
  change<T extends Table>(
    table: T,
    key: { [C in keyof CoreTables[T]]?: unknown },
    set: { [C in keyof CoreTables[T]]?: unknown },
  ): void {
    const name = keyOf(table, key)
    const held = this.#rows.get(table)?.get(name)
    if (held) {
      Object.assign(held, set)
      return
    }
    const changes = this.#changes.get(table) ?? new Map()
    this.#changes.set(table, changes)
    const found = changes.get(name)
    if (found) Object.assign(found.set, set)
    else changes.set(name, { key: { ...key }, set: { ...set } })
  }

  /**
   * Has `run` called for `id`, with the others asked for under `name`, before any row is
   * inserted. Asked for an id twice, what is held is sent between.
   */
  async first(name: string, id: number, run: Run): Promise<void> {
    if (this.#first.get(name)?.ids.has(id)) await this.flush()
    const held = this.#first.get(name) ?? { ids: new Set<number>(), run }
    this.#first.set(name, held)
    held.ids.add(id)
  }

  /** Called before a statement of anybody else's. */
  async before(statement: string): Promise<void> {
    await this.flush()
    if (READS.test(statement)) return
    this.#ids.clear()
    this.#places.clear()
    this.#made.clear()
  }

  /** Sends all that is held. */
  async flush(): Promise<void> {
    const first = [...this.#first.values()]
    const changes = new Map(this.#changes)
    const rows = new Map(this.#rows)
    this.#first.clear()
    this.#changes.clear()
    this.#rows.clear()
    for (const { ids, run } of first)
      for (const some of runs([...ids], 1000)) await run(some, this.#tx)
    for (const table of Object.keys(TABLES) as Table[]) {
      await this.#insertAll(table, [...(rows.get(table)?.values() ?? [])])
      await this.#changeAll(table, [...(changes.get(table)?.values() ?? [])])
    }
  }

  async #insertAll(table: Table, rows: readonly Row[]): Promise<void> {
    if (rows.length === 0) return
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    for (const some of runs(rows, Math.max(1, Math.floor(MOST_PARAMETERS / columns.length))))
      await queryFor<Record<Table, Row>>(this.#tx)
        .insertInto(table)
        .values(some.map((row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))))
        .execute()
  }

  /** One update for the rows whose same columns are set, each to its own value where they differ. */
  async #changeAll(table: Table, changes: ReadonlyArray<{ key: Row; set: Row }>): Promise<void> {
    const columns = TABLES[table]
    const own = columns.at(-1) as string
    const shared = columns.slice(0, -1) as string[]
    const alike = new Map<string, Array<{ key: Row; set: Row }>>()
    for (const change of changes) {
      const set = Object.entries(change.set)
      if (set.length === 0) continue
      const kind = JSON.stringify([
        shared.map((c) => change.key[c]),
        // A flag is the same for all of a statement; an id or a name is each row's own.
        set.map(([c, v]) => (isFlag(c) ? [c, v] : [c])).sort(),
      ])
      alike.set(kind, [...(alike.get(kind) ?? []), change])
    }
    for (const group of alike.values()) {
      const names = Object.keys(group[0]?.set ?? {})
      for (const some of runs(group, Math.floor(MOST_PARAMETERS / (names.length * 2 + 1)))) {
        const first = some[0] as { key: Row; set: Row }
        const set = Object.fromEntries(
          names.map((c) => [
            c,
            isFlag(c) || some.every(({ set }) => set[c] === first.set[c])
              ? first.set[c]
              : eachOwn(own, c, some),
          ]),
        )
        let update = queryFor<Record<Table, Row>>(this.#tx)
          .updateTable(table)
          .set(set)
          .where(
            sql.ref<number>(own),
            'in',
            some.map(({ key }) => Number(key[own])),
          )
        for (const c of shared) update = update.where(sql.ref(c), '=', first.key[c])
        await update.execute()
      }
    }
  }
}

const FLAGS = new Set(['published', 'edited', 'available', 'current', 'is_current'])
const isFlag = (column: string) => FLAGS.has(column)

/** `CASE id WHEN … THEN …`, its values given the type of their column, which Postgres cannot infer. */
function eachOwn(
  own: string,
  column: string,
  changes: ReadonlyArray<{ key: Row; set: Row }>,
): Expression<unknown> {
  const type = sql.raw(/_id$|_order$/.test(column) ? 'integer' : 'text')
  const cases = changes.map(
    ({ key, set }) =>
      sql`when ${sql.lit(Number(key[own]))} then cast(${set[column] ?? null} as ${type})`,
  )
  return sql`case ${sql.ref(own)} ${sql.join(cases, sql` `)} end`
}

function keyOf(table: Table, row: Row): string {
  return TABLES[table].map((c) => String(row[c])).join(':')
}
