/**
 * The commands an operator runs against an environment, as functions: they take
 * options and return what happened, and never print or exit. The `crombolo`
 * binary renders their results for a terminal; anything else that runs them —
 * a platform's own tooling — gets the same results as data. One implementation,
 * so the two can never disagree about what an import or an upgrade does.
 */
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { createMediaOperations, systemActor } from '@crombolo/content'
import {
  CONVERT_FORMS,
  DEPRECATED_PERMISSIONS,
  MOVE_ROUTES,
  permissionName,
  RemotePermissions,
  reached,
} from '@crombolo/core'
import {
  type AuditCategory,
  binExpiresFrom,
  blockMinimumMessage,
  blockMinimums,
  changedInBinSince,
  connect,
  cromboloPlan,
  type Db,
  dataTypeSettingsMigration,
  describeRefFailure,
  diagnosticsMigration,
  filesOfNoWorkspace,
  type GroupLosing,
  goesFromBin,
  groupsLosing,
  latestLedgerId,
  losesAreas,
  type NodeRow,
  ownerTablesIn,
  type PlannedStep,
  pageRequestsOpen,
  pagesOfOneName,
  pauseWrites,
  pendingMigrations,
  planUpgrade,
  purgeOwnerTables,
  RemoteTrustRepository,
  readWorkflowsSwitch,
  readWritesPaused,
  recordedOwner,
  resumeWrites,
  tablesStateKey,
  topsInBin,
  UserGroupRepository,
  type WritesPaused,
  webhookChangesInWorkspaces,
  webhooksOfEventsBefore,
  workflowChangesInWorkspaces,
  workspacesNowLive,
  writeReport,
} from '@crombolo/data'
import {
  loadSchemaDirectory,
  loadValueMigrations,
  runFix,
  runUpgrade,
  stopsChange,
} from '@crombolo/schema'
import {
  afterUpgrade,
  type BackupResult,
  BundleConfigurationError,
  backupBefore,
  bootSchema,
  bootstrapDatabase,
  breakingSteps,
  CONTENT_OBJECT_TYPES,
  CommandError,
  CommandRefusal,
  type ContentCheckResult,
  type ContentImportInput,
  type ContentImportResult,
  type CromboloConfig,
  checkBundleContent,
  checkSchemaDirectory,
  closeTables,
  createFileIntake,
  createMediaEventSink,
  createMediaPort,
  definitionsNotReady,
  definitionsOvertaken,
  draftsToMove,
  exportMembers,
  exportSite,
  exportUsers,
  extractTarball,
  formsBeforeParts,
  formsMisnamed,
  formsMisnamedInWorkspaces,
  importMembers,
  importUsers,
  installBundleContent,
  installDatabase,
  keepAnnounced,
  membersRuns as listMembersRuns,
  usersRuns as listUsersRuns,
  type MainAhead,
  MediaFileStore,
  type MembersExportOptions,
  type MembersExportResult,
  type MembersImportOptions,
  type MembersImportResult,
  mediaStoreFor,
  type OlderServer,
  olderServers,
  pendingTablesSteps,
  planTablesUpgrades,
  type RemoveLanguageInput,
  type RemoveLanguageResult,
  type ReplaceMode,
  type ReplaceSummary,
  RUN_BACKUP_DIR,
  readBlobs,
  readBundle,
  readFormsBefore,
  recordAudit,
  removeHostLanguage,
  replaceSchema,
  replaceSummary,
  revertMembers,
  revertUsers,
  routesBefore,
  type ServerHandle,
  type SetDefinitionsInput,
  type SetDefinitionsResult,
  type SetLanguageInput,
  type SetLanguageResult,
  type SettledMain,
  type SiteExportOptions,
  type SiteExportResult,
  setHostDefinitions,
  setHostLanguage,
  setting,
  settleMain,
  signedWithSiteKey,
  stepAsideFirst,
  syncOptionsFor,
  type TablesChain,
  type TransferInput,
  type TypesGivenFiles,
  tablesChainsFor,
  typesGivenFiles,
  UpgradeStoppedError,
  type UsersExportOptions,
  type UsersExportResult,
  type UsersImportOptions,
  type UsersImportResult,
  unopenedHere,
  useSchemaStore,
  VERSION,
  type Vouch,
  webhookFilesLeft,
  writtenToMain,
} from '@crombolo/server'
import { resolveWithin } from '@crombolo/server/content-commands'
import {
  bundleIdFor,
  bundlePeerRange,
  exportBundle,
  isPackageName,
  newSeal,
  packageNameFor,
  takenDownIn,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import {
  type FormNamesPlan,
  formNamesStopSays,
  planFormNames,
} from '../support/upgrade-form-names.ts'
import {
  type FormsPlan,
  offersForForms,
  pagesFormsGoTo,
  planForms,
} from '../support/upgrade-forms/plan.ts'
import { loadWithFormsBefore } from '../support/upgrade-forms/read-form-file.ts'
import { stagerServerOf } from './stager-server.ts'

// The installer lives in the server, so the backoffice can run it too; these
// are exported for the same reason the commands are: tooling that applies a
// bundle without a terminal needs the plan and the refusals as well.
export {
  applySections,
  askOfRevert,
  type BundleSummary,
  bundleApart,
  bundleHere,
  type CarriedSections,
  CONTENT_OBJECT_TYPES,
  CommandError,
  type ContentCheckResult,
  type ContentImportInput,
  type ContentImportResult,
  carriedSections,
  carriesSections,
  type FileAction,
  type FinishedRevert,
  finishReverts,
  planSections,
  promoteBackups,
  type ResolvedBundle,
  type RestoredFiles,
  type RevertedSections,
  RUN_BACKUP_DIR,
  readBundle,
  replacementsNeedingPermission,
  restoreSectionFiles,
  revertImport,
  revertSections,
  type SectionFile,
  type SectionOptions,
  type SectionPlan,
  type SectionResult,
  type SitePackageChanges,
  stageBackups,
  type TransferInput,
  transferOptions,
} from '@crombolo/server'
export {
  isResolution,
  RESOLUTIONS,
  type Resolution,
  type TransferCheck,
} from '@crombolo/transfer'
export type { BackupResult, ReplaceMode, ReplaceSummary, WritesPaused }

/**
 * A bundle file (`.tgz`, as `site export` writes) unpacked under the site's
 * transfer directory, where an import can read it; a directory or a package
 * name is a bundle as it is.
 */
export async function unpackBundle(target: string, siteDir: string): Promise<string> {
  if (!/\.(tgz|tar\.gz)$/i.test(target)) return target
  const file = resolve(siteDir, target)
  if (!existsSync(file)) throw new CommandError(`${target} does not exist.`)
  const dir = join(
    siteDir,
    RUN_BACKUP_DIR,
    'incoming',
    basename(file).replace(/\.(tgz|tar\.gz)$/i, ''),
  )
  await rm(dir, { recursive: true, force: true })
  await extractTarball(file, dir)
  return dir
}

/** Read-only: what installing a bundle here would do. Its findings go to the Upgrades and imports dashboard. */
export async function contentCheck(
  config: CromboloConfig,
  input: TransferInput & { skipWorkflows?: boolean },
  vouch?: Vouch,
): Promise<ContentCheckResult> {
  // Against the store's schema, not whatever local directory there is (story 106).
  await useSchemaStore(config)
  const bundle = await unpackBundle(input.bundle, config.siteDir)
  const { db } = await bootstrapDatabase(config)
  try {
    return await checkBundleContent(db, config, { ...input, bundle }, vouch)
  } finally {
    await db.close()
  }
}

const HOST_ONLY = 'Only the code that runs the site may set these: pass { vouchedBy: "host" }.'

/** Runs a host's own change on the site, whose servers may be running elsewhere (stories 946, 1256). */
async function asHost<T>(
  config: CromboloConfig,
  vouch: { vouchedBy: 'host' },
  work: (db: Db, config: CromboloConfig) => Promise<T>,
): Promise<T> {
  if (vouch?.vouchedBy !== 'host') throw new CommandError(HOST_ONLY)
  await useSchemaStore(config)
  // Under a name of its own: a server passes over what it finds under its own.
  const own = { ...config, nodeId: `${config.nodeId}:host:${process.pid}` }
  const { db } = await bootstrapDatabase(own)
  try {
    return await work(db, own)
  } finally {
    await db.close()
  }
}

/**
 * Sets member types by name on a site in use, whole or not at all, and tells the servers running
 * on its database. `check` answers what members would lose first; docs/api.md.
 */
export const setDefinitions = (
  config: CromboloConfig,
  input: SetDefinitionsInput,
  vouch: { vouchedBy: 'host' },
): Promise<SetDefinitionsResult> =>
  asHost(config, vouch, (db, own) => setHostDefinitions(db, own, input))

/** Adds a language to a site in use, or changes it; one that is there already as given is left. */
export const setLanguage = (
  config: CromboloConfig,
  input: SetLanguageInput,
  vouch: { vouchedBy: 'host' },
): Promise<SetLanguageResult> => asHost(config, vouch, (db, own) => setHostLanguage(db, own, input))

/** Removes a language from a site in use with all that is in it, once `check` was shown and accepted. */
export const removeLanguage = (
  config: CromboloConfig,
  input: RemoveLanguageInput,
  vouch: { vouchedBy: 'host' },
): Promise<RemoveLanguageResult> =>
  asHost(config, vouch, (db, own) => removeHostLanguage(db, own, input))

/**
 * Back up, re-check, then apply in one transaction and record the run. Story 707: on `server`'s
 * database when given one, left open, and its stager stages through it; otherwise on the
 * stager's server when there is one to share.
 */
export async function contentImport(
  config: CromboloConfig,
  input: ContentImportInput & { server?: ServerHandle },
  vouch?: Vouch,
): Promise<ContentImportResult> {
  const { server: given, ...rest } = input
  const bundle = await unpackBundle(rest.bundle, config.siteDir)
  // Read before anything is opened or backed up, so a bundle that is not one is
  // refused before a backup is taken on its behalf.
  const read = readBundle(bundle, config.siteDir)
  await useSchemaStore(config)
  const stager = stagerServerOf(rest.stage)
  if (given) stager?.use(given)
  // Where the import is always staged, the stager's server is made now and shared.
  const server = given ?? (await stager?.server(writtenToMain(rest) === undefined))
  const db = server ? server.db : (await bootstrapDatabase(config)).db
  try {
    // The operator's own shell: a bundle's templates come in, as its code does (story 336).
    return await installBundleContent(
      db,
      config,
      { installTemplates: true, ...rest, bundle, read },
      vouch,
    )
  } finally {
    if (!server) await db.close()
  }
}

export interface SiteReplaceCheck {
  check: ContentCheckResult
  summary: ReplaceSummary
}

/**
 * Read-only: what `crombolo import <file>` would do (story 105) — the content
 * check a replace runs with, and what it would take out of this site.
 */
export async function siteReplaceCheck(
  config: CromboloConfig,
  input: TransferInput & { replace: ReplaceMode },
): Promise<SiteReplaceCheck> {
  await useSchemaStore(config)
  const bundle = await unpackBundle(input.bundle, config.siteDir)
  const resolved = readBundle(bundle, config.siteDir, input.passphrase, { expects: 'site' })
  const { db } = await bootstrapDatabase(config)
  try {
    const check = await checkBundleContent(db, config, {
      ...input,
      expects: 'site',
      bundle,
      resolveAll: 'take-bundle',
      replaceFiles: true,
      read: resolved,
    })
    const summary = await replaceSummary(db, resolved.set, new Set(resolved.carried.files.keys()), [
      { section: 'schema', dir: config.schemaDir },
      { section: 'components', dir: config.componentsDir },
      { section: 'styles', dir: config.stylesheetsDir },
      { section: 'scripts', dir: config.scriptsDir },
      { section: 'public', dir: config.publicDir },
    ])
    return {
      check,
      summary: {
        ...summary,
        restoring: restoringOf(check.check.plan),
        takesDown: takenDownIn(check.check.plan),
        ...(check.check.staysLive ? { staysLive: check.check.staysLive } : {}),
        rulesLeft: check.check.rulesLeft ?? [],
        schema: await replaceSchema(db, config, resolved.carried),
      },
    }
  } finally {
    await db.close()
  }
}

/** The nodes a replace takes back out of the recycle bin, counted by kind. */
function restoringOf(
  plan: ReadonlyArray<{ kind: string; restore?: boolean }>,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const node of plan) if (node.restore) counts[node.kind] = (counts[node.kind] ?? 0) + 1
  return counts
}

