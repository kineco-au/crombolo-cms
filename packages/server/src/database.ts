/**
 * Database bootstrap: connect, migrate, seed.
 *
 * Migration and seeding run at startup rather than through the install wizard;
 * the wizard is story 080. Both are idempotent, so restarting is safe.
 */

import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  connect,
  cromboloPlan,
  type Db,
  DEFAULT_MATCH_LIMIT,
  deriveTemplateKeys,
  ensureBuiltInDataTypes,
  ensureSystemContentTypes,
  ensureSystemMemberTypes,
  expandsAhead,
  INITIAL_STATE,
  markSetupPending,
  migrate,
  pendingMigrations,
  readState,
  seedContent,
  seedIdentity,
  UpgradeStateError,
  useSearchProviders,
} from '@crombolo/data'
import { ensureApiClient } from './api-client.ts'
import { type CromboloConfig, runsOnLocalhost } from './config.ts'
import { migrateTables, pendingTablesSteps, type TablesChain } from './custom-tables.ts'
import { upgradeFormWords } from './form-word-upgrade.ts'
import { logger } from './logging.ts'
import { linkMediaFolders } from './media-folders.ts'

/** Production never auto-upgrades: an existing database with steps pending refuses to boot. */
export class UpgradePendingError extends Error {
  constructor(
    readonly steps: string[],
    /** The site's own tables and each bundle's with steps pending, and those steps. */
    readonly bundles: { id: string; steps: string[] }[] = [],
  ) {
    const parts: string[] = []
    if (steps.length > 0)
      parts.push(
        `${steps.length} framework migration(s) pending on this database: ${steps.join(', ')}.`,
      )
    for (const bundle of bundles)
      parts.push(
        `${bundle.id === 'site' ? "The site's own tables have" : `The bundle "${bundle.id}" has`} ${bundle.steps.length} step(s) pending on this database: ${bundle.steps.join(', ')}.`,
      )
    super(
      `${parts.join(' ')} ` +
        'Production does not upgrade at boot; run `crombolo upgrade check`, then `crombolo upgrade`.',
    )
  }
}

export interface Bootstrap {
  db: Db
  /** Present only when this run created the admin account. */
  seededAdminPassword: string | undefined
}

/** A `web` node boots against a database it does not own; `api` has to have been there first. */
export class DatabaseNotReadyError extends Error {
  constructor(readonly steps: string[]) {
    super(
      `This node runs as 'web' and does not migrate, but the database has ${steps.length} ` +
        'migration(s) pending. Start the `api` node first, or run `crombolo upgrade`.',
    )
  }
}

/**
 * Where the database stands against this release's own steps: what is still to run, or, for a
 * database a newer release moved on by expands alone (story 468), those steps. Throws
 * `UpgradeStateError` as `pendingMigrations` does for one moved on by a contract, or by steps
 * the ledger cannot account for.
 */
export async function frameworkStanding(db: Db): Promise<{ pending: string[]; ahead: string[] }> {
  try {
    return { pending: (await pendingMigrations(db, cromboloPlan)).map((m) => m.name), ahead: [] }
  } catch (error) {
    if (!(error instanceof UpgradeStateError)) throw error
    const steps = await expandsAhead(db, cromboloPlan)
    if (!steps) throw error
    return { pending: [], ahead: steps }
  }
}

/**
 * The framework's steps pending at boot. A database a newer release has moved on by expands
 * alone is run on as it is, which rolling that release back relies on; one moved on by a
 * contract, or by steps the ledger cannot account for, still refuses the boot.
 */
async function pendingAtBoot(db: Db): Promise<{ pending: string[]; ahead: boolean }> {
  const { pending, ahead } = await frameworkStanding(db)
  if (ahead.length > 0)
    logger('database').warning(
      'The database is ahead of this release by {steps}, which only add: running on it as it is',
      { steps: ahead.join(', ') },
    )
  return { pending, ahead: ahead.length > 0 }
}

/**
 * Connects without migrating or seeding, for a node whose role is to read.
 *
 * The refusal matters more than the connection: a read-only node that quietly
 * migrated would race the node that owns the schema, and one that quietly
 * served an unmigrated database would answer queries against missing tables.
 */
export async function attachDatabase(
  config: CromboloConfig,
  chains: readonly TablesChain[] = [],
): Promise<Bootstrap> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    const { pending } = await pendingAtBoot(db)
    // The site's own tables too: its named queries run on this node.
    for (const chain of await pendingTablesSteps(db, chains))
      pending.push(...chain.pending.map((m) => `${chain.id}: ${m.name}`))
    if (pending.length > 0) throw new DatabaseNotReadyError(pending)
  } catch (error) {
    await db.close()
    throw error
  }
  useSiteSearchProviders(db, config)
  return { db, seededAdminPassword: undefined }
}

