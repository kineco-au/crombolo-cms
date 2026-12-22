/**
 * The single seam between the services and SQL. Queries are written once with
 * `?` placeholders and rendered per dialect, so no service ever needs to know
 * which database it is talking to.
 */
import { type RawBuilder, sql } from 'kysely'

export type DialectName = 'sqlite' | 'postgres'

export interface FullTextHit {
  node_id: number
  score: number
}

export interface SiteSearchHitRow {
  row_id: number
  score: number
}

export interface ColumnTypes {
  identity: string
  integer: string
  bigint: string
  boolean: string
  uuid: string
  /** Case-insensitive text. Umbraco compares aliases and logins case-insensitively. */
  textCi: string
  text: string
  varchar: (n: number) => string
  /** A varchar that compares case-sensitively on both dialects, as a bundle's tables do. */
  varcharExact: (n: number) => string
  /** JSON, held as text and parsed by whoever reads it. */
  json: string
  timestamp: string
  numeric: string
  blob: string
}

export interface Dialect {
  readonly name: DialectName
  readonly types: ColumnTypes
  placeholder(index: number): string
  quote(identifier: string): string
  /** Rewrites `?` placeholders into the dialect's own form. */
  render(sql: string): string
  now(): string
  boolValue(value: boolean): boolean | number
  /** Appended to a SELECT that must block a concurrent state change; empty where the engine is single-writer. */
  readonly forShare: string
  readonly forUpdate: string
  /** Appended to a SELECT that claims rows, passing over any another connection holds. */
  readonly forUpdateSkipLocked: string
  /**
   * The full-text match over `search_document`: a subquery of `node_id` and
   * `score`, higher being better, for each item holding every term as a word
   * prefix, for `query` from `fullTextQuery(terms)`. Parenthesised, to alias
   * with `.as(…)` in a FROM or JOIN. docs/search.md.
   */
  fullTextMatches(query: string, culture?: string): RawBuilder<FullTextHit>
  /**
   * Site search's matching rows of `site_search_document`, as `row_id` and
   * `score`, weighted name 10, high 5, normal 2, low 1 on both engines, for
   * `query` from `fullTextQuery(terms)`. Parenthesised, like `fullTextMatches`.
   */
  siteSearchMatches(query: string): RawBuilder<SiteSearchHitRow>
  /** Terms are already folded words: letters and digits only. */
  fullTextQuery(terms: readonly string[]): string
  /**
   * The texts as rows of `value`, for an `IN` over a list of any length: one parameter,
   * where each text as its own would run past what a statement takes. Parenthesised.
   */
  textRows(texts: readonly string[]): RawBuilder<string>
  /**
   * SQL that moves a table's identity past rows inserted with explicit ids, or
   * undefined where the engine does that itself.
   */
  syncIdentity(table: string): string | undefined
  /** Reads `count` ids of `table`, as rows of `id`, that no row has and the engine will not give. */
  reserveIds(table: string, count: number): { sql: string; params: unknown[] }
  /** The names of a table's columns, as rows of `name`; its one parameter is the table. */
  readonly columnsOf: string
  /** The names of the tables in the database, as rows of `name`. */
  readonly tableNames: string
  /** Every table of the database's own, whatever its schema, as rows of `schema` and `name`. */
  readonly allTables: string
  /** The engine's version, as one row of `version`: Postgres's `server_version_num`. */
  readonly serverVersion: string
  /** Postgres only: what a site moved onto it table by table needs (story 638). */
  readonly bulkLoad?: BulkLoad
}

/** The current schema's catalogue, and the statements that set its foreign keys aside and back. */
export interface BulkLoad {
  /** Every column, as rows of `table_name`, `name`, `type` and `generated` (`ALWAYS` or `NEVER`). */
  readonly columns: string
  /** Every foreign key, as rows of `table_name`, `name` and `definition`. */
  readonly foreignKeys: string
  dropForeignKey(table: string, name: string): string
  addForeignKey(table: string, name: string, definition: string): string
  /** Every column a sequence numbers, as rows of `table_name` and `name`. */
  readonly identityColumns: string
  /** Moves a column's sequence on, so the next value it gives is after `last`. */
  setIdentity(table: string, column: string, last: number): { sql: string; params: unknown[] }
}