/** Story 477: this site's member groups and members, sealed in a members file. */
export async function membersExport(
  config: CromboloConfig,
  input: MembersExportOptions,
): Promise<MembersExportResult> {
  const { db } = await bootstrapDatabase(config)
  try {
    return await exportMembers(db, config, input)
  } finally {
    await db.close()
  }
}

/** Story 477: a members file checked, and applied unless only checking. */
export async function membersImport(
  config: CromboloConfig,
  input: Omit<MembersImportOptions, 'file'> & { file: string },
): Promise<MembersImportResult> {
  const file = await unpackBundle(input.file, config.siteDir)
  const { db } = await bootstrapDatabase(config)
  try {
    return await importMembers(db, config, { ...input, file })
  } finally {
    await db.close()
  }
}

export type { MembersImportResult }

/** A members run as `members runs` lists it. */
export type PeopleRunRow = Awaited<ReturnType<typeof listMembersRuns>>['items'][number]

/** Story 477: the members files imported here and their reverts, newest first. */
export async function membersRuns(config: CromboloConfig, skip = 0, take = 20) {
  const { db } = await bootstrapDatabase(config)
  try {
    return await listMembersRuns(db, skip, take)
  } finally {
    await db.close()
  }
}

/** Story 477: a members file's import undone. */
export async function membersRevert(
  config: CromboloConfig,
  runId: string,
  options: { by?: string } = {},
) {
  const { db } = await bootstrapDatabase(config)
  try {
    return await revertMembers(db, config, runId, options)
  } finally {
    await db.close()
  }
}

