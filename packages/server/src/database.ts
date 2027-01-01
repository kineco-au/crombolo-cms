/**
 * Database bootstrap: connect, migrate, seed.
 *
 * Migration and seeding run at startup rather than through the install wizard;
 * the wizard is story 080. Both are idempotent, so restarting is safe.
 */

import { existsSync } from 'node:fs'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  blockMinimumMessage,
  blockMinimums,
  connect,
  cromboloPlan,
  type Db,
  DEFAULT_MATCH_LIMIT,
  dataTypeSettingsMigration,
  deriveTemplateKeys,
  ensureBuiltInDataTypes,
  ensureSystemContentTypes,
  ensureSystemMemberTypes,
  groupLosingSays,
  groupsLosing,
  INITIAL_STATE,
  losesAreas,
  markSetupPending,
  migrate,
  readState,
  seedContent,
  seedIdentity,
  standing,
  useSearchProviders,
} from '@crombolo/data'
import { ensureApiClient } from './api-client.ts'
import { type CromboloConfig, runsOnLocalhost } from './config.ts'
import { migrateTables, pendingTablesSteps, type TablesChain } from './custom-tables.ts'
import { logger } from './logging.ts'
import { linkMediaFolders } from './media-folders.ts'
import { watchScheduled } from './scheduled-in-main.ts'
import { siteFileSchemaFor } from './site-file-source.ts'
import { moveWebhookFiles } from './webhook-files-moved.ts'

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
 * Whether the site has no database yet, or one with nothing in it: no server and no command
 * that makes one has run on it. Asking makes none.
 */
export async function neverStarted(
  config: Pick<CromboloConfig, 'dialect' | 'sqliteFile'>,
): Promise<boolean> {
  const { dialect, sqliteFile: file } = config
  if (dialect === 'sqlite' && (file === ':memory:' || !existsSync(file))) return true
  const db = await connect({ dialect, file })
  try {
    return (await readState(db)) === INITIAL_STATE
  } finally {
    await db.close()
  }
}

/** Where the database stands against this release's own steps; see `standing`. */
export const frameworkStanding = (db: Db) => standing(db, cromboloPlan)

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
    onSiteAnswering: (failure) =>
      failure === undefined
        ? log.info('Site search answers again')
        : log.error('Site search does not answer; pages say it is unavailable', { error: failure }),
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
  open: () => Promise<Db> = () => connect({ dialect: config.dialect, file: config.sqliteFile }),
): Promise<Bootstrap> {
  const db = await open()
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
  const seededAdminPassword = await installDatabase(db, config, chains)
  watchScheduled(db, { makeSchema: () => siteFileSchemaFor(db, config) })
  return { db, seededAdminPassword }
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
  const { applied } = await migrate(db, cromboloPlan, { by: config.nodeId })
  if (applied.includes(dataTypeSettingsMigration.name))
    for (const left of await blockMinimums(db))
      logger('install').warning('{message}', { message: blockMinimumMessage(left) })
  if (losesAreas(applied))
    for (const losing of await groupsLosing(db))
      logger('install').warning('{message}', { message: groupLosingSays(losing) })
  // Story 708: the step that keeps webhooks in the database asks for the site's files.
  await moveWebhookFiles(db, config)
  // Core first, so a bundle step always runs against a core it declared itself compatible with.
  await migrateTables(db, config, chains, { by: config.nodeId })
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
  await linkMediaFolders(db, config.componentsDir)
  await ensureSystemMemberTypes(db)
  await ensureSystemContentTypes(db, { commerce: Boolean(config.commerce) })
  // Story 465: each template on the key its alias gives it.
  await deriveTemplateKeys(db)

  return seeded && !settingUp && !machineOnly && !config.adminPassword ? password : undefined
}
