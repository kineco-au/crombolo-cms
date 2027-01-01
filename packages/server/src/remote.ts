/**
 * The remote protocol, version 1 (story 107): this server answering a
 * developer's `crombolo` — discovery, its one environment, pulls and pushes of
 * whole-site files as jobs, media by reference, and approval of protected
 * pushes. The contract is `docs/remote-protocol.md`; this is the reference
 * implementation of it.
 *
 * Off unless `remote.enabled`. A job runs in-process on the node that took the
 * request, its state in `remote_job` so any node can answer a poll, its file in
 * the media store so any node can serve the download. A node that stops leaves
 * its job's heartbeat to go stale, and the job is then reported failed.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { AuthStore, DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import type { DocumentOperations, ElementOperations, MediaOperations } from '@crombolo/content'
import { mayOpenPage, userActor } from '@crombolo/content'
import {
  EXPLICIT_PERMISSIONS,
  managementApiPath,
  ObjectTypes,
  RemotePermissions,
  type RemoteVerb,
  trustedAreasOf,
} from '@crombolo/core'
import {
  AuditLog,
  auditRecord,
  type Db,
  describeRefFailure,
  InTheWayError,
  looksLikeKey,
  mediaVaries,
  type RemoteJob,
  RemoteJobRepository,
  RemoteTrustRepository,
  readWorkflows,
  TransferRunRepository,
  type TrustRule,
  type TrustRuleInput,
  type UserGroupRecord,
  UserGroupRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import type { SiteSearchPort } from '@crombolo/render'
import {
  BUNDLE_FORMAT_VERSION,
  type ContentSet,
  isResolution,
  isRevertResolution,
  MEDIA_LANGUAGES,
  type NodeResolutions,
  OLDEST_BUNDLE_FORMAT_VERSION,
  PLAIN_BUNDLE_FORMAT_VERSION,
  REVERT_RESOLUTIONS,
  type Resolution,
  type RevertResolution,
  revertResolutionsFor,
  rulesLeftBy,
  type SaidAccess,
  type SaidLive,
  takenDownBy,
} from '@crombolo/transfer'
import { createNodeLookup } from './access.ts'
import { readAuditPageQuery, recordAudit } from './adapters/audit.ts'
import type { MemberPortOptions } from './adapters/members.ts'
import { createUserPorts } from './adapters/users.ts'
import { ANALYTICS, type AnalyticsHost } from './analytics.ts'
import { askedBySignedIn } from './answer-limits.ts'
import type { Approvals } from './approvals.ts'
import { workflowsSwitchFor } from './approvals-api.ts'
import { type BundleAdmin, settingsIn } from './bundle-admin.ts'
import { userKeyOf } from './bundle-api.ts'
import { codeChanges, codeHere, installedCode, planCode } from './bundle-code-install.ts'
import {
  carriesUnheld,
  checkBundleContent,
  heldByChange,
  installBundleContent,
  type ResolvedBundle,
  readBundle,
  sectionsOf,
} from './bundle-install.ts'
import {
  type CarriedSections,
  carriesSections,
  componentChanges,
  groupChanges,
  leavesHere,
  migrationChanges,
  type SectionFile,
  stylesheetCodeChanges,
  swappedSections,
} from './bundle-sections.ts'
import { CHANGE_JOBS, type ChangeJobs } from './change-jobs.ts'
import { codeLeftOut } from './code-taken.ts'
import {
  type CromboloConfig,
  contentFilesLocked,
  contentLocked,
  REMOTE_ACCESS_LEVELS,
  type RemoteAccess,
} from './config.ts'
import { PAGES_NEEDED } from './content-commands/library.ts'
import { mayOpen, resolveWithin } from './content-commands/reach.ts'
import { answerContentQuery, contentQueryScope } from './content-query.ts'
import { CONTENT_INSPECT, type DeveloperTools } from './developer-tools.ts'
import type { EmailPort } from './email.ts'
import { entryFormsOf } from './entry-forms.ts'
import { hostOf } from './extension-handler.ts'
import { EXTENSION_JOBS, EXTENSION_OFFER } from './extension-jobs.ts'
import { entryAccess } from './form-entries-api.ts'
import { FORM_ENTRIES_HELD, FORM_ENTRIES_WORDED } from './form-entries-remote.ts'
import {
  createFormEntryRoutes as createEntryRoutes,
  type FormEntryRoutesOptions,
} from './form-entries-routes.ts'
import { GROUPS_NEED_ADMINISTRATOR, mayChangeGroups } from './group-files.ts'
import type { HoldingCopy } from './holding-page.ts'
import { HOST_DEFINITIONS } from './host-definitions.ts'
import { createHostedGroups, type HostedGroupsOptions } from './hosted-groups.ts'
import { filesToDelete } from './import-deletes.ts'
import { BUNDLE_OPTIONS, importOptions } from './import-options.ts'
import {
  type ImportAsked,
  type ImportStageOutcome,
  ImportStagingRefused,
  type ImportToStage,
} from './import-staging.ts'
import { answerInbox, createInbox, INBOX, INBOX_FILTERS, INBOX_TRANSLATIONS } from './inbox.ts'
import { BEAT_SECONDS, jobStands, silentSince } from './job-decisions.ts'
import { LANGUAGE_DELETION, type LanguageDeletionHost } from './language-deletion.ts'
import { letGo } from './let-go.ts'
import type { InstallOutcome } from './marketplace.ts'
import { MediaFileStore, mediaStoreFor } from './media-files.ts'
import { type MediaStore, streamOf } from './media-store.ts'
import { siteMemberPorts } from './member-admin.ts'
import { LIVE_SITE_CAPABILITY, type MembersSource } from './members-remote.ts'
import {
  COMPONENT_MIDDLEWARE,
  COMPONENT_MIDDLEWARE_WORKSPACES,
  type MiddlewareSwitch,
} from './middleware-api.ts'
import type { PageComments } from './page-comments.ts'
import {
  COMMENT_HANDLES,
  COMMENTS,
  createPageCommentRoutes,
  WORKSPACE_COMMENTS,
} from './page-comments-routes.ts'
import { isPersonPicture } from './person-pictures.ts'
import { describeProvenance, provenanceProblem, verifyProvenance } from './provenance.ts'
import { CODE_LEFT_OUT, installsRefused } from './published-code.ts'
import { createApprovalRoutes } from './remote-approvals.ts'
import { createBackgroundJobRoutes } from './remote-background-jobs.ts'
import {
  type ChangeRouteOptions,
  createChangeRoutes,
  mayApplyChanges,
  streamBody,
} from './remote-changes.ts'
import { createCiSignIn, readRuleInput, trustedIssuers, unverifiedIssuer } from './remote-ci.ts'
import { CONTENT_CAPABILITIES, type RemoteContentHost } from './remote-content.ts'
import type { RemoteContext } from './remote-context.ts'
import { createExtensionActivityRoutes } from './remote-extension-activity.ts'
import { createFormEntryRoutes, type FormEntryRouteOptions } from './remote-form-entries.ts'
import { createMediaLibraryRoutes } from './remote-media-library.ts'
import { createMemberRoutes } from './remote-members.ts'
import { createMembersFileRoutes } from './remote-members-file.ts'
import { createMembersHeldRoutes } from './remote-members-held.ts'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from './remote-paths.ts'
import type { PeopleExchange } from './remote-people.ts'
import { createPublishedRoutes } from './remote-published.ts'
import { createReceivedRoutes } from './remote-received.ts'
import { createSchemaRoutes, type SchemaRouteOptions } from './remote-schema.ts'
import { createSearchIndexRoutes } from './remote-search-indexes.ts'
import { type RemoteSeoHost, SEO_SETTINGS } from './remote-seo.ts'
import { answerSiteSearch, SITE_SEARCH } from './remote-site-search.ts'
import { createUndoRoutes, type UndoRouteOptions } from './remote-undo.ts'
import { createUserRoutes } from './remote-users.ts'
import { type RemoteWebhooksHost, WEBHOOKS } from './remote-webhooks.ts'
import { createWorkspaceRoutes, type WorkspaceRouteOptions } from './remote-workspaces.ts'
import { finishReverts, revertImport } from './revert-import.ts'
import {
  any,
  lockGate,
  mount,
  type RouteTable,
  read,
  routeTable,
  write,
  writes,
} from './route-table.ts'
import { askFor, inTheWayOfJob } from './scheduled-in-main.ts'
import { mayWriteDefinitions } from './schema-follow.ts'
import { publishSchema, type SchemaStore } from './schema-store.ts'
import { openSecret, sealSecret, usableSecretKey } from './secrets.ts'
import type { SettingsScope } from './settings-edits.ts'
import { exportSite } from './site-file.ts'
import { packagesWaiting } from './site-packages.ts'
import { replaceSummary, siteUsed } from './site-replace.ts'
import { SITE_SEARCHES, type SiteSearchesHost } from './site-searches.ts'
import { createSiteTablesRoutes, type TablesSource } from './site-tables.ts'
import { sitesOwnKind } from './sites-own.ts'
import {
  asStagingUnavailable,
  assertMayStage,
  problemBody,
  StagingUnavailable,
  stagingProblem,
} from './staging-unavailable.ts'
import { SYNONYMS, type SynonymsHost } from './synonyms.ts'
import { extractTarball } from './tar.ts'
import type { Translations } from './translation.ts'
import {
  createTranslationRoutes,
  TRANSLATION,
  TRANSLATION_NAMED,
  TRANSLATION_SERVICE,
} from './translation-routes.ts'
import { LIBRARY_RECYCLE_BIN } from './undo.ts'
import { takesUpTo } from './upload-limit.ts'
import type { UserPorts } from './user-admin.ts'
import { workspaceHeaderOf } from './workspace-header.ts'
import { lockedRefusal, mayUse, sentReadOnly, takenWholeByCommand } from './workspaces.ts'

/** A pull or a push: a change's job is read at `changes/jobs/{id}`, by its own person alone. */
const isTransferJob = (job: RemoteJob) => job.kind === 'pull' || job.kind === 'push'

export const REMOTE_PROTOCOL_VERSION = '1'
export { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH }

/** How long a finished job's file stays downloadable, and its row with it. */
const JOB_FILE_SECONDS = 60 * 60
/** How long a protected push may wait for its approval. */
const APPROVAL_SECONDS = 24 * 60 * 60
const MIN_PASSPHRASE = 12
const MAX_LINKS = 500
const POLL_SECONDS = 2

export interface RemoteOptions {
  db: Db
  config: CromboloConfig
  authenticate(request: Request): Promise<Principal | undefined>
  /** Story 636: the holding pages as this server would collect them for an upgrade. */
  holdingPages?: () => Promise<HoldingCopy>
  /** Story 364: a back-office provider's token exchanged for a sign-in as the person it names. */
  people?: PeopleExchange
  /**
   * Told once a push has landed, so this node's published cache is rebuilt: the
   * import's cache instruction carries this node's id, and a node skips its own.
   */
  /** After a push, an apply or a revert: awaited, so the answer comes after what it changed renders. */
  onApplied?(): void | Promise<void>
  /** Story 695: stages a bundle carrying what a workflow covers, as this person, and sends it. */
  stager?(
    principal: Principal,
    asked: ImportAsked,
  ): (input: ImportToStage) => Promise<ImportStageOutcome>
  /** A new server from the supervising `crombolo start`, once it is healthy (story 241). */
  /** A visitor's search of the published pages (story 588). */
  siteSearch?: SiteSearchPort
  /** What visitors search for (story 603). */
  siteSearches?: SiteSearchesHost
  /** Story 770: turning the site's middleware off and on. */
  middlewareSwitch?: MiddlewareSwitch
  /** Story 602: the analytics tool's setup and figures. */
  analytics?: AnalyticsHost
  synonyms?: SynonymsHost
  /** Story 839: a language deleted with all it holds, for `crombolo languages remove`. */
  languageDeletion?: LanguageDeletionHost
  /** Story 799: what drew a page, for `crombolo content inspect`. */
  developerTools?: () => DeveloperTools
  /** Story 708: the environment's webhooks, for `crombolo webhooks`. */
  webhooks?: RemoteWebhooksHost
  /** Story 852: the search and sharing values, for `crombolo seo`. */
  seo?: RemoteSeoHost
  /** Story 831: the commands that change content. */
  content?: RemoteContentHost
  /** Something was queued for search to index. */
  onSearchQueued?: () => void
  restart?: () => Promise<RestartOutcome>
  /** How the last one went (story 718), for whoever asked a server that stopped for it. */
  lastRestart?: () => LastRestart | undefined
  /** Installed bundles (story 241); absent where this node does not manage them. */
  bundles?: BundleAdmin
  /**
   * The content and media operations, for undoing a change (story 353), and the approvals
   * engine, for page approvals (story 240); absent, those routes are not offered.
   */
  operations?: {
    documents: DocumentOperations
    /** Story 683: a workspace's own, for a request its header names. */
    documentsIn?: (workspace: Workspace) => DocumentOperations
    media: MediaOperations
    /** Story 845: a workspace's own, for an import its header names. */
    mediaIn?: (workspace: Workspace) => MediaOperations
    /** Story 592: a Library item's history rolled back as a page's is. */
    elements?: ElementOperations
    /** Story 1120: a workspace's own, for a history its header names. */
    elementsIn?: (workspace: Workspace) => ElementOperations
    approvals?: Approvals
    /** Story 583: comments on pages. */
    comments?: PageComments
    /** Story 585: pages sent for translation. */
    translations?: Translations
  }
  /** Story 243: the site's forms, for form entries; absent, those routes are not offered. */
  formEntries?: Pick<FormEntryRouteOptions, 'entryForms' | 'store' | 'knownLanguage' | 'files'> &
    Pick<FormEntryRoutesOptions, 'mediaFile' | 'decisions'>
  /** The server's own schema state, so a node behind the database writes no members. */
  nodeState?: MemberPortOptions['nodeState']
  /** Story 282: the site's e-mail, for a member's reset link. */
  email?: () => EmailPort | undefined
  /** Story 448: the client for the site that holds the members, when another does (story 444). */
  membersSource?: MembersSource
  /** Told once who may see pages changed here (story 166), so this node draws them again. */
  onAccessChange?: () => void
  /** The server's own user ports, as the Users section uses them; absent, made over the database. */
  userPorts?: () => Pick<UserPorts, 'users' | 'groups'> | undefined
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  handover?: HostedGroupsOptions['handover']
  /** When this node began waiting for a background worker that is not running (story 223), or null. */
  jobsWaitingSince?: () => string | null
  /** The extension activity recorder's flush and the counts' window (story 362); absent, those routes are not offered. */
  activity?: { flush(): Promise<void>; days: number }
  /** Told after a media item's permissions change here (story 355), for this node's media cache. */
  onMediaAccessChange?(key: string): void | Promise<void>
  /** Story 544: where a settings request works. */
  settingsScope?: SettingsScope
  /** The site's schema files, read and changed by the definition (story 374); absent, those routes are not offered. */
  schema?: SchemaRouteOptions['transfer']
  /** Story 684: the gate a workflow naming types and code or settings holds Main's files by. */
  kindsInMain?: SchemaRouteOptions['kindsInMain']
  /** The workspace routes, for a host to merge one (story 380); absent, that route is not offered. */
  workspaces?: WorkspaceRouteOptions['workspaces']
  /** Moving changes between sites (story 383): absent where workspaces are off. */
  changes?: ChangeRouteOptions['changes']
  linked?: ChangeRouteOptions['linked']
  closedTo: ChangeRouteOptions['closedTo']
  closedInChange: ChangeRouteOptions['closedInChange']
  /** A change's detail and revert (story 386). */
  changeRoutes?: ChangeRouteOptions['changeRoutes']
  /** Story 1257: changes made, published and undone as jobs. */
  changeJobs?: ChangeJobs
  /** Story 549: the site's own tables and its extensions', for its working copy's Data. */
  siteTables?: TablesSource
}