/** Story 479: this site's user groups and users, sealed in a users file. */
export async function usersExport(
  config: CromboloConfig,
  input: UsersExportOptions,
): Promise<UsersExportResult> {
  const { db } = await bootstrapDatabase(config)
  try {
    return await exportUsers(db, config, input)
  } finally {
    await db.close()
  }
}

/** Story 479: a users file checked, and applied unless only checking. */
export async function usersImport(
  config: CromboloConfig,
  input: UsersImportOptions,
): Promise<UsersImportResult> {
  const file = await unpackBundle(input.file, config.siteDir)
  const { db } = await bootstrapDatabase(config)
  try {
    return await importUsers(db, config, { ...input, file })
  } finally {
    await db.close()
  }
}

/** Story 479: the users files imported here and their reverts, newest first. */
export async function usersRuns(config: CromboloConfig, skip = 0, take = 20) {
  const { db } = await bootstrapDatabase(config)
  try {
    return await listUsersRuns(db, skip, take)
  } finally {
    await db.close()
  }
}

/** Story 479: a users file's import undone. */
export async function usersRevert(
  config: CromboloConfig,
  runId: string,
  options: { by?: string } = {},
) {
  const { db } = await bootstrapDatabase(config)
  try {
    return await revertUsers(db, config, runId, options)
  } finally {
    await db.close()
  }
}

export type { UsersImportResult }

export type SiteExportInput = SiteExportOptions

/**
 * Writes the whole site to one file (story 104), streaming its media from the
 * store. Unlike `contentExport` this writes: a site's media does not fit in a
 * returned value.
 */
export async function siteExport(
  config: CromboloConfig,
  input: SiteExportInput,
): Promise<SiteExportResult> {
  await useSchemaStore(config)
  const { db } = await bootstrapDatabase(config)
  try {
    return await exportSite(db, config, input)
  } catch (error) {
    if (error instanceof CommandRefusal) throw error
    if (error instanceof Error && !(error instanceof CommandError))
      throw new CommandError(error.message)
    throw error
  } finally {
    await db.close()
  }
}

export interface ContentExportInput {
  /** Who asks, whose start folders the roots keep to; nobody for the command line itself. */
  person?: Principal | undefined
  /** Paths or keys of the subtrees to export. */
  roots: string[]
  only?: boolean
  drafts?: boolean
  withBlobs?: boolean
  withBlueprints?: boolean
  /** Property values and media files: left out (the default), sealed, or in the open. */
  content?: 'omitted' | 'sealed' | 'open'
  /** Seals the content; needed when it travels sealed. */
  passphrase?: string
  /**
   * The private package the export is written as. The name defaults to one
   * derived from the bundle's id, the version to `1.0.0`.
   */
  package?: { name?: string; version?: string }
}

export interface ContentExportResult {
  bundleId: string
  /** The package the files make up. */
  package: { name: string; version: string }
  snapshot: string
  counts: Record<string, number>
  expected: { key: string; name: string; why: string }[]
  /** The package's files — `package.json`, and `bundle.json` with what it carries — for the caller to place. */
  files: { path: string; bytes?: Uint8Array; text?: string }[]
  blobs: { carried: number; bytes: number; missing: string[]; notCarried: number }
  content: 'omitted' | 'sealed' | 'open'
}

/**
 * Writes nothing: returns the export as a private package's files, for the
 * caller to place. An environment's export is a bundle like any other, but one
 * applied from its directory and never published or depended on.
 */
