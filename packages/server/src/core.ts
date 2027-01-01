/**
 * What every node is built on (story 223), whatever it serves: the database and
 * schema, the site's code and bundles, the published cache, the views for
 * e-mail, the document operations, the outbox and the jobs. docs/operations.md,
 * "Running a cluster".
 */

import { join } from 'node:path'
import type { ServerEvent } from '@crombolo/api-management/domain'
import {
  type BundlePackage,
  createBackOfficePaths,
  createExtensionRegistry,
  declaredRoots,
  USER_DELEGATE,
} from '@crombolo/backoffice-host/registry'
import { LIVE_PLACE } from '@crombolo/common'
import { finishDeletingFiles, mediaJobHandlers } from '@crombolo/content'
import {
  boundedCommerce,
  boundedTranslation,
  COMMERCE_EDITORS,
  ObjectTypes,
  Outcome,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  reached,
} from '@crombolo/core'
import {
  addressesToRedirect,
  appendCacheInstruction,
  beforeEditBegins,
  ContentTypeRepository,
  compareStates,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  datingWork,
  ExtensionSettingRepository,
  JobRepository,
  type JobWake,
  notifyJobs,
  OwnerSetupNeededError,
  publishedChanged,
  RedirectRepository,
  readHoldingAnnouncement,
  SITE_OWNER,
  UserGroupRepository,
  type Workspace,
} from '@crombolo/data'
import {
  DEFAULT_MEDIA_CACHE_MEGABYTES,
  DEVELOPMENT_LIMITS,
  deferredTransform,
  enableComponentStack,
  ISLANDS_PATH,
  inScratch,
  islandTransform,
  MARK_MS,
  MEMBER_EXTERNAL_SIGN_IN_PATH,
  MediaCache,
  outsideLines,
  PublishedCache,
  Renderer,
  recordIntercepted,
  setActionFormSigner,
  ViewSnapshots,
} from '@crombolo/render'
import type { SyncReport } from '@crombolo/schema'
import { actionGenerations } from './actions.ts'
import { attributed, recordAudit } from './adapters/audit.ts'
import { createMediaSource, createPublishedContentSource } from './adapters/documents.ts'
import { createBackOfficeWatch } from './back-office-nodes.ts'
import { backOfficeUrl, documentEditUrl } from './back-office-url.ts'
import { BACKOFFICE_EXTERNAL_PATH } from './backoffice-external.ts'
import { createBinExpiry } from './bin-expiry.ts'
import { createBundleApi, extensionPrincipal } from './bundle-api.ts'
import { createBundleFiles, extensionDataDir } from './bundle-files.ts'
import {
  APPROVED_BY_CODE,
  createBundleGrants,
  declaredOrigins,
  declaredPermissions,
  isSchema3,
} from './bundle-grants.ts'
import {
  type BundleMediaFactory,
  createBundleMedia,
  type ResolvedMediaFolder,
  resolveBundleMediaFolders,
} from './bundle-media.ts'
import {
  type BundleFetch,
  bundleSettingsPlace,
  createBundleRedirects,
  createServerBundles,
  type ServerBundle,
  type ServerBundles,
  validateServerBundles,
} from './bundles.ts'
import { CommerceCache, checkCommerceVersion, commerceItemsOf } from './commerce-cache.ts'
import { ShopCustomerSessions } from './commerce-customers.ts'
import { CommerceHandleIndex } from './commerce-handles.ts'
import { CommerceFailureRecorder } from './commerce-health.ts'
import { type CheckoutAddress, siteCarts, siteCommerce } from './commerce-site.ts'
import { type CromboloConfig, contentLocked, VERSION } from './config.ts'
import { createContentDispatcher } from './content-dispatch.ts'
import { createContentEventSink } from './content-events.ts'
import { createContentNotificationRunner, createContentNotifier } from './content-notifications.ts'
import {
  closeTables,
  databaseFor,
  migrateTables,
  openTables,
  pendingTablesSteps,
  siteTablesProblems,
  type TablesChain,
  TablesNotReadyError,
  tablesChains,
} from './custom-tables.ts'
import { attachDatabase, bootstrapDatabase, UpgradePendingError } from './database.ts'
import { workspaceDefinitions } from './definition-tree.ts'
import { createDefinitionsNow } from './definitions-now.ts'
import { deletedMedia } from './deleted-media.ts'
import { createDiagnostics } from './diagnostics.ts'
import { emailReady } from './email.ts'
import { siteEmail } from './email-settings.ts'
import { createEntryDecisions, ENTRY_DECIDED_JOB } from './entry-decisions.ts'
import { EntryWork } from './entry-work.ts'
import { createActivityRecorder, personOf, timed } from './extension-activity.ts'
import { createExtensionComponents } from './extension-components.ts'
import {
  entryCovers,
  extensionEntryProblems,
  readRecordedExtensions,
  settingsOf,
  startExtension,
  startExtensions,
} from './extension-discovery.ts'
import {
  createExtensionFields,
  offeredFields,
  rememberedStores,
  rememberStores,
} from './extension-fields.ts'
import { quiet } from './extension-offers.ts'
import type { ExtensionProcess } from './extension-process.ts'
import { createSettingsTrials, type NotStarted } from './extension-settings-tried.ts'
import { bundlesWithMergeChoices, mergeChoicesIgnored } from './extension-shape.ts'
import { FILLING, fillingHands } from './filling-workspaces.ts'
import { switchOffUntrusted } from './grant-trust.ts'
import { heldSends, type LetGo, queueSends, SENDS_OWNER } from './held-sends.ts'
import {
  createBundleIdentityProviders,
  IdentityProviderOverrides,
} from './identity-provider-overrides.ts'
import { finishImports } from './import-finish.ts'
import { siteInterception } from './intercepted.ts'
import { firstBuildHere, inBuildTurn } from './island-builds.ts'
import { buildIslands, viteIslandsAddress } from './islands.ts'
import { listenForJobs, runsJobs } from './job-wake.ts'
import { createBackgroundJobs } from './jobs.ts'
import { createJournal, ensurePlace, placeOf } from './journal.ts'
import { liveSiteFor } from './live-site.ts'
import { logger } from './logging.ts'
import { afterFilesHands, filesHands, MAIN_FILES, publishHands } from './main-files.ts'
import { mainSettler } from './main-settled.ts'
import { MediaFileStore } from './media-files.ts'
import { mediaStoreFromEnvironment } from './media-store.ts'
import { unknownClaimProperties } from './member-claims.ts'
import { liveGroupsFollowed } from './member-group-names.ts'
import { missingGroupWords } from './member-groups-missing.ts'
import { membersSourceFor } from './members-remote.ts'
import { createNodeOperations } from './node-operations.ts'
import { OutboundRefused, pinnedFetch } from './outbound-address.ts'
import {
  CORE_JOB_OWNER,
  createJobRunner,
  type JobHandler,
  type JobInfo,
  type JobOwner,
  siteJobHandlers,
  siteJobProblems,
} from './owner-jobs.ts'
import { createPersonPictures } from './person-pictures.ts'
import { removeUnsavedMedia } from './placed-media.ts'
import { endPrepared } from './prepared-files.ts'
import { publicBytesFor } from './public-bytes.ts'
import { ensureDatabaseId, recoverPublishes } from './publish-journal.ts'
import { restartReason } from './published-code.ts'
import { createRedirectTracker, finishRedirects } from './redirects.ts'
import { withRemoteMedia } from './remote-media.ts'
import { markRestartPending } from './restart-pending.ts'
import { keepRestoresOff, restoreNoted } from './restoring.ts'
import { finishReverts } from './revert-import.ts'
import { lockGate } from './route-table.ts'
import { bootSchema, CacheInstructionPoller, type CachePollerOptions } from './schema.ts'
import { createSchemaFollower } from './schema-follow.ts'
import { useSchemaStore } from './schema-store.ts'
import { createScratch, SCRATCH_JOB_PREFIX, SCRATCH_JOB_WORDS } from './scratch.ts'
import { scratchPorts } from './scratch-own.ts'
import { temporaryIn, temporaryRefusal } from './scratch-refusals.ts'
import { usableSecretKey } from './secrets.ts'
import type { SettingsScope } from './settings-edits.ts'
import { settingsWith } from './settings-files.ts'
import { formSigningSecret } from './signing.ts'
import { siteBackOfficeProblems } from './site-backoffice.ts'
import {
  apiUserPrincipal,
  createSiteContent,
  userPrincipalByKey,
  workspaceInScope,
} from './site-content.ts'
import { createSiteEntries } from './site-entries.ts'
import { SITE_EVENT_JOB, siteEventJob, siteEventProblems } from './site-events.ts'
import { recordTableRows } from './site-files.ts'
import { formTransform, signActionForm, siteFormsReader } from './site-forms.ts'
import { createSiteMembers, unknownMemberGroups } from './site-members.ts'
import { createRemoteSiteMembers } from './site-members-remote.ts'
import { createSiteMemory, type MemoryHooks, type SiteMemory } from './site-memory.ts'
import {
  chainProblems,
  createSiteMiddleware,
  middlewareGenerations,
  servesMiddleware,
} from './site-middleware.ts'
import { installPackages, packagesSaid } from './site-packages.ts'
import { createSiteQueries, queryProblems } from './site-queries.ts'
import { bundleSiteRoutes, routeGenerations, routesBeside, servesRoutes } from './site-routes.ts'
import { removeOldSearches } from './site-searches.ts'
import { createSendsPort, sendsOwner } from './site-sends.ts'
import { createSiteServices } from './site-services.ts'
import { finishPuttingLive } from './staged-media.ts'
import { useTableOwners } from './table-rows-files.ts'
import { recordCacheLookup, startTelemetry, tracedDb, tracedEmail } from './telemetry.ts'
import { MOST_CUT_OFF, TRANSLATION_SERVICE_JOB } from './translation.ts'
import { redirectAfterUrlChange, type UrlChangeContext } from './url-settings.ts'
import { assertViewRuntime } from './view-runtime.ts'
import { watchedPost } from './watched-post.ts'
import { bundleEventProblems, createWebhookService } from './webhooks.ts'
import { tellApprovers } from './without-approval.ts'
import { createWorkerWatch } from './worker-watch.ts'
import { servingWorkspace } from './workspace-site-scope.ts'
import { CONTENT_LOCKED, editedAtDetail, lockedRefusal } from './workspaces.ts'

