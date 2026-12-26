/**
 * Story 549: the site's own tables and its extensions' (062, 189), read only: the list by
 * owner, and a table's rows a page at a time, newest first, sorted and filtered by one
 * declared column, the columns an owner's anonymise rules name hidden from whoever may not see
 * them (story 855). The live site answers a working copy under capability `site-tables`, and
 * shows only the row count of a table with no rule.
 * docs/data-model.md, "Custom tables"; docs/remote-protocol.md, "The site's own tables".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { hasAccessToSensitiveData, TablesPermissions } from '@crombolo/core'
import {
  type ColumnSpec,
  currentAuditContext,
  type Db,
  escapeLike,
  type ResolvedTable,
  sql,
} from '@crombolo/data'
import type { AnonymiseRules, AnonymiseTable } from '@crombolo/transfer'
import { recordAudit } from './adapters/audit.ts'
import { databaseFor, type TablesChain } from './custom-tables.ts'
import type { RemoteContext } from './remote-context.ts'
import { type Params, read, routeTable } from './route-table.ts'

export const SITE_TABLES = 'site-tables'

/** Sent by a working copy whose person may see personal details; honoured only for an account that may too. */
export const SENSITIVE_HEADER = 'Crombolo-Sensitive'

export const ROWS_TAKE = 50
export const ROWS_TAKE_MAX = 100

/** The audit action a read showing personal details is recorded under. */
export const PERSONAL_SHOWN = 'Personal details shown'

/** What a hidden value is answered as. */
export const HIDDEN = { hidden: true } as const

/** Whether someone may look at custom tables, and see the personal details in them. Pure. */
export function dataAccess(principal: Principal) {
  return {
    read: hasSection(principal, 'tables'),
    sensitive:
      principal.isAdmin ||
      principal.permissions.includes(TablesPermissions.Personal) ||
      hasAccessToSensitiveData(principal.groups ?? []),
  }
}

/** Where the tables come from: each owner's chain, and its anonymise rules. */
export interface TablesSource {
  chains(): readonly TablesChain[]
  rules(owner: string): AnonymiseRules | undefined
}

/** Whether a table is made here: its rows travel in a change. */
export const madeHereOf = (table: ResolvedTable): boolean => table.madeHere === true

export interface TableColumn {
  name: string
  type: ColumnSpec['type']
  primaryKey: boolean
  hidden?: true
}

/** What a table shows: its rows, or (a live table with no anonymise rule) its count alone. */
export type Shows = 'rows' | 'count'

export interface ListedTable {
  name: string
  madeHere: boolean
  shows: Shows
  /** Its rows; null where its owner's tables are not set up here. */
  total: number | null
  columns: TableColumn[]
}

export interface ListedOwner {
  id: string
  name: string
  tables: ListedTable[]
}

export interface TableView {
  shows: Shows
  /** Columns whose values are returned as `{ hidden: true }`. */
  hidden: ReadonlySet<string>
  /** Columns the rules name that are shown, for the audit. */
  revealed: readonly string[]
}

/**
 * What a table shows of itself. With no rule, all of it on this side and the count alone from
 * the live site; every column with `keep`; otherwise the columns the rule names hidden unless
 * the person may see them. Pure.
 */
export function tableView(
  rule: AnonymiseTable | undefined,
  columns: readonly string[],
  as: { live: boolean; sensitive: boolean },
): TableView {
  if (rule === undefined)
    return { shows: as.live ? 'count' : 'rows', hidden: new Set(), revealed: [] }
  if (rule === 'keep') return { shows: 'rows', hidden: new Set(), revealed: [] }
  const named = columns.filter((column) => Object.hasOwn(rule, column))
  return as.sensitive
    ? { shows: 'rows', hidden: new Set(), revealed: named }
    : { shows: 'rows', hidden: new Set(named), revealed: [] }
}

/** A table's columns as listed, in declaration order. Pure. */
export function columnsOf(table: ResolvedTable, hidden: ReadonlySet<string>): TableColumn[] {
  return [...table.columns.values()].map((column) => ({
    name: column.name,
    type: column.spec.type,
    primaryKey: column.spec.primaryKey,
    ...(hidden.has(column.name) ? { hidden: true as const } : {}),
  }))
}