export async function contentExport(
  config: CromboloConfig,
  input: ContentExportInput,
): Promise<ContentExportResult> {
  if (input.roots.length === 0) throw new CommandError('An export needs at least one root.')
  const requested = input.package?.name
  if (requested !== undefined && !isPackageName(requested))
    throw new CommandError(`"${requested}" is not a package name npm accepts.`)
  const content = input.content ?? 'omitted'
  if (content === 'sealed' && !input.passphrase)
    throw new CommandError('An encrypted export needs a passphrase.')
  if (input.withBlobs && content === 'omitted')
    throw new CommandError('Media files are content: --with-media goes with --include-content.')
  const { db } = await bootstrapDatabase(config)
  try {
    // A path is resolved against the tree it is exported from, and the key is
    // what lands in the bundle, so the artifact is identity-stable either way.
    const roots: NodeRow[] = []
    for (const ref of input.roots) {
      const resolved = await resolveWithin(db, input.person, CONTENT_OBJECT_TYPES, ref)
      if (!resolved.ok) throw new CommandError(describeRefFailure(ref, resolved))
      roots.push(resolved.node)
    }
    const { set, blobKeys } = await exportBundle(db, {
      roots,
      asGiven: input.roots,
      descendants: !input.only,
      snapshot: input.drafts ? 'drafts' : 'published',
      blueprints: input.withBlueprints ?? false,
      withBlobs: input.withBlobs ?? false,
      siteName: config.siteName,
      nodeId: config.nodeId,
    })
    // The bytes are read here rather than in the exporter: where media lives is
    // the store's business, and `@crombolo/transfer` knows nothing about it.
    let carried = new Map<string, Uint8Array>()
    let missing: string[] = []
    if (input.withBlobs && blobKeys.length > 0) {
      const read = await readBlobs(await mediaStoreFor(config), blobKeys)
      carried = read.bytes
      missing = read.missing
    }
    const pkg = {
      name: requested ?? packageNameFor(`export-${set.manifest.id}`),
      version: input.package?.version ?? '1.0.0',
    }
    return {
      bundleId: set.manifest.id,
      package: pkg,
      snapshot: set.manifest.snapshot,
      counts: { ...set.manifest.counts },
      expected: set.manifest.dependencies.expected.map((e) => ({
        key: e.key,
        name: e.name,
        why: e.why,
      })),
      // Signed with this site's key (story 316).
      files: await signedWithSiteKey(
        db,
        config,
        writeBundlePackage(
          writeBundle(set, carried, [], {
            content,
            seal: input.passphrase && content === 'sealed' ? newSeal(input.passphrase) : undefined,
            bundleType: 'site',
          }),
          {
            ...pkg,
            id: bundleIdFor(pkg.name.replace(/^@[^/]+\//, '')),
            label: `Content from ${config.siteName}`,
            private: true,
            peerRange: bundlePeerRange(VERSION),
            bundleType: 'site',
          },
        ),
      ),
      blobs: {
        carried: carried.size,
        bytes: [...carried.values()].reduce((total, file) => total + file.length, 0),
        missing,
        notCarried: input.withBlobs || content === 'omitted' ? 0 : blobKeys.length,
      },
      content,
    }
  } finally {
    await db.close()
  }
}

/** The site's and the wired bundles' chains, checked as boot checks them, or a refusal naming every problem. */
function chainsFor(config: CromboloConfig): TablesChain[] {
  try {
    return tablesChainsFor(config)
  } catch (error) {
    if (error instanceof BundleConfigurationError)
      throw new CommandError(
        "The site's tables or the configured bundles cannot be used.",
        error.problems,
      )
    throw error
  }
}

const flat = (sql: string) => sql.replace(/\s+/g, ' ').trim()

async function upgradeContext(config: CromboloConfig, set: Record<string, unknown>) {
  const chains = chainsFor(config)
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  const node = { nodeId: config.nodeId, revision: config.schemaRevision }
  const loaded = () =>
    loadSchemaDirectory(config.schemaDir, {
      componentsDir: config.componentsDir,
    })
  const syncNode = () => ({ ...node, version: loaded().set.version })
  const checkOptions = async () => ({
    ...syncOptionsFor(config),
    set,
    migrations: await loadValueMigrations(config.schemaDir),
    backOfficePath: config.backOfficePath,
  })
  return { db, node, loaded, syncNode, checkOptions, chains }
}

export interface PlannedStepResult {
  name: string
  kind: string
  release: string | null
  statements: string[]
  unplannable: string | null
}

export interface UpgradePlanResult {
  steps: PlannedStepResult[]
  /** Each wired bundle that owns tables, with the steps it would run after core's. */
  bundles: { id: string; name: string; steps: PlannedStepResult[] }[]
  site: { checked: boolean; action: string | null; classification: string | null }
  /** The drafts in Main it would move (story 1121), and the times (story 1122). */
  drafts: MainAhead
}

const plannedStep = (step: PlannedStep): PlannedStepResult => ({
  name: step.name,
  kind: step.kind,
  release: step.release ?? null,
  statements: (step.statements ?? []).map(flat),
  unplannable: step.unplannable ?? null,
})

/** The DDL every pending framework step would run, and what the site's schema would do. Writes nothing. */
export async function upgradePlan(config: CromboloConfig): Promise<UpgradePlanResult> {
  const { db, node, chains } = await upgradeContext(config, {})
  try {
    const steps = await planUpgrade(db, cromboloPlan)
    const bundles = await planTablesUpgrades(db, chains)
    const check = await checkSchemaDirectory(db, config, node)
    return {
      steps: steps.map(plannedStep),
      bundles: bundles.map((bundle) => ({
        id: bundle.id,
        name: bundle.name,
        steps: bundle.steps.map(plannedStep),
      })),
      site: {
        checked: check.siteChecked,
        action: check.siteChecked ? check.sync.action : null,
        classification: check.siteChecked ? check.classification : null,
      },
      drafts: await draftsMoving(db),
    }
  } finally {
    await db.close()
  }
}

/** Story 1121: what the upgrade moves out of Main. Before the first migration there is nothing to read. */
const draftsMoving = (db: Db): Promise<MainAhead> =>
  draftsToMove(db).catch(() => ({ drafts: 0, workspaces: 0, scheduled: 0, timesOff: [] }))

/** The pre-upgrade report. Its findings go to the Upgrades and imports dashboard once the site is checkable. */
export async function upgradeCheck(
  config: CromboloConfig,
  input: { set?: Record<string, unknown> } = {},
) {
  const { db, node, chains } = await upgradeContext(config, input.set ?? {})
  try {
    const report = await checkSchemaDirectory(db, config, node, {
      set: input.set ?? {},
      loaded: loadWithFormsBefore(config),
    })
    if (report.siteChecked) await writeReport(db, report.findings, { source: 'upgrade' })
    const bundles = await pendingTablesSteps(db, chains)
    // Story 687: workflows off, nothing of them is listed.
    const workflowsOn = config.workflows ?? (await readWorkflowsSwitch(db)).on
    // Story 692: whatever the switch says, since the upgrade stops on each.
    const perPageRequests = await pageRequestsOpen(db).catch(() => [])
    return {
      deprecated: await deprecatedPermissionsHeld(db),
      groupsLosing: await groupsLosingIn(db),
      ciWithoutGroup: await ciRulesWithoutGroup(db),
      workflowsOn,
      perPageRequests,
      workflowChanges: workflowsOn ? await workflowChangesInWorkspaces(db) : [],
      nowLive: await workspacesNowLive(db).catch(() => []),
      drafts: await draftsMoving(db),
      webhookEvents: await webhooksOfEventsBefore(db).catch(() => []),
      webhookChanges: await webhookChangesInWorkspaces(db),
      webhookFiles: webhookFilesLeft(config.schemaDir),
      // Before the first migration there is nothing to read.
      sameNames: await pagesOfOneName(db).catch(() => []),
      filesLeft: await filesOfNoWorkspace(db).catch(() => []),
      unopened: await unopenedHere(db, config),
      recycleBin: await binGoing(db, config.recycleBinDays).catch(() => null),
      bundles: bundles.map((bundle) => ({
        id: bundle.id,
        name: bundle.name,
        pending: bundle.pending.map((step) => ({ name: step.name, kind: step.kind ?? 'expand' })),
      })),
      siteChecked: report.siteChecked,
      classification: report.classification,
      findings: report.findings,
      outstanding: report.outstanding,
      blocking: perPageRequests.length > 0 || report.outstanding.some(stopsChange),
    }
  } finally {
    await db.close()
  }
}

/** Story 1152: what the recycle bin holds, which goes by itself once this release has started. */
async function binGoing(
  db: Db,
  days: number,
): Promise<{ items: number; changed: number; from: string } | null> {
  if (days === 0 || (await binExpiresFrom(db))) return null
  const tops = await topsInBin(db)
  if (tops.length === 0) return null
  return {
    items: tops.length,
    changed: await changedInBinSince(db, tops),
    from: goesFromBin(undefined, new Date(), days).toISOString(),
  }
}

/** Story 854: each group the pending upgrade takes something from; none once it has run. */
async function groupsLosingIn(db: Db): Promise<GroupLosing[]> {
  const pending = (await pendingMigrations(db, cromboloPlan)).map((step) => step.name)
  // Before the first migration there is nothing to read.
  return losesAreas(pending) ? groupsLosing(db).catch(() => []) : []
}

/**
 * Story 650: each group naming a permission nothing checks any more, with the release it
 * goes in. None where the groups cannot be read yet, before the first migration.
 */
async function deprecatedPermissionsHeld(
  db: Db,
): Promise<Array<{ group: string; permission: string; goesIn: string }>> {
  const groups = await new UserGroupRepository(db).all().catch(() => [])
  return groups.flatMap((group) =>
    group.permissions.flatMap((verb) => {
      const goesIn = DEPRECATED_PERMISSIONS.get(verb)
      return goesIn ? [{ group: group.name, permission: permissionName(verb), goesIn }] : []
    }),
  )
}

/**
 * Story 655: each live CI rule that may apply changes and acts as no group. Applying asks
 * what merging asks, so its deploys are refused until it is given one. None before the
 * rules can be read.
 */
export async function ciRulesWithoutGroup(
  db: Db,
): Promise<Array<{ name: string; repository: string }>> {
  const rules = await new RemoteTrustRepository(db).all().catch(() => [])
  return rules
    .filter(
      (rule) =>
        !rule.disabled &&
        rule.permissions.includes(RemotePermissions.ApplyChanges) &&
        rule.groups.length === 0,
    )
    .map((rule) => ({ name: rule.name, repository: rule.repository }))
}

/** Back up, then apply the additive part of an upgrade and every conversion, early. */
export async function upgradeFix(
  config: CromboloConfig,
  input: { set?: Record<string, unknown>; backupTaken?: boolean } = {},
) {
  const backup = await backupBefore(config, { reason: 'fix', backupTaken: input.backupTaken })
  const { db, syncNode, checkOptions, chains } = await upgradeContext(config, input.set ?? {})
  try {
    const losing = await groupsLosingIn(db)
    await installDatabase(db, config, chains)
    const waits = await definitionsNotReady(db, config)
    if (waits) throw new CommandError(waits)
    const overtaken = definitionsOvertaken(config)
    const definitions = loadWithFormsBefore(config)
    await reached('sync:read')
    const fix = await runFix(db, definitions, syncNode(), {
      ...(await checkOptions()),
      overtaken,
      by: config.nodeId,
    })
    if (fix.sync.overtaken)
      throw new CommandError(
        `The schema was not applied: ${fix.sync.reason}. Try again in a moment.`,
      )
    return {
      backup,
      sync: { action: fix.sync.action, deferred: fix.sync.deferred },
      applied: fix.applied,
      skipped: fix.skipped,
      classification: fix.check.classification,
      findings: fix.check.findings,
      outstanding: fix.check.outstanding,
      groupsLosing: losing,
    }
  } finally {
    await closeTables(chains)
    await db.close()
  }
}

/** Story 636: the servers on an older release the upgrade found, and what became of each. */
export type UpgradeOlderServers = { older: OlderServer[]; breaking: string[] }

export type UpgradeRunResult = UpgradeOlderServers &
  (
    | {
        action: 'refused'
        backup: BackupResult
        reasons: { kind: string; code?: string; message: string; link: string | null }[]
        /** What had run by then, and stays (story 1068). */
        frameworkApplied: string[]
        bundlesApplied: { id: string; applied: string[] }[]
      }
    | { action: 'nothing'; backup: BackupResult; drafts: SettledMain }
    | {
        action: 'upgraded'
        backup: BackupResult
        frameworkApplied: string[]
        /** Each bundle's steps that ran, after core's. */
        bundlesApplied: { id: string; applied: string[] }[]
        /** Block properties whose minimum no longer stops them being published empty (story 630). */
        blockMinimums: string[]
        /** Each group the upgrade took something from (story 854). */
        groupsLosing: GroupLosing[]
        /** Each finding it was forced over (story 1062). */
        forcedOver: string[]
        /** The drafts moved out of Main (story 1121). */
        drafts: SettledMain
        schema: { action: string; version: string | null; revision: string | null } | null
      }
  )

/** What the forms of before a site's files or its database still hold, each as why no upgrade is made. */
async function formsInTheWay(config: CromboloConfig): Promise<string[]> {
  // Read apart, so that no database is made of a file that is not there.
  const db = await connect({
    dialect: config.dialect,
    file: existsSync(config.sqliteFile) ? config.sqliteFile : ':memory:',
  })
  const [held, workspaces] = await Promise.all([
    readFormsBefore(db, pagesFormsGoTo(config)),
    formsMisnamedInWorkspaces(db),
  ]).finally(() => db.close())
  const plan = planForms(config, held)
  const misnamed = formsMisnamed(config)
  const files = formsBeforeParts(plan.found)
  return [
    ...plan.stops.map(({ message }) => message),
    ...(files.length > 0
      ? [`${files.join(', ')} would stop the site from starting: run \`${CONVERT_FORMS}\` first`]
      : []),
    ...workspaces.map(formNamesStopSays),
    ...(misnamed.length > 0
      ? [
          `${misnamed.join(', ')} would stop the site from starting, as Crombolo uses that name itself: run \`${CONVERT_FORMS}\` first`,
        ]
      : []),
    ...((routesBefore(config)?.length ?? 0) > 0
      ? [
          `The routes in crombolo.config.ts would stop the site from starting: run \`${MOVE_ROUTES}\` first`,
        ]
      : []),
  ]
}

/** What converting a site's forms would do (story 751). */
export async function formsPlan(config: CromboloConfig): Promise<FormsPlan> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    const held = await readFormsBefore(db, pagesFormsGoTo(config))
    return planForms(config, held, await offersForForms(config))
  } finally {
    await db.close()
  }
}

