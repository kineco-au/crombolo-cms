/**
 * `crombolo database move --to postgres` (story 638): a SQLite site moved onto Postgres in its
 * own folder, table by table, its people and history with it. docs/operations.md, "Moving to
 * Postgres".
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  connect,
  copyTables,
  cromboloPlan,
  type Db,
  migrate,
  ownerFile,
  ownerTablesIn,
  type Query,
  schemaName,
  standing,
  type TableRows,
  tableRowCounts,
  tablesToCopy,
} from '@crombolo/data'
import {
  BundleConfigurationError,
  type CromboloConfig,
  closeTables,
  describeDatabase,
  migrateTables,
  openTables,
  ownerFilesBeside,
  pendingTablesSteps,
  type TablesChain,
  tablesChainsFor,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { envSafe, withEnvValues } from './env-file.ts'
import { readSupervisor } from './supervise.ts'

/** One place's tables: crombolo's, or an owner's (`site`, or a bundle's id). */
export interface MovedTables {
  owner: string
  tables: TableRows[]
}

export interface MovePlan {
  /** The target, without its password. */
  to: string
  places: MovedTables[]
}

export interface MoveResult extends MovePlan {
  /** The files renamed `*.moved`. */
  moved: string[]
}

/** The rows only a Postgres site has: each owner's role, recorded as it is made. */
const OWNER_ROLES = { table: 'key_value', column: 'key', like: 'Crombolo.Tables.%.Role' }

const CROMBOLO = 'crombolo'

const refused = (message: string, hint?: string) => new CliError('refused', message, { hint })