export type Direction = 'asc' | 'desc'

export interface RowsQuery {
  skip: number
  take: number
  sort: { column: string; dir: Direction }
  filter?: { column: string; match: 'equals' | 'contains'; value: string | number | boolean }
}

const CREATED = /creat|made|added|received|submitted|placed/i

/**
 * Newest first: the first timestamp column that says it is when a row was made, else the
 * first timestamp, else the primary key; hidden columns passed over. Pure.
 */
export function newestFirst(
  table: ResolvedTable,
  hidden: ReadonlySet<string> = new Set(),
): { column: string; dir: Direction } {
  const columns = [...table.columns.values()].filter((column) => !hidden.has(column.name))
  const stamps = columns.filter((column) => column.spec.type === 'timestamp')
  const stamp = stamps.find((column) => CREATED.test(column.name)) ?? stamps[0]
  const key = columns.find((column) => column.spec.primaryKey) ?? columns[0]
  return { column: (stamp ?? key)?.name ?? '', dir: 'desc' }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A filter's value as its column compares it; a string is the reason it can't. Pure. */
function filterValue(
  spec: ColumnSpec,
  value: string,
): { match: 'equals' | 'contains'; value: string | number | boolean } | string {
  switch (spec.type) {
    case 'varchar':
    case 'text':
      return { match: 'contains', value }
    case 'uuid':
      return UUID.test(value) ? { match: 'equals', value: value.toLowerCase() } : 'Give a whole key'
    case 'integer':
    case 'bigint':
      return /^-?\d+$/.test(value.trim())
        ? { match: 'equals', value: Number(value.trim()) }
        : 'Give a whole number'
    case 'decimal':
      return /^-?\d+(\.\d+)?$/.test(value.trim())
        ? { match: 'equals', value: value.trim() }
        : 'Give a number'
    case 'boolean':
      return value === 'true' || value === 'false'
        ? { match: 'equals', value: value === 'true' }
        : 'Give true or false'
    default:
      return 'That column can’t be filtered'
  }
}

/**
 * The paging, sort and filter a request asks for, each column checked against the table's
 * declared ones and never one hidden; a string is why it can't be read. Pure.
 */
export function rowsQuery(
  table: ResolvedTable,
  params: URLSearchParams,
  hidden: ReadonlySet<string> = new Set(),
): RowsQuery | string {
  const skip = Math.max(0, Math.floor(Number(params.get('skip')) || 0))
  const take = Math.min(
    ROWS_TAKE_MAX,
    Math.max(1, Math.floor(Number(params.get('take')) || ROWS_TAKE)),
  )
  const usable = (name: string) => table.columns.has(name) && !hidden.has(name)
  const sortBy = params.get('sort')
  if (sortBy && !usable(sortBy)) return `${table.name} has no column ${sortBy} to sort by`
  const dir = params.get('dir')
  if (dir && dir !== 'asc' && dir !== 'desc') return 'Sort up (asc) or down (desc)'
  const fallback = newestFirst(table, hidden)
  const sort = sortBy
    ? { column: sortBy, dir: (dir ?? 'asc') as Direction }
    : { column: fallback.column, dir: (dir ?? fallback.dir) as Direction }
  const filterBy = params.get('filter')
  const value = params.get('value') ?? ''
  if (!filterBy || value === '') return { skip, take, sort }
  if (!usable(filterBy)) return `${table.name} has no column ${filterBy} to filter by`
  const spec = table.columns.get(filterBy)?.spec as ColumnSpec
  const compared = filterValue(spec, value)
  if (typeof compared === 'string') return compared
  return { skip, take, sort, filter: { column: filterBy, ...compared } }
}

type Row = Record<string, unknown>

// biome-ignore lint/suspicious/noExplicitAny: an owner's tables are known only at run time
type AnyQuery = any

/** One page of a table's rows, and how many match, by a checked query; ordered by no hidden column. */
export async function readRows(
  chain: TablesChain,
  table: ResolvedTable,
  query: RowsQuery,
  hidden: ReadonlySet<string> = new Set(),
): Promise<{ total: number; items: Row[] }> {
  const handle = databaseFor(chain) as AnyQuery
  const where = (q: AnyQuery) => {
    const f = query.filter
    if (!f) return q
    if (f.match === 'contains')
      return q.where(
        sql<boolean>`lower(${sql.ref(f.column)}) like ${`%${escapeLike(String(f.value).toLowerCase())}%`} escape '\\'`,
      )
    if (table.columns.get(f.column)?.spec.type === 'uuid')
      return q.where(sql<boolean>`lower(${sql.ref(f.column)}) = ${f.value}`)
    return q.where(sql.ref(f.column), '=', f.value)
  }
  const counted = await where(handle.selectFrom(table.name))
    .select(sql<number>`count(*)`.as('n'))
    .executeTakeFirst()
  const columns = [...table.columns.values()]
  const keys = columns.filter((column) => column.spec.primaryKey)
  // Where the key is hidden, ties fall by what is shown, so a row's place tells nothing of it.
  const ties = (
    keys.some((key) => hidden.has(key.name))
      ? columns.filter((column) => !hidden.has(column.name) && column.spec.type !== 'json')
      : keys
  )
    .map((column) => column.name)
    .filter((name) => name !== query.sort.column)
  let rows = where(handle.selectFrom(table.name)).selectAll()
  if (query.sort.column) rows = rows.orderBy(sql.ref(query.sort.column), query.sort.dir)
  for (const name of ties) rows = rows.orderBy(sql.ref(name), 'desc')
  const items = (await rows.limit(query.take).offset(query.skip).execute()) as Row[]
  return { total: Number(counted?.n ?? 0), items }
}

/** How many rows a table holds, or null where its owner's tables are not set up here. */
export async function countRows(chain: TablesChain, table: string): Promise<number | null> {
  if (!chain.slot.place || !chain.slot.db) return null
  const counted = await (databaseFor(chain) as AnyQuery)
    .selectFrom(table)
    .select(sql<number>`count(*)`.as('n'))
    .executeTakeFirst()
  return Number(counted?.n ?? 0)
}

/** A row with the hidden columns' values replaced. Pure. */
export const withHidden = (row: Row, hidden: ReadonlySet<string>): Row =>
  hidden.size === 0
    ? row
    : Object.fromEntries(
        Object.entries(row).map(([column, value]) => [column, hidden.has(column) ? HIDDEN : value]),
      )

/** What an owner's rules say of one table. */
export const ruleOf = (source: TablesSource, owner: string, table: string) => {
  const rules = source.rules(owner)
  return rules && Object.hasOwn(rules, table) ? rules[table] : undefined
}

/** Every owner's tables, as someone sees them on this side or (live) on the live site. */
export async function listTables(
  source: TablesSource,
  as: { live: boolean; sensitive: boolean },
): Promise<ListedOwner[]> {
  const owners: ListedOwner[] = []
  for (const chain of source.chains()) {
    const tables: ListedTable[] = []
    for (const table of chain.compiled.schema.tables.values()) {
      const view = tableView(ruleOf(source, chain.id, table.name), [...table.columns.keys()], as)
      tables.push({
        name: table.name,
        madeHere: madeHereOf(table),
        shows: view.shows,
        total: await countRows(chain, table.name).catch(() => null),
        columns: columnsOf(table, view.hidden),
      })
    }
    if (tables.length > 0) owners.push({ id: chain.id, name: chain.name, tables })
  }
  return owners
}

export type RowsAnswer =
  | {
      ok: true
      total: number
      shows: Shows
      columns: TableColumn[]
      sort?: { column: string; dir: Direction }
      items: Row[]
      revealed: readonly string[]
    }
  | { ok: false; status: number; title: string }

/** A page of one table's rows, as someone sees them here or (live) on the live site. */
export async function tableRows(
  source: TablesSource,
  owner: string,
  name: string,
  params: URLSearchParams,
  as: { live: boolean; sensitive: boolean },
): Promise<RowsAnswer> {
  const chain = source.chains().find((candidate) => candidate.id === owner)
  const table = chain?.compiled.schema.tables.get(name)
  if (!chain || !table) return { ok: false, status: 404, title: 'There is no such table here' }
  if (!chain.slot.place || !chain.slot.db)
    return { ok: false, status: 409, title: 'This table isn’t set up here yet' }
  const view = tableView(ruleOf(source, owner, name), [...table.columns.keys()], as)
  const columns = columnsOf(table, view.hidden)
  if (view.shows === 'count')
    return {
      ok: true,
      total: (await countRows(chain, name)) ?? 0,
      shows: 'count',
      columns,
      items: [],
      revealed: [],
    }
  const query = rowsQuery(table, params, view.hidden)
  if (typeof query === 'string') return { ok: false, status: 400, title: query }
  const page = await readRows(chain, table, query, view.hidden)
  return {
    ok: true,
    total: page.total,
    shows: 'rows',
    columns,
    sort: query.sort,
    items: page.items.map((row) => withHidden(row, view.hidden)),
    revealed: page.items.length > 0 ? view.revealed : [],
  }
}

/** A refused read's code by its status. Pure. */
export const problemCode = (status: number) =>
  status === 404 ? 'not-found' : status === 400 ? 'invalid' : 'not-ready'

/** The answer's body, without what only the audit needs. Pure. */
export const rowsBody = (answer: Extract<RowsAnswer, { ok: true }>) => {
  const { ok: _ok, revealed: _revealed, ...body } = answer
  return body
}

/** Who saw which hidden columns, and from which other site: "Jo on Staging saw email of orders (2 rows)". */
export async function recordShown(
  db: Db,
  principal: Principal,
  seen: { owner: string; table: string; columns: readonly string[]; rows: number; site?: string },
): Promise<void> {
  const acting = currentAuditContext()?.actingFor?.actor
  const person = acting?.name ?? acting?.id ?? principal.name
  const from = seen.site ? ` on ${seen.site}` : ''
  await recordAudit(db, {
    category: 'system',
    action: PERSONAL_SHOWN,
    source: 'request',
    userKey: principal.id,
    userName: principal.name,
    entityType: 'Table',
    entityName: `${seen.owner}.${seen.table}`,
    detail: `${person}${from} saw ${seen.columns.join(', ')} of ${seen.table} (${seen.rows} row${seen.rows === 1 ? '' : 's'})`,
  })
}

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface SiteTablesRouteOptions {
  db: Db
  source: TablesSource
  problem(status: number, body: Problem): Response
}

/** The live site's routes, for the working copy that names it. */
export function createSiteTablesRoutes(options: SiteTablesRouteOptions) {
  const { db, source, problem } = options
  const NO_STORE = { 'cache-control': 'no-store' }

  /** How the account sees the tables: refused without Custom tables, sensitive only when asked and allowed. */
  function asked({
    request,
    principal,
  }: RemoteContext): { refused: Response } | { as: { live: boolean; sensitive: boolean } } {
    const access = dataAccess(principal)
    if (!access.read)
      return {
        refused: problem(403, {
          code: 'forbidden',
          title: 'This account may not see custom tables here',
        }),
      }
    const wants = request.headers.get(SENSITIVE_HEADER)?.toLowerCase() === 'true'
    return { as: { live: true, sensitive: wants && access.sensitive } }
  }

  async function list(context: RemoteContext): Promise<Response> {
    const how = asked(context)
    if ('refused' in how) return how.refused
    return Response.json({ owners: await listTables(source, how.as) }, { headers: NO_STORE })
  }

  async function rows(context: RemoteContext, { owner, table }: Params): Promise<Response> {
    const how = asked(context)
    if ('refused' in how) return how.refused
    const answer = await tableRows(
      source,
      owner ?? '',
      table ?? '',
      context.url.searchParams,
      how.as,
    )
    if (!answer.ok)
      return problem(answer.status, {
        code: problemCode(answer.status),
        title: answer.title,
      })
    if (answer.revealed.length > 0)
      await recordShown(db, context.principal, {
        owner: owner ?? '',
        table: table ?? '',
        columns: answer.revealed,
        rows: answer.items.length,
        site: context.url.searchParams.get('site')?.trim().slice(0, 100) || 'another site',
      })
    return Response.json(rowsBody(answer), { headers: NO_STORE })
  }

  const routes = routeTable<RemoteContext>([
    read('tables', list),
    read('tables/:owner/:table/rows', rows),
  ])

  return {
    /** The capability these routes add to discovery. */
    capabilities: [SITE_TABLES],
    routes,
  }
}