/** What renaming the forms with a name no form may have would do (story 780). */
export async function formNamesPlan(config: CromboloConfig): Promise<FormNamesPlan> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    return planFormNames(config, await formsMisnamedInWorkspaces(db))
  } finally {
    await db.close()
  }
}

/** Story 1285: the types with no file; none to read before the first migration. */
export async function typesWithNoFilePlan(config: CromboloConfig): Promise<TypesGivenFiles> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    return await typesGivenFiles(db, config).catch(() => ({ types: [], edits: [] }))
  } finally {
    await db.close()
  }
}

/** Runs what Ctrl-C, or being told to end, stops rather than kills. */
async function untilStopped<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController()
  const stopped = () => stop.abort()
  const signals = ['SIGINT', 'SIGTERM'] as const
  for (const signal of signals) process.once(signal, stopped)
  try {
    return await run(stop.signal)
  } catch (error) {
    throw error instanceof UpgradeStoppedError ? new CommandError(error.message) : error
  } finally {
    for (const signal of signals) process.off(signal, stopped)
  }
}

/** Re-check, back up, apply framework steps, cut over, ledger. */
export async function upgradeRun(
  config: CromboloConfig,
  input: {
    force?: string
    forceRetireTypes?: boolean
    set?: Record<string, unknown>
    backupTaken?: boolean
  } = {},
): Promise<UpgradeRunResult> {
  // Stories 751 and 765: what a form of before still holds is settled first, whatever is forced.
  const forms = await formsInTheWay(config)
  if (forms.length > 0)
    return {
      older: [],
      breaking: [],
      action: 'refused',
      backup: { kind: 'none' },
      frameworkApplied: [],
      bundlesApplied: [],
      reasons: forms.map((message) => ({ kind: 'blocking', message, link: null })),
    }
  const backup = await backupBefore(config, { reason: 'upgrade', backupTaken: input.backupTaken })
  const { db, loaded, syncNode, checkOptions, chains } = await upgradeContext(
    config,
    input.set ?? {},
  )
  let servers: OlderServer[] = []
  let steps: string[] = []
  let finished = false
  const ledger = await latestLedgerId(db)
  const over = keepAnnounced(db)
  try {
    // Read before anything runs: `installDatabase` applies core's steps and then
    // each bundle's, so this is what the upgrade itself applied.
    const coreSteps = await pendingMigrations(db, cromboloPlan)
    const corePending = coreSteps.map((step) => step.name)
    const bundlesPending = await pendingTablesSteps(db, chains)
    // Story 636: servers on an older release step aside before a step they cannot follow.
    const breaking = breakingSteps([...coreSteps, ...bundlesPending.flatMap((b) => b.pending)])
    // A database from before servers recorded their release has none to name.
    const named = !corePending.includes(diagnosticsMigration.name)
    servers = !named
      ? []
      : breaking.length > 0
        ? await untilStopped((signal) =>
            stepAsideFirst(db, breaking, config.nodeId, {
              pollMs: config.development ? 2_000 : 5_000,
              signal,
            }),
          )
        : await olderServers(db)
    const seen = { older: servers, breaking }
    steps = breaking
    const losing = await groupsLosingIn(db)
    await installDatabase(db, config, chains)
    const minimums = corePending.includes(dataTypeSettingsMigration.name)
      ? (await blockMinimums(db)).map(blockMinimumMessage)
      : []
    const bundlesApplied = bundlesPending
      .filter((bundle) => bundle.pending.length > 0)
      .map((bundle) => ({ id: bundle.id, applied: bundle.pending.map((step) => step.name) }))
    const waits = await definitionsNotReady(db, config)
    if (waits)
      return {
        ...seen,
        action: 'refused',
        backup,
        frameworkApplied: corePending,
        bundlesApplied,
        reasons: [{ kind: 'blocking', message: waits, link: null }],
      }
    const overtaken = definitionsOvertaken(config)
    const definitions = loaded()
    await reached('sync:read')
    const result = await runUpgrade(db, definitions, syncNode(), {
      ...(await checkOptions()),
      overtaken,
      by: config.nodeId,
      policy: config.upgradePolicy,
      force: input.force,
      forceRetireTypes: input.forceRetireTypes,
    })
    finished = result.action !== 'refused'
    const frameworkApplied = [...corePending, ...result.frameworkApplied]
    if (result.action === 'refused')
      return {
        ...seen,
        action: 'refused',
        backup,
        frameworkApplied,
        bundlesApplied,
        reasons: result.reasons.map((f) => ({
          kind: f.kind,
          code: f.code,
          message: f.message,
          link: f.link,
        })),
      }
    const drafts = await settleMain(db, { config })
    if (result.action === 'nothing' && frameworkApplied.length === 0 && bundlesApplied.length === 0)
      return { ...seen, action: 'nothing', backup, drafts }
    return {
      ...seen,
      action: 'upgraded',
      backup,
      frameworkApplied,
      bundlesApplied,
      blockMinimums: minimums,
      groupsLosing: losing,
      forcedOver: (result.over ?? []).map((finding) => finding.message),
      drafts,
      schema: result.sync
        ? {
            action: result.sync.action,
            version: result.sync.state?.version ?? null,
            revision: result.sync.state?.revision ?? null,
          }
        : null,
    }
  } finally {
    over()
    await afterUpgrade(db, { finished, steps, ledger }).catch(() => {})
    await closeTables(chains)
    await db.close()
  }
}