/** The Postgres address a move goes to: the flag, else the site's setting. */
export function moveTarget(given: string | undefined): string {
  const url = given ?? Bun.env.CROMBOLO_POSTGRES_URL
  if (!url)
    throw new CliError('usage', 'Say which Postgres database to move to.', {
      hint: 'Give --url postgres://user:password@host:5432/database, or set CROMBOLO_POSTGRES_URL.',
    })
  if (!/^postgres(ql)?:\/\//.test(url))
    throw new CliError('usage', 'The address is not a Postgres one: it starts postgres://.')
  if (!envSafe(url))
    throw new CliError(
      'usage',
      'The address has spaces, quotes or characters a .env would change.',
      { hint: 'Percent-encode them in the password, as %20 for a space.' },
    )
  return url
}

/** The SQLite files the site keeps: crombolo's, then each owner's, with their logs. */
function siteFiles(config: CromboloConfig): string[] {
  return [config.sqliteFile, ...ownerFilesBeside(config.sqliteFile)].flatMap((file) =>
    ['', '-wal', '-shm'].map((suffix) => `${file}${suffix}`).filter((path) => existsSync(path)),
  )
}

function chainsOf(config: CromboloConfig): TablesChain[] {
  try {
    return tablesChainsFor(config)
  } catch (error) {
    if (error instanceof BundleConfigurationError)
      throw refused("The site's tables or its bundles can't be used.", error.problems.join('; '))
    throw error
  }
}

/** What stops the move before anything is opened for writing. */
function refuseUnlessMovable(config: CromboloConfig, chains: readonly TablesChain[]): void {
  if (config.dialect !== 'sqlite') throw refused('This site is on Postgres already.')
  if (config.sqliteFile === ':memory:' || !existsSync(config.sqliteFile))
    throw refused(`There is no database at ${config.sqliteFile} to move.`)
  if (readSupervisor(config.siteDir))
    throw refused('The site is running.', 'Stop it first, then move it.')
  const owners = new Set(chains.map((chain) => ownerFile(config.sqliteFile, chain.id)))
  for (const file of ownerFilesBeside(config.sqliteFile))
    if (!owners.has(file))
      throw refused(
        `${basename(file)} holds the tables of an extension this site doesn't wire in its config, which a move doesn't carry.`,
        'Remove the extension, or keep the site on SQLite.',
      )
  for (const file of siteFiles(config))
    if (existsSync(`${file}.moved`))
      throw refused(`${basename(file)}.moved is already there.`, 'Move it aside first.')
}

async function refuseUnlessCurrent(source: Db, chains: readonly TablesChain[]): Promise<void> {
  const { pending, ahead } = await standing(source, cromboloPlan)
  const owners = (await pendingTablesSteps(source, chains)).filter((o) => o.pending.length > 0)
  if (ahead.length > 0)
    throw refused('A newer release of Crombolo has run on this database.', 'Move it with that one.')
  if (pending.length > 0 || owners.length > 0)
    throw refused('The database has upgrade steps to run first.', 'Run `crombolo upgrade`.')
}

/** Postgres's schemas, which are not crombolo's tables. */
interface Catalogue {
  'information_schema.schemata': { schema_name: string }
}

async function schemaExists(db: Db, schema: string): Promise<boolean> {
  const row = await (db.q as unknown as Query<Catalogue>)
    .selectFrom('information_schema.schemata')
    .select('schema_name')
    .where('schema_name', '=', schema)
    .executeTakeFirst()
  return row !== undefined
}

/** Read-only, for the checks, so a refusal or a dry run makes nothing there, not even citext. */
async function openTarget(url: string, to: string, readOnly: boolean): Promise<Db> {
  try {
    const db = await connect({ dialect: 'postgres', url, readOnly })
    await db.query(db.dialect.tableNames)
    return db
  } catch (error) {
    throw new CliError(
      'unavailable',
      `Can't reach ${to}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

async function sourcePlaces(
  source: Db,
  chains: readonly TablesChain[],
): Promise<{ owner: string; db: Db; tables: TableRows[] }[]> {
  const places = [
    {
      owner: CROMBOLO,
      db: source,
      tables: await tableRowCounts(source, await tablesToCopy(source)),
    },
  ]
  for (const chain of chains) {
    const db = chain.slot.db
    if (!db) continue
    places.push({ owner: chain.id, db, tables: await tableRowCounts(db, await tablesToCopy(db)) })
  }
  return places
}

/**
 * Moves the site in `config` onto the Postgres database at `url`, or with `dryRun` says what it
 * would copy. Refuses a target holding crombolo's tables or an owner's, changing nothing; a copy
 * whose counts do not match drops what it made there, and leaves the SQLite site as it was.
 */
export async function moveToPostgres(
  config: CromboloConfig,
  url: string,
  options: { dryRun?: boolean; beforeCopy?: (plan: MovePlan) => Promise<void> } = {},
): Promise<MoveResult> {
  const to = describeDatabase({ dialect: 'postgres', sqliteFile: config.sqliteFile }, url)
  const sourceChains = chainsOf(config)
  refuseUnlessMovable(config, sourceChains)
  const source = await connect({ dialect: 'sqlite', file: config.sqliteFile })
  let target: Db | undefined
  const targetChains = chainsOf(config)
  try {
    await refuseUnlessCurrent(source, sourceChains)
    await openTables(source, config, sourceChains, { provision: false })
    const places = await sourcePlaces(source, sourceChains)
    const plan: MovePlan = {
      to,
      places: places.map(({ owner, tables }) => ({ owner, tables })),
    }

    target = await openTarget(url, to, true)
    const before = await tablesToCopy(target)
    const ours = new Set(places[0]?.tables.map((t) => t.table))
    const clash = before.filter((table) => ours.has(table))
    const schemas = new Map<string, boolean>()
    for (const chain of targetChains) {
      const schema = schemaName(chain.id)
      const found = await ownerTablesIn(target, { id: chain.id, dialect: 'postgres', schema })
      clash.push(...found.map((table) => `${schema}.${table}`))
      schemas.set(chain.id, await schemaExists(target, schema))
    }
    if (clash.length > 0)
      throw refused(
        `${to} isn't empty: it has ${clash.length === 1 ? 'the table' : 'tables such as'} ${clash.slice(0, 3).join(', ')}.`,
        'Move to an empty database.',
      )
    if (options.dryRun) return { ...plan, moved: [] }
    await options.beforeCopy?.(plan)
    await target.close()
    target = await openTarget(url, to, false)

    try {
      await migrate(target, cromboloPlan, { by: config.nodeId })
      await migrateTables(target, config, targetChains, { by: config.nodeId })
      const made = new Set(await tablesToCopy(target))
      const missing = places[0]?.tables.filter((t) => !made.has(t.table)) ?? []
      if (missing.length > 0)
        throw new Error(`${missing.map((t) => t.table).join(', ')} is on SQLite only.`)
      const mismatched: string[] = []
      for (const place of places) {
        const onto =
          place.owner === CROMBOLO
            ? target
            : targetChains.find((chain) => chain.id === place.owner)?.slot.db
        if (!onto) throw new Error(`The tables of ${place.owner} were not made on ${to}.`)
        const names = place.tables.map((t) => t.table)
        const copied = await copyTables(place.db, onto, names, {
          keep: place.owner === CROMBOLO ? [OWNER_ROLES] : [],
        })
        const kept = new Map(copied.map((t) => [t.table, t.kept]))
        for (const counted of await tableRowCounts(onto, names)) {
          const wanted = place.tables.find((t) => t.table === counted.table)?.rows ?? 0
          if (counted.rows !== wanted + (kept.get(counted.table) ?? 0))
            mismatched.push(
              `${place.owner === CROMBOLO ? '' : `${place.owner}.`}${counted.table} has ${counted.rows - (kept.get(counted.table) ?? 0)} of ${wanted} rows`,
            )
        }
      }
      if (mismatched.length > 0)
        throw new Error(`The counts don't match: ${mismatched.join('; ')}.`)
    } catch (error) {
      await dropWhatWasMade(target, before, targetChains, schemas)
      throw new CliError(
        'internal',
        `The move stopped, and the site is still on SQLite: ${error instanceof Error ? error.message : String(error)}`,
        { hint: `What it made on ${to} was dropped again.` },
      )
    }
    await closeTables(sourceChains)
    await source.close()
    await closeTables(targetChains)
    await target.close()
    target = undefined

    const env = join(config.siteDir, '.env')
    const text = existsSync(env) ? readFileSync(env, 'utf8') : ''
    writeFileSync(
      env,
      withEnvValues(text, { CROMBOLO_DB: 'postgres', CROMBOLO_POSTGRES_URL: url }).text,
      existsSync(env) ? {} : { mode: 0o600 },
    )
    const moved = siteFiles(config)
    for (const file of moved) renameSync(file, `${file}.moved`)
    return { ...plan, moved: moved.map((file) => `${file}.moved`) }
  } finally {
    await closeTables(sourceChains).catch(() => {})
    await source.close().catch(() => {})
    await closeTables(targetChains).catch(() => {})
    await target?.close().catch(() => {})
  }
}

/** Drops the tables a failed move made, and each owner's schema it made, leaving what was there. */
async function dropWhatWasMade(
  target: Db,
  before: readonly string[],
  chains: readonly TablesChain[],
  schemas: ReadonlyMap<string, boolean>,
): Promise<void> {
  for (const chain of chains) {
    const owned = chain.slot.db
    if (!owned) continue
    const schema = schemaName(chain.id)
    await owned.transaction(async (tx) => {
      if (schemas.get(chain.id)) {
        for (const table of await tablesToCopy(tx))
          await tx.q.schema.dropTable(table).ifExists().cascade().execute()
      } else await tx.q.schema.dropSchema(schema).ifExists().cascade().execute()
    })
  }
  for (const table of await tablesToCopy(target))
    if (!before.includes(table))
      await target.q.schema.dropTable(table).ifExists().cascade().execute()
}