/** What only the serving half of a node supplies; a worker leaves each out. */
export interface CoreHooks {
  /** Opens the database in place of connecting to the configured one. */
  openDatabase?: () => Promise<Db>
  /**
   * Test only, until story 1123: whether Main is written directly now, as before story 1119.
   * Nothing a site sets gives it.
   */
  mainWritten?: () => boolean
  /** Whether a site may be running in this folder, whose views are left where they are. */
  besideSite?: boolean
  /** A command that shows no page: broken actions, routes or middleware don't stop it (story 1283). */
  showsNothing?: boolean
  /** Story 544: where a settings request works, for an extension's redirects. */
  settingsScope?: () => SettingsScope
  /** A site's stylesheets and scripts, or its `public/` folder, changed elsewhere (story 285). */
  onSiteFiles?: (change: 'assets' | 'public') => void
  /** The published cache was dropped: a server drops its drafts and reloads open pages. */
  onCacheInvalidate?: () => void
  /** A newer views generation replaced the one in use. */
  onViewsSwap?: () => void
  /** The stylesheet every page links (story 452), at its hashed address now. */
  pageStylesheet?: () => string | undefined
  /** Whether a views generation builds its islands' browser code; e-mails need none. */
  buildIslands: boolean
  /** What an open back office hears of a change. */
  announce?: (event: ServerEvent) => void
  /** Told about each document a job changed, for the server event hub. */
  onDocumentChanged?: (key: string) => void
  /** A protected media file, for a bundle uploading as a member (story 198). */
  streamMemberFile?: (src: string, search: URLSearchParams) => Promise<Response>
  /** The site's name as its settings give it, for the e-mails a form sends. */
  siteName?: () => Promise<string>
  /** What waits on people changed, on any node (story 595). */
  onInboxChanged?: () => void
  /** A release, or what is scheduled, changed, on any node (story 791). */
  onReleasesChanged?: () => void
  /** The search and sharing settings changed, on any node (story 892). */
  onSearchSettingsChanged?: () => void
  /** Someone's picture changed, on any node (story 868). */
  onPictureChanged?: (person: string) => void
  /** Something went live or came down, on any node (story 829). */
  onPublished?: () => void
  /** Story 636: this server steps aside for an upgrade its release cannot follow, or stops doing so. */
  holding?: CachePollerOptions['holding']
  /** An extension was started, stopped or unmounted on this node while it runs (story 346). */
  onExtensionsChanged?: () => void
  /** A job the site's host carries out moved, on another server (story 824). */
  onExtensionJobs?: () => void
  /** How many changes this server makes, publishes or undoes with no request open (story 1257). */
  changesInHand?: () => number
  /** Story 699: how the site leaves for its supervisor to start it again, and what a test gives. */
  memory?: MemoryHooks
}

/** A site route as the server's route table holds it. */
type DeclaredRoute = ReturnType<ServerBundles['siteRoutes']>[number]

/** Where the server's route table takes an extension's site routes while it runs (story 346). */
export interface LiveRouteTable {
  /** Why these routes cannot be added beside those there now; nothing when they can. */
  problems(entries: readonly DeclaredRoute[]): string[]
  add(entries: readonly DeclaredRoute[]): string[]
  remove(owner: string): void
}

/** Whether an extension runs on this node, or why it could not start (story 346). */
export interface ExtensionRunning {
  running: boolean
  reason?: string
  /** It runs, and a change to it waits for the site's restart (story 825). */
  restart?: boolean
}

/**
 * What every node is built on (story 223): the database and the schema, the
 * site's code and its bundles, the published cache, the views for e-mail, the
 * document operations, the outbox and the jobs. `createServer` adds the back
 * office, the APIs and the site; `createWorker` adds `/health`.
 */
export async function createCore(config: CromboloConfig, hooks: CoreHooks) {
  // Stories 952 and 1136: started on half of one site and half of another, it would write to both.
  const kept = await keepRestoresOff(config)
  if ('refused' in kept) throw new Error(kept.refused)
  try {
    return await startCore(config, hooks)
  } finally {
    // It is in the list of servers by now, which a restore reads.
    await kept.release()
  }
}