export interface MediaAddInput {
  /** Where the file already is, in this environment's own media store. */
  key: string
  /** What the item is called. Defaults to the file name in `key`. */
  name?: string
  /** The folder to put it in, by node key. The media root when absent. */
  parent?: string
}

export interface MediaAddResult {
  /** The new media item's node key. */
  key: string
  name: string
  /** The media type it was created as, chosen from the file's extension. */
  mediaType: string
}

/**
 * Registers a file that is already in the store as a media item, so it appears
 * in the Media section and can be used in content.
 *
 * For a host offering an upload without opening the backoffice. The caller puts
 * the bytes in the store — a presigned upload, typically — and names the key
 * here, so a large file never travels through whatever asked for this. The
 * media type is chosen from the extension the same way the backoffice chooses
 * it, and the file is placed by the CMS in its own layout rather than by the
 * caller, which is what keeps the store free of files nothing knows about.
 */
export async function mediaAdd(
  config: CromboloConfig,
  input: MediaAddInput,
): Promise<MediaAddResult> {
  const name = (input.name ?? input.key.split('/').at(-1) ?? '').trim()
  if (!name) throw new CommandError('A media item needs a name.')

  const store = await mediaStoreFor(config)
  const found = await store.get(input.key)
  if (!found) throw new CommandError(`There is nothing at '${input.key}' in the store.`)

  const files = new MediaFileStore(store)
  const { db } = await bootstrapDatabase(config)
  // The schema the site is actually on. Without it the port falls back to the
  // baseline state and the write gate refuses every write, because a server at
  // an older schema than its database must not write to it.
  const schema = await bootSchema(db, { ...config, syncSchemaAtBoot: false }, { listed: false })
  const repository = {
    nodeState: schema.nodeState,
    nodeId: schema.nodeId,
    valueIntake: createFileIntake(db, files),
  }
  const port = createMediaPort(db, repository)
  const media = createMediaOperations({
    db,
    repository,
    events: createMediaEventSink({}),
    files,
  })

  // The same choice the backoffice makes: a type whose file property allows
  // this extension, falling back to one that allows anything at all.
  const extension = name.includes('.') ? (name.split('.').at(-1) as string) : ''
  const types = await port.typesForExtension(extension)
  const type = types.find((candidate) => candidate.matched) ?? types[0]
  if (!type)
    throw new CommandError(
      `No media type in this site accepts a '${extension}' file, so it cannot be added.`,
    )

  // Through the temporary-file path, so the CMS places the file and records the
  // value exactly as it would for an upload made in the backoffice.
  const temporaryId = crypto.randomUUID()
  // A fresh Uint8Array from the store, handed over as a blob part. `bytes()` is
  // typed over ArrayBufferLike, which a File constructor will not take.
  const bytes = await found.bytes()
  await files.saveTemporary(
    temporaryId,
    new File([new Blob([bytes as BlobPart], { type: found.contentType })], name),
  )

  // The platform acting as itself: it carries out what its host already decided,
  // so no permission or placement rule applies.
  const created = await media.create(systemActor('operations', { source: 'cli' }), {
    key: crypto.randomUUID(),
    contentTypeKey: type.key,
    parentKey: input.parent ?? null,
    values: [
      {
        alias: 'umbracoFile',
        culture: null,
        segment: null,
        value: { temporaryFileId: temporaryId },
      },
    ],
    variants: [{ culture: null, segment: null, name }],
  })
  if (!created.ok) {
    // Nothing was registered, so the staged copy is litter.
    await files.deleteTemporary(temporaryId)
    throw new CommandError(
      `The media item could not be created: ${created.reason}.`,
      (created.errors ?? []).map((error) => `${error.alias}: ${error.messages.join('; ')}`),
    )
  }
  return { key: created.key, name, mediaType: type.name }
}