/** What a supervised restart came to: the new server serving, or why the old one still is. */
/** What of a deploy was written beside its change. */
interface DeployedRest {
  runId: string | null
  code: { written: number } | null
  problems: string[]
}

export interface RestartOutcome {
  ok: boolean
  reason?: string
  /** This server stops first, and a new one starts: how it went is the next restart after this. */
  since?: string
}

/** How the last restart went, as the supervisor wrote it. */
export interface LastRestart {
  at: string
  ok: boolean
  reason?: string
}

export interface Remote {
  /** Answers a remote path, or undefined when the path is not one. */
  handle(request: Request, url: URL): Promise<Response | undefined>
  /** A request as someone already known, on this site, as a local command makes it (story 386). */
  handleAs(request: Request, url: URL, principal: Principal): Promise<Response | undefined>
  /** Who a request is from, by a CI token or as the back office knows them; nobody where it is no remote. */
  personOf(request: Request): Promise<Principal | undefined>
  /** Whether a request is an upload the remote takes beyond the usual body limit. */
  isUpload(request: Request, url: URL): boolean
  /**
   * The trust rules (story 160), for the back office's CI access screen, which
   * calls them under its own path: `rest` is `trust` or `trust/<key>[/<verb>]`.
   */
  trust(request: Request, principal: Principal, rest: string): Promise<Response>
  /** Every route under the remote's API path, for `listRoutes` (story 543). */
  readonly routes: RouteTable<RemoteContext>
}

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
  /** Each conflict with one scheduled before it (story 789). */
  conflicts?: unknown[]
}

const problem = (status: number, body: Problem) =>
  new Response(JSON.stringify({ status, ...body }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  })

/** An administrator holds every remote permission but those a group has to name (story 241). */
export const may = (principal: Principal, verb: RemoteVerb) =>
  (principal.isAdmin && !EXPLICIT_PERMISSIONS.has(verb)) || principal.permissions.includes(verb)

/** Who may read the audit log: whoever has its dashboard, in Settings. */
const mayReadAudit = (principal: Principal) => hasSection(principal, 'settings')

/** A cookie-authenticated write must come from this site; a bearer token is a client's own. */
/** What a request answers the questions of an undo; undefined where an answer is none of them. */
export function answersOf({
  resolutions,
  resolveAll,
}: Record<string, unknown>):
  | { resolutions: Record<string, RevertResolution>; resolveAll?: RevertResolution }
  | undefined {
  const known = (value: unknown): value is RevertResolution =>
    typeof value === 'string' && isRevertResolution(value)
  const given = typeof resolutions === 'object' && resolutions !== null ? resolutions : {}
  const each = Object.entries(given).flatMap(([key, value]) =>
    known(value) ? [[key, value] as const] : [],
  )
  if (each.length < Object.keys(given).length) return undefined
  if (resolveAll !== undefined && !known(resolveAll)) return undefined
  return {
    resolutions: Object.fromEntries(each),
    ...(resolveAll !== undefined ? { resolveAll } : {}),
  }
}

const fromThisSiteOrBearer = (request: Request) => {
  if (request.headers.get('authorization')?.toLowerCase().startsWith('bearer ')) return true
  const site = request.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  const origin = request.headers.get('origin')
  return !origin || origin === new URL(request.url).origin
}

/** The media store key of a job's file. */
const jobFileKey = (id: string, name: string) => `.remote/${id}/${name}`

async function sha256Of(path: string): Promise<{ sha256: string; size: number }> {
  const hasher = createHash('sha256')
  let size = 0
  for await (const chunk of Bun.file(path).stream()) {
    hasher.update(chunk)
    size += chunk.length
  }
  return { sha256: hasher.digest('hex'), size }
}