/**
 * Registers the site's search providers on `db` (story 273), so every reader
 * of it, the indexer and the CLI among them, finds them. Without a factory,
 * the database's own.
 */
export function useSiteSearchProviders(db: Db, config: Pick<CromboloConfig, 'search'>): void {
  const search = config.search ?? {}
  const log = logger('search')
  useSearchProviders(db, {
    backoffice: search.backoffice?.({ db }),
    site: search.site?.({ db }),
    matchLimit: search.matchLimit,
    onError: (error, context) =>
      log.warning('The search provider {provider} failed; the item stays queued', {
        provider: context.provider,
        key: context.key,
        error,
      }),
    onCapped: () =>
      log.warning('A search took {limit} matches from the provider, so its total may be capped', {
        limit: search.matchLimit ?? DEFAULT_MATCH_LIMIT,
      }),
  })
}

/**
 * `chains` are the custom tables: the site's and the wired bundles'. Their
 * steps pending in production refuse the boot just as core's do, and a
 * database ahead of their code refuses it by name.
 */
export async function bootstrapDatabase(
  config: CromboloConfig,
  chains: readonly TablesChain[] = [],
): Promise<Bootstrap> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  let ahead = false
  try {
    // Refuses a database newer than this code, unless it is newer by expands alone.
    const boot = await pendingAtBoot(db)
    ahead = boot.ahead
    const pending = boot.pending
    const fresh = (await readState(db)) === INITIAL_STATE
    const bundles = fresh ? [] : await pendingTablesSteps(db, chains)
    const bundlesPending = bundles.filter((bundle) => bundle.pending.length > 0)
    if ((pending.length > 0 || bundlesPending.length > 0) && !fresh && !config.development)
      throw new UpgradePendingError(
        pending,
        bundlesPending.map((bundle) => ({
          id: bundle.id,
          steps: bundle.pending.map((m) => m.name),
        })),
      )
  } catch (error) {
    await db.close()
    throw error
  }
  useSiteSearchProviders(db, config)
  // The newer release installed it: this one neither migrates nor seeds what it may not know.
  if (ahead) return { db, seededAdminPassword: undefined }
  return { db, seededAdminPassword: await installDatabase(db, config, chains) }
}

/**
 * Migrates and seeds — idempotent. Boot calls it after the production check
 * above; the upgrade CLI calls it directly, since applying the framework's
 * steps is exactly its job. Returns the admin password when this run created
 * the account and none was configured.
 */
export async function installDatabase(
  db: Db,
  config: CromboloConfig,
  chains: readonly TablesChain[] = [],
): Promise<string | undefined> {
  await migrate(db, cromboloPlan, { by: config.nodeId })
  // Core first, so a bundle step always runs against a core it declared itself compatible with.
  await migrateTables(db, config, chains, { by: config.nodeId })
  // Forms' `#key` is `{#key}` now (story 297). A shared schema store is left to
  // the designer's next save, which writes it the new way.
  if (config.schemaWritable && !config.schemaStore) {
    const upgraded = await upgradeFormWords(db, config.schemaDir)
    if (upgraded.length > 0)
      logger('install').info(`Wrote dictionary words as {#key} in ${upgraded.length} form file(s)`)
  }

  // In production a password is never made up: the pipeline supplies one, or
  // the owner sets the site up in the browser (docs/operations.md). With an API
  // client to seed (story 034) a machine administers the site instead, and no
  // password administrator exists unless asked for — `adminPassword`, or
  // `localAdmin` on the developer's own machine.
  const localAdmin = config.localAdmin && runsOnLocalhost(config)
  if (config.localAdmin && !localAdmin)
    logger('install').warning(
      'CROMBOLO_LOCAL_ADMIN is ignored: this site does not run on localhost',
    )
  const machineOnly = config.apiClient !== undefined && !config.adminPassword && !localAdmin
  const settingUp = !machineOnly && !config.development && !config.adminPassword
  const password = config.adminPassword || crypto.randomUUID().replaceAll('-', '').slice(0, 20)
  const seeded = await seedIdentity(db, {
    admin:
      settingUp || machineOnly
        ? undefined
        : { name: 'Administrator', login: config.adminLogin, email: config.adminLogin, password },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  if (seeded && settingUp) await markSetupPending(db)
  if (config.apiClient) await ensureApiClient(db, config.apiClient)

  await seedContent(db)
  // A database from an older version gains the built-ins it lacks.
  await ensureBuiltInDataTypes(db)
  await linkMediaFolders(db, config.schemaDir)
  await ensureSystemMemberTypes(db)
  await ensureSystemContentTypes(db)
  // Story 465: each template on the key its alias gives it.
  await deriveTemplateKeys(db)

  return seeded && !settingUp && !machineOnly && !config.adminPassword ? password : undefined
}