/** Takes the backup a write would take first, into the backups folder; `CROMBOLO_PG_DUMP` on Postgres when set. */
export async function backup(
  config: CromboloConfig,
  input: { reason?: string; note?: string; keep?: number; backupTaken?: boolean } = {},
): Promise<BackupResult> {
  return backupBefore(config, {
    reason: input.reason ?? 'backup',
    note: input.note ?? input.reason,
    keep: input.keep,
    backupTaken: input.backupTaken,
  })
}

export interface CommandAudit {
  category: AuditCategory
  action: string
  /** The command as typed, without its arguments, which can hold a password. */
  command: string
  entityType?: string
  entityKey?: string
  /** The person signed in to the site, who ran it (story 350). */
  by?: { key: string; name: string }
}

/** Who runs a command: `CROMBOLO_ACTOR` when a pipeline names who it runs for, else the account. */
export function commandActorName(): string {
  const named = setting('CROMBOLO_ACTOR')
  if (named) return named
  try {
    return userInfo().username
  } catch {
    return 'The command line'
  }
}

/**
 * Records a command that changed this environment, in the audit log, as the
 * person signed in, or else the account that ran it — `CROMBOLO_ACTOR` when a
 * pipeline names who it runs for. Never fails the command: what it records has
 * already happened.
 */
