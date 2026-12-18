/**
 * One database's tables copied onto another's, row for row, through the query builder (story
 * 638): how a SQLite site moves onto Postgres in place. docs/operations.md, "Moving to Postgres".
 */
import type { Kysely } from 'kysely'
import type { Db } from './database.ts'
import { fromDbBool } from './dialect.ts'

export interface TableRows {
  table: string
  rows: number
}

export interface CopiedTable extends TableRows {
  /** The target's own rows kept beside the copied ones. */
  kept: number
}

/** Rows of the target's own a copy keeps: those its setup writes and the source never has. */
export interface KeptRows {
  table: string
  column: string
  like: string
}

/** SQLite's own tables, and the full-text indexes Postgres keeps in a column instead. */
const SQLITE_ONLY = /^sqlite_|_fts(_[a-z]+)?$/

const READ = 1000
/** Postgres takes at most 65,535 parameters in a statement. */
const PARAMETERS = 30_000

// biome-ignore lint/suspicious/noExplicitAny: any table, by name
const anyTable = (db: Db) => db.q as unknown as Kysely<Record<string, any>>

/** The tables a copy takes from a database, or makes on one, by name. */
export async function tablesToCopy(db: Db): Promise<string[]> {
  const rows = await db.query<{ name: string }>(db.dialect.tableNames)
  return rows
    .map((row) => String(row.name))
    .filter((name) => db.dialect.name !== 'sqlite' || !SQLITE_ONLY.test(name))
    .sort()
}

export async function tableRowCount(db: Db, table: string): Promise<number> {
  const row = await anyTable(db)
    .selectFrom(table)
    .select((eb) => eb.fn.countAll().as('n'))
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

export async function tableRowCounts(db: Db, tables: readonly string[]): Promise<TableRows[]> {
  const out: TableRows[] = []
  for (const table of tables) out.push({ table, rows: await tableRowCount(db, table) })
  return out
}

const NAIVE_TIME = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/

/** A SQLite value as the Postgres column of `type` takes it. */
function valueFor(type: string | undefined, value: unknown): unknown {
  if (value === null || value === undefined) return null
  switch (type) {
    case 'boolean':
      return fromDbBool(value)
    case 'timestamp with time zone':
    case 'timestamp without time zone':
      // SQLite's own clock writes UTC without saying so.
      return typeof value === 'string' && NAIVE_TIME.test(value)
        ? `${value.replace(' ', 'T')}Z`
        : value
    case 'bytea':
      return value instanceof Uint8Array ? Buffer.from(value) : value
    case 'smallint':
    case 'integer':
    case 'bigint':
    case 'numeric':
    case 'real':
    case 'double precision':
      return value
    default:
      return typeof value === 'number' || typeof value === 'bigint' ? String(value) : value
  }
}

async function lastNumbered(source: Db, table: string): Promise<number> {
  if (source.dialect.name !== 'sqlite') return 0
  try {
    const row = await anyTable(source)
      .selectFrom('sqlite_sequence')
      .select('seq')
      .where('name', '=', table)
      .executeTakeFirst()
    return Number(row?.seq ?? 0)
  } catch {
    // No table of the database numbers its rows itself, so there is no sqlite_sequence.
    return 0
  }
}

/**
 * Copies every row of `tables` from `source` onto `target`, which has the same tables, empty but
 * for `keep`: in one transaction, its foreign keys set aside and put back, so they check every
 * row, and each sequence moved past the rows copied. Postgres only, as the target.
 */
export async function copyTables(
  source: Db,
  target: Db,
  tables: readonly string[],
  options: { keep?: readonly KeptRows[] } = {},
): Promise<CopiedTable[]> {
  const bulk = target.dialect.bulkLoad
  if (!bulk) throw new Error('Tables are copied onto Postgres.')
  return target.transaction(async (tx) => {
    const columns = new Map<string, Map<string, string>>()
    for (const column of await tx.query<{
      table_name: string
      name: string
      type: string
      generated: string
    }>(bulk.columns)) {
      if (column.generated === 'ALWAYS') continue
      const of = columns.get(column.table_name) ?? new Map<string, string>()
      of.set(column.name, column.type)
      columns.set(column.table_name, of)
    }
    const keys = await tx.query<{ table_name: string; name: string; definition: string }>(
      bulk.foreignKeys,
    )
    for (const key of keys) await tx.exec(bulk.dropForeignKey(key.table_name, key.name))
    const copied: CopiedTable[] = []
    for (const table of tables) {
      const types = columns.get(table) ?? new Map<string, string>()
      const kept = options.keep?.find((rule) => rule.table === table)
      let clear = anyTable(tx).deleteFrom(table)
      if (kept) clear = clear.where(kept.column, 'not like', kept.like)
      await clear.execute()
      const keptRows = kept
        ? Number(
            (
              await anyTable(tx)
                .selectFrom(table)
                .select((eb) => eb.fn.countAll().as('n'))
                .executeTakeFirst()
            )?.n ?? 0,
          )
        : 0
      let rows = 0
      for (;;) {
        const read = await anyTable(source)
          .selectFrom(table)
          .selectAll()
          .limit(READ)
          .offset(rows)
          .execute()
        if (read.length === 0) break
        const names = Object.keys(read[0] as object)
        const missing = names.filter((name) => !types.has(name))
        if (missing.length > 0)
          throw new Error(`${table} has ${missing.join(', ')} here and not on the target.`)
        const per = Math.max(1, Math.min(500, Math.floor(PARAMETERS / names.length)))
        for (let at = 0; at < read.length; at += per)
          await anyTable(tx)
            .insertInto(table)
            .values(
              read
                .slice(at, at + per)
                .map((row) =>
                  Object.fromEntries(
                    names.map((name) => [name, valueFor(types.get(name), row[name])]),
                  ),
                ),
            )
            .execute()
        rows += read.length
        if (read.length < READ) break
      }
      copied.push({ table, rows, kept: keptRows })
    }
    for (const key of keys)
      await tx.exec(bulk.addForeignKey(key.table_name, key.name, key.definition))
    for (const column of await tx.query<{ table_name: string; name: string }>(
      bulk.identityColumns,
    )) {
      if (!tables.includes(column.table_name)) continue
      const max = await anyTable(tx)
        .selectFrom(column.table_name)
        .select((eb) => eb.fn.max(column.name).as('last'))
        .executeTakeFirst()
      const last = Math.max(Number(max?.last ?? 0), await lastNumbered(source, column.table_name))
      if (last < 1) continue
      const set = bulk.setIdentity(column.table_name, column.name, last)
      await tx.query(set.sql, set.params)
    }
    return copied
  })
}