const RESERVED_RENDER = /\?/g

const inCulture = (culture: string | undefined) =>
  culture === undefined ? sql`` : sql` AND sd.culture IN ('', ${culture})`

export const sqliteDialect: Dialect = {
  name: 'sqlite',
  types: {
    identity: 'INTEGER PRIMARY KEY AUTOINCREMENT',
    integer: 'INTEGER',
    bigint: 'INTEGER',
    boolean: 'INTEGER',
    uuid: 'TEXT',
    // COLLATE NOCASE is how Umbraco gets case-insensitive aliases on SQLite.
    textCi: 'TEXT COLLATE NOCASE',
    text: 'TEXT',
    varchar: (n) => `VARCHAR(${n}) COLLATE NOCASE`,
    varcharExact: (n) => `VARCHAR(${n})`,
    json: 'TEXT',
    timestamp: 'TEXT',
    // REAL would be lossy for decimal property values.
    numeric: 'TEXT',
    blob: 'BLOB',
  },
  placeholder: () => '?',
  quote: (id) => `"${id.replaceAll('"', '""')}"`,
  render: (sql) => sql,
  now: () => "strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  boolValue: (value) => (value ? 1 : 0),
  forShare: '',
  forUpdate: '',
  forUpdateSkipLocked: '',
  // Name hits weigh ten times body hits; bm25 is lower-is-better, so negated.
  // bm25 cannot be called under an aggregate, and `LIMIT -1` (no limit) keeps
  // SQLite from flattening the inner query into the outer one, which would.
  fullTextMatches: (
    query,
    culture,
  ) => sql<FullTextHit>`(SELECT sd.node_id AS node_id, MAX(f.score) AS score
    FROM (SELECT rowid AS id, -bm25(search_document_fts, 10.0, 1.0) AS score
          FROM search_document_fts WHERE search_document_fts MATCH ${query} LIMIT -1) f
    JOIN search_document sd ON sd.id = f.id${inCulture(culture)} GROUP BY sd.node_id)`,
  textRows: (texts) => sql<string>`(SELECT j.value FROM json_each(${JSON.stringify(texts)}) AS j)`,
  fullTextQuery: (terms) => terms.map((term) => `"${term}"*`).join(' AND '),
  siteSearchMatches: (query) => sql<SiteSearchHitRow>`(SELECT rowid AS row_id,
      -bm25(site_search_document_fts, 10.0, 5.0, 2.0, 1.0) AS score
    FROM site_search_document_fts WHERE site_search_document_fts MATCH ${query} LIMIT -1)`,
  syncIdentity: () => undefined,
  // Its own until it commits, as it alone may write; the next are given after the highest inserted.
  reserveIds: (table, count) => ({
    sql: `WITH RECURSIVE ids (id, n) AS (
      SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name = ?), 0) + 1, 1
      UNION ALL SELECT id + 1, n + 1 FROM ids WHERE n < ?)
      SELECT id FROM ids`,
    params: [table, count],
  }),
  columnsOf: 'SELECT name FROM pragma_table_info(?)',
  tableNames: "SELECT name FROM sqlite_master WHERE type = 'table'",
  allTables: "SELECT 'main' AS schema, name FROM sqlite_master WHERE type = 'table'",
  serverVersion: 'SELECT sqlite_version() AS version',
}

