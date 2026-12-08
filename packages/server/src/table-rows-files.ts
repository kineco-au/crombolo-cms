/**
 * Story 549: a table made here travels in a change as a file of its rows,
 * `data/<owner>/<table>.jsonl`, a line a row (`{ key, row }`, keyed by its primary key),
 * written from the rows, merged by row and applied touching only the rows it names.
 * docs/data-model.md, "Rows in a change".
 */
import {
  asOwner,
  type ColumnSpec,
  type CompiledTables,
  DATABASE_FILE_LIMIT,
  type Db,
  type OwnerSlot,
  type ResolvedTable,
  tableOfRowsFile,
  tableRowsFile,
  tablesDatabase,
} from '@crombolo/data'
import type { DatabaseFileKind } from './database-files.ts'
import { type KeyedItem, keyedChanges, mergeKeyedLines, writeKeyedLines } from './keyed-lines.ts'
import { logger } from './logging.ts'
import { settingsLabel } from './settings-files.ts'

const log = logger('Changes')

/** The most a table's rows file holds; a test lowers it. */
export const TABLE_ROWS_LIMIT = { bytes: DATABASE_FILE_LIMIT }

/** Tables already warned of as too large, so a warning is said once until they fit again. */
const warned = new Set<string>()

/** An owner's tables as the site has them open: a chain of `custom-tables.ts`. */
export interface RowsOwner {
  id: string
  compiled: CompiledTables
  slot: OwnerSlot
}

/** By the database's lock manager, which every transaction on it shares. */
const ownersOf = new WeakMap<object, () => readonly RowsOwner[]>()

/** Tells the rows files which owners' tables `db`'s site has, as they are now. */
export function useTableOwners(db: Db, owners: (() => readonly RowsOwner[]) | undefined): void {
  if (owners) ownersOf.set(db.locks, owners)
  else ownersOf.delete(db.locks)
}

/**
 * Whether `db`'s site has said which tables it has. A command that has not says nothing
 * of rows files, rather than that every one went away.
 */
export const knowsTableOwners = (db: Db): boolean => ownersOf.has(db.locks)

const ownersHere = (db: Db): readonly RowsOwner[] => ownersOf.get(db.locks)?.() ?? []

/** The table a rows file is for, where this site has it. */
function tableAt(
  db: Db,
  path: string,
): { owner: RowsOwner; table: ResolvedTable; key: string } | undefined {
  const at = tableOfRowsFile(path)
  if (!at) return undefined
  const owner = ownersHere(db).find((candidate) => candidate.id === at.owner)
  const table = owner?.compiled.schema.tables.get(at.table)
  const key = table && [...table.columns.values()].find((column) => column.spec.primaryKey)
  return owner && table && key ? { owner, table, key: key.name } : undefined
}

/** A value read from a file as the column's handle writes it. */
export function writableValue(spec: ColumnSpec, value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (spec.type === 'timestamp' && typeof value === 'string') return new Date(value)
  // Stringified here, so a JSON string or number is stored as JSON rather than as itself.
  if (spec.type === 'json') return JSON.stringify(value)
  return value
}

/** A row as its line holds it: dates as ISO text. Pure. */
const rowLine = (key: string, row: Record<string, unknown>): KeyedItem => ({
  key,
  row: Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      value instanceof Date ? value.toISOString() : value,
    ]),
  ),
})

type RowsHandle = {
  selectFrom(table: string): {
    selectAll(): { execute(): Promise<Record<string, unknown>[]> }
    select(column: string): {
      where(column: string, op: '=', value: unknown): { execute(): Promise<unknown[]> }
    }
  }
  insertInto(table: string): {
    values(row: Record<string, unknown>): { execute(): Promise<unknown> }
  }
  updateTable(table: string): {
    set(row: Record<string, unknown>): {
      where(column: string, op: '=', value: unknown): { execute(): Promise<unknown> }
    }
  }
  deleteFrom(table: string): {
    where(column: string, op: '=', value: unknown): { execute(): Promise<unknown> }
  }
}

/** Every made-here table this site has open, by its file. */
export function tableRowsPaths(db: Db): string[] {
  return ownersHere(db).flatMap((owner) =>
    owner.slot.db
      ? [...owner.compiled.schema.tables.values()]
          .filter((table) => table.madeHere)
          .map((table) => tableRowsFile(owner.id, table.name))
      : [],
  )
}