export async function recordCommand(config: CromboloConfig, entry: CommandAudit): Promise<void> {
  try {
    await withDatabase(config, (db) =>
      recordAudit(db, {
        category: entry.category,
        action: entry.action,
        source: 'cli',
        ...(entry.by ? { userKey: entry.by.key } : {}),
        userName: entry.by?.name ?? commandActorName(),
        entityType: entry.entityType ?? null,
        entityKey: entry.entityKey ?? null,
        detail: entry.command,
      }),
    )
  } catch {
    // No database to write to, or one without the log yet: the command still happened.
  }
}

async function withDatabase<T>(config: CromboloConfig, use: (db: Db) => Promise<T>): Promise<T> {
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    return await use(db)
  } finally {
    await db.close()
  }
}

/** Refuses every editor's save, on every node, until resumed; readers are unaffected. */
export function pauseEditing(
  config: CromboloConfig,
  input: { reason?: string; by?: string; until?: Date | null } = {},
): Promise<WritesPaused> {
  return withDatabase(config, (db) =>
    pauseWrites(db, {
      reason: input.reason ?? '',
      by: input.by ?? config.nodeId,
      until: input.until ?? null,
    }),
  )
}

/**
 * Story 409: a pause's length as people write it, `90s`, `10m`, `1h` or `1h30m`, in
 * milliseconds; undefined for one that cannot be read. Pure.
 */
export function parseDuration(text: string): number | undefined {
  const trimmed = text.trim().toLowerCase()
  if (!/^(\d+(\.\d+)?[smhd])+$/.test(trimmed)) return undefined
  const unit: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }
  let total = 0
  for (const [, amount, , u] of trimmed.matchAll(/(\d+(\.\d+)?)([smhd])/g))
    total += Number(amount) * (unit[u as string] as number)
  return total >= 1000 ? total : undefined
}

export function resumeEditing(config: CromboloConfig): Promise<void> {
  return withDatabase(config, resumeWrites)
}

/** Whether editing is paused, by whom and why; undefined when it is not. */
export function editingPaused(config: CromboloConfig): Promise<WritesPaused | undefined> {
  return withDatabase(config, readWritesPaused)
}

export interface BundlePurgePlan {
  id: string
  /** The tables that would be dropped, as the database names them. */
  tables: string[]
}

/** Refuses a purge of a bundle the site still wires: its code would recreate what was dropped. */
function refuseWired(config: CromboloConfig, id: string): void {
  if (config.bundles.some((bundle) => bundle.id === id))
    throw new CommandError(
      `The bundle "${id}" is still wired in crombolo.config.ts. Take it out of \`bundles\` and deploy that first.`,
    )
}

/** Read-only: what purging a bundle would drop. */
export async function bundlePurgePlan(
  config: CromboloConfig,
  id: string,
): Promise<BundlePurgePlan> {
  refuseWired(config, id)
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    const place = await recordedOwner(db, config, id)
    return { id, tables: place ? await ownerTablesIn(db, place) : [] }
  } finally {
    await db.close()
  }
}

/**
 * Backs up, then drops the bundle's schema and role, or deletes its file, and
 * forgets its state, ledgered as a `purge` against the bundle.
 */
export async function bundlePurge(
  config: CromboloConfig,
  id: string,
  input: { backupTaken?: boolean } = {},
): Promise<{ backup: BackupResult; dropped: string[]; roleLeft?: string }> {
  refuseWired(config, id)
  const backup = await backupBefore(config, { reason: 'purge', backupTaken: input.backupTaken })
  const db = await connect({ dialect: config.dialect, file: config.sqliteFile })
  try {
    const place = await recordedOwner(db, config, id)
    if (!place) return { backup, dropped: [] }
    const purged = await purgeOwnerTables(db, place, {
      by: config.nodeId,
      stateKey: tablesStateKey(id),
    })
    return {
      backup,
      dropped: purged.tables,
      ...(purged.roleLeft ? { roleLeft: purged.roleLeft } : {}),
    }
  } finally {
    await db.close()
  }
}