export function createRemote(options: RemoteOptions): Remote {
  const { db, config } = options
  const settings = config.remote
  // Story 543: a locked site refuses a content write, whichever route it comes by.
  const gate = lockGate(
    () => contentLocked(config),
    () => lockedRefusal(config.contentEditedAt ?? null),
  )
  const jobs = new RemoteJobRepository(db)
  const secretKey = usableSecretKey(config.secretKey)
  let storePromise: Promise<MediaStore> | undefined
  const store = () => {
    storePromise ??= mediaStoreFor(config)
    return storePromise
  }

  const environment = () => ({
    id: settings.environment,
    name: settings.environment,
    protected: settings.protected,
    access: level,
  })

  /** What the site takes (story 167): each level the ones before it and more. */
  const level: RemoteAccess = settings.access ?? (settings.enabled ? 'all' : 'off')
  // A local command's own request (story 386): every level, with the remote off as well.
  const local = new AsyncLocalStorage<boolean>()
  const atLeast = (wanted: RemoteAccess) =>
    local.getStore() === true ||
    REMOTE_ACCESS_LEVELS.indexOf(level) >= REMOTE_ACCESS_LEVELS.indexOf(wanted)
  const notAtLevel = (wanted: RemoteAccess, what: string) =>
    problem(403, {
      code: 'access-level',
      title: `This site does not take ${what}`,
      detail: `Its CROMBOLO_REMOTE_ACCESS is ${level}; ${what} need ${wanted}.`,
    })

  /** Who may change this site's content: Push, and PushProtected where it is protected. */
  const mayChange = (principal: Principal) =>
    may(principal, RemotePermissions.Push) &&
    (!settings.protected || may(principal, RemotePermissions.PushProtected))

  // Under the back office, as the editor's own API calls are; a command line
  // follows these addresses rather than building its own.
  const managementApi = managementApiPath(config.backOfficePath.replace(/\/+$/, ''))
  const discovery = async (origin: string) => ({
    protocol: 'crombolo-remote',
    versions: [REMOTE_PROTOCOL_VERSION],
    // The bundle formats this site reads, oldest and newest (story 306).
    // Story 581: a release before 0.113.0 pulls from a site that writes nothing newer than it reads.
    bundleFormats: [
      OLDEST_BUNDLE_FORMAT_VERSION,
      (await mediaVaries(db)) ? BUNDLE_FORMAT_VERSION : PLAIN_BUNDLE_FORMAT_VERSION,
    ],
    name: config.siteName,
    api: `${origin}${REMOTE_API_PATH}`,
    auth: {
      deviceAuthorization: `${origin}${managementApi}/security/back-office/device`,
      token: `${origin}${managementApi}/security/back-office/token`,
      clientId: REMOTE_CLIENT_ID,
      grantType: DEVICE_CODE_GRANT,
      // Story 160: a CI job's identity token, exchanged for a token acting as a trust rule.
      ci: ci.discovery(origin, `${origin}${REMOTE_API_PATH}`),
      // Story 364: a person's token from one of this site's own back-office providers.
      ...(await (async () => {
        const people = await options.people?.discovery(origin, `${origin}${REMOTE_API_PATH}`)
        return people ? { people } : {}
      })()),
    },
    capabilities: [
      ...(atLeast('content') ? ['bundle-apply'] : []),
      'ci-sign-in',
      LIVE_SITE_CAPABILITY,
      'media-fetch',
      MEDIA_LANGUAGES,
      HOST_DEFINITIONS,
      'push-check',
      'audit',
      'content-query',
      ...(options.siteSearch ? [SITE_SEARCH] : []),
      ...(options.holdingPages ? ['holding-pages'] : []),
      ...(options.siteSearches ? [SITE_SEARCHES] : []),
      ...(options.middlewareSwitch ? [COMPONENT_MIDDLEWARE, COMPONENT_MIDDLEWARE_WORKSPACES] : []),
      ...(options.analytics ? [ANALYTICS] : []),
      ...(options.synonyms ? [SYNONYMS] : []),
      ...(options.languageDeletion ? [LANGUAGE_DELETION] : []),
      ...(options.webhooks ? [WEBHOOKS] : []),
      ...(options.seo ? [SEO_SETTINGS] : []),
      ...(options.content ? CONTENT_CAPABILITIES : []),
      ...(options.developerTools ? [CONTENT_INSPECT] : []),
      ...searchIndexRoutes.capabilities,
      ...(options.operations ? ['content-history', 'recycle-bin'] : []),
      ...(options.operations?.elements ? [LIBRARY_RECYCLE_BIN] : []),
      ...(approvalRoutes?.capabilities ?? []),
      ...(formEntryRoutes?.capabilities ?? []),
      ...(entriesHeldRoutes ? [FORM_ENTRIES_HELD, FORM_ENTRIES_WORDED] : []),
      INBOX,
      INBOX_FILTERS,
      INBOX_TRANSLATIONS,
      ...(commentRoutes ? [COMMENTS, COMMENT_HANDLES] : []),
      ...(commentRoutes ? [WORKSPACE_COMMENTS] : []),
      ...(translationRoutes ? [TRANSLATION, TRANSLATION_NAMED, TRANSLATION_SERVICE] : []),
      ...memberRoutes.capabilities,
      ...(membersHeldRoutes?.capabilities ?? []),
      ...membersFileRoutes.capabilities,
      ...userRoutes.capabilities,
      ...backgroundJobRoutes.capabilities,
      ...(activityRoutes?.capabilities ?? []),
      ...(mediaLibraryRoutes?.capabilities ?? []),
      ...publishedRoutes.capabilities,
      ...receivedRoutes.capabilities,
      ...(siteTablesRoutes?.capabilities ?? []),
      ...(schemaRoutes?.capabilities() ?? []),
      ...(workspaceRoutes?.capabilities() ?? []),
      ...(changeRoutes?.capabilities() ?? []),
      ...(options.changeJobs && changeRoutes?.capabilities().length && atLeast('content')
        ? [CHANGE_JOBS]
        : []),
      ...(settings.approvals ? ['approvals'] : []),
      ...(options.bundles && atLeast('read')
        ? ['bundle-manage', EXTENSION_JOBS, EXTENSION_OFFER]
        : []),
      ...(options.restart && atLeast('all') ? ['restart'] : []),
    ],
    environments: [environment()],
    // Story 370: a guide for agents working on a site from here.
    ...(settings.agentsGuide ? { agents: { guide: settings.agentsGuide } } : {}),
  })

  /** Where a CI principal's run was, for its audit rows: repository, ref and run. */
  const ciRun = (principal: Principal) => {
    const c = principal.ci?.claims
    if (!c) return ''
    const ref = c.ref
      ? ` ${c.refType ?? 'ref'} ${c.ref}`
      : c.environment
        ? ` environment ${c.environment}`
        : ''
    return ` (CI: ${c.repository}${ref}${c.run ? `, run ${c.run}` : ''})`
  }

  const audit = (principal: Principal, request: Request, action: string, detail: string) =>
    recordAudit(db, {
      category: 'system',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'RemoteEnvironment',
      entityName: settings.environment,
      ipAddress: null,
      forwardedFor: request.headers.get('x-forwarded-for'),
      detail: `${detail}${ciRun(principal)}`,
    })

  const undoIn = (operations: UndoRouteOptions['operations'], workspace?: Workspace) =>
    createUndoRoutes({
      db,
      recycleBinDays: options.config.recycleBinDays,
      operations,
      problem,
      levelRefusal: () =>
        atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
      ...(workspace ? { workspace: () => workspace.id } : {}),
    })
  const undo = options.operations ? undoIn(options.operations) : undefined
  /** Story 1120: the same, a page's or Library item's history in the workspace the request names. */
  const undoRoutes: RouteTable<RemoteContext> | undefined = undo && {
    entries: undo.routes.entries,
    async handle(request, path, context, gate) {
      const { operations } = options
      const { documentsIn, elementsIn } = operations ?? {}
      const named =
        operations && documentsIn && elementsIn && path.startsWith('content/')
          ? await namedWorkspace(request, context.principal)
          : undefined
      if (named instanceof Response) return named
      const { routes } =
        named && operations && documentsIn && elementsIn
          ? undoIn(
              { ...operations, documents: documentsIn(named), elements: elementsIn(named) },
              named,
            )
          : undo
      return routes.handle(request, path, context, gate)
    },
  }

  // Story 240: approvals, as the Inbox decides them; workspaces only since story 692.
  const approvalRoutes = options.operations?.approvals
    ? createApprovalRoutes({
        db,
        // Story 664: a workspace sent for approval, where workspaces are on.
        workspaceRequests: () => options.workspaces?.()?.requests,
        // Story 687: workflows turned off and on, from the command line.
        workflowsSwitch: () =>
          workflowsSwitchFor({
            db,
            schemaDir: config.schemaDir,
            componentsDir: config.componentsDir,
            codeLocked: contentFilesLocked(config),
            writable: mayWriteDefinitions(config),
            requests: () => options.workspaces?.()?.requests,
            onChanged: config.schemaStore
              ? async () => {
                  await publishSchema(config.schemaStore as SchemaStore, config.schemaDir)
                }
              : undefined,
          }),
        lockedRefusal: (workspace) =>
          contentLocked(config) && !workspace.stagedChanges
            ? lockedRefusal(config.contentEditedAt ?? null)
            : undefined,
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
      })
    : undefined

  // Story 243: form entries, as Forms → Entries reads and deletes them.
  const entryReviews = options.formEntries && createEntryRoutes({ db, ...options.formEntries })
  const formEntryRoutes = options.formEntries
    ? createFormEntryRoutes({
        db,
        ...options.formEntries,
        decide: entryReviews?.decide,
        retry: options.formEntries.decisions && entryReviews?.retry,
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
      })
    : undefined

  // Story 583: comments on pages, as the page's Comments panel has them.
  const commentRoutes = options.operations?.comments
    ? createPageCommentRoutes({
        comments: options.operations.comments,
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
      })
    : undefined

  // Story 585: as the back office's Translations screen has them.
  const translationRoutes = options.operations?.translations
    ? createTranslationRoutes({
        translations: options.operations.translations,
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
      })
    : undefined

  // Story 595: what waits on the person asking.
  const inbox = createInbox({
    db,
    approvals: options.operations?.approvals,
    workspaceRequests: () => options.workspaces?.()?.requests,
    publishRequests: () => options.workspaces?.()?.asking,
    comments: options.operations?.comments,
    translations: options.operations?.translations,
    forms: async () => (await options.formEntries?.entryForms()) ?? entryFormsOf([]),
    decisions: options.formEntries?.decisions,
  })

  // Story 542: this site's entries, for a site that shows them in its Approvals; not where
  // this site's own entries are kept by another.
  const entriesHeldRoutes =
    options.formEntries && !config.liveSite
      ? createEntryRoutes({ db, ...options.formEntries })
      : undefined

  const schemaRoutes = options.schema
    ? createSchemaRoutes({
        transfer: options.schema,
        problem,
        atLeast,
        notAtLevel,
        may,
        mayChange,
        kindsInMain: options.kindsInMain,
      })
    : undefined

  const workspaceRoutes = options.workspaces
    ? createWorkspaceRoutes({
        workspaces: options.workspaces,
        problem,
        atLeast,
        notAtLevel,
      })
    : undefined

  const changeRoutes = options.changes
    ? createChangeRoutes({
        db,
        config,
        changes: options.changes,
        ...(options.linked ? { linked: options.linked } : {}),
        closedTo: options.closedTo,
        closedInChange: options.closedInChange,
        ...(options.changeRoutes ? { changeRoutes: options.changeRoutes } : {}),
        problem,
        atLeast,
        notAtLevel,
        may: (principal, verb) =>
          verb === RemotePermissions.ApplyChanges
            ? mayApplyChanges(principal, config.applyChangesBy, may)
            : may(principal, verb),
        receive: (request, path) => receive(request, path),
      })
    : undefined

  const membersFileRoutes = createMembersFileRoutes({
    db,
    config,
    problem,
    may,
    levelRefusal: (level, what) => (atLeast(level) ? undefined : notAtLevel(level, what)),
    receive: (request, path) => receive(request, path),
    minPassphrase: MIN_PASSPHRASE,
  })

  /** The workspace a request names, or why it can't be used. */
  const namedWorkspace = async (
    request: Request,
    principal: Principal,
  ): Promise<Workspace | Response | undefined> => {
    const named = workspaceHeaderOf(request)
    if (!named) return undefined
    const found = /^[0-9a-f-]{36}$/i.test(named)
      ? await new WorkspaceRepository(db).byKey(named.toLowerCase())
      : undefined
    if (!found || !mayUse(found, principal))
      return problem(404, { code: 'no-such-workspace', title: 'There is no such workspace' })
    if (found.state === 'merged')
      return problem(409, { code: 'conflict', title: 'This workspace was published' })
    if (request.method !== 'GET' && found.sent)
      return problem(409, { code: 'conflict', title: sentReadOnly(found) })
    if (request.method !== 'GET' && found.stagedReadOnly)
      return problem(409, { code: 'conflict', title: takenWholeByCommand(found) })
    return found
  }

  /** The same for a request that only reads, whatever its method: one sent for approval is read. */
  const readingIn = (request: Request, principal: Principal) =>
    namedWorkspace(new Request(request.url, { headers: request.headers }), principal)

  /** Story 683: the operations of the workspace a page's request names, or why not. */
  const pageWorkspace = async (
    request: Request,
    principal: Principal,
  ): Promise<DocumentOperations | Response | undefined> => {
    const documentsIn = options.operations?.documentsIn
    const found = documentsIn && (await namedWorkspace(request, principal))
    return !found || found instanceof Response ? found : documentsIn(found)
  }

  /** Story 845: the same, for media. */
  const mediaWorkspace = async (request: Request, principal: Principal) => {
    const mediaIn = options.operations?.mediaIn
    const found = mediaIn && (await namedWorkspace(request, principal))
    return !found || found instanceof Response
      ? found
      : { id: found.id, media: mediaIn(found), workspace: found }
  }

  const memberRoutes = createMemberRoutes({
    db,
    ports: () =>
      siteMemberPorts(db, config, {
        nodeState: options.nodeState,
        email: () => options.email?.(),
        source: options.membersSource,
        onChange: options.onAccessChange,
      }),
    operations: options.operations?.documents,
    inWorkspace: options.operations?.documentsIn
      ? (request, principal) => pageWorkspace(request, principal)
      : undefined,
    problem,
    levelRefusal: () =>
      atLeast('content') ? undefined : notAtLevel('content', 'changes to members or pages'),
  })

  // Story 542: this site's members, for a site that keeps its members here (story 444).
  const membersHeldRoutes = options.membersSource
    ? undefined
    : createMembersHeldRoutes({
        db,
        ports: () =>
          siteMemberPorts(db, config, {
            nodeState: options.nodeState,
            email: () => options.email?.(),
          }),
        declaredProviders: () => config.memberIdentityProviders.map((p) => p.oidc.id),
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to members'),
      })

  const backgroundJobRoutes = createBackgroundJobRoutes({
    db,
    problem,
    levelRefusal: () => (atLeast('content') ? undefined : notAtLevel('content', 'job retries')),
    waitingSince: options.jobsWaitingSince,
  })

  const activityRoutes = options.activity
    ? createExtensionActivityRoutes({ db, problem, activity: options.activity })
    : undefined

  const mediaLibraryRoutes = options.operations
    ? createMediaLibraryRoutes({
        db,
        media: options.operations.media,
        files: async () => new MediaFileStore(await store()),
        problem,
        levelRefusal: () =>
          atLeast('content') ? undefined : notAtLevel('content', 'changes to media'),
        receive: (request, path) => receive(request, path),
        maxUploadBytes: settings.maxUploadBytes,
        inWorkspace: mediaWorkspace,
        pageWorkspace: namedWorkspace,
        onAccessChange: options.onMediaAccessChange,
        settingsScope: options.settingsScope,
        nodeId: config.nodeId,
      })
    : undefined

  const searchIndexRoutes = createSearchIndexRoutes({
    db,
    problem,
    queued: options.onSearchQueued,
  })

  // Story 546: what this site has published, for a working copy that names it its live site.
  const publishedRoutes = createPublishedRoutes({ db, store, problem })

  // Story 548: the files this site received, for that working copy to add to its Library.
  const receivedRoutes = createReceivedRoutes({
    db,
    ...(entriesHeldRoutes && options.formEntries ? { forms: options.formEntries.entryForms } : {}),
    files: async () => new MediaFileStore(await store()),
    problem,
  })

  // Story 549: the site's own tables, read only, for that working copy's Data.
  const siteTablesRoutes = options.siteTables
    ? createSiteTablesRoutes({ db, source: options.siteTables, problem })
    : undefined

  const userRoutes = createUserRoutes({
    db,
    config,
    ports: async () => {
      const own = options.userPorts?.()
      if (own) return { db, ...own }
      const auth = new AuthStore(db)
      return {
        db,
        ...createUserPorts(db, {
          config,
          mediaFiles: new MediaFileStore(await store()),
          nodes: createNodeLookup(db),
          endSessions: async (userId) => {
            await auth.endAllSessionsForUser(userId)
          },
        }),
      }
    },
    problem,
    levelRefusal: () =>
      atLeast('content') ? undefined : notAtLevel('content', 'changes to users'),
    ...(options.schema && options.handover
      ? {
          groups: createHostedGroups({
            db,
            config,
            transfer: options.schema,
            handover: options.handover,
          }),
        }
      : {}),
  })

  const trust = new RemoteTrustRepository(db)
  const ci = createCiSignIn({
    db,
    issuers: trustedIssuers(settings.oidcIssuers),
    onExchange: (outcome, request) =>
      recordAudit(db, {
        category: 'system',
        action: outcome.ok ? 'RemoteCiSignIn' : 'RemoteCiSignInRefused',
        source: 'request',
        userKey: outcome.ok ? outcome.rule.key : null,
        userName: outcome.ok ? `CI: ${outcome.rule.name}` : null,
        entityType: 'RemoteEnvironment',
        entityName: settings.environment,
        ipAddress: null,
        forwardedFor: request.headers.get('x-forwarded-for'),
        detail: outcome.ok
          ? `${outcome.claims.repository} ${outcome.claims.refType ?? ''} ${outcome.claims.ref ?? outcome.claims.environment ?? ''}${outcome.claims.run ? `, run ${outcome.claims.run}` : ''}`.replace(
              /\s+/g,
              ' ',
            )
          : `Refused: ${outcome.reason}${outcome.repository ? ` (${outcome.repository})` : ''}`,
      }),
  })

  /** A rule as the trust endpoints show it, its groups by alias, with what of theirs is for trusted people only. */
  const ruleView = (rule: TrustRule, groups: ReadonlyMap<string, UserGroupRecord>) => ({
    key: rule.key,
    name: rule.name,
    issuer: rule.issuer,
    repository: rule.repository,
    refKind: rule.refKind,
    refValue: rule.refValue,
    permissions: rule.permissions,
    groups: rule.groups.map((key) => groups.get(key)?.alias ?? key),
    trusted: rule.groups.flatMap((key) => {
      const group = groups.get(key)
      const areas = group ? trustedAreasOf(group) : []
      return group && areas.length > 0 ? [{ group: group.alias, areas }] : []
    }),
    disabled: rule.disabled,
    createdBy: rule.createdBy,
    createDate: rule.createDate.toISOString(),
    lastUsedDate: rule.lastUsedDate?.toISOString() ?? null,
  })

  const viewsOf = async (rules: readonly TrustRule[]) => {
    const groups = new Map(
      (await new UserGroupRepository(db).all()).map((g) => [g.key, g] as const),
    )
    return rules.map((rule) => ruleView(rule, groups))
  }

  /**
   * Story 655: a rule's groups as named, by key or alias, kept by key. Administrators is
   * refused: what only an administrator does stays a person's.
   */
  async function groupsNamed(
    input: TrustRuleInput,
  ): Promise<{ input: TrustRuleInput } | { refused: Response }> {
    if (!input.groups) return { input }
    const all = await new UserGroupRepository(db).all()
    const keys: string[] = []
    const problems: string[] = []
    for (const named of input.groups) {
      const group = all.find(
        (g) => g.key.toLowerCase() === named.toLowerCase() || g.alias === named,
      )
      if (!group) problems.push(`There is no user group "${named}".`)
      else if (group.alias === 'admin')
        problems.push('A CI job cannot act as an administrator: choose a group of its own.')
      else keys.push(group.key)
    }
    return problems.length > 0
      ? {
          refused: problem(400, {
            code: 'invalid-rule',
            title: 'That rule cannot be saved',
            items: problems,
          }),
        }
      : { input: { ...input, groups: keys } }
  }

  /** The trust rules, for administrators: a person, never CI, and never over a cross-site write. */
  async function trustRoute(
    request: Request,
    principal: Principal,
    rest: string,
  ): Promise<Response> {
    if (!principal.isAdmin || principal.ci)
      return problem(403, { code: 'forbidden', title: 'Only an administrator manages CI access' })
    if (request.method !== 'GET' && !fromThisSiteOrBearer(request))
      return new Response('Forbidden', { status: 403 })
    const changed = (action: string, rule: TrustRule) =>
      audit(
        principal,
        request,
        action,
        `${rule.name}: ${rule.repository} ${rule.refKind} ${rule.refValue}, may ${rule.permissions.join(', ')}`,
      )
    if (rest === 'trust') {
      if (request.method === 'GET')
        return Response.json({
          // Rules can be made before the site answers as a remote; the screen says so.
          remoteEnabled: settings.enabled,
          issuers: ci.issuers,
          permissions: Object.values(RemotePermissions),
          items: await viewsOf(await trust.all()),
        })
      if (request.method === 'POST') {
        const { input, problems } = readRuleInput(
          await request.json().catch(() => ({})),
          ci.issuers,
        )
        if (!input)
          return problem(400, {
            code: 'invalid-rule',
            title: 'That rule cannot be saved',
            items: problems,
          })
        const grouped = await groupsNamed(input)
        if ('refused' in grouped) return grouped.refused
        const rule = await trust.create(grouped.input, principal.name)
        await changed('RemoteTrustRuleAdded', rule)
        return Response.json((await viewsOf([rule]))[0], { status: 201 })
      }
      return new Response(null, { status: 405 })
    }
    const one = /^trust\/([0-9a-f-]{36})(?:\/(disable|enable))?$/.exec(rest)
    if (!one) return problem(404, { code: 'not-found', title: 'There is no such rule' })
    const [, key, action] = one as unknown as [string, string, string | undefined]
    const existing = await trust.byKey(key)
    if (!existing) return problem(404, { code: 'not-found', title: 'There is no such rule' })
    if (action && request.method === 'POST') {
      const rule = (await trust.setDisabled(key, action === 'disable')) as TrustRule
      await changed(
        action === 'disable' ? 'RemoteTrustRuleDisabled' : 'RemoteTrustRuleEnabled',
        rule,
      )
      return Response.json((await viewsOf([rule]))[0])
    }
    if (!action && request.method === 'PUT') {
      const { input, problems } = readRuleInput(await request.json().catch(() => ({})), ci.issuers)
      if (!input)
        return problem(400, {
          code: 'invalid-rule',
          title: 'That rule cannot be saved',
          items: problems,
        })
      const grouped = await groupsNamed(input)
      if ('refused' in grouped) return grouped.refused
      const rule = (await trust.update(key, grouped.input)) as TrustRule
      await changed('RemoteTrustRuleChanged', rule)
      return Response.json((await viewsOf([rule]))[0])
    }
    if (!action && request.method === 'DELETE') {
      await trust.remove(key)
      await changed('RemoteTrustRuleDeleted', existing)
      return new Response(null, { status: 204 })
    }
    return new Response(null, { status: 405 })
  }

  /** The jobs this process has in hand: each says every few seconds that it is alive. */
  const atIt = new Set<string>()

  /** A job as the protocol shows it; a running one gone quiet is reported as failed. */
  const describe = async (job: RemoteJob, origin: string) => {
    let current = job
    const live = job.state === 'running' || job.state === 'queued'
    if (jobStands(job, { runsHere: atIt.has(job.id) }) === 'stopped') {
      const stopped: Problem = {
        code: 'interrupted',
        title: 'The job stopped',
        detail: 'The server running it stopped before it finished. Start it again.',
      }
      if (await jobs.stopped(job.id, silentSince(job.beatSeconds), stopped))
        current = { ...job, state: 'failed', problem: stopped }
    }
    const done = current.state === 'done'
    let download:
      | { url: string; expiresAt: string; size: number | null; sha256: string | null }
      | undefined
    // Always through this API, never the store's public URL: a CDN in front of
    // the media store would make a job's file world-readable.
    if (done && current.kind === 'pull' && current.fileKey)
      download = {
        url: `${origin}${REMOTE_API_PATH}/jobs/${current.id}/download`,
        expiresAt: current.expiresAt.toISOString(),
        size: current.fileSize,
        sha256: current.sha256,
      }
    return {
      id: current.id,
      kind: current.kind,
      environment: current.environment,
      state: current.state,
      stage: current.stage,
      progress: current.progress,
      requestedBy: current.requestedByName,
      createdAt: current.createdAt.toISOString(),
      ...(current.state === 'approval-required'
        ? {
            approvalUrl: `${origin}${config.backOfficePath}/remote-approval?job=${current.id}`,
            approvalExpiresAt: current.expiresAt.toISOString(),
          }
        : {}),
      ...(download ? { download } : {}),
      ...(current.runId ? { runId: current.runId } : {}),
      // Story 240: what the person who approved or declined it said.
      ...(current.decisionComment ? { decisionComment: current.decisionComment } : {}),
      ...(current.problem ? { problem: current.problem } : {}),
      ...(live || current.state === 'approval-required' ? { pollAfter: POLL_SECONDS } : {}),
    }
  }

  /** Deletes jobs past their expiry, and their files. */
  const sweep = async () => {
    const media = await store()
    for (const job of await jobs.expired()) {
      if (job.state === 'approval-required')
        await jobs.update(job.id, {
          state: 'refused',
          secret: null,
          problem: { code: 'approval-expired', title: 'Nobody approved it in time' },
        })
      if (job.fileKey) await media.delete(job.fileKey).catch(() => {})
      // A finished job's row outlives its file by a day, so a late poll still learns why.
      if (Date.now() - job.expiresAt.getTime() > 24 * 60 * 60 * 1000) await jobs.delete(job.id)
    }
  }

  /** Runs a job's work in the background, recording a failure as the job's state. */
  const run = (id: string, work: () => Promise<void>) => {
    atIt.add(id)
    const beating = setInterval(() => void jobs.beat(id).catch(() => {}), BEAT_SECONDS * 1000)
    beating.unref()
    void (async () => {
      try {
        await work()
      } catch (thrown) {
        const error = asStagingUnavailable(thrown)
        await jobs
          .update(
            id,
            error instanceof InTheWayError || error instanceof StagingUnavailable
              ? {
                  state: 'refused',
                  stage: null,
                  problem:
                    error instanceof InTheWayError ? inTheWayOfJob(error) : problemBody(error),
                }
              : {
                  state: 'failed',
                  problem: {
                    code: 'failed',
                    title: 'The job failed',
                    detail: error instanceof Error ? error.message : String(error),
                  },
                },
          )
          .catch(() => {})
      } finally {
        clearInterval(beating)
        atIt.delete(id)
      }
    })()
  }

  const pullWork = (job: RemoteJob, passphrase: string) => async () => {
    // Story 478: content as it is unless asked anonymised; never people.
    const anonymised = job.options.anonymised === true
    const media = job.options.media as 'included' | 'omitted' | 'referenced'
    const out = join(tmpdir(), `crombolo-remote-${job.id}.tgz`)
    try {
      await jobs.update(job.id, { state: 'running', stage: 'exporting', progress: 10 })
      await exportSite(db, config, {
        out,
        media: media === 'included' ? true : media === 'referenced' ? 'referenced' : false,
        anonymise: anonymised,
        // Anonymised, it carries what the owners' rules allow.
        withSiteData: true,
        sealContent: true,
        passphrase,
      })
      await jobs.update(job.id, { stage: 'storing', progress: 80 })
      const { sha256, size } = await sha256Of(out)
      const key = jobFileKey(job.id, 'site.tgz')
      await (await store()).put(key, Bun.file(out), { contentType: 'application/gzip' })
      await jobs.update(job.id, {
        state: 'done',
        stage: 'ready',
        progress: 100,
        fileKey: key,
        fileSize: size,
        sha256,
        expiresAt: new Date(Date.now() + JOB_FILE_SECONDS * 1000),
      })
    } finally {
      await rm(out, { force: true })
    }
  }

  const pushWork = (jobId: string, passphrase: string, by: string) => async () => {
    const job = (await jobs.get(jobId)) as RemoteJob
    const local = join(tmpdir(), `crombolo-remote-${job.id}.tgz`)
    const dir = join(config.siteDir, '.crombolo', 'transfer', 'incoming', `remote-${job.id}`)
    try {
      await jobs.update(job.id, {
        state: 'running',
        stage: 'unpacking',
        progress: 10,
        secret: null,
      })
      const media = await store()
      const stored = job.fileKey ? await media.get(job.fileKey) : undefined
      if (!stored) throw new Error('The uploaded file is no longer in the store.')
      if (stored.localPath) await Bun.write(local, Bun.file(stored.localPath))
      else {
        const sink = createWriteStream(local)
        for await (const chunk of streamOf(stored))
          if (!sink.write(chunk)) await new Promise((r) => sink.once('drain', r))
        await new Promise<void>((resolve, reject) =>
          sink.end((error?: Error | null) => (error ? reject(error) : resolve())),
        )
      }
      await rm(dir, { recursive: true, force: true })
      await mkdir(dir, { recursive: true })
      await extractTarball(local, dir)
      await assertMayStage(db, options.nodeState)
      await jobs.update(job.id, { stage: 'replacing', progress: 40 })
      // A backup wherever this server can take one; on Postgres that needs CROMBOLO_PG_DUMP.
      const canBackUp = config.dialect === 'sqlite' || Boolean(config.pgDump)
      const result = await installBundleContent(db, config, {
        bundle: dir,
        expects: 'site' as const,
        replace: 'replace',
        passphrase,
        backupTaken: !canBackUp,
        label: `push from ${by}`,
        by,
        // Whoever pushed was held to InstallCode when the push was sent (story 336).
        installTemplates: true,
      })
      if (!result.runId) {
        const items = [
          ...result.problems,
          ...result.check.outstanding.map((finding) => finding.message),
        ]
        await jobs.update(job.id, {
          state: 'refused',
          stage: null,
          problem: { code: 'import-refused', title: 'The push was refused', items },
        })
        return
      }
      await options.onApplied?.()
      await jobs.update(job.id, {
        state: 'done',
        stage:
          result.backup.kind === 'none' || result.backup.kind === 'operator'
            ? 'replaced, no backup'
            : 'replaced',
        progress: 100,
        runId: result.runId,
        expiresAt: new Date(Date.now() + JOB_FILE_SECONDS * 1000),
      })
      await media.delete(job.fileKey as string).catch(() => {})
    } finally {
      await rm(local, { force: true })
      await rm(dir, { recursive: true, force: true })
    }
  }

  const passphraseProblem = (passphrase: string | null | undefined) =>
    !passphrase || passphrase.length < MIN_PASSPHRASE
      ? problem(400, {
          code: 'passphrase-required',
          title: `A passphrase of at least ${MIN_PASSPHRASE} characters is required`,
          detail: 'The file is sealed with it, so content travels unreadable.',
        })
      : undefined

  /**
   * A page of the audit log (story 156), for whoever may read it in the back
   * office: the Settings section, as the dashboard asks. Reading is not audited.
   */
  async function readAudit(url: URL, principal: Principal): Promise<Response> {
    if (!mayReadAudit(principal))
      return problem(403, { code: 'forbidden', title: 'You may not read the audit log' })
    const query = readAuditPageQuery(url.searchParams)
    if (typeof query === 'string') return problem(400, { code: 'bad-query', title: query })
    const page = await new AuditLog(db).page(query.filter, query.cursor)
    return Response.json(
      { items: page.items.map(auditRecord), next: page.next, truncated: page.truncated },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  async function startPull(request: Request, url: URL, principal: Principal): Promise<Response> {
    if (!may(principal, RemotePermissions.Pull))
      return problem(403, { code: 'forbidden', title: 'You may not pull from this environment' })
    const body = (await request.json().catch(() => ({}))) as {
      anonymised?: unknown
      full?: unknown
      media?: unknown
      passphrase?: unknown
    }
    // Story 478: content as it is unless asked anonymised, under Pull alone. An older client
    // asked with `full`, whose `false` meant the anonymised copy, and still gets it.
    const anonymised = body.anonymised === true || body.full === false
    const passphrase = typeof body.passphrase === 'string' ? body.passphrase : ''
    const refused = passphraseProblem(passphrase)
    if (refused) return refused
    const media = body.media === 'omitted' || body.media === 'referenced' ? body.media : 'included'
    await sweep()
    const job = {
      id: crypto.randomUUID(),
      kind: 'pull' as const,
      environment: settings.environment,
      requestedBy: principal.id,
      requestedByName: principal.name,
      options: { anonymised, media },
      state: 'queued' as const,
      beatSeconds: BEAT_SECONDS,
      expiresAt: new Date(Date.now() + JOB_FILE_SECONDS * 1000),
    }
    await jobs.create(job)
    await audit(
      principal,
      request,
      'RemotePull',
      `${anonymised ? 'anonymised' : 'as it is'}, media ${media}`,
    )
    const created = (await jobs.get(job.id)) as RemoteJob
    run(job.id, pullWork(created, passphrase))
    return Response.json(await describe(created, url.origin), { status: 202 })
  }

  /** Streams a request body to a file, hashing it as it goes; undefined when it is not what it claimed. */
  function receive(
    request: Request,
    path: string,
  ): Promise<{ sha256: string; size: number } | undefined> {
    return streamBody(request, path, settings.maxUploadBytes)
  }

  /** The options a site apply was sent with, in `Crombolo-Options` (story 167). */
  const applyOptions = (raw: Record<string, unknown>) => {
    const resolutions =
      raw.resolutions && typeof raw.resolutions === 'object'
        ? (raw.resolutions as Record<string, NodeResolutions>)
        : undefined
    const resolveAll =
      typeof raw.resolveAll === 'string' && isResolution(raw.resolveAll)
        ? (raw.resolveAll as Resolution)
        : undefined
    return {
      dryRun: raw.dryRun === true,
      publish: raw.publish === true,
      replaceFiles: raw.replaceFiles === true,
      allowDowngrade: raw.allowDowngrade === true,
      skipWorkflows: raw.skipWorkflows === true,
      workspace:
        typeof raw.workspace === 'string' && raw.workspace.trim()
          ? raw.workspace.trim().slice(0, 255)
          : undefined,
      editable: raw.editable === true,
      publishedAtOnce: raw.toMain !== undefined || raw.merge !== undefined,
      aside: raw.aside === true,
      opens: raw.new === true,
      deploys: raw.deploys === true,
      deleteFiles: raw.deleteFiles === undefined ? [] : filesToDelete(raw.deleteFiles),
      keepEdits: raw.keepEdits,
      label: typeof raw.label === 'string' ? raw.label.slice(0, 200) : undefined,
      resolutions,
      resolveAll,
    }
  }

  /**
   * A bundle applied here (story 167): checked, and unless a dry run backed up
   * and applied in one transaction as `site apply` does on a site's own
   * machine. Content needs the `content` level and the right to change this
   * site; schema, views or code need `all` and Crombolo.Remote.ApplyTypes.
   */
  /**
   * The refusal for a tool acting for a person where a workflow exists (stories 367, 488):
   * a push and a bundle's publish put pages live without the page gate.
   */
  async function workflowCovers(
    principal: Principal,
    what: string,
    instead: string,
  ): Promise<Response | undefined> {
    if (!principal.viaExchange) return undefined
    const workflows = await readWorkflows(db)
    if (workflows.length === 0) return undefined
    return problem(403, {
      code: 'workflow-covers-pages',
      title: `Pages here need approval, so a sign-in through a provider cannot ${what}`,
      detail: `Workflows: ${workflows.map((w) => w.workflow.name).join(', ')}. ${instead}`,
    })
  }

  /** Story 1120: what of a deploy no change holds, written once its change is published. */
  async function deployRest(
    input: Parameters<typeof installBundleContent>[2],
    carried: CarriedSections,
    config: CromboloConfig,
  ): Promise<DeployedRest | undefined> {
    if (!carriesUnheld(carried, config)) return undefined
    const { read: _, stage: __, deleteFiles: ___, ...rest } = input
    const written = await installBundleContent(db, config, {
      ...rest,
      aside: false,
      unheld: true,
      backupTaken: config.dialect !== 'sqlite' && !config.pgDump,
    })
    if (written.runId) await options.onApplied?.()
    return {
      runId: written.runId ?? null,
      code: written.code ? { written: written.code.written.length } : null,
      problems: [...written.problems, ...written.check.outstanding.map((f) => f.message)],
    }
  }

  async function applyBundle(request: Request, principal: Principal): Promise<Response> {
    if (!atLeast('content')) return notAtLevel('content', 'bundles')
    if (!mayChange(principal))
      return problem(403, { code: 'forbidden', title: 'You may not change this environment' })
    const declared = request.headers.get('crombolo-sha256')?.toLowerCase()
    if (!declared || !/^[0-9a-f]{64}$/.test(declared))
      return problem(400, { code: 'hash-required', title: 'Crombolo-Sha256 is required' })
    const sent = importOptions(request.headers.get('crombolo-options'), BUNDLE_OPTIONS)
    if ('refused' in sent) return problem(400, { code: 'bad-options', title: sent.refused })
    const asked = applyOptions(sent.asked)
    // Story 1120: ignored, what it asked to publish would be left waiting with nobody told.
    if (asked.publishedAtOnce)
      return problem(400, {
        code: 'publishes-at-once',
        title: 'An import publishes nothing by itself any more, so nothing was written',
        detail:
          'Leave out --to-main, then publish what it made: `crombolo workspace publish` or `crombolo changes publish`.',
      })
    const { deleteFiles } = asked
    if (typeof deleteFiles === 'string')
      return problem(400, { code: 'files-to-delete', title: deleteFiles })
    // Story 877: misspelt, it would lose the edits it was to keep.
    if (asked.keepEdits !== undefined && typeof asked.keepEdits !== 'boolean')
      return problem(400, { code: 'bad-keep-edits', title: 'Give keepEdits as true or false' })
    if (asked.publish) {
      const covered = await workflowCovers(
        principal,
        'publish what a bundle carries',
        'Apply it without publishing, or with your own command-line sign-in.',
      )
      if (covered) return covered
    }
    const id = crypto.randomUUID()
    const local = join(tmpdir(), `crombolo-remote-bundle-${id}.tgz`)
    const dir = join(tmpdir(), `crombolo-remote-bundle-${id}`)
    try {
      let received: { sha256: string; size: number } | undefined
      try {
        received = await receive(request, local)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The bundle is larger than this remote takes',
          detail: takesUpTo(settings.maxUploadBytes),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no bundle' })
      if (received.sha256 !== declared)
        return problem(400, {
          code: 'hash-mismatch',
          title: 'The bundle is not the one described',
          detail:
            'Its SHA-256 does not match Crombolo-Sha256: it was changed or cut short on the way.',
        })
      await extractTarball(local, dir)
      const leaves = await codeLeftOut(db, options.config)
      const config = leaves ? { ...options.config, codeFromHost: true } : options.config
      let codeLeft: { files: string[]; says: string } | null = null
      let structural: boolean
      let code: SectionFile[]
      let carried: CarriedSections
      let read: ResolvedBundle | undefined
      try {
        read = readBundle(dir, config.siteDir)
        carried = read.carried
        letGo(read.set.nodes.length)
        structural = carriesSections(carried) || deleteFiles.length > 0
        // A bundle's value migrations are code too (story 300), and so are its templates (336).
        code = [
          ...codeChanges(planCode(config, carried)),
          ...migrationChanges(config, carried),
          ...componentChanges(config, carried),
          ...stylesheetCodeChanges(config, carried),
        ]
        const left = leaves ? codeChanges(codeHere(config, carried)) : []
        if (leaves && left.length > 0)
          codeLeft = { files: left.map(({ path }) => path).sort(), says: CODE_LEFT_OUT[leaves] }
      } catch (error) {
        return problem(400, {
          code: 'not-a-bundle',
          title: 'That is not a bundle this site can read',
          detail: error instanceof Error ? error.message : String(error),
        })
      }
      // Where it was built, before the rest is weighed (story 060).
      const provenance = await verifyProvenance(dir)
      const signatureRefused = provenanceProblem(provenance, config.bundlePolicy)
      if (signatureRefused)
        return problem(403, {
          code: 'signature-refused',
          title: 'This site does not take that bundle',
          detail: `It is refused: ${signatureRefused}.`,
        })
      if (structural && !atLeast('all'))
        return notAtLevel('all', 'bundles that change content types, views or code')
      if (structural && !may(principal, RemotePermissions.ApplyTypes))
        return problem(403, {
          code: 'forbidden-structure',
          title: "You may not change this site's structure",
          detail:
            'The bundle carries content types, views or code, which needs Crombolo.Remote.ApplyTypes.',
        })
      // Story 482: a group's rights arrive only from an administrator, signed in.
      const groups = mayChangeGroups(principal) ? [] : groupChanges(config, carried)
      if (groups.length > 0)
        return problem(403, {
          ...GROUPS_NEED_ADMINISTRATOR,
          items: groups.map((file) => file.path),
        })
      // Code that would change this site's files (story 241): installed here, and
      // only by someone a group has given InstallCode, administrators included.
      const changing = code.length + deleteFiles.length
      const staged =
        options.stager !== undefined &&
        (asked.aside ||
          asked.deploys ||
          config.mainWorkspaceOnly ||
          asked.keepEdits ||
          deleteFiles.length > 0)
      const goes = !staged
        ? 'to the site'
        : asked.deploys && !asked.workspace
          ? 'as a deploy'
          : 'into a workspace'
      const uninstallable = config.runtimeInstalls
        ? []
        : installsRefused(
            [...code, ...deleteFiles].map((file) => file.path),
            goes,
            (path) => heldByChange(path),
          )
      if (uninstallable.length > 0)
        return problem(409, {
          code: 'installs-elsewhere',
          title: 'This site does not install code while it runs',
          detail: 'Installing code while the site runs is turned off on this site.',
          items: uninstallable,
        })
      if (changing > 0 && !may(principal, RemotePermissions.InstallCode))
        return problem(403, {
          code: 'forbidden-code',
          title: 'You may not install code on this site',
          detail: `The bundle would change ${changing} code file(s) here, which needs Crombolo.Remote.InstallCode, given by a group.`,
          items: [...code, ...deleteFiles].map((file) => file.path),
        })
      // Story 669: an administrator's choice, or a CI deploy's, each time, and audited.
      if (asked.skipWorkflows && !(principal.ci || (principal.isAdmin && !principal.viaExchange)))
        return problem(403, {
          code: 'forbidden-skip-workflows',
          title: 'Only an administrator can skip the workflows',
          detail: 'Leave it out: the import goes into a workspace and is sent for approval.',
        })
      const input = {
        bundle: dir,
        expects: 'site' as const,
        publish: asked.publish,
        skipWorkflows: asked.skipWorkflows,
        replaceFiles: asked.replaceFiles,
        installCode: code.length > 0,
        resolutions: asked.resolutions,
        resolveAll: asked.resolveAll,
        allowDowngrade: asked.allowDowngrade,
        by: principal.name,
        mayOpen: (on: Db, key: string) => mayOpen(on, principal, key),
        read,
        deleteFiles,
        ...(asked.keepEdits ? { keepEdits: true } : {}),
        ...(asked.aside || asked.deploys ? { aside: true } : {}),
        ...(options.stager
          ? {
              stage: options.stager(principal, {
                ...(asked.workspace ? { workspace: asked.workspace } : {}),
                editable: asked.editable,
                opens: asked.opens,
                ...(asked.deploys && !asked.workspace ? { publishes: true } : {}),
              }),
            }
          : {}),
      }
      const notStaged = (error: unknown) => {
        if (error instanceof StagingUnavailable) return stagingProblem(error, problem)
        if (!(error instanceof ImportStagingRefused)) throw error
        return problem(error.status, {
          code: error.status === 404 ? 'no-such-workspace' : 'not-staged',
          title: error.message,
          ...(error.items.length > 0 ? { items: error.items } : {}),
        })
      }
      const report = (check: {
        counts: unknown
        findings: Array<{ kind: string; code: string; key?: string; message: string }>
        outstanding: unknown[]
      }) => ({
        counts: check.counts,
        findings: check.findings.map((f) => ({
          kind: f.kind,
          code: f.code,
          key: f.key ?? null,
          message: f.message,
        })),
        outstanding: check.outstanding.length,
      })
      if (asked.dryRun) {
        let checked: Awaited<ReturnType<typeof checkBundleContent>>
        try {
          checked = await checkBundleContent(db, config, input)
        } catch (error) {
          return notStaged(error)
        }
        return Response.json({
          dryRun: true,
          structural,
          provenance,
          code: code.map((file) => ({ path: file.path, action: file.action })),
          sitePackage: checked.sitePackage ?? null,
          bundle: checked.bundle,
          ...report(checked.check),
          clean: checked.clean,
          problems: checked.problems,
          mediaReplaced: checked.media.replaced,
          codeLeftOut: codeLeft,
          covered: checked.covered,
          ...(checked.deletes ? { deletes: checked.deletes } : {}),
          ...(checked.staging ? { staging: checked.staging } : {}),
        })
      }
      // A backup wherever this server can take one; on Postgres that needs CROMBOLO_PG_DUMP.
      const canBackUp = config.dialect === 'sqlite' || Boolean(config.pgDump)
      let result: Awaited<ReturnType<typeof installBundleContent>>
      try {
        result = await installBundleContent(db, config, {
          ...input,
          backupTaken: !canBackUp,
          label: asked.label ?? `bundle from ${principal.name}`,
        })
      } catch (error) {
        return notStaged(error)
      }
      const change = result.staged
      const live = result.staged === null || change?.publishedToMain !== undefined
      // Story 1120: a deploy's code and settings are no change's to hold, so they follow it.
      const rest =
        asked.deploys && !asked.workspace && result.staged !== undefined && live
          ? await deployRest(input, carried, config)
          : undefined
      const notInstalled = live ? await packagesWaiting(db, config.siteDir) : undefined
      if (result.staged !== undefined) {
        await audit(
          principal,
          request,
          'RemoteBundleStaged',
          `${result.bundle.id} into ${result.staged ? `"${result.staged.workspace.name}"` : 'nothing: it changes nothing'}`,
        )
        return Response.json({
          dryRun: false,
          structural,
          provenance,
          code: null,
          bundle: result.bundle,
          runId: null,
          ...report(result.check),
          problems: result.problems,
          staged: true,
          workspace: result.staged?.workspace ?? null,
          request: result.staged?.request ?? null,
          notSent: result.staged?.notSent ?? null,
          publishedToMain: result.staged?.publishedToMain ?? null,
          change: result.staged?.change ?? null,
          staysDown: result.staged?.staysDown ?? [],
          ...(rest ? { rest } : {}),
          ...(notInstalled ? { notInstalled } : {}),
          notStaged: result.staged?.notStaged ?? result.notStaged ?? [],
          codeLeftOut: codeLeft,
          notes: result.staged?.notes ?? result.notes ?? [],
          ...(result.deletes ? { deletes: result.deletes } : {}),
          ...(result.edits ? { edits: result.edits } : {}),
          covered: result.covered ?? [],
        })
      }
      if (result.runId) {
        await audit(
          principal,
          request,
          'RemoteBundleApplied',
          `${result.bundle.id} as run ${result.runId}${structural ? ', with structure' : ''}; ${describeProvenance(provenance)}`,
        )
        // Let go of before the published cache is built.
        read = undefined
        await options.onApplied?.()
      }
      return Response.json(
        {
          dryRun: false,
          structural,
          provenance,
          code: result.code
            ? { written: result.code.written.length, installed: result.code.installed, live: false }
            : null,
          bundle: result.bundle,
          runId: result.runId ?? null,
          ...report(result.check),
          problems: [...result.problems, ...(codeLeft && result.runId ? [codeLeft.says] : [])],
          codeLeftOut: codeLeft,
          mediaReplaced: result.mediaReplaced ?? [],
          published: result.published,
          notPublished: result.publishFailures,
          timesLeft: result.timesLeft ?? [],
          withoutApproval: result.withoutApproval ?? [],
        },
        { status: result.runId ? 200 : 409 },
      )
    } finally {
      await rm(local, { force: true })
      await rm(dir, { recursive: true, force: true })
    }
  }

  /** The applies on this site, newest first: for `site runs --remote`. */
  async function listRuns(url: URL, principal: Principal): Promise<Response> {
    if (!atLeast('read')) return notAtLevel('read', 'reads')
    if (!may(principal, RemotePermissions.Pull) && !mayChange(principal))
      return problem(403, { code: 'forbidden', title: 'You may not read this environment' })
    const take = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 200)
    const skip = Number(url.searchParams.get('offset') ?? 0) || 0
    const runs = new TransferRunRepository(db)
    const [items, total] = await Promise.all([runs.recent(take, skip), runs.count()])
    return Response.json({
      total,
      items: items.map((run) => ({
        id: run.id,
        startedAt: run.startedAt.toISOString(),
        direction: run.direction,
        status: run.status,
        nodeCount: run.nodeCount,
        bundleId: run.bundleId,
        bundleLabel: run.bundleLabel ?? null,
        appliedBy: run.appliedBy ?? null,
        bundleType: run.bundleType,
      })),
    })
  }

  /**
   * Installed bundles (story 241), as Settings → Bundles manages them: listed
   * at `read`; installed, removed, disabled and enabled at `all`. Installing or
   * removing changes the code the server loads, so it also needs
   * ApplyTypes and InstallCode, which an administrator holds only when a
   * group gives it to them, and a site that installs at runtime.
   */
  async function manageBundles(
    request: Request,
    principal: Principal,
    what: string,
  ): Promise<Response> {
    const bundles = options.bundles
    if (!bundles)
      return problem(404, { code: 'not-found', title: 'This remote does not manage bundles' })
    const actor = {
      id: principal.ci ? null : principal.id,
      name: `${principal.name}${ciRun(principal)}`,
      email: principal.ci ? null : principal.email,
      // A remote reaches extensions only with "Install code on this site", which is the
      // grant itself: it counts as the administrator the back office asks for (story 324).
      isAdmin: true,
      source: 'request' as const,
      ipAddress: null,
      forwardedFor: request.headers.get('x-forwarded-for'),
    }
    if (what === 'installed' && request.method === 'GET') {
      if (!atLeast('read')) return notAtLevel('read', 'reads')
      if (!may(principal, RemotePermissions.Pull) && !mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not read this environment' })
      return Response.json(
        await bundles.installed(workspaceHeaderOf(request) ? { request, principal } : undefined),
      )
    }
    // Story 824: what the site's host carries out for its extensions.
    if (what === 'jobs' && request.method === 'GET') {
      if (!atLeast('read')) return notAtLevel('read', 'reads')
      if (!may(principal, RemotePermissions.Pull) && !mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not read this environment' })
      return Response.json({ items: await bundles.jobs() })
    }
    // Story 459: what an upgrade replaces that this site changed, before it runs.
    const upgrading = /^installed\/(.+)\/upgrade$/.exec(what)
    if (upgrading && request.method === 'GET') {
      if (!atLeast('read')) return notAtLevel('read', 'reads')
      if (!may(principal, RemotePermissions.Pull) && !mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not read this environment' })
      const changes = await bundles.upgradePreview(decodeURIComponent(upgrading[1] as string))
      return changes
        ? Response.json(changes)
        : problem(404, { code: 'not-found', title: 'No extension is installed by that name' })
    }
    if (!fromThisSiteOrBearer(request)) return new Response('Forbidden', { status: 403 })
    if (!atLeast('all')) return notAtLevel('all', 'installing and switching bundles')
    // Story 309: granting an installed extension what it asks for.
    const granting = /^installed\/(.+)\/grant$/.exec(what)
    if (granting && request.method === 'POST') {
      if (!may(principal, RemotePermissions.InstallCode))
        return problem(403, {
          code: 'forbidden-code',
          title: 'You may not grant an extension on this site',
          detail: 'Granting one needs Crombolo.Remote.InstallCode, given by a group.',
        })
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const { status, ...outcome } = await bundles.grant(
        actor,
        decodeURIComponent(granting[1] as string),
        {
          grant: Array.isArray(body.grant)
            ? body.grant.filter((p): p is string => typeof p === 'string')
            : [],
          // A CI job has no key of its own: it names whom a job or an event acts for (story 325).
          delegateTo: userKeyOf(body.delegateTo),
        },
      )
      return status === 200
        ? Response.json(outcome)
        : problem(status, { code: 'grant-mismatch', title: outcome.message })
    }
    // Story 544: a host sets an extension's settings; a locked site takes its secrets only.
    const setting = /^installed\/(.+)\/settings$/.exec(what)
    if (setting && request.method === 'PUT') {
      if (!mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not change this environment' })
      if (!may(principal, RemotePermissions.InstallCode))
        return problem(403, {
          code: 'forbidden-code',
          title: "You may not set an extension's settings on this site",
          detail: 'Setting them needs Crombolo.Remote.InstallCode, given by a group.',
        })
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
      const { status, locked, ...outcome } = await bundles.setSettings(
        actor,
        decodeURIComponent(setting[1] as string),
        settingsIn(body.values) ?? {},
        // Story 1120: in the workspace the request names.
        workspaceHeaderOf(request) ? { request, principal } : undefined,
      )
      if (locked) return lockedRefusal(config.contentEditedAt ?? null)
      return status === 200
        ? Response.json(outcome)
        : problem(status, {
            code: status === 404 ? 'not-found' : 'settings-refused',
            title: outcome.message,
          })
    }
    const switched = /^installed\/(.+)\/(disable|enable)$/.exec(what)
    if (switched && request.method === 'POST') {
      if (principal.ci ? !may(principal, RemotePermissions.ApplyTypes) : !principal.isAdmin)
        return problem(403, {
          code: 'forbidden',
          title: 'Only an administrator turns bundles off and on',
        })
      const { status, ...outcome } = await bundles.setEnabled(
        actor,
        decodeURIComponent(switched[1] as string),
        switched[2] === 'enable',
      )
      return status === 200
        ? Response.json(outcome)
        : problem(status, { code: 'not-found', title: outcome.message })
    }
    /** A host's own refusal is said as its, with each reason (story 824). */
    const refusal = (outcome: InstallOutcome) =>
      outcome.job
        ? {
            code: 'host-refused',
            title: `The host refused ${outcome.job.name}`,
            detail: outcome.message,
            items: outcome.job.reasons,
          }
        : { title: outcome.message }
    const installing = what === 'installed' && request.method === 'POST'
    const removing = /^installed\/[^/]/.test(what) && request.method === 'DELETE'
    // Story 824: held to the same rights as the install or the removal it ends.
    const giving = /^jobs\/(.+)\/give-up$/.exec(what)
    const givesUp = giving !== null && request.method === 'POST'
    const offering = what === 'offer' && request.method === 'GET'
    if (!installing && !removing && !givesUp && !offering)
      return new Response(null, { status: 405 })
    if (!mayChange(principal) || !may(principal, RemotePermissions.ApplyTypes))
      return problem(403, {
        code: 'forbidden-structure',
        title: "You may not change this site's structure",
        detail: 'Installing or removing a bundle needs Crombolo.Remote.ApplyTypes.',
      })
    if (!may(principal, RemotePermissions.InstallCode))
      return problem(403, {
        code: 'forbidden-code',
        title: 'You may not install code on this site',
        detail:
          'It needs "Install code on this site" (Crombolo.Remote.InstallCode), which only a group that names it gives, administrators included.',
      })
    if (giving) {
      const { status, ...outcome } = await bundles.giveUp(
        actor,
        decodeURIComponent(giving[1] as string),
      )
      return status === 200
        ? Response.json(outcome)
        : problem(status, {
            code: status === 404 ? 'not-found' : 'still-answering',
            title: outcome.message,
          })
    }
    if (!config.runtimeInstalls && !hostOf(config))
      return problem(409, {
        code: 'installs-elsewhere',
        title: 'This site does not install bundles while it runs',
        detail:
          config.installsElsewhere?.message ??
          "Add the bundle to the site's package.json and deploy it, so every server has it.",
      })
    if (offering) {
      const { searchParams } = new URL(request.url)
      return Response.json(
        await bundles.inspect(
          searchParams.get('name') ?? '',
          searchParams.get('version') ?? undefined,
        ),
      )
    }
    if (removing) {
      const name = decodeURIComponent(what.slice('installed/'.length))
      const outcome = await bundles.uninstall(actor, name, {
        // Story 328: `dropContent`, `revertContent` before 0.61, still read for one release.
        dropContent: ['dropContent', 'revertContent'].some(
          (key) => new URL(request.url).searchParams.get(key) === 'true',
        ),
        dropData: new URL(request.url).searchParams.get('dropData') === 'true',
      })
      return outcome.ok
        ? Response.json(outcome)
        : problem(409, { code: 'uninstall-refused', ...refusal(outcome) })
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const name = typeof body.name === 'string' ? body.name : ''
    const grant = Array.isArray(body.grant)
      ? body.grant.filter((p): p is string => typeof p === 'string')
      : []
    const outcome = await bundles.install(actor, {
      name,
      version: typeof body.version === 'string' ? body.version : undefined,
      applyContent: body.applyContent === true,
      // Naming the grant is the consent: a script that names what it grants has said yes.
      grant,
      delegateTo: userKeyOf(body.delegateTo),
      settings: settingsIn(body.settings),
    })
    if (outcome.ok) return Response.json(outcome)
    if (outcome.needsGrant) {
      const asked = (outcome.permissions ?? []).map((p) => p.permission)
      const missing = asked.filter((p) => !grant.includes(p))
      const extra = grant.filter((p) => !asked.includes(p))
      return problem(409, {
        code: 'grant-mismatch',
        title: `${name} asks for other permissions than were granted`,
        detail: outcome.message,
        items: [
          ...missing.map((p) => `not granted: ${p}`),
          ...extra.map((p) => `not asked for: ${p}`),
        ],
      })
    }
    return problem(409, { code: 'install-refused', ...refusal(outcome) })
  }

  /** Undoes an apply (story 167), as `site revert` does here; files it replaced come back too. */
  async function revertBundleRun(
    request: Request,
    principal: Principal,
    runId: string,
  ): Promise<Response> {
    if (!atLeast('content')) return notAtLevel('content', 'reverts')
    if (!mayChange(principal))
      return problem(403, { code: 'forbidden', title: 'You may not change this environment' })
    if (!fromThisSiteOrBearer(request)) return new Response('Forbidden', { status: 403 })
    const body = (await request.json().catch(() => ({}))) as {
      force?: unknown
      resolutions?: unknown
      resolveAll?: unknown
    }
    const given = answersOf(body)
    if (!given)
      return problem(400, {
        code: 'unknown-answer',
        title: `An answer is ${REVERT_RESOLUTIONS.join(' or ')}`,
      })
    // An extension's content is put back by uninstalling it (story 306).
    const run = await new TransferRunRepository(db).byId(runId)
    if (run?.changeKind === 'members' || run?.changeKind === 'users')
      return problem(409, {
        code: `${run.changeKind}-run`,
        title: `That run imported a ${run.changeKind} file`,
        detail: `It is undone on its own, with \`crombolo ${run.changeKind} revert\`.`,
      })
    if (run?.bundleType === 'extension')
      return problem(409, {
        code: 'extension-run',
        title: "That run brought an extension's content",
        detail: `It is put back by uninstalling ${run.packageName ?? 'the extension'}, with its content reverted.`,
      })
    // Story 833: a change asks its own rights and workflows, which this route does not.
    if (run && !['bundle', 'replace'].includes(run.changeKind ?? 'bundle') && !principal.isAdmin)
      return problem(409, {
        code: 'change-run',
        title: 'That run is a change made here',
        detail: 'It is undone with `crombolo revert`.',
      })
    // A run that installed code or changed templates changes code back, which needs what it did.
    const { installed } = await sectionsOf(db, runId)
    if (
      (installedCode(config, installed) ||
        swappedSections(config, installed).includes('components')) &&
      (!atLeast('all') ||
        !may(principal, RemotePermissions.ApplyTypes) ||
        !may(principal, RemotePermissions.InstallCode))
    )
      return problem(403, {
        code: 'forbidden-code',
        title: "Reverting that run changes this site's code",
        detail:
          'It needs CROMBOLO_REMOTE_ACCESS=all, Crombolo.Remote.ApplyTypes and Crombolo.Remote.InstallCode.',
      })
    // A run that replaced files changes structure back, which needs the same as it did.
    const swapped = swappedSections(config, installed)
    if (swapped.length > 0 && (!atLeast('all') || !may(principal, RemotePermissions.ApplyTypes)))
      return problem(403, {
        code: 'forbidden-structure',
        title: "Reverting that run changes this site's structure",
        detail: 'It needs CROMBOLO_REMOTE_ACCESS=all and Crombolo.Remote.ApplyTypes.',
      })
    // The words and files changed since are lost where it is told to go over what was changed.
    const words =
      body.force === true
        ? { resolutions: { dictionary: 'discard' as const }, changedFiles: 'discard' as const }
        : {}
    const answer = {
      ...words,
      ...given,
      resolutions: { ...words.resolutions, ...given.resolutions },
    }
    const cutShort = (await finishReverts(db, config)).find(({ of }) => of === runId)
    if (cutShort) {
      await audit(principal, request, 'RemoteBundleReverted', `${runId} as run ${cutShort.run}`)
      await options.onApplied?.()
      return Response.json({
        ...{ runId: cutShort.run, reverted: runId, finished: true },
        ...{ restored: [], recycled: [], asDrafts: [], rulesLeft: [], placesLeft: [] },
        files: cutShort.files,
      })
    }
    const result = await revertImport(
      db,
      config,
      runId,
      {
        ...given,
        force: body.force === true,
        nodeId: config.nodeId,
        backOfficePath: config.backOfficePath,
        mayOpen: mayOpenPage(db, userActor(principal)),
      },
      answer,
    )
    if (!result.runId)
      return problem(409, {
        code: 'revert-refused',
        title: 'The revert was refused; nothing was changed',
        items: result.check.findings.map(({ code, message }) =>
          [message, ...revertResolutionsFor(code).map((how) => `  ${how}`)].join('\n'),
        ),
      })
    await audit(principal, request, 'RemoteBundleReverted', `${runId} as run ${result.runId}`)
    await options.onApplied?.()
    return Response.json({
      runId: result.runId,
      reverted: runId,
      restored: result.restored,
      recycled: result.recycled,
      asDrafts: result.asDrafts,
      rulesLeft: result.rulesLeft,
      placesLeft: result.placesLeft,
      finished: false,
      files: result.files,
    })
  }

  /**
   * A new server, through the supervising `crombolo start` (story 241): any
   * administrator, or CI whose rule may install code, at the `all` level.
   */
  async function restartSite(request: Request, principal: Principal): Promise<Response> {
    if (!atLeast('all')) return notAtLevel('all', 'restarts')
    const allowed = principal.ci ? may(principal, RemotePermissions.InstallCode) : principal.isAdmin
    if (!allowed)
      return problem(403, { code: 'forbidden', title: 'Only an administrator restarts this site' })
    if (!fromThisSiteOrBearer(request)) return new Response('Forbidden', { status: 403 })
    if (!options.restart)
      return problem(409, {
        code: 'not-supervised',
        title: 'Nothing here can restart this site',
        detail:
          'It was not started with `crombolo start`, which restarts it; restart it the way its host does.',
      })
    const outcome = await options.restart()
    await audit(
      principal,
      request,
      outcome.ok ? 'RemoteRestart' : 'RemoteRestartFailed',
      outcome.since
        ? 'this server stops, and a new one starts'
        : outcome.ok
          ? 'a new server is serving'
          : (outcome.reason ?? 'the new server did not start'),
    )
    if (!outcome.ok)
      return problem(502, {
        code: 'restart-failed',
        title: 'The new server did not start; the old one is still serving',
        detail: outcome.reason,
      })
    if (outcome.since)
      return Response.json({ restarted: false, restarting: outcome.since }, { status: 202 })
    return Response.json({ restarted: true })
  }

  /** How the last restart went, to who may ask for one. */
  function lastRestart(principal: Principal): Response {
    if (!atLeast('all')) return notAtLevel('all', 'restarts')
    const allowed = principal.ci ? may(principal, RemotePermissions.InstallCode) : principal.isAdmin
    if (!allowed)
      return problem(403, { code: 'forbidden', title: 'Only an administrator restarts this site' })
    const last = options.lastRestart?.()
    return Response.json({
      last: last ? { at: last.at, ok: last.ok, reason: last.reason ?? null } : null,
    })
  }

  async function startPush(request: Request, url: URL, principal: Principal): Promise<Response> {
    if (!may(principal, RemotePermissions.Push))
      return problem(403, { code: 'forbidden', title: 'You may not push to this environment' })
    if (settings.protected && !may(principal, RemotePermissions.PushProtected))
      return problem(403, {
        code: 'forbidden-protected',
        title: 'This environment is protected',
        detail: 'Pushing here replaces something people rely on, and needs its own permission.',
      })
    const covered = await workflowCovers(
      principal,
      'push the whole site',
      'Push with your own command-line sign-in, or publish the pages one by one.',
    )
    if (covered) return covered
    const declared = request.headers.get('crombolo-sha256')?.toLowerCase()
    const passphrase = request.headers.get('crombolo-passphrase')
    const refused = passphraseProblem(passphrase)
    if (refused) return refused
    if (!declared || !/^[0-9a-f]{64}$/.test(declared))
      return problem(400, { code: 'hash-required', title: 'Crombolo-Sha256 is required' })
    if (settings.protected && settings.approvals && !secretKey)
      return problem(503, {
        code: 'approvals-unavailable',
        title: 'Approvals need CROMBOLO_SECRET_KEY on the server',
      })
    // Story 860: said before the file is sent for and a job is made.
    const unavailable = await assertMayStage(db, options.nodeState).catch((error: unknown) => error)
    if (unavailable instanceof StagingUnavailable) return stagingProblem(unavailable, problem)
    if (unavailable) throw unavailable

    await sweep()
    const id = crypto.randomUUID()
    const local = join(tmpdir(), `crombolo-remote-upload-${id}.tgz`)
    try {
      let received: { sha256: string; size: number } | undefined
      try {
        received = await receive(request, local)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The file is larger than this remote takes',
          detail: takesUpTo(settings.maxUploadBytes),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no file' })
      if (received.sha256 !== declared)
        return problem(400, {
          code: 'hash-mismatch',
          title: 'The file is not the one described',
          detail:
            'Its SHA-256 does not match Crombolo-Sha256: it was changed or cut short on the way.',
        })
      const key = jobFileKey(id, 'upload.tgz')
      await (await store()).put(key, Bun.file(local), { contentType: 'application/gzip' })
      const waits = settings.protected && settings.approvals
      await jobs.create({
        id,
        kind: 'push',
        environment: settings.environment,
        requestedBy: principal.id,
        requestedByName: principal.name,
        options: {},
        state: waits ? 'approval-required' : 'queued',
        beatSeconds: BEAT_SECONDS,
        expiresAt: new Date(Date.now() + (waits ? APPROVAL_SECONDS : JOB_FILE_SECONDS) * 1000),
      })
      await jobs.update(id, {
        fileKey: key,
        fileSize: received.size,
        sha256: received.sha256,
        ...(waits && secretKey ? { secret: sealSecret(passphrase as string, secretKey) } : {}),
      })
      await audit(principal, request, 'RemotePush', waits ? 'waiting for approval' : 'started')
      if (!waits) run(id, pushWork(id, passphrase as string, principal.name))
      return Response.json(await describe((await jobs.get(id)) as RemoteJob, url.origin), {
        status: 202,
      })
    } finally {
      await rm(local, { force: true })
    }
  }

  async function decide(
    request: Request,
    url: URL,
    principal: Principal,
    id: string,
    approve: boolean,
  ): Promise<Response> {
    if (!fromThisSiteOrBearer(request)) return new Response('Forbidden', { status: 403 })
    // CI never approves, whatever its rule holds: a second person is the point.
    if (principal.ci)
      return problem(403, { code: 'ci-cannot-approve', title: 'CI cannot approve pushes' })
    if (principal.viaToken)
      return problem(403, {
        code: 'token-cannot-approve',
        title: 'A command-line token cannot approve pushes',
        detail: 'Approve or decline it signed in as yourself.',
      })
    if (principal.viaExchange)
      return problem(403, {
        code: 'exchange-cannot-approve',
        title: 'A sign-in through another service cannot approve pushes',
        detail: 'Approve or decline it signed in as yourself.',
      })
    const job = await jobs.get(id)
    if (job?.kind !== 'push')
      return problem(404, { code: 'not-found', title: 'There is no such push' })
    if (job.state !== 'approval-required')
      return problem(409, { code: 'not-waiting', title: 'This push is not waiting for approval' })
    if (!may(principal, RemotePermissions.PushProtected))
      return problem(403, { code: 'forbidden', title: 'You may not approve pushes here' })
    if (job.requestedBy === principal.id)
      return problem(403, {
        code: 'own-push',
        title: 'Someone else has to approve your push',
      })
    if (job.expiresAt.getTime() < Date.now()) {
      await sweep()
      return problem(409, { code: 'approval-expired', title: 'This push waited too long' })
    }
    // Story 240: a comment, kept on the job and in the audit.
    const said = (await request.json().catch(() => ({}))) as { comment?: unknown }
    const comment =
      typeof said?.comment === 'string' && said.comment.trim() ? said.comment.trim() : null
    const moved = await jobs.transition(id, 'approval-required', {
      state: approve ? 'queued' : 'refused',
      decidedBy: principal.id,
      decidedAt: new Date(),
      decisionComment: comment,
      ...(approve
        ? { expiresAt: new Date(Date.now() + JOB_FILE_SECONDS * 1000) }
        : {
            secret: null,
            problem: {
              code: 'declined',
              title: `${principal.name} declined it`,
              ...(comment ? { detail: comment } : {}),
            },
          }),
    })
    if (!moved) return problem(409, { code: 'not-waiting', title: 'Someone else decided it first' })
    await audit(
      principal,
      request,
      approve ? 'RemotePushApproved' : 'RemotePushDeclined',
      `${job.requestedByName}${comment ? `: ${comment}` : ''}`,
    )
    if (approve && job.secret && secretKey)
      run(id, pushWork(id, openSecret(job.secret, secretKey), job.requestedByName))
    return Response.json(await describe((await jobs.get(id)) as RemoteJob, url.origin))
  }

  /**
   * What a push would do here, from the file's node keys and section paths
   * alone — no upload, nothing written (`push-check`, story 108). Paths are
   * answered by section, never as this server's own.
   */
  async function pushCheck(request: Request, principal: Principal): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as {
      nodes?: unknown
      files?: unknown
      live?: unknown
      saysNoRule?: unknown
      sitesOwn?: unknown
    }
    const strings = (value: unknown) =>
      Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
    const nodes = strings(body.nodes)
    const files = strings(body.files)
    const folders = [
      { section: 'schema', dir: config.schemaDir },
      { section: 'components', dir: config.componentsDir },
      { section: 'styles', dir: config.stylesheetsDir },
      { section: 'scripts', dir: config.scriptsDir },
      { section: 'public', dir: config.publicDir },
    ]
    const summary = await replaceSummary(
      db,
      { nodes: nodes.map((key) => ({ key })) } as unknown as ContentSet,
      new Set(files),
      folders,
    )
    const relative = (path: string) => {
      const folder = folders.find((f) => path.startsWith(`${f.dir}${sep}`))
      return folder
        ? `${folder.section}/${path
            .slice(folder.dir.length + 1)
            .split(sep)
            .join('/')}`
        : path
    }
    const says = typeof body.live === 'object' && body.live !== null && !Array.isArray(body.live)
    const said: SaidLive[] = Object.entries(says ? (body.live as object) : {}).flatMap(
      ([key, live]) =>
        Array.isArray(live)
          ? [{ key, live: live.filter((c) => c === null || typeof c === 'string') }]
          : [],
    )
    const named = <T extends { key: string; name: string }>(items: T[]) =>
      Promise.all(
        items.map(async (item) =>
          (await mayOpen(db, principal, item.key)) ? item : { ...item, name: item.key },
        ),
      )
    const takesDown = await named(await takenDownBy(db, said))
    const unsaid =
      typeof body.saysNoRule === 'object' &&
      body.saysNoRule !== null &&
      !Array.isArray(body.saysNoRule)
        ? Object.entries(body.saysNoRule).flatMap(([key, kind]): SaidAccess[] =>
            kind === 'document' || kind === 'media' ? [{ key, kind }] : [],
          )
        : undefined
    const own =
      typeof body.sitesOwn === 'object' && body.sitesOwn !== null && !Array.isArray(body.sitesOwn)
        ? new Map(
            Object.entries(body.sitesOwn).filter(
              (entry): entry is [string, string] =>
                sitesOwnKind(entry[0]) !== undefined && typeof entry[1] === 'string',
            ),
          )
        : undefined
    const carriesSchema = files.some((path) => path.startsWith('schema/'))
    return Response.json({
      environment: settings.environment,
      recycles: summary.leaving,
      ...(says ? { takesDown } : {}),
      ...(unsaid ? { rulesLeft: await named(await rulesLeftBy(db, unsaid)) } : {}),
      ...(own ? { left: (await siteUsed(db)) ? leavesHere(config, own, carriesSchema) : [] } : {}),
      removesFiles: summary.filesRemoved.map(relative).sort(),
      keepsPeople: true,
    })
  }

  /** Short-lived links to media files, for a pull that carries their metadata only. */
  async function mediaLinks(request: Request, url: URL): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as { keys?: unknown }
    const keys = Array.isArray(body.keys)
      ? body.keys.filter((k): k is string => typeof k === 'string')
      : []
    if (keys.length > MAX_LINKS)
      return problem(400, { code: 'too-many', title: `At most ${MAX_LINKS} keys at a time` })
    const media = await store()
    const links: Record<string, { url: string; size: number; etag: string } | null> = {}
    for (const key of keys) {
      const found = isPersonPicture(key) ? undefined : await media.get(key)
      links[key] = found
        ? {
            url:
              media.publicUrl?.(key) ??
              `${url.origin}${REMOTE_API_PATH}/environments/${settings.environment}/media/${key
                .split('/')
                .map(encodeURIComponent)
                .join('/')}`,
            size: found.size,
            etag: found.etag,
          }
        : null
    }
    return Response.json({ links })
  }

  async function mediaHave(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as { blobs?: unknown }
    const blobs = Array.isArray(body.blobs) ? body.blobs.slice(0, MAX_LINKS * 10) : []
    const media = await store()
    const have: string[] = []
    for (const blob of blobs) {
      if (!blob || typeof blob !== 'object') continue
      const { key, etag } = blob as { key?: unknown; etag?: unknown }
      if (typeof key !== 'string') continue
      const found = isPersonPicture(key) ? undefined : await media.get(key)
      if (found && (typeof etag !== 'string' || found.etag === etag)) have.push(key)
    }
    return Response.json({ have })
  }

  async function mediaGet(key: string): Promise<Response> {
    const found = await (await store()).get(key)
    if (!found) return problem(404, { code: 'not-found', title: 'There is no such media file' })
    if (found.localPath)
      return new Response(Bun.file(found.localPath), {
        headers: { 'content-type': found.contentType, etag: found.etag },
      })
    const stream = found.stream
      ? await found.stream()
      : new Blob([new Uint8Array(await found.bytes())]).stream()
    return new Response(stream, {
      headers: {
        'content-type': found.contentType,
        'content-length': String(found.size),
        etag: found.etag,
      },
    })
  }

  async function mediaPut(request: Request, key: string): Promise<Response> {
    const declared = request.headers.get('crombolo-sha256')?.toLowerCase()
    if (!declared)
      return problem(400, { code: 'hash-required', title: 'Crombolo-Sha256 is required' })
    const local = join(tmpdir(), `crombolo-remote-media-${crypto.randomUUID()}`)
    try {
      let received: { sha256: string; size: number } | undefined
      try {
        received = await receive(request, local)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The file is larger than this remote takes',
          detail: takesUpTo(settings.maxUploadBytes),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no file' })
      if (received.sha256 !== declared)
        return problem(400, { code: 'hash-mismatch', title: 'The file is not the one described' })
      await (await store()).put(key, Bun.file(local))
      return new Response(null, { status: 204 })
    } finally {
      await rm(local, { force: true })
    }
  }

  async function download(id: string, principal: Principal): Promise<Response> {
    const job = await jobs.get(id)
    if (job?.kind !== 'pull' || job.requestedBy !== principal.id)
      return problem(404, { code: 'not-found', title: 'There is no such download' })
    if (job.state !== 'done' || !job.fileKey || job.expiresAt.getTime() < Date.now())
      return problem(410, { code: 'gone', title: 'This download has expired' })
    const found = await (await store()).get(job.fileKey)
    if (!found) return problem(410, { code: 'gone', title: 'This download has expired' })
    const body = found.localPath
      ? Bun.file(found.localPath)
      : found.stream
        ? await found.stream()
        : new Uint8Array(await found.bytes())
    return new Response(body as BodyInit, {
      headers: {
        'content-type': 'application/gzip',
        'content-length': String(found.size),
        'content-disposition': `attachment; filename="${settings.environment}.tgz"`,
      },
    })
  }

  const mediaKeyOf = (rest: string): string | undefined => {
    try {
      const key = rest.split('/').map(decodeURIComponent).join('/')
      return key &&
        !key.split('/').includes('..') &&
        !key.startsWith('.remote/') &&
        !isPersonPicture(key)
        ? key
        : undefined
    } catch {
      return undefined
    }
  }

  const nothingHere = () => problem(404, { code: 'not-found', title: 'There is nothing here' })
  const JOB = /^[0-9a-f-]{36}$/

  // Story 167: the site's level first, then the person's permissions.
  const pullRefusal = () => (atLeast('read') ? undefined : notAtLevel('read', 'pulls'))
  const pushRefusal = (principal: Principal) => {
    if (!atLeast('all')) return notAtLevel('all', 'whole-site pushes')
    // Push and protection are refused by their own routes first, as before story 167.
    if (mayChange(principal) && !may(principal, RemotePermissions.ApplyTypes))
      return problem(403, {
        code: 'forbidden-structure',
        title: 'You may not push a whole site here',
        detail:
          "A push replaces the site's content types, views and code, which needs Crombolo.Remote.ApplyTypes.",
      })
    // Its templates are code, and what a push will change is not known until it is uploaded (story 336).
    if (mayChange(principal) && !may(principal, RemotePermissions.InstallCode))
      return problem(403, {
        code: 'forbidden-code',
        title: 'You may not push a whole site here',
        detail:
          'A push replaces the site\'s templates, which are code, so it needs "Install code on this site" (Crombolo.Remote.InstallCode).',
      })
    return undefined
  }
  const mayPush = (principal: Principal) =>
    may(principal, RemotePermissions.Push) &&
    (!settings.protected || may(principal, RemotePermissions.PushProtected))
  const mayNotPush = () =>
    problem(403, { code: 'forbidden', title: 'You may not push to this environment' })
  const mayNotPull = () =>
    problem(403, { code: 'forbidden', title: 'You may not pull from this environment' })

  /** Below `environments/<this environment>/`. */
  const environmentRoutes = routeTable<RemoteContext>([
    read('audit', ({ url, principal }) => readAudit(url, principal)),
    // Story 545: whether this site answers the asking site's account, for its back office;
    // story 547: with the entries waiting for that account, for the switcher's mark.
    read('status', async ({ principal }) =>
      Response.json(
        {
          status: 'answering',
          name: config.siteName,
          environment: settings.environment,
          toReview:
            entriesHeldRoutes && !principal.ci && entryAccess(principal).read
              ? await entriesHeldRoutes.toReview()
              : 0,
        },
        { headers: { 'cache-control': 'no-store' } },
      ),
    ),
    // Story 636: what an upgrade would hold, before it runs; with ?files, each file's bytes.
    read('holding-pages', async ({ url, principal }) => {
      if (!options.holdingPages) return nothingHere()
      if (!principal.isAdmin || principal.ci)
        return problem(403, { code: 'forbidden', title: 'Only an administrator collects it.' })
      const withFiles = url.searchParams.has('files')
      const copy = await options.holdingPages()
      return Response.json(
        {
          fallback: copy.fallback,
          bytes: copy.bytes,
          pages: copy.pages.map((page) => ({
            document: page.rule.document,
            host: page.rule.host ?? null,
            culture: page.rule.culture ?? null,
            url: page.url,
            bytes: page.bytes,
            ...(withFiles ? { html: page.html } : {}),
            files: [...page.files].map(([path, file]) => ({
              path,
              type: file.type,
              bytes: file.bytes.length,
              ...(withFiles ? { data: Buffer.from(file.bytes).toString('base64') } : {}),
            })),
            left: page.left,
          })),
        },
        { headers: { 'cache-control': 'no-store' } },
      )
    }),
    // Story 588: a visitor's search of the published pages, whoever asks.
    read(SITE_SEARCH, async ({ url, principal }) => {
      if (!options.siteSearch) return nothingHere()
      if (!hasSection(principal, 'site'))
        return problem(403, { code: 'forbidden', title: 'You may not search content here' })
      return answerSiteSearch(
        db,
        options.siteSearch,
        url.searchParams,
        (title) => problem(400, { code: 'bad-query', title }),
        () =>
          problem(503, {
            code: 'search-unavailable',
            title: 'Site search is not answering now. Try again shortly.',
          }),
      )
    }),
    // Story 603: what visitors search for; nothing here is content, so a locked site allows it.
    any(SITE_SEARCHES, 'allowed', ({ request, principal }) =>
      options.siteSearches ? options.siteSearches.handle(request, '', principal) : nothingHere(),
    ),
    // Story 770: it changes no code and no content, so a locked site allows it.
    any(COMPONENT_MIDDLEWARE, 'allowed', ({ request, principal }) =>
      options.middlewareSwitch
        ? options.middlewareSwitch.handle(request, principal)
        : nothingHere(),
    ),
    // Story 602: the analytics tool's setup and figures; nothing here is content.
    any(`${ANALYTICS}/*rest`, 'allowed', ({ request, principal }, { rest }) =>
      options.analytics ? options.analytics.handle(request, rest ?? '', principal) : nothingHere(),
    ),
    any(`${SITE_SEARCHES}/*rest`, 'allowed', ({ request, principal }, { rest }) =>
      options.siteSearches
        ? options.siteSearches.handle(request, rest ?? '', principal)
        : nothingHere(),
    ),
    mount('', searchIndexRoutes.routes),
    // Story 596: the words that mean the same in site search.
    any(`${SYNONYMS}/*rest`, 'content', ({ request, principal }, { rest }) =>
      options.synonyms ? options.synonyms.handle(request, rest ?? '', principal) : nothingHere(),
    ),
    any('languages/*rest', 'content', ({ request, principal }, { rest }) => {
      if (!options.languageDeletion) return nothingHere()
      if (writes(request.method) && !atLeast('content'))
        return notAtLevel('content', 'changes to its languages')
      return options.languageDeletion.handle(request, rest ?? '', principal)
    }),
    // Story 708: a webhook is the environment's own, written straight to it.
    any(`${WEBHOOKS}/*rest`, 'allowed', ({ request, principal }, { rest }) =>
      options.webhooks ? options.webhooks.handle(request, rest ?? '', principal) : nothingHere(),
    ),
    // Story 852: classified inside, since some of them are the site's own.
    any(`${SEO_SETTINGS}/*rest`, 'allowed', ({ request, principal }, { rest }) => {
      if (!options.seo) return nothingHere()
      if (writes(request.method) && !atLeast('content'))
        return notAtLevel('content', 'changes to its search settings')
      return options.seo.handle(request, rest ?? '', principal)
    }),
    ...(options.content
      ? [
          mount(
            '',
            options.content.routes(() =>
              atLeast('content') ? undefined : notAtLevel('content', 'changes to content'),
            ),
          ),
        ]
      : []),
    // Story 799: it changes nothing a visitor or an editor sees, so a locked site allows it.
    any('inspect/*rest', 'allowed', async ({ request, url, principal }, { rest }) =>
      options.developerTools
        ? options
            .developerTools()
            .routes.handle(request, `inspect/${rest ?? ''}`, { request, url, principal }, gate)
        : nothingHere(),
    ),
    // Finding pages by their facts (story 183), as the signed-in user, as in the back office.
    write('POST', 'content/query', 'allowed', async ({ request, principal }) => {
      if (!hasSection(principal, 'pages'))
        return problem(403, { code: 'forbidden', title: PAGES_NEEDED })
      const named = await readingIn(request, principal)
      if (named instanceof Response) return named
      const asked: unknown = await request.json().catch(() => undefined)
      // A place they may not open is answered as one that is not there.
      const { under, parent } = (asked ?? {}) as { under?: unknown; parent?: unknown }
      for (const place of [under, parent]) {
        if (typeof place !== 'string' || !looksLikeKey(place.trim())) continue
        const found = await resolveWithin(db, principal, [ObjectTypes.Document], place, named?.id)
        if (!found.ok)
          return problem(404, { code: 'not-found', title: describeRefFailure(place, found) })
      }
      return answerContentQuery(db, contentQueryScope(principal), asked, named?.id)
    }),
    mount('', membersFileRoutes.routes),
    ...(membersHeldRoutes ? [mount('', membersHeldRoutes.routes)] : []),
    any('members-held/:held/*rest', 'allowed', () => nothingHere()),
    mount('', memberRoutes.routes),
    mount('', backgroundJobRoutes.routes),
    mount('', userRoutes.routes),
    // classified inside form-entries-routes
    any(`${FORM_ENTRIES_HELD}/*rest`, 'allowed', async ({ request, url, principal }, { rest }) => {
      if (!entriesHeldRoutes) return nothingHere()
      if (principal.ci)
        return problem(403, { code: 'needs-person', title: 'Form entries need a person' })
      if (request.method !== 'GET') {
        const level = atLeast('content') ? undefined : notAtLevel('content', 'changes to entries')
        if (level) return level
      }
      const access = entryAccess(principal)
      // The asking site may see less than its account may here, never more.
      if (url.searchParams.get('sensitive') === 'false') access.sensitive = false
      if (url.searchParams.get('manage') === 'false' || !access.sensitive) access.manage = false
      const answered = await entriesHeldRoutes.handle(
        request,
        url,
        principal,
        access,
        rest ?? '',
        gate,
      )
      return answered ?? nothingHere()
    }),
    ...(formEntryRoutes ? [mount('', formEntryRoutes.routes)] : []),
    ...(approvalRoutes ? [mount('', approvalRoutes.routes)] : []),
    ...(commentRoutes ? [mount('', commentRoutes)] : []),
    ...(translationRoutes ? [mount('', translationRoutes)] : []),
    read('inbox', async ({ url, principal }) => {
      const answer = await answerInbox(inbox, principal, url.searchParams)
      return answer
        ? Response.json(answer)
        : problem(400, {
            code: 'bad-query',
            title:
              'skip and take are whole numbers, take 0–100; kind is approval, entry or comment; show is you, everything or done; state is submitted, approved or rejected',
          })
    }),
    ...(undoRoutes ? [mount('', undoRoutes)] : []),
    ...(mediaLibraryRoutes ? [mount('', mediaLibraryRoutes.routes)] : []),
    mount('', publishedRoutes.routes),
    mount('', receivedRoutes.routes),
    ...(siteTablesRoutes ? [mount('', siteTablesRoutes.routes)] : []),
    // Story 1257: before a change by its id, as `jobs` is none.
    read('changes/jobs', ({ principal }) => options.changeJobs?.list(principal)),
    read('changes/jobs/:id', ({ principal }, { id }) =>
      JOB.test(id ?? '') ? options.changeJobs?.show(principal, id as string) : undefined,
    ),
    ...(changeRoutes ? [mount('', changeRoutes.routes)] : []),
    ...(workspaceRoutes ? [mount('', workspaceRoutes.routes)] : []),
    ...(schemaRoutes ? [mount('', schemaRoutes.routes)] : []),
    write('POST', 'restart', 'allowed', ({ request, principal }) =>
      restartSite(request, principal),
    ),
    read('restart', ({ principal }) => lastRestart(principal)),
    ...(activityRoutes ? [mount('', activityRoutes.routes)] : []),
    // 543: version check; 544: settings take only secrets on a locked site, refused inside
    any('installed/*rest', 'allowed', ({ request, principal }, { rest }) =>
      manageBundles(request, principal, rest ? `installed/${rest}` : 'installed'),
    ),
    // Story 871: the version an install would take, to be named when it is asked for.
    read('extension-offer', ({ request, principal }) => manageBundles(request, principal, 'offer')),
    // 543: gives up on a job, installing and removing nothing
    any('extension-jobs/*rest', 'allowed', ({ request, principal }, { rest }) =>
      manageBundles(request, principal, rest ? `jobs/${rest}` : 'jobs'),
    ),
    write('PUT', 'bundles', 'content', ({ request, principal }) => applyBundle(request, principal)),
    read('runs', ({ url, principal }) => listRuns(url, principal)),
    write('POST', 'runs/:id/revert', 'content', ({ request, principal }, { id }) =>
      JOB.test(id ?? '') ? revertBundleRun(request, principal, id as string) : undefined,
    ),
    any('pulls', 'allowed', ({ request, url, principal }) => {
      const refusal = pullRefusal()
      if (refusal) return refusal
      return request.method === 'POST' ? startPull(request, url, principal) : undefined
    }),
    any('pushes', 'content', ({ request, url, principal }) => {
      const refusal = pushRefusal(principal)
      if (refusal) return refusal
      return request.method === 'PUT' ? startPush(request, url, principal) : undefined
    }),
    any('pushes/check', 'allowed', ({ request, principal }) => {
      const refusal = pushRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'POST') return undefined
      return mayPush(principal) ? pushCheck(request, principal) : mayNotPush()
    }),
    any('media/links', 'allowed', ({ request, url, principal }) => {
      const refusal = pullRefusal()
      if (refusal) return refusal
      if (request.method !== 'POST') return undefined
      return may(principal, RemotePermissions.Pull) ? mediaLinks(request, url) : mayNotPull()
    }),
    any('media/have', 'allowed', ({ request, principal }) => {
      const refusal =
        (request.method === 'GET' ? pullRefusal() : undefined) ?? pushRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'POST') return undefined
      return may(principal, RemotePermissions.Push) ? mediaHave(request) : mayNotPush()
    }),
    read('media/*key', ({ principal }, { key }) => {
      const refusal = pullRefusal()
      if (refusal) return refusal
      const found = mediaKeyOf(key ?? '')
      if (!found) return problem(400, { code: 'bad-key', title: 'That is not a media key' })
      return may(principal, RemotePermissions.Pull) ? mediaGet(found) : mayNotPull()
    }),
    write('PUT', 'media/*key', 'content', ({ request, principal }, { key }) => {
      const refusal = pushRefusal(principal)
      if (refusal) return refusal
      const found = mediaKeyOf(key ?? '')
      if (!found) return problem(400, { code: 'bad-key', title: 'That is not a media key' })
      return mayPush(principal) ? mediaPut(request, found) : mayNotPush()
    }),
    any('media/*key', 'allowed', (_, { key }) =>
      mediaKeyOf(key ?? '')
        ? undefined
        : problem(400, { code: 'bad-key', title: 'That is not a media key' }),
    ),
  ])

  const routes = routeTable<RemoteContext>([
    // Who this is, for `crombolo whoami`: a person, or CI acting by a rule.
    read('me', ({ principal }) =>
      Response.json({
        name: principal.name,
        kind: principal.ci ? 'ci' : 'person',
        ...(principal.ci ? { rule: principal.ci.rule, run: principal.ci.claims } : {}),
        permissions: Object.values(RemotePermissions).filter((verb) => may(principal, verb)),
      }),
    ),
    any('trust/*rest', 'allowed', ({ request, principal }, { rest }) =>
      trustRoute(request, principal, rest ? `trust/${rest}` : 'trust'),
    ),
    read('environments', ({ principal }) =>
      Response.json([
        {
          ...environment(),
          may: {
            pull: atLeast('read') && may(principal, RemotePermissions.Pull),
            // A whole-site push changes structure, so it needs that right and the top level.
            // A push replaces templates too, which are code (story 336).
            push:
              atLeast('all') &&
              mayChange(principal) &&
              may(principal, RemotePermissions.ApplyTypes) &&
              may(principal, RemotePermissions.InstallCode),
            apply: atLeast('content') && mayChange(principal),
            applyStructure:
              atLeast('all') &&
              mayChange(principal) &&
              may(principal, RemotePermissions.ApplyTypes),
            audit: mayReadAudit(principal),
            backgroundJobs: backgroundJobRoutes.may(principal),
            extensionActivity: activityRoutes?.may(principal) ?? false,
            mediaLibrary: mediaLibraryRoutes?.mayMedia(principal) ?? false,
            contentShow: mediaLibraryRoutes?.mayContent(principal) ?? false,
            schemaEdit: schemaRoutes?.mayEdit(principal) ?? false,
            applyChanges:
              Boolean(changeRoutes?.capabilities().length) &&
              atLeast('content') &&
              mayApplyChanges(principal, config.applyChangesBy, may),
          },
        },
      ]),
    ),
    read('jobs/:id', async ({ url, principal }, { id }) => {
      if (!JOB.test(id ?? '')) return undefined
      const found = await jobs.get(id as string)
      // A job is its requester's, and an approver's to look at.
      if (
        !found ||
        !isTransferJob(found) ||
        (found.requestedBy !== principal.id && !may(principal, RemotePermissions.PushProtected))
      )
        return problem(404, { code: 'not-found', title: 'There is no such job' })
      return Response.json(await describe(found, url.origin))
    }),
    read('jobs/:id/download', ({ principal }, { id }) =>
      JOB.test(id ?? '') ? download(id as string, principal) : undefined,
    ),
    // Approved, a waiting push runs.
    write('POST', 'jobs/:id/approve', 'content', ({ request, url, principal }, { id }) =>
      JOB.test(id ?? '') ? decide(request, url, principal, id as string, true) : undefined,
    ),
    write('POST', 'jobs/:id/decline', 'allowed', ({ request, url, principal }, { id }) =>
      JOB.test(id ?? '') ? decide(request, url, principal, id as string, false) : undefined,
    ),
    any('jobs/:id', 'allowed', (_, { id }) =>
      JOB.test(id ?? '') ? new Response(null, { status: 405 }) : undefined,
    ),
    any('jobs/:id/:action', 'allowed', (_, { id, action }) =>
      JOB.test(id ?? '') && ['download', 'approve', 'decline'].includes(action ?? '')
        ? new Response(null, { status: 405 })
        : undefined,
    ),
    mount(`environments/${settings.environment}`, environmentRoutes),
    any('environments/:environment/*what', 'allowed', (_, { environment: id, what }) => {
      if (!/^[a-z][a-z0-9-]*$/.test(id ?? '') || !what) return undefined
      return id === settings.environment
        ? new Response(null, { status: 405 })
        : problem(404, {
            code: 'no-such-environment',
            title: `There is no environment "${id}"`,
          })
    }),
  ])

  /** Every route but discovery and the token exchange, for someone already known. */
  async function routed(
    request: Request,
    url: URL,
    principal: Principal,
  ): Promise<Response | undefined> {
    const rest = url.pathname.slice(REMOTE_API_PATH.length + 1)
    return (await routes.handle(request, rest, { request, url, principal }, gate)) ?? nothingHere()
  }

  const personOf = async (request: Request) =>
    (await ci.principalOf(request)) ?? (await options.authenticate(request))

  return {
    personOf: async (request) => (settings.enabled ? personOf(request) : undefined),

    trust: trustRoute,

    routes,

    isUpload(request, url) {
      if (!settings.enabled || request.method !== 'PUT') return false
      const prefix = `${REMOTE_API_PATH}/environments/${settings.environment}/`
      return (
        url.pathname === `${prefix}pushes` ||
        url.pathname === `${prefix}bundles` ||
        url.pathname === `${prefix}changes` ||
        url.pathname === `${prefix}changes/from-site` ||
        url.pathname.startsWith(`${prefix}media/`) ||
        (mediaLibraryRoutes?.isUpload(url.pathname.slice(prefix.length), request.method) ?? false)
      )
    },

    async handle(request, url) {
      const { pathname } = url
      if (pathname === REMOTE_DISCOVERY_PATH) {
        if (!settings.enabled) return undefined
        return request.method === 'GET'
          ? Response.json(await discovery(url.origin), {
              headers: { 'cache-control': 'no-store' },
            })
          : new Response(null, { status: 405 })
      }
      if (!pathname.startsWith(`${REMOTE_API_PATH}/`)) return undefined
      const notEnabled = () =>
        problem(404, { code: 'not-enabled', title: 'This site is not a remote' })
      if (pathname === `${REMOTE_API_PATH}/token`) {
        const people = options.people
        if (!settings.enabled && !people) return notEnabled()
        if (request.method !== 'POST') return new Response(null, { status: 405 })
        const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
        // One endpoint for both: the token's issuer says whether it is CI's or a person's.
        // A person's exchange answers with the remote off too (story 365); CI's does not.
        const issuer = people
          ? unverifiedIssuer(
              new URLSearchParams(await request.clone().text()).get('subject_token') ?? '',
            )
          : undefined
        if (people && issuer && (await people.handles(issuer)))
          return people.exchange(request, url, ip)
        return settings.enabled ? ci.exchange(request, url, ip) : notEnabled()
      }
      if (!settings.enabled) return notEnabled()
      // A CI token is good here and nowhere else; a person's is the back office's own.
      const principal = await personOf(request)
      askFor(principal)
      if (principal) askedBySignedIn()
      if (!principal)
        return problem(401, {
          code: 'sign-in-required',
          title: 'Sign in first',
          detail: 'Sign in with the device grant the discovery document names.',
        })
      return routed(request, url, principal)
    },

    /**
     * A request as `principal`, on this site, as a command run in its folder makes it
     * (story 386): the same routes, at every level, with the remote off as well.
     */
    handleAs(request, url, principal) {
      return local.run(true, () => routed(request, url, principal))
    },
  }
}