async function startCore(config: CromboloConfig, hooks: CoreHooks) {
  const log = logger('server')
  const schemaLog = logger('schema')
  const renderLog = logger('render')
  const bundleLog = (id: string) => {
    const named = logger('bundle', id)
    return {
      info: (message: string, properties?: Record<string, unknown>) =>
        named.info(message, properties),
      warn: (message: string, properties?: Record<string, unknown>) =>
        named.warn(message, properties),
      error: (message: string, properties?: Record<string, unknown>) =>
        named.error(message, properties),
    }
  }
  const diagnostics = createDiagnostics({
    ...config.diagnostics,
    countRequests: config.memory.limitMb !== undefined,
  })
  // Extensions are the site's own npm dependencies (`docs/bundles.md`).
  // Uncached in development so an author editing one sees a reload pick it up.
  const extensions = createExtensionRegistry(config.siteDir, { cache: !config.development })
  const paths = createBackOfficePaths({ backOfficePath: config.backOfficePath })
  // Two questions, not one: what this process answers, and what it is
  // responsible for converging at boot. `all` and `api` are both owners; a
  // `worker` runs jobs but, like `web`, converges and migrates nothing.
  const owns = config.role === 'all' || config.role === 'api'
  // Bundles are checked before the database is touched, because a bundle that
  // owns tables is migrated at boot, and a bad declaration must not get that far.
  // On every role: a bundle's form types are needed wherever forms render and
  // submit, and its member and public routes wherever the site is served. Its
  // tables are migrated only by the nodes that own the database.
  const discovered = extensions.bundles()
  const bundlePackages = discovered.bundles
  let bundleDispatch: ((request: Request) => Promise<Response>) | undefined
  // An extension from before story 306 does not say what it is: it is turned
  // off, not mounted, and the site starts without it.
  const untyped = new Set(discovered.problems.flatMap((found) => found.untyped?.id ?? []))
  if (config.bundles.some((bundle) => untyped.has(bundle.id))) {
    for (const bundle of config.bundles.filter((candidate) => untyped.has(candidate.id)))
      log.warning(
        'The bundle {id} is turned off: it does not say it is an extension. Install a version that does.',
        { id: bundle.id },
      )
    config.bundles = config.bundles.filter((bundle) => !untyped.has(bundle.id))
  }
  // Story 310: installed extensions run once granted, with nothing imported by
  // the site; one still imported the old way is the site's own code, and runs in
  // this process as before. Story 311: the rest each run in a Deno process.
  const wiredByImport = new Set(
    config.bundles
      .filter((bundle) => bundlePackages.some((pkg) => pkg.id === bundle.id))
      .map((bundle) => bundle.id),
  )
  for (const id of wiredByImport)
    log.warning(
      'The extension {id} is imported in crombolo.config.ts, so it runs inside the site, unconfined: list it under extensions instead, and it runs apart.',
      { id },
    )
  const entryProblems = extensionEntryProblems(
    config.extensions,
    bundlePackages,
    declaredRoots(config.siteDir).map((root) => root.id),
  )
  if (entryProblems.length > 0)
    throw new Error(`The installed extensions cannot be started:\n- ${entryProblems.join('\n- ')}`)
  // Story 327: what each extension does, kept for the Activity view.
  const activity = createActivityRecorder(() => db)
  const extensionsStarted = await startExtensions(
    config,
    bundlePackages,
    await readRecordedExtensions(config),
    bundleLog,
    activity,
  )
  const extensionProcesses = extensionsStarted.processes
  const failedExtensions = extensionsStarted.failed
  // In place: the caller's config is the server's, and later steps set it too.
  config.bundles = [...config.bundles, ...extensionsStarted.bundles]
  {
    const problems = [
      ...validateServerBundles(config.bundles, bundlePackages, VERSION),
      ...bundleEventProblems(config.bundles),
    ]
    if (problems.length > 0)
      throw new Error(`The configured bundles cannot be mounted:\n- ${problems.join('\n- ')}`)
    const twice = chainProblems(config.middleware)
    if (twice.length > 0)
      throw new Error(`The site's middleware cannot be run:\n- ${twice.join('\n- ')}`)
    const site = [
      ...siteTablesProblems(config),
      ...queryProblems(config),
      ...siteJobProblems(config),
      ...siteEventProblems(config.events),
    ]
    if (site.length > 0)
      throw new Error(`The site's own tables cannot be used:\n- ${site.join('\n- ')}`)
  }
  let chains = tablesChains(config, config.bundles, bundlePackages)
  // Every node opens every owner's tables: a `web` node answers extensions' public routes
  // and their writes to their own tables too (story 459). Only an owner migrates them.
  let opened = chains
  let booted: Awaited<ReturnType<typeof bootstrapDatabase>>
  for (;;) {
    try {
      booted = owns
        ? await bootstrapDatabase(config, chains, hooks.openDatabase)
        : await attachDatabase(config, opened)
      break
    } catch (error) {
      // An extension whose role this database user may not create is left off,
      // saying what to run; the site starts without it (story 311).
      const process = extensionProcesses.find(
        (candidate) => error instanceof OwnerSetupNeededError && candidate.id === error.owner,
      )
      if (!process) throw error
      await process.stop()
      extensionProcesses.splice(extensionProcesses.indexOf(process), 1)
      failedExtensions.push({ id: process.id, reason: (error as Error).message })
      bundleLog(process.id).error(
        '{id} could not be started, and the site starts without it: {reason}',
        {
          id: process.id,
          reason: (error as Error).message,
        },
      )
      config.bundles = config.bundles.filter((bundle) => bundle.id !== process.id)
      chains = tablesChains(config, config.bundles, bundlePackages)
      opened = chains
    }
  }
  const siteChains = chains.filter((chain) => chain.id === SITE_OWNER)
  const { seededAdminPassword } = booted
  // Story 262: on every role, before anything reads, so each statement is a span.
  await startTelemetry({
    telemetry: config.telemetry,
    siteName: config.siteName,
    role: config.role,
    nodeId: config.nodeId,
    db: booted.db,
  })
  const db = tracedDb(booted.db)
  await openTables(db, config, opened, { provision: owns })
  // Story 549: the rows of the tables made here travel in a change; what the site's code
  // wrote since the last is a change of its own as a person's next edit opens.
  useTableOwners(db, () => chains)
  beforeEditBegins(db, async (tx) => {
    await recordTableRows(tx, config.nodeId)
  })
  // Stories 222 and 225: wiring a bundle approves it; an administrator can disable it.
  const bundleGrants = createBundleGrants({
    db,
    packages: () => new Map(extensions.bundles().bundles.map((pkg) => [pkg.id, pkg])),
  })
  await bundleGrants.refresh()
  /** An extension's requests out, held to the origins its grant names and the address rule. */
  const extensionFetch =
    (id: string, person = personOf(undefined)): BundleFetch['fetch'] =>
    async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const origins = declaredOrigins(bundlePackages.find((candidate) => candidate.id === id))
      const event = {
        extensionId: id,
        ...person,
        kind: 'request' as const,
        area: url.host,
        verb: (init?.method ?? 'GET').toUpperCase(),
      }
      if (!origins.includes(url.origin)) {
        activity.record({ ...event, kind: 'refused', outcome: 'refused' })
        throw new OutboundRefused(
          `${id} may not reach ${url.origin}: its http.outbound names ${origins.join(', ') || 'nothing'}.`,
        )
      }
      return timed(activity, event, () =>
        pinnedFetch(input, init, { allowPrivateAddresses: config.allowPrivateAddresses }),
      )
    }
  // Story 750: what the extensions add to the site's forms, as they are now.
  const extensionStores = await rememberedStores(db)
  const extensionFields = createExtensionFields({
    bundles: () => config.bundles,
    isOn: (id) => bundleGrants.isOn(id),
    granted: (id) => bundleGrants.granted(id),
    ownCode: (id) => wiredByImport.has(id),
    log: bundleLog,
    remembered: extensionStores,
  })
  if (owns) await rememberStores(db, extensionStores, config.bundles.flatMap(offeredFields))
  // Story 187: the site's and its bundles' background jobs, on one queue. The
  // owners are read when the runner asks, once everything below is built.
  const interception = siteInterception(config.interceptIn)
  const jobRunner = createJobRunner({
    db,
    nodeId: config.nodeId,
    interception,
    owners: () => jobOwners(),
    others: () => [
      { owner: SENDS_OWNER },
      // One that is off, or did not start, keeps its jobs.
      ...bundlePackages
        .filter((pkg) => !config.bundles.some((bundle) => bundle.id === pkg.id))
        .map(({ id }) => ({ owner: id })),
    ],
    // Queued where jobs do not run: the worker hears of it now.
    onEnqueued: () => {
      if (!runsJobs(config)) wake('jobs')
    },
    onSends: () => wake('jobs'),
    behind: async () => compareStates(schema.nodeState, await currentSchemaState(db)) < 0,
    // Story 699: a translation waits while the site is short of memory.
    waiting: () =>
      memory?.paused() ? [{ owner: CORE_JOB_OWNER, name: TRANSLATION_SERVICE_JOB }] : [],
  })
  /**
   * Story 746: what the site's code asked to send, on the same queue and a runner of its own,
   * so that a long job holds none of it back.
   */
  const sendsRunner = createJobRunner({
    db,
    nodeId: config.nodeId,
    interception,
    owners: () => [sending],
    failsCodeless: false,
  })
  for (const pkg of bundlePackages) {
    const entry = config.extensions?.[pkg.id]
    // The site's code grants what it names (story 310), or what an old-style
    // import wires; anything else waits for a grant recorded here.
    const byCode = wiredByImport.has(pkg.id) || entryCovers(pkg, entry)
    if (!byCode) continue
    const bundle = { id: pkg.id }
    // Recorded where the database is written, and audited when it changes.
    if (owns && (await bundleGrants.grant(pkg, APPROVED_BY_CODE)))
      await recordAudit(db, {
        category: 'system',
        action: 'Grant',
        entityType: 'Bundle',
        entityName: `${pkg.packageName}@${pkg.version}`,
        detail: `approved by the site's code: ${declaredPermissions(pkg).join(', ') || 'nothing'}`,
        source: 'boot',
      })
    const state = bundleGrants.state(pkg)
    if (state.status === 'off')
      log.warning('The bundle {bundle} is turned off by {by}; turn it on in Bundles → Installed.', {
        bundle: bundle.id,
        by: state.disabledBy ?? 'an administrator',
      })
    else if (state.status === 'waiting')
      log.warning('The bundle {bundle} waits for a grant of {missing}.', {
        bundle: bundle.id,
        missing: state.missing.join(', '),
      })
  }
  // Story 566: pickers declared for a shop the config does not name show nothing; say so once.
  if (!config.commerce) {
    const pickers = (await new DataTypeRepository(db).all()).filter((dataType) =>
      COMMERCE_EDITORS.has(dataType.editorAlias),
    )
    if (pickers.length > 0)
      log.warning(
        'The data types {dataTypes} pick from a shop, but crombolo.config.ts names none (docs/commerce.md).',
        { dataTypes: pickers.map((dataType) => dataType.name).join(', ') },
      )
  }
  // Story 309: a version that asks for less than was granted keeps running, its
  // grant narrowed to what it asks for, audited.
  if (owns)
    for (const pkg of bundlePackages)
      if (await bundleGrants.narrow(pkg))
        await recordAudit(db, {
          category: 'system',
          action: 'Grant',
          entityType: 'Bundle',
          entityName: `${pkg.packageName}@${pkg.version}`,
          detail: `narrowed to what it asks for: ${declaredPermissions(pkg).join(', ') || 'nothing'}`,
          source: 'boot',
        })
  // Story 335: before any extension runs, one nobody this site trusts vouches for loses its upper level.
  if (owns)
    await switchOffUntrusted(db, config, extensions, bundleGrants).catch((error: unknown) =>
      log.error('Checking who vouches for extensions failed: {error}', { error: String(error) }),
    )
  // A configured schema store is copied down before anything reads `schema/`, and
  // becomes the schema directory for this boot. Everything after here — loading,
  // validation, hashing, sync, the writer — works on files exactly as it always has.
  // Story 788: the files of a publish a server stopped in, before anything reads them.
  if (owns) {
    await ensureDatabaseId(db)
    await datingWork(db)
    await recoverPublishes(db, config, config.nodeId).catch((error: unknown) =>
      logger('publish').error('A publish left files that could not be put right: {error}', {
        error: String(error),
      }),
    )
    // Story 952: those of an import, and its media where its content never committed.
    await finishImports(db, config).catch((error: unknown) =>
      logger('transfer').error('An import that was cut short could not be finished: {error}', {
        error: String(error),
      }),
    )
    // Story 1064: and the files and types of an import's revert that was cut short.
    await finishReverts(db, config).catch((error: unknown) =>
      logger('revert').error('A revert that was cut short could not be finished: {error}', {
        error: String(error),
      }),
    )
  }
  const copied = await useSchemaStore(config)
  // Story 1097: the files of a change that committed as its server stopped, before they are read.
  const journal = createJournal(db, { place: owns ? ensurePlace(config.siteDir) : undefined })
  const finishWork = () =>
    journal.finishAll().catch((error: unknown) =>
      logger('unfinished').error('What a server left unfinished could not be looked at: {error}', {
        error: String(error),
      }),
    )
  if (owns) {
    const files = filesHands({
      dirs: () => config,
      store: config.schemaStore,
      bytes: publicBytesFor(db, config),
    })
    journal.register(FILLING, fillingHands(db))
    // One that is starting reads the settings its code imports as they are now. Its config it has
    // read already, so the code it puts in place itself waits for the next start.
    const putHere = new WeakSet<object>()
    journal.register(MAIN_FILES, {
      steps: {
        ...files.steps,
        async files(work, how) {
          await files.steps.files?.(work, how)
          putHere.add(work)
        },
        async restart(work) {
          if (work.code?.length && putHere.has(work))
            markRestartPending(config.siteDir, restartReason(work.code))
        },
      },
    })
    await finishWork()
    await endPrepared(db, config).catch((error: unknown) =>
      logger('publish').error('Files of a stopped publish could not be put right: {error}', {
        error: String(error),
      }),
    )
  }
  await reached('start:work-finished')
  if (config.schemaStore)
    schemaLog.info('Schema read from {store}: {count} files in {dir}', {
      store: config.schemaStore.description,
      count: copied,
      dir: config.schemaCacheDir,
    })
  // A node that does not own the schema still loads it — the renderer needs the
  // property definitions — but writes none of it.
  const listed = !hooks.besideSite
  const schema = await bootSchema(db, owns ? config : { ...config, syncSchemaAtBoot: false }, {
    listed,
  })
  // On SQLite nothing kept a restore off: one that looked before this was listed left its note first.
  const restoring = restoreNoted(config)
  if (restoring) throw new Error(restoring)
  // Story 1066: what another server published is taken up from here on, its files included.
  const follower = schema.compatibilityMode
    ? undefined
    : createSchemaFollower({
        db,
        config,
        nodeState: schema.nodeState,
        moved: schema.followed === true,
        owns,
      })
  await follower?.settle()

  // Definitions are files, so they are re-read rather than cached with the content:
  // nothing about a publish tells this node that one changed.
  const definitions = createDefinitionsNow(config.schemaDir, {
    componentsDir: config.componentsDir,
  })
  const formSecret = await formSigningSecret(db)
  setActionFormSigner((form, place) => signActionForm(formSecret, form, place))
  const publishedSource = createPublishedContentSource(db, {
    nodeState: schema.nodeState,
    ...(follower ? { follow: follower.follow } : {}),
    nodeId: schema.nodeId,
    environment: config.environment,
  })
  // Media is cached apart from the pages (story 197), item by item within a
  // budget, and shared by the published and draft caches: media has no drafts.
  const mediaCache = new MediaCache(
    createMediaSource(db, { nodeState: schema.nodeState, nodeId: schema.nodeId }),
    { budgetBytes: (config.mediaCacheMegabytes ?? DEFAULT_MEDIA_CACHE_MEGABYTES) * 1024 * 1024 },
  )
  const cacheOptions = {
    siteForms: () => currentForms(),
    media: mediaCache,
  }
  if (config.errors.showDetails) enableComponentStack()
  const cache = new PublishedCache(publishedSource, {
    ...cacheOptions,
    onInvalidate: () => hooks.onCacheInvalidate?.(),
    onRead: recordCacheLookup,
  })
  // A sync or a Settings change that alters how URLs are built moves every URL:
  // the old ones redirect, as a rename's do.
  const urlChange: UrlChangeContext = {
    db,
    config,
    source: publishedSource,
    cacheOptions,
    cache,
    tracker: createRedirectTracker({
      db,
      cache,
      redirects: new RedirectRepository(db),
      enabled: config.trackRedirects,
      instruct: () =>
        appendCacheInstruction(db, {
          kind: 'content',
          payload: { redirects: true },
          by: schema.nodeId,
        }),
    }),
  }
  const afterSync = async (report: SyncReport | undefined) => {
    if (!report?.urls) return
    await redirectAfterUrlChange(urlChange, report.urls.before)
    log.info('Page addresses now {mode} the top-level page; old addresses redirect', {
      mode: report.urls.after.hideTopLevel ? 'leave out' : 'include',
    })
  }
  await afterSync(schema.report)
  // Story 952: the redirects of a change a server stopped in once it had committed.
  if (owns)
    try {
      const before = await addressesToRedirect(db)
      if (before) await redirectAfterUrlChange(urlChange, before)
      await finishRedirects(db, urlChange.tracker)
    } catch (error) {
      log.error('The redirects of a change that was cut short could not be recorded: {error}', {
        error: String(error),
      })
    }
  // A snapshot of the views, so a template edited anywhere — the backoffice, a
  // deploy, a bucket synced underneath — is picked up without restarting this
  // node. `assertViewRuntime` first, because a cache directory the JSX runtime
  // cannot be resolved from fails every render rather than the boot.
  assertViewRuntime(config.componentsCacheDir)
  // Story 644: the site's server actions, loaded with each generation of the views.
  let bootRefused = false
  const actions = actionGenerations({
    warn: (message) => renderLog.warning('{message}', { message }),
    error: (message) => renderLog.error('{message}', { message }),
    siteRule: config.interceptIn,
  })
  // Story 767: its routes, checked beside the ones its extensions answer.
  const routes = routeGenerations({
    warn: (message) => renderLog.warning('{message}', { message }),
    error: (message) => renderLog.error('{message}', { message }),
    backOfficePath: config.backOfficePath,
    beside: () => routesBeside(config),
  })
  // Story 770: its middleware, run where the config lists `componentMiddleware()`.
  const middleware = middlewareGenerations({
    on: config.componentMiddleware,
    warn: (message) => renderLog.warning('{message}', { message }),
    error: (message) => renderLog.error('{message}', { message }),
  })
  const snapshots = new ViewSnapshots({
    sourceDir: config.componentsDir,
    cacheDir: config.componentsCacheDir,
    limits: { ...(config.development ? DEVELOPMENT_LIMITS : {}), ...config.componentsSnapshot },
    onProblem: (message) => renderLog.error('{message}', { message }),
    // Only a change: every boot takes a generation, and saying so each time is
    // noise. The start banner names the one a node came up on.
    onSwap: (hash, previous) => {
      if (!previous) return
      void actions.retire(join(config.componentsCacheDir, previous))
      void routes.retire(join(config.componentsCacheDir, previous))
      void middleware.retire(join(config.componentsCacheDir, previous))
      void followMiddleware()
      renderLog.info('Views changed: generation {previous} to {hash}', {
        previous: previous.slice(0, 8),
        hash: hash.slice(0, 8),
      })
      hooks.onViewsSwap?.()
    },
    // Story 209: a `'use client'` view is a stub on the server, and its browser
    // code is built with the generation, unless a site's Vite build supplies it.
    // Story 263: a `'use deferred'` view is a placeholder in the page, its source kept beside it.
    // Story 741: a form's is without the types it imports, which are read and not run.
    transform: (key, bytes) =>
      islandTransform(key, bytes) ?? deferredTransform(key, bytes) ?? formTransform(key, bytes),
    check: async (generation) => {
      const problems = [
        ...(await actions.check(generation)),
        ...(await routes.check(generation)),
        ...(await middleware.check(generation)),
      ]
      if (problems.length > 0 && !snapshots.status().hash) bootRefused = true
      return problems
    },
    beforeSwap: async (generation) => {
      // What a merge or another server turned off is known before the files it is of are served.
      await siteMiddleware.load()
      if (!hooks.buildIslands) return
      if (viteIslandsAddress(config)) return
      try {
        await inBuildTurn(
          () =>
            buildIslands({
              ...generation,
              development: config.development,
              again: firstBuildHere(generation.dir),
            }),
          true,
        )
      } catch (error) {
        renderLog.error(
          "The views' islands did not build; their pages show each island's fallback: {problems}",
          {
            problems: error instanceof Error ? error.message : String(error),
          },
        )
      }
    },
  })
  const siteMiddleware = createSiteMiddleware({
    db,
    nodeId: schema.nodeId,
    chain: config.middleware,
    on: config.componentMiddleware,
    componentsDir: config.componentsDir,
    generation: () => {
      const dir = snapshots.directory()
      const { hash } = snapshots.status()
      return { ...(hash ? { hash } : {}), ...(dir ? { dir } : {}), loaded: middleware.of(dir) }
    },
    error: (message) => renderLog.error('{message}', { message }),
  })
  servesMiddleware(config, siteMiddleware.loaded)
  // A command run beside the site has its files too, but the site's own servers follow a rename.
  const followMiddleware = () =>
    (hooks.besideSite ? siteMiddleware.load() : siteMiddleware.follow()).catch((error: unknown) =>
      renderLog.error('What is turned off of the middleware could not be followed: {error}', {
        error,
      }),
    )
  await snapshots.prepare()
  await followMiddleware()
  const views = snapshots.status()
  // A first generation whose actions, routes or middleware are broken stops the boot; one over the
  // size limits does not.
  if (bootRefused && !views.hash && views.refused && !hooks.showsNothing)
    throw new Error(views.refused)
  // Before the poller, which tells it to look again on a `views` instruction
  // from another node: a closure over a `const` declared later would be a
  // temporal dead zone waiting for the first instruction to land.
  const componentSource = (process: ExtensionProcess) => ({
    process,
    granted: () => bundleGrants.granted(process.id),
    layout: () =>
      typeof process.settings.layout === 'string' ? process.settings.layout : undefined,
    log: bundleLog(process.id),
  })
  const extensionComponents = createExtensionComponents(extensionProcesses.map(componentSource))
  const siteForms = siteFormsReader(config.schemaDir)
  const currentActions = () => actions.of(snapshots.directory())
  const NO_ROUTES: ReturnType<typeof routesBeside> = []
  const currentRoutes = () => routes.of(snapshots.directory()) ?? NO_ROUTES
  servesRoutes(config, currentRoutes)
  const currentForms = () => siteForms(snapshots.directory() ?? config.componentsDir)
  const renderer = new Renderer({
    cache,
    siteForms,
    extensionFields,
    componentsDir: config.componentsDir,
    stylesheet: () => hooks.pageStylesheet?.(),
    extensionComponents,
    snapshots,
    renderTimeoutMs: config.renderTimeoutMs,
    islandsManifest: (generation) =>
      viteIslandsAddress(config) ?? (generation && `${ISLANDS_PATH}/${generation}/manifest.json`),
  })

  // The site's config may name a store; without one the environment decides,
  // and that falls back to the media directory on this disk.
  // A site pulled with `--lazy-media` reads files through from its remote (story 108).
  const mediaStore = withRemoteMedia(
    config.mediaStore ?? (await mediaStoreFromEnvironment(config.mediaDir)),
    config.siteDir,
  )
  // Resolved once: constructing it twice would warn twice about a provider that
  // is half-configured, and the adapters are cheap but not free of side effects.
  // Story 340: the config's, or one that follows Settings without a restart.
  const email = tracedEmail(await siteEmail(db, config))
  // Story 045: a change queues the e-mails its subscribers asked for. Nothing is
  // queued on a site that cannot send; development sends to the console.
  const notifier = createContentNotifier(db, { canSend: () => emailReady(email) })
  const mediaFiles = new MediaFileStore(mediaStore)
  // Story 960: what a server stopped after a publish had yet to put live, before any page is served.
  if (!db.readOnly)
    await finishPuttingLive(db, mediaStore).catch((error: unknown) =>
      logger('media').error('Published media files left to put live could not be looked for', {
        error,
      }),
    )
  if (!db.readOnly && owns)
    try {
      await removeUnsavedMedia(db, mediaFiles)
      await finishDeletingFiles(db, deletedMedia(db, mediaFiles, config.deletedMediaDays))
    } catch (error) {
      logger('media').error('Media files a stopped server left could not be cleared: {error}', {
        error: String(error),
      })
    }
  const webhooks = createWebhookService({
    db,
    secretKey: config.secretKey,
    bundles: config.bundles,
    // A development site's receivers are on this machine, as the Next.js template's is.
    outbound: {
      ...config.webhooks,
      allowPrivateAddresses: config.allowPrivateAddresses,
    },
    isBundleOn: (bundleId) => bundleGrants.isOn(bundleId),
    hasBundle: (bundleId) => bundlePackages.some((pkg) => pkg.id === bundleId),
    bundleOrigins: (bundleId) => {
      const pkg = bundlePackages.find((candidate) => candidate.id === bundleId)
      return pkg && !isSchema3(pkg) ? declaredOrigins(pkg) : undefined
    },
    // The site's own handlers (story 298): each event queues the job that runs one.
    siteEvents: {
      handles: (alias) => typeof config.events?.[alias] === 'function',
      // Story 725: run where the change that raised it was made; the live site for any other.
      deliver: async ({ place, ...event }) => {
        await jobRunner
          .jobsFor(SITE_OWNER, `${event.alias} for ${event.key}`, place ?? LIVE_PLACE)
          .enqueue(SITE_EVENT_JOB, event)
      },
    },
  })
  // Recorded content events become deliveries and notifications here (story 171).
  const dispatcher = createContentDispatcher({
    db,
    webhooks,
    notifier,
    lookAgain: (items) => {
      commerceCache?.expire(items)
      void commerceHandles
        ?.noticed(items)
        .catch((error: unknown) =>
          log.warning("The shop's handles could not be read again: {error}", { error }),
        )
    },
  })
  const toldSoon = new Set<JobWake>()
  const wakeRunners = () => {
    jobRunner.wake()
    sendsRunner.wake()
  }
  /**
   * Work a write left for the jobs: run now where the jobs run, or announced
   * to the worker that runs them when they do not run here (story 223).
   */
  const wake = (work: JobWake) => {
    if (runsJobs(config)) {
      outsideLines(() => {
        if (work === 'events') dispatcher.nudge()
        else if (work === 'search') jobs.kickSearchIndexing()
        else wakeRunners()
      })
      return
    }
    // Told once of what is left together, as a merge's many pages are (story 615).
    if (toldSoon.has(work)) return
    toldSoon.add(work)
    queueMicrotask(() => {
      toldSoon.delete(work)
      void notifyJobs(db, work).catch((error: unknown) =>
        log.error('Could not wake the worker: {error}', { error: String(error) }),
      )
    })
  }
  // Document writes record and announce themselves through this, from every entry point.
  const contentEvents = createContentEventSink({
    webhooks,
    notifier,
    live: (event) => {
      hooks.announce?.(event)
      wake('search')
    },
    nudge: () => wake('events'),
    published: () => {
      hooks.onPublished?.()
      void publishedChanged(db, schema.nodeId).catch((error: unknown) =>
        log.error('Could not tell the other servers of a publish: {error}', {
          error: String(error),
        }),
      )
    },
    changes: true,
    // Story 672: the approvers an administrator's publish without approval passed over.
    tell: (tx, told) => tellApprovers(tx, { email, backOfficeUrl: backOfficeUrl(config) }, told),
  })
  const stopping = new AbortController()
  const operations = createNodeOperations({
    db,
    config,
    cache,
    nodeState: schema.nodeState,
    nodeId: schema.nodeId,
    mainWritten: hooks.mainWritten,
    mediaFiles,
    email,
    notifier,
    contentEvents,
    changes: true,
    webhooks,
    nudgeEvents: () => wake('events'),
    backOfficeUrl: backOfficeUrl(config),
    background: (queuedBy) => jobRunner.jobsFor(CORE_JOB_OWNER, queuedBy),
    takeViews: () => snapshots.refresh(),
    publicChanged: () => hooks.onSiteFiles?.('public'),
    settingsPublished: () => hooks.onSearchSettingsChanged?.(),
    extensionSettings: {
      tried: (id, text) => settingsTried(id, text),
      settled: async (id) => {
        const { running, reason } = await settle(id)
        if (running || !reason) return undefined
        return { name: installed(id)?.name ?? id, reason }
      },
    },
    stopping: stopping.signal,
    // Story 600: each try at the service is a core job, on the node that runs them.
    ...(config.translation
      ? {
          translationService: {
            connector: boundedTranslation(config.translation),
            principal: (key: string) => userPrincipalByKey(db, key),
            async queue(job: string, tries: number, at: Date) {
              await new JobRepository(db).enqueue({
                owner: CORE_JOB_OWNER,
                name: TRANSLATION_SERVICE_JOB,
                payload: JSON.stringify({ job, tries }),
                // As many as are cut off by a stop, and one that says so.
                maxAttempts: MOST_CUT_OFF + 1,
                queuedBy: `translation ${job}`,
                runAt: at,
              })
              if (at.getTime() <= Date.now()) wake('jobs')
            },
          },
        }
      : {}),
  })

  /**
   * The server halves of the site's bundles. Back-office routes answer only
   * where the backoffice is; site routes (story 211) wherever the site is
   * served, through the site's route table.
   *
   * Capabilities are built here, from what this node already holds, so a bundle
   * is handed a narrow interface rather than the database. A bad bundle fails the
   * boot — see `createServerBundles`.
   */
  // Story 198: media as the member, built at the first request.
  /** The identity providers an extension edits (story 033), auditing each change when told how (305). */
  const identityProvidersFor = (
    audit?: Parameters<typeof createBundleIdentityProviders>[0]['audit'],
  ) =>
    createBundleIdentityProviders({
      audit,
      overrides: new IdentityProviderOverrides(
        db,
        config.secretKey,
        config.lockedIdentityProviders,
      ),
      members: config.memberIdentityProviders,
      backoffice: config.backofficeIdentityProviders,
      memberCallbackPath: MEMBER_EXTERNAL_SIGN_IN_PATH,
      backofficeCallbackPath: BACKOFFICE_EXTERNAL_PATH,
      outbound: { allowPrivateAddresses: config.allowPrivateAddresses },
      groups: async (audience) =>
        audience === 'user'
          ? (await new UserGroupRepository(db).all()).map((g) => ({
              value: g.alias,
              name: g.name,
            }))
          : (
              await db.q
                .selectFrom('node')
                .select('text')
                .where('node_object_type', '=', ObjectTypes.MemberGroup)
                .orderBy('text')
                .execute()
            ).map((g) => ({ value: String(g.text), name: String(g.text) })),
    })
  // Story 305: said at boot, a provider that signs nobody in and a locked id that names none.
  void (async () => {
    const overrides = new IdentityProviderOverrides(
      db,
      config.secretKey,
      config.lockedIdentityProviders,
    )
    const declared = [
      ...config.memberIdentityProviders.map((provider) => ['member', provider] as const),
      ...config.backofficeIdentityProviders.map((provider) => ['user', provider] as const),
    ]
    for (const [audience, provider] of declared) {
      const effective = await overrides.apply(audience, provider).catch(() => provider)
      if (effective.unavailable) log.warning('{reason}', { reason: effective.unavailable })
    }
    if (Array.isArray(config.lockedIdentityProviders))
      for (const id of config.lockedIdentityProviders)
        if (!declared.some(([, provider]) => provider.oidc.id === id))
          log.warning(
            'CROMBOLO_LOCKED_IDENTITY_PROVIDERS names {id}, which the config declares no identity provider as.',
            { id },
          )
  })()
  let bundleMedia: BundleMediaFactory | undefined
  let bundleMediaFolders = new Map<string, ResolvedMediaFolder[]>()
  // Made even with none, so an extension granted while the site runs mounts here (story 346).
  const bundles = createServerBundles({
    activity,
    gate: lockGate(
      () => contentLocked(config),
      () => lockedRefusal(config.contentEditedAt ?? null),
    ),
    bundles: config.bundles,
    packages: bundlePackages,
    coreVersion: VERSION,
    database: (bundle) => {
      const chain = chains.find((candidate) => candidate.id === bundle.id)
      return chain ? databaseFor(chain) : undefined
    },
    isOn: (bundleId) => bundleGrants.isOn(bundleId),
    granted: (bundleId) => bundleGrants.granted(bundleId),
    jobs: (bundleId, queuedBy) => jobRunner.jobsFor(bundleId, queuedBy),
    pluginApiPath: `${paths.pluginPath}/api`,
    host: {
      redirects: createBundleRedirects({ db, cache, locked: () => siteContentLocked() }),
      documents: {
        url: async (key, culture) => {
          const content = await cache.byKey(key, culture ?? null)
          return content && content.url !== '#' ? content.url : undefined
        },
      },
      log: bundleLog('bundle'),
      identityProviders: identityProvidersFor(),
    },
    log: (id) => bundleLog(id),
    files: (id) => createBundleFiles(extensionDataDir(config.siteDir, id)),
    callerHost: {
      // Story 544: hand-made redirects in the caller's workspace, each write the person's edit.
      redirects: (caller) =>
        createBundleRedirects({
          db,
          cache,
          locked: () => siteContentLocked(),
          by: caller.kind === 'backoffice' ? caller.principal.id : undefined,
          place: bundleSettingsPlace(() => hooks.settingsScope?.(), caller),
        }),
      // Story 305: each change audited as the person, by the extension.
      identityProviders: (caller, bundle) =>
        identityProvidersFor(async (action, provider, detail) => {
          const person = personOf(caller)
          const name = bundlePackages.find((pkg) => pkg.id === bundle.id)?.name ?? bundle.id
          await recordAudit(db, {
            category: 'settings',
            action,
            source: 'request',
            userKey: person.personKey,
            userName: person.personName,
            entityType: 'IdentityProvider',
            entityKey: `${provider.audience}:${provider.id}`,
            entityName: provider.name,
            detail: attributed(name, person.personName, detail),
          })
        }),
      // Story 308: the site's areas, as the extension; story 325, or as the person using it.
      api: (caller, bundle) => {
        const pkg = bundlePackages.find((candidate) => candidate.id === bundle.id)
        const granted = () => bundleGrants.granted(bundle.id)
        return createBundleApi({
          bundleId: bundle.id,
          bundleName: pkg?.name ?? bundle.id,
          activity: { recorder: activity, person: personOf(caller) },
          origin: (config.applicationUrl || 'http://localhost').replace(/\/+$/, ''),
          backOfficePath: config.backOfficePath,
          granted,
          dispatch: () => bundleDispatch,
          // Story 459: the person's workspace, as the back office named it.
          workspace: () => {
            if (caller.kind !== 'backoffice') {
              const serving = servingWorkspace()
              return serving ? { key: serving.key, vouched: true } : undefined
            }
            return caller.workspace ? { key: caller.workspace } : undefined
          },
          principal: async () => {
            const itself = extensionPrincipal(
              { id: bundle.id, name: pkg?.name ?? bundle.id },
              granted(),
            )
            if (!pkg || !granted().includes(USER_DELEGATE)) return itself
            if (caller.kind === 'backoffice') return caller.principal
            // A job or an event acts for whoever granted it; a visitor never borrows anyone.
            const key = caller.kind === 'job' ? bundleGrants.state(pkg).grant?.delegateKey : null
            const installer = key ? await userPrincipalByKey(db, key) : undefined
            if (key && !installer)
              bundleLog(bundle.id).warn(
                'It acts for whoever granted it, {key}, who is no longer a user: it acts as itself.',
                { key },
              )
            return installer ?? itself
          },
        })
      },
      fetch: (caller, bundle) => ({ fetch: extensionFetch(bundle.id, personOf(caller)) }),
      media: (caller, bundle) => {
        bundleMedia ??= createBundleMedia({
          db,
          operations: operations.media,
          files: mediaFiles,
          cache: mediaCache,
          folders: (id) => bundleMediaFolders.get(id) ?? [],
          bundleName: (id) => bundles.mounted.find((b) => b.id === id)?.name ?? id,
          stream: (src, search) =>
            hooks.streamMemberFile?.(src, search) ??
            Promise.resolve(new Response(null, { status: 404 })),
          locked: siteContentLocked,
        })
        return bundleMedia(caller, bundle)
      },
    },
  })
  {
    // A declared folder that is not there would fail on the first upload; the
    // boot says so instead, naming the bundle and the path.
    const names = new Map(bundles.mounted.map((bundle) => [bundle.id, bundle.name]))
    const resolved = await resolveBundleMediaFolders(
      db,
      config.bundles,
      (id) => names.get(id) ?? id,
    )
    if (resolved.problems.length > 0)
      throw new Error(
        `The configured bundles cannot be mounted:\n- ${resolved.problems.join('\n- ')}`,
      )
    bundleMediaFolders = resolved.folders
  }
  for (const id of bundlesWithMergeChoices(config.bundles, bundlePackages))
    log.warning('{ignored}', { ignored: mergeChoicesIgnored(id) })

  let routeTable: LiveRouteTable | undefined
  /** The extension's tables, made and migrated where this node owns writes, as at boot. */
  const tablesOf = async (
    bundle: ServerBundle,
    pkg: BundlePackage,
  ): Promise<TablesChain | undefined> => {
    if (!bundle.tables) return undefined
    const kept = chains.find((chain) => chain.id === bundle.id)
    if (kept) return kept
    const [chain] = tablesChains({ ...config, database: undefined }, [bundle], [pkg])
    if (!chain) return chain
    const pending = (await pendingTablesSteps(db, [chain]))[0]?.pending ?? []
    if (owns) {
      if (pending.length > 0 && !config.development)
        throw new UpgradePendingError([], [{ id: bundle.id, steps: pending.map((m) => m.name) }])
      await migrateTables(db, config, [chain], { by: config.nodeId })
    } else {
      if (pending.length > 0) throw new TablesNotReadyError(bundle.id)
      await openTables(db, config, [chain], { provision: false })
    }
    return chain
  }
  /** Takes an extension out of everything that serves it, but its tables. */
  const takeOut = (id: string) => {
    bundles.remove(id)
    routeTable?.remove(`the bundle ${id}`)
    extensionComponents.remove(id)
    bundleMediaFolders.delete(id)
    const at = config.bundles.findIndex((bundle) => bundle.id === id)
    if (at >= 0) config.bundles.splice(at, 1)
  }
  /** Takes it out for good, its tables closed. */
  const unmount = async (id: string) => {
    takeOut(id)
    const chain = chains.findIndex((candidate) => candidate.id === id)
    if (chain < 0) return
    const [closing] = chains.splice(chain, 1)
    if (closing) await closeTables([closing]).catch(() => {})
  }
  /** Replaced ones, each finishing what it is answering (story 825). */
  const retiring = new Set<ExtensionProcess>()
  const letGoOf = (id: string) => {
    const found = extensionProcesses.filter((process) => process.id === id)
    for (const process of found) extensionProcesses.splice(extensionProcesses.indexOf(process), 1)
    return found
  }
  const retireProcess = (id: string) => {
    for (const process of letGoOf(id)) {
      retiring.add(process)
      void process.retire().finally(() => retiring.delete(process))
    }
  }
  const stopProcess = async (id: string) => {
    const stopping = [...letGoOf(id), ...[...retiring].filter((process) => process.id === id)]
    await Promise.all(stopping.map((process) => process.stop()))
  }
  const setFailed = (id: string, reason?: string) => {
    for (let at = failedExtensions.length - 1; at >= 0; at--)
      if (failedExtensions[at]?.id === id) failedExtensions.splice(at, 1)
    if (reason) failedExtensions.push({ id, reason })
  }
  const settingsNow = (pkg: BundlePackage, stored: Record<string, unknown> | undefined) =>
    settingsOf(pkg, stored, config.extensions?.[pkg.id], config.secretKey)
  /**
   * Starts an extension and wires it into everything boot wires it into, checked as boot
   * checks it. One already running serves until the new one takes its place, and goes
   * whether or not it does.
   */
  const startLive = async (
    pkg: BundlePackage,
    settings: Record<string, unknown>,
  ): Promise<ExtensionRunning> => {
    const started = await startExtension(
      config,
      pkg,
      {
        grant: bundleGrants.state(pkg).grant,
        settings,
      },
      bundleLog(pkg.id),
      activity,
    )
    if (started.status !== 'started') {
      takeOut(pkg.id)
      retireProcess(pkg.id)
    }
    if (started.status === 'not-granted') return { running: false }
    if (started.status === 'failed') {
      setFailed(pkg.id, started.reason)
      return { running: false, reason: started.reason }
    }
    const { bundle, process } = started
    const name = (id: string) => (id === pkg.id ? pkg.name : id)
    try {
      const problems = [
        ...validateServerBundles([bundle], [pkg], VERSION),
        ...bundleEventProblems([bundle]),
        ...(routeTable?.problems(bundleSiteRoutes(bundle)) ?? []),
      ]
      const media = await resolveBundleMediaFolders(db, [bundle], name)
      problems.push(...media.problems)
      if (problems.length > 0) throw new Error(problems.join(' '))
      for (const id of bundlesWithMergeChoices([bundle], [pkg]))
        log.warning('{ignored}', { ignored: mergeChoicesIgnored(id) })
      const chain = await tablesOf(bundle, pkg)
      // Nothing awaited from here, so no request sees it half mounted. What it takes the place of:
      // the process before it, or the routes of one turned off, which answer "Turned off".
      takeOut(pkg.id)
      retireProcess(pkg.id)
      const mounted = bundles.add(bundle, pkg)
      const routed = mounted.length > 0 ? [] : (routeTable?.add(bundles.siteRoutes(pkg.id)) ?? [])
      if (mounted.length + routed.length > 0) throw new Error([...mounted, ...routed].join(' '))
      if (chain && !chains.includes(chain)) chains.push(chain)
      const known = bundlePackages.findIndex((candidate) => candidate.id === pkg.id)
      if (known >= 0) bundlePackages.splice(known, 1, pkg)
      else bundlePackages.push(pkg)
      config.bundles.push(bundle)
      for (const [id, folders] of media.folders) bundleMediaFolders.set(id, folders)
      extensionProcesses.push(process)
      extensionComponents.add(componentSource(process))
      setFailed(pkg.id)
      if (owns)
        await rememberStores(db, extensionStores, offeredFields(bundle)).catch((error: unknown) =>
          log.error('What the fields of {id} store could not be kept: {error}', {
            id: pkg.id,
            error: String(error),
          }),
        )
      bundleLog(pkg.id).info('{package} started, with no restart', { package: pkg.packageName })
      return { running: true }
    } catch (error) {
      takeOut(pkg.id)
      retireProcess(pkg.id)
      await process.stop()
      const reason = error instanceof Error ? error.message : String(error)
      setFailed(pkg.id, reason)
      bundleLog(pkg.id).error(
        '{package} could not be started, and the site runs without it: {reason}',
        {
          package: pkg.packageName,
          reason,
        },
      )
      return { running: false, reason }
    }
  }
  /**
   * Brings one extension on this node to what its grant says now (story 346):
   * started and mounted when granted and on, its process stopped when off (its
   * routes stay, answering "Turned off"), unmounted when it is no longer installed.
   * One running with other settings than are stored is started again (story 825).
   */
  const reconcile = async (id: string): Promise<ExtensionRunning> => {
    if (closing) return { running: false }
    // The site's own code, imported the old way, runs in this process from boot to boot.
    if (wiredByImport.has(id)) return { running: true, restart: true }
    extensions.invalidate()
    await bundleGrants.refresh()
    const pkg = extensions.bundles().bundles.find((candidate) => candidate.id === id)
    if (!pkg?.carries.server) {
      await stopProcess(id)
      await unmount(id)
      setFailed(id)
      return { running: false }
    }
    const state = bundleGrants.state(pkg)
    const want = state.on || (entryCovers(pkg, config.extensions?.[id]) && !state.grant?.disabledAt)
    if (!want) {
      await stopProcess(id)
      setFailed(id)
      return { running: false }
    }
    const stored = await new ExtensionSettingRepository(db).of(id)
    const current = extensionProcesses.find((process) => process.id === id)
    // A new version's code and tables wait for the restart, and settings saved since with them.
    if (current && current.pkg.version !== pkg.version) return { running: true, restart: true }
    if (current && Bun.deepEquals(current.settings, settingsNow(pkg, stored)))
      return { running: true }
    return closing ? { running: false } : startLive(pkg, stored)
  }
  /** Set as this node closes: what it is told of an extension from then on is for the next start. */
  let closing = false
  /** One at a time for each extension, so a change and the instruction it sends cannot race. */
  const settling = new Map<string, Promise<ExtensionRunning>>()
  const settle = (id: string): Promise<ExtensionRunning> => {
    const next = (settling.get(id) ?? Promise.resolve({ running: false }))
      .catch(() => ({ running: false }))
      .then(() => reconcile(id))
      .finally(() => {
        if (settling.get(id) === next) settling.delete(id)
        hooks.onExtensionsChanged?.()
      })
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error)
        log.error('The extension {id} could not be brought up to date: {reason}', { id, reason })
        return { running: false, reason }
      })
    settling.set(id, next)
    return next
  }
  const installed = (id: string) =>
    extensions.bundles().bundles.find((candidate) => candidate.id === id)
  const settingsTrial = createSettingsTrials()
  const settingsTried = async (
    id: string,
    text: string | null,
  ): Promise<NotStarted | undefined> => {
    const pkg = installed(id)
    if (wiredByImport.has(id) || !pkg?.carries.server) return undefined
    const stored = settingsWith(await new ExtensionSettingRepository(db).of(id), text)
    const settings = settingsNow(pkg, stored)
    const current = extensionProcesses.find((process) => process.id === id)
    if (current && Bun.deepEquals(current.settings, settings)) return undefined
    return settingsTrial(pkg, settings, async (home) => {
      const { grant } = bundleGrants.state(pkg)
      const started = await startExtension(config, pkg, { grant, settings: stored, home }, quiet)
      if (started.status === 'started') await started.process.stop()
      return started.status === 'failed' ? started.reason : undefined
    })
  }
  /** Settings saved where no instruction told this node: as it started, or while it was away. */
  const settingsMissed = async () => {
    if (extensionProcesses.length === 0) return
    try {
      const stored = await new ExtensionSettingRepository(db).all()
      for (const { id, pkg, settings } of extensionProcesses)
        if (!Bun.deepEquals(settings, settingsNow(pkg, stored.get(id)))) void settle(id)
    } catch (error) {
      log.error("The extensions' settings could not be read: {error}", { error: String(error) })
    }
  }

  // Story 568: every call bounded, and what pages read kept by this node.
  // Story 574: each failed call counted, for Settings, Commerce.
  const commerceFailures = config.commerce ? new CommerceFailureRecorder(db, schema.nodeId) : null
  const commerce = config.commerce
    ? boundedCommerce(config.commerce, {
        onFailure: (failure) => commerceFailures?.failed(failure),
      })
    : null
  if (commerce) void checkCommerceVersion(commerce, log)
  const commerceCache = commerce
    ? new CommerceCache(commerce, {
        freshMs: config.commerceCache.seconds * 1000,
        entries: config.commerceCache.entries,
      })
    : null
  // Story 570: a catalogue page with no shop to answer its products is said at start.
  if (!commerce)
    void cache
      .contentIn(null)
      .then((pages) => {
        const found = pages.find((page) => page.contentType.alias === PRODUCT_CATALOGUE_TYPE_ALIAS)
        if (found)
          log.warning(
            'The page {name} is a product catalogue, but the site names no shop: its products have no address.',
            { name: found.name },
          )
      })
      .catch(() => {})
  // Story 573: a customer's sign-in through the shop, its tokens sealed.
  const shopProvider = config.memberIdentityProviders.find((p) => p.kind === 'shop')
  const shopSecret = usableSecretKey(config.secretKey)
  const customerSessions =
    commerce && shopProvider && shopSecret
      ? new ShopCustomerSessions({
          db,
          secretKey: shopSecret,
          connector: commerce,
          provider: shopProvider.oidc,
          sessionMinutes: config.memberSessionMinutes,
          log: (message) => log.warning('Shop sign-in: {message}', { message }),
        })
      : null
  // Story 570: the shop's handles, for catalogue addresses, the sitemap and renames.
  const commerceHandles = commerce
    ? new CommerceHandleIndex({
        db,
        shop: commerce,
        cache,
        instruct: () =>
          appendCacheInstruction(db, {
            kind: 'content',
            payload: { redirects: true },
            by: schema.nodeId,
          }),
      })
    : null

  /** The pages read anew; a worker builds them only when a job asks. */
  const built = async (): Promise<void> => {
    if (config.role === 'worker') return
    await cache
      .fresh()
      .catch((error: unknown) =>
        renderLog.error('Could not rebuild the published cache: {error}', { error }),
      )
  }
  const rebuilt = (): Promise<void> => {
    cache.invalidate()
    return built()
  }

  const poller = new CacheInstructionPoller({
    db,
    nodeId: schema.nodeId,
    nodeState: schema.nodeState,
    role: config.role,
    place: () => placeOf(config.siteDir),
    listed,
    ...(follower
      ? {
          follow: {
            settle: follower.settle,
            followed: async () => {
              schemaLog.info('Took up version {version}, published on another server', {
                version: schema.nodeState.version,
              })
              mediaCache.clear()
              await rebuilt()
            },
          },
        }
      : {}),
    // `schema` and `content` change what renders: schema alters property
    // definitions. `views` changes the code that renders it, which is a new
    // snapshot rather than anything in the published cache.
    onInstruction: (kind, payload) => {
      if (kind === 'extensions') {
        if (typeof payload.id === 'string') void settle(payload.id)
        else if (payload.jobs === true) hooks.onExtensionJobs?.()
        return
      }
      if (kind === 'public-files') return hooks.onSiteFiles?.('public')
      if (kind === 'inbox') {
        if (payload.releases === true) return hooks.onReleasesChanged?.()
        if (payload.searchSettings === true) return hooks.onSearchSettingsChanged?.()
        if (typeof payload.picture === 'string') return hooks.onPictureChanged?.(payload.picture)
        return payload.published === true ? hooks.onPublished?.() : hooks.onInboxChanged?.()
      }
      if (kind === 'commerce') {
        commerceCache?.expire(commerceItemsOf(payload))
        return
      }
      // A server behind the database keeps what it serves rather than rebuilding it
      // from data a newer release has written (story 636).
      if (kind === 'schema' && poller.behind) return
      if (kind !== 'components') return cache.invalidate()
      // The hash only says when to stop looking eagerly; the snapshot is always
      // of the bytes this node reads, so a superseded one is harmless.
      snapshots.announce(typeof payload.hash === 'string' ? payload.hash : undefined)
      snapshots.look()
      if (payload.middleware === true) void siteMiddleware.load()
      hooks.onSiteFiles?.('assets')
    },
    holding: {
      start: async (announcement) => {
        const held = hooks.holding
          ? await hooks.holding.start(announcement)
          : { pages: 0, bytes: 0, fallback: 'this server shows no pages' }
        await holdJobs(true)
        return held
      },
      stop: () => {
        hooks.holding?.stop()
        void holdJobs(false)
      },
    },
    onMissed: () => {
      void settingsMissed()
      void siteMiddleware.load()
      snapshots.announce()
      snapshots.look()
      hooks.onSiteFiles?.('assets')
      hooks.onSiteFiles?.('public')
    },
    onPutBack: () => {
      for (const { id } of bundlePackages) void settle(id)
      hooks.onReleasesChanged?.()
      hooks.onSearchSettingsChanged?.()
      hooks.onInboxChanged?.()
      hooks.onPublished?.()
    },
    // Behind the latest committed checkpoint: rebuilt now rather than on the next
    // read, so an idle node catches up and says so (story 174). A worker builds
    // the cache only when a job asks, so it only drops it.
    content: {
      served: () => cache.served(),
      covered: (checkpoint) => cache.covered(checkpoint),
      putBack: async () => {
        log.warning('The database was put back: this server serves what it holds from now')
        cache.putBack()
        await built()
      },
      behind: () => {
        // Already dropped by a change made here: the next reader rebuilds it and
        // waits, so a read after this node's own write is never answered stale.
        const dropped = cache.stale
        cache.invalidate()
        return dropped ? undefined : built()
      },
    },
    media: {
      apply: (change) => mediaCache.apply(change),
      clear: () => mediaCache.clear(),
    },
  })
  await poller.start(config.development ? 2_000 : 5_000)
  // Story 1339: also where no page is asked for, so that no other server takes its views for left over.
  const marking = setInterval(() => snapshots.mark(), MARK_MS)
  marking.unref()

  const claimProblems = await unknownClaimProperties(
    new ContentTypeRepository(db, { kind: 'member' }),
    config.memberIdentityProviders,
    config.memberRegistrationType,
  )
  if (claimProblems.length > 0) throw new Error(claimProblems.join('\n'))

  // Story 431: Unrestricted went with extensions' back-office code; a host still setting it is told.
  if (process.env.CROMBOLO_UNRESTRICTED_EXTENSIONS !== undefined)
    log.warning(
      'CROMBOLO_UNRESTRICTED_EXTENSIONS is retired and does nothing: extensions no longer run their own code in the back office, so there is no Unrestricted level to keep to the config.',
    )

  // Story 431: the site's sections, places, screens and routes, checked before any of it is served.
  const sectionProblems = siteBackOfficeProblems(config.backoffice, config.siteDir)
  if (sectionProblems.length > 0)
    throw new Error(`The site's back office cannot be mounted:\n- ${sectionProblems.join('\n- ')}`)

  // The API user `content.actAs` names must be there to act as (story 298).
  if (config.content?.actAs && !(await apiUserPrincipal(db, config.content.actAs)))
    throw new Error(
      `The config's content.actAs names "${config.content.actAs}", which is no API user's client id.`,
    )
  if (config.members?.actAs && !(await apiUserPrincipal(db, config.members.actAs)))
    throw new Error(
      `The config's members.actAs names "${config.members.actAs}", which is no API user's client id.`,
    )
  // Story 545: one client for the live site, which holds the members and their groups (444).
  const liveSite = liveSiteFor(config)
  const membersSource = membersSourceFor(config, {
    client: liveSite?.client,
    onGroups: liveGroupsFollowed(db, (error) =>
      log.warning('The live site’s renamed member groups were not followed: {error}', { error }),
    ),
  })
  const noGroups = membersSource ? [] : await unknownMemberGroups(db, config.members?.groups)
  if (noGroups.length > 0)
    log.error('{problem}', {
      problem: missingGroupWords({ in: 'code', name: 'members.groups', groups: noGroups }),
    })
  // Story 726: what a wrapped action writes off the live site, kept for the tester's visit.
  const scratch = createScratch({ db, secret: formSecret, secure: config.secureCookies })
  // Story 733: what a wrapped operation keeps with `whenIntercepted`'s scratch.
  interception.keepIn(scratchPorts(db, scratch))
  const siteMembersFor = membersSource
    ? createRemoteSiteMembers({ db, source: membersSource, groups: config.members?.groups })
    : createSiteMembers({
        db,
        nodeState: schema.nodeState,
        nodeId: schema.nodeId,
        actAs: config.members?.actAs,
        groups: config.members?.groups,
        registrationType: config.memberRegistrationType,
        scratch,
      })
  const scratchContent = {
    here: scratch.here,
    visiting: scratch.visiting,
    checks: operations.checks,
    checksIn: (workspace: Workspace) => operations.checksIn(workspace),
  }
  // Story 543: the site's code reads a locked site's content and never writes it.
  const siteContentLocked = () =>
    contentLocked(config)
      ? config.contentEditedAt?.trim()
        ? editedAtDetail(config.contentEditedAt.trim())
        : `${CONTENT_LOCKED.title}. ${CONTENT_LOCKED.detail}`
      : undefined
  // Story 738: where a cart checks out, which the server knows from the request.
  let checkoutAt: CheckoutAddress | undefined
  // Story 743: a workspace's pages in its own action, which the server knows.
  let cacheHere = (): PublishedCache => cache
  const definitionsHere = async () => {
    const workspace = workspaceInScope()
    return workspace ? workspaceDefinitions(db, workspace, config) : definitions.current()
  }
  const storeEntry = createSiteEntries({
    db,
    definitions: definitionsHere,
    refreshed: async () => {
      definitions.invalidate()
      return definitionsHere()
    },
    cache: () => cacheHere(),
    mediaFiles,
    secret: formSecret,
    scratch,
    extensionFields,
    development: config.development,
  })
  // Story 746: a workspace's views draw its own action's e-mails, which the server knows.
  let rendererHere = (): Renderer => renderer
  const sendsDeps = {
    db,
    email,
    mediaFiles,
    site: async () => ({
      name: (await hooks.siteName?.()) || config.siteName,
      url: config.applicationUrl,
    }),
    scratch,
    secretKey: config.secretKey,
    extensions: { function: extensionFields.function, fetch: extensionFetch, log: bundleLog },
  }
  const sending = sendsOwner(sendsDeps)
  const letGo: LetGo = async (sends, work) => {
    if (sends.length === 0) return
    await db.transaction((tx) => queueSends(tx, sends, work))
    wake('jobs')
  }
  const siteServicesFor = createSiteServices({
    db,
    cache,
    entries: storeEntry,
    sends: createSendsPort(sendsDeps),
    drawEmail: (alias, props) => rendererHere().renderEmail(alias, props),
    commerce: siteCommerce(
      commerceCache,
      commerce
        ? siteCarts(
            commerce,
            config.secureCookies,
            config.commerceMarkets,
            customerSessions,
            async (cartId, culture) => checkoutAt?.(cartId, culture),
          )
        : null,
      cache,
      config.commerceMarkets,
      undefined,
      customerSessions,
    ),
    members: siteMembersFor,
    content: createSiteContent({
      db,
      documents: operations.documents,
      documentsIn: (workspace) => operations.documentsIn(workspace),
      scratch: scratchContent,
      actAs: config.content?.actAs,
      nodeState: schema.nodeState,
      nodeId: schema.nodeId,
      locked: siteContentLocked,
    }),
    contentAs: (principal) =>
      createSiteContent({
        db,
        documents: operations.documents,
        documentsIn: (workspace) => operations.documentsIn(workspace),
        scratch: scratchContent,
        as: principal,
        nodeState: schema.nodeState,
        nodeId: schema.nodeId,
        locked: siteContentLocked,
      }),
    queries: createSiteQueries({ queries: config.queries, chain: siteChains[0] }),
    jobs: (queuedBy) => ({
      enqueue: async (name, payload) => {
        // Story 726: a job a wrapped action queues off the live site is listed, not queued.
        if (inScratch()) {
          recordIntercepted({ does: SCRATCH_JOB_WORDS, shows: name })
          return `${SCRATCH_JOB_PREFIX}${crypto.randomUUID()}`
        }
        // Story 733: thrown as `redirect()` is, since an id is all a job answers with.
        const temporary = await temporaryIn(db, scratch.visiting(), payload)
        if (temporary) throw Outcome.unprocessableContent([], temporaryRefusal(temporary))
        const work = heldSends()?.work ?? new EntryWork()
        const id = await jobRunner
          .jobsFor(SITE_OWNER, await queuedBy(), undefined, work)
          .enqueue(name, payload)
        watchedPost()?.queued.push(name)
        return id
      },
      status: async (id) =>
        id.startsWith(SCRATCH_JOB_PREFIX)
          ? undefined
          : jobRunner.jobsFor(SITE_OWNER, null).status(id),
    }),
  })
  // Story 745: what someone's decision on an entry runs, from the generation serving now.
  const entryDecisions = createEntryDecisions({
    db,
    forms: currentForms,
    definitions: () => definitions.current(),
    functions: () => currentActions()?.decisions ?? [],
    cache,
    storesOf: extensionFields.storesOf,
    wake: () => wake('jobs'),
  })
  const siteJobs = siteJobHandlers(config.jobs)
  siteJobs.set(ENTRY_DECIDED_JOB, entryDecisions.job)
  // Each content event the site handles runs as a site job (story 298).
  if (config.events && Object.keys(config.events).length > 0)
    siteJobs.set(SITE_EVENT_JOB, siteEventJob(config.events))
  /** Every owner with jobs: the site's given its tables and `site()` as a visitor; a bundle's, its capabilities for no caller. */
  const jobOwners = (): JobOwner[] => [
    // Core's own queued work: a large media branch's trash, move or delete (story 246).
    {
      id: CORE_JOB_OWNER,
      handlers: new Map<string, JobHandler>([
        ...(mediaJobHandlers(operations.media) as Map<string, JobHandler>),
        [
          TRANSLATION_SERVICE_JOB,
          (payload: { job: string; tries: number }, { job }: { job: JobInfo }) =>
            operations.translations.attempt(payload.job, payload.tries, job.id),
        ],
      ]),
      schedules: [],
      context: () => ({}),
      on: () => true,
    },
    {
      id: SITE_OWNER,
      handlers: siteJobs,
      events: Object.keys(config.events ?? {}),
      schedules: config.schedules ?? [],
      context: () => ({
        ...(siteChains[0] ? { db: databaseFor(siteChains[0]) } : {}),
        site: siteServicesFor(undefined)(),
      }),
      on: () => true,
    },
    ...config.bundles
      .filter((bundle) => bundle.jobs && Object.keys(bundle.jobs).length > 0)
      .map((bundle) => ({
        id: bundle.id,
        handlers: new Map(Object.entries(bundle.jobs ?? {})) as Map<string, JobHandler>,
        schedules: bundle.schedules ?? [],
        context: () => ({ bundle: bundles.jobContext(bundle.id) }),
        on: () => bundleGrants.isOn(bundle.id),
      })),
  ]

  const recycleBin = createBinExpiry({
    db,
    days: config.recycleBinDays,
    nodeId: schema.nodeId,
    nodeState: schema.nodeState,
    documents: operations.documents,
    media: operations.media,
    elements: operations.elements,
    webhooks,
    nudge: () => wake('events'),
  })
  // Story 1097: and what follows those files, now there is what does it.
  if (owns && !schema.compatibilityMode) {
    const after = afterFilesHands({
      db,
      nodeId: schema.nodeId,
      takeViews: () => snapshots.refresh(),
      publicChanged: () => hooks.onSiteFiles?.('public'),
      settingsPublished: () => hooks.onSearchSettingsChanged?.(),
      restartPending: (reason) => markRestartPending(config.siteDir, reason),
    })
    const { restart, ...most } = after.steps
    const publishes = publishHands(
      db,
      operations.conflicts,
      deletedMedia(db, mediaFiles, config.deletedMediaDays),
    )
    journal.register(MAIN_FILES, { steps: { ...most, ...publishes.steps } })
    await finishWork()
    journal.register(MAIN_FILES, { steps: { restart } })
  }
  // As it starts too, so the days are counted from the upgrade and not from an hour after it.
  if (!db.readOnly && owns)
    await recycleBin.begin().catch((error: unknown) =>
      log.error('Since when the recycle bin empties itself could not be noted: {error}', {
        error: String(error),
      }),
    )
  const personPictures = createPersonPictures(db, mediaFiles)
  const jobs = createBackgroundJobs({
    db,
    hasTemplate: (type) => renderer.templateOf(type) !== undefined,
    cache,
    dispatcher,
    eventRetentionDays: config.eventRetentionDays,
    nodeState: schema.nodeState,
    nodeId: schema.nodeId,
    versionCleanup: config.versionCleanup,
    auditRetentionDays: config.auditRetentionDays,
    removeOldSearches: (now) => removeOldSearches(db, config, now),
    extensionActivityDays: config.extensionActivityDays,
    deletedMedia: {
      ...deletedMedia(db, mediaFiles, config.deletedMediaDays),
      finish: operations.media.finishDeleting,
    },
    recycleBin,
    mediaFiles,
    sweepPictures: (stopped) => personPictures.sweep(stopped),
    settleMain: mainSettler(db, config),
    webhooks,
    contentNotifications: email
      ? createContentNotificationRunner({
          db,
          email,
          siteName: config.siteName,
          editUrl: (key) => documentEditUrl(config, key),
          backOffice: backOfficeUrl(config),
          comments: operations.comments,
        })
      : undefined,
    onDocumentChanged: (key) => hooks.onDocumentChanged?.(key),
    waiting: () => memory?.paused() ?? false,
  })

  // Story 699: with no limit known, nothing watches the memory.
  const memory: SiteMemory | undefined = createSiteMemory({
    db,
    config,
    nodeId: schema.nodeId,
    holding: () => poller.holding,
    busy: () => diagnostics.busy() || (hooks.changesInHand?.() ?? 0) > 0,
    extensions: () => extensionProcesses,
    dropCaches: () => mediaCache.clear(),
    resumeJobs: () => {
      jobs.resume()
      jobRunner.wake()
    },
    dispatch: () => wake('events'),
    ...hooks.memory,
  })

  let listening: (() => Promise<void>) | undefined

  /** Story 636: no job runs here while this server stands aside, as each reads the database. */
  let jobsRun = false
  async function holdJobs(hold: boolean) {
    if (!runsJobs(config) || (!hold && jobsRun)) return
    jobsRun = !hold
    if (hold) {
      await Promise.all([jobRunner.stop(), sendsRunner.stop()])
      await jobs.stop()
      commerceHandles?.stop()
      customerSessions?.stop()
    } else {
      jobs.start()
      commerceHandles?.start()
      customerSessions?.start()
      jobRunner.start()
      sendsRunner.start()
    }
  }
  // Where jobs are left to a worker: whether one is running them (decision 4).
  const workerWatch = createWorkerWatch({ db, config })
  // Story 623: two nodes serving the back office together too long are named.
  const backOfficeWatch = createBackOfficeWatch({ db, config })
  return {
    /** What each extension does, recorded for the Activity view (story 327). */
    activity,
    /** Stops one extension's process on this node, as removing it does (story 328). */
    async stopExtension(id: string) {
      await stopProcess(id)
    },
    /** Brings an extension up to date on this node alone. */
    settleExtension: settle,
    /**
     * An extension was granted, turned on or off, or removed (story 346): this
     * node brings it up to date, and tells the others to. Answers whether it runs here.
     */
    async extensionChanged(id: string): Promise<ExtensionRunning> {
      const now = await settle(id)
      await appendCacheInstruction(db, {
        kind: 'extensions',
        payload: { id },
        by: schema.nodeId,
      }).catch((error: unknown) =>
        log.error('Could not tell the other nodes about the extension {id}: {error}', {
          id,
          error: String(error),
        }),
      )
      return now
    },
    /** The server's route table, once it is built, for what an extension started later declares. */
    setRouteTable(table: LiveRouteTable) {
      routeTable = table
    },
    /** The server's own handler, which `api` calls through once the server is built (story 308). */
    setBundleDispatch(dispatch: (request: Request) => Promise<Response>) {
      bundleDispatch = dispatch
    },
    /** Story 743: the published pages of the site a request is answered from. */
    setCacheHere(here: () => PublishedCache) {
      cacheHere = here
    },
    /** Story 746: the views of the site a request is answered from. */
    setRendererHere(here: () => Renderer) {
      rendererHere = here
    },
    storeEntry,
    setCheckout(checkout: CheckoutAddress) {
      checkoutAt = checkout
    },
    diagnostics,
    extensions,
    paths,
    owns,
    bundlePackages,
    chains,
    siteChains,
    db,
    seededAdminPassword,
    bundleGrants,
    jobRunner,
    sendsRunner,
    /** Queues what an action or a route asked to send, once it stands (story 746). */
    letGo,
    /** Story 727: the site's rule for where to intercept, and its workspaces' facts. */
    interception,
    schema,
    definitions,
    formSecret,
    scratch,
    publishedSource,
    mediaCache,
    cacheOptions,
    cache,
    afterSync,
    urlChange,
    snapshots,
    /** The server actions of the generation serving now (story 644). */
    currentActions,
    /** The routes of the generation serving now, the same list until it changes (story 767). */
    currentRoutes,
    /** Story 767: the site's routes were these files changed, and what would refuse them. */
    tryRoutes: (changes: ReadonlyMap<string, string | null>) =>
      snapshots.trial(changes, ({ dir }) => routes.read(dir)),
    /** Story 770: the middleware the generation serving now has, and what is turned off. */
    siteMiddleware,
    /** Story 770: the site's middleware were these files changed, and what would refuse it. */
    tryMiddleware: (changes: ReadonlyMap<string, string | null>) =>
      snapshots.trial(changes, ({ dir }) => middleware.read(dir)),
    /** What the forms of the generation serving now say (story 741). */
    currentForms,
    /** What a decision on an entry runs, and what of it has failed (story 745). */
    entryDecisions,
    /** Stops what the serving generation's actions, routes and middleware started, as the node stops. */
    disposeActions: async () => {
      const dir = snapshots.directory()
      if (!dir) return
      await actions.retire(dir)
      await routes.retire(dir)
      await middleware.retire(dir)
    },
    renderer,
    mediaStore,
    email,
    /** The site's commerce platform, every call bounded; null when it names none (story 565). */
    commerce,
    /** What pages read from the shop, kept by this node; null with no shop (story 568). */
    commerceCache,
    /** The shop's handles (story 570); null with no shop. */
    commerceHandles,
    /** Story 573: the shop's sign-ins, when members sign in through the shop. */
    customerSessions,
    notifier,
    mediaFiles,
    webhooks,
    dispatcher,
    contentEvents,
    operations,
    /** Work that stopped partway, finished as a server starts and each minute (story 1097). */
    journal,
    bundles,
    /** Each bundle's declared media folders, as resolved at boot (story 198). */
    bundleMediaFolders: () => bundleMediaFolders,
    poller,
    siteServicesFor,
    /** Story 742: what a form's post keeps its entry in. */
    formEntries: storeEntry.forms,
    /** Story 444: the site that holds this site's members, when another does. */
    membersSource,
    /** Story 545: the live site's one client, when one is named. */
    liveSite,
    jobs,
    personPictures,
    /** What this node does as it nears its memory limit (story 699); undefined where none is known. */
    memory,
    wake,
    workerWatch,
    backOfficeWatch,
    /** Whether this node runs the jobs: an owner unless told not to, and a worker always. */
    runsJobs: runsJobs(config),
    /**
     * Starts the jobs where this node runs them. A worker also listens for the
     * writes that leave it work, so it runs them at once rather than at its next
     * poll; Postgres only, as a worker is.
     */
    async startJobs(): Promise<void> {
      // Started while an upgrade is announced, it holds from the start (story 966).
      if (await readHoldingAnnouncement(db)) await poller.poll()
      await settingsMissed()
      backOfficeWatch.start()
      if (!runsJobs(config)) {
        if (!hooks.besideSite) workerWatch.start()
        return
      }
      if (!poller.holding) await holdJobs(false)
      if (config.role === 'worker')
        listening = await listenForJobs(db, (work) => {
          if (poller.holding) return
          if (work === 'events') void jobs.runEvents().catch(() => {})
          else if (work === 'search') jobs.kickSearchIndexing()
          else wakeRunners()
        })
    },
    /** Installs the packages a publish or an undo left to install (story 1220). */
    installPackages: () => installPackages(db, config.siteDir, { signal: stopping.signal }),
    packagesSaid: () => packagesSaid(db, config.siteDir, stopping.signal),
    /** Gives up the packages being tried before a publish, or installed after one (story 1220). */
    stopTrials: () => stopping.abort(),
    /** Stops listening, the jobs and the runner, letting what is running finish or go back; then the extensions' processes. */
    async stopJobs(): Promise<void> {
      await memory?.stop()
      workerWatch.stop()
      backOfficeWatch.stop()
      await listening?.()
      listening = undefined
      await Promise.all([jobRunner.stop(), sendsRunner.stop()])
      await jobs.stop()
      // One starting as this node closes would be missed below, and run on (story 1287).
      closing = true
      clearInterval(marking)
      await Promise.all(settling.values())
      await Promise.all([...extensionProcesses, ...retiring].map((process) => process.stop()))
      await activity.stop()
      await commerceFailures?.stop()
      commerceHandles?.stop()
      customerSessions?.stop()
    },
    /** The extensions that are granted but could not start, and why (story 311). */
    failedExtensions,
    /** The extensions' components, which render in their processes (story 312). */
    extensionComponents,
    extensionFields,
  }
}

export type Core = Awaited<ReturnType<typeof createCore>>