export const postgresDialect: Dialect = {
  name: 'postgres',
  types: {
    identity: 'INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY',
    integer: 'INTEGER',
    bigint: 'BIGINT',
    boolean: 'BOOLEAN',
    uuid: 'UUID',
    // Postgres collates case-sensitively by default; citext restores Umbraco's semantics.
    textCi: 'CITEXT',
    text: 'TEXT',
    varchar: (n) => `VARCHAR(${n})`,
    varcharExact: (n) => `VARCHAR(${n})`,
    json: 'TEXT',
    timestamp: 'TIMESTAMPTZ',
    numeric: 'NUMERIC',
    blob: 'BYTEA',
  },
  placeholder: (index) => `$${index}`,
  quote: (id) => `"${id.replaceAll('"', '""')}"`,
  render(sql) {
    let i = 0
    return sql.replace(RESERVED_RENDER, () => `$${++i}`)
  },
  now: () => 'now()',
  boolValue: (value) => value,
  forShare: 'FOR SHARE',
  forUpdate: 'FOR UPDATE',
  forUpdateSkipLocked: 'FOR UPDATE SKIP LOCKED',
  fullTextMatches: (
    query,
    culture,
  ) => sql<FullTextHit>`(SELECT sd.node_id AS node_id, MAX(ts_rank(sd.terms, q)) AS score
    FROM search_document sd, to_tsquery('simple', ${query}) q
    WHERE sd.terms @@ q${inCulture(culture)} GROUP BY sd.node_id)`,
  // The text first, so a driver that serialises a jsonb parameter does not quote it again.
  textRows: (texts) =>
    sql<string>`(SELECT t.value FROM jsonb_array_elements_text((${JSON.stringify(texts)}::text)::jsonb) AS t(value))`,
  fullTextQuery: (terms) => terms.map((term) => `${term}:*`).join(' & '),
  // ts_rank's weights run D, C, B, A: the same 1, 2, 5, 10 as SQLite's bm25 weights.
  siteSearchMatches: (query) => sql<SiteSearchHitRow>`(SELECT s.id AS row_id,
      ts_rank('{0.1, 0.2, 0.5, 1.0}', s.terms, q) AS score
    FROM site_search_document s, to_tsquery('simple', ${query}) q WHERE s.terms @@ q)`,
  columnsOf:
    'SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?',
  tableNames:
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'",
  allTables:
    "SELECT table_schema AS schema, table_name AS name FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')",
  serverVersion: "SELECT current_setting('server_version_num') AS version",
  reserveIds: (table, count) => ({
    sql: 'SELECT nextval(pg_get_serial_sequence(?, ?))::int AS id FROM generate_series(1, ?::int)',
    params: [table, 'id', count],
  }),
  syncIdentity: (table) =>
    `SELECT setval(pg_get_serial_sequence('${table}', 'id'), (SELECT COALESCE(MAX(id), 1) FROM ${table}))`,
  bulkLoad: {
    columns: `SELECT table_name, column_name AS name, data_type AS type, is_generated AS generated
      FROM information_schema.columns WHERE table_schema = current_schema()`,
    foreignKeys: `SELECT cl.relname AS table_name, c.conname AS name, pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid
      WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace`,
    dropForeignKey: (table, name) =>
      `ALTER TABLE ${quoteId(table)} DROP CONSTRAINT ${quoteId(name)}`,
    addForeignKey: (table, name, definition) =>
      `ALTER TABLE ${quoteId(table)} ADD CONSTRAINT ${quoteId(name)} ${definition}`,
    identityColumns: `SELECT table_name, column_name AS name FROM information_schema.columns
      WHERE table_schema = current_schema() AND (is_identity = 'YES' OR column_default LIKE 'nextval(%')`,
    setIdentity: (table, column, last) => ({
      sql: 'SELECT setval(pg_get_serial_sequence(?, ?), ?::bigint)',
      params: [quoteId(table), column, last],
    }),
  },
}

function quoteId(id: string): string {
  return `"${id.replaceAll('"', '""')}"`
}

export function dialectFor(name: DialectName): Dialect {
  return name === 'sqlite' ? sqliteDialect : postgresDialect
}

/**
 * Timestamps are written as ISO strings in both dialects — SQLite stores TEXT,
 * and Postgres parses ISO into timestamptz — but they read back differently
 * (string vs Date), so every read goes through `fromDb`.
 */
export const DbDate = {
  toDb(value: Date): string {
    return value.toISOString()
  },
  fromDb(value: unknown): Date | undefined {
    if (value === null || value === undefined) return undefined
    if (value instanceof Date) return value
    if (typeof value === 'string') {
      const parsed = new Date(value)
      return Number.isNaN(parsed.getTime()) ? undefined : parsed
    }
    return undefined
  },
}

/** SQLite has no boolean type, so a 0/1 integer comes back for one dialect only. */
export function fromDbBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 't'
}