/** Why this site cannot take a change's rows for `path`, or undefined when it can. */
export function tableRowsRefusal(db: Db, path: string): string | undefined {
  const at = tableOfRowsFile(path)
  if (!at || !knowsTableOwners(db)) return undefined
  const found = tableAt(db, path)
  if (found?.owner.slot.db) return undefined
  const whose = at.owner === 'site' ? '' : ` of the ${at.owner} extension`
  return `The change carries rows for the table "${at.table}"${whose}, which this site does not have yet. Bring this site's code up to date, then try again.`
}

/** A made-here table's rows as its file, whatever its size; null where it is not read here. */
async function rowsText(db: Db, path: string): Promise<string | null> {
  const found = tableAt(db, path)
  if (!found?.table.madeHere || !found.owner.slot.db) return null
  const handle = tablesDatabase(
    found.owner.slot.db,
    found.owner.compiled.schema,
  ) as unknown as RowsHandle
  const rows = await handle.selectFrom(found.table.name).selectAll().execute()
  // An empty table is an empty file, so deleting its last row is a change like any other;
  // null is a table this site does not read as made here.
  if (rows.length === 0) {
    warned.delete(path)
    return ''
  }
  const text = writeKeyedLines(rows.map((row) => rowLine(String(row[found.key]), row)))
  if (!tooLarge(text)) warned.delete(path)
  return text
}

const tooLarge = (text: string) => Buffer.byteLength(text) > TABLE_ROWS_LIMIT.bytes

/** Says once that a table's rows are past the limit; they are left out of changes, as no file. */
function leftOut(path: string): null {
  if (!warned.has(path)) {
    warned.add(path)
    log.warning('{table} has more rows than a change carries, so they are left out of changes', {
      table: settingsLabel(path),
    })
  }
  return null
}

/** What a change says of each made-here table past the limit, its rows left out. */
export async function tableRowsLeftOut(db: Db): Promise<Array<{ path: string; says: string }>> {
  const out: Array<{ path: string; says: string }> = []
  for (const path of tableRowsPaths(db)) {
    const text = await rowsText(db, path)
    if (text !== null && tooLarge(text))
      out.push({
        path,
        says: `${settingsLabel(path)} has more rows than a change carries (${DATABASE_FILE_LIMIT / 1024 / 1024} MB), so they were left out.`,
      })
  }
  return out
}

export const tableRowsFiles: DatabaseFileKind = {
  matches: (path) => tableOfRowsFile(path) !== undefined,
  paths: async (db) => tableRowsPaths(db),
  async shared(db, path) {
    const text = await rowsText(db, path)
    return text !== null && tooLarge(text) ? leftOut(path) : text
  },
  async apply(tx, path, after, before) {
    // A file that goes away, as a table stops being made here or its owner is not open,
    // leaves the rows where they are.
    if (after === null) return
    const { put, gone } = keyedChanges(before, after)
    if (put.length === 0 && gone.length === 0) return
    const found = tableAt(tx, path)
    const place = found?.owner.slot.place
    if (!found || !place) throw new Error(tableRowsRefusal(tx, path) ?? `No table for ${path}.`)
    const { table, key } = found
    const valuesOf = (item: KeyedItem): Record<string, unknown> => {
      const row = (item.row ?? {}) as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const [name, column] of table.columns)
        if (Object.hasOwn(row, name)) out[name] = writableValue(column.spec, row[name])
      return out
    }
    const keyOf = (item: KeyedItem) => valuesOf(item)[key] ?? item.key
    await asOwner(tx, place, found.owner.slot.db, async (owned) => {
      const k = tablesDatabase(owned, found.owner.compiled.schema) as unknown as RowsHandle
      for (const item of gone) await k.deleteFrom(table.name).where(key, '=', keyOf(item)).execute()
      for (const item of put) {
        const values = valuesOf(item)
        const id = keyOf(item)
        const held = await k.selectFrom(table.name).select(key).where(key, '=', id).execute()
        if (held.length > 0) {
          const { [key]: _key, ...rest } = values
          if (Object.keys(rest).length > 0)
            await k.updateTable(table.name).set(rest).where(key, '=', id).execute()
        } else
          await k
            .insertInto(table.name)
            .values({ ...values, [key]: id })
            .execute()
      }
    })
  },
  merge: mergeKeyedLines,
}

/**
 * The order a change's rows files are applied in: each owner's tables as they were made,
 * so a row is written after the rows it points at.
 */
export function tableRowsOrder(db: Db, path: string): number {
  const at = tableOfRowsFile(path)
  if (!at) return -1
  const owners = ownersHere(db)
  const owner = owners.findIndex((candidate) => candidate.id === at.owner)
  const tables = [...(owners[owner]?.compiled.schema.tables.keys() ?? [])]
  return owner * 10_000 + tables.indexOf(at.table)
}
