/**
 * The Crombolo server.
 *
 * Route order matters and mirrors docs/architecture.md: static assets, the
 * non-contract security and branding endpoints, the contract-first Management
 * API, the SPA shells, then the front-end site.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import { timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  corsPolicy,
  createDeliveryApi,
  fillPreviewUrl,
  hasValidApiKey,
  isAllowedContentType,
  isPreflight,
  isPreview,
  memberAuthorizationEnabled,
  preflightResponse,
  previewOrigins,
  previewProblems,
  previewsInApp,
  previewUrlFor,
  resolveDeliveryApiSettings,
  withCors,
} from '@crombolo/api-delivery'
import {
  type ClientAddress,
  canReadDocument,
  createManagementApiRouter,
  DRAFTS_IN_IT_HEADER,
  type FileSystemPort,
  hasSection,
  MEMBERS_LEFT_OUT_HEADER,
  type Principal,
  type ServerEvent,
} from '@crombolo/api-management'
import {
  grantedOn,
  mayChangeArea,
  mayChangeAt,
  PREVIEW_IN,
  PREVIEW_IN_APP,
} from '@crombolo/api-management/domain'
import {
  AuthService,
  AuthStore,
  CliTokens,
  cookieNames,
  createAuthRoutes,
  expireCookie,
  isCliToken,
  isSafeMethod,
  isSameOrigin,
  memberCookieName,
  type OidcIdentity,
  type ResolvedIdentity,
  readCookie,
  serializeCookie,
} from '@crombolo/auth'
import {
  backOfficePolicy,
  collectManifests,
  type createBackOfficePaths,
  isSpaRoute,
  newNonce,
  renderAgentShell,
  renderBackOfficeShell,
  renderDeviceShell,
  renderLoginShell,
  renderRemoteApprovalShell,
  resolveGraphic,
  resolveLoginAsset,
  resolveStaticFile,
  SITE_CODE_SEGMENT,
  serveStaticFile,
} from '@crombolo/backoffice-host'
import type { RestoreAsChange } from '@crombolo/content'
import { servedContract } from '@crombolo/contracts'
import {
  ADMIN_GROUP_ALIAS,
  type AreaName,
  CACHE_KEEP_FOR_ALIAS,
  type Cart,
  COMMERCE_CART_TYPE_ALIAS,
  type CommerceConnector,
  contractPathFor,
  DEFAULT_UPLOAD_SETTINGS,
  DELIVERY_API_PREFIX,
  ElementPermissions,
  FILE_BODY_ALIAS,
  FILE_CONTENT_TYPE_ALIAS,
  fallbackPermissions,
  fileKindOf,
  hasAccessToSensitiveData,
  isFileTreeAlias,
  localReturnUrl,
  MANAGEMENT_API_PREFIX,
  MediaPermissions,
  managementApiPrefix,
  mediaFiles as mediaFilesOf,
  normaliseUuid,
  ObjectTypes,
  PREVIEW_HUB_PATH,
  PRODUCT_CATALOGUE_TYPE_ALIAS,
  RemotePermissions,
  SERVER_EVENT_HUB_PATH,
} from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  appendCacheInstruction,
  asEdit,
  asMainWriter,
  assertNodeMayWrite,
  besideLook,
  byActor,
  ContentTypeRepository,
  classifyContention,
  compareStates,
  copyOfState,
  currentAuditContext,
  currentSchemaState,
  type Db,
  DomainRepository,
  dropUnlistedScratch,
  ExternalLoginRepository,
  ensureKeyValue,
  externalLoginProvider,
  FormEntryRepository,
  fixWorkflowsSwitch,
  followRaised,
  type HoldingAnnouncement,
  inRequest,
  isOfType,
  isWorkspaceMember,
  JobRepository,
  keepScratchRecord,
  Locks,
  latestContentVersionId,
  listFormElements,
  MAIN_WORKSPACE_KEY,
  MediaAccessRepository,
  mainWriter,
  memoryStandings,
  NodeRepository,
  namingWorkspaces,
  noEdit,
  onlyLooking,
  PublicAccessRepository,
  RedirectRepository,
  readAllWorkflows,
  readLedger,
  readReport,
  readUrlOptions,
  readWorkflows,
  reloadSiteSearch,
  SharedLinkRepository,
  SITE_OWNER,
  SingleUseTokens,
  scratchRecord,
  scratchRecords,
  searchProvidersOf,
  siteSearch,
  siteSearchState,
  startAfterStanding,
  TransferRunRepository,
  UserGroupRepository,
  UserRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceHandoverRepository,
  WorkspaceLinkRepository,
  WorkspaceProcessRepository,
  WorkspaceRepository,
  type WorkspaceScope,
  WriteRejectedError,
  type WritesPaused,
  WritesPausedError,
  withAuditContext,
  worstMemoryState,
  writeAfterStanding,
} from '@crombolo/data'
import {
  BUNDLE_SCRIPT,
  BUNDLE_SCRIPT_PATH,
  cacheable,
  cacheControl,
  chosenLifetime,
  contentForNode,
  contentHash,
  currentInterceptPlace,
  DEFERRED_LOADER,
  DEFERRED_LOADER_PATH,
  DEFERRED_PATH,
  type DeveloperRenderResult,
  FORM_SCRIPT,
  FORM_SCRIPT_PATH,
  fieldsSaid,
  hashedAddress,
  ISLAND_LOADER_PATH,
  ISLAND_LOADER_SCRIPT,
  ISLANDS_PATH,
  interceptedSoFar,
  LIVE_EVENTS_PATH,
  LIVE_RELOAD_SCRIPT,
  LIVE_RELOAD_SCRIPT_PATH,
  type Lifetime,
  LineRecorder,
  languageVersions,
  lifetimeFor,
  notModified,
  outsideAfter,
  outsideInterception,
  outsideLines,
  type PageOutcome,
  PRIVATE_NO_STORE,
  PublishedCache,
  type PublishedContent,
  publishedEtag,
  type RememberedAnswer,
  RememberedAnswers,
  type Renderer,
  type RenderResult,
  type RequestMember,
  readDeferredAddress,
  recordIntercepted,
  rememberedHeaders,
  requestScope,
  resolveCacheSettings,
  SHOP_NOT_ANSWERING,
  type SiteServices,
  type SnapshotStatus,
  setAssetResolver,
  setFileResolver,
  splitHashedAddress,
  unchanged,
  urlsIn,
  type ViewSnapshots,
  validatorFor,
  withLiveReload,
} from '@crombolo/render'
import {
  CONTENT_TYPES_DIR,
  formComponentFiles,
  loadSchemaDirectory,
  type SyncReport,
} from '@crombolo/schema'
import { choicesFor } from '@crombolo/transfer'
import type { Server } from 'bun'
import { createNodeLookup } from './access.ts'
import { actionScaffold, componentSources } from './action-modules.ts'
import {
  ACTION_FLASH_COOKIE,
  type ActionPlace,
  type ActionRegistry,
  type ActionRun,
  actionRoutes,
  fromApp,
  PLACE_FIELD,
  postOf,
  readActionPlace,
  sentFrom,
  signActionPlace,
} from './actions.ts'
import {
  actionModuleText,
  changeActionFolder,
  FOLDER_HOLDS_ACTIONS,
  FOLDERS_IN_MAIN,
  readActions,
  workspaceActionText,
} from './actions-api.ts'
import { createAuditHost, createAuditSink, pluginAuditPlan, recordAudit } from './adapters/audit.ts'
import { itemNames } from './adapters/audit-names.ts'
import {
  carriedSchemaPicks,
  readCreatedBundlePackage,
  readSchemaPicks,
  schemaPickChoices,
  schemaPicksOf,
  writeCreatedBundlePackage,
  writeSchemaPicks,
} from './adapters/bundles.ts'
import {
  createPublishedContentSource,
  createWorkspaceDraftSource,
  loadDraftNode,
} from './adapters/documents.ts'
import { filesNotSaved, type SchemaFiles, schemaFiles } from './adapters/schema-files.ts'
import { createTypeTemplateFiles } from './adapters/type-templates.ts'
import { type AfterAsker, Afters, askingAfter, requestReference } from './after.ts'
import { ANALYTICS, ANALYTICS_SCRIPT_PATH, createAnalytics } from './analytics.ts'
import { askedBySignedIn, mayWait } from './answer-limits.ts'
import { changesServed, notingChanges } from './answer-wait.ts'
import { type AppFormsDeps, createAppForms } from './app-forms.ts'
import { PAGE_TOOLS_SCRIPT, PAGE_TOOLS_SCRIPT_PATH } from './app-page-script.ts'
import {
  appPageFrom,
  appParts,
  headHtml,
  headWords,
  pageShown,
  pagesRound,
} from './app-page-tools.ts'
import type { Approvals } from './approvals.ts'
import { handleApprovalsApi } from './approvals-api.ts'
import { BackgroundJobError, listJobs, readJobQuery, retryJob } from './background-jobs.ts'
import { createBinRoutes } from './bin-routes.ts'
import { type BundleActor, createBundleAdmin, settingsIn } from './bundle-admin.ts'
import { actingPrincipalOf } from './bundle-api.ts'
import type { BundleGrants } from './bundle-grants.ts'
import { CommandError, installBundleContent } from './bundle-install.ts'
import { BUNDLES_CHANGED_EVENT, type BundleReload, createBundleReloader } from './bundle-reload.ts'
import { BUNDLE_API_SEGMENT, bundleRouteGroups } from './bundles.ts'
import { busyResponse } from './busy.ts'
import { createChangeJobs } from './change-jobs.ts'
import { takesPublicFile } from './change-public-files.ts'
import { codeLeftOut, codeNotTaken } from './code-taken.ts'
import { handleCommerceApi } from './commerce-api.ts'
import type { CommerceCache } from './commerce-cache.ts'
import type { ShopCustomerSessions } from './commerce-customers.ts'
import type { CommerceHandleIndex } from './commerce-handles.ts'
import { cartCookieName } from './commerce-site.ts'
import { mayOpen } from './content-commands/reach.ts'
import { PUBLISHED_EVENT } from './content-events.ts'
import {
  DEVELOPER_SCRIPT,
  DEVELOPER_SCRIPT_PATH,
  DEVELOPER_TOOLS_COOKIE,
  DEVELOPER_TOOLS_SECONDS,
  type DeveloperPage,
  developerToolsOffice,
  developerToolsValue,
  mayBeFramed,
  withDeveloperScript,
} from './developer-page.ts'
import { type PageSharing, type RouteAsked, reportRoute, sentAfter } from './developer-route.ts'
import {
  createDeveloperTools,
  developerToolsRefusal,
  keepPageReport,
  keepReport,
  keepReported,
  pageToolsRefusal,
  type ReportedPage,
  toolsOf,
} from './developer-tools.ts'
import { createHandleApi } from './handle-api.ts'
import { answerInbox, createInbox, INBOX_CHANGED_EVENT } from './inbox.ts'
import { createPageCommentRoutes } from './page-comments-routes.ts'
import { fieldsOfTypes, markedFor, type PageToolsAsked, pageToolsOf } from './page-tools.ts'
import { RELEASES_CHANGED_EVENT } from './releases-list.ts'
import { reportHead } from './report-head.ts'
import { askFor, goesAheadOf, inTheWayResponse, watchScheduled } from './scheduled-in-main.ts'
import { createTranslationRoutes } from './translation-routes.ts'

/** `/sitemap.xml`, and with a catalogue its pages' and products' files (story 570). */
const SITEMAP_PATH = /^\/sitemap(-pages|-products-\d+)?\.xml$/

import { setsAllowed } from '@crombolo/mcp/tools'
import { refuseActionsBefore } from './actions-before.ts'
import { cartToCheckOut, deliveryCommerce } from './commerce-site.ts'
import { COMMERCE_WEBHOOK_PATH, handleCommerceWebhook } from './commerce-webhooks.ts'
import { createWithFolders } from './component-folders.ts'
import { checkComponents, siteLayouts } from './components.ts'
import {
  type CromboloConfig,
  contentFilesLocked,
  contentLocked,
  groupsManaged,
  listeningBodyLimit,
  loadConfig,
  replacedLinkSetting,
  retiredSettingAdvice,
  retiredSettings,
  type ServerRole,
  usersManaged,
  VERSION,
} from './config.ts'
import { answerContentQuery, contentQueryScope } from './content-query.ts'
import { createCore } from './core.ts'
import { closeTables, tablesReport } from './custom-tables.ts'
import { createDataApi } from './data-api.ts'
import { folderAction, folderHoldsFiles, folderResponse, foldersIn } from './definition-folders.ts'
import { definitionsRefusedResponse } from './definitions-refused.ts'
import { definitionsWaiting } from './definitions-waiting.ts'
import { deletedMedia } from './deleted-media.ts'
import { createDeliveryMediaPort } from './delivery-media.ts'
import { createDeliveryMemberSecurity } from './delivery-members.ts'
import { handleDictionaryWords } from './dictionary-words-api.ts'
import { syncDomainsFile } from './domains.ts'
import { editorTypeLibs, siteJsxImportSource } from './editor-types.ts'
import { emailAvailability, emailReady } from './email.ts'
import { noticeAboutEmail } from './email-notice.ts'
import { createEmailSettings, type EmailSettingsInput } from './email-settings.ts'
import { entryForms } from './entry-forms.ts'
import { activityPath, answerActivity } from './extension-activity.ts'
import { hostOf } from './extension-handler.ts'
import { EXTENSION_JOBS_EVENT } from './extension-jobs.ts'
import { offerOf } from './extension-offers.ts'
import {
  answerOwner,
  extensionInstallProblem,
  placeRootAlone,
  recordMissedTypes,
  shippedPagesIn,
  sweepExtensionTypes,
  withOwnerHeaders,
} from './extension-root.ts'
import { installedExtensions } from './extension-versions.ts'
import { warnAboutAppPlugins } from './extensions-notice.ts'
import {
  type FileWinners,
  fileBodyOf,
  fileHeaders,
  fileLinksIn,
  fileWinner,
  MARKDOWN_VIEW_COOKIE,
  markdownPreview,
  pathOf,
  unansweredFiles,
} from './file-items.ts'
import { entryAccess } from './form-entries-api.ts'
import { refuseFormNames } from './form-names.ts'
import { formsToPick, listedPick } from './form-picks.ts'
import { FORMS_BEFORE_PATH, pageHasChanged, refuseFormsBefore } from './forms-before.ts'
import { mayGrant } from './grant-policy.ts'
import type { HostOptions } from './host-installs.ts'
import { HOST_TOKEN_SECONDS, issueHostToken, reusedHostTokens } from './host-token.ts'
import { canEncodeAvif, ImageProcessor, parseImagingQuery } from './imaging.ts'
import type { BackgroundJobs } from './jobs.ts'
import { createLanguageDeletion, languageDeleter, languageInFiles } from './language-deletion.ts'
import { createLinkedWorkspaces } from './linked-workspaces.ts'
import { createLivePublished } from './live-published.ts'
import { createLiveReceived } from './live-received.ts'
import {
  createLiveReload,
  createTypeWatch,
  notChecked,
  type TypeChecks,
  typeFindings,
  watchDirectory,
} from './live-reload.ts'
import { firstAnswers, liveSiteAnswersOf, liveSiteStatus, mayOpenLiveSide } from './live-site.ts'
import { MANAGEMENT_WRITES } from './locked-writes.ts'
import { configureLogging, logger } from './logging.ts'
import { lostTextResponse } from './lost-text.ts'
import { mainWrittenOn } from './main-written.ts'
import { type ContentOutcome, createMarketplace } from './marketplace.ts'
import { createMcpEndpoint, type McpRunner } from './mcp-endpoint.ts'
import { createMediaAccess } from './media-access.ts'
import { createMediaHistoryAnswers } from './media-history-routes.ts'
import { maySeeMedia } from './media-library.ts'
import { createMemberAuth, MEMBER_ROUTE_PREFIX } from './member-auth.ts'
import { noNodesPage } from './no-nodes.ts'
import { NotImplementedLog } from './not-implemented.ts'
import { overview, readOverviewQuery } from './overview.ts'
import { historyRepository } from './page-history.ts'
import { mayPreview, previewsOf } from './page-previews.ts'
import { avatarUrls, isPersonPicture, squarePicture } from './person-pictures.ts'
import { createPersonalDetails } from './personal-details.ts'
import { createDeps, PREVIEW_COOKIE, resolveUserLinkSender, seesInbox } from './ports.ts'
import { watchPost } from './post-activity.ts'
import { isNavigation, mayLabel, PREVIEW_EXIT_PAGE, withPreviewLabel } from './preview-label.ts'
import {
  PREVIEW_LINK_COOKIE,
  PREVIEW_LINK_COOKIE_SECONDS,
  PREVIEW_LINK_ISSUER,
  PREVIEW_LINK_PARAM,
  PREVIEW_LINK_SECONDS,
  previewLinkCookie,
  readPreviewCookie,
  readPreviewLink,
  signPreviewCookie,
  signPreviewLink,
} from './preview-links.ts'
import {
  previewSigningSecret,
  previewUser,
  readPreviewToken,
  signPreviewToken,
} from './preview-tokens.ts'
import {
  chosenGroups,
  previewGroupKeys,
  previewGroups,
  previewGroupsValue,
  previewStandIn,
} from './preview-visitor.ts'
import {
  PREVIEW_WORKSPACE_COOKIE,
  PREVIEW_WORKSPACE_SECONDS,
  previewWorkspaceCookie,
  readPreviewWorkspace,
  signPreviewWorkspace,
} from './preview-workspace.ts'
import { principalOf } from './principal.ts'
import { provenanceProblem } from './provenance.ts'
import {
  createRemote,
  type LastRestart,
  may,
  REMOTE_API_PATH,
  type Remote,
  type RestartOutcome,
} from './remote.ts'
import { createChangeRoutes, mayApplyChanges, streamBody } from './remote-changes.ts'
import { createRemoteContent } from './remote-content.ts'
import { createPeopleExchange } from './remote-people.ts'
import { createRemoteSeo } from './remote-seo.ts'
import { createUndoRoutes } from './remote-undo.ts'
import { createRemoteWebhooks } from './remote-webhooks.ts'
import { createSchemaTransfer, FILES_BEHIND, UPLOAD_LIMITS } from './schema-transfer.ts'
import { createServedApi } from './served-api.ts'
import {
  isSchemaWrite,
  PURPOSE_HEADER,
  schemaInWorkspace,
  servedView,
  withoutUnserved,
} from './served-schema.ts'
import { servicePicture, withPictures } from './service-pictures.ts'
import { settingsAttention } from './settings-attention.ts'
import { SETTINGS_OPERATION, type SettingsScope } from './settings-edits.ts'
import { SiteAssets } from './site-assets.ts'
import { unknownHostProvided } from './site-file.ts'
import { clearPendingRun, reconcileSiteFiles } from './site-files.ts'
import { PublicFiles } from './site-public.ts'
import type { TablesSource } from './site-tables.ts'
import { signerTrusted } from './site-trust.ts'
import { finishPuttingLive, openStaged } from './staged-media.ts'
import {
  assertMayStage,
  mayNotWriteResponse,
  publishedResponse,
  restartField,
  StagingUnavailable,
} from './staging-unavailable.ts'
import { savedSynced, wasTaken } from './synced-save.ts'
import { createSynonyms, SYNONYMS } from './synonyms.ts'
import { SiteTailwind, TAILWIND_PATH, tailwindClassesResponse, tailwindPlace } from './tailwind.ts'
import {
  activeSpan,
  inSpan,
  isTrustedProxy,
  noteOnSpan,
  recordRender,
  recordRequest,
  requestContext,
  routeOf,
  SpanKind,
  stopTelemetry,
  tracedJob,
} from './telemetry.ts'
import { handleTransferAction, pendingTransfers } from './transfer-dashboard.ts'
import { createTrustedSignersAdmin } from './trusted-signers-admin.ts'
import {
  newTypeTemplate,
  readSource,
  readTypeFiles,
  type SourceKind,
  saveTypeSource,
  saveTypeTemplate,
  type TypeFilesOptions,
} from './type-files.ts'
import { changeKind, kindChoices } from './type-kind-change.ts'
import {
  definitionRows,
  inWorkspaceTypes,
  isRowKind,
  typeTree,
  typeTreeAction,
} from './type-tree.ts'
import { changeUrlOptions, urlSettingEditable } from './url-settings.ts'
import { watchedPost } from './watched-post.ts'
import { webhookFileLeftSays, webhookFilesLeft } from './webhook-files-moved.ts'
import type { JobsStatus } from './worker-watch.ts'
import { inSchemaPlace, type SchemaPlace } from './workspace-schema-dir.ts'
import { type SitePoster, servingWorkspace, workspaceSiteScope } from './workspace-site-scope.ts'

export { PREVIEW_COOKIE }

/** The groups a back-office user previews as a member of (story 443). */
export const PREVIEW_MEMBER_COOKIE = 'crombolo-preview-member'

import { CONTENT_FILES_READ_ONLY } from '@crombolo/api-management/domain'
import {
  ACTION_FORM_FIELD,
  ACTION_STEP_FIELD,
  ACTIONS_PATH,
  DEVELOPER_REPORT_VERSION,
  type InterceptedOperation,
  type InterceptPlace,
  isLivePlace,
  isScratchPath,
  KEEP_ENTRIES_ACTION,
  MIDDLEWARE_DIR,
  MIDDLEWARE_STAGES,
  PREVIEW_EXIT_PATH,
  ROUTE_METHODS,
  ROUTES_DIR,
  SCRATCH_CHECKOUT_PATH,
  SCRATCH_ORDERS_PATH,
  type SiteRoute,
} from '@crombolo/common'
import {
  type ContentPrincipal,
  reasonFromHeader,
  userActor,
  WITHOUT_APPROVAL_HEADER,
  WITHOUT_APPROVAL_REASON_HEADER,
} from '@crombolo/content/rules'
import type { RouteTrial } from './adapters/route-file-port.ts'
import { tellReady } from './approved-ready.ts'
import { backOfficeUrl } from './back-office-url.ts'
import { backofficeAudience } from './backoffice-external.ts'
import { createChangeTransfer } from './change-transfer.ts'
import { createChangesApi } from './changes-api.ts'
import { createCliTokensApi, tokenRefusal } from './cli-tokens-api.ts'
import { isMemberTypeKey, SCHEMA_PREFIX } from './definition-tree.ts'
import { createEnvironmentValuesApi } from './environment-values-api.ts'
import { createExternalSignIn } from './external-sign-in.ts'
import { formEntriesSourceFor, passToSource } from './form-entries-remote.ts'
import { createFormEntryRoutes as createEntryRoutes } from './form-entries-routes.ts'
import { tellGoLive } from './go-live-told.ts'
import {
  collectHoldingPages,
  HOLDING_PAGE_MS,
  type HoldingCopy,
  holdingResponse,
} from './holding-page.ts'
import { IdentityProviderOverrides } from './identity-provider-overrides.ts'
import { exchangingProviders, type IdentityProvider } from './identity-providers.ts'
import { finishImports } from './import-finish.ts'
import {
  createImportStaging,
  type ImportAsked,
  type ImportStageOutcome,
  type ImportToStage,
  importNote,
} from './import-staging.ts'
import { createIntercept, type Intercept } from './intercept.ts'
import {
  answerIntercepted,
  INTERCEPTED_COOKIE,
  interceptedCookie,
  interceptedCookieGone,
  interceptIn,
  readInterceptedCookie,
  withInterceptedCard,
} from './intercepted.ts'
import {
  builtIslandFile,
  decodedParts,
  devServerIslandManifest,
  viteIslandManifest,
  viteIslandsAddress,
  viteOutDir,
} from './islands.ts'
import {
  fileItem,
  gateKindRequest,
  type KindItem,
  kindOfOperation,
  redirectItem,
  runGated,
  runGatedAny,
} from './kinds-in-main.ts'
import { createMaintenanceApi } from './maintenance-api.ts'
import { createMemberManagerApi } from './managed-members.ts'
import { managedGroupHref, managedHref } from './managed-users.ts'
import { localMemberLookup } from './member-admin.ts'
import {
  ACTING_FOR_HEADER,
  createMembersSourceApi,
  deliveryMembersOff,
  groupNamesAt,
  memberAuthOff,
  membersSourceResponse,
  readActingFor,
} from './members-remote.ts'
import type { MemoryReport } from './memory-watch.ts'
import {
  type AnyMiddleware,
  hasMiddleware,
  isSitePath,
  type MiddlewareBudget,
  MiddlewareError,
  requestCookies,
  runStage,
} from './middleware.ts'
import {
  createMiddlewareSwitch,
  mainMiddlewareFiles,
  moveMiddleware,
  readMiddleware,
  workspaceMiddlewareFiles,
  workspaceMiddlewareText,
} from './middleware-api.ts'
import {
  ORDER_PASS_ISSUER,
  ORDER_PASS_PARAM,
  ORDER_PASS_REFUSED,
  ORDER_PASS_SECONDS,
  ORDER_VISIT_COOKIE,
  type OrderPass,
  orderVisitCookie,
  readOrderPass,
  readOrderVisit,
  signOrderPass,
  signOrderVisit,
} from './order-pass.ts'
import { CORE_JOB_OWNER, type JobRunner } from './owner-jobs.ts'
import { recoverPublishes } from './publish-journal.ts'
import { callerAddress, RateLimiter } from './rate-limit.ts'
import { syncConfiguredRedirects } from './redirects.ts'
import { TYPES_OFF } from './report-problems.ts'
import { finishReverts } from './revert-import.ts'
import {
  any,
  type Gate,
  lockGate,
  mount,
  type RouteTable,
  read,
  routeTable,
  write,
} from './route-table.ts'
import { createRoutes, type DeclaredRoute, SITE_ROUTE_OWNER, siteRouteProblems } from './routes.ts'
import {
  changeRouteFolder,
  checkRouteSave,
  readRoutes,
  routeModuleText,
  routesLeaving,
  workspaceRouteText,
} from './routes-api.ts'
import { refuseRoutesBefore } from './routes-before.ts'
import { importSchema, type SchemaBoot, schemaRefusal, watchSchema } from './schema.ts'
import { mayWriteDefinitions } from './schema-follow.ts'
import { publishSchema, type SchemaStore } from './schema-store.ts'
import { carriesVisit, readVisit, SCRATCH_COOKIE } from './scratch.ts'
import {
  checkoutAddress,
  type HeldOrder,
  isFollowed,
  ORDER_WORDS,
  orderKey,
  orderOf,
  orderWords,
  temporaryOrderPage,
} from './scratch-orders.ts'
import { scratchPorts } from './scratch-own.ts'
import { madeUrl, markScratchContent, sameAddress, scratchNode } from './scratch-pages.ts'
import { serveScratch } from './scratch-served.ts'
import { createSeoHost, originOf, publicOrigin } from './seo.ts'
import {
  combineHubs,
  createServerEventHub,
  type HubSocketData,
  type ServerEventHub,
} from './server-events.ts'
import { createServiceAccountsApi, serviceAccountUses } from './service-accounts.ts'
import { AttemptLimiter, createSetupRoutes } from './setup.ts'
import {
  lookOnly,
  onlyLooks,
  readSharedAccess,
  readSharedHandoff,
  SHARED_HANDOFF_ISSUER,
  SHARED_HANDOFF_PARAM,
  SHARED_LINK_PARAM,
  type SharedAccess,
  sharedCookie,
  sharedCookieOf,
  signSharedAccess,
  signSharedHandoff,
} from './shared-access.ts'
import { createSharedCheck } from './shared-check.ts'
import {
  createSiteGate,
  notSignedIn,
  privateAnswer,
  ROBOTS_DISALLOW_ALL,
  sameHostProblem,
  siteSeenRequest,
  withoutBackOfficeCookies,
} from './site-access.ts'
import {
  matchSiteBackOfficeRoute,
  SITE_BACKOFFICE_OWNER,
  sectionClashes,
} from './site-backoffice.ts'
import { createSiteBackOfficeBuild } from './site-backoffice-build.ts'
import {
  type ScratchPage,
  userPrincipalByKey,
  withSiteWrites,
  withWorkspaceContent,
} from './site-content.ts'
import { answerSiteForms, listSiteForms } from './site-forms-api.ts'
import type { MemoryHooks, SiteMemory } from './site-memory.ts'
import { type MiddlewareSet, middlewareScaffold, withComponents } from './site-middleware.ts'
import { pagesHidden, routeScaffold } from './site-routes.ts'
import { isFiltered, siteSearchFor } from './site-search.ts'
import {
  createSiteSearches,
  readSiteSearchesSettings,
  SearchCounter,
  SITE_SEARCHES,
} from './site-searches.ts'
import { createSiteTypes } from './site-types.ts'
import {
  genericStatusPage,
  previewRedirectNotice,
  previewsPausedPage,
  resolveStatusPage,
  statusPageKind,
  unresolvedStatusPages,
} from './status-pages.ts'
import { TwoFactorService, USER_TWO_FACTOR_PROVIDER } from './two-factor.ts'
import { summariseUpgrades } from './upgrade-summary.ts'
import { createUserLogins } from './user-logins.ts'
import { createViewAs } from './view-as.ts'
import { createWaitingChanges } from './waiting-changes.ts'
import { tellApprovers } from './without-approval.ts'
import {
  accessCookie,
  besideWorkspaceSites,
  isDeliveryPath,
  linkSecretHash,
  readAccess,
  readHandoff,
  signAccess,
  signHandoff,
  WORKSPACE_COOKIE,
  WORKSPACE_COOKIE_SECONDS,
  WORKSPACE_HANDOFF_ISSUER,
  WORKSPACE_HANDOFF_PARAM,
  WORKSPACE_HANDOFF_SECONDS,
  WORKSPACE_LINK_HEADER,
  WORKSPACE_LINK_PARAM,
  type WorkspaceAccess,
  workspaceHosts,
} from './workspace-access.ts'
import { childAfters } from './workspace-afters.ts'
import { createWorkspaceChecks, type WorkspaceRendered } from './workspace-checks.ts'
import { withConflictWatch } from './workspace-conflicts.ts'
import type { GoLiveRun } from './workspace-go-live.ts'
import { createWorkspaceHandover, type WorkspaceHandover } from './workspace-handover.ts'
import {
  createWorkspaceMiddleware,
  middlewareFrom,
  WorkspaceMiddlewareError,
} from './workspace-middleware.ts'
import {
  ACTION_ELSEWHERE,
  ACTION_FORGED,
  ACTIONS_UNLOADED,
  actedAnswer,
  cannotAnswer,
} from './workspace-posts.ts'
import {
  createWorkspaceProcesses,
  PROCESS_FAILURES_REPORTED,
  PreviewsPausedError,
  type WorkspaceProcesses,
  type WorkspaceProcessReports,
  workspaceProcessList,
} from './workspace-processes.ts'
import { servePublicFileOf } from './workspace-public-files.ts'
import type { PlainField } from './workspace-render-child.ts'
import { coveredInMain, workflowApproves } from './workspace-requests.ts'
import {
  createWorkspaceRoutes,
  ROUTES_UNLOADED,
  routeFrom,
  WorkspaceSilentError,
} from './workspace-routes.ts'
import { createWorkspaceSchema, fileAreasOf, filesOfArea } from './workspace-schema.ts'
import { answerService, queryNames, type ServiceCall } from './workspace-services.ts'
import { createWorkspaceSites, workspaceRevision } from './workspace-sites.ts'
import {
  closedIn,
  closedInChange,
  createWorkspaceScope,
  createWorkspacesApi,
  currentWorkspace,
  editedWhere,
  inWorkspaces,
  lockedRefusal,
  mayUse,
  onOrigin,
  runInWorkspace,
  sentReadOnly,
  takenWhole,
  WORKSPACE_HEADER,
  workspaceHeaderOf,
  workspaceOriginOf,
} from './workspaces.ts'

/** What a route of the back office's own API is handed (story 543). */
export interface PluginApiCall {
  request: Request
  url: URL
  pathname: string
}

type PluginApiHandler = (call: PluginApiCall) => Promise<Response | undefined>

export interface ServerHandle {
  config: CromboloConfig
  fetch(request: Request): Promise<Response>
  /** Everything `Bun.serve` needs, the live-update WebSocket included. */
  serveOptions: {
    port: number
    maxRequestBodySize: number
    fetch(request: Request, server: Server<HubSocketData>): Promise<Response | undefined>
    websocket: ServerEventHub['websocket']
  }
  /** The live-update channel the backoffice holds open. */
  events: ServerEventHub
  paths: ReturnType<typeof createBackOfficePaths>
  db: Db
  auth: AuthService
  cache: PublishedCache
  renderer: Renderer
  /** The views generations this node has taken; `status()` is what /health reports. */
  snapshots: ViewSnapshots
  /** The site's commerce platform, every call bounded; null when it names none (story 565). */
  commerce: CommerceConnector | null
  /** What pages read from the shop, kept by this node; null with no shop (story 568). */
  commerceCache: CommerceCache | null
  /** The shop's handles (story 570); null with no shop. */
  commerceHandles: CommerceHandleIndex | null
  /** Story 573: the shop's sign-ins, when members sign in through the shop. */
  customerSessions: ShopCustomerSessions | null
  seededAdminPassword: string | undefined
  /** What each bundle may do, and whether it is on (story 222). */
  bundleGrants: BundleGrants
  /** The site's and bundles' background jobs (story 187); started on a node that owns writes. */
  backgroundJobs: JobRunner
  /** What the site's code asked to send (story 746), run apart from its jobs. */
  sends: JobRunner
  /** The wired bundles an administrator has disabled, and who did. */
  disabledBundles(): { id: string; by: string | null }[]
  schema: SchemaBoot
  /** Applies cache instructions other nodes appended; the interval calls this too. */
  poll(): Promise<number>
  /** Development only: every operation the client asked for that answered 501, in first-seen order. */
  notImplemented: NotImplementedLog
  /**
   * What /health reports. Not ok once the database is ahead of a node that
   * serves the editor; a `web` node stays ok while behind until a contract has
   * run past it, because its reads stay correct until then.
   */
  health(): {
    ok: boolean
    readOnly: boolean
    /** Set while an operator has paused editing cluster-wide; drains nothing. */
    paused: WritesPaused | null
    version: string
    revision: string
    nodeId: string
    role: ServerRole
    /** The views generation in use, and whether newer ones are being refused. */
    components: SnapshotStatus
    /** Where jobs run, and whether a worker is running them; not on a `web` node. */
    jobs?: JobsStatus
    /** Story 699: short of memory, and how it stands; absent with no limit known. Never not ok for it. */
    degraded?: boolean
    memory?: MemoryReport
  }
  /** What it does as it nears its memory limit (story 699); undefined where none is known. */
  memory: SiteMemory | undefined
  /** Scheduled publishing and version cleanup; each run can be called directly. */
  jobs: BackgroundJobs
  /** Publishes the scheduled workspaces that are due, and checks the rest (story 788). */
  runScheduledWorkspaces(now?: Date): Promise<GoLiveRun>
  /**
   * Reads the site's `package.json` and `node_modules` again, after a host has
   * changed them (story 181), and says what changed. Back-office halves only:
   * nothing is mounted, and a `web` node, which serves no back office, does nothing.
   */
  reloadBundles(): Promise<BundleReload>
  /** How many changes it makes, publishes or undoes with nobody's request open (story 1257). */
  changesInHand(): number
  /** Stops the watcher and the poll, then closes the database. */
  close(): Promise<void>
  /** Where workspaces that changed their views render (story 378); none on a database in memory. */
  workspaceProcesses: WorkspaceProcesses | undefined
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  workspaceHandover: WorkspaceHandover
  /** Story 1148: does something as one change with no workspace. */
  inOneStep: ReturnType<typeof createWorkspacesApi>['inOneStep']
  /** Story 1151: restores something by a change of its own, which `wait` leaves to be published. */
  restoring: RestoreAsChange
  /** The serving generation's actions, by id (story 644). */
  actions(): ActionRegistry | undefined
  /** Runs an action as anywhere but the live site would, storing and sending nothing (story 728). */
  intercept: Intercept
  /**
   * A remote-protocol request as `principal`, in this process (story 386): how a
   * command run in a site's folder reaches its workspaces and changes, as it would a
   * hosted site's, with no server listening and the remote off.
   */
  remoteAs(request: Request, principal: Principal): Promise<Response>
  /**
   * Story 695: stages an import carrying what a workflow covers, as `principal`, and sends it
   * for approval; with its open staging of a bundle and whether one merged, for a restart.
   */
  importStaging: {
    stager(
      principal: Principal,
      asked?: ImportAsked,
    ): (input: ImportToStage) => Promise<ImportStageOutcome>
    stagedFrom(bundleId: string): Promise<Workspace | undefined>
    mergedFrom(bundleId: string): Promise<boolean>
  }
  /** The back office's own API, below `${paths.pluginPath}/api/`, for `listRoutes` (story 543). */
  pluginApiRoutes: RouteTable<PluginApiCall>
  /** The tables behind its prefixes whose routes take an item's id, by prefix (story 989). */
  pluginApiTables: Readonly<Record<string, RouteTable<never>>>
  /** The remote protocol's routes, below `/crombolo/remote/v1/`, for `listRoutes` (story 543). */
  remoteRoutes: Remote['routes']
}

export interface ServerOptions {
  /**
   * Asks the supervising `crombolo start` for a new server and waits for it
   * (story 241); absent when nothing supervises this one.
   */
  restart?: () => Promise<RestartOutcome>
  /** How the last restart went (story 718). */
  lastRestart?: () => LastRestart | undefined
  /** Off, a node hears of file changes only through instructions, as on a network folder. */
  watchSiteFiles?: boolean
  /**
   * A command's server, in a folder whose site may be running: it leaves the site its views,
   * isn't counted among the site's servers, and logs to stderr, as stdout is the command's answer.
   */
  besideSite?: boolean
  /** A command that shows no page: broken actions, routes or middleware don't stop it (story 1283). */
  showsNothing?: boolean
  /** How often a server says that it is still at a job, in whole seconds; shorter for a test. */
  jobBeatSeconds?: number
  /** Shorter waits on a host that installs (story 824), for a test. */
  hostTimes?: HostOptions['times']
  /** Opens the database in place of connecting to the configured one. */
  openDatabase?: () => Promise<Db>
  /** Runs the MCP endpoint's `crombolo` calls (story 643); a test gives its own. */
  mcpRunner?: McpRunner
  /** Story 699: how it leaves for a supervisor to start it again; a test gives the memory too. */
  memory?: MemoryHooks
}

export async function createServer(
  config: CromboloConfig = loadConfig(),
  serverOptions: ServerOptions = {},
): Promise<ServerHandle> {
  if (config.role === 'worker')
    throw new Error('A worker serves no site: start it with createWorker (story 223).')
  // Story 646: actions kept where they were before 0.104 are moved by `upgrade check --fix`.
  refuseActionsBefore(config)
  // Story 751: so are forms as they were before 0.109.0.
  refuseFormsBefore(config)
  // Story 780: and a form whose name is one the CMS uses.
  refuseFormNames(config)
  // Story 768: and routes the config still lists.
  refuseRoutesBefore(config)
  configureLogging({
    logsDir: config.logsDir,
    level: config.logLevel,
    console: config.logToConsole,
    consoleFormat: config.logConsoleFormat,
    consoleOnStderr: serverOptions.besideSite,
  })
  const log = logger('server')
  const schemaLog = logger('schema')
  const renderLog = logger('render')
  const redirectLog = logger('redirects')
  const domainLog = logger('domains')
  const apiLog = logger('management-api')
  // Story 214: in development, open pages reload when what they show changes,
  // and a template error says which components were rendering.
  const live = config.liveReload ? createLiveReload() : undefined
  let drafts: { cache: PublishedCache; version: number } | undefined
  /** Story 827: the same for each workspace an app previews in, by its key, the last used last. */
  const workspaceDrafts = new Map<string, { cache: PublishedCache; version: string }>()
  // Story 636: what this server answers while it stands aside for an upgrade.
  let holdingCopy: HoldingCopy | undefined
  // Set once they exist: a Postgres notification can wake the poller before then,
  // and they read the disk as they start anyway.
  let siteFilesChanged: ((change: 'assets' | 'public') => void) | undefined
  // Story 452: made once the views are, and rebuilt whenever they or its input change.
  let tailwind: SiteTailwind | undefined
  const refreshTailwind = () =>
    tailwind?.refresh().catch((error: unknown) =>
      logger('styles').error('The Tailwind stylesheet could not be built: {error}', {
        error: String(error),
      }),
    )
  const pageStylesheet = () => tailwind?.current()?.address
  const mainWritten = mainWrittenOn(config)
  const core = await createCore(config, {
    openDatabase: serverOptions.openDatabase,
    mainWritten,
    besideSite: serverOptions.besideSite,
    showsNothing: serverOptions.showsNothing,
    memory: serverOptions.memory,
    // Declared further down; read only as a request is answered.
    settingsScope: () => settingsScope,
    onSiteFiles: (change) => siteFilesChanged?.(change),
    onCacheInvalidate: () => {
      drafts = undefined
      workspaceDrafts.clear()
      live?.changed('content')
      // As an instruction may be heard before the search settings are kept anywhere.
      try {
        seo.changed()
      } catch {}
    },
    onViewsSwap: () => {
      live?.changed('views')
      void refreshTailwind()
      void typeWatch
        ?.schedule()
        .catch((error: unknown) =>
          renderLog.error('The type check failed to run: {error}', { error: String(error) }),
        )
    },
    buildIslands: true,
    pageStylesheet: () => pageStylesheet(),
    announce: (event) => announce(event),
    // Declared further down; called only from a poll, once the server answers requests.
    holding: {
      start: (announcement) => stepAside(announcement),
      stop: () => {
        holdingCopy = undefined
      },
    },
    onDocumentChanged: (key) =>
      events.broadcast('notify', [
        { eventSource: 'Umbraco:CMS:Document', eventType: 'Updated', key },
      ]),
    streamMemberFile: (src, search) => streamMemberFile(src, search),
    siteName: async () => (await seo.siteDefaults()).siteName,
    onInboxChanged: () => {
      // As below: an instruction may be heard before the hub exists.
      try {
        events.broadcast('notify', [INBOX_CHANGED_EVENT])
      } catch {}
    },
    onReleasesChanged: () => {
      try {
        events.broadcast('notify', [RELEASES_CHANGED_EVENT])
      } catch {}
    },
    onSearchSettingsChanged: () => {
      // As above: heard before the settings are kept anywhere.
      try {
        seo.changed()
      } catch {}
    },
    onPictureChanged: (key) => {
      try {
        events.broadcast('notify', [
          { eventSource: 'Crombolo:People', eventType: 'PictureChanged', key },
        ])
      } catch {}
    },
    onPublished: () => {
      try {
        events.broadcast('notify', [PUBLISHED_EVENT])
      } catch {}
    },
    onExtensionsChanged: () => {
      // An instruction heard while this server is still being built has no hub to tell yet.
      try {
        events.broadcast('notify', [BUNDLES_CHANGED_EVENT])
      } catch {}
    },
    onExtensionJobs: () => {
      try {
        bundleAdmin.hostJobs?.wake()
      } catch {}
    },
    changesInHand: () => {
      try {
        return changeJobs.running()
      } catch {
        return 0
      }
    },
  })
  const {
    diagnostics,
    extensions,
    paths,
    owns,
    bundlePackages,
    chains,
    db,
    seededAdminPassword,
    bundleGrants,
    jobRunner,
    schema,
    definitions,
    formSecret,
    cacheOptions,
    mediaCache,
    cache: sharedCache,
    afterSync,
    snapshots,
    renderer: sharedRenderer,
    mediaStore,
    email,
    notifier,
    mediaFiles,
    webhooks,
    dispatcher,
    contentEvents,
    bundles,
    poller,
    siteServicesFor,
    jobs,
    wake,
    urlChange,
    scratch,
  } = core
  // Story 559: a request that held a content lock too long is undone, and said so here.
  const stopHeldWarnings = db.locks.onHeldTooLong(({ route, lock, heldMs, lost }) =>
    log.warning(
      lost
        ? '{route} lost the {lock} lock after {seconds}s, so what it had not finished was undone'
        : '{route} held the {lock} lock for {seconds}s, so its work was undone',
      {
        route,
        lock,
        seconds: Math.round(heldMs / 1000),
      },
    ),
  )
  const stopLongWarnings = db.locks.onHeldLong(({ by, lock, heldMs }) =>
    log.warning('{by} has held the {lock} lock for {minutes} minutes, and others wait for it', {
      by,
      lock,
      minutes: Math.round(heldMs / 60_000),
    }),
  )
  // Story 379: while a request is served from a workspace's site, the cache and the
  // renderer it reads are the workspace's; everything handed them follows.
  const viaWorkspaceSite = <T extends object>(
    shared: T,
    pick: (site: { cache: PublishedCache; renderer: Renderer }) => T,
  ): T =>
    new Proxy(shared, {
      get(target, prop) {
        const site = workspaceSiteScope.getStore()
        const actual = site ? pick(site) : target
        // The real object as the receiver: its getters read private fields.
        const value = Reflect.get(actual, prop, actual)
        return typeof value === 'function' ? value.bind(actual) : value
      },
    })
  const cache = viaWorkspaceSite(sharedCache, (site) => site.cache)
  const renderer = viaWorkspaceSite(sharedRenderer, (site) => site.renderer)

  /** The extensions that are on: granted, and not turned off (story 309). */
  const onExtensions = () =>
    extensions.list().filter(
      (extension) =>
        bundleGrants.isOn(extension.bundle.id) &&
        // Story 326: one installed as a dependency shows only when the site's code wires it.
        (!extension.bundle.dependency ||
          config.bundles.some((bundle) => bundle.id === extension.bundle.id)),
    )
  // An extension's screens are described (story 431): none of its code is built for the back office.
  const readyExtensions = async () => onExtensions()
  // Story 431: the site's own back-office screens, built when first asked for.
  {
    const clashes = sectionClashes(
      config.backoffice,
      extensions.list().map((extension) => ({
        name: `the extension ${extension.packageName}`,
        sections: extension.bundle.field.sections,
      })),
    )
    if (clashes.length > 0)
      throw new Error(`The back office's sections cannot be mounted:\n- ${clashes.join('\n- ')}`)
  }
  const siteBackOffice = createSiteBackOfficeBuild(
    config.siteDir,
    config.backoffice,
    (message, properties) => logger('site').error(message, properties),
    config.development,
  )
  // What this process answers: only `web` serves no back office.
  const servesBackOffice = config.role !== 'web'
  // A host that installs packages itself calls `reloadBundles()` (story 181); the
  // Marketplace's own install goes through it too, so either way open back
  // offices hear about it. `events` is created further down, before any reload.
  const bundleReloader = createBundleReloader({
    extensions,
    wired: () => bundles?.mounted.map((bundle) => bundle.id) ?? [],
    changed: () => events.broadcast('notify', [BUNDLES_CHANGED_EVENT]),
  })
  const applyExtensionContent = async (packageName: string): Promise<ContentOutcome> => {
    const unavailable = await assertMayStage(db, schema.nodeState).catch((error: unknown) => error)
    if (unavailable instanceof StagingUnavailable)
      return { applied: false, message: `Its content was not applied: ${unavailable.message}` }
    if (unavailable) throw unavailable
    // A package from the marketplace is for anyone, so nothing in it can be
    // sealed; one that is is refused rather than half applied.
    const result = await installBundleContent(db, config, {
      bundle: packageName,
      expects: 'extension',
      // Its page types under components/ (story 509): installing an extension is installing code.
      installTemplates: true,
    }).catch((error: unknown) => {
      if (error instanceof CommandError) return error
      throw error
    })
    if (result instanceof CommandError)
      return { applied: false, message: `Its content was not applied: ${result.message}` }
    if (!result.runId) {
      const reasons = [
        ...result.problems,
        ...result.check.outstanding.map((finding) => finding.message),
      ]
      return {
        applied: false,
        message: `Its content was not applied: ${reasons.join('; ') || 'the check refused it'}. Answer what it needs in Settings, under Changes, and import it from there.`,
      }
    }
    // The content landed under a cache this process had already constructed.
    cache.invalidate()
    mediaCache.clear()
    return { applied: true, runId: result.runId, message: 'Its content was applied.' }
  }
  const marketplace = createMarketplace({
    registry: config.npmRegistry,
    keyword: config.packageKeyword,
    marketplaceUrl: config.marketplaceUrl,
    componentsDir: config.componentsDir,
    trustSigner: (provenance) => signerTrusted(db, config, provenance),
    extensions: { ...extensions, invalidate: () => void bundleReloader.reload() },
    siteDir: config.siteDir,
    wired: () => bundles?.mounted.map((bundle) => bundle.id) ?? [],
    grants: {
      state: (pkg) => bundleGrants.state(pkg),
      grant: (pkg, by) => bundleGrants.grant(pkg, by),
    },
    contentApplied: async (packageName) =>
      (await new TransferRunRepository(db).appliedForPackage(packageName))?.packageVersion ?? null,
    applyContentOnInstall: config.applyBundleContentOnInstall,
    // Story 459: its root and the keys it ships, before it is granted.
    installProblem: (pkg) =>
      extensionInstallProblem(db, config, pkg, shippedPagesIn(pkg.contentDir)),
    placeRoot: (pkg) => placeRootAlone(db, config, pkg),
    installs: config.runtimeInstalls,
    installsElsewhere: config.installsElsewhere,
    policy: config.bundlePolicy,
    applyContent: applyExtensionContent,
  })

  const auth = new AuthService(new AuthStore(db))
  const cookies = { siteName: config.siteName, securePrefix: config.secureCookies }
  const names = cookieNames(cookies)
  // The socket's peer for each request in flight, which only `Bun.serve` knows;
  // a request that came some other way (a test) has none.
  const peers = new WeakMap<Request, string>()
  // Story 446: a site open only to its back-office users, checked on every role.
  const closed = config.siteAccess === 'users'
  const signedInToSite = createSiteGate({
    auth,
    names,
    applicationUrl: config.applicationUrl || undefined,
    refused: (request) =>
      log.warning('Refused a signed-in {method} {path} from another site', {
        method: request.method,
        path: new URL(request.url).pathname,
      }),
  })
  if (closed) {
    const problem = sameHostProblem(
      config.applicationUrl,
      (await new DomainRepository(db).all()).map((domain) => domain.domainName),
    )
    if (problem) log.warning('{problem}', { problem })
  }
  // Story 447: the setting CROMBOLO_LINK_MAX_DAYS replaced, read for one release.
  {
    const replaced = replacedLinkSetting()
    if (replaced) log.warning('{replaced}', { replaced })
  }
  // Story 670: a setting gone, which the site still sets, started without.
  for (const name of retiredSettings(config))
    log.warning('{name} is no longer read: {advice}.', { name, advice: retiredSettingAdvice(name) })
  // Story 708: a webhook file left after the upgrade moved it into the database.
  for (const file of webhookFilesLeft(config.schemaDir))
    log.warning('{left}', { left: webhookFileLeftSays(file) })
  // The request a site request came as, before the back office's cookies were taken
  // from it: crombolo's own preview reads them, and the site's code never does.
  const siteRequestAsked = new AsyncLocalStorage<Request>()
  /** The request as the site's code is given it, the socket's peer kept. */
  const forSite = (request: Request): Request => {
    const seen = siteSeenRequest(request, names)
    const peer = peers.get(request)
    if (seen !== request && peer) peers.set(seen, peer)
    return seen
  }
  const searchCounter = new SearchCounter(db, config)
  const clientAddress = (request: Request): ClientAddress => ({
    ipAddress: peers.get(request) ?? null,
    forwardedFor: request.headers.get('x-forwarded-for'),
  })
  /** Story 684: whoever a request to Main is from, as the kinds' gate asks them. */
  const requestActorOf = (request: Request, principal: unknown) => {
    const reason = reasonFromHeader(request.headers.get(WITHOUT_APPROVAL_REASON_HEADER))
    return userActor(principal as ContentPrincipal, clientAddress(request), {
      withoutApproval: request.headers.get(WITHOUT_APPROVAL_HEADER) === 'true',
      ...(reason !== undefined ? { reason } : {}),
    })
  }
  const tellOptions = { email, backOfficeUrl: backOfficeUrl(config) }
  /** The kinds' gate, for a route writing files of these kinds in Main. */
  const gateFiles = (
    request: Request,
    principal: unknown,
    items: ReadonlyArray<KindItem | undefined>,
  ) => {
    const listed = items.filter((item): item is KindItem => item !== undefined)
    return mainWritten() || listed.length === 0
      ? Promise.resolve(undefined)
      : gateKindRequest(db, requestActorOf(request, principal), listed, {
          on: config.publishWithoutApproval !== false,
          tell: tellOptions,
        })
  }
  const siteSearches = createSiteSearches({ db, config, counter: searchCounter, clientAddress })
  // Story 770: turning a middleware off and on, from the back office and the command line alike.
  const middlewareSwitch = createMiddlewareSwitch({
    db,
    chain: config.middleware,
    site: core.siteMiddleware,
    workspaceFor: async (key, principal) => {
      const found = await new WorkspaceRepository(db).asked(key).catch(() => undefined)
      if (!found || !mayUse(found, principal))
        return { status: 404, message: 'There is no such workspace.' }
      if (found.state === 'merged') return { status: 409, message: 'This workspace was published.' }
      if (found.sent) return { status: 409, message: sentReadOnly(found) }
      if (found.stagedReadOnly) return { status: 409, message: editedWhere(found) }
      return { workspace: found }
    },
    workspaces: () => workspaceMiddleware,
    clientAddress,
  })
  // Story 602: the analytics tool, its script on published pages, and its figures.
  const analytics = await createAnalytics({
    db,
    config,
    cache: sharedCache,
    redirects: new RedirectRepository(db),
    nodes: createNodeLookup(db),
    searchesCounted: async () =>
      (await readSiteSearchesSettings(db, config)).effective.countSearches,
    clientAddress,
  })
  const remoteWebhooks = createRemoteWebhooks({ db, webhooks, clientAddress })
  const remoteSeo = createRemoteSeo({
    db,
    config,
    actorOf: requestActorOf,
    clientAddress,
    tell: tellOptions,
    gated: () => !mainWritten(),
    // Declared further down.
    changed: () => seo.changed(),
  })
  const remoteContent = createRemoteContent({
    db,
    config,
    nodeId: core.schema.nodeId,
    operations: core.operations,
    actorOf: (request, principal, past) =>
      past
        ? requestActorOf(request, principal)
        : userActor(principal as ContentPrincipal, clientAddress(request)),
    clientAddress,
    dictionaryChanged: () => cache.invalidate(),
  })
  // Story 839: a language deleted with all it holds, for the back office and the command line.
  const languageDeletion = createLanguageDeletion({
    db,
    nodeId: schema.nodeId,
    remove: languageDeleter({
      db,
      config,
      media: mediaFiles,
      changed: () => {
        cache.invalidate()
        mediaCache.clear()
      },
    }),
    inFiles: (isoCode) => languageInFiles(config, isoCode),
    gate: (lock, request) => pluginGate(lock, request),
    covered: (request, principal, path) =>
      gateFiles(request, principal, [fileItem(path, 'delete')]),
    clientAddress,
  })
  const synonyms = createSynonyms({
    db,
    config,
    gate: (lock, request) => pluginGate(lock, request),
    settingsScope: (request, principal) => settingsScope(request, principal),
    clientAddress,
    changed: () => wake('search'),
  })
  // The global cap behind the per-caller one is what holds when a forwarded
  // address is spoofed to dodge it.
  const setup = createSetupRoutes({
    db,
    setupCode: config.setupCode,
    siteName: config.siteName,
    backOfficePath: paths.backOfficePath,
    clientKey: (request) =>
      peers.get(request) ?? request.headers.get('x-forwarded-for') ?? 'unknown',
  })
  // Story 032: a user with the authenticator on is asked for a code after the password.
  const twoFactor = new TwoFactorService(db, {
    secretKey: config.secretKey,
    issuer: config.siteName,
  })
  let twoFactorKey: Promise<string> | undefined
  /** The sets an agent may hold (story 643): what the remote's access allows, none when off. */
  const agentToolSets = () =>
    config.remote.enabled ? setsAllowed(config.remote.access ?? 'all') : []
  const authRoutes = createAuthRoutes({
    backOfficePath: paths.backOfficePath,
    service: auth,
    agentToolSets,
    cookies,
    applicationUrl: config.applicationUrl || undefined,
    allowLocalLogin: config.allowLocalLogin,
    providers: () =>
      config.backofficeIdentityProviders.map(({ oidc: { id, name } }) => ({
        id,
        name,
        startUrl: (returnUrl) => backofficeExternal?.startUrl(id, returnUrl) ?? '',
      })),
    twoFactor: {
      providersFor: (userKey) => twoFactor.providers(userKey),
      verify: (userKey, provider, code) =>
        provider === USER_TWO_FACTOR_PROVIDER
          ? twoFactor.verify(userKey, provider, code)
          : Promise.resolve(false),
      secret: () => {
        twoFactorKey ??= ensureKeyValue(db, 'crombolo/twoFactorPendingKey', () =>
          crypto.randomUUID(),
        )
        return twoFactorKey
      },
    },
    onAudit: (event, request) =>
      recordAudit(db, {
        category: 'sign-in',
        action: event.action,
        source: 'request',
        userKey: event.user?.key ?? null,
        userName: event.user?.userName ?? event.login ?? null,
        entityType: event.user ? 'User' : null,
        entityKey: event.user?.key ?? null,
        entityName: event.user?.userName ?? null,
        detail: event.detail ?? null,
        ...clientAddress(request),
      }),
  })
  const mcpEndpoint = createMcpEndpoint({
    auth,
    backOfficePath: paths.backOfficePath,
    siteDir: config.siteDir,
    version: VERSION,
    toolSets: agentToolSets,
    run: serverOptions.mcpRunner,
    onSignIn: (user, agent, request) =>
      recordAudit(db, {
        category: 'sign-in',
        action: 'SignIn',
        source: 'request',
        userKey: user.key,
        userName: user.userName,
        entityType: 'User',
        entityKey: user.key,
        entityName: user.userName,
        detail: `Agent ${agent.name}, allowed ${agent.toolSet}`,
        ...clientAddress(request),
      }),
  })
  // Story 868: a sign-in service's picture, read once its person is signed in.
  const takingPictures = new Set<Promise<void>>()
  const picturesStopped = new AbortController()
  function takePicture(key: string, provider: IdentityProvider, identity: OidcIdentity) {
    const taking = servicePicture(provider, identity, { signal: picturesStopped.signal })
      .then((picture) =>
        picture === undefined
          ? undefined
          : core.personPictures.fromService(key, provider.oidc.id, picture),
      )
      .catch((error: unknown) =>
        log.warning('A picture from {provider} was not used: {error}', {
          provider: provider.oidc.name,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      .finally(() => takingPictures.delete(taking))
    takingPictures.add(taking)
  }
  // Story 031: backoffice users signing in through an identity provider, ending
  // in the session the login endpoint would have set.
  const backofficeExternal =
    config.backofficeIdentityProviders.length === 0
      ? undefined
      : createExternalSignIn(
          db,
          backofficeAudience(db, {
            auth,
            providers: config.backofficeIdentityProviders.map(withPictures),
            onIdentity: (user, provider, identity) => takePicture(user.key, provider, identity),
            backOfficePath: paths.backOfficePath,
            sessionCookie: (sessionId) => sessionCookie(sessionId),
            clientAddress: (request) => clientAddress(request).ipAddress ?? undefined,
            onSignIn: (user, request) =>
              recordAudit(db, {
                category: 'sign-in',
                action: 'SignIn',
                source: 'request',
                userKey: user.key,
                userName: user.userName,
                entityType: 'User',
                entityKey: user.key,
                entityName: user.userName,
                detail: 'Through an identity provider',
                ...clientAddress(request),
              }),
          }),
          {
            applicationUrl: config.applicationUrl,
            secureCookies: config.secureCookies,
            log: (message) => log.warning('Backoffice sign-in: {message}', { message }),
            managed: () => usersManaged(config),
            resolve: (provider) =>
              new IdentityProviderOverrides(
                db,
                config.secretKey,
                config.lockedIdentityProviders,
              ).apply('user', provider),
          },
        )

  /**
   * Resolves the caller from the reference access token. The client sends
   * `Authorization: Bearer [redacted]`, so the cookie is the real source; a
   * non-browser client may still present a real bearer token.
   */
  async function authenticate(request: Request): Promise<Principal | undefined> {
    const principal = await callerOf(request)
    // Story 789: whoever asks for a change is who is asked whether to go ahead with it; an
    // extension's own call is not, but in a person's request.
    if (!actingPrincipalOf(request)) askFor(principal)
    if (principal) askedBySignedIn()
    return principal
  }

  async function callerOf(request: Request): Promise<Principal | undefined> {
    // An extension's call through `api`, made in this process (story 308).
    const acting = actingPrincipalOf(request)
    if (acting) {
      const writer = mainWriter()
      if (writer && !hasAccessToSensitiveData(acting.groups)) writer.keepsSensitiveFields = true
      return acting
    }
    const identity = await identify(request)
    if (!identity) return tokenPrincipal(request)
    const principal = await principalFrom(identity)
    // Story 314: what this session writes says whose groups it was seen as.
    const context = currentAuditContext()
    // Story 364: and that it came by a token exchanged through a provider.
    if (context && identity.exchangedThrough)
      context.exchange = {
        userKey: normaliseUuid(principal.id),
        provider:
          config.backofficeIdentityProviders.find((p) => p.oidc.id === identity.exchangedThrough)
            ?.oidc.name ?? identity.exchangedThrough,
        ...(identity.exchangedActor ? { actor: identity.exchangedActor } : {}),
      }
    // Story 444: a service account trusted to say whom it acts for, and the person it names;
    // story 542: for form entries too.
    const actingFor =
      context &&
      principal.viaClient !== undefined &&
      (config.members?.actorsFrom?.includes(principal.viaClient) ||
        config.forms?.actorsFrom?.includes(principal.viaClient))
        ? readActingFor(request.headers.get(ACTING_FOR_HEADER))
        : undefined
    if (context && actingFor)
      context.actingFor = {
        userKey: normaliseUuid(principal.id),
        account: principal.name,
        actor: actingFor,
      }
    if (context && principal.viewingAs)
      context.viewing = {
        userKey: normaliseUuid(principal.id),
        groups: principal.viewingAs.groups.map((g) => g.name).join(', '),
      }
    return principal
  }

  /** A command-line token a request carries as its bearer, never from a cookie (story 351). */
  const cliTokenOf = (request: Request): string | undefined => {
    const header = request.headers.get('authorization')
    const bearer = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : undefined
    return bearer && isCliToken(bearer) ? bearer : undefined
  }

  /** The person a command-line token acts as, with their permissions as they are now. */
  async function tokenPrincipal(request: Request): Promise<Principal | undefined> {
    const token = cliTokenOf(request)
    if (!token) return undefined
    const resolved = await cliTokens.resolve(token)
    if (!resolved.ok) return undefined
    const identity = await auth.identityOf(resolved.user.id)
    if (!identity) return undefined
    const { token: used, firstUse, unnoted } = resolved
    const audited = () => cliTokensApi.firstUse(used, clientAddress(request))
    if (unnoted)
      // In a transaction, which waits for one that is open: a statement by itself would go with it.
      void besideLook(`cli-token:${used.key}`, () =>
        db.transaction(async () => {
          if ((await cliTokens.noteUse(used.key)) && firstUse) await audited()
        }),
      )
    else if (firstUse) await audited()
    const principal = await principalOf(db, identity, {
      key: resolved.token.key,
      name: resolved.token.name,
    })
    const context = currentAuditContext()
    if (context) context.token = { userKey: normaliseUuid(principal.id), name: resolved.token.name }
    return principal
  }

  /** Where the login page sends a person once signed in; the back office spells it `ReturnUrl`. */
  const returnTo = (url: URL) =>
    localReturnUrl(url.searchParams.get('returnUrl') ?? url.searchParams.get('ReturnUrl'))

  /** The signed-in session a request carries, from its cookie or a bearer token. */
  async function identify(request: Request): Promise<ResolvedIdentity | undefined> {
    const header = request.headers.get('authorization')
    const bearer = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : undefined
    if (bearer) return auth.resolveAccessToken(bearer)
    const sessionId = readCookie(request, names.session)
    if (!sessionId) return undefined
    // The browser sends the cookie wherever the request came from, so a write
    // that relies on it must come from this site; a bearer token need not.
    if (
      !isSafeMethod(request.method) &&
      !isSameOrigin(request, config.applicationUrl || undefined)
    ) {
      log.warning('Refused a signed-in {method} {path} from another site', {
        method: request.method,
        path: new URL(request.url).pathname,
      })
      return undefined
    }
    return auth.resolveBrowserSession(sessionId)
  }

  const sessionCookie = (sessionId: string) =>
    serializeCookie({
      name: names.session,
      value: sessionId,
      secure: config.secureCookies,
      maxAgeSeconds: auth.settings.sessionSeconds,
    })

  /**
   * A Management API answer, its session counted as used. The plugin's own calls do not
   * count: some ask again on a timer, which would keep a session nobody is using.
   */
  async function keepingSession(request: Request, response: Response): Promise<Response> {
    const sessionId = readCookie(request, names.session)
    if (!sessionId || response.status === 401 || request.headers.has('authorization'))
      return response
    if (await auth.sessionUsed(sessionId))
      response.headers.append('set-cookie', sessionCookie(sessionId))
    return response
  }

  /** What a resolved user may do, as every check in the Management API reads it. */
  function principalFrom(
    identity: NonNullable<Awaited<ReturnType<typeof auth.identityOf>>>,
  ): Promise<Principal> {
    return principalOf(db, identity)
  }

  // Every page as last saved, for previewing in an app (story 053). Built on the
  // first preview after a change and dropped with the published cache, so a site
  // nobody previews never holds it. A save on another node announces nothing,
  // but always adds a version, so the newest version id says when it is stale.
  const draftSource = createPublishedContentSource(db, {
    nodeState: schema.nodeState,
    nodeId: schema.nodeId,
    environment: config.environment,
    drafts: true,
  })
  const draftCache = async (): Promise<PublishedCache> => {
    const version = await latestContentVersionId(db)
    if (drafts?.version !== version)
      drafts = { cache: new PublishedCache(draftSource, cacheOptions), version }
    return drafts.cache
  }
  /** Story 827: every page as a workspace's preview shows it. */
  const draftCacheIn = async (workspace: { id: number; key: string }): Promise<PublishedCache> => {
    const version = `${await workspaceRevision(db, workspace.id)}|${await latestContentVersionId(db)}`
    const kept = workspaceDrafts.get(workspace.key)
    const current =
      kept?.version === version
        ? kept
        : {
            cache: new PublishedCache(
              createWorkspaceDraftSource(db, {
                nodeState: schema.nodeState,
                environment: config.environment,
                workspace: workspace.id,
              }),
              cacheOptions,
            ),
            version,
          }
    workspaceDrafts.delete(workspace.key)
    workspaceDrafts.set(workspace.key, current)
    for (const [key] of [...workspaceDrafts].slice(0, -config.workspaceSites))
      workspaceDrafts.delete(key)
    return current.cache
  }
  /** The drafts a preview here shows: the workspace's where it is in one. */
  const draftsHere = (): Promise<PublishedCache> => {
    const site = workspaceSiteScope.getStore()
    return site?.drafts && site.workspace ? draftCacheIn(site.workspace) : draftCache()
  }
  // Story 214: a save under components/ swaps the views now rather than at the
  // next render, and each swap checks the types again in the background.
  const viewWatcher =
    live && existsSync(config.componentsDir)
      ? watchDirectory(config.componentsDir, () => {
          void snapshots
            .refresh()
            .catch((error: unknown) =>
              renderLog.error('Could not refresh the views: {error}', { error: String(error) }),
            )
        })
      : undefined
  const typesLog = logger('types')
  const siteTypes = createSiteTypes({
    siteDir: config.siteDir,
    room: async () => core.memory?.room(),
  })
  const typeWatch = live
    ? createTypeWatch({
        check: (signal) => siteTypes.check(signal),
        onFindings: ({ problems, types }) => {
          if (types.count === 0) typesLog.info('The components type-check cleanly')
          else for (const problem of problems) typesLog.warning('{problem}', { problem })
          live?.types(types)
        },
      })
    : undefined
  const checkTypesAgain = () =>
    void typeWatch
      ?.schedule()
      .catch((error: unknown) =>
        typesLog.error('The type check failed to run: {error}', { error: String(error) }),
      )
  checkTypesAgain()
  // Story 806: what a developer report says of types. With no live reload nothing checks them as
  // files change, so only one that waits has them checked.
  const reportTypes: TypeChecks = typeWatch
    ? typeWatch
    : config.development
      ? {
          latest: () => notChecked('live reload is off'),
          settled: async () => typeFindings(await siteTypes.check()),
        }
      : TYPES_OFF
  // The site's own redirects are code, so the database follows the file: rules it
  // no longer declares are removed, which is what makes deleting one from config
  // actually take effect.
  //
  // File-to-database convergence belongs to one node. Two of them racing would
  // each remove what the other had just written, so a `web` node reads these
  // rules through the cache and converges nothing.
  if (owns) {
    const configuredRedirects = await syncConfiguredRedirects(
      new RedirectRepository(db),
      config.redirects,
    )
    if (configuredRedirects.stored > 0 || configuredRedirects.removed > 0)
      redirectLog.info('Configured redirects: {stored} in force, {removed} removed', {
        stored: configuredRedirects.stored,
        removed: configuredRedirects.removed,
      })
    // The same bargain for hostnames, from `domains.ts`: the file is the truth,
    // so an entry deleted from it is unbound here. A site without the file is left
    // alone, which is every site that has never written one.
    const domains = await syncDomainsFile(db, config.siteDir)
    for (const problem of domains.problems) domainLog.warn('{problem}', { problem })
    if (domains.action === 'applied')
      domainLog.info('Domains from domains.ts: {applied} bound, {removed} removed', {
        applied: domains.applied.length,
        removed: domains.removed,
      })
  }
  const deliverySettings = resolveDeliveryApiSettings(config.deliveryApi)
  const formCors = corsPolicy(deliverySettings)
  for (const bundle of bundles?.mounted ?? []) {
    if (servesBackOffice)
      log.info('Bundle {name} answering below {prefix} for the {section} section', {
        name: bundle.name,
        prefix: bundle.prefix,
        section: bundle.section,
      })
    const paths = bundle.routes
      .filter((route) => route.audience === 'site')
      .map((route) => route.path)
    if (config.role !== 'api' && paths.length > 0)
      log.info('Bundle {name} answering on the site at {paths}', {
        name: bundle.name,
        paths: paths.join(', '),
      })
  }
  const routeGroups = () => [
    ...bundleRouteGroups(config.bundles),
    ...core
      .currentRoutes()
      .flatMap(({ route }) =>
        typeof route.options.members === 'object' ? route.options.members.groups : [],
      ),
  ]
  {
    const named = routeGroups()
    if (named.length > 0) {
      const existing = new Set(
        (
          await db.q
            .selectFrom('node')
            .select('text')
            .where('node_object_type', '=', ObjectTypes.MemberGroup)
            .execute()
        ).map((row) => String(row.text).toLowerCase()),
      )
      for (const group of named.filter((name) => !existing.has(name.toLowerCase())))
        log.warning(
          'A bundle route is limited to the member group {group}, which does not exist, so no member can call it yet',
          { group },
        )
    }
  }
  for (const name of unknownHostProvided(config))
    log.warning(
      '{name} is listed as host-provided but is not installed here; exports leave it out regardless',
      { name },
    )

  for (const { kind, path } of await unresolvedStatusPages(cache, config.pages).catch(() => []))
    renderLog.warning(
      "pages.{kind} is '{path}', which no published page answers; that status shows a plain page until one does.",
      { kind, path },
    )
  const watcher =
    config.development && owns
      ? watchSchema(
          db,
          config,
          { nodeId: schema.nodeId, revision: config.schemaRevision, state: schema.nodeState },
          (report: SyncReport) => {
            cache.invalidate()
            mediaCache.clear()
            void afterSync(report).catch((error: unknown) =>
              schemaLog.error('Recording redirects after an address change failed: {error}', {
                error: String(error),
              }),
            )
            if (report.action === 'refused')
              schemaLog.error('Schema change refused: {reason}', { reason: schemaRefusal(report) })
            else if (report.action === 'applied') {
              schemaLog.info('Schema {version} applied', { version: report.state?.version ?? '' })
              live?.changed('schema')
              // What a template may read is its type's to say.
              checkTypesAgain()
            }
          },
        )
      : undefined
  const handler = hostOf(config)
  const bundleAdmin = createBundleAdmin({
    db,
    config,
    marketplace,
    extensions,
    bundleGrants,
    failed: () => core.failedExtensions,
    stopExtension: (id) => core.stopExtension(id),
    changed: (id) => core.extensionChanged(id),
    offers: (id) => {
      const bundle = config.bundles.find((one) => one.id === id)
      return bundle && bundleGrants.isOn(id) ? offerOf(bundle) : undefined
    },
    settingsScope: (request, principal) => settingsScope(request, principal),
    ...(handler
      ? {
          host: {
            handler,
            reload: () => void bundleReloader.reload(),
            settle: (id) => core.settleExtension(id),
            applyContent: applyExtensionContent,
            tell: () =>
              appendCacheInstruction(db, {
                kind: 'extensions',
                payload: { jobs: true },
                by: schema.nodeId,
              }).then(() => {}),
            changed: () => events.broadcast('notify', [EXTENSION_JOBS_EVENT]),
            asks: owns,
            paused: () =>
              schema.compatibilityMode || Boolean(poller.behind || poller.holding || poller.paused),
            ...(serverOptions.hostTimes ? { times: serverOptions.hostTimes } : {}),
          },
        }
      : {}),
  })
  const actorOf = (principal: Principal, request: Request): BundleActor => ({
    id: principal.id,
    name: principal.name,
    email: principal.email,
    isAdmin: principal.isAdmin,
    source: 'request',
    ...clientAddress(request),
  })
  // Story 364: a back-office provider's token exchanged at the remote for a sign-in as the person.
  const exchanging = exchangingProviders(
    config.backofficeIdentityProviders,
    config.remoteExchangeProviders,
  )
  for (const id of config.remoteExchangeProviders)
    if (!config.backofficeIdentityProviders.some((p) => p.oidc.id === id))
      log.warning(
        'CROMBOLO_REMOTE_EXCHANGE_PROVIDERS names {id}, which the config declares no back-office identity provider as.',
        { id },
      )
  if (exchanging.length > 0)
    log.info(
      config.remote.enabled
        ? 'The remote exchanges tokens from {providers}'
        : "The remote is off, and its token endpoint answers only {providers}'s exchange for a person",
      { providers: exchanging.map((p) => p.oidc.id).join(', ') },
    )
  const people =
    exchanging.length === 0
      ? undefined
      : (() => {
          const users = new UserRepository(db)
          const accounts = backofficeAudience(db, {
            auth,
            providers: exchanging,
            backOfficePath: paths.backOfficePath,
            sessionCookie: () => '',
          })
          const overrides = new IdentityProviderOverrides(
            db,
            config.secretKey,
            config.lockedIdentityProviders,
          )
          return createPeopleExchange({
            db,
            providers: exchanging,
            backoffice: config.backofficeIdentityProviders,
            resolve: (provider) => overrides.apply('user', provider),
            accounts: {
              byKey: accounts.byKey,
              byEmail: accounts.byEmail,
              setGroups: accounts.setGroups,
              refusal: async (key) => {
                const user = await users.byKey(key)
                if (!user) return 'the person no longer exists'
                if (user.isLockedOut) return 'the person is locked out'
                if (!user.isApproved) return 'the person is disabled or not yet approved'
                const identity = await auth.identityOf(user.id)
                return (identity?.allowedSections.length ?? 0) > 0
                  ? undefined
                  : 'the person has no access to the back office'
              },
              signIn: async (key, provider, seconds, ip, actor, forApplying) => {
                const user = await users.byKey(key)
                if (!user) return { refused: 'the person no longer exists' }
                const result = await auth.signInByExchange(
                  user.userName,
                  provider,
                  seconds,
                  ip,
                  actor,
                  forApplying,
                )
                if (result.status === 'success') return { accessToken: result.accessToken }
                return {
                  refused:
                    result.reason === 'lockedOut'
                      ? 'the person is locked out'
                      : 'the person is disabled or not yet approved',
                }
              },
            },
            onExchange: (outcome, request) =>
              recordAudit(db, {
                category: 'sign-in',
                action: outcome.ok ? 'RemoteExchangeSignIn' : 'RemoteExchangeSignInRefused',
                source: 'request',
                userKey: outcome.ok ? outcome.account.key : null,
                userName: null,
                entityType: 'User',
                entityKey: outcome.ok ? outcome.account.key : null,
                entityName: outcome.ok ? outcome.account.email : null,
                detail: outcome.ok
                  ? `Signed in through ${outcome.provider.oidc.name}${byActor(outcome.actor)}, by exchange at the remote`
                  : `Refused${outcome.provider ? ` through ${outcome.provider.oidc.name}` : ''}: ${outcome.reason}`,
                actor: outcome.ok ? (outcome.actor ?? null) : null,
                ...clientAddress(request),
              }),
          })
        })()
  // Story 542: form entries, as Approvals shows them and another site reads them.
  const entryDeps = {
    files: mediaFiles,
    store: core.storeEntry,
    decisions: core.entryDecisions,
    knownLanguage: async (culture: string) =>
      (await cache.snapshot()).languages.find(
        (language) => language.isoCode.toLowerCase() === culture.toLowerCase(),
      )?.isoCode,
    // Story 744: every form an entry may be of.
    entryForms: () =>
      entryForms({
        components: () => core.currentForms().forms,
        definitions: () => definitions.current(),
        storesOf: core.extensionFields.storesOf,
        word: async () => (await cache.fieldTools()).word,
      }),
    // The entry's own upload, read from the store: a form upload has no media owner, so
    // serveMedia would refuse it, and the route has already checked the entry sent it.
    mediaFile: async (_request: Request, src: string) => {
      const file = await mediaFiles.open(src)
      if (!file) return undefined
      const name = (src.split('/').pop() ?? 'file').replace(/"/g, '')
      return new Response(new Uint8Array(await file.bytes()), {
        headers: {
          'content-type': file.contentType,
          'content-disposition': `attachment; filename="${name}"`,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      })
    },
  }
  // Story 543: a content write to the back office's own API is refused while content is locked.
  const whileLocked = lockGate(
    () => contentLocked(config),
    () => lockedRefusal(config.contentEditedAt ?? null),
  )
  // Story 1028: and while editing is paused, whether or not it takes a lock that asks.
  const pluginGate: Gate = async (lock, request) => {
    const refused = await whileLocked(lock, request)
    if (refused || lock !== 'content') return refused
    // An answer to a linked workspace's conflict is refused as a staging is (story 860).
    if (/\/workspaces\/[^/]+\/(conflicts|files\/resolve)$/.test(new URL(request.url).pathname))
      return
    try {
      await mayWriteNow()
    } catch (error) {
      // One behind the database still opens a workspace, from Main as the database has it (558).
      const behind = error instanceof WriteRejectedError && !(error instanceof WritesPausedError)
      if (behind && /\/workspaces$/.test(new URL(request.url).pathname)) {
        noEdit()
        return undefined
      }
      const paused = mayNotWriteResponse(error)
      if (!paused) throw error
      return paused
    }
  }
  const entryRoutes = createEntryRoutes({ db, ...entryDeps, gate: pluginGate })
  const entriesSource = formEntriesSourceFor(config, { client: core.liveSite?.client })
  // Story 549: each owner's tables, as Data and the live site's routes read them.
  const siteTables: TablesSource = {
    chains: () => core.chains,
    rules: (owner) =>
      owner === SITE_OWNER
        ? config.database?.anonymise
        : core.bundlePackages.find((pkg) => pkg.id === owner)?.field.anonymise,
  }
  const personal = createPersonalDetails({ db, source: siteTables })
  const closedTo = (principal: Principal, workspace: Workspace) =>
    closedIn(db, principal, workspace, personal.mayWrite)
  const closedOfChange = (principal: Principal, id: string) =>
    closedInChange(db, principal, id, personal.mayWrite)
  const changeJobs = createChangeJobs({
    db,
    environment: config.remote.environment,
    ...(serverOptions.jobBeatSeconds === undefined
      ? {}
      : { beatSeconds: serverOptions.jobBeatSeconds }),
    decided: ({ requestedBy }, request) => workspacesApi.requests.decided(requestedBy, request),
    onRewritten: (from, to) => {
      const peer = peers.get(from)
      if (peer) peers.set(to, peer)
    },
  })
  const remote = createRemote({
    db,
    config,
    changeJobs,
    holdingPages: () => collectCurrentHoldingPages(),
    email: () => email,
    membersSource: core.membersSource,
    onAccessChange: () => cache.invalidate(),
    authenticate,
    people,
    bundles: bundleAdmin,
    operations: core.operations,
    // Story 243: form entries over the remote protocol.
    formEntries: entryDeps,
    nodeState: schema.nodeState,
    // Read when a request comes, by which time the Management API's ports are made.
    userPorts: () => {
      const users = managementDeps.userManagement
      const groups = managementDeps.userGroups
      return users && groups ? { users, groups } : undefined
    },
    // Made further down, with the Management API's ports.
    handover: () => workspaceHandover,
    // Story 588: what a visitor who is not signed in finds.
    siteSearch: (query, options) => siteSearchFor(db, cache, undefined)(query, options),
    siteSearches,
    middlewareSwitch,
    analytics,
    synonyms,
    languageDeletion,
    // Made further down, with the workspace scope.
    developerTools: () => developerTools,
    webhooks: remoteWebhooks,
    seo: remoteSeo,
    content: remoteContent,
    onSearchQueued: () => wake('search'),
    restart: serverOptions.restart,
    lastRestart: serverOptions.lastRestart,
    jobsWaitingSince: () => core.workerWatch.status().waitingSince,
    activity: { flush: () => core.activity.flush(), days: config.extensionActivityDays },
    onMediaAccessChange: (key) => mediaCache.drop([key]),
    settingsScope: (request, principal) => settingsScope(request, principal),
    // Made further down, and asked only once a request comes.
    schema: () => schemaTransfer,
    kindsInMain: (request, principal, files) =>
      gateFiles(
        request,
        principal,
        Object.entries(files).map(([path, text]) =>
          fileItem(path, text === null ? 'delete' : 'change'),
        ),
      ),
    workspaces: () => workspacesApi,
    changes: () => changeTransfer,
    linked: () => linkedWorkspaces,
    closedTo,
    closedInChange: closedOfChange,
    stager: (principal, asked) => stagerFor(principal, asked),
    changeRoutes: () => ({
      handle: (request: Request, principal: Principal, rest: string) =>
        changesApi.handle(request, principal, rest, { ipAddress: null, forwardedFor: null }),
      listed: changesApi.listed,
    }),
    siteTables,
    onApplied: async () => {
      cache.invalidate()
      mediaCache.clear()
      // A push or an apply may have replaced views: a new snapshot here, as an
      // edit in the back office takes one, and every other node told.
      const hash = await snapshots.refresh()
      await refreshTailwind()
      await appendCacheInstruction(db, {
        kind: 'components',
        payload: hash ? { hash } : {},
        by: schema.nodeId,
      }).catch((error: unknown) => {
        renderLog.error('Could not announce the views a push changed: {error}', { error })
      })
    },
  })
  const ownMembers = createMemberAuth(db, config, {
    nodeState: schema.nodeState,
    nodeId: schema.nodeId,
    log: (message) => log.warning('Member sign-in: {message}', { message }),
    email: () => email,
    shop: core.customerSessions
      ? { sessions: core.customerSessions, cartCookie: cartCookieName(config.secureCookies) }
      : null,
    scratch: {
      visits: scratch,
      secret: formSecret,
      originOf: (request) => {
        const workspace = servingWorkspace()
        return workspace ? workspaceOrigin(workspace, request).origin : originOf(request, config)
      },
    },
  })
  // Story 444: another site holds the members, so none signs in, registers or resets here.
  const membersSource = core.membersSource
  const members = membersSource ? memberAuthOff(ownMembers, membersSource.source) : ownMembers
  const caching = resolveCacheSettings(config.cache)
  // Story 259: `check` with checks answered by rendering costs a render a floor, where `published` costs none.
  if (
    caching.mode === 'check' &&
    (caching.validator === 'body' || [...caching.validators.values()].includes('body'))
  )
    renderLog.info(
      "Copies are checked back with the site, and pages whose ETag is over their body are rendered for each check, at most every {floor} seconds per cache. Where no page shows the time, cache.validator = 'published' answers checks without rendering.",
      { floor: caching.checkFloor },
    )
  // Story 260: the generated scripts and the site's own files, each also at an address naming its content.
  const generatedBodies: Array<[string, string]> = [
    [ISLAND_LOADER_PATH, ISLAND_LOADER_SCRIPT],
    [DEFERRED_LOADER_PATH, DEFERRED_LOADER],
    [FORM_SCRIPT_PATH, FORM_SCRIPT],
    [BUNDLE_SCRIPT_PATH, BUNDLE_SCRIPT],
  ]
  const generatedPaths = new Map(
    generatedBodies.map(([path, body]) => [path, hashedAddress(path, contentHash(body))]),
  )
  const generatedScripts = new Map(
    generatedBodies.map(([path, body]) => [generatedPaths.get(path) as string, body]),
  )
  const siteAssets = new SiteAssets(
    [
      { prefix: '/css', dir: config.stylesheetsDir, extension: '.css' },
      { prefix: '/scripts', dir: config.scriptsDir, extension: '.js' },
    ],
    {
      watch: serverOptions.watchSiteFiles,
      onChange: (path) => {
        if (path === TAILWIND_PATH) void refreshTailwind()
      },
    },
  )
  siteAssets.start()
  if (config.styles.tailwind) {
    const stylesLog = logger('styles')
    tailwind = new SiteTailwind({
      siteDir: config.siteDir,
      componentsDir: config.componentsDir,
      stylesheetsDir: config.stylesheetsDir,
      onProblem: (problem) => {
        stylesLog.error(
          '{where} does not compile, so the last good Tailwind stylesheet stays served: {message}',
          { where: tailwindPlace(problem), message: problem.message },
        )
        live?.styles({ problem })
      },
      onRecovered: () => {
        stylesLog.info('The Tailwind stylesheet compiles again')
        live?.styles({})
      },
      onChanged: (_build, previous) => {
        if (previous) live?.changed('styles')
      },
    })
    if (config.role !== 'api') await refreshTailwind()
  }
  const publicFiles = new PublicFiles(config.publicDir, config.backOfficePath, {
    watch: serverOptions.watchSiteFiles,
  })
  publicFiles.start()
  siteFilesChanged = (change) => {
    if (change === 'public') return publicFiles.changed()
    siteAssets.rescan()
    void refreshTailwind()
  }
  // A file wins at its path (story 284), so a page it hides is worth saying once.
  if (config.role !== 'api' && publicFiles.paths().length > 0)
    void publicFiles
      .hiding((path) => cache.byRoute(path))
      .then((paths) => {
        for (const path of paths)
          renderLog.warning('The public file {path} hides the page at that address', { path })
      })
      .catch(() => {})
  // Story 450: a File's save says what answers above it, as `public/` does here.
  const fileWinners: FileWinners = {
    backOfficePath: config.backOfficePath,
    isPublic: (path) => publicFiles.has(path),
  }
  core.operations.fileWinners(() => fileWinners)
  const missingFiles = new Set<string>()
  setFileResolver((path) => {
    const found = cache.fileAt(path)
    if (found && fileKindOf(found.name)) return found.url
    if (config.development && !missingFiles.has(path)) {
      missingFiles.add(path)
      renderLog.warning(
        'file({path}) names no published File, so it keeps its path. Publish a File there, or change the link.',
        { path },
      )
    }
    return path
  })
  // Story 450: a File something above it answers, or a link to a path no File answers, said once.
  if (config.role !== 'api')
    void (async () => {
      for (const unanswered of unansweredFiles(await cache.files(), fileWinners))
        renderLog.warning('The File {name} is never served at {path}: {winner}', {
          name: unanswered.name,
          path: unanswered.path,
          winner: unanswered.winner,
        })
      for (const [path, views] of fileLinksIn(config.componentsDir))
        if (!cache.fileAt(path)) {
          missingFiles.add(path)
          renderLog.warning('file({path}) in {views} names no published File', {
            path,
            views: views.join(', '),
          })
        }
    })().catch(() => {})
  const missingAssets = new Set<string>()
  setAssetResolver((path) => {
    const found =
      tailwind?.address(path) ??
      generatedPaths.get(path) ??
      siteAssets.address(path) ??
      publicFiles.address(path)
    if (found) return found
    if (config.development && !missingAssets.has(path)) {
      missingAssets.add(path)
      renderLog.warning(
        'asset({path}) names a file the site does not have, so it keeps its plain address.',
        { path },
      )
    }
    return path
  })
  // Story 263: a part's address is signed, so a visitor cannot change what it renders.
  const deferredKey = `deferred|${formSecret}`
  const signDeferred = (data: string) =>
    new Bun.CryptoHasher('sha256', deferredKey).update(data).digest('base64url')
  const verifyDeferred = (data: string, signature: string) => {
    const expected = Buffer.from(signDeferred(data))
    const given = Buffer.from(signature)
    return expected.length === given.length && timingSafeEqual(expected, given)
  }
  const MEMBER_VARY = 'X-Crombolo-Member'
  // Story 443: the groups a user previews as, signed with their key so the choice is theirs alone.
  const signPreviewMember = (choice: string, user: string) =>
    `${choice}.${signDeferred(`preview-member|${choice}|${user}`)}`
  const readPreviewMember = (value: string | undefined, user: string) => {
    const [choice, signature] = (value ?? '').split('.')
    if (!choice || !signature) return undefined
    return verifyDeferred(`preview-member|${choice}|${user}`, signature) ? choice : undefined
  }
  const notedMemberFiles = new Set<string>()
  /** Development: why a page is rendered for each member, once per page. */
  const noteMemberFiles = (content: PublishedContent, files: readonly string[]) => {
    const note = `${content.key}|${files.join(',')}`
    if (notedMemberFiles.has(note)) return
    notedMemberFiles.add(note)
    renderLog.info(
      '{page} is rendered for each signed-in member, as {files} mentions member. A "use deferred" part would let it be shared.',
      { page: content.name, files: files.join(', ') },
    )
  }
  // Story 258: what a page's ETag is made from, when it is not its body.
  const installed = Bun.hash(
    ['package.json', 'bun.lock']
      .map((name) => {
        try {
          return readFileSync(join(config.siteDir, name), 'utf8')
        } catch {
          return ''
        }
      })
      .join('\u0000'),
  ).toString(36)
  /** Story 770: what stands for the middleware files a request runs, in its page's ETag. */
  const middlewareStamp = new AsyncLocalStorage<string>()
  /** What every answer's ETag shares, taken before it is made; nothing before the first snapshot. */
  const validatorBasis = (views: boolean): string | undefined => {
    const { checkpoint, definitions = '' } = cache.served() ?? {}
    const generation = views ? snapshots.status().hash : ''
    if (checkpoint === undefined || generation === undefined) return undefined
    // Story 452: a page links the stylesheet by its hash, so a new one is a new answer.
    const styles = views ? (tailwind?.current()?.hash ?? '') : ''
    const middleware = (views && middlewareStamp.getStore()) || ''
    return `${checkpoint}|${definitions}|${generation}|${styles}|${installed}|${VERSION}${middleware && `|${middleware}`}`
  }
  const publishedValidator =
    caching.validator === 'published' || [...caching.validators.values()].includes('published')
  const rememberedPages = new RememberedAnswers<
    RememberedAnswer & { key: string; culture: string | null }
  >()
  const personalCookies = [
    memberCookieName({ siteName: config.siteName, securePrefix: config.secureCookies }),
    PREVIEW_COOKIE,
    PREVIEW_LINK_COOKIE,
    ACTION_FLASH_COOKIE,
  ]
  const deliveryPrefix = DELIVERY_API_PREFIX
  const ownDeliveryMembers = createDeliveryMemberSecurity({
    db,
    settings: deliverySettings,
    members,
  })
  const deliveryMembers = membersSource
    ? deliveryMembersOff(ownDeliveryMembers, membersSource.source)
    : ownDeliveryMembers
  for (const problem of deliveryMembers.problems)
    log.warning('Delivery API: {problem}', { problem })
  // Story 196: who may read a protected media file, and the back office's permissions for media.
  const mediaAccess = createMediaAccess({
    db,
    member: async (request) => {
      const member = await members.resolve(request)
      return member && { key: member.key, groups: member.roles }
    },
    memberByToken: memberAuthorizationEnabled(deliverySettings)
      ? async (token) => {
          const member = await deliveryMembers.member(token)
          return member?.approved && !member.lockedOut
            ? { key: member.key, groups: member.groups }
            : undefined
        }
      : undefined,
    // The request as it came, before the back office's cookies were hidden from the site.
    principal: (request) => callerOf(siteRequestAsked.getStore() ?? request),
    ...(membersSource
      ? {
          memberGroups: (fresh?: boolean) => groupNamesAt(membersSource, fresh),
          memberName: async (key: string) =>
            (await membersSource.members.byKey(key))?.variants[0]?.name,
        }
      : {}),
    onChange: (key) => mediaCache.drop([key]),
    nodeId: schema.nodeId,
    gate: pluginGate,
    settingsScope: (request, principal) => settingsScope(request, principal),
    bundleFolders: () =>
      [...core.bundleMediaFolders()].flatMap(([id, folders]) =>
        folders.map((folder) => ({
          bundle: bundles?.mounted.find((b) => b.id === id)?.name ?? id,
          nodePath: folder.nodePath,
        })),
      ),
  })
  const mediaAccessPath = `${paths.pluginPath}/api/media-access`
  const pageSharingPath = `${paths.pluginPath}/api/page-sharing`
  // Story 450: a File's address and what its editor says of it, and its draft's bytes.
  const fileItemPath = `${paths.pluginPath}/api/file-item`
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const UUID_PATH = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i
  const previewMemberPath = `${paths.pluginPath}/api/preview-member`
  const previewReportPath = `${paths.pluginPath}/api/preview/report`
  const previewActivityPath = `${paths.pluginPath}/api/preview/activity`
  const developerSwitchPath = `${paths.pluginPath}/api/preview/developer-tools`

  /** Story 800: the back office a preview's Page tools were turned on from, by this user. */
  const developerOffice = (request: Request, user: Principal): string | undefined =>
    pageToolsRefusal(user)
      ? undefined
      : developerToolsOffice(readCookie(request, DEVELOPER_TOOLS_COOKIE), user.id, verifyDeferred)

  /** Story 800: whether this user may have Page tools, with what Code sees of a page, and has them on; `PUT { on }` chooses. */
  async function switchDeveloperTools(request: Request, principal: Principal): Promise<Response> {
    const answer = (on: boolean, headers: HeadersInit = {}) =>
      Response.json(
        {
          allowed: refusal === undefined,
          code: developerToolsRefusal(config, principal) === undefined,
          on,
          // Where the apps a preview may show are: whose messages the window hears (story 827).
          ...(appPreview ? { apps: previewOrigins(deliverySettings) } : {}),
        },
        { headers: { 'cache-control': 'no-store', ...headers } },
      )
    const refusal = pageToolsRefusal(principal)
    if (request.method === 'GET') return answer(developerOffice(request, principal) !== undefined)
    if (request.method !== 'PUT') return new Response('Method Not Allowed', { status: 405 })
    const { on } = (await request.json().catch(() => ({}))) as { on?: unknown }
    if (on !== true)
      return answer(false, {
        'set-cookie': expireCookie(DEVELOPER_TOOLS_COOKIE, config.secureCookies),
      })
    if (refusal)
      return Response.json(
        { status: 403, ...refusal },
        { status: 403, headers: { 'cache-control': 'no-store' } },
      )
    // As the browser gives it, which a proxy in front may have changed for the server.
    const office = request.headers.get('origin') ?? publicOrigin(request, config)
    return answer(true, {
      'set-cookie': serializeCookie({
        name: DEVELOPER_TOOLS_COOKIE,
        value: developerToolsValue(office, principal.id, signDeferred),
        maxAgeSeconds: DEVELOPER_TOOLS_SECONDS,
        secure: config.secureCookies,
      }),
    })
  }

  /**
   * Which groups this user previews as a member of (story 443): `GET` lists the
   * groups and the choice; `PUT` with `{ groups }` chooses, none for signed out.
   * Anyone who may preview may, and each choice is in the audit log.
   */
  /** Story 444: the groups are the other site's, when it holds the members, kept for a minute. */
  const memberGroupsNamed = () => (membersSource ? membersSource.groups() : previewGroups(db))

  async function choosePreviewMember(request: Request, principal: Principal) {
    let groups: Awaited<ReturnType<typeof memberGroupsNamed>>
    try {
      groups = await memberGroupsNamed()
    } catch (error) {
      const answered = membersSourceResponse(error)
      if (answered) return answered
      throw error
    }
    const answer = (chosen: Array<{ key: string; name: string }>, headers: HeadersInit = {}) =>
      Response.json(
        { groups, chosen: chosen.length > 0 ? { groups: chosen } : null },
        { headers: { 'cache-control': 'no-store', ...headers } },
      )
    if (request.method === 'GET')
      return answer(chosenGroups(previewMemberGroupKeys(request, principal), groups))
    if (request.method !== 'PUT') return new Response('Method Not Allowed', { status: 405 })
    const body = (await request.json().catch(() => ({}))) as { groups?: unknown }
    if (!Array.isArray(body.groups) || body.groups.some((key) => typeof key !== 'string'))
      return Response.json(
        { message: 'Say which groups to preview as, or none for signed out.' },
        { status: 400 },
      )
    const keys = [...new Set((body.groups as string[]).map((key) => key.toLowerCase()))]
    const chosen = chosenGroups(keys, groups)
    if (chosen.length < keys.length)
      return Response.json(
        { message: 'One of those member groups no longer exists.' },
        { status: 404 },
      )
    const names = chosen.map((g) => g.name).join(', ')
    await recordAudit(db, {
      category: 'member',
      action: chosen.length > 0 ? 'preview as groups' : 'preview signed out',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: chosen.length > 0 ? 'memberGroup' : null,
      entityName: chosen.length > 0 ? names : null,
      detail: chosen.length > 0 ? names : null,
      ...clientAddress(request),
    })
    const cookie =
      chosen.length > 0
        ? serializeCookie({
            name: PREVIEW_MEMBER_COOKIE,
            value: signPreviewMember(previewGroupsValue(keys), principal.id),
            secure: config.secureCookies,
          })
        : expireCookie(PREVIEW_MEMBER_COOKIE, config.secureCookies)
    return answer(chosen, { 'set-cookie': cookie })
  }
  for (const problem of previewProblems(deliverySettings))
    log.warning('Delivery API: {problem}', { problem })

  // Preview tokens (story 053): an app in the browser reads drafts for the
  // editor who pressed Preview, checked again on every request.
  const previewSecret = await previewSigningSecret(db)
  const previewEditor = async (
    token: string,
  ): Promise<{ principal: Principal; workspace?: string } | undefined> => {
    const claims = readPreviewToken(previewSecret, token)
    if (!claims) return undefined
    const standing = await previewUser(db, { id: claims.user })
    if (standing?.stamp !== claims.stamp) return undefined
    const identity = await auth.identityOf(claims.user)
    if (!identity) return undefined
    return {
      principal: await principalFrom(identity),
      ...(claims.workspace ? { workspace: claims.workspace } : {}),
    }
  }

  /** Story 827: the workspace a preview token reads, while its editor may preview there. */
  async function previewTokenPlace(request: Request): Promise<Workspace | undefined> {
    const token = isPreview(request) ? request.headers.get('preview-token') : null
    const editor = token ? await previewEditor(token) : undefined
    if (!editor?.workspace) return undefined
    const workspace = await new WorkspaceRepository(db).byKey(editor.workspace)
    return workspace?.state === 'open' && (await mayPreviewIn(workspace, editor.principal))
      ? workspace
      : undefined
  }

  /** Where a page previews in the app, with a token for this editor in the address. */
  async function previewInApp(
    key: string,
    culture: string | null,
    principal: Principal,
    workspace: { id: number; key: string } | undefined = currentWorkspace(),
  ): Promise<{ url: string } | { message: string }> {
    const page = await (await (workspace ? draftCacheIn(workspace) : draftCache())).byKey(
      key,
      culture,
    )
    if (!page) return { message: 'Save the page, then preview it in the app.' }
    const template = previewUrlFor(deliverySettings, page.contentType.alias)
    if (!template)
      return {
        message:
          'Pages of this type have no preview address in the app. Ask an administrator to add one.',
      }
    const standing = await previewUser(db, { key: principal.id })
    if (!standing) return { message: 'Sign in again, then preview the page.' }
    const token = signPreviewToken(previewSecret, {
      user: standing.id,
      stamp: standing.stamp,
      expires: Date.now() + deliverySettings.preview.tokenMinutes * 60_000,
      ...(workspace ? { workspace: workspace.key } : {}),
    })
    const path = page.url.replace(/^(?:https?:)?\/\/[^/]*/i, '') || '/'
    return { url: fillPreviewUrl(template, { path, id: key, culture, token }) }
  }
  const appPreview =
    deliverySettings.enabled && previewsInApp(deliverySettings) ? previewInApp : undefined

  const deliveryApi =
    config.role === 'api'
      ? undefined
      : createDeliveryApi({
          settings: deliverySettings,
          cache,
          caching,
          validatorBasis: () => validatorBasis(false),
          prefix: deliveryPrefix,
          ...(core.commerceCache
            ? {
                commerce: deliveryCommerce(
                  core.commerceCache,
                  config.commerceMarkets,
                  core.commerce ?? undefined,
                  checkoutForApp,
                ),
              }
            : {}),
          // Asked only at request time, by which point the SEO host below exists.
          seo: async (content, request) => ({ ...(await seo.details(content, request)) }),
          forms: createAppForms({
            extensionFields: core.extensionFields,
            main: core.currentForms,
            here: async () => {
              const workspace = servingWorkspace()
              return workspace ? workspaceSites.formsOf(workspace) : core.currentForms()
            },
            cache,
            secret: formSecret,
            origin: (request) => originOf(request, config),
            placeField: async (request) =>
              actionPlaceField(isPreview(request) || (await requestPlace(request)).preview),
            previews: isPreview,
            run: runAppPost,
            refuse: (request, status, message) =>
              siteRoutes.problem(
                new Request(request.url, { headers: { accept: 'application/json' } }),
                status,
                { message },
              ),
          }),
          sitemap: (request, host) => seo.sitemapItems(request, host),
          // Story 626: a workspace's site counts nothing, as its pages carry no script.
          analytics: (website, request) => {
            const found = servingWorkspace() ? undefined : analytics.forFrontEnd(website)
            return (
              found && {
                tool: found.tool,
                name: found.name,
                id: found.id,
                script: `${originOf(request, config)}${found.path}`,
                consent: found.consent,
              }
            )
          },
          fileBytes: async (content) => {
            const body = await fileBodyOf(
              content.name,
              content.value(FILE_BODY_ALIAS),
              mediaFiles.store,
            )
            return body ? { bytes: body.bytes, headers: fileHeaders(body.kind) } : undefined
          },
          notFound: async (host, path) => {
            // The page a rendered site answers with, so an app shows the same one (story 208).
            const found =
              (await resolveStatusPage(cache, config.pages, 'notFound', host, path)) ??
              (await seo.notFound(host, path))
            return found && { key: found.content.key, culture: found.culture }
          },
          preview: async (request, keyed) => {
            if (keyed) return { cache: await draftsHere() }
            const token = request.headers.get('preview-token')
            const editor = token ? await previewEditor(token) : undefined
            // One for a workspace that is gone, or no longer theirs, reads nothing.
            if (!editor || (editor.workspace && editor.workspace !== servingWorkspace()?.key))
              return undefined
            return {
              cache: await draftsHere(),
              mayRead: await previewsOf(db, editor.principal, servingWorkspace()),
            }
          },
          protection: () => new PublicAccessRepository(db).allRules(servingWorkspace()?.id),
          member: (token) => deliveryMembers.member(token),
          mediaRules: () => new MediaAccessRepository(db).allRules(),
          media: createDeliveryMediaPort(db, mediaCache),
          security: (request, action) => deliveryMembers.handle(request, action),
          search: async (term, options) => {
            const at = Date.now()
            const found = await siteSearch(db, term, options)
            if (options.skip === 0 && !options.preview && !servingWorkspace())
              searchCounter.saw({
                query: term,
                culture: options.culture,
                at,
                results: found.total,
                filtered: isFiltered(options),
              })
            return found
          },
        })
  for (const problem of deliveryApi?.problems ?? [])
    log.warning('Delivery API: {problem}', { problem })

  const nodeLookup = createNodeLookup(db)

  /** Whether `principal` may preview a page, where Main has it or, named, a workspace (story 721). */
  const mayReadDraft = (principal: Principal, key: string, workspace?: { id: number }) =>
    mayPreview(db, principal, key, workspace)

  /**
   * A document's latest saved version, as preview shows it, in the published
   * tree's context — or undefined when `principal` may not read it. In a workspace
   * (story 721), the workspace's draft, in its published tree's context.
   */
  async function draftModel(
    key: string,
    requested: string | null,
    principal: Principal,
    workspace?: { id: number },
  ) {
    if (!(await mayReadDraft(principal, key, workspace))) return undefined
    const draft = await loadDraftNode(db, key, {
      nodeState: schema.nodeState,
      nodeId: schema.nodeId,
      environment: config.environment,
      ...(workspace ? { workspace: workspace.id } : {}),
    })
    if (!draft) return undefined
    const snapshot = await cache.snapshot()
    const culture =
      requested ||
      (draft.cultures.length > 0 ? (snapshot.defaultCulture ?? draft.cultures[0]) : null) ||
      null
    const published = await cache.byKey(key, culture)
    const content = contentForNode(
      draft,
      published?.url ?? `/${draft.key}`,
      culture,
      snapshot.languages,
    )
      .withValueContext(await cache.valueContext(culture))
      .withAncestors(await cache.ancestorsOf(draft, culture))
    return {
      content,
      contentTypeAlias: draft.contentTypeAlias,
      published: Boolean(published),
      ...(published ? { live: published.withValueContext(await cache.valueContext(culture)) } : {}),
      culture,
    }
  }

  const seo = createSeoHost({
    db,
    config,
    cache,
    isProtected: async (content) => (await members.decide(content, undefined)).status !== 'allowed',
    draft: (key, culture, principal) => draftModel(key, culture, principal, currentWorkspace()),
    hasTemplate: (type) => renderer.templateOf(type) !== undefined,
    gate: pluginGate,
    // Declared further down, with the workspace scope.
    settingsScope: (request, principal) => settingsScope(request, principal),
  })
  const seoPath = `${paths.pluginPath}/api/seo`

  // Story 211: the site's routes, from components/routes/ (story 767), and its bundles' site routes, at their own
  // paths, ahead of content finding; one pipeline answers bundles' back-office
  // routes too.
  const declaredRoutes: DeclaredRoute[] = bundles?.siteRoutes() ?? []
  {
    const problems = siteRouteProblems(declaredRoutes, config.backOfficePath)
    if (problems.length > 0)
      throw new Error(`The site's routes cannot be mounted:\n- ${problems.join('\n- ')}`)
  }
  const startedAt = new Date()
  const afters = new Afters({
    timeoutMs: config.afterTimeoutMs,
    limit: config.afterLimit,
    letGo: core.letGo,
    lost: () => {
      lossesTold ??= setTimeout(tellLosses, 1_000)
      lossesTold.unref?.()
    },
  })
  let lossesTold: ReturnType<typeof setTimeout> | undefined
  let tellingLosses = Promise.resolve()
  /** Keeps how many `after()` has lost where `crombolo status` reads it. */
  const tellLosses = (): Promise<void> => {
    clearTimeout(lossesTold)
    lossesTold = undefined
    const standing = {
      nodeId: core.schema.nodeId,
      lost: afters.lost,
      since: startedAt.toISOString(),
    }
    tellingLosses = tellingLosses
      .then(() => (poller.holding ? undefined : writeAfterStanding(db, standing)))
      .catch(() => {})
    return tellingLosses
  }
  if (!poller.holding) await startAfterStanding(db, core.schema.nodeId, startedAt).catch(() => {})
  const siteRoutes = createRoutes<RequestMember>(declaredRoutes, {
    backOfficePath: config.backOfficePath,
    current: core.currentRoutes,
    timeoutMs: config.routeTimeoutMs,
    defaultPerMinute: config.routeRateLimitPerMinute,
    siteFor: (member) => siteServicesFor(member),
    session: (request) => members.session(request),
    memberByToken: memberAuthorizationEnabled(deliverySettings)
      ? async (token) => {
          const named = await deliveryMembers.member(token)
          if (!named?.approved || named.lockedOut) return undefined
          return members.byKey(named.key)
        }
      : undefined,
    callerAddress: (request) =>
      callerAddress(peers.get(request), request.headers.get('x-forwarded-for')) ?? 'unknown',
    statusPage: (request, outcome) => {
      const url = new URL(request.url)
      return statusResponse(request, url.pathname, url.host, undefined, outcome)
    },
    logError: (message, properties) => renderLog.error(message, properties),
    showDetails: config.errors.showDetails,
    cors: formCors,
    placeOf: (request) => requestPlace(request),
    interceptedCookie: (operations) => carryIntercepted(operations),
    interception: core.interception,
    letGo: core.letGo,
  })
  // Story 346: an extension started while the site runs adds its routes here, checked as these were.
  core.setRouteTable({
    // The routes of the process these take the place of are not beside them (story 825).
    problems: (entries) => {
      const owners = new Set(entries.map((entry) => entry.owner))
      const beside = siteRoutes.routes.filter((route) => !owners.has(route.owner))
      return siteRouteProblems([...beside, ...entries], config.backOfficePath)
    },
    add: (entries) => siteRoutes.add(entries),
    remove: (owner) => siteRoutes.remove(owner),
  })

  // Story 219: the site's server actions; story 644: the serving generation's, from components/actions/.
  const siteActions = actionRoutes(core.currentActions, formSecret, config.secureCookies, {
    current: core.currentForms,
    entries: core.formEntries,
    letGo: core.letGo,
    cache,
    extensionFields: core.extensionFields,
  })

  const notImplementedLog = logger('not-implemented')
  const notImplemented = new NotImplementedLog((line, entry) => {
    // The console line is the development aid; the file keeps it for the log viewer.
    // As JSON the event is the console's line, and prose would split the stream.
    if (config.logConsoleFormat === 'text') console.warn(line)
    notImplementedLog.warning('Operation {operationId} ({method} {path}) is not implemented', {
      ...entry,
    })
  })
  const emailStatus = emailAvailability(email)
  // Whether an invitation or a reset link can reach anyone at all, which is what
  // gates the options rather than `emailStatus.available`: development delivers
  // to the console, and that is a working flow for the person using it.
  // Asked each time, as e-mail set up in Settings changes without a restart (story 340).
  const canSendUserLinks = () => Boolean(resolveUserLinkSender(config, email))
  const emailSettings = createEmailSettings(db, config, { port: () => email })
  const viewAs = createViewAs(db, auth, { gate: pluginGate })
  const cliTokens = new CliTokens(db, {
    enabled: config.cliTokens,
    maxDays: config.cliTokenMaxDays,
  })
  const cliTokensApi = createCliTokensApi(db, cliTokens, { gate: pluginGate })
  const schemaTransfer = createSchemaTransfer(db, config, {
    boot: schema,
    afterApply: async (report) => {
      cache.invalidate()
      await afterSync(report)
    },
  })
  const images = new ImageProcessor(mediaStore)
  // Asked at boot, so the first AVIF request does not wait on it.
  void canEncodeAvif()
  // Story 459: the types removed extensions left that the bin no longer holds content of.
  if (servesBackOffice)
    void recordMissedTypes(db, bundlePackages)
      .then(() => sweepExtensionTypes(db, config))
      .catch((error: unknown) =>
        log.warn("Removed extensions' types could not be swept: {error}", { error }),
      )
  const publicMedia = mediaStore.publicUrl?.('media/file')

  /** At most 30 reports a minute from one address. */
  const cspReports = new RateLimiter({ max: 30, windowMs: 60_000 })

  /**
   * A back-office page, with its content security policy (story 313): its
   * inline scripts carry a nonce made for it, and it may reach the site and the
   * host's origin, which it vouches its user to (story 318).
   */
  const backOfficePage = (body: string, reaches: readonly string[] = []): Response => {
    const nonce = newNonce()
    // No extension's code runs in the back office (story 431), so only the host is added.
    const connect = [...(config.host ? [config.host.origin] : []), ...reaches]
    return new Response(body.replaceAll('<script', `<script nonce="${nonce}"`), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': backOfficePolicy({
          nonce,
          connect,
          media: publicMedia ? [publicMedia] : [],
          images: config.commerce?.imageOrigins ?? [],
          frames: [
            config.seo.publicUrl,
            config.applicationUrl,
            ...(deliverySettings.enabled ? previewOrigins(deliverySettings) : []),
          ].filter((url): url is string => typeof url === 'string'),
          reportUri: `${paths.pluginPath}/api/csp-report`,
        }),
      },
    })
  }
  if (publicMedia)
    log.warning(
      'Media files are also served from {where}. Protected files are always sent by this site and never from there, but anyone with a file’s address there can open it: keep protected files in a store nothing public serves.',
      { where: publicMedia.replace(/media\/file$/, '') },
    )
  /**
   * What an open backoffice hears of a change: the event hub drops its cached
   * copy, whatever was queued gets indexed now, and an open preview reloads.
   * Called only once requests are served, by which time the hubs below exist.
   */
  function announce(event: ServerEvent): void {
    events.broadcast('notify', [event])
    if (event.eventSource === 'Umbraco:CMS:Document' && event.eventType !== 'Deleted')
      previewHub.broadcast('refreshed', [event.key])
  }

  const onViewsChange = async (alias: string) => {
    // The snapshot first, and awaited: the hash announced is then the one
    // this write produced rather than the generation it replaced, and the
    // editor's next request renders what they just saved.
    const hash = await snapshots.refresh()
    // Story 452: the next page links the stylesheet with the classes just saved.
    await refreshTailwind()
    void appendCacheInstruction(db, {
      kind: 'components',
      payload: hash ? { alias, hash } : { alias },
      by: schema.nodeId,
    }).catch((error: unknown) => {
      renderLog.error('Could not announce the template {alias}: {error}', { alias, error })
    })
  }
  // Story 682: a change taking someone's rights away hands their open workspaces over.
  const workspaceHandover = createWorkspaceHandover({
    db,
    merge: () => core.operations.merge,
    schema: () => workspaceSchema,
  })
  // Story 767: a change to the site's routes, tried before it is kept.
  const routeTrial: RouteTrial = {
    problems: async (changes) => (await core.tryRoutes(changes)).problems,
    changed: () => onViewsChange(ROUTES_DIR),
  }
  // Story 770: and one to its middleware.
  const middlewareTrial: RouteTrial = {
    problems: async (changes) => (await core.tryMiddleware(changes)).problems,
    changed: () => onViewsChange(MIDDLEWARE_DIR),
  }
  /** The published pages by address, as the routes are matched with them. */
  const publishedPages = async () => {
    const { byRoute } = await cache.snapshot()
    return new Map([...byRoute].map(([url, { key, name }]) => [url, { key, name }]))
  }
  const managementDeps = createDeps({
    handover: () => workspaceHandover,
    involved: (principal) => involved(principal),
    config,
    paths,
    siteSettingsFindings: () => cache.settingsFindings(),
    failedExtensions: () => core.failedExtensions,
    lostLayouts: () => {
      const layouts = siteLayouts(config.componentsDir)
      return core.extensionComponents.layouts().filter((entry) => !layouts.includes(entry.layout))
    },
    routeGroups,
    hiddenByRoutes: async () => {
      const hidden = pagesHidden(siteRoutes.routes, await publishedPages())
      return siteRoutes.routes.flatMap(({ route, owner }) =>
        (hidden.get(route) ?? []).map(({ name, url }) => ({
          route: route.path,
          owner,
          page: name,
          url,
        })),
      )
    },
    routeTrial,
    workspaceRouteTrial: (id) => ({
      problems: async (changes) => {
        const workspace = await new WorkspaceRepository(db).byId(id)
        if (!workspace) throw new Error('There is no such workspace.')
        return (await workspaceRoutes.tryRoutes(workspace, changes)).problems
      },
      // Its next request reads its files again.
      changed: async () => {},
    }),
    middlewareTrial,
    workspaceMiddlewareTrial: (id) => {
      const named = async () => {
        const workspace = await new WorkspaceRepository(db).byId(id)
        if (!workspace) throw new Error('There is no such workspace.')
        return workspace
      }
      return {
        problems: async (changes) =>
          (await workspaceMiddleware.tried(await named(), changes)).problems,
        // Its next request reads its files again; what is off live is followed to its new name now.
        changed: async () => workspaceMiddleware.follow(await named()),
      }
    },
    // An extension's screens show only while it is on: granted, and not turned off (story 309).
    extensions: { ...extensions, list: onExtensions },
    readyExtensions,
    siteManifest: () => siteBackOffice.manifest(),
    db,
    webhooks,
    contentEvents,
    nudgeEvents: () => wake('events'),
    // Asking counts as use, so the session lasts its full length from now.
    sessionEnds: (request) =>
      readCookie(request, names.session) && !request.headers.has('authorization')
        ? new Date(Date.now() + auth.settings.sessionSeconds * 1000)
        : undefined,
    operations: core.operations,
    membersSource,
    cache,
    previewInApp: appPreview,
    // Declared further down, with the preview links.
    previewInWorkspace: {
      enter: (principal) => previewInWorkspace.enter(principal),
      exit: () => previewInWorkspace.exit(),
    },
    // A used link ends with the preview, or the site would go on being one.
    endPreview: async (request) => [
      await scratch.end(request),
      ...(readCookie(request, PREVIEW_LINK_COOKIE)
        ? [previewLinkCookie(null, config.secureCookies)]
        : []),
    ],
    schema,
    mediaFiles,
    email,
    notifier,
    onSearchQueued: () => wake('search'),
    // This node looks again at once; the others are told to. The write has
    // already landed wherever `componentsDir` points, so there is nothing to
    // distribute — only the fact that it happened.
    hasTemplate: (type) => sharedRenderer.templateOf(type) !== undefined,
    onViewsChange,
  })
  watchScheduled(db, {
    told: (ids) => workspacesApi.goLive.tellNow(ids),
    mayAct: (principal, workspace) => workspacesApi.mayAct(principal, workspace),
  })
  // Story 375: a request in a workspace, with the workspace held while it runs.
  const workspaceScope = createWorkspaceScope(db, {
    locked: () => contentLocked(config),
    editedAt: () => config.contentEditedAt ?? null,
    groupsManagedBy: () => config.groups?.managedBy ?? [],
    schema: () => workspaceSchema,
    approves: async (workspace, principal) =>
      (await workspacesApi.looksRound(principal, workspace)) ||
      (await workspacesApi.mayAct(principal, workspace)),
  })
  /**
   * Story 544: a settings request, in the workspace it names; a locked site's are Main's.
   * Story 684: a write in Main is held by a workflow naming settings.
   */
  const settingsScope: SettingsScope = async (request, principal) => {
    if (contentLocked(config)) return undefined
    const scope = await workspaceScope(request, principal as unknown as Principal, {
      operationId: SETTINGS_OPERATION,
    })
    if (scope || request.method === 'GET' || request.method === 'HEAD') return scope
    const gate = await gateFiles(request, principal, [
      { kind: 'settings', key: null, does: 'change' },
    ])
    if (gate instanceof Response) return gate
    return gate ? { main: true, run: (fn) => runGatedAny(gate, fn) } : undefined
  }
  /** Story 392: a designer's request, in the workspace it names, against its `schema/`. */
  const inDesignerPlace = async (
    request: Request,
    principal: Principal,
    operationId: string,
    shared: { schemaDir: string; writable: boolean },
    run: (place: SchemaPlace) => Promise<Response>,
  ): Promise<Response> => {
    const scope = await workspaceScope(request, principal, { operationId })
    if (scope instanceof Response) return scope
    const go = () =>
      inSchemaPlace(
        db,
        { ...shared, siteDir: config.siteDir, componentsDir: config.componentsDir },
        request,
        run,
        principal.id,
      )
    return scope ? scope.run(go) : go()
  }
  const api = createManagementApiRouter({
    deps: managementDeps,
    authenticate,
    nodes: {
      ...nodeLookup,
      async inWorkspace(request, principal, operation) {
        const workspace = await workspaceScope.answeredIn(request, principal, operation)
        return workspace && createNodeLookup(db, workspace.id)
      },
      // Story 665: the same rule the workspace's own operations ask.
      async approvedHere(request, principal, key, act) {
        const named = workspaceHeaderOf(request)
        const workspace =
          named && UUID_PATTERN.test(named)
            ? await new WorkspaceRepository(db).asked(named)
            : undefined
        return workspace ? workflowApproves(db, workspace, principal, key, act) : false
      },
    },
    allowLocalLogin: config.allowLocalLogin,
    audit: createAuditSink(db, itemNames(managementDeps)),
    clientAddress,
    onRewritten: (from, to) => {
      const peer = peers.get(from)
      if (peer) peers.set(to, peer)
    },
    onError: (error) => {
      const answered = busyResponse(error)
      if (answered) apiLog.warn('A write gave up waiting for another: {error}', { error })
      return (
        answered ??
        inTheWayResponse(error) ??
        publishedResponse(error) ??
        lostTextResponse(error) ??
        mayNotWriteResponse(error) ??
        membersSourceResponse(error)
      )
    },
    onNotImplemented: config.development
      ? (operation, request) => notImplemented.record(operation, request)
      : undefined,
    // After the response too: the subscribers are worked out and queued, and sent a minute later.
    onContentChange: (change, principal) => {
      void notifier.raise(change, principal ? { key: principal.id, name: principal.name } : null)
    },
    onServerEvent: announce,
    // Story 375: a request in a workspace, with the workspace held while it runs.
    // Story 395: outside a named one, schema is refused and what is not served is not offered.
    scope: async (request, principal, operation) => {
      if (MANAGEMENT_WRITES[operation.operationId] === 'allowed') noEdit()
      const named = workspaceHeaderOf(request)
      const view = named ? undefined : await servedView(db)
      if (view && isSchemaWrite(operation.operationId, request.method)) return schemaInWorkspace()
      const scope = await workspaceScope(request, principal, operation)
      const ofKind = scope ? undefined : kindOfOperation(operation.operationId, request.method)
      if (ofKind && !mainWritten()) {
        const body = (await request
          .clone()
          .json()
          .catch(() => undefined)) as { name?: unknown } | undefined
        const id = new URL(request.url).pathname.split('/').find((part) => UUID_PATTERN.test(part))
        const gate = await gateKindRequest(
          db,
          requestActorOf(request, principal),
          [
            await redirectItem(db, {
              ...ofKind,
              key: id ?? null,
              ...(typeof body?.name === 'string' && body.name ? { name: body.name } : {}),
            }),
          ],
          {
            on: config.publishWithoutApproval !== false,
            tell: tellOptions,
          },
        )
        if (gate instanceof Response) return gate
        if (gate) return { main: true, run: (fn) => runGatedAny(gate, fn) }
      }
      if (!view || scope instanceof Response) return scope
      const making = request.headers.get(PURPOSE_HEADER)?.trim().toLowerCase() === 'content'
      const filtered = async <T>(answer: T): Promise<T> =>
        answer instanceof Response
          ? ((await withoutUnserved(answer, operation.operationId, view, making)) as T)
          : answer
      if (scope) return { run: async (fn) => filtered(await scope.run(fn)) }
      return request.method === 'GET' ? { run: async (fn) => filtered(await fn()) } : undefined
    },
  })

  // Fixed by the contract and the client's SDK, wherever the editor is mounted.
  const apiPrefix = MANAGEMENT_API_PREFIX

  /**
   * Which committed changes this node's published cache holds (story 174):
   * numbers and times only. `latest` is as of the last poll; `behind` is null
   * until both are known.
   */
  /** Asked as `/health` is, as a poll may be seconds away. */
  const publishedElsewhere = async (): Promise<boolean> => {
    if (poller.holding || schema.compatibilityMode) return false
    return followRaised(db, copyOfState(schema.nodeState), VERSION).catch(() => false)
  }

  const contentFreshness = (catchingUp: boolean) => {
    const served = cache.served()
    const latest = poller.latestCheckpoint
    const checkpoint = served?.checkpoint
    return {
      checkpoint: checkpoint ?? null,
      latest: latest ?? null,
      behind:
        catchingUp ||
        (checkpoint === undefined || latest === undefined ? null : checkpoint < latest),
      builtAt: served?.builtAt.toISOString() ?? null,
    }
  }

  // Story 396: how many workspaces' processes keep failing, across the nodes, for /health.
  const processLog = logger('workspaces')
  const processRows = new WorkspaceProcessRepository(db)
  let failingWorkspaces = 0
  let failingCheckedAt = 0
  let waitingDefinitions = 0
  const refreshFailing = async () => {
    if (Date.now() - failingCheckedAt < 5000) return
    failingCheckedAt = Date.now()
    failingWorkspaces = await processRows
      .failing(PROCESS_FAILURES_REPORTED)
      .catch(() => failingWorkspaces)
    waitingDefinitions = await definitionsWaiting(db)
      .then((waiting) => waiting?.files.length ?? 0)
      .catch(() => waitingDefinitions)
  }
  const processReports: WorkspaceProcessReports = {
    started: (workspace) => {
      void processRows.started(schema.nodeId, workspace.key).catch(() => {})
    },
    stopped: (workspace) => {
      void processRows.stopped(schema.nodeId, workspace.key).catch(() => {})
    },
    failed: (workspace, reason) => {
      processLog.warning('workspace.process.failed {workspace} on node {nodeId}: {reason}', {
        workspace: workspace.key,
        nodeId: schema.nodeId,
        reason,
      })
      failingCheckedAt = 0
      void processRows.failed(schema.nodeId, workspace.key, reason).catch(() => {})
    },
  }

  /**
   * Story 636: the holding pages collected while the database is still as this server knows it,
   * through the server itself; none when a step it cannot follow has run already.
   */
  async function stepAside(announcement: HoldingAnnouncement | undefined) {
    holdingCopy = undefined
    if (!announcement) return { pages: 0, bytes: 0, fallback: 'a step it cannot follow had run' }
    try {
      // The upgrade waits for it, so a page too slow to make gives way to the built-in one.
      const copy = await within(collectCurrentHoldingPages(), HOLDING_PAGE_MS)
      if (!copy) return { pages: 0, bytes: 0, fallback: 'the page took too long to make' }
      holdingCopy = copy
      return { pages: copy.pages.length, bytes: copy.bytes, fallback: copy.fallback }
    } catch (error) {
      log.warning('Could not collect the holding page: {error}', { error })
      return { pages: 0, bytes: 0, fallback: 'the page could not be collected' }
    }
  }

  async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), ms)
    })
    return Promise.race([work, late]).finally(() => clearTimeout(timer))
  }

  async function collectCurrentHoldingPages(): Promise<HoldingCopy> {
    const { effective } = await seo.settings()
    const { domains } = await sharedCache.snapshot()
    return collectHoldingPages({
      rules: effective.holdingPage,
      domains: domains.map((d) => ({ domainName: d.domainName, isoCode: d.isoCode ?? '' })),
      urlOf: async (rule) => {
        const urls = await sharedCache.urls(rule.document)
        const chosen = rule.culture
          ? urls.find((u) => u.culture?.toLowerCase() === rule.culture?.toLowerCase())
          : undefined
        return (chosen ?? urls[0])?.url
      },
      fetch: (request) => fetch(request),
      defaultHost: new URL(config.applicationUrl).host,
    })
  }

  /** Story 1066: `published` says another server published definitions this one hasn't taken up. */
  const health = (published = false) => {
    const { definitions } = cache.served() ?? {}
    const { version, revision } = schema.nodeState
    const catchingUp =
      published || (definitions !== undefined && definitions !== `${version}+${revision}`)
    const paused = poller.paused
    const readOnly = schema.compatibilityMode || poller.behind || paused !== undefined
    // A `web` node behind the database still answers its readers correctly,
    // as-of its own state, until a contract removes something it reads. Draining
    // it any earlier would drain every renderer the moment an upgrade cuts over —
    // before a single new node can boot — and readers would see the gap. A node
    // that serves the editor drains as soon as it is behind, so editors land on
    // a node that can save. A pause drains nothing: it is for editors to see.
    const serving =
      !schema.compatibilityMode &&
      !poller.holding &&
      (config.role === 'web' ? !poller.readsUnsafe : !poller.behind)
    return {
      // A frozen views snapshot deliberately does not make this false. Draining
      // every node because they are all serving a slightly old template would
      // turn a stale view into an outage; the `views` block below is what says
      // so, and restarting the node clears it.
      ok: serving,
      readOnly,
      // Story 1109: it takes no writes until it is restarted.
      ...restartField(schema.compatibilityMode || poller.restart),
      holding: poller.holding,
      paused: paused ?? null,
      version: schema.nodeState.version,
      revision: schema.nodeState.revision,
      nodeId: schema.nodeId,
      role: config.role,
      catchingUp,
      content: contentFreshness(catchingUp),
      components: snapshots.status(),
      // Where jobs run, and on a node that leaves them to a worker whether one
      // is running them; reported, never drained on (story 223).
      ...(config.role === 'web' ? {} : { jobs: core.workerWatch.status() }),
      // Reported, never drained on: one workspace failing is its owner's to fix.
      workspaces: { failing: failingWorkspaces },
      // Reported, never drained on: it serves what the database has (story 1097).
      definitions: { waiting: waitingDefinitions },
      // Story 461: reported, never drained on: a site whose members another holds runs
      // on its own otherwise, and draining it would make that site's outage this one's.
      ...(membersSource ? { members: membersSource.health() } : {}),
      // Story 699: reported, never drained on: it still serves, and another node would take its load.
      ...core.memory?.health(),
    }
  }

  const events = createServerEventHub()
  const previewHub = createServerEventHub({ name: 'PreviewHub' })
  // Jobs are writes on a timer, claimed so each runs once, and started where
  // this node runs them: an owner unless told to leave them to a worker.
  await core.startJobs()
  log.info('Crombolo {version} started on node {nodeId} as {role}', {
    version: VERSION,
    nodeId: schema.nodeId,
    role: config.role,
  })
  // App_Plugins is gone (`docs/bundles.md`). Saying so beats a site whose
  // extensions silently stopped loading after an upgrade; remove at 1.0.
  warnAboutAppPlugins(config.siteDir, log)
  // Named, never shown: the value is the one thing this must not print.
  if (config.setupCode && (await setup.pending()) === false)
    log.warning('CROMBOLO_SETUP_CODE is still set, but the site is set up. Remove the setting.')
  noticeAboutEmail(emailStatus, logger('email'), { development: config.development })
  if (!config.development && config.cliAccess === 'open')
    log.warning(
      'CROMBOLO_CLI_ACCESS is open: commands run on this site without anyone signing in, and the audit log cannot say who ran them.',
    )
  const hubPath = SERVER_EVENT_HUB_PATH
  const previewHubPath = PREVIEW_HUB_PATH

  // Imported only when configured: an unconfigured site has no git route and no
  // credentials anywhere near it.
  const auditPath = `${paths.pluginPath}/api/audit`
  const jobsPath = `${paths.pluginPath}/api/jobs`
  const mediaJobsPath = `${paths.pluginPath}/api/media-jobs`
  /** What an open back office hears when a media change is queued (story 246); its key is the job's id. */
  const MEDIA_JOB_QUEUED_EVENT = { eventSource: 'Crombolo:MediaJob', eventType: 'Queued' } as const
  const hostTokenPath = `${paths.pluginPath}/api/host-token`
  const contentQueryPath = `${paths.pluginPath}/api/content-query`
  const viewAsPath = `${paths.pluginPath}/api/view-as`
  const cliTokensPath = `${paths.pluginPath}/api/cli-tokens`
  // Story 433: the API users other systems and the site's code sign in as.
  const serviceAccountsPath = `${paths.pluginPath}/api/service-accounts`
  const serviceAccountsApi = createServiceAccountsApi({
    db,
    uses: () => serviceAccountUses(config),
    gate: pluginGate,
  })
  const usersManagedPath = `${paths.pluginPath}/api/users-managed`
  const memberManagerApi = createMemberManagerApi(db, { gate: pluginGate })
  const membersSourceApi = createMembersSourceApi(
    db,
    membersSource,
    () => managementDeps.memberGroups,
  )
  const membersSourcePath = `${paths.pluginPath}/api/members-source`
  const memberGroupRules = new RegExp(`^${paths.pluginPath}/api/member-groups/([^/]+)/rules$`)
  // Story 409: editing paused and resumed by a request, for the back office's banner too.
  const maintenancePath = `${paths.pluginPath}/api/maintenance`
  const siteSearchPath = `${paths.pluginPath}/api/site-search`
  const siteSearchesPath = `${paths.pluginPath}/api/${SITE_SEARCHES}`
  const analyticsPath = `${paths.pluginPath}/api/${ANALYTICS}`
  const synonymsPath = `${paths.pluginPath}/api/${SYNONYMS}`
  const languagesPath = `${paths.pluginPath}/api/languages`
  const maintenanceApi = createMaintenanceApi({
    db,
    mayReadAll: (principal) => hasSection(principal, 'settings'),
    mayPause: (principal) => mayApplyChanges(principal, config.applyChangesBy, may),
    memory: async () => worstMemoryState(await memoryStandings(db)),
    gate: pluginGate,
  })
  // Story 404: a user's external logins, linked by the directory that manages users.
  const userLoginsPath = `${paths.pluginPath}/api/users/`
  const userLogins = createUserLogins({
    db,
    providers: () => config.backofficeIdentityProviders.map((p) => p.oidc.id),
    managedBy: () => config.users?.managedBy ?? [],
    gate: pluginGate,
  })
  const workspacesPath = `${paths.pluginPath}/api/workspaces`
  const changesPath = `${paths.pluginPath}/api/changes`
  const publicUploadRoots = [
    `${paths.pluginPath}/api`,
    `${REMOTE_API_PATH}/environments/${config.remote.environment}`,
  ]
  const ownApis = [`${paths.pluginPath}/api/`, `${REMOTE_API_PATH}/`, MANAGEMENT_API_PREFIX]
  const environmentValuesPath = `${paths.pluginPath}/api/environment-values`
  // Story 687: what the configuration says of workflows wins over the toggle, on every node.
  await fixWorkflowsSwitch(db, config.workflows)
  // Story 376: a workspace's copy of the schema files.
  const workspaceSchema = createWorkspaceSchema(db, config, {
    nodeId: core.schema.nodeId,
    nodeState: core.schema.nodeState,
    takeViews: () => snapshots.refresh(),
    publicChanged: () => publicFiles.changed(),
    settingsPublished: () => seo.changed(),
  })
  // Story 493: the list of the site's files, brought to the disk as it is. A server on
  // older files than the database, or one that leaves the sync to a deploy step, records nothing.
  // Story 685: either way, an import's run waits no longer for the code it brought.
  if (!core.schema.compatibilityMode && !core.schema.followed) {
    if (config.syncSchemaAtBoot || !existsSync(config.schemaDir))
      await reconcileSiteFiles(db, workspaceSchema, { by: core.schema.nodeId, start: true })
    else await clearPendingRun(db)
  }
  // Story 378: a workspace that changed its views renders in a process of its own.
  // A database in memory cannot be opened from another process: it renders here then.
  const sharedDatabase = config.dialect === 'postgres' || config.sqliteFile !== ':memory:'
  const workspaceProcesses = sharedDatabase
    ? createWorkspaceProcesses({
        dialect: config.dialect,
        sqliteFile: config.sqliteFile,
        nodeState: core.schema.nodeState,
        nodeId: core.schema.nodeId,
        componentsCacheDir: config.componentsCacheDir,
        componentsDir: config.componentsDir,
        schemaDir: config.schemaDir,
        backOfficePath: config.backOfficePath,
        componentMiddleware: config.componentMiddleware,
        environment: config.environment,
        stylesheet: pageStylesheet,
        limit: config.workspaceProcesses,
        idleMs: config.workspaceProcessIdleMinutes * 60_000,
        memoryMb: config.workspaceProcessMemoryMb,
        renderMs: config.workspaceRenderSeconds * 1000,
        siteRule: config.interceptIn !== undefined,
        logLevel: config.logLevel,
        development: config.development,
        viteIslands: viteIslandsAddress(config),
        services: {
          queries: queryNames(config.queries),
          ...(core.commerceCache
            ? {
                shop: {
                  markets: config.commerceMarkets,
                  cookie: {
                    name: cartCookieName(config.secureCookies),
                    secure: config.secureCookies,
                  },
                },
              }
            : {}),
        },
        shop: core.commerceCache,
        extensionFields: core.extensionFields,
        reports: processReports,
      })
    : undefined
  if (workspaceProcesses) await processRows.nodeStarted(schema.nodeId).catch(() => {})
  /** Story 854: whether a request in the Inbox is this person's to read. */
  const involved = async (principal: Principal): Promise<boolean> =>
    workspacesApi.requests.involves(principal)
  const workspacesApi = createWorkspacesApi(db, {
    gate: pluginGate,
    maxUploadBytes: () => config.remote.maxUploadBytes,
    codeFromHost: () => config.codeFromHost === true,
    personal,
    previewGone: async (request) => {
      const place = await previewPlaceOf(request)
      if (!place || !('gone' in place)) return undefined
      return readPreviewWorkspace(
        previewSecret,
        readCookie(request, PREVIEW_WORKSPACE_COOKIE) ?? '',
      )?.workspace
    },
    // Story 460: the groups a rule may name, for the merge view to say which it lacks.
    memberGroups: async () => (await memberGroupsNamed()).map((g) => g.name),
    membersHeldAt: () => membersSource?.source,
    // Story 458: a staged workspace sent back to where its changes were made.
    changes: () => changeTransfer,
    linked: () => linkedWorkspaces,
    mayPull: (principal) => may(principal, RemotePermissions.Pull),
    mayApplyChanges: (principal) => mayApplyChanges(principal, config.applyChangesBy, may),
    locked: () => contentLocked(config),
    editedAt: () => config.contentEditedAt ?? null,
    checks: () => workspaceChecks,
    merge: () => core.operations.merge,
    comments: () => core.operations.comments,
    // Story 664: a workspace sent for approval goes through the same engine as a page.
    approvals: () => core.operations.approvals,
    // Story 672: an administrator's publish without approval, and the approvers told.
    withoutApproval: () => config.publishWithoutApproval,
    tell: (told) => tellApprovers(db, { email, backOfficeUrl: backOfficeUrl(config) }, told),
    // Story 787: whoever sent and held a workspace told it is approved.
    tellReady: (ready) => tellReady(db, { email, backOfficeUrl: backOfficeUrl(config) }, ready),
    askerEmail: () => ({ email, backOfficeUrl: backOfficeUrl(config) }),
    tellGoLive: (told) => tellGoLive(db, { email, backOfficeUrl: backOfficeUrl(config) }, told),
    recoverPublishes: async () => {
      try {
        await core.journal.finishAll()
        await recoverPublishes(db, config, schema.nodeId)
      } finally {
        await finishPuttingLive(db, mediaStore)
      }
    },
    nudgeEvents: () => wake('events'),
    // Story 695: an import's rights stand in for the sender of its locked workspace.
    mayStage: (principal, workspace, publishesOwn) =>
      importRights(principal, workspace, publishesOwn),
    // Story 785: the publishing request's page operations, in Main or a workspace.
    documents: (workspace, toAsk) =>
      workspace ? core.operations.documentsIn(workspace, toAsk) : core.operations.documents,
    elements: (workspace) => core.operations.elementsIn(workspace),
    nodeState: core.schema.nodeState,
    schema: () => workspaceSchema,
    // From the workspace's own site: its published pages, with its views (stories 377, 379).
    render: async (workspace, path, mayRead) => {
      const site = await workspaceSites.siteFor(workspace)
      const result = await site.renderer.render(path, undefined, {
        site: siteServicesFor(undefined),
      })
      const views = site.views
      // Story 662: held to the page the renderer found, not to a second reading of the path.
      const content = 'content' in result ? result.content : undefined
      if (mayRead && content && !(await mayRead(content.key))) return { status: 'hidden' }
      if (result.status === 'ok') return { status: 'ok', html: result.html, views }
      if (result.status === 'error')
        return {
          status: result.error instanceof PreviewsPausedError ? 'paused' : 'error',
          error: result.error.message,
          views,
        }
      // Story 418: whether a page with no template is meant to have none.
      if (result.status === 'noTemplate') return { status: 'noTemplate', templates: false, views }
      return { status: result.status, views }
    },
    // Story 416: the page at a path, to hold a reader not in the workspace to their access.
    pageAt: async (workspace, path) => {
      const site = await workspaceSites.siteFor(workspace)
      return (await site.cache.byRoute(new URL(path, 'http://site').pathname))?.key
    },
    // Story 733: signed in as one of them, or holding a link or an e-mail of theirs, no longer.
    shop: core.commerce !== null,
    onScratchCleared: (workspace, visits) => dropUnlistedScratch(db, workspace, visits),
    onClosed: (key) => {
      workspaceProcesses?.stop(key)
      // Story 726: what testers' visits kept in it goes with it.
      void scratch.endWorkspace(key).catch(() => {})
      workspaceSites.forget(key)
      workspaceRoutes.forget(key)
      workspaceMiddleware.forget(key)
      void workspaceChecks.closed(key).catch((error: unknown) =>
        logger('workspaces').warn('A closed workspace kept its errors: {error}', {
          error: String(error),
        }),
      )
    },
    // Story 390: a discarded workspace's files go, those nothing else names, after it.
    onDiscardedFiles: (urls) => {
      void removeUnnamedFiles(urls).catch((error: unknown) =>
        logger('media').warn('A discarded workspace left files: {error}', { error: String(error) }),
      )
    },
    open: (workspace, principal, path, request, asAdministrator) =>
      workspaceOpenUrl(workspace, principal, path, request, asAdministrator),
    links: () => workspaceLinks,
    shared: () => sharedRoutes,
  })
  // Story 788: on every node with a back office, a worker having neither its files nor its
  // workspaces; each scheduled one is claimed, so one node publishes it.
  let goingLive: Promise<unknown> = Promise.resolve()
  /** Story 927: left to the newer server where this one is behind it, even before its poll says so. */
  const goLive = async (now?: Date): Promise<GoLiveRun> =>
    compareStates(schema.nodeState, await currentSchemaState(db)) < 0
      ? { published: [], trying: [], failed: [], checked: [] }
      : workspacesApi.goLive.run(now)
  const publishScheduled = tracedJob('scheduled-workspaces', async () => {
    if (schema.compatibilityMode) return
    if (poller.behind || poller.holding || poller.paused) return
    await goLive()
  })
  /** Story 952: imports and reverts another server, or a command, was stopped in. */
  const finishCutShort = async () => {
    if (schema.compatibilityMode || poller.behind || poller.holding || poller.paused) return
    try {
      await core.journal.finishAll()
      const done = [...(await finishImports(db, config)), ...(await finishReverts(db, config))]
      if (done.length > 0) core.cache.invalidate()
    } catch (error) {
      logger('transfer').error('What was cut short could not be finished: {error}', {
        error: String(error),
      })
    }
  }
  /** Story 1220: one at a time, and nothing else waits for it: an install takes minutes. */
  let installing: Promise<unknown> | undefined
  const installWaiting = () => {
    if (schema.compatibilityMode || poller.behind || poller.holding || poller.paused) return
    installing ??= core
      .installPackages()
      .catch((error: unknown) =>
        logger('packages').error('The packages could not be looked at: {error}', {
          error: String(error),
        }),
      )
      .finally(() => {
        installing = undefined
      })
  }
  /** Story 1221: the bytes of public files nothing names any more, looked for once an hour. */
  let bytesLetGo = 0
  const letPublicBytesGo = async () => {
    if (schema.compatibilityMode || poller.behind || poller.holding || poller.paused) return
    if (Date.now() - bytesLetGo < 60 * 60_000) return
    bytesLetGo = Date.now()
    await (await workspaceSchema.publicBytes()).letGo()
  }
  const goLiveTimer =
    (config.role === 'all' || config.role === 'api') && !serverOptions.besideSite
      ? setInterval(() => {
          goingLive = publishScheduled().catch((error: unknown) =>
            logger('go-live').error('The scheduled workspaces could not be looked at', { error }),
          )
          void finishCutShort().then(installWaiting)
          void letPublicBytesGo().catch((error: unknown) =>
            logger('publish').warning('Public files’ bytes could not be looked at: {error}', {
              error: String(error),
            }),
          )
        }, 60_000)
      : undefined
  // Story 727: what a rule for where to intercept is told of a workspace, read only when one asks.
  core.interception.readFacts(async (place) => {
    if (place.workspace === undefined) return {}
    const workspaces = new WorkspaceRepository(db)
    const workspace = place.workspaceKey
      ? await workspaces.byKey(place.workspaceKey)
      : (await workspaces.all()).find(
          (one) => one.state === 'open' && !one.changeOnly && one.name === place.workspace,
        )
    if (!workspace) throw new Error(`there is no open workspace "${place.workspace}"`)
    const coverage = await workspacesApi.requests.coverage(workspace)
    const workflows = new Set(coverage?.workflows.map(({ workflow }) => workflow.alias) ?? [])
    return { workspaceKey: workspace.key, workflows: [...workflows] }
  })
  // Story 386: a workspace's diff, conflicts and checks, for the command line.
  /**
   * A page as a check renders it (story 418): a page only members may see, as a member of
   * the groups it allows would; a page with no template, saying whether its type allows any.
   * In a workspace, who may see it is as the workspace has it (story 464).
   */
  async function renderForCheck(
    renderer: Pick<Renderer, 'render'>,
    path: string,
    workspace?: { id: number },
    mayRead?: (key: string) => Promise<boolean>,
  ): Promise<WorkspaceRendered> {
    let result = await renderer.render(path, undefined, { site: siteServicesFor(undefined) })
    const content = 'content' in result ? result.content : undefined
    // Story 662: held to the page the renderer found, not to a second reading of the path.
    if (mayRead && content && !(await mayRead(content.key))) return { status: 'hidden' }
    const entry = content
      ? await new PublicAccessRepository(db).entryFor(content.key, workspace?.id)
      : undefined
    if (entry) {
      const member = {
        key: '00000000-0000-0000-0000-000000000418',
        name: 'A member',
        username: entry.memberUserNames[0] ?? 'member',
        email: '',
        roles: [...entry.memberGroupNames],
      }
      result = await renderer.render(path, undefined, { member, site: siteServicesFor(member) })
    }
    if (result.status === 'ok') return { status: 'ok', html: result.html }
    if (result.status === 'error')
      return {
        status: result.error instanceof PreviewsPausedError ? 'paused' : 'error',
        error: result.error.message,
      }
    if (result.status === 'noTemplate') return { status: 'noTemplate', templates: false }
    return { status: result.status }
  }

  const workspaceChecks = createWorkspaceChecks({
    db,
    nodeId: schema.nodeId,
    merge: () => core.operations.merge,
    schema: () => workspaceSchema,
    async render(workspace, path) {
      const site = await workspaceSites.siteFor(workspace)
      return renderForCheck(site.renderer, path, workspace)
    },
    async urlOf(workspace, key) {
      const site = await workspaceSites.siteFor(workspace)
      return (await site.cache.byKey(key))?.url
    },
  })
  // Story 383: a change moved from one site to another, staged and applied as a workspace.
  const changeTransfer = createChangeTransfer({
    db,
    repository: { nodeState: core.schema.nodeState, nodeId: core.schema.nodeId },
    siteName: () => config.siteName,
    media: mediaFiles,
    schema: () => workspaceSchema,
    merge: () => core.operations.merge,
    groupsManaged: () => groupsManaged(config),
    codeFromHost: () => config.codeFromHost === true,
    codeLeftOut: () => codeLeftOut(db, config),
    locked: () => contentLocked(config),
    memberGroups: async () => (await memberGroupsNamed()).map((g) => g.name),
    membersHeldAt: () => membersSource?.source,
    installed: () => installedExtensions(config.siteDir),
    maxUploadBytes: config.remote.maxUploadBytes,
    // Story 695: a change applied as it came that a workflow covers here is sent for approval.
    sendStaged: async (workspace, principal, publishes = false) => {
      const staged = workspace.stagedChanges ?? []
      // Stories 598, 676: on a locked site, what a workflow let through where it was made.
      if (contentLocked(config) && staged.length > 0 && staged.every((c) => c.covered))
        return undefined
      const coverage = await workspacesApi.requests.coverage(workspace)
      // On a locked site applying it is the publish; on any other it waits, unless that was asked.
      if (coverage.workflows.length === 0 && (publishes || contentLocked(config))) return undefined
      return importStaging.sendOrLeave(
        principal,
        workspace,
        importNote(staged[0]?.name ?? workspace.name),
      )
    },
    covers: async (keys, action) => {
      const out = new Map<string, string>()
      const workflows = await readWorkflows(db)
      if (workflows.length === 0) return out
      for (const key of keys) {
        const by = await coveredInMain(db, [{ key, does: action }], workflows)
        if (by) out.set(key, by.workflow)
      }
      return out
    },
  })
  // Story 730: a workspace linked to its copy on another site.
  const linkedWorkspaces = createLinkedWorkspaces({
    db,
    closedTo,
    repository: { nodeState: core.schema.nodeState, nodeId: core.schema.nodeId },
    changes: () => changeTransfer,
    media: mediaFiles,
    schema: () => workspaceSchema,
  })
  /** Whether an import may carry code: in a site's own folder, whoever its commands are open to writes it already. */
  const mayBringCode = (principal: Principal) =>
    (serverOptions.besideSite === true && config.cliAccess === 'open') ||
    may(principal, RemotePermissions.InstallCode)
  /** Story 1120: whether a CI job's rule lets it deploy, and so publish the change its deploy makes. */
  const mayDeploy = (principal: Principal) =>
    principal.ci !== undefined &&
    [
      RemotePermissions.Push,
      ...(config.remote.protected ? [RemotePermissions.PushProtected] : []),
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
    ].every((right) => may(principal, right))
  /** Story 695: why this person may not send or merge an import's locked workspace, if not. */
  const importRights = async (principal: Principal, workspace: Workspace, publishesOwn = false) => {
    if (
      !mayApplyChanges(principal, config.applyChangesBy, may) &&
      !(publishesOwn && mayDeploy(principal))
    )
      return 'This needs "Apply changes from another copy of the site".'
    const code = (await new WorkspaceFileRepository(db).changes(workspace.id)).some(
      (change) => change.path.startsWith('components/') || change.path.startsWith('site/'),
    )
    if (code && !mayBringCode(principal))
      return 'It carries code, which needs "Install code on this site".'
    return undefined
  }
  // Story 695: an import carrying what a workflow covers, staged whole and sent for approval.
  const importStaging = createImportStaging({
    db,
    config,
    transfer: () => changeTransfer,
    requests: () => workspacesApi.requests,
    mayInstallCode: mayBringCode,
    findings: async (workspace) =>
      ((await core.operations.merge?.preview(workspace))?.findings ?? []).map((f) => f.id),
    losses: async (workspace) =>
      ((await core.operations.merge?.losses?.(workspace)) ?? []).map((loss) => loss.id),
  })
  /** Story 695: an import's stager, as this person and with what they asked of its workspace. */
  const stagerFor =
    (principal: Principal, asked: ImportAsked = {}) =>
    (input: ImportToStage) =>
      importStaging.stage(principal, { ...input, ...asked })
  // Story 394: the remote's change routes, on the Management API for a bearer token.
  const CODED = new Set(['files-missing', 'change-format-newer', 'too-large'])
  const managementChanges = createChangeRoutes({
    db,
    config,
    changes: () => changeTransfer,
    linked: () => linkedWorkspaces,
    closedTo,
    closedInChange: closedOfChange,
    problem: (status, body) =>
      Response.json(
        {
          message: body.title,
          ...(body.detail ? { detail: body.detail } : {}),
          ...(body.items ? { refusals: body.items } : {}),
          // Story 860: one to try again says which it is.
          ...(status === 503 || CODED.has(body.code) ? { code: body.code } : {}),
        },
        { status },
      ),
    atLeast: () => true,
    notAtLevel: () => new Response(null, { status: 403 }),
    may: (principal, verb) =>
      verb === RemotePermissions.ApplyChanges
        ? mayApplyChanges(principal, config.applyChangesBy, may)
        : may(principal, verb),
    receive: (request, path) => streamBody(request, path, config.remote.maxUploadBytes),
  })
  /** The remote's route a Management API change request is, if it is one. */
  const managementChange = (pathname: string, method: string): string | undefined => {
    if (pathname === changesPath) return method === 'PUT' ? 'changes' : undefined
    const file = /^\/files\/(lacking|[0-9a-f]{64})$/.exec(pathname.slice(changesPath.length))
    if (file && pathname.startsWith(`${changesPath}/`))
      return (file[1] === 'lacking' ? method === 'POST' : ['GET', 'HEAD', 'PUT'].includes(method))
        ? `changes/files/${file[1]}`
        : undefined
    // Story 399: a site bundle staged as a change.
    if (pathname === `${changesPath}/from-site`)
      return method === 'PUT' ? 'changes/from-site' : undefined
    const bundle = /^\/([0-9a-f-]{36})\/bundle$/i.exec(pathname.slice(changesPath.length))
    if (pathname.startsWith(`${changesPath}/`) && bundle && method === 'GET')
      return `changes/${bundle[1]}/bundle`
    const open = /^\/([0-9a-f-]{36})\/change$/i.exec(pathname.slice(workspacesPath.length))
    if (pathname.startsWith(`${workspacesPath}/`) && open && method === 'GET')
      return `workspaces/${open[1]}/change`
    return undefined
  }
  // Story 395: the served copy's changes, reported by a host, and its notices for people.
  const noticesPath = `${paths.pluginPath}/api/notices`
  const servedApi = createServedApi(db, {
    mayApply: async (principal) => mayApplyChanges(principal, config.applyChangesBy, may),
    gate: pluginGate,
  })
  /** A token the caller set in `Authorization`, never the back office's cookie. */
  const carriesBearer = (request: Request) => {
    const header = request.headers.get('authorization')
    const bearer = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
    return bearer !== ''
  }

  // Story 379: each workspace's site, kept on this node while it is looked at.
  const workspaceSites = createWorkspaceSites({
    db,
    environment: config.environment,
    nodeState: core.schema.nodeState,
    cacheOptions,
    processes: workspaceProcesses,
    componentsCacheDir: config.componentsCacheDir,
    componentsDir: config.componentsDir,
    schemaDir: config.schemaDir,
    backOfficePath: config.backOfficePath,
    componentMiddleware: config.componentMiddleware,
    snapshots,
    extensionFields: core.extensionFields,
    renderTimeoutMs: config.renderTimeoutMs,
    stylesheet: pageStylesheet,
    development: config.development,
    viteIslands: viteIslandsAddress(config),
    limit: config.workspaceSites,
    idleMs: config.workspaceSiteIdleMinutes * 60_000,
  })
  const workspaceMiddleware = createWorkspaceMiddleware({
    db,
    chain: config.middleware,
    site: core.siteMiddleware,
    sites: workspaceSites,
    processes: workspaceProcesses,
    follow: (workspace) => workspaceSchema.follow(workspace),
  })
  const workspaceRoutes = createWorkspaceRoutes({
    sites: workspaceSites,
    processes: workspaceProcesses,
    live: () => siteRoutes.routes,
    follow: (workspace) => workspaceSchema.follow(workspace),
    backOfficePath: config.backOfficePath,
  })
  core.memory?.addPreviews(workspaceProcesses, () => {
    workspaceSites.drop()
    rememberedPages.clear()
    drafts = undefined
  })
  // Story 387: a property's value per environment.
  const environmentValuesApi = createEnvironmentValuesApi(db, {
    environment: () => config.environment,
    repository: { nodeState: core.schema.nodeState, nodeId: core.schema.nodeId },
    documents: () => inWorkspaces(core.operations.documents, core.operations.documentsIn),
    workspace: () => currentWorkspace(),
    async mayOpen(principal, key) {
      const nodes = createNodeLookup(db, currentWorkspace()?.id)
      const found = (await nodes.documents([key])).get(key)
      return !!found && mayChangeAt(principal, 'document', found.chain, ['read'], found.trashed)
    },
    readOnly: () => config.environmentValuesReadOnly || contentLocked(config),
    editedAt: () => (contentLocked(config) ? (config.contentEditedAt ?? null) : null),
    gate: pluginGate,
  })
  // Story 381: every change to the site, and its revert.
  // Story 406: Main's own pages and views, checked since a change.
  const sharedCheck = createSharedCheck({
    db,
    async upToDate() {
      await poller.poll()
      await snapshots.refresh()
    },
    async render(path) {
      return renderForCheck(sharedRenderer, path)
    },
    async page(key) {
      const found = await sharedCache.byKey(key)
      return found?.url ? { url: found.url, name: found.name } : undefined
    },
    async problems() {
      if (!existsSync(config.componentsDir)) return []
      const report = await checkComponents({
        componentsDir: config.componentsDir,
        siteDir: config.siteDir,
        types: false,
      })
      return report.problems.map((p) => `${p.file}: ${p.message}`)
    },
  })
  const waitingChanges = createWaitingChanges(db, {
    looksRound: workspacesApi.looksRound,
    seesAll: workspacesApi.seesAll,
    mayAct: workspacesApi.mayAct,
    passedOver: workspacesApi.passedOver,
  })
  const changesApi = createChangesApi(db, {
    codeNotTaken: (code) => codeNotTaken(db, code, config),
    packagesSaid: () => core.packagesSaid(),
    personal,
    waiting: () => waitingChanges,
    schema: () => workspaceSchema,
    nodeState: core.schema.nodeState,
    onReverted: () => {
      core.cache.invalidate()
      seo.changed()
    },
    check: () => sharedCheck,
    locked: () => contentLocked(config),
    gate: pluginGate,
    media: deletedMedia(db, mediaFiles, config.deletedMediaDays),
    recover: async () => {
      await core.journal.finishAll()
      await recoverPublishes(db, config, schema.nodeId)
    },
    follow: async (name, work) =>
      (await core.operations.merge.follow?.(name, work)) ?? (await work().then(() => true)),
  })
  const previewLinkPath = `${paths.pluginPath}/api/preview-link`
  const selfAudited = [
    `${paths.pluginPath}/api/email/`,
    `${paths.pluginPath}/api/schema-transfer/`,
    viewAsPath,
    cliTokensPath,
    serviceAccountsPath,
    workspacesPath,
    changesPath,
    `${paths.pluginPath}/api/middleware/switch`,
    // Story 785: each write the publishing request makes records its own, as the buttons' do.
    `${paths.pluginPath}/api/publishing/`,
  ]
  const bundleInstallPaths = new Set(
    ['install', 'uninstall', 'disable', 'enable', 'grant', 'settings'].flatMap((action) => [
      `${paths.pluginPath}/api/extensions/${action}`,
      `${paths.pluginPath}/api/bundles/${action}`,
    ]),
  )
  /** Per node: ten a minute for each person, three hundred in all. */
  const hostTokens = new AttemptLimiter({ max: 10, maxAll: 300, windowMs: 60_000 })
  const auditHost = createAuditHost(db, config.auditRetentionDays)

  const gitPath = `${paths.pluginPath}/api/git`
  const git =
    config.git && servesBackOffice
      ? await import('./git-routes.ts').then((module) =>
          module.createGitHost({
            config: config.git as NonNullable<typeof config.git>,
            schemaDir: config.schemaDir,
            siteName: config.siteName,
            gate: pluginGate,
          }),
        )
      : undefined
  if (git) {
    log.info('Source control enabled: {provider} on {branch}', {
      provider: config.git?.provider.description,
      branch: config.git?.provider.branch,
    })
  }

  /**
   * Answers on the back office's API paths as on Umbraco's (`contractPathFor`):
   * a request on the new paths is routed as the contract names it, and an
   * address it is answered with points back at the new paths.
   */
  core.setBundleDispatch((request) => fetch(request))

  /** Story 772: what its code gives `after()` waits for the answer that leaves here. */
  function fetch(request: Request): Promise<Response> {
    return afters.answering(request, () => waitedFor(request))
  }

  const pluginApi = `${paths.pluginPath}/api`
  const remoteApi = `${REMOTE_API_PATH}/environments/${config.remote.environment}`

  /** Story 1257: a change made, published or undone is answered as a job where that is asked for. */
  function waitedFor(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    const base = [pluginApi, remoteApi].find((one) => pathname.startsWith(`${one}/`))
    if (!servesBackOffice || !base || poller.holding || actingPrincipalOf(request))
      return answerRequest(request)
    const path = pathname.slice(base.length + 1)
    if (path === 'changes/jobs' || path.startsWith('changes/jobs/'))
      return onlyLooking(
        db,
        () => answerRequest(request),
        (error) => log.error('What a look at a job leaves was not written: {error}', { error }),
      )
    const person = () => (base === remoteApi ? remote.personOf(request) : authenticate(request))
    return changeJobs.asked(request, { path, base, person }, answerRequest)
  }

  /** Story 1028: asked of a request with the lock had that it writes types, files or content under. */
  async function mayWriteNow(): Promise<void> {
    await assertNodeMayWrite(db, schema.nodeState, { lock: false })
  }

  async function answerRequest(request: Request): Promise<Response> {
    // Story 636: standing aside for an upgrade, it reads nothing from the database.
    if (poller.holding && new URL(request.url).pathname !== '/health')
      return holdingResponse(holdingCopy, request)
    // A request dispatched from inside another (an extension's call) shares its audit context.
    if (currentAuditContext()) return traced(request)
    // Story 400: the Main files a request writes are checked against open workspaces as it ends.
    // Story 789: and held to what is scheduled, whoever turns out to ask.
    const after: Array<() => void> = []
    const writer = { goesAhead: goesAheadOf(request), since: new Date(), after }
    try {
      return await asMainWriter(writer, () =>
        withAuditContext(() =>
          withConflictWatch(core.operations.conflicts, db, () =>
            request.method === 'GET' || request.method === 'HEAD'
              ? traced(request)
              : namingWorkspaces(() => asEdit(mayWriteNow, () => traced(request))),
          ),
        ),
      )
    } finally {
      for (const work of after) work()
    }
  }

  async function traced(request: Request): Promise<Response> {
    // Story 262: every request a span, continuing a trace only from a trusted proxy.
    const pathname = new URL(request.url).pathname
    const route = routeOf(pathname, paths.backOfficePath)
    const method = request.method
    const started = performance.now()
    const parent = requestContext(
      request,
      isTrustedProxy(peers.get(request), config.trustedProxies),
    )
    return inSpan(
      `${method} ${route}`,
      {
        'http.request.method': method,
        'http.route': route,
        'url.path': pathname,
        'crombolo.node.role': config.role,
      },
      async (span) => {
        // Story 559: a content lock it holds is bounded, and a wait it gives up answers busy.
        const noted = { addressesKept: false, others: false }
        const answered = await inRequest(`${method} ${route}`, () =>
          notingChanges(noted, () => inWorkspaceSite(request, () => answer(request))),
        ).catch((error: unknown) => {
          const inTheWay =
            inTheWayResponse(error) ??
            publishedResponse(error) ??
            definitionsRefusedResponse(error) ??
            lostTextResponse(error) ??
            mayNotWriteResponse(error)
          if (inTheWay) return inTheWay
          if (error instanceof StagingUnavailable)
            return Response.json(
              { code: error.code, message: error.message, ...restartField(error.restart) },
              { status: error.status },
            )
          const busy = busyResponse(error)
          if (!busy) throw error
          if (classifyContention(error) === 'pool')
            log.warning('{route} gave up waiting for a database connection', {
              route: `${method} ${route}`,
            })
          return busy
        })
        // Story 446: a closed site's every answer is the browser's alone, and never indexed.
        const response = closed ? privateAnswer(answered) : answered
        // Readers are answered from the previous cache while it rebuilds (story
        // 175), so a change is in it before the request that made it is answered.
        if (request.method !== 'GET' && request.method !== 'HEAD') await changesServed(cache, noted)
        span.setAttribute('http.response.status_code', response.status)
        recordRequest((performance.now() - started) / 1000, {
          'http.request.method': method,
          'http.route': route,
          'http.response.status_code': response.status,
        })
        return response
      },
      { kind: SpanKind.SERVER, parent },
    )
  }

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const contract = contractPathFor(paths.backOfficePath, url.pathname)
    if (!contract) return route(request)
    url.pathname = contract
    const moved = new Request(url, request)
    const peer = peers.get(request)
    if (peer) peers.set(moved, peer)
    const response = await route(moved)
    const location = response.headers.get('location')
    if (location?.includes(MANAGEMENT_API_PREFIX)) {
      const headers = new Headers(response.headers)
      headers.set(
        'location',
        location.replace(MANAGEMENT_API_PREFIX, managementApiPrefix(paths.backOfficePath)),
      )
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      })
    }
    return response
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url

    // Non-contract, unauthenticated: a load balancer drains a node that has fallen behind.
    if (pathname === '/health') {
      if (!poller.holding) await refreshFailing()
      const status = health(await publishedElsewhere())
      return Response.json(status, { status: status.ok ? 200 : 503 })
    }

    // Story 757: a preview link's holder leaving, on a closed site too.
    if (pathname === PREVIEW_EXIT_PATH) return leavePreview(request)

    // Everything the editor talks to, answered only by a node that serves it. A
    // `web` node falls straight through to the public site, so the backoffice,
    // the Management API and the sign-in routes are not merely unauthorised
    // there — they are not routes at all, and 404 like any other unknown path.
    // Umbraco's Delivery API, below the backoffice path but served wherever the
    // site is, from the published cache: it scales with rendering.
    if (deliveryApi && pathname.startsWith(`${deliveryPrefix}/`)) {
      // Story 446: on a closed site, its key or a signed-in user; story 562: or a workspace's
      // site, which its link or member access has already let the request into.
      if (
        closed &&
        !workspaceSiteScope.getStore() &&
        !isPreflight(request) &&
        !hasValidApiKey(deliverySettings, request) &&
        !(await signedInToSite(request))
      ) {
        // Story 447: or Main's cookie, with its rights.
        const refusal = await sharedRefusal(request, { api: true })
        if (refusal) return refusal
      }
      const response = await inSpan('delivery api', {}, () =>
        siteRequestAsked.run(request, () => deliveryApi.handle(request)),
      )
      if (response) return response
    }

    // Story 827: what an app's page loads in a preview, on a closed site too.
    if (servesBackOffice && pathname === PAGE_TOOLS_SCRIPT_PATH)
      return siteScript(PAGE_TOOLS_SCRIPT)

    // The remote protocol (story 107), where the backoffice is: it acts as a person.
    if (servesBackOffice) {
      const response = await remote.handle(request, url)
      if (response) return response
    }

    // Story 643: a person's agent, signed in as them, wherever the remote is allowed.
    if (servesBackOffice && config.remote.enabled) {
      const response = await mcpEndpoint.handle(request, url)
      if (response) return response
    }

    // Story 459: an extension on a node that serves the site alone reads the site through
    // `api` as anywhere; its changes to the site's content are made where the back office is.
    if (!servesBackOffice && actingPrincipalOf(request)) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return Response.json(
          {
            title: 'This node serves the site only',
            status: 409,
            detail: "An extension changes the site's content where the back office is served.",
          },
          { status: 409, headers: { 'content-type': 'application/problem+json' } },
        )
      const response = await serveBackOffice(request, url)
      if (response) return response
    }

    if (servesBackOffice) {
      const response = await serveBackOffice(request, url)
      if (response) {
        if (response.ok) await auditPluginWrite(request, pathname)
        // A media change too large for the request is queued (story 246): open back
        // offices hear its id from the node that took it, wherever the job runs.
        const job = response.headers.get('crombolo-job')
        if (job) events.broadcast('notify', [{ ...MEDIA_JOB_QUEUED_EVENT, key: job }])
        return response
      }
    }

    // Story 447: a way into Main in the address, swapped for its cookie.
    if (!workspaceSiteScope.getStore() && carriesSharedWayIn(request, url))
      return swapForSharedCookie(request, url)
    // Story 580: a closed site takes its shop's notices, which carry their own signature;
    // a GET, a site with no shop, and a workspace's address stay closed.
    if (
      closed &&
      !workspaceSiteScope.getStore() &&
      pathname === COMMERCE_WEBHOOK_PATH &&
      request.method === 'POST' &&
      core.commerce
    )
      return commerceNotice(request)
    if (closed && !workspaceSiteScope.getStore()) {
      if (pathname === '/robots.txt')
        return new Response(ROBOTS_DISALLOW_ALL, {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        })
      if (!(await signedInToSite(request))) {
        // Story 486: a preview link is answered here, swapped for its cookie or not, so an
        // address that merely carries one opens nothing on the way to the page.
        const linked = await usePreviewLink(request, url)
        if (linked) return linked
        if (!(await previewLinkOpens(request, url))) {
          const refusal = await sharedRefusal(request)
          if (refusal) return refusal
        }
      }
    }
    // Story 446: the site's code is never shown the back office's cookies.
    const seen = forSite(request)
    return asLinkHolder(
      request,
      url,
      await withInterceptedList(
        request,
        await siteRequestAsked.run(request, () => inVisit(seen, () => siteRoute(seen, url))),
      ),
    )
  }

  /**
   * Story 757: a page to whoever used a preview link, with the label that says so and leaves the
   * preview, for as long as the link lasts; every other answer as it is. An editor previewing
   * from the back office has the bar there, and a workspace's site opened some other way is not
   * the link's preview.
   */
  async function asLinkHolder(request: Request, url: URL, answer: Response): Promise<Response> {
    if (!readCookie(request, PREVIEW_LINK_COOKIE)) return answer
    const response = missingPage(request, url, answer)
    if (!mayLabel(request, response)) return answer
    const link = await linkedPreview(request)
    if (!link || (readCookie(request, PREVIEW_COOKIE) && (await editorOf(request)))) return answer
    const site = workspaceSiteScope.getStore()
    const place = link.workspace ? await previewPlaceOf(request) : undefined
    // A link into a workspace since merged or discarded answers every page as gone: a way out too.
    const gone = place !== undefined && 'gone' in place
    const shown = link.workspace ? (site ? Boolean(site.drafts) : gone) : !site
    if (!shown) return answer
    return withPreviewLabel(request, response, {
      ...(place && 'workspace' in place ? { workspace: place.workspace.name } : {}),
      page: request.method === 'GET' ? `${url.pathname}${url.search}` : '/',
    })
  }

  /**
   * "Not Found" as a page, for a label to be on: a site with no page for it answers plain text,
   * and to the holder of a link into a workspace that is gone that is every page.
   */
  function missingPage(request: Request, url: URL, answer: Response): Response {
    const plain = (answer.headers.get('content-type') ?? '').startsWith('text/plain')
    if (answer.status !== 404 || !plain || !isNavigation(request)) return answer
    if (!isSitePath(url.pathname, config.backOfficePath)) return answer
    const headers = new Headers(answer.headers)
    headers.set('content-type', 'text/html; charset=utf-8')
    return new Response(genericStatusPage({ status: 404, name: 'notFound', errors: [] }), {
      status: 404,
      headers,
    })
  }

  /**
   * Story 757: *Exit preview*. The used link's cookie goes, with what its visit kept, and the
   * browser to the same page on the live site. A post from the site's own pages alone, so no
   * address and no other site ends a preview. A back-office session, its own preview and a
   * workspace's access are other cookies, and stay.
   */
  async function leavePreview(request: Request): Promise<Response> {
    const refuse = (status: number, headers: Record<string, string> = {}) =>
      new Response(null, { status, headers: { 'cache-control': PRIVATE_NO_STORE, ...headers } })
    if (request.method !== 'POST') return refuse(405, { allow: 'POST' })
    if (!isSameOrigin(request, config.applicationUrl || undefined)) return refuse(403)
    const page = (await request.formData().catch(() => undefined))?.get(PREVIEW_EXIT_PAGE)
    const location = await livePageOf(request, typeof page === 'string' ? page : '')
    const headers = new Headers({ location, 'cache-control': PRIVATE_NO_STORE })
    headers.append('set-cookie', await scratch.end(request))
    headers.append('set-cookie', previewLinkCookie(null, config.secureCookies))
    return new Response(null, { status: 303, headers })
  }

  /**
   * Where a page of the preview is on the live site: the page itself, at the address it has
   * there, or whatever else answers the address, such as a route; else the home page.
   */
  async function livePageOf(request: Request, asked: string): Promise<string> {
    const home = '/'
    const path = localReturnUrl(asked)
    if (!path) return home
    const url = new URL(path, request.url)
    const { pathname, host } = url
    const place = await previewPlaceOf(request)
    const shown =
      place && 'workspace' in place
        ? (await workspaceSites.siteFor(place.workspace)).cache
        : sharedCache
    const byKey = UUID_PATH.exec(pathname)?.[1]
    const found = byKey ? undefined : await shown.resolve(host, pathname)
    const key = byKey ?? found?.content.key
    if (key) {
      const there = byKey ? undefined : await sharedCache.resolve(host, pathname)
      if (there && normaliseUuid(there.content.key) === normaliseUuid(key)) return path
      const culture = found?.culture ?? (await linkedPreview(request))?.culture ?? null
      const live = await sharedCache.byKey(normaliseUuid(key), culture)
      return live && live.url !== '#' ? withQuery(live.url, url.href) : home
    }
    if (siteRoutes.match(pathname) || publicFiles.has(pathname)) return path
    return (await isProductPage(host, pathname)) ? path : home
  }

  /** Whether an address beneath a catalogue is one of the shop's products (story 570). */
  async function isProductPage(host: string, pathname: string): Promise<boolean> {
    const trimmed = pathname.replace(/\/+$/, '')
    const slash = trimmed.lastIndexOf('/')
    const handle = trimmed.slice(slash + 1)
    if (!core.commerceHandles || !handle) return false
    const parent = await sharedCache.resolve(host, trimmed.slice(0, slash) || '/')
    if (parent?.content.contentType.alias !== PRODUCT_CATALOGUE_TYPE_ALIAS) return false
    try {
      return Boolean(await core.commerceHandles.productAt(decodeURIComponent(handle).toLowerCase()))
    } catch {
      return false
    }
  }

  /**
   * Story 733: a request off the live site, answered as part of the tester's visit it names, so
   * what the visit's scratch store holds is found by whatever answers it.
   */
  async function inVisit(request: Request, run: () => Promise<Response>): Promise<Response> {
    const site = workspaceSiteScope.getStore()
    if (!site?.workspace && !site?.drafts && !(await previewsMain(request))) return run()
    return scratch.within(
      request,
      site?.workspace?.key ?? '',
      run,
      async () => (await site?.poster?.())?.userKey ?? null,
    )
  }

  /** Story 733: a member's sign-in, reset and the rest, at its place, so an e-mail is listed. */
  async function memberRoute(request: Request, pathname: string): Promise<Response | undefined> {
    const answer = () =>
      members.handle(
        request,
        pathname,
        callerAddress(peers.get(request), request.headers.get('x-forwarded-for')),
      )
    if (!scratch.visiting()) return answer()
    const intercepted: InterceptedOperation[] = []
    const response = await interceptIn(
      await requestPlace(request),
      `the route ${request.method} ${pathname}`,
      answer,
      intercepted,
      core.interception,
    )
    return response && answerIntercepted(response, intercepted, carryIntercepted)
  }

  /**
   * Story 725: the page a post returned to, with what the post intercepted listed in it, to the
   * person who posted it and once only.
   */
  async function withInterceptedList(request: Request, response: Response): Promise<Response> {
    const cookie = readCookie(request, INTERCEPTED_COOKIE)
    if (!cookie || request.method !== 'GET') return response
    if (!(response.headers.get('content-type') ?? '').startsWith('text/html')) return response
    const shown = await withInterceptedCard(
      response,
      readInterceptedCookie(formSecret, cookie) ?? [],
    )
    const headers = new Headers(shown.headers)
    headers.append('set-cookie', interceptedCookieGone(config.secureCookies))
    headers.set('cache-control', PRIVATE_NO_STORE)
    return new Response(shown.body, { status: shown.status, statusText: shown.statusText, headers })
  }

  /** Everything the site answers: its member routes, actions, scripts, media and pages. */
  function commerceNotice(request: Request): Promise<Response> {
    return handleCommerceWebhook(request, {
      db,
      commerce: core.commerce,
      cache: core.commerceCache,
      handles: core.commerceHandles,
      nodeId: core.schema.nodeId,
      dispatch: () => core.wake('events'),
    })
  }

  /**
   * Story 827: the preview window's frame, for a page the app draws, sent to the app with a new
   * token each time; undefined for anyone who may not preview the page.
   */
  async function previewFrameInApp(request: Request, url: URL): Promise<Response | undefined> {
    const key = UUID_PATH.exec(url.pathname)?.[1]
    if (!key || !appPreview || url.searchParams.get(PREVIEW_IN) !== PREVIEW_IN_APP) return undefined
    const editor = readCookie(request, PREVIEW_COOKIE) ? await editorOf(request) : undefined
    const workspace = servingWorkspace()
    if (!editor || !(await mayReadDraft(editor, key, workspace))) return undefined
    const inApp = await previewInApp(
      key,
      url.searchParams.get('culture') || null,
      editor,
      workspace,
    )
    const headers = { 'cache-control': PRIVATE_NO_STORE, 'referrer-policy': 'no-referrer' }
    return 'url' in inApp
      ? new Response(null, { status: 303, headers: { ...headers, location: inApp.url } })
      : new Response(inApp.message, {
          headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' },
        })
  }

  async function siteRoute(request: Request, url: URL): Promise<Response> {
    const { pathname } = url
    if (url.searchParams.has(PREVIEW_IN)) {
      const inApp = await previewFrameInApp(request, url)
      if (inApp) return inApp
    }
    if (pathname.startsWith(`${MEMBER_ROUTE_PREFIX}/`)) {
      const response = await memberRoute(request, pathname)
      if (response) return response
    }

    // Story 738: a cart's checkout off the live site, and the temporary orders it makes.
    if (pathname === SCRATCH_CHECKOUT_PATH || pathname.startsWith(`${SCRATCH_ORDERS_PATH}/`))
      return scratchOrders(request, url)

    // Story 733: an intercepted e-mail or an upload, to the visit whose store keeps it.
    if (isScratchPath(pathname))
      return serveScratch(
        db,
        request,
        pathname,
        await scratch.visitOf(request, servingWorkspace()?.key ?? ''),
      )

    // Story 219: a server action, answered where the site is, through the routes' pipeline.
    if (pathname.startsWith(`${ACTIONS_PATH}/`)) {
      const id = config.role === 'api' ? undefined : siteActions.idOf(pathname)
      return id === undefined
        ? new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
        : postToAction(request, url, id)
    }

    // Story 602: the analytics tool's loader, at the address that names its content.
    if (pathname.startsWith(`${ANALYTICS_SCRIPT_PATH}/`)) {
      const loader = analytics.script(pathname)
      return loader
        ? keptScript(loader)
        : new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
    }

    // Story 260: a generated script at the address that names its content, or nothing.
    const generated = generatedScripts.get(pathname)
    if (generated) return keptScript(generated)
    const hashedPlain = splitHashedAddress(pathname)?.path
    if (hashedPlain && generatedPaths.has(hashedPlain))
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })

    // Islands (story 209): the loader, and each generation's browser code.
    if (pathname === ISLAND_LOADER_PATH) return siteScript(ISLAND_LOADER_SCRIPT)
    // Deferred parts (story 263): the loader, and each part for the visitor.
    if (pathname === DEFERRED_LOADER_PATH) return siteScript(DEFERRED_LOADER)
    if (pathname === DEFERRED_PATH && config.role !== 'api') return deferredPart(request, url)
    if (pathname.startsWith(`${ISLANDS_PATH}/`))
      return islandFile(pathname.slice(ISLANDS_PATH.length + 1))

    // The progressive-enhancement script. A site adds it to a layout; a form
    // works without it, so nothing emits it automatically.
    if (pathname === FORM_SCRIPT_PATH) return siteScript(FORM_SCRIPT)
    if (pathname === DEVELOPER_SCRIPT_PATH) return siteScript(DEVELOPER_SCRIPT)

    // Story 751: a page open since before 0.109.0 posts its form here, and is told so.
    if (pathname.startsWith(FORMS_BEFORE_PATH) && request.method === 'POST')
      return withCors(formCors, request, await pageHasChanged(request))

    // Story 568: the shop saying something changed; a locked site takes it too.
    if (pathname === COMMERCE_WEBHOOK_PATH) return commerceNotice(request)

    // The script that calls the site's routes as a member: on every node, as the
    // other site scripts are, so a proxy that sends `/crombolo/*` to the api node
    // still serves it (story 220).
    if (pathname === BUNDLE_SCRIPT_PATH) return siteScript(BUNDLE_SCRIPT)

    // Not on an `api` node, which serves no public site to describe. A File of
    // the name replaces the generated one (story 450).
    if (
      (SITEMAP_PATH.test(pathname) || pathname === '/robots.txt') &&
      config.role !== 'api' &&
      !publicFiles.has(pathname) &&
      !(await fileItemAt(request, url))
    )
      return pathname === '/robots.txt'
        ? seo.robots(request)
        : seo.sitemap(request, url.host, pathname)

    if (pathname.startsWith('/media/')) return serveMedia(request, pathname, url.searchParams)
    if (live && config.role !== 'api') {
      if (pathname === LIVE_EVENTS_PATH) return live.stream(request)
      if (pathname === LIVE_RELOAD_SCRIPT_PATH)
        return new Response(LIVE_RELOAD_SCRIPT, {
          headers: {
            'content-type': 'text/javascript; charset=utf-8',
            'cache-control': 'no-cache',
          },
        })
      return withLiveReloadScript(await siteRequest(request, url))
    }
    return siteRequest(request, url)
  }

  /** Story 724: the signed field a page drawn here carries in its action forms; none on the live site. */
  function actionPlaceField(preview: boolean): string | undefined {
    const workspace = servingWorkspace()
    if (!workspace && !preview) return undefined
    return signActionPlace(formSecret, {
      ...(workspace ? { workspace: workspace.key } : {}),
      preview,
    })
  }

  /**
   * What a post says of where its form was drawn: nowhere, a place, or a field that does not
   * verify. And whether it is a form's step to check (story 741), not a post to its action.
   */
  async function drawnAt(
    request: Request,
  ): Promise<{ at: ActionPlace | 'none' | 'forged'; step: boolean }> {
    // Read as the action's post is, whatever its type is called: what cannot be read is no form.
    const form = await request
      .clone()
      .formData()
      .catch(() => undefined)
    const named = form && (form.has(ACTION_FORM_FIELD) || form.has(ACTION_STEP_FIELD))
    const post = named ? postOf(formSecret, form) : undefined
    // An app's is sent to the Delivery API, which leaves its cookies out (story 748).
    if (named && (!post || fromApp(post))) return { at: 'forged', step: false }
    const step = post?.step !== undefined
    const field = form?.get(PLACE_FIELD)
    if (field === null || field === undefined) return { at: 'none', step }
    const at = typeof field === 'string' && readActionPlace(formSecret, field)
    return { at: at || 'forged', step }
  }

  /**
   * Story 724: a post to an action, run by the workspace whose page drew its form, as its
   * signed field says, never by a cookie. A form the live site drew carries none, and runs
   * Main's action even with a workspace's cookie; one naming a place the request was not
   * let into is refused. A workspace that cannot answer says so, naming itself.
   */
  async function postToAction(request: Request, url: URL, id: string): Promise<Response> {
    const { at, step } = await drawnAt(request)
    return at === 'forged'
      ? siteRoutes.problem(request, 403, { message: ACTION_FORGED })
      : runPost(request, url, id, at, step)
  }

  /** The same for an app's post, taken by the Delivery API: as it is, less its cookies (story 748). */
  function runAppPost(
    from: Request,
    { request, url, id, at, step }: Parameters<AppFormsDeps['run']>[1],
  ): Promise<Response> {
    const peer = peers.get(from)
    if (peer) peers.set(request, peer)
    return siteRequestAsked.run(request, () => runPost(request, url, id, at, step))
  }

  async function runPost(
    request: Request,
    url: URL,
    id: string,
    drawn: ActionPlace | 'none',
    step: boolean,
  ): Promise<Response> {
    const refuse = (status: number, message: string) =>
      siteRoutes.problem(request, status, { message })
    const site = workspaceSiteScope.getStore()
    const served = site?.workspace
    const named = drawn === 'none' ? undefined : drawn.workspace
    if (named !== undefined && (!served || !sameWorkspaceKey(named, served.key)))
      return refuse(404, 'There is no such workspace, or it is not yours to see.')
    const preview = drawn !== 'none' && drawn.preview
    const watched = await postWatcher(request, url, id, preview && !step)
    if (named === undefined) {
      // A workspace's own address answers only its own forms; Main's, a cookie or not, Main's.
      if (served && site?.hosted) return refuse(403, ACTION_ELSEWHERE)
      const main = () => {
        const route = siteActions.match(url.pathname)
        return route
          ? siteRoutes.invoke(
              route,
              request,
              url,
              {},
              {
                checks: true,
                extra: { preview },
                place: { preview, workspace: undefined },
              },
            )
          : notFoundAction()
      }
      // Story 726: a wrapped action's writes from Main's preview are the visit's.
      const visited = () =>
        scratch.within(request, '', () => watched(async () => main()), null, !preview)
      return served ? workspaceSiteScope.exit(visited) : visited()
    }
    const workspace = await new WorkspaceRepository(db).byKey(named)
    if (workspace?.state !== 'open')
      return refuse(404, 'There is no such workspace, or it is not yours to see.')
    const where = await workspaceSites.actionsOf(workspace)
    const extra = { preview, workspace: workspace.name }
    let route: DeclaredRoute | undefined
    if (where.kind === 'main') route = siteActions.match(url.pathname)
    else if (where.kind === 'here') {
      if (!where.registry) return refuse(503, cannotAnswer(workspace.name, ACTIONS_UNLOADED))
      route = siteActions.routeIn(where.registry, id, where.forms)
    } else
      route = siteActions.routeFor(id, inProcess(workspace, id, where.revision, request, extra))
    if (!route) return notFoundAction()
    // Who posted, as the audit says it: a link's holder as the link.
    const poster = (await site?.poster?.()) ?? { userKey: null, userName: null }
    // Story 734: what the post keeps in the scratch store is the poster's, listed on their page.
    const answered = await scratch.within(
      request,
      workspace.key,
      () =>
        watched(
          () =>
            withWorkspaceContent(workspace, () =>
              siteRoutes.invoke(
                route,
                request,
                url,
                {},
                { checks: true, extra, place: { ...extra, workspaceKey: workspace.key } },
              ),
            ),
          workspace,
        ),
      poster.userKey,
    )
    if (step) return answered
    await recordAudit(db, {
      category: 'content',
      action: 'ActionPosted',
      source: 'request',
      userKey: poster.userKey,
      userName: poster.userName,
      entityType: 'Workspace',
      entityKey: workspace.key,
      entityName: workspace.name,
      detail: `${id === KEEP_ENTRIES_ACTION ? 'A form that keeps its entries' : `The action ${id}`}${preview ? ', from a preview' : ''}${poster.through ? `, through ${poster.through}` : ''}`,
      ...clientAddress(request),
    })
    return answered
  }

  /**
   * Story 802: what answers a preview's post while its person has the developer tools on, and
   * keeps what it did with their visit; any other's is answered as it is, with nothing read.
   */
  async function postWatcher(
    request: Request,
    url: URL,
    action: string,
    watchable: boolean,
  ): Promise<(run: () => Promise<Response>, workspace?: Workspace) => Promise<Response>> {
    const asIs = (run: () => Promise<Response>) => run()
    if (
      !watchable ||
      !readCookie(request, DEVELOPER_TOOLS_COOKIE) ||
      !readCookie(request, PREVIEW_COOKIE) ||
      // A tab of its own is no developer render, nor what it posts.
      request.headers.get('sec-fetch-dest') === 'document'
    )
      return asIs
    const editor = await editorOf(request)
    if (!editor || developerToolsRefusal(config, editor) || !developerOffice(request, editor))
      return asIs
    const form = await request
      .clone()
      .formData()
      .catch(() => new FormData())
    const { fields, path } = sentFrom(request, form)
    const pageOf = async () => {
      const pathname = path && new URL(path, url).pathname
      if (!pathname) return null
      const key = UUID_PATH.exec(pathname)?.[1]
      const found = key ?? (await cache.resolve(url.host, pathname))?.content.key
      return found ? normaliseUuid(found) : null
    }
    return (run, workspace) =>
      watchPost(
        {
          db,
          person: editor.id,
          action,
          ofForm: form.has(ACTION_FORM_FIELD),
          fields,
          page: pageOf,
          ...(workspace ? { workspace } : {}),
          place: () => scratch.here(true),
          failed: (error) =>
            log.warning('What a post in preview did could not be kept: {error}', {
              error: error.message,
            }),
        },
        run,
      )
  }

  const notFoundAction = () =>
    new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })

  /** Story 724: one of a workspace's own actions, run in its process, its services asked of this node. */
  function inProcess(
    workspace: Workspace,
    id: string,
    revision: string,
    request: Request,
    place: { preview: boolean; workspace: string },
  ): ActionRun {
    return async (form, context, post, entries) => {
      const processes = workspaceProcesses as WorkspaceProcesses
      const watched = watchedPost()
      const member = (await context.member()) as RequestMember | undefined
      const fields: PlainField[] = []
      for (const [name, value] of form)
        fields.push(
          typeof value === 'string'
            ? [name, value]
            : [
                name,
                {
                  file: value.name,
                  type: value.type,
                  data: Buffer.from(await value.arrayBuffer()).toString('base64'),
                },
              ],
        )
      // A call comes back outside the post: made in its context, so in this workspace.
      const inPost = AsyncLocalStorage.snapshot()
      const serve = (call: ServiceCall) =>
        answerService(
          {
            site: context.site as () => SiteServices,
            shop: core.commerceCache ?? null,
            entries,
            extensionFields: core.extensionFields,
            culture: null,
            url: request.url,
            request: { headers: request.headers },
          },
          call,
        )
      const answer = await processes.act(
        { id: workspace.id, key: workspace.key, name: workspace.name },
        {
          action: id,
          ...(post ? { post } : {}),
          form: fields,
          request: {
            url: request.url,
            headers: [...withoutBackOfficeCookies(request.headers, names).entries()],
            ...(context.url.host ? { host: context.url.host } : {}),
          },
          ...(member ? { member } : {}),
          preview: place.preview,
          workspace: place.workspace,
          revision,
          ...(watched ? { watched: true as const } : {}),
        },
        (call) => inPost(() => serve(call)),
        childAfters(serve),
      )
      if (watched && answer.type === 'acted') watched.asks = answer.asks
      for (const [name, value, options] of answer.type === 'acted' ? (answer.cookies ?? []) : [])
        context.setCookie(name, value, options)
      // Story 725: what its process intercepted, logged and listed here as this post's.
      for (const operation of answer.type === 'acted' ? (answer.intercepted ?? []) : [])
        recordIntercepted(operation)
      return actedAnswer(workspace.name, answer, (message) =>
        siteRoutes.problem(request, 503, { message }),
      )
    }
  }
  /** A site page in development, carrying the live-reload script (story 214). */
  async function withLiveReloadScript(response: Response): Promise<Response> {
    if (!response.body || !response.headers.get('content-type')?.startsWith('text/html'))
      return response
    const headers = new Headers(response.headers)
    headers.delete('content-length')
    return new Response(withLiveReload(await response.text()), {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /**
   * Story 372: who the person is at the host's own provider, as their last
   * sign-in through it recorded, and only from that provider's issuer.
   */
  async function hostIdentityOf(userKey: string): Promise<{ host?: { sub: string; iss: string } }> {
    const id = config.host?.provider
    const provider = id
      ? config.backofficeIdentityProviders.find((p) => p.oidc.id === id)
      : undefined
    if (!provider) return {}
    const issuer = provider.oidc.issuer
    const link = (await new ExternalLoginRepository(db).forOwner(userKey)).find(
      (l) => l.loginProvider === externalLoginProvider('user', provider.oidc.id),
    )
    const identity = link?.identity
    return identity && identity.issuer === issuer
      ? { host: { sub: identity.value, iss: issuer } }
      : {}
  }

  // ---------------------------------------------------------------- workspace sites (story 379)

  const workspaceHostsOf = () => workspaceHosts(config.workspacesHost)

  /**
   * Where a workspace's site is (story 415): on the address the request came to, forwarded
   * host and scheme followed, or with none, `CROMBOLO_APPLICATION_URL`; never the SEO
   * public address, which may be an app that serves no workspace. Its own host where
   * workspaces have them.
   */
  const workspaceOrigin = (workspace: { key: string }, request?: Request): URL =>
    workspaceOriginOf(workspace.key, request, config, workspaceHostsOf())

  /** A member's way in: a link with a single-use token, swapped for a cookie on first use. */
  async function workspaceOpenUrl(
    workspace: { key: string },
    principal: Principal,
    path: string,
    request?: Request,
    asAdministrator = false,
  ): Promise<string | undefined> {
    const standing = await previewUser(db, { key: principal.id })
    if (!standing) return undefined
    const token = signHandoff(previewSecret, {
      workspace: workspace.key,
      user: standing.id,
      stamp: standing.stamp,
      id: crypto.randomUUID(),
      expires: Date.now() + WORKSPACE_HANDOFF_SECONDS * 1000,
      ...(asAdministrator ? { admin: true } : {}),
    })
    // Story 410: the hand-off signs the person in, so it goes on the workspace's own host only.
    const url = onOrigin(path, workspaceOrigin(workspace, request))
    if (!url) return undefined
    url.searchParams.set(WORKSPACE_HANDOFF_PARAM, token)
    return url.toString()
  }

  /** Links a member makes for someone else to look at the workspace's site. */
  const workspaceLinks = {
    maxDays: () => config.links.maxDays,
    async make(
      workspace: { id: number; key: string },
      principal: Principal,
      days: number,
      request?: Request,
    ) {
      const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
      const link = await new WorkspaceLinkRepository(db).make({
        workspaceId: workspace.id,
        madeBy: principal.id,
        secretHash: linkSecretHash(secret),
        expiresAt: new Date(Date.now() + days * 86_400_000),
      })
      const url = onOrigin('/', workspaceOrigin(workspace, request)) as URL
      url.searchParams.set(WORKSPACE_LINK_PARAM, secret)
      return { id: link.id, url: url.toString(), secret, expiresAt: link.expiresAt.toISOString() }
    },
    list: (workspaceId: number) => new WorkspaceLinkRepository(db).of(workspaceId),
    withdraw: (workspaceId: number, id: number) =>
      new WorkspaceLinkRepository(db).withdraw(workspaceId, id),
  }

  /** The workspace an access names, if whoever holds it may still look: a member, or a link in date. */
  async function stillAllowed(access: WorkspaceAccess) {
    const repo = new WorkspaceRepository(db)
    const workspace = await repo.byKey(access.workspace)
    if (workspace?.state !== 'open') return undefined
    if ('user' in access) {
      const standing = await previewUser(db, { id: access.user })
      if (standing?.stamp !== access.stamp) return undefined
      const user = await new UserRepository(db).byId(access.user)
      if (user && isWorkspaceMember(workspace, user.key, user.groupKeys)) return workspace
      // Story 401: an administrator who asked to read it, while they still are one.
      if (!access.admin) return undefined
      const admin = await db.q
        .selectFrom('user_group_member as m')
        .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
        .select('g.alias')
        .where('m.user_id', '=', access.user)
        .where('g.alias', '=', ADMIN_GROUP_ALIAS)
        .executeTakeFirst()
      return admin ? workspace : undefined
    }
    const link = await new WorkspaceLinkRepository(db).byId(access.link)
    if (!link || link.workspaceId !== workspace.id || link.withdrawnAt) return undefined
    if (link.expiresAt.getTime() <= Date.now() || config.links.maxDays <= 0) return undefined
    // A link goes with its maker, when they leave the workspace.
    const maker = await new UserRepository(db).byKey(link.madeBy)
    return isWorkspaceMember(workspace, link.madeBy, maker?.groupKeys ?? []) ? workspace : undefined
  }

  /** What a link's secret opens: its workspace, as access for a cookie. */
  async function accessFromLink(secret: string): Promise<WorkspaceAccess | undefined> {
    const link = await new WorkspaceLinkRepository(db).bySecretHash(linkSecretHash(secret))
    if (!link) return undefined
    const workspace = (await new WorkspaceRepository(db).all()).find(
      (w: { id: number }) => w.id === link.workspaceId,
    )
    if (!workspace) return undefined
    const access: WorkspaceAccess = {
      workspace: workspace.key,
      link: link.id,
      expires: Math.min(link.expiresAt.getTime(), Date.now() + WORKSPACE_COOKIE_SECONDS * 1000),
    }
    return (await stillAllowed(access)) ? access : undefined
  }

  /** A member's handoff, used once: access for a cookie, or nothing. */
  async function accessFromHandoff(token: string): Promise<WorkspaceAccess | undefined> {
    const claims = readHandoff(previewSecret, token)
    if (!claims) return undefined
    const standing = await previewUser(db, { id: claims.user })
    if (standing?.stamp !== claims.stamp) return undefined
    if (
      !(await new SingleUseTokens(db).use(
        WORKSPACE_HANDOFF_ISSUER,
        claims.id,
        new Date(claims.expires),
      ))
    )
      return undefined
    const access: WorkspaceAccess = {
      workspace: claims.workspace,
      user: claims.user,
      stamp: claims.stamp,
      expires: Date.now() + WORKSPACE_COOKIE_SECONDS * 1000,
      ...(claims.admin ? { admin: true } : {}),
    }
    return (await stillAllowed(access)) ? access : undefined
  }

  // ---------------------------------------------------------------- Main's way in (story 447)

  /** The person `open` was asked by, at the site's own address: a single-use hand-off. */
  async function sharedOpenUrl(
    principal: Principal,
    path: string,
    request: Request,
  ): Promise<string | undefined> {
    const standing = await previewUser(db, { key: principal.id })
    if (!standing) return undefined
    const token = signSharedHandoff(previewSecret, {
      user: standing.id,
      stamp: standing.stamp,
      id: crypto.randomUUID(),
      expires: Date.now() + WORKSPACE_HANDOFF_SECONDS * 1000,
    })
    const url = onOrigin(path, workspaceOriginOf(MAIN_WORKSPACE_KEY, request, config))
    if (!url) return undefined
    url.searchParams.set(SHARED_HANDOFF_PARAM, token)
    return url.toString()
  }

  /** Whether someone may still make or keep a way into Main: Content, approved and not locked out. */
  async function mayLookAtShared(userKey: string) {
    const principal = await userPrincipalByKey(db, userKey)
    return principal && hasSection(principal, 'site') ? principal : undefined
  }

  const sharedLinks = new SharedLinkRepository(db)
  const sharedRoutes = {
    render: (path: string, mayRead?: (key: string) => Promise<boolean>) =>
      renderForCheck(sharedRenderer, path, undefined, mayRead),
    check: (since: string | undefined, all: boolean) => sharedCheck.check(since, all),
    open: sharedOpenUrl,
    links: {
      async make(principal: Principal, days: number, writes: boolean, request: Request) {
        const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
        const link = await sharedLinks.make({
          madeBy: principal.id,
          secretHash: linkSecretHash(secret),
          writes,
          expiresAt: new Date(Date.now() + days * 86_400_000),
        })
        const url = onOrigin('/', workspaceOriginOf(MAIN_WORKSPACE_KEY, request, config)) as URL
        url.searchParams.set(SHARED_LINK_PARAM, secret)
        return {
          id: link.id,
          url: url.toString(),
          secret,
          writes,
          expiresAt: link.expiresAt.toISOString(),
        }
      },
      list: (madeBy?: string) => sharedLinks.list(madeBy),
      byId: (id: number) => sharedLinks.byId(id),
      withdraw: (id: number) => sharedLinks.withdraw(id),
    },
  }

  /**
   * What a Main access lets its holder do while whoever it came from still may: write,
   * for an administrator's, or a link one made so; look, for anyone else's.
   */
  async function sharedRights(access: SharedAccess): Promise<{ writes: boolean } | undefined> {
    if ('user' in access) {
      const standing = await previewUser(db, { id: access.user })
      if (standing?.stamp !== access.stamp) return undefined
      const user = await db.q
        .selectFrom('user_account')
        .select('key')
        .where('id', '=', access.user)
        .executeTakeFirst()
      const principal = user ? await mayLookAtShared(String(user.key)) : undefined
      return principal ? { writes: principal.isAdmin } : undefined
    }
    const link = await sharedLinks.byId(access.link)
    if (!link || link.withdrawnAt) return undefined
    if (link.expiresAt.getTime() <= Date.now() || config.links.maxDays <= 0) return undefined
    // A link goes with its maker's Content section, and with them.
    const maker = await mayLookAtShared(link.madeBy)
    return maker ? { writes: link.writes && maker.isAdmin } : undefined
  }

  /**
   * Where a way-in's address goes once the way-in is taken out of it, or undefined where
   * that would leave the site (story 487): a request for `//other.test/` has that as its
   * path, and a browser reads it as another host.
   */
  function cleanedAddress(clean: URL): string | undefined {
    return localReturnUrl(`${clean.pathname}${clean.search}`)
  }

  /** The answer to a way-in whose address would leave the site: nothing read, nothing set. */
  function leavesTheSite(): Response {
    return new Response('That address is not on this site.', {
      status: 400,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': PRIVATE_NO_STORE },
    })
  }

  /** The address's hand-off or link swapped for the cookie, and the address cleaned. */
  async function swapForSharedCookie(request: Request, url: URL): Promise<Response> {
    const handoff = url.searchParams.get(SHARED_HANDOFF_PARAM)
    const linked = url.searchParams.get(SHARED_LINK_PARAM)
    const clean = new URL(url)
    clean.searchParams.delete(SHARED_HANDOFF_PARAM)
    clean.searchParams.delete(SHARED_LINK_PARAM)
    const location = cleanedAddress(clean)
    if (!location) return leavesTheSite()
    const headers = new Headers({
      location,
      'cache-control': PRIVATE_NO_STORE,
      'referrer-policy': 'no-referrer',
    })
    let access: SharedAccess | undefined
    if (handoff) {
      const claims = readSharedHandoff(previewSecret, handoff)
      const standing = claims ? await previewUser(db, { id: claims.user }) : undefined
      if (
        claims &&
        standing?.stamp === claims.stamp &&
        (await new SingleUseTokens(db).use(
          SHARED_HANDOFF_ISSUER,
          claims.id,
          new Date(claims.expires),
        ))
      )
        access = {
          workspace: 'shared',
          user: claims.user,
          stamp: claims.stamp,
          expires: Date.now() + WORKSPACE_COOKIE_SECONDS * 1000,
        }
    } else if (linked) {
      const link = await sharedLinks.bySecretHash(linkSecretHash(linked))
      if (link)
        access = {
          workspace: 'shared',
          link: link.id,
          expires: Math.min(link.expiresAt.getTime(), Date.now() + WORKSPACE_COOKIE_SECONDS * 1000),
        }
      if (access && (await sharedRights(access)) && link) {
        const maker = await userPrincipalByKey(db, link.madeBy)
        await recordAudit(db, {
          category: 'content',
          action: 'LinkUsed',
          source: 'request',
          userKey: null,
          userName: null,
          entityType: 'Workspace',
          entityKey: MAIN_WORKSPACE_KEY,
          entityName: 'Main',
          detail: `A link to Main made by ${maker?.name ?? link.madeBy} was used`,
          ...clientAddress(request),
        })
      }
    }
    if (access && (await sharedRights(access))) {
      headers.append(
        'set-cookie',
        sharedCookie(signSharedAccess(previewSecret, access), config.secureCookies),
      )
      // On the site's own host, a workspace's cookie would answer in Main's place.
      if (!workspaceHostsOf())
        headers.append('set-cookie', accessCookie(null, config.secureCookies))
    }
    return new Response(null, { status: 303, headers })
  }

  /**
   * Story 447: what a closed site answers someone not signed in, given Main's cookie:
   * nothing, to let them in, or why not. Read only by the site's gate.
   */
  async function sharedRefusal(
    request: Request,
    options: { api?: boolean } = {},
  ): Promise<Response | undefined> {
    const cookie = sharedCookieOf(request)
    const access = cookie ? readSharedAccess(previewSecret, cookie) : undefined
    const rights = access ? await sharedRights(access) : undefined
    if (!rights) return notSignedIn(request, paths.backOfficePath, options)
    if (onlyLooks(request.method)) return undefined
    if (!rights.writes) return lookOnly()
    // A cookie-carried write from another site is refused, as a session's is.
    if (!isSameOrigin(request, config.applicationUrl || undefined))
      return notSignedIn(request, paths.backOfficePath, { api: true })
    return undefined
  }

  /** Whether an address carries a way into Main to be swapped for its cookie. */
  const carriesSharedWayIn = (request: Request, url: URL) =>
    onlyLooks(request.method) &&
    (url.searchParams.has(SHARED_HANDOFF_PARAM) || url.searchParams.has(SHARED_LINK_PARAM))

  /**
   * A request on a workspace's host, or with a workspace's cookie on the site's
   * own: answered from that workspace's site, to a member or a link's holder, and
   * never kept or indexed. Anything else goes on as it was.
   */
  async function inWorkspaceSite(
    request: Request,
    next: () => Promise<Response>,
  ): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const order = isScratchPath(path) ? await inOrderVisit(request, url) : undefined
    if (order) return order
    if (besideWorkspaceSites(path, paths.backOfficePath)) return next()
    // Asked by a browser before an app's request, with none of what lets that request in.
    if (isPreflight(request) && isDeliveryPath(path)) return next()
    const hosts = workspaceHostsOf()
    const named = hosts?.parse(url.host)
    // Story 827: an app's read in a workspace's preview, as its token says.
    if (!named && isDeliveryPath(path) && !request.headers.has(WORKSPACE_LINK_HEADER)) {
      const workspace = await previewTokenPlace(request)
      if (workspace) return inWorkspaceOf(workspace, path, next, { request, drafts: true })
    }
    // Story 721: a preview in a workspace, at the site's own address, shows its drafts.
    if (!named) {
      const place = await previewPlaceOf(request)
      if (place && 'workspace' in place)
        return inWorkspaceOf(place.workspace, path, next, {
          request,
          drafts: true,
          poster: place.poster,
          byLink: place.byLink,
        })
    }
    if (hosts && !named) return next()
    // Story 447: Main's way in is swapped for its cookie at the site's own address.
    if (!named && carriesSharedWayIn(request, url)) return next()
    const handoff = url.searchParams.get(WORKSPACE_HANDOFF_PARAM)
    const linked = url.searchParams.get(WORKSPACE_LINK_PARAM)
    const header = request.headers.get(WORKSPACE_LINK_HEADER)
    const cookie = readCookie(request, WORKSPACE_COOKIE)
    if (!named && !handoff && !linked && !header && !cookie)
      return isPreflight(request) && asksForLink(request) ? anyPreflight(request) : next()

    // A token or a secret in the address is swapped for the cookie, and the address cleaned.
    if ((handoff || linked) && (request.method === 'GET' || request.method === 'HEAD')) {
      const clean = new URL(url)
      clean.searchParams.delete(WORKSPACE_HANDOFF_PARAM)
      clean.searchParams.delete(WORKSPACE_LINK_PARAM)
      const location = cleanedAddress(clean)
      if (!location) return leavesTheSite()
      const headers = new Headers({
        location,
        'cache-control': PRIVATE_NO_STORE,
        'referrer-policy': 'no-referrer',
      })
      const access = handoff
        ? await accessFromHandoff(handoff)
        : await accessFromLink(linked as string)
      if (access && (!named || named.key === access.workspace))
        headers.set(
          'set-cookie',
          accessCookie(signAccess(previewSecret, access), config.secureCookies),
        )
      return new Response(null, { status: 303, headers })
    }
    const access = header
      ? await accessFromLink(header)
      : cookie
        ? readAccess(previewSecret, cookie)
        : undefined
    const workspace = access ? await stillAllowed(access) : undefined
    if (!workspace || (named && named.key !== workspace.key)) {
      // On a workspace's host a stranger sees nothing; on the site's own, Main.
      if (!named) return next()
      if (isPreflight(request)) return anyPreflight(request)
      return new Response('There is no such workspace, or it is not yours to see.', {
        status: 404,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': PRIVATE_NO_STORE,
          'x-robots-tag': 'noindex, nofollow',
        },
      })
    }
    const visitor = access as WorkspaceAccess
    return inWorkspaceOf(workspace, path, next, {
      request,
      hosted: Boolean(named),
      poster: () => posterOf(visitor),
      byLink: 'link' in visitor,
    })
  }

  /** Whether a browser asks before a request that would name a workspace's link. */
  const asksForLink = (request: Request) =>
    (request.headers.get('access-control-request-headers') ?? '')
      .toLowerCase()
      .split(',')
      .some((name) => name.trim() === WORKSPACE_LINK_HEADER)

  /**
   * Story 769: a browser asks before another origin's request with nothing that would let it in
   * to a workspace, so it is told the same whatever is there, and the request itself is refused.
   */
  const anyPreflight = (request: Request) => {
    const response = preflightResponse(formCors, request, ROUTE_METHODS.join(', '))
    response.headers.set('cache-control', PRIVATE_NO_STORE)
    return response
  }

  /** Story 724: who a workspace's access is, as a post's audit names them; a link's holder as the link. */
  async function posterOf(access: WorkspaceAccess): Promise<SitePoster> {
    if ('user' in access) {
      const user = await new UserRepository(db).byId(access.user)
      return { userKey: user?.key ?? null, userName: user?.name ?? null }
    }
    const link = await new WorkspaceLinkRepository(db).byId(access.link)
    const maker = link ? await new UserRepository(db).byKey(link.madeBy) : undefined
    return { userKey: null, userName: null, through: `a link made by ${maker?.name ?? 'someone'}` }
  }

  /** A request answered from a workspace's site, or with `drafts`, its preview (story 721). */
  async function inWorkspaceOf(
    workspace: { id: number; key: string },
    path: string,
    next: () => Promise<Response>,
    options: {
      /** Asked of its own site, whose public files are the workspace's (story 1221). */
      request?: Request
      drafts?: boolean
      hosted?: boolean
      poster?: () => Promise<SitePoster>
      byLink?: boolean
    } = {},
  ): Promise<Response> {
    const site = await workspaceSites.siteFor({ id: workspace.id, key: workspace.key })
    const scope = {
      ...site,
      ...(options.drafts ? { drafts: true } : {}),
      ...(options.hosted ? { hosted: true } : {}),
      ...(options.poster ? { poster: options.poster } : {}),
      ...(options.byLink ? { byLink: true } : {}),
    }
    const response = await workspaceSiteScope.run(scope, async () => {
      if (path === '/robots.txt')
        return new Response('User-agent: *\nDisallow: /\n', {
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        })
      if (path === '/sitemap.xml' || path.startsWith('/sitemap'))
        return new Response('Not Found', { status: 404 })
      // Its own stylesheets and scripts, as it has them (stories 377, 379).
      const area = path.startsWith('/css/')
        ? { prefix: 'stylesheets/', at: '/css/', type: 'text/css; charset=utf-8' }
        : path.startsWith('/scripts/')
          ? { prefix: 'scripts/', at: '/scripts/', type: 'text/javascript; charset=utf-8' }
          : undefined
      if (area) {
        const key = `${area.prefix}${decodeURIComponent(path.slice(area.at.length))}`
        const text = (await new WorkspaceFileRepository(db).held(workspace.id, key))?.text
        if (typeof text === 'string')
          return new Response(text, { headers: { 'content-type': area.type } })
      }
      const own =
        options.request &&
        (await servePublicFileOf(db, workspaceSchema, workspace.id, {
          method: options.request.method,
          path,
          backOfficePath: config.backOfficePath,
        }))
      return own ?? next()
    })
    // Never kept, never indexed, never the same as Main's.
    const headers = new Headers(response.headers)
    headers.set('cache-control', PRIVATE_NO_STORE)
    headers.set('x-robots-tag', 'noindex, nofollow')
    headers.delete('etag')
    headers.delete('last-modified')
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /** Removes each file nothing in the site names any more: not a media item, a page, or a workspace. */
  async function removeUnnamedFiles(urls: readonly string[]): Promise<void> {
    for (const url of urls) {
      const named = await db.q
        .selectFrom('property_value')
        .select('id')
        .where((eb) =>
          eb.or([eb('varchar_value', 'like', `%${url}%`), eb('text_value', 'like', `%${url}%`)]),
        )
        .limit(1)
        .execute()
      const owned = await new MediaAccessRepository(db).byUrl([url])
      if (named.length === 0 && !owned) await mediaFiles.remove(url)
    }
  }

  /** Whether a workspace's own values name a file (story 390). */
  async function heldByWorkspace(workspaceId: number, urls: readonly string[]): Promise<boolean> {
    for (const url of urls) {
      const rows = await db.q
        .selectFrom('property_value')
        .select('id')
        .where('workspace_id', '=', workspaceId)
        .where((eb) =>
          eb.or([eb('varchar_value', 'like', `%${url}%`), eb('text_value', 'like', `%${url}%`)]),
        )
        .limit(1)
        .execute()
      if (rows.length > 0) return true
    }
    return false
  }

  /** Whether a workspace's site serves a file only its values name: a link's holder, as a visitor will be. */
  async function servedThere(
    request: Request,
    site: { workspace?: { id: number }; byLink?: boolean },
    urls: readonly string[],
  ): Promise<boolean> {
    const id = site.workspace?.id
    if (id === undefined || !(await heldByWorkspace(id, urls))) return false
    if (!site.byLink) return true
    const items = await new MediaAccessRepository(db).inWorkspaces(urls)
    const nodeIds = items.flatMap((item) => (item.workspaceId === id ? [item.nodeId] : []))
    return mediaAccess.mayReadByLink(request, id, nodeIds)
  }

  /** Whether a workspace shows one of these files on a media item, its own or as it started from Main. */
  async function shownInWorkspace(
    workspaceId: number,
    key: string,
    urls: readonly string[],
  ): Promise<boolean> {
    const item = await (await historyRepository(db, 'media', workspaceId)).byKey(key)
    return item ? mediaFilesOf(item.values).some((file) => urls.includes(file.src)) : false
  }

  /**
   * Story 866: an open workspace showing one of these files on a media item that this
   * back-office user may open there, by the rules its Details are read by.
   */
  async function openedInWorkspace(
    request: Request,
    urls: readonly string[],
  ): Promise<{ id: number; key: string } | undefined> {
    const principal = await callerOf(siteRequestAsked.getStore() ?? request)
    if (!principal || !hasSection(principal, 'media')) return undefined
    if (!fallbackPermissions(principal.groups).has(MediaPermissions.Read)) return undefined
    for (const held of await new MediaAccessRepository(db).inWorkspaces(urls)) {
      const asked = new Request(request.url, { headers: { [WORKSPACE_HEADER]: held.workspaceKey } })
      const scope = await workspaceScope(asked, principal, { operationId: 'GetMediaById' })
      if (!scope || scope instanceof Response) continue
      const node = await new NodeRepository(db).byId(held.nodeId)
      if (!node || !(await maySeeMedia(db, principal, node, held.workspaceId))) continue
      if (await shownInWorkspace(held.workspaceId, node.key, urls))
        return { id: held.workspaceId, key: held.workspaceKey }
    }
    return undefined
  }

  /** Story 368: a preview link for a page its person may read, audited as them. */
  async function askForPreviewLink(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const asked = (await request.json().catch(() => ({}))) as {
      document?: unknown
      culture?: unknown
      workspace?: unknown
    }
    const document = typeof asked.document === 'string' ? asked.document : ''
    const culture = typeof asked.culture === 'string' && asked.culture ? asked.culture : null
    if (!UUID_PATTERN.test(document))
      return Response.json({ title: 'Name the page by its key' }, { status: 400 })
    const standing = await previewUser(db, { key: principal.id })
    const key = normaliseUuid(document)
    // Story 721: a link made in a workspace shows the workspace's draft, as one made in Main shows Main's.
    let workspace: Workspace | undefined
    if (asked.workspace !== undefined && asked.workspace !== null && asked.workspace !== '') {
      const found =
        typeof asked.workspace === 'string' && UUID_PATTERN.test(asked.workspace)
          ? await new WorkspaceRepository(db).byKey(asked.workspace)
          : undefined
      if (found?.state !== 'open' || !(await mayPreviewIn(found, principal)))
        return Response.json({ title: 'There is no such workspace' }, { status: 404 })
      workspace = found
    }
    if (!standing || !(await mayReadDraft(principal, document, workspace)))
      return Response.json({ title: 'You may not read this page' }, { status: 403 })
    const shown = workspace ? (await workspaceSites.siteFor(workspace)).cache : cache
    const published = await shown.byKey(key, culture)
    const page = workspace ? undefined : await (await draftCache()).byKey(key, culture)
    const expires = Date.now() + PREVIEW_LINK_SECONDS * 1000
    const token = signPreviewLink(previewSecret, {
      user: standing.id,
      stamp: standing.stamp,
      document: key,
      culture,
      expires,
      id: crypto.randomUUID(),
      ...(workspace ? { workspace: workspace.key } : {}),
    })
    const url = new URL(published?.url ?? `/${key}`, publicOrigin(request, config))
    url.searchParams.set(PREVIEW_LINK_PARAM, token)
    const said = culture ? `A preview link, for ${culture}` : 'A preview link'
    await recordAudit(db, {
      category: 'content',
      action: 'PreviewLink',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Document',
      entityKey: key,
      entityName: page?.name ?? published?.name ?? null,
      detail: workspace ? `${said}, in the workspace "${workspace.name}"` : said,
      ...clientAddress(request),
    })
    return Response.json(
      { url: url.toString(), expiresAt: new Date(expires).toISOString() },
      { headers: { 'cache-control': PRIVATE_NO_STORE } },
    )
  }

  /**
   * A link's first use (story 368): its token swapped for the cookie, once, and
   * the browser sent to the same address without it. A token that is spent,
   * expired or forged is dropped from the address the same way, with no cookie.
   */
  async function usePreviewLink(request: Request, url: URL): Promise<Response | undefined> {
    if (request.method !== 'GET' && request.method !== 'HEAD') return undefined
    const token = url.searchParams.get(PREVIEW_LINK_PARAM)
    if (token === null) return undefined
    const clean = new URL(url)
    clean.searchParams.delete(PREVIEW_LINK_PARAM)
    const location = cleanedAddress(clean)
    if (!location) return leavesTheSite()
    const headers = new Headers({
      location,
      'cache-control': PRIVATE_NO_STORE,
      'referrer-policy': 'no-referrer',
    })
    const claims = readPreviewLink(previewSecret, token)
    const standing = claims ? await previewUser(db, { id: claims.user }) : undefined
    if (
      claims &&
      standing?.stamp === claims.stamp &&
      (await new SingleUseTokens(db).use(PREVIEW_LINK_ISSUER, claims.id, new Date(claims.expires)))
    )
      headers.set(
        'set-cookie',
        previewLinkCookie(
          signPreviewCookie(previewSecret, {
            user: claims.user,
            stamp: claims.stamp,
            document: claims.document,
            culture: claims.culture,
            ...(claims.workspace ? { workspace: claims.workspace } : {}),
            expires: Date.now() + PREVIEW_LINK_COOKIE_SECONDS * 1000,
          }),
          config.secureCookies,
        ),
      )
    return new Response(null, { status: 303, headers })
  }

  const linkedPreviews = new WeakMap<Request, ReturnType<typeof readLinkedPreview>>()

  /**
   * Who a used link previews as, and which page: undefined once they may not, or it has run
   * out. Read once for each request.
   */
  function linkedPreview(request: Request) {
    const known = linkedPreviews.get(request)
    if (known) return known
    const link = readLinkedPreview(request)
    linkedPreviews.set(request, link)
    return link
  }

  /**
   * The used link that previews Main for a request, for as long as it shows its page's draft;
   * none on a workspace's address, whose previews are the workspace's.
   */
  async function mainPreviewLink(request: Request) {
    if (workspaceSiteScope.getStore() || !readCookie(request, PREVIEW_LINK_COOKIE)) return undefined
    const link = await linkedPreview(request)
    return link?.workspace ? undefined : link
  }

  /** Whether a request is made in Main's preview: an editor's, or a used preview link's, site-wide. */
  const previewsMain = async (request: Request): Promise<boolean> =>
    Boolean(
      (readCookie(request, PREVIEW_COOKIE) && (await editorOf(request))) ||
        (await mainPreviewLink(request)),
    )

  async function readLinkedPreview(request: Request) {
    const value = readCookie(request, PREVIEW_LINK_COOKIE)
    const claims = value ? readPreviewCookie(previewSecret, value) : undefined
    if (!claims) return undefined
    const standing = await previewUser(db, { id: claims.user })
    if (standing?.stamp !== claims.stamp) return undefined
    const identity = await auth.identityOf(claims.user)
    if (!identity) return undefined
    const principal = await principalFrom(identity)
    const workspace = claims.workspace
      ? await new WorkspaceRepository(db).byKey(claims.workspace)
      : undefined
    // One whose workspace has ended is told so where it is opened.
    if (
      (!claims.workspace || workspace?.state === 'open') &&
      !(await mayReadDraft(principal, claims.document, workspace))
    )
      return undefined
    return {
      principal,
      document: claims.document,
      culture: claims.culture,
      ...(claims.workspace ? { workspace: claims.workspace } : {}),
    }
  }

  /** Story 721: who may preview a workspace's drafts: its members, its approvers, an administrator. */
  async function mayPreviewIn(workspace: Workspace, principal: Principal): Promise<boolean> {
    return (
      mayUse(workspace, principal) ||
      principal.isAdmin ||
      (await workspacesApi.looksRound(principal, workspace)) ||
      (await workspacesApi.mayAct(principal, workspace))
    )
  }

  /** Whether two workspace keys, either absent for Main, name the same. */
  const sameWorkspaceKey = (a: string | undefined, b: string | undefined) =>
    (a ? normaliseUuid(a) : null) === (b ? normaliseUuid(b) : null)

  type PreviewPlace =
    | { workspace: Workspace; poster: () => Promise<SitePoster>; byLink: boolean }
    | { gone: true }
    | undefined
  const previewPlaces = new WeakMap<Request, Promise<PreviewPlace>>()

  /**
   * Story 721: the workspace whose drafts a preview shows, named by the cookie beside
   * Umbraco's or by a used preview link; `gone` once it is merged or discarded, or no
   * longer the person's to see; undefined for Main's. Read once for each request.
   */
  function previewPlaceOf(request: Request): Promise<PreviewPlace> {
    const known = previewPlaces.get(request)
    if (known) return known
    const place = findPreviewPlace(request)
    previewPlaces.set(request, place)
    return place
  }

  async function findPreviewPlace(request: Request): Promise<PreviewPlace> {
    const named = readCookie(request, PREVIEW_WORKSPACE_COOKIE)
    const linked = readCookie(request, PREVIEW_LINK_COOKIE)
    if (!named && !linked) return undefined
    const editor = readCookie(request, PREVIEW_COOKIE) ? await callerOf(request) : undefined
    let asked: { principal: Principal; workspace: string; link?: boolean } | undefined
    if (editor) {
      const claims = named ? readPreviewWorkspace(previewSecret, named) : undefined
      if (!claims) return undefined
      const standing = await previewUser(db, { key: editor.id })
      if (standing?.id !== claims.user || standing.stamp !== claims.stamp) return undefined
      asked = { principal: editor, workspace: claims.workspace }
    } else {
      const link = await linkedPreview(request)
      if (!link?.workspace) return undefined
      asked = { principal: link.principal, workspace: link.workspace, link: true }
    }
    const workspace = UUID_PATTERN.test(asked.workspace)
      ? await new WorkspaceRepository(db).byKey(asked.workspace)
      : undefined
    if (workspace?.state !== 'open' || !(await mayPreviewIn(workspace, asked.principal)))
      return { gone: true }
    const { principal, link } = asked
    // Story 724: a preview link's holder is the link, made by the person it previews as.
    const poster = async (): Promise<SitePoster> =>
      link
        ? { userKey: null, userName: null, through: `a preview link made by ${principal.name}` }
        : { userKey: principal.id, userName: principal.name }
    return { workspace, poster, byLink: link === true }
  }

  /** Story 721: the cookie naming the workspace a preview entered in the request's workspace shows. */
  const previewInWorkspace = {
    async enter(principal: Principal | undefined): Promise<string> {
      const workspace = currentWorkspace()
      const standing =
        principal && workspace ? await previewUser(db, { key: principal.id }) : undefined
      if (!workspace || !standing) return previewWorkspaceCookie(null, config.secureCookies)
      return previewWorkspaceCookie(
        signPreviewWorkspace(previewSecret, {
          user: standing.id,
          stamp: standing.stamp,
          workspace: workspace.key,
          expires: Date.now() + PREVIEW_WORKSPACE_SECONDS * 1000,
        }),
        config.secureCookies,
      )
    },
    exit: () => previewWorkspaceCookie(null, config.secureCookies),
  }

  /** The editor a site request comes from, read from the request as it was asked (story 446). */
  const editorOf = (request: Request) => callerOf(siteRequestAsked.getStore() ?? request)

  /** A site's own file or script, which a page loads, rather than a page. */
  const isSiteAsset = (pathname: string): boolean =>
    generatedScripts.has(pathname) ||
    pathname.startsWith(`${ANALYTICS_SCRIPT_PATH}/`) ||
    pathname === ISLAND_LOADER_PATH ||
    pathname === DEFERRED_LOADER_PATH ||
    pathname === DEFERRED_PATH ||
    pathname.startsWith(`${ISLANDS_PATH}/`) ||
    pathname === FORM_SCRIPT_PATH ||
    pathname === BUNDLE_SCRIPT_PATH ||
    pathname.startsWith('/css/') ||
    pathname.startsWith('/scripts/') ||
    pathname.startsWith('/media/') ||
    publicFiles.has(pathname)

  /**
   * Whether a used preview link opens a request on a closed site (story 446): its one
   * page and what that page loads, for as long as the link may. The link itself is
   * answered at the gate (story 486), never passed on.
   */
  async function previewLinkOpens(request: Request, url: URL): Promise<boolean> {
    if (!readCookie(request, PREVIEW_LINK_COOKIE)) return false
    const link = await linkedPreview(request)
    if (!link) return false
    if (isSiteAsset(url.pathname)) return true
    const byKey = UUID_PATH.exec(url.pathname)?.[1]
    const key = byKey ?? (await cache.resolve(url.host, url.pathname))?.content.key
    return key !== undefined && normaliseUuid(key) === normaliseUuid(link.document)
  }

  /** What a chain is carrying through one request (story 210). */
  interface ChainRun {
    request: Request
    original: URL
    /** The site's services for whoever asks. */
    site: () => SiteServices
    budget: MiddlewareBudget
    /** An editor's preview, in the back office's frame. */
    preview: boolean
    /** Main's preview through a used link: a preview to the site's code, a visitor otherwise. */
    linked: boolean
    /** Something read in the chain depends on who is asking. */
    personal: boolean
    /** What runs, asked for once: whatever is saved meanwhile, a request runs one set to its end. */
    chain: MiddlewareSet
    /** The route stage has run; a rewrite it made is not routed through it again. */
    routed: boolean
    /** Story 725: where the request was made, and what its middleware intercepted. */
    place: InterceptPlace
    intercepted: InterceptedOperation[]
    /** Story 805: which ran, in an editor's preview alone, and the report made of its page. */
    ran?: Set<AnyMiddleware>
    reported?: ReportedPage
    /** Story 803: what they write, where the page is drawn for its editor's Page tools. */
    lines?: LineRecorder
  }

  /** The chain round an editor's preview, for the report of a developer render in it. */
  const previewChain = new AsyncLocalStorage<ChainRun>()

  /** Story 805: what the middleware did to the answer, which is known once its report is kept. */
  async function reportMiddleware(
    reported: ReportedPage,
    { personal }: ChainRun,
    response: Response,
  ) {
    const { route } = reported.report
    if (!route) return keepReported(db, reported)
    const control = response.headers.get('cache-control')
    const visitor = sentAfter(route.visitor, {
      personal:
        personal ||
        response.headers
          .getSetCookie()
          .some((cookie) => !cookie.startsWith(`${ACTION_FLASH_COOKIE}=`)),
      // A preview's page is private until a middleware says otherwise.
      ...(control && control !== PRIVATE_NO_STORE ? { cacheControl: control } : {}),
    })
    await keepReported(
      db,
      reported,
      visitor === route.visitor ? undefined : { route: { ...route, visitor } },
    )
  }

  /** Story 725: a stage's middleware at the request's place; crombolo's own handling outside it. */
  const inMiddleware = (run: ChainRun, work: () => Promise<Response>) =>
    interceptIn(
      run.place,
      'the middleware',
      () => {
        const asking = () => askingAfter(work, afterMiddleware(run))
        return run.lines ? run.lines.run(asking) : asking()
      },
      run.intercepted,
      core.interception,
    )

  const outsideChain = <T>(work: () => T): T =>
    outsideInterception(() => outsideAfter(() => outsideLines(work)))

  /** Story 772: what a middleware gives `after()` has `site()`, and may send, as an action's has. */
  const afterMiddleware =
    ({ request, original, site }: ChainRun): AfterAsker =>
    (work) =>
      requestScope(
        {
          headers: request.headers,
          address:
            callerAddress(peers.get(request), request.headers.get('x-forwarded-for')) ?? 'unknown',
          host: original.host,
        },
        site,
        () =>
          withSiteWrites(
            { via: `middleware ${request.method} ${original.pathname}`, source: 'request' },
            work,
          ),
      )

  /**
   * Story 725: where a site request was made: a workspace's site or its preview, Main's preview
   * as the middleware chain reads it, or the live site.
   */
  async function requestPlace(request: Request): Promise<InterceptPlace> {
    const passed = orderVisits.get(request)
    if (passed)
      return {
        preview: true,
        workspace: passed.workspace?.name,
        ...(passed.workspace ? { workspaceKey: passed.workspace.key } : {}),
      }
    const site = workspaceSiteScope.getStore()
    const key = site?.workspace?.key
    const workspace = key
      ? ((await new WorkspaceRepository(db).byKey(key))?.name ?? key)
      : undefined
    const preview = Boolean(site?.drafts) || (await previewsMain(request))
    return { preview, workspace, ...(key ? { workspaceKey: key } : {}) }
  }

  /**
   * Story 738: where a cart checks out off the live site, which is where the code reading it
   * is, else where the request was made; undefined on the live site.
   */
  async function checkoutOffLive(cartId: string, culture: string): Promise<string | undefined> {
    const request = siteRequestAsked.getStore()
    const here = currentInterceptPlace()
    // Asked through the Delivery API, an app reading drafts is a preview too.
    const live = here
      ? isLivePlace(here)
      : !request || (!isPreview(request) && isLivePlace(await requestPlace(request)))
    if (live) return undefined
    return checkoutAddress(
      request ? originOf(request, config) : config.applicationUrl,
      cartId,
      culture,
    )
  }
  core.setCheckout(checkoutOffLive)
  core.setCacheHere(() => cache)
  core.setRendererHere(() => renderer)

  /**
   * Story 756: the same for a cart the Delivery API answers. An app previewing drafts, or a
   * workspace by its link, is not the browser that will follow the address, so the address
   * carries a pass for it. Who is asking has been checked before a cart is read.
   */
  async function checkoutForApp(cartId: string, culture: string): Promise<string | undefined> {
    const address = await checkoutOffLive(cartId, culture)
    const request = siteRequestAsked.getStore()
    const workspace = servingWorkspace()
    if (!address || !request) return address
    if (!isPreview(request) && !(workspace && request.headers.has(WORKSPACE_LINK_HEADER)))
      return address
    const pass = signOrderPass(previewSecret, {
      cart: cartId,
      ...(workspace ? { workspace: workspace.key } : {}),
      id: crypto.randomUUID(),
      expires: Date.now() + ORDER_PASS_SECONDS * 1000,
    })
    return checkoutAddress(originOf(request, config), cartId, culture, pass)
  }

  /** Story 756: who a pass, or the cookie a used one left, lets in to the checkout and its orders. */
  interface PassedVisit {
    visit: string
    workspace?: Workspace
    /** The pass being followed; none for an order's page. */
    pass?: OrderPass
  }
  const orderVisits = new WeakMap<Request, PassedVisit>()

  const passRefused = () =>
    new Response(ORDER_PASS_REFUSED, {
      status: 404,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': PRIVATE_NO_STORE,
        'referrer-policy': 'no-referrer',
      },
    })

  /**
   * Story 756: a checkout followed with a pass, or an order asked for by the browser that used
   * one, answered wherever it is asked: on a closed site or a workspace's host as on Main's.
   * Undefined for any other request, which goes on as it was: the pass is no preview and no way
   * in to anything else, and its cookie is sent nowhere else.
   */
  async function inOrderVisit(request: Request, url: URL): Promise<Response | undefined> {
    const token =
      url.pathname === SCRATCH_CHECKOUT_PATH ? url.searchParams.get(ORDER_PASS_PARAM) : null
    const key = url.pathname.startsWith(`${SCRATCH_ORDERS_PATH}/`)
      ? url.pathname.slice(SCRATCH_ORDERS_PATH.length + 1)
      : undefined
    const cookie = readCookie(request, ORDER_VISIT_COOKIE)
    if (token === null && !(key && cookie)) return undefined
    const kept = cookie ? readOrderVisit(previewSecret, cookie) : undefined
    const pass = token === null ? undefined : readOrderPass(previewSecret, token)
    if (token !== null && pass?.cart !== url.searchParams.get('cart')) return passRefused()
    const from = pass ?? kept
    if (!from) return undefined
    // Its own workspace, on its own host where workspaces have one, and Main's nowhere else.
    const named = workspaceHostsOf()?.parse(url.host)
    const workspace = from.workspace
      ? await new WorkspaceRepository(db).byKey(from.workspace)
      : undefined
    const here = from.workspace
      ? workspace?.state === 'open' && (!workspaceHostsOf() || named?.key === workspace.key)
      : !named
    if (!here) return pass ? passRefused() : undefined
    const visit = kept && sameWorkspaceKey(kept.workspace, from.workspace) ? kept.visit : undefined
    const at = { visit: visit ?? crypto.randomUUID(), workspace: workspace?.key ?? '' }
    // An order of a visit let in some other way is that visit's.
    if (key && !(await scratchRecord(db, at, 'order', key))) return undefined
    const seen = forSite(request)
    orderVisits.set(seen, {
      visit: at.visit,
      ...(workspace ? { workspace } : {}),
      ...(pass ? { pass } : {}),
    })
    const answered = () =>
      siteRequestAsked.run(request, () => scratch.asVisit(at, () => scratchOrders(seen, url)))
    const response = await asLinkHolder(
      request,
      url,
      await withInterceptedList(
        request,
        await (workspace ? inWorkspaceOf(workspace, url.pathname, answered) : answered()),
      ),
    )
    if (!pass) return response
    // The address still holds the pass, where the answer is no redirect away from it.
    const headers = new Headers(response.headers)
    headers.set('referrer-policy', 'no-referrer')
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /** Uses a pass; false when it was used before. */
  const usePass = (pass: OrderPass) =>
    new SingleUseTokens(db).use(ORDER_PASS_ISSUER, pass.id, new Date(pass.expires))

  /** Story 756: the app that previews the site, where its preview address says it is; none set, none. */
  function appAddress(culture: string | null): string | undefined {
    const { preview } = deliverySettings
    const template =
      previewUrlFor(deliverySettings, COMMERCE_CART_TYPE_ALIAS) ??
      Object.keys(preview.urls)
        .map((alias) => previewUrlFor(deliverySettings, alias))
        .find((url) => url !== undefined)
    if (!template) return undefined
    try {
      return new URL('/', fillPreviewUrl(template, { path: '/', id: '', culture, token: '' })).href
    } catch {
      return undefined
    }
  }

  /** Story 725: the cookie carrying what a request intercepted to the page it redirects to. */
  const carryIntercepted = (operations: readonly InterceptedOperation[]) =>
    interceptedCookie(formSecret, operations, config.secureCookies)

  /**
   * The files' middleware a request runs where the config lists `componentMiddleware()`: Main's,
   * or on a workspace's site and preview the workspace's own (story 771). It is asked before the
   * chain's time starts, and throws rather than leave one out.
   */
  const componentMiddlewareFor = async (): Promise<MiddlewareSet> => {
    const served = servingWorkspace()
    if (!served) return core.siteMiddleware.serving()
    const { name } = (await new WorkspaceRepository(db).byKey(served.key)) ?? { name: served.key }
    return workspaceMiddleware.setOf({ ...served, name })
  }

  /** Everything this request's chain runs, or undefined when nothing does. */
  async function chainFor(): Promise<MiddlewareSet | undefined> {
    if (!config.middleware) return undefined
    const chain = withComponents(config.middleware, await componentMiddlewareFor())
    return MIDDLEWARE_STAGES.some((stage) => hasMiddleware(chain[stage])) ? chain : undefined
  }

  /** A site request: the middleware chain around crombolo's own handling, when the site has one. */
  async function siteRequest(request: Request, url: URL): Promise<Response> {
    const linked = await usePreviewLink(request, url)
    if (linked) return linked
    let chain: MiddlewareSet | undefined
    try {
      chain = await chainFor()
    } catch (error) {
      return middlewareFailure(request, url, error)
    }
    if (!chain) return siteFiles(request)
    const { stamp } = chain
    const answer = () => middlewareStamp.run(stamp, () => chainedRequest(request, url, chain))
    return servingWorkspace() && workspaceProcesses ? inWorkspaceChain(request, answer) : answer()
  }

  /** Story 771: a chain with a workspace's middleware, which its process holds until all is sent. */
  async function inWorkspaceChain(
    request: Request,
    answer: () => Promise<Response>,
  ): Promise<Response> {
    const peer = peers.get(request)
    const address = callerAddress(peer, request.headers.get('x-forwarded-for'))
    const over = new AbortController()
    const sent = () => over.abort(new Error('The answer has been sent.'))
    const response = await middlewareFrom(
      {
        request,
        ...(address ? { address } : {}),
        member: async (asked, preview) =>
          (preview ? await members.visiting() : await members.session(asked))?.member,
        carry: (made) => {
          if (peer) peers.set(made, peer)
        },
        serve: (call, site) => serveMiddleware(request, call, site),
        sent: over.signal,
      },
      answer,
    )
    if (!response.body || request.method === 'HEAD') {
      sent()
      return response
    }
    return new Response(
      response.body.pipeThrough(
        new TransformStream({ flush: sent, cancel: sent } as Transformer<Uint8Array, Uint8Array>),
      ),
      response,
    )
  }

  const serveMiddleware = (request: Request, call: ServiceCall, site: () => SiteServices) =>
    answerService(
      {
        site,
        shop: core.commerceCache ?? null,
        extensionFields: core.extensionFields,
        culture: null,
        url: request.url,
        request: { headers: request.headers },
      },
      call,
    )

  async function chainedRequest(
    request: Request,
    url: URL,
    chain: MiddlewareSet,
  ): Promise<Response> {
    const editor = readCookie(request, PREVIEW_COOKIE) ? await editorOf(request) : undefined
    const preview = editor !== undefined
    const run: ChainRun = {
      request,
      original: url,
      site: chainSite(request, preview),
      budget: {
        remainingMs:
          config.middlewareTimeoutMs > 0 ? config.middlewareTimeoutMs : Number.POSITIVE_INFINITY,
      },
      preview,
      linked: Boolean(await mainPreviewLink(request)),
      personal: false,
      chain,
      routed: false,
      place: await requestPlace(request),
      intercepted: [],
      ...(preview ? { ran: new Set() } : {}),
      ...(editor && drawnForTools(request, editor) ? { lines: new LineRecorder() } : {}),
    }
    const answer = () =>
      inMiddleware(run, () =>
        runStage({
          stage: 'request',
          chain: chain.request,
          request,
          budget: run.budget,
          ran: run.ran,
          context: (current) => chainContext(current, run, {}),
          inner: (current) =>
            outsideChain(() => {
              assertSiteTarget(new URL(current.url), run)
              return siteFiles(current, run)
            }),
        }),
      )
    try {
      const response = await (preview ? previewChain.run(run, answer) : answer())
      if (run.reported) await reportMiddleware(run.reported, run, response)
      return await answerIntercepted(finishChain(response, run), run.intercepted, carryIntercepted)
    } catch (error) {
      return middlewareFailure(request, url, error)
    }
  }

  /** One of the scripts a site's pages load, answered alike on every node. */
  function siteScript(body: string): Response {
    return new Response(body, {
      headers: {
        'content-type': 'text/javascript; charset=utf-8',
        // Asked again each time at its plain address; `asset()` gives the one kept for a year (story 260).
        'cache-control': 'no-cache',
      },
    })
  }

  /** A generated script at its hashed address: the same bytes for as long as the address lasts. */
  function keptScript(body: string): Response {
    return new Response(body, {
      headers: {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    })
  }

  /**
   * Story 769: a request on a workspace's site or in its preview, answered by its own routes
   * and never by Main's in their place; undefined where none matches. One that changes
   * something is audited on the workspace, as a post to an action is.
   */
  async function workspaceRouted(
    request: Request,
    url: URL,
    served: { key: string },
  ): Promise<Response | undefined> {
    const workspace = await new WorkspaceRepository(db).byKey(served.key)
    if (!workspace) return undefined
    const silent = (message: string) => siteRoutes.problem(request, 503, { message })
    const table = await workspaceRoutes.tableOf(workspace)
    if (table.kind === 'unloaded')
      // A page or a file of its own answers as it can, and says itself what is wrong.
      return (await besideRoutes(url))
        ? undefined
        : silent(cannotAnswer(workspace.name, ROUTES_UNLOADED))
    const found = (table.kind === 'main' ? siteRoutes : table).match(url.pathname)
    if (!found) return undefined
    const place = await requestPlace(request)
    const address = callerAddress(peers.get(request), request.headers.get('x-forwarded-for'))
    const said = `The workspace "${workspace.name}" took longer than ${Math.round(config.routeTimeoutMs / 1000)} seconds to answer.`
    const answer = () =>
      routeFrom(
        {
          preview: place.preview,
          headers: withoutBackOfficeCookies(request.headers, names),
          ...(address ? { address } : {}),
          serve: (call, site) =>
            answerService(
              {
                site,
                shop: core.commerceCache ?? null,
                extensionFields: core.extensionFields,
                culture: null,
                url: request.url,
                request: { headers: request.headers },
              },
              call,
            ),
        },
        () =>
          siteRoutes.invoke(found.entry, request, url, found.params, {
            checks: true,
            place,
            late: () => silent(said),
            failed: (error) =>
              error instanceof WorkspaceSilentError ? silent(error.message) : undefined,
            counts: table.kind === 'own' ? table.counts : workspaceRoutes.countsOf(workspace.key),
          }),
      )
    const answered = await (found.entry.owner === SITE_ROUTE_OWNER
      ? withWorkspaceContent(workspace, answer)
      : answer())
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      const poster = (await workspaceSiteScope.getStore()?.poster?.()) ?? {
        userKey: null,
        userName: null,
      }
      await recordAudit(db, {
        category: 'content',
        action: 'RoutePosted',
        source: 'request',
        userKey: poster.userKey,
        userName: poster.userName,
        entityType: 'Workspace',
        entityKey: workspace.key,
        entityName: workspace.name,
        detail: `The route ${request.method} ${found.entry.route.path}${place.preview ? ', from a preview' : ''}${poster.through ? `, through ${poster.through}` : ''}`,
        ...clientAddress(request),
      })
    }
    return answered
  }

  /** Whether something other than a route answers an address: a page, or a stylesheet or script. */
  async function besideRoutes({ host, pathname }: URL): Promise<boolean> {
    if (/^\/(css|scripts)\//.test(pathname) || pathname === TAILWIND_PATH) return true
    if (splitHashedAddress(pathname)?.path === TAILWIND_PATH || UUID_PATH.test(pathname))
      return true
    return Boolean(await cache.resolve(host, pathname)) || (await isProductPage(host, pathname))
  }

  /** The site's stylesheets and scripts, or its pages. */
  async function siteFiles(request: Request, run?: ChainRun): Promise<Response> {
    const url = new URL(request.url)
    const pathname = url.pathname
    // A public file wins at its path (story 284), then a route (story 211); an
    // `api` node serves no site.
    if (config.role !== 'api') {
      if (request.method === 'GET' || request.method === 'HEAD') {
        const file = await publicFiles.serve(request, pathname)
        if (file) return file
        // Story 450: a File in the content tree, after `public/` and before routes.
        const item = await serveFileItem(request, url)
        if (item) return item
      }
      const served = servingWorkspace()
      const routed = await (served
        ? workspaceRouted(request, url, served)
        : siteRoutes.handle(request, url))
      if (routed) return routed
    }
    if (
      tailwind &&
      (pathname === TAILWIND_PATH || splitHashedAddress(pathname)?.path === TAILWIND_PATH)
    )
      return serveTailwind(request, pathname, tailwind)
    if (pathname.startsWith('/css/'))
      return serveSiteFile(request, config.stylesheetsDir, pathname, '.css')
    if (pathname.startsWith('/scripts/'))
      return serveSiteFile(request, config.scriptsDir, pathname, '.js')
    return renderSite(request, pathname, url.host, run)
  }

  /** The published File answering at an address, with a body to serve (story 450). */
  async function fileItemAt(_request: Request, url: URL): Promise<PublishedContent | undefined> {
    const found = await cache.resolve(url.host, url.pathname)
    const content = found?.content
    return content?.contentType.alias === FILE_CONTENT_TYPE_ALIAS && fileKindOf(content.name)
      ? content
      : undefined
  }

  /**
   * A File's answer (story 450): its draft's bytes to an editor previewing it,
   * else the published File's, cached as a page is and behind Public Access.
   * Undefined when no File answers here.
   */
  async function serveFileItem(request: Request, url: URL): Promise<Response | undefined> {
    const previewed = await previewFileItem(request, url)
    if (previewed) return previewed
    const content = await fileItemAt(request, url)
    if (!content) return undefined
    const member = (await members.session(request))?.member
    if ((await members.decide(content, member)).status !== 'allowed')
      return renderPage(request, url.pathname, url.host)
    const body = await fileBodyOf(content.name, content.value(FILE_BODY_ALIAS), mediaFiles.store)
    if (!body)
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
    const response = new Response(null, { headers: fileHeaders(body.kind) })
    if ((await members.decide(content, undefined)).status !== 'allowed') {
      response.headers.set('cache-control', PRIVATE_NO_STORE)
      return new Response(body.bytes, { headers: response.headers })
    }
    const ancestors = (await cache.navigation(content.culture)).ancestors(content)
    return cacheable(request, response, body.bytes, {
      lifetime: lifetimeFor(caching, {
        typeAlias: content.contentType.alias,
        value: (alias) => content.value(alias),
      }),
      tags: [content.key, ...ancestors.map((a) => a.key)],
      tagHeader: caching.tagHeader,
      checkFloor: caching.checkFloor,
    })
  }

  /** A File's draft, as a browser would show it, to an editor previewing it. */
  async function previewFileItem(request: Request, url: URL): Promise<Response | undefined> {
    // Story 721: in a workspace's preview, its draft; on its site, what would go live.
    const site = workspaceSiteScope.getStore()
    if (site && !site.drafts) return undefined
    const workspace = site?.drafts ? site.workspace : undefined
    const editor = readCookie(request, PREVIEW_COOKIE) ? await editorOf(request) : undefined
    const link = editor ? undefined : await linkedPreview(request)
    const principal = editor ?? link?.principal
    if (!principal) return undefined
    const place = await previewPlaceOf(siteRequestAsked.getStore() ?? request)
    if (place && 'gone' in place) return undefined
    const key =
      UUID_PATH.exec(url.pathname)?.[1] ??
      (await cache.resolve(url.host, url.pathname))?.content.key
    if (!key) return undefined
    if (link && normaliseUuid(key) !== normaliseUuid(link.document)) return undefined
    if (link && !sameWorkspaceKey(link.workspace, workspace?.key)) return undefined
    // A published page is no File, and its draft is read once, by the page's own preview.
    const published = await cache.byKey(key)
    if (published && !isFileTreeAlias(published.contentType.alias)) return undefined
    const draft = await draftModel(key, null, principal, workspace)
    if (!draft || !isFileTreeAlias(draft.contentTypeAlias)) return undefined
    const unkept = { 'cache-control': PRIVATE_NO_STORE }
    // A Folder, like a folder File, has nothing to show.
    const body =
      draft.contentTypeAlias === FILE_CONTENT_TYPE_ALIAS
        ? await fileBodyOf(
            draft.content.name,
            draft.content.value(FILE_BODY_ALIAS),
            mediaFiles.store,
          )
        : undefined
    if (!body) return new Response('Not Found', { status: 404, headers: unkept })
    const markdown = markdownPreview(body, readCookie(request, MARKDOWN_VIEW_COOKIE))
    if (markdown)
      return new Response(markdown.bytes, { headers: { ...markdown.headers, ...unkept } })
    return new Response(body.bytes, { headers: { ...fileHeaders(body.kind), ...unkept } })
  }

  /**
   * What a File's editor shows of it (story 450): where it answers, whether
   * something above it answers there instead, and whether it is the guide
   * agents read; `body` answers its last saved bytes, for the upload's preview.
   */
  async function fileItemDetails(key: string, part: string | undefined, principal: Principal) {
    const draft = await draftModel(key, null, principal, currentWorkspace())
    const unkept = { 'cache-control': PRIVATE_NO_STORE }
    // A File not saved yet has no address and nothing to say, which is not an error.
    if (!draft && part === undefined)
      return Response.json({ address: null, winner: null, agentsGuide: false }, { headers: unkept })
    if (draft?.contentTypeAlias !== FILE_CONTENT_TYPE_ALIAS)
      return new Response('Not Found', { status: 404 })
    if (part === 'body') {
      const body = await fileBodyOf(
        draft.content.name,
        draft.content.value(FILE_BODY_ALIAS),
        mediaFiles.store,
      )
      if (!body) return new Response('Not Found', { status: 404, headers: unkept })
      return new Response(body.bytes, { headers: { ...fileHeaders(body.kind), ...unkept } })
    }
    if (part !== undefined) return new Response('Not Found', { status: 404 })
    const published = draft.published ? draft.content.url : undefined
    const address =
      published && published !== '#' && !UUID_PATH.test(published) ? pathOf(published) : null
    const guide = config.remote.agentsGuide
    let guidePath: string | undefined
    try {
      guidePath = guide ? new URL(guide).pathname : undefined
    } catch {
      guidePath = undefined
    }
    return Response.json(
      {
        address,
        winner: address ? (fileWinner(address, fileWinners) ?? null) : null,
        agentsGuide: Boolean(address && guidePath && guidePath === address),
      },
      { headers: unkept },
    )
  }

  /** A rewrite stays on this site, among its own pages. */
  function assertSiteTarget(target: URL, run: ChainRun): void {
    if (target.origin !== run.original.origin)
      throw new MiddlewareError(
        'the middleware chain',
        `A rewrite goes to a path on this site, not to ${target.origin}.`,
      )
    if (
      target.pathname !== run.original.pathname &&
      !isSitePath(target.pathname, config.backOfficePath)
    )
      throw new MiddlewareError(
        'the middleware chain',
        `A rewrite cannot go to ${target.pathname}, which is not one of this site's pages.`,
      )
  }

  const chainSite = (request: Request, preview: boolean): (() => SiteServices) =>
    siteServicesFor(
      async () => (preview ? await members.visiting() : await members.session(request))?.member,
    )

  /** What a middleware is given: its cookies mark the answer personal when read. */
  function chainContext(
    request: Request,
    run: ChainRun,
    extra: { page?: PublishedContent; member?: Awaited<ReturnType<typeof members.resolve>> },
  ) {
    return {
      url: new URL(request.url),
      get cookies() {
        run.personal = true
        return requestCookies(request)
      },
      site: chainSite(request, run.preview),
      preview: run.preview || run.linked,
      signal: request.signal,
      ...extra,
    }
  }

  /** The chain's answer, kept private when it depended on who asked, and shown to an editor in preview. */
  function finishChain(response: Response, run: ChainRun): Response {
    const location = response.headers.get('location')
    if (run.preview && response.status >= 300 && response.status < 400 && location)
      return new Response(previewRedirectNotice(response.status, location), {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': PRIVATE_NO_STORE },
      })
    if (!run.personal && !response.headers.has('set-cookie')) return response
    const headers = new Headers(response.headers)
    headers.set('cache-control', PRIVATE_NO_STORE)
    headers.delete('etag')
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /** A workspace's page while no previews are drawn (story 699). */
  const pausedPreview = () =>
    new Response(previewsPausedPage(), {
      status: 503,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': PRIVATE_NO_STORE,
        'retry-after': '60',
      },
    })

  /** A middleware that failed: logged by name with a reference, and answered with the error page. */
  async function middlewareFailure(request: Request, url: URL, error: unknown): Promise<Response> {
    if (request.signal.aborted) return new Response(null, { status: 499 })
    const name = error instanceof MiddlewareError ? error.middleware : 'the middleware chain'
    const message = error instanceof Error ? error.message : String(error)
    const cause = error instanceof MiddlewareError ? error.cause : error
    if (cause instanceof PreviewsPausedError) return pausedPreview()
    const reference = requestReference()
    renderLog.error('Middleware {name} failed on {path}, reference {reference}: {detail}', {
      name,
      path: url.pathname,
      reference,
      detail: cause instanceof Error ? (cause.stack ?? message) : message,
    })
    return statusResponse(
      request,
      url.pathname,
      url.host,
      undefined,
      {
        status: 500,
        name: 'serverError',
        errors: [],
        reference,
        ...(config.errors.showDetails || error instanceof WorkspaceMiddlewareError
          ? {
              details: {
                message,
                ...(cause instanceof Error && cause.stack ? { stack: cause.stack } : {}),
              },
            }
          : {}),
      },
      { 'cache-control': PRIVATE_NO_STORE },
    )
  }

  /**
   * The audit entry for a successful write to one of Crombolo's own endpoints,
   * which the contract router does not see. docs/audit-log.md.
   */
  async function auditPluginWrite(request: Request, pathname: string): Promise<void> {
    const prefix = `${paths.pluginPath}/api/`
    if (request.method === 'GET' || request.method === 'HEAD') return
    if (!pathname.startsWith(prefix)) return
    // A host token changes nothing here: each one is a log line, not an entry.
    if (pathname === hostTokenPath) return
    // A content query is a POST that reads.
    if (pathname === contentQueryPath) return
    // Only a cookie in this browser.
    if (pathname === developerSwitchPath) return
    // Installs and removals write their own entry, with the package (story 194),
    // as do e-mail settings (story 340) and schema imports (story 342).
    if (bundleInstallPaths.has(pathname) || pathname.startsWith(`${jobsPath}/`)) return
    if (selfAudited.some((path) => pathname.startsWith(path))) return
    const principal = await authenticate(request)
    if (!principal) return
    const plan = pluginAuditPlan(request.method, pathname.slice(prefix.length))
    await recordAudit(db, {
      ...plan,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      ...clientAddress(request),
    })
  }

  /**
   * Story 543: the back office's own API, below `${paths.pluginPath}/api/`, in the order its
   * routes were tried. Each handler keeps its own test of the path, so one that doesn't apply
   * lets the next try.
   */
  const apiSeo: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Settings: what the repository has against what this site has.
    // Settings and not merely signed in, because the diff is the schema's full
    // text and a commit pushes it under this site's credentials — the same
    // authority `authorization.ts` demands for changing a type in the first place.
    // Non-contract: search and sharing settings (Settings) and a page's preview (any editor).
    if (pathname.startsWith(`${seoPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const rest = pathname.slice(seoPath.length)
      const answer = () => seo.handle(request, rest, principal)
      const response = await (rest === '/preview' || rest === '/type'
        ? inWorkspaceNamed(request, principal, rest === '/preview', answer)
        : answer())
      if (response) return response
    }
    return undefined
  }
  const apiPageSharing: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed in: whether a page's copies are shared (story 264).
    if (pathname.startsWith(`${pageSharingPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })
      const key = pathname.slice(pageSharingPath.length + 1)
      if (!UUID_PATTERN.test(key)) return new Response('Not Found', { status: 404 })
      return pageSharing(request, key, principal)
    }
    return undefined
  }
  const apiFileItem: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed in: a File's address and its draft's bytes (story 450).
    if (pathname.startsWith(`${fileItemPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })
      const [key, part] = pathname.slice(fileItemPath.length + 1).split('/')
      if (!key || !UUID_PATTERN.test(key)) return new Response('Not Found', { status: 404 })
      // Named in the address too, as a link carries no header.
      const named = new URL(request.url).searchParams.get('workspace') || workspaceHeaderOf(request)
      return inWorkspaceNamed(
        request,
        principal,
        true,
        () => fileItemDetails(key, part, principal),
        named,
      )
    }
    return undefined
  }
  const apiPreviewMember: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed in: which groups a preview renders as a member of (story 443).
    if (pathname === previewMemberPath) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return choosePreviewMember(request, principal)
    }
    return undefined
  }
  const apiDeveloperSwitch: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed in: the Page tools switch in preview (story 800).
    if (pathname !== developerSwitchPath) return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return switchDeveloperTools(request, principal)
  }
  const apiPreviewReport: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Content: what drew a page, for whoever asked for it (story 799), and without Code
    // what of it an editor is told (story 582).
    if (pathname.startsWith(`${previewReportPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return developerTools.report(principal, pathname.slice(previewReportPath.length + 1))
    }
    return undefined
  }
  const apiPreviewActivity: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Code: what the posts of one's own preview did (story 802).
    if (pathname !== previewActivityPath) return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return developerTools.activity(principal, {
      workspace: new URL(request.url).searchParams.get('workspace') ?? '',
      visit: readVisit(formSecret, readCookie(request, SCRATCH_COOKIE)),
    })
  }
  const apiPreviewAppPage: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Content: what an app's page in a preview is made of (story 827).
    if (pathname !== `${paths.pluginPath}/api/preview/app-page`) return undefined
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return appPageReport(request, principal)
  }
  const apiMediaAccess: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Media: who may read and change a media folder or item (story 196).
    if (pathname.startsWith(`${mediaAccessPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const response = await mediaAccess.handle(
        request,
        pathname.slice(mediaAccessPath.length),
        principal,
      )
      if (response) return response
    }
    return undefined
  }
  const apiGit: PluginApiHandler = async ({ request, pathname }) => {
    if (git && pathname.startsWith(`${gitPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      const response = await git.handle(request, pathname.slice(gitPath.length), principal)
      if (response) return response
    }
    return undefined
  }
  const apiCspReport: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in: every component, for a page's template picker.
    // Story 313: what the browser blocked on a back-office page, to the site's log.
    // Taken without signing in, as browsers send it; small, and rate limited.
    if (pathname === `${paths.pluginPath}/api/csp-report` && request.method === 'POST') {
      if (cspReports.take(clientAddress(request).ipAddress ?? 'unknown') !== undefined)
        return new Response(null, { status: 429 })
      const text = await request.text().catch(() => '')
      if (text.length > 10_000) return new Response(null, { status: 413 })
      try {
        const parsed = JSON.parse(text) as { 'csp-report'?: Record<string, unknown> }
        const report = parsed['csp-report'] ?? {}
        const blocked = String(report['blocked-uri'] ?? '')
        log.warning('The back office blocked {blocked}, under {directive}', {
          blocked: /^https?:/.test(blocked) ? new URL(blocked).origin : blocked.slice(0, 40),
          directive: String(report['violated-directive'] ?? report['effective-directive'] ?? ''),
        })
      } catch {
        return new Response(null, { status: 400 })
      }
      return new Response(null, { status: 204 })
    }
    return undefined
  }
  const apiTypes: PluginApiHandler = async ({ request, pathname }) => {
    // Story 500: page types, block types and compositions, in the folders they are in on disk.
    if (pathname.startsWith(`${paths.pluginPath}/api/types`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      // Story 854: Code opens the types under components/, and Members the member types.
      const code = hasSection(principal, 'code')
      const members = hasSection(principal, 'members')
      if (!code && !members) return new Response('Forbidden', { status: 403 })
      const action = pathname.slice(`${paths.pluginPath}/api/types`.length).replace(/^\//, '')
      const files = schemaFiles(config)
      const named = workspaceHeaderOf(request)
      const writable = config.schemaWritable && existsSync(config.schemaDir)
      const editable = writable && !contentFilesLocked(config) && code
      // They change while code is locked, and not where nothing is changed on the site.
      const membersOpen = members && config.contentEditing !== 'locked'
      const membersEditable = writable && membersOpen
      /**
       * Story 505: in a named workspace the tree and its moves are the workspace's own copy,
       * its rows built again from what moved.
       */
      const inOwnCopy = async (
        use: (own: SchemaFiles, workspace?: WorkspaceScope) => Promise<Response>,
      ): Promise<Response> => {
        if (!named) return use(files)
        const scope = await workspaceScope(request, principal, { operationId: 'CromboloTypeFiles' })
        if (scope instanceof Response) return scope
        const run = async () => {
          const workspace = currentWorkspace()
          if (!workspace) return use(files)
          // Story 901: what a publish that was running changed is in the copy it is made in.
          if (request.method !== 'GET') await workspaceSchema.follow(workspace)
          return inWorkspaceTypes(
            db,
            workspace,
            files,
            config.siteDir,
            (own) => use(own, workspace),
            (changed) => workspaceSchema.writeFiles(workspace, changed),
          )
        }
        const inTurn = request.method === 'GET' ? run : () => db.locks.withLock(Locks.Schema, run)
        return scope ? scope.run(inTurn) : inTurn()
      }
      if (action === '' && request.method === 'GET')
        return inOwnCopy(async (own, workspace) => {
          const { member, ...rows } = await definitionRows(db, own, workspace)
          return Response.json(
            {
              kinds: code ? await typeTree(db, own, workspace) : {},
              // Story 525: media types, member types and data types, each a row of the tree.
              rows: {
                ...(code ? rows : {}),
                // No workspace holds one (story 540), so none is made or arranged there.
                ...(members ? { member: { ...member, editable: membersEditable && !named } } : {}),
              },
              editable,
              creatable: editable,
              kindChangeable: editable,
              // In a workspace a folder is made by moving a type into it.
              foldersMade: !named,
            },
            { headers: { 'cache-control': 'no-store' } },
          )
        })
      // Story 501: a type's template and the file it is defined in, by its key.
      const own =
        /^(?:(media|member|data)\/)?([0-9a-f-]{36})\/(files|template|template\/check|template\/new|source|kind)$/i.exec(
          action,
        )
      if (own) {
        const [, of, key, part] = own as unknown as [string, SourceKind | undefined, string, string]
        if (of === 'member' ? !members : !code) return new Response('Forbidden', { status: 403 })
        const codeHere = code && !contentFilesLocked(config)
        const optionsIn = (at: SchemaFiles, workspace?: WorkspaceScope): TypeFilesOptions => ({
          db,
          workspace,
          schemaDir: at.schemaDir,
          componentsDir: at.componentsDir ?? config.componentsDir,
          templates: createTypeTemplateFiles({
            schemaDir: at.schemaDir,
            componentsDir: at.componentsDir ?? config.componentsDir,
            components: managementDeps.components as FileSystemPort,
            onChange: onViewsChange,
            readOnly: contentFilesLocked(config),
          }),
          may: {
            template: codeHere,
            type:
              (of === 'member' ? membersOpen : codeHere) &&
              (!existsSync(config.schemaDir) || config.schemaWritable),
            source: codeHere && existsSync(config.schemaDir) && config.schemaWritable,
          },
          readOnlyBecause: contentFilesLocked(config)
            ? 'locked'
            : existsSync(config.schemaDir) && !config.schemaWritable
              ? 'site'
              : code
                ? null
                : 'code',
          inWorkspace: Boolean(named),
          apply: async (change) => {
            const saved = await savedSynced(
              db,
              config,
              { nodeId: schema.nodeId, state: schema.nodeState },
              { ...change, redirects: true },
            )
            if ('failure' in saved)
              return { applied: false, reason: saved.failure.reason, problems: [] }
            const { report } = saved
            await afterSync(report)
            const older = report.action === 'skipped-older'
            return {
              applied: wasTaken(report),
              reason: older ? FILES_BEHIND : report.reason,
              problems: report.problems,
            }
          },
          by: principal.id,
        })
        const body = async () =>
          ((await request.json().catch(() => ({}))) as { content?: unknown }).content
        const answer = async (options: TypeFilesOptions): Promise<Response> => {
          const result = of
            ? part === 'files' && request.method === 'GET'
              ? await readSource(options, of, key)
              : part === 'source' && request.method === 'PUT'
                ? await saveTypeSource(options, key, await body(), of)
                : undefined
            : part === 'files' && request.method === 'GET'
              ? await readTypeFiles(options, key)
              : part === 'template/new' && request.method === 'POST'
                ? await newTypeTemplate(options, key)
                : part === 'template' && request.method === 'PUT'
                  ? await saveTypeTemplate(options, key, await body())
                  : part === 'template/check' && request.method === 'POST'
                    ? await saveTypeTemplate(options, key, await body(), true)
                    : part === 'source' && request.method === 'PUT'
                      ? await saveTypeSource(options, key, await body())
                      : part === 'kind' && request.method === 'GET'
                        ? await kindChoices(options, key)
                        : part === 'kind' && request.method === 'POST'
                          ? await (async () => {
                              const asked = (await request.json().catch(() => ({}))) as {
                                to?: unknown
                                template?: unknown
                              }
                              return changeKind(options, key, asked.to, asked.template)
                            })()
                          : undefined
          if (!result) return new Response('Method Not Allowed', { status: 405 })
          if (!result.ok)
            return Response.json(
              { message: result.message, ...(result.line ? { line: result.line } : {}) },
              { status: result.status },
            )
          return Response.json(result, { headers: { 'cache-control': 'no-store' } })
        }
        return inOwnCopy((at, workspace) => answer(optionsIn(at, workspace)))
      }
      if (action === 'tree-folders' || action === 'tree-move') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        if (!(body.of === 'member' || body.kind === 'member' ? membersEditable : editable))
          return new Response('Forbidden', { status: 403 })
        return inOwnCopy(async (own, workspace) => {
          const result = await typeTreeAction(action, request.method, body, {
            db,
            files: own,
            by: principal.id,
            inWorkspace: workspace !== undefined,
          })
          // Story 1004: a template moved is looked for where it is now.
          const arranged = action === 'tree-move' || request.method === 'PUT'
          if (result?.ok && arranged && !workspace && !isRowKind(body.of) && !isRowKind(body.kind))
            await onViewsChange(CONTENT_TYPES_DIR)
          return result ? folderResponse(result) : new Response('Not Found', { status: 404 })
        }).catch((error: unknown) => {
          // A workspace's files are written once its own copy is arranged.
          const failure = filesNotSaved(error)
          if (!failure) throw error
          return folderResponse({ ok: false, status: 'failed', message: failure.reason })
        })
      }
      return new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  const apiDictionary: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in: a dictionary item's words, for a `{#key}` chip (story 297).
    if (pathname.startsWith(`${paths.pluginPath}/api/dictionary/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const response = await handleDictionaryWords(
        request,
        pathname.slice(`${paths.pluginPath}/api/dictionary`.length),
        principal,
        { db, onChange: () => cache.invalidate(), nodeId: schema.nodeId, gate: pluginGate },
      )
      if (response) return response
    }
    return undefined
  }
  const apiCommerce: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in: what the commerce pickers ask the site's platform (story 566).
    const base = `${paths.pluginPath}/api/commerce`
    if (pathname !== base && !pathname.startsWith(`${base}/`)) return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return handleCommerceApi(request, pathname.slice(base.length), principal, {
      commerce: core.commerce,
      db: core.db,
      applicationUrl: config.applicationUrl,
    })
  }
  const apiSchemaImport: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in: import the schema files into this database. A GET
    // asks what would happen and changes nothing; a POST applies it. Never
    // automatic — see `importSchema`.
    if (pathname === `${paths.pluginPath}/api/schema-import`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      // It applies type and member type changes to the database, so it asks what both do.
      if (!mayChangeArea(principal, 'type') || !mayChangeArea(principal, 'memberType'))
        return new Response('Forbidden', { status: 403 })
      if (request.method !== 'GET' && request.method !== 'POST') {
        return new Response('Method Not Allowed', { status: 405 })
      }
      const dryRun = request.method === 'GET'
      const result = await importSchema(db, config, schema, { dryRun })
      if (!dryRun) await afterSync(result.report)
      if (!dryRun) {
        log.info('{user} imported the schema: {action}, {classification}', {
          user: principal.userName,
          action: result.report?.action ?? 'nothing to do',
          classification: result.classification,
        })
      }
      return Response.json({
        dryRun,
        classification: result.classification,
        materialised: result.materialised,
        action: result.report?.action,
        reason: result.report?.reason,
        findings: result.findings,
        state: { version: schema.nodeState.version, revision: schema.nodeState.revision },
      })
    }
    return undefined
  }
  const apiTailwindClasses: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in (story 452): the classes the view editor completes,
    // with their CSS and colours, and the variants; none when Tailwind is off.
    if (pathname === `${paths.pluginPath}/api/tailwind-classes`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })
      return tailwindClassesResponse(request, tailwind)
    }
    return undefined
  }
  const apiEditorTypes: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, signed-in: the declarations the view editor type-checks a
    // template against — `@crombolo/render`'s own sources and the schema's
    // generated content types; in a workspace, its own (story 1357).
    //
    // Signed in and not Settings, although only Settings can open a template:
    // this is the same vocabulary of type and property aliases that the content
    // editor in front of every backoffice user already shows them.
    if (pathname === `${paths.pluginPath}/api/editor-types`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })
      const shared = { schemaDir: config.schemaDir, writable: false }
      return inDesignerPlace(request, principal, 'GetPartialViewByPath', shared, async (place) => {
        const body = JSON.stringify({
          libs: await editorTypeLibs({
            schemaDir: place.schemaDir,
            componentsDir: place.componentsDir,
            ...(place.inWorkspace ? { components: await componentFilesOf(place) } : {}),
          }),
          jsxImportSource: siteJsxImportSource(config.siteDir),
        })
        // Revalidated on every open rather than kept: the generated types follow
        // the schema, which a colleague may have changed since this tab was
        // opened. The tag spares the megabyte of React and CSS types when nothing
        // has.
        const etag = `"${Bun.hash(body).toString(36)}"`
        const headers = { 'cache-control': 'private, no-cache', etag }
        if (request.headers.get('if-none-match') === etag)
          return new Response(null, { status: 304, headers })
        return new Response(body, {
          headers: { ...headers, 'content-type': 'application/json' },
        })
      })
    }
    return undefined
  }
  const apiBundle: PluginApiHandler = async ({ request, url, pathname }) => {
    /**
     * A bundle's own endpoints, below `api/bundle/<id>/`.
     *
     * Authentication happens here and authorisation happens in the registry
     * against the section the bundle declared, so a bundle never sees an
     * anonymous request and cannot widen its own access. `undefined` means no
     * bundle claims the path, which falls through to the 404 below.
     */
    if (bundles && pathname.startsWith(bundles.basePath)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const answered = await bundles.handle(
        forSite(request),
        url,
        principal,
        siteRoutes.invoke,
        async () => seesInbox(principal, await involved(principal)),
      )
      if (answered) return answered
    }
    return undefined
  }
  const apiSite: PluginApiHandler = async ({ request, url, pathname }) => {
    // Story 431: the site's own back-office routes, below its section, as the user.
    const siteApi = `${paths.pluginPath}/api/site/`
    if (config.backoffice && pathname.startsWith(siteApi)) {
      const found = matchSiteBackOfficeRoute(config.backoffice, pathname.slice(siteApi.length))
      if (found) {
        const principal = await authenticate(request)
        if (!principal) return new Response('Unauthorized', { status: 401 })
        if (found.grant && !hasSection(principal, found.grant as AreaName))
          return new Response('Forbidden', { status: 403 })
        if (!found.route) return new Response('Not Found', { status: 404 })
        return siteRoutes.invoke(
          { route: found.route as SiteRoute, owner: SITE_BACKOFFICE_OWNER },
          forSite(request),
          url,
          found.params,
          { checks: false, extra: { principal }, site: siteServicesFor.asUser(principal) },
        )
      }
    }
    return undefined
  }
  const apiExtensions: PluginApiHandler = async ({ request, url, pathname }) => {
    /**
     * Non-contract: the Packages section's marketplace, installed list and
     * install. There is no operation in the contract for any of it — Umbraco's
     * marketplace is an iframe — so this is ours, and it answers to the
     * Packages section exactly as the operations beside it would.
     */
    // Extensions (`/api/extensions/`), and the same at `/api/bundles/`, as it was.
    const extensionsApi = [
      `${paths.pluginPath}/api/extensions/`,
      `${paths.pluginPath}/api/bundles/`,
    ].find((prefix) => pathname.startsWith(prefix))
    if (extensionsApi) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      // Story 459: which extension owns a page or type, for the line where it is edited.
      const owned = /^owner\/([0-9a-f-]{36})$/i.exec(pathname.slice(extensionsApi.length))
      if (owned && request.method === 'GET') return answerOwner(db, owned[1] as string)
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      const action = pathname.slice(extensionsApi.length)

      if (action === 'marketplace' && request.method === 'GET') {
        return Response.json({
          url: marketplace.url(),
          keyword: config.packageKeyword,
          appliesContent: config.applyBundleContentOnInstall,
          mayGrant: mayGrant(principal.isAdmin),
          installs: config.runtimeInstalls || handler !== undefined,
          installsElsewhere:
            config.runtimeInstalls || handler ? null : (config.installsElsewhere ?? null),
          ...(handler ? { jobs: await bundleAdmin.jobs(), mayInstall: principal.isAdmin } : {}),
          ...(await marketplace.search(url.searchParams.get('q') ?? undefined)),
        })
      }

      // A created bundle's package, downloaded from the Created view with or
      // without its media files (story 195), on the session cookie the
      // plugin's endpoints use rather than the contract's bearer token.
      const download = /^created\/([0-9a-f-]{36})\/download$/i.exec(action)
      if (download && request.method === 'GET') {
        const built = await managementDeps.packages?.build(download[1] as string, {
          withMedia: url.searchParams.get('withMedia') === 'true',
          person: principal,
        })
        if (!built) return new Response('Not Found', { status: 404 })
        if ('refused' in built) return Response.json({ message: built.refused }, { status: 403 })
        return new Response(built.bytes, {
          headers: {
            'content-type': built.contentType,
            'content-disposition': `attachment; filename="${built.fileName}"`,
            [DRAFTS_IN_IT_HEADER]: String(built.drafts),
            [MEMBERS_LEFT_OUT_HEADER]: String(built.membersLeftOut),
          },
        })
      }

      // A created bundle's npm name and version: not in Umbraco's definition, so
      // not in the contract, and set from the Created view beside it.
      const created = /^created\/([0-9a-f-]{36})\/package$/i.exec(action)
      if (created) {
        const id = created[1] as string
        if (request.method === 'GET') {
          const found = await readCreatedBundlePackage(db, id)
          return found ? Response.json(found) : new Response('Not Found', { status: 404 })
        }
        if (request.method === 'PUT') {
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
          const outcome = await writeCreatedBundlePackage(db, id, body)
          return Response.json(outcome, { status: outcome.ok ? 200 : 400 })
        }
      }

      // A created bundle's forms, workflows and user groups (story 226): the
      // site's files to choose from, what a choice brings, and the choice.
      if (action === 'schema' && request.method === 'GET')
        return Response.json(schemaPickChoices(config.schemaDir, config.componentsDir))
      if (action === 'schema/carried' && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        return Response.json({
          carried: carriedSchemaPicks(config.schemaDir, schemaPicksOf(body), config.componentsDir),
        })
      }
      const picked = /^created\/([0-9a-f-]{36})\/schema$/i.exec(action)
      if (picked) {
        const id = picked[1] as string
        if (request.method === 'GET') {
          const found = await readSchemaPicks(db, id)
          return found ? Response.json(found) : new Response('Not Found', { status: 404 })
        }
        if (request.method === 'PUT') {
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
          const saved = await writeSchemaPicks(db, id, body)
          return saved ? Response.json(saved) : new Response('Not Found', { status: 404 })
        }
      }

      // Story 328: the data a removed extension left, deleted on its own, an administrator's.
      if (action === 'drop-left-data' && request.method === 'POST') {
        if (!principal.isAdmin)
          return Response.json(
            { ok: false, message: 'An administrator deletes what an extension left.' },
            { status: 403 },
          )
        const body = (await request.json().catch(() => ({}))) as { id?: unknown }
        const { status, ...outcome } = await bundleAdmin.dropLeftData(
          actorOf(principal, request),
          typeof body.id === 'string' ? body.id : '',
        )
        return Response.json(outcome, { status })
      }

      // Story 327: what one extension did, newest first, its counts, and the same as a file.
      const watching = activityPath(action)
      if (watching && request.method === 'GET')
        return answerActivity(
          db,
          { flush: () => core.activity.flush(), days: config.extensionActivityDays },
          watching.id,
          watching.part,
          url.searchParams,
        )

      // What this person may grant at each level here (story 324): the panel shows the button, the sentence or the snippet.
      const granting = mayGrant(principal.isAdmin)
      if (action === 'installed' && request.method === 'GET')
        return Response.json({
          ...(await bundleAdmin.installed({ request, principal })),
          mayGrant: granting,
          ...(handler ? { mayInstall: principal.isAdmin } : {}),
        })
      // Story 824: what the site's host carries out, and ending one it has gone silent on.
      if (action === 'jobs' && request.method === 'GET')
        return Response.json({ items: await bundleAdmin.jobs(), mayInstall: principal.isAdmin })
      if (action === 'give-up' && request.method === 'POST') {
        if (!principal.isAdmin)
          return Response.json(
            { ok: false, message: 'An administrator installs and removes extensions.' },
            { status: 403 },
          )
        const body = (await request.json().catch(() => ({}))) as { id?: unknown }
        const { status, ...outcome } = await bundleAdmin.giveUp(
          actorOf(principal, request),
          typeof body.id === 'string' ? body.id : '',
        )
        return Response.json(outcome, { status })
      }
      // Story 459: what an upgrade replaces that this site changed, before it runs.
      const upgrading = /^installed\/(.+)\/upgrade$/.exec(action)
      if (upgrading && request.method === 'GET') {
        const changes = await bundleAdmin.upgradePreview(decodeURIComponent(upgrading[1] as string))
        return changes ? Response.json(changes) : new Response('Not Found', { status: 404 })
      }

      // Where a version was built, for the Install panel before anything is
      // installed (story 060), and whether this site would take it.
      if (action === 'signature' && request.method === 'GET') {
        const name = url.searchParams.get('name') ?? ''
        const version = url.searchParams.get('version') ?? undefined
        const inspected = await marketplace.inspect(name, version)
        if (!inspected.ok) return Response.json({ ok: false, message: inspected.message })
        return Response.json({
          ok: true,
          version: inspected.version,
          provenance: inspected.provenance,
          refused: provenanceProblem(inspected.provenance, config.bundlePolicy) ?? null,
          policy: config.bundlePolicy,
        })
      }

      if ((action === 'install' || action === 'uninstall') && request.method === 'POST') {
        // Installing or removing code is an administrator's, as granting it is (story 324).
        if (!principal.isAdmin)
          return Response.json(
            { ok: false, message: 'An administrator installs and removes extensions.' },
            { status: 403 },
          )
        const body = (await request.json().catch(() => ({}))) as {
          name?: unknown
          version?: unknown
          applyContent?: unknown
          grant?: unknown
          settings?: unknown
          dropData?: unknown
          dropContent?: unknown
        }
        const name = typeof body.name === 'string' ? body.name : ''
        const actor = actorOf(principal, request)
        const outcome =
          action === 'install'
            ? await bundleAdmin.install(actor, {
                name,
                version: typeof body.version === 'string' ? body.version : undefined,
                applyContent: body.applyContent !== false,
                grant: Array.isArray(body.grant)
                  ? body.grant.filter((p): p is string => typeof p === 'string')
                  : [],
                settings: settingsIn(body.settings),
              })
            : // Story 328: its data and the content it added are kept unless asked.
              await bundleAdmin.uninstall(actor, name, {
                dropData: body.dropData === true,
                dropContent: body.dropContent === true,
              })
        log.info('{user} {action} the package {name}: {outcome}', {
          user: principal.email,
          action: action === 'install' ? 'installed' : 'removed',
          name,
          outcome: outcome.ok ? 'ok' : outcome.message,
        })
        return Response.json(outcome, { status: outcome.ok ? 200 : 400 })
      }

      // Story 225: a bundle wired in the config is approved by it; an
      // administrator can disable one, and enable it again.
      if ((action === 'disable' || action === 'enable') && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as { id?: unknown }
        const { status, ...outcome } = await bundleAdmin.setEnabled(
          actorOf(principal, request),
          typeof body.id === 'string' ? body.id : '',
          action === 'enable',
        )
        return Response.json(outcome, { status })
      }

      // Story 310: an extension's settings, those the config does not lock, administrators only.
      if (action === 'settings' && request.method === 'POST') {
        if (!principal.isAdmin)
          return Response.json(
            { ok: false, message: "Only an administrator changes an extension's settings." },
            { status: 403 },
          )
        const body = (await request.json().catch(() => ({}))) as { id?: unknown; values?: unknown }
        const values =
          body.values && typeof body.values === 'object' && !Array.isArray(body.values)
            ? (body.values as Record<string, unknown>)
            : {}
        const { status, ...outcome } = await bundleAdmin.setSettings(
          actorOf(principal, request),
          typeof body.id === 'string' ? body.id : '',
          values,
          { request, principal },
        )
        return Response.json(outcome, { status })
      }

      // Story 316: the keys and builds this site trusts to sign site bundles, administrators only.
      const signerId = /^signers\/([0-9a-f-]{36})$/i.exec(action)?.[1]
      if (action === 'signers' || signerId) {
        if (!principal.isAdmin)
          return Response.json(
            { ok: false, message: 'Only an administrator manages trusted signers.' },
            { status: 403 },
          )
        const signers = createTrustedSignersAdmin(db, config, {
          checks: { extensions, grants: bundleGrants, changed: core.extensionChanged },
        })
        const actor = { ...actorOf(principal, request), source: 'request' as const }
        if (action === 'signers' && request.method === 'GET')
          return Response.json({ items: await signers.list() })
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
        const outcome =
          action === 'signers' && request.method === 'POST'
            ? await signers.add(actor, body)
            : signerId && request.method === 'PUT'
              ? await signers.rename(actor, signerId, body.name)
              : signerId && request.method === 'DELETE'
                ? await signers.remove(actor, signerId)
                : undefined
        if (!outcome) return new Response('Method Not Allowed', { status: 405 })
        return outcome.ok
          ? Response.json(outcome)
          : Response.json({ ok: false, message: outcome.message }, { status: outcome.status })
      }

      // Story 309: granting an installed extension what it asks for, administrators only: the
      // admin's one refusal says so, for every level and every way in (story 324).
      if (action === 'grant' && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as {
          id?: unknown
          grant?: unknown
        }
        const { status, ...outcome } = await bundleAdmin.grant(
          actorOf(principal, request),
          typeof body.id === 'string' ? body.id : '',
          {
            grant: Array.isArray(body.grant)
              ? body.grant.filter((p): p is string => typeof p === 'string')
              : [],
          },
        )
        return Response.json(outcome, { status })
      }

      return new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  /** Story 178: a host token for the person, counted against their rate; undefined without a host or past it. */
  async function hostTokenFor(principal: Principal): Promise<string | undefined> {
    if (!config.host || hostTokens.blocked(principal.id)) return undefined
    hostTokens.fail(principal.id)
    const token = await issueHostToken(config.host, {
      user: { key: principal.id, name: principal.name },
      groups: principal.groups.map((group) => group.alias),
      sections: principal.allowedSections,
      site: {
        name: config.siteName,
        nodeId: schema.nodeId,
        url: config.applicationUrl || undefined,
      },
      ...(await hostIdentityOf(principal.id)),
    })
    log.info('Issued a host token to {user} for {host}', {
      user: principal.email,
      host: config.host.origin,
    })
    return token
  }
  // Story 554: the site's own live-site handlers share one token per person while it is fresh.
  const handlerHostToken = reusedHostTokens(hostTokenFor)
  const apiHostToken: PluginApiHandler = async ({ request, pathname }) => {
    /**
     * Non-contract: whether this site can send e-mail, and what is unavailable
     * because it cannot.
     *
     * Any signed-in user may ask, because the features it gates are spread
     * across sections — invitations live in Users, the explanation belongs
     * wherever someone finds the option missing. The provider's `description`
     * is deliberately left out: for a custom adapter it is an internal URL.
     */
    // Story 178: the back office vouches for its user to the host's own service.
    if (pathname === hostTokenPath) {
      if (!config.host) return new Response('Not Found', { status: 404 })
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
      if (!isSameOrigin(request, config.applicationUrl || undefined))
        return new Response('Forbidden', { status: 403 })
      // The person as they stand now: an ended session, a lock-out or a
      // disabled account resolves to nobody.
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const token = await hostTokenFor(principal)
      if (!token)
        return new Response('Too Many Requests', { status: 429, headers: { 'retry-after': '60' } })
      return Response.json(
        { token, expiresIn: HOST_TOKEN_SECONDS },
        { headers: { 'cache-control': 'no-store' } },
      )
    }
    return undefined
  }
  const apiMemberManager: PluginApiHandler = async ({ request, pathname }) => {
    // Story 445: who keeps a member, and the member handed back to the site by them.
    const manager = new RegExp(`^${paths.pluginPath}/api/members/([^/]+)/manager$`).exec(pathname)
    if (manager) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const key = decodeURIComponent(manager[1] as string)
      // Story 444: who keeps a member is the other site's to say, when it holds them.
      return membersSource
        ? membersSourceApi.manager(request, principal, key)
        : memberManagerApi.handle(request, principal, key)
    }
    return undefined
  }
  const apiMembersSource: PluginApiHandler = async ({ request, pathname }) => {
    // Story 444: where members are kept and whether it answers; a group's rules here.
    if (pathname === membersSourcePath && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return membersSourceApi.status(principal)
    }
    return undefined
  }
  // Story 545: the live site's state for the switcher; a check only when asked, an extension first.
  const apiLiveSite: PluginApiHandler = async ({ request }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const reach = core.liveSite
    // No content rather than 404: the back office asks on every load, and a 404 is logged as an error.
    if (!reach) return new Response(null, { status: 204 })
    const checking = request.method === 'POST'
    if (
      checking &&
      !mayOpenLiveSide(
        principal,
        (await readyExtensions()).flatMap((extension) => extension.bundle.field.sections ?? []),
      )
    )
      return new Response('Forbidden', { status: 403 })
    const answers = firstAnswers([
      ...(config.backoffice?.liveSite
        ? [
            await liveSiteAnswersOf(config.backoffice.liveSite, (signal) => ({
              principal,
              signal,
              hostToken: () => handlerHostToken(principal),
            })),
          ]
        : []),
      ...((await bundles?.liveSiteAnswers(principal, request)) ?? []),
    ])
    const outcome = checking && !answers.state ? await reach.check() : reach.outcome()
    return Response.json(liveSiteStatus(reach.site.names, outcome, answers), {
      headers: { 'cache-control': 'no-store' },
    })
  }
  // Story 546: the live site's pages and media, read-only, as this site's rights allow.
  const livePublished = core.liveSite
    ? createLivePublished({ db, reach: core.liveSite })
    : undefined
  const apiLive: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!livePublished) return new Response('Not Found', { status: 404 })
    const rest = pathname.slice(`${pluginApiPrefix}live/`.length)
    return livePublished.handle(request, url, principal, rest)
  }
  // Story 548: the files the live site received, and a copy of one added to this site's media.
  const liveReceived = core.liveSite
    ? createLiveReceived({
        db,
        reach: core.liveSite,
        siteName: config.siteName,
        scope: (request, principal) =>
          workspaceScope(request, principal, { operationId: 'PostMedia' }),
        media: { shared: core.operations.media, in: (w) => core.operations.mediaIn(w) },
        files: () => mediaFiles,
      })
    : undefined
  const apiLiveReceived: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!liveReceived) return new Response('Not Found', { status: 404 })
    const rest = pathname.slice(`${pluginApiPrefix}live/`.length)
    return (
      (await liveReceived.handle(request, url, principal, rest)) ??
      Response.json({ code: 'not-found', title: 'There is nothing here' }, { status: 404 })
    )
  }
  // Story 549: Custom tables, this site's tables and, through its client, the live site's.
  const dataApi = createDataApi({
    db,
    source: siteTables,
    ...(core.liveSite ? { reach: core.liveSite } : {}),
    siteName: config.siteName,
  })
  const apiData: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return dataApi.handle(request, url, principal, pathname.slice(pluginApiPrefix.length))
  }
  const apiMemberGroupRules: PluginApiHandler = async ({ request, pathname }) => {
    const rules = memberGroupRules.exec(pathname)
    if (rules && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return membersSourceApi.groupRules(principal, decodeURIComponent(rules[1] as string))
    }
    return undefined
  }
  const apiMemberSignIns: PluginApiHandler = async ({ request, pathname }) => {
    // Story 432: the identity providers a member signs in with, to whoever holds Members; the
    // provider's id for them only to Sensitive data. Story 448: as the site that holds them knows them.
    const signIns = new RegExp(
      `^${paths.pluginPath}/api/members/([0-9a-fA-F-]{36})/sign-ins$`,
    ).exec(pathname)
    if (signIns && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'members')) return new Response('Forbidden', { status: 403 })
      const sensitive = hasAccessToSensitiveData(principal.groups ?? [])
      const key = signIns[1] as string
      try {
        const found = membersSource
          ? await membersSource.members.signIns(key)
          : await localMemberLookup(db, config, () => email).signIns(key)
        const items = found.map(({ subject, ...login }) => ({
          ...login,
          ...(sensitive && subject !== undefined ? { subject } : {}),
        }))
        return Response.json({ items }, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        const answered = membersSourceResponse(error)
        if (answered) return answered
        throw error
      }
    }
    return undefined
  }
  const apiEmail: PluginApiHandler = async ({ request, pathname }) => {
    // Story 602: the Settings cards whose feature needs a secret that is not set.
    if (pathname === `${paths.pluginPath}/api/settings-attention` && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      return Response.json({
        items: settingsAttention({
          email: emailAvailability(email),
          commerce: config.commerce,
          siteSearch: searchProvidersOf(db).site,
          analytics: config.analytics.tools,
          secretKey: config.secretKey,
        }),
      })
    }
    if (pathname === `${paths.pluginPath}/api/email` && request.method === 'GET') {
      if (!(await authenticate(request))) return new Response('Unauthorized', { status: 401 })
      const status = emailAvailability(email)
      return Response.json({
        available: status.available,
        provider: status.provider,
        reason: status.reason,
        affects: status.affects,
        canSendUserLinks: canSendUserLinks(),
        canSendNotifications: emailReady(email),
      })
    }
    return undefined
  }
  const apiSchemaTransfer: PluginApiHandler = async ({ request, pathname }) => {
    // Story 342: Settings → Schema, administrators only. An upload waits for
    // approval on the Upgrades and imports dashboard; nothing changes until it is applied.
    const schemaAction = /^\/api\/schema-transfer\/(export|import|import\/apply)$/.exec(
      pathname.slice(paths.pluginPath.length),
    )?.[1]
    if (pathname.startsWith(paths.pluginPath) && schemaAction) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!principal.isAdmin)
        return Response.json(
          { ok: false, message: 'Only an administrator imports or exports the schema.' },
          { status: 403 },
        )
      const actor = actorOf(principal, request)
      if (schemaAction === 'export' && request.method === 'GET')
        return new Response(schemaTransfer.exportZip(), {
          headers: {
            'content-type': 'application/zip',
            'content-disposition': 'attachment; filename="schema.zip"',
            'cache-control': PRIVATE_NO_STORE,
          },
        })
      if (schemaAction === 'import' && request.method === 'GET')
        return Response.json({
          pending: (await schemaTransfer.pending()) ?? null,
          writable: config.schemaWritable,
        })
      let outcome: Awaited<ReturnType<typeof schemaTransfer.discard>> | undefined
      if (schemaAction === 'import' && request.method === 'POST') {
        const length = Number(request.headers.get('content-length') ?? 0)
        if (length > UPLOAD_LIMITS.maxUploadBytes)
          return Response.json(
            { ok: false, message: 'That file is too large to be a schema.' },
            { status: 413 },
          )
        const name = new URL(request.url).searchParams.get('name') ?? 'schema.zip'
        outcome = await schemaTransfer.upload(
          actor,
          name,
          new Uint8Array(await request.arrayBuffer()),
        )
      } else if (schemaAction === 'import' && request.method === 'DELETE')
        outcome = await schemaTransfer.discard(actor)
      else if (schemaAction === 'import/apply' && request.method === 'POST')
        outcome = await schemaTransfer.apply(actor)
      if (!outcome) return new Response('Method Not Allowed', { status: 405 })
      return outcome.ok
        ? Response.json(outcome)
        : Response.json(outcome, { status: outcome.status })
    }
    return undefined
  }
  const apiUsersManaged: PluginApiHandler = async ({ request, pathname }) => {
    // Story 389: whether the Users section is the directory's, and where it links each user.
    if (pathname === usersManagedPath && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const managed = usersManaged(config)
      const template = managed ? config.users.managedAt : undefined
      const key = new URL(request.url).searchParams.get('user')
      // Story 857: which of these people the caller may change the sign-in of.
      const asked = new URL(request.url).searchParams.getAll('signIn').slice(0, 200)
      if (asked.length > 0) {
        const users = managementDeps.userManagement
        const signIn: string[] = []
        if (hasSection(principal, 'users'))
          for (const one of asked)
            if (await users?.mayChangeSignIn?.(principal, one).catch(() => false)) signIn.push(one)
        return Response.json({ signIn })
      }
      // Story 405: whether User Groups is the directory's, where each group is defined, and
      // which of its start nodes wait for their items.
      const groupsAreManaged = groupsManaged(config)
      const groupTemplate = groupsAreManaged ? config.groups?.managedAt : undefined
      const groupKey = new URL(request.url).searchParams.get('group')
      if (groupKey) {
        const group = await new UserGroupRepository(db).byKey(groupKey).catch(() => undefined)
        return Response.json({
          href: group && groupTemplate ? managedGroupHref(groupTemplate, group) : null,
          waiting: group
            ? (['document', 'media', 'element', 'blueprint'] as const).filter(
                (t) => group.startNodes[t].waiting,
              )
            : [],
        })
      }
      if (!key)
        return Response.json({
          managed,
          linked: template !== undefined,
          groupsManaged: groupsAreManaged,
          groupsLinked: groupTemplate !== undefined,
        })
      if (!template || !hasSection(principal, 'users')) return Response.json({ href: null })
      const user = await new UserRepository(db).byKey(key).catch(() => undefined)
      return Response.json({ href: user ? managedHref(template, user) : null })
    }
    return undefined
  }
  const apiSiteSearch: PluginApiHandler = async ({ request, pathname }) => {
    // Story 629: whether site search is ready, and reloading it, from Settings → Search.
    if (pathname !== siteSearchPath) return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
    if (request.method === 'GET') return Response.json(await siteSearchState(db))
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
    if ((await siteSearchState(db)).reload)
      return Response.json({ title: 'Site search is already reloading.' }, { status: 409 })
    await reloadSiteSearch(db)
    core.wake('search')
    await recordAudit(db, {
      category: 'system',
      action: 'Reload',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'SiteSearch',
      entityName: null,
      detail: null,
      ...clientAddress(request),
    })
    return Response.json(await siteSearchState(db))
  }
  const apiAnalytics: PluginApiHandler = async ({ request, pathname }) => {
    // Story 602: the analytics tool's setup and its figures.
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return analytics.handle(
      request,
      pathname.slice(analyticsPath.length).replace(/^\/+/, ''),
      principal,
    )
  }
  const apiSiteSearches: PluginApiHandler = async ({ request, pathname }) => {
    // Story 603: what visitors search for, and how it is counted.
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return siteSearches.handle(
      request,
      pathname.slice(siteSearchesPath.length).replace(/^\/+/, ''),
      principal,
    )
  }
  const apiLanguages: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return languageDeletion.handle(
      request,
      pathname.slice(languagesPath.length).replace(/^\/+/, ''),
      principal,
    )
  }
  const apiSynonyms: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return synonyms.handle(
      request,
      pathname.slice(synonymsPath.length).replace(/^\/+/, ''),
      principal,
    )
  }
  const apiMaintenance: PluginApiHandler = async ({ request, pathname }) => {
    // Story 409: whether editing is paused, and pausing or resuming it.
    if (pathname === maintenancePath) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return maintenanceApi.handle(request, principal)
    }
    return undefined
  }
  const apiUserLogins: PluginApiHandler = async ({ request, pathname }) => {
    // Story 404: a user's links to their external sign-ins, for a token in Authorization alone.
    if (
      pathname.startsWith(userLoginsPath) &&
      pathname.slice(userLoginsPath.length).includes('/logins')
    ) {
      if (!carriesBearer(request))
        return Response.json(
          { message: 'Linking a sign-in needs a sign-in token in Authorization, not a cookie.' },
          { status: 401 },
        )
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return userLogins.handle(request, principal, pathname.slice(userLoginsPath.length))
    }
    return undefined
  }
  const apiServiceAccounts: PluginApiHandler = async ({ request, pathname }) => {
    if (pathname === serviceAccountsPath || pathname.startsWith(`${serviceAccountsPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return serviceAccountsApi.handle(
        request,
        principal,
        pathname.slice(serviceAccountsPath.length),
        clientAddress(request),
      )
    }
    return undefined
  }
  const apiCliTokens: PluginApiHandler = async ({ request, pathname }) => {
    // Story 351: a person's command-line tokens, and an administrator's view of anyone's.
    if (pathname === cliTokensPath || pathname.startsWith(`${cliTokensPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) {
        const token = cliTokenOf(request)
        const why = token ? await cliTokens.resolve(token) : undefined
        return why && !why.ok
          ? tokenRefusal(why.reason)
          : new Response('Unauthorized', { status: 401 })
      }
      return cliTokensApi.handle(
        request,
        principal,
        pathname.slice(cliTokensPath.length),
        clientAddress(request),
      )
    }
    return undefined
  }
  const apiServed: PluginApiHandler = async ({ request, pathname }) => {
    // Story 395: what the served copy holds, and notices a host leaves for a person.
    if (pathname === `${changesPath}/served` || pathname === noticesPath) {
      if (!carriesBearer(request))
        return Response.json(
          { message: 'A host calls this with a sign-in token in Authorization, not a cookie.' },
          { status: 401 },
        )
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return pathname === noticesPath
        ? servedApi.notices(request, principal, '')
        : ((await servedApi.changes(request, principal, '/served')) as Response)
    }
    return undefined
  }
  const apiNoticesMine: PluginApiHandler = async ({ request, pathname }) => {
    if (pathname === `${noticesPath}/mine`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return servedApi.notices(request, principal, '/mine')
    }
    return undefined
  }
  const apiManagementChange: PluginApiHandler = async ({ request, pathname }) => {
    // Story 394: a change exported or taken, for a token in Authorization alone.
    const moving = managementChange(pathname, request.method)
    if (moving) {
      if (!carriesBearer(request))
        return Response.json(
          { message: 'Moving a change needs a sign-in token in Authorization, not a cookie.' },
          { status: 401 },
        )
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return (
        (await managementChanges.handle(request, new URL(request.url), principal, moving)) ??
        new Response(null, { status: 404 })
      )
    }
    return undefined
  }
  const apiWorkspaceProcesses: PluginApiHandler = async ({ request, pathname }) => {
    // Story 396: the workspaces whose processes run, or keep failing, across the nodes.
    if (pathname === `${workspacesPath}/processes` && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings'))
        return Response.json(
          { message: 'Workspace processes are for people who look after the site.' },
          { status: 403 },
        )
      return Response.json({ items: await workspaceProcessList(db) })
    }
    return undefined
  }
  const apiWorkspaces: PluginApiHandler = async ({ request, pathname }) => {
    // Story 375: workspaces, opened, listed, shared and discarded.
    if (pathname === workspacesPath || pathname.startsWith(`${workspacesPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      return workspacesApi.handle(
        request,
        principal,
        pathname.slice(workspacesPath.length),
        clientAddress(request),
      )
    }
    return undefined
  }
  // Story 790: workspaces that go live together.
  const apiReleases: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return workspacesApi.releaseRoutes.handle(
      request,
      principal,
      pathname.slice(`${paths.pluginPath}/api/releases`.length),
    )
  }
  // Story 785: one publishing action in one request, for the back office and a site's own code.
  const apiPublishing: PluginApiHandler = async ({ request, pathname }) => {
    const action = pathname.slice(`${paths.pluginPath}/api/publishing/`.length)
    if (!pathname.startsWith(`${paths.pluginPath}/api/publishing/`) || action.includes('/'))
      return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return workspacesApi.publishing(request, principal, action, clientAddress(request))
  }
  /** Story 1257: the jobs a person started, for them alone. */
  const apiChangeJobs: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const id = pathname.slice(`${changesPath}/jobs/`.length)
    return id ? changeJobs.show(principal, id) : changeJobs.list(principal)
  }
  const apiChanges: PluginApiHandler = async ({ request, pathname }) => {
    // Story 381: the site's changes, their files' versions, and reverting one.
    if (pathname === changesPath || pathname.startsWith(`${changesPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'site'))
        return Response.json(
          { message: 'Changes are for people who look after content.' },
          { status: 403 },
        )
      return changesApi.handle(
        request,
        principal,
        pathname.slice(changesPath.length),
        clientAddress(request),
      )
    }
    return undefined
  }
  // Story 592: the History tab's reads and restores, as the command line's remote has them.
  const historyPath = `${paths.pluginPath}/api/history`
  const historyRoutes = createUndoRoutes({
    db,
    recycleBinDays: config.recycleBinDays,
    // Story 691: in the workspace the request names, its history and its rollbacks.
    operations: {
      ...core.operations,
      documents: inWorkspaces(core.operations.documents, core.operations.documentsIn),
      elements: inWorkspaces(core.operations.elements, core.operations.elementsIn),
    },
    workspace: () => currentWorkspace()?.id,
    problem: (status, problem) => Response.json({ message: problem.title }, { status }),
    levelRefusal: () => undefined,
    gate: pluginGate,
  })
  const HISTORY_ROUTE =
    /^\/content\/(?:[0-9a-f-]{36}\/(?:history|compare|changes(?:\/(?:workspace|version)-[0-9a-f-]+(?:\/comments)?)?)|versions\/\d+\/(?:plan|rollback|rolls-back))$/i
  const apiHistory: PluginApiHandler = async ({ request, pathname }) => {
    const rest = pathname.slice(historyPath.length)
    if (!HISTORY_ROUTE.test(rest)) return undefined
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return inWorkspaceNamed(request, principal, rest.endsWith('/plan'), () =>
      historyRoutes.handle(request, new URL(request.url), principal, rest.slice(1)),
    )
  }
  /** Answers in the workspace a request names, or in Main; refused where it can't be read or changed. */
  const inWorkspaceNamed = async (
    request: Request,
    principal: Principal,
    reading: boolean,
    answer: () => Promise<Response | undefined>,
    named = workspaceHeaderOf(request),
  ): Promise<Response | undefined> => {
    if (!named) return answer()
    const said = (status: number, message: string) => Response.json({ message }, { status })
    const found = /^[0-9a-f-]{36}$/i.test(named)
      ? await new WorkspaceRepository(db).asked(named)
      : undefined
    if (!found || !mayUse(found, principal)) return said(404, 'There is no such workspace.')
    if (found.state === 'merged') return said(409, 'This workspace was published.')
    const writes = request.method !== 'GET' && !reading
    if (writes && found.sent) return said(409, sentReadOnly(found))
    if (writes && found.stagedReadOnly) return said(409, takenWhole(found))
    await workspaceSchema.follow(found)
    return runInWorkspace(found, answer)
  }
  // Story 846: a media item's History tab, by the item's key.
  const mediaHistoryPath = `${paths.pluginPath}/api/media-history`
  const mediaVersions = createMediaHistoryAnswers({
    db,
    media: inWorkspaces(core.operations.media, core.operations.mediaIn),
    files: async () => mediaFiles,
    workspace: () => currentWorkspace()?.id,
    problem: (status, problem) => Response.json({ message: problem.title }, { status }),
  })
  const ofMediaItem =
    (answer: (typeof mediaVersions)['history']) =>
    async (
      call: { request: Request; url: URL; principal: Principal },
      params: Record<string, string>,
    ): Promise<Response> => {
      const node = /^[0-9a-f-]{36}$/i.test(params.key ?? '')
        ? await new NodeRepository(db, { workspace: currentWorkspace()?.id }).byKey(
            normaliseUuid(params.key as string),
          )
        : undefined
      if (
        !node ||
        !isOfType(node, ObjectTypes.Media, currentWorkspace()?.id) ||
        !(await maySeeMedia(db, call.principal, node, currentWorkspace()?.id))
      )
        return Response.json({ message: 'There is no such media item' }, { status: 404 })
      return answer(call, requestActorOf(call.request, call.principal), node, params)
    }
  const mediaHistoryRoutes = routeTable<{ request: Request; url: URL; principal: Principal }>([
    any(':key/history', 'content', ofMediaItem(mediaVersions.history)),
    any(':key/compare', 'content', ofMediaItem(mediaVersions.compare)),
    any(':key/versions/:id', 'content', ofMediaItem(mediaVersions.version)),
    any(':key/versions/:id/plan', 'content', ofMediaItem(mediaVersions.plan)),
    any(':key/versions/:id/rollback', 'content', ofMediaItem(mediaVersions.rollback)),
  ])
  const apiMediaHistory: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return inWorkspaceNamed(request, principal, false, () =>
      mediaHistoryRoutes.handle(
        request,
        pathname.slice(mediaHistoryPath.length + 1),
        { request, url: new URL(request.url), principal },
        pluginGate,
      ),
    )
  }
  // Story 1154: the recycle bin as its list shows it; restoring and deleting are the Management API's.
  const binPath = `${paths.pluginPath}/api/recycle-bin`
  const binRoutes = createBinRoutes({
    db,
    recycleBinDays: config.recycleBinDays,
    workspace: () => currentWorkspace()?.id,
    locked: () => contentLocked(config),
  })
  const apiRecycleBin: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return inWorkspaceNamed(request, principal, true, () =>
      binRoutes.handle(request, principal, pathname.slice(binPath.length + 1), pluginGate),
    )
  }
  const apiEnvironmentValues: PluginApiHandler = async ({ request, pathname }) => {
    // Story 387: a property's value per environment, edited beside its field.
    if (pathname === environmentValuesPath || pathname.startsWith(`${environmentValuesPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'site'))
        return Response.json(
          { message: 'Values per environment are for people who look after content.' },
          { status: 403 },
        )
      return inWorkspaceNamed(request, principal, false, () =>
        environmentValuesApi.handle(
          request,
          principal,
          pathname.slice(environmentValuesPath.length),
        ),
      )
    }
    return undefined
  }
  const apiPreviewLink: PluginApiHandler = async ({ request, pathname }) => {
    // Story 368: a link that opens one page's draft in any browser.
    if (pathname === previewLinkPath) return askForPreviewLink(request)
    return undefined
  }
  const apiViewAs: PluginApiHandler = async ({ request, pathname }) => {
    // Story 314: an administrator's session seen as user groups, and back.
    if (pathname === viewAsPath) {
      const identity = await identify(request)
      if (!identity) return new Response('Unauthorized', { status: 401 })
      // Story 364: a token exchanged through a provider never sees as anyone else.
      if (identity.exchangedThrough) return new Response('Forbidden', { status: 403 })
      return viewAs.handle(request, identity, clientAddress(request))
    }
    return undefined
  }
  const apiEmailSettings: PluginApiHandler = async ({ request, pathname }) => {
    // Story 340: Settings → E-mail, administrators only.
    const emailAction = /^\/api\/email\/(settings|test)$/.exec(
      pathname.slice(paths.pluginPath.length),
    )?.[1]
    if (pathname.startsWith(paths.pluginPath) && emailAction) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!principal.isAdmin)
        return Response.json(
          { ok: false, message: 'Only an administrator sets up e-mail.' },
          { status: 403 },
        )
      const actor = actorOf(principal, request)
      if (emailAction === 'settings' && request.method === 'GET')
        return Response.json(await emailSettings.view())
      const outcome =
        emailAction === 'settings' && request.method === 'PUT'
          ? await emailSettings.save(
              actor,
              ((await request.json().catch(() => ({}))) ?? {}) as EmailSettingsInput,
            )
          : emailAction === 'settings' && request.method === 'DELETE'
            ? await emailSettings.clear(actor)
            : emailAction === 'test' && request.method === 'POST'
              ? await emailSettings.test(actor)
              : undefined
      if (!outcome) return new Response('Method Not Allowed', { status: 405 })
      return outcome.ok
        ? Response.json(outcome)
        : Response.json({ ok: false, message: outcome.message }, { status: outcome.status })
    }
    return undefined
  }
  const apiWebhookWorkflows: PluginApiHandler = async ({ request, pathname }) => {
    /**
     * Non-contract: forms and their entries. There is no form operation in the
     * vendored contract — Umbraco Forms ships its own API and its own client,
     * and neither is here — so this is ours (`docs/forms.md`).
     *
     * Definitions are read from `schema/` per request rather than cached: the
     * files are the truth, the backoffice may have just rewritten one, and a
     * picker that disagreed with what a render uses would be worse than slow.
     */
    // Story 441: the "Workflows" panel on a webhook's screen: the workflows whose approvals it hears.
    const heard = new RegExp(
      `^${paths.pluginPath}/api/webhooks/([0-9a-fA-F-]{36})/workflows$`,
    ).exec(pathname)
    if (heard) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      const webhook = await webhooks.get((heard[1] as string).toLowerCase())
      if (!webhook) return new Response('Not Found', { status: 404 })
      const available = (await readAllWorkflows(db)).map((s) => ({
        alias: s.workflow.alias,
        name: s.workflow.name,
      }))
      if (request.method === 'PUT') {
        const body = (await request.json().catch(() => ({}))) as { workflows?: unknown }
        const asked = Array.isArray(body.workflows)
          ? body.workflows.filter((w): w is string => typeof w === 'string')
          : []
        const unknown = asked.filter((w) => !available.some((a) => a.alias === w))
        if (unknown.length > 0)
          return Response.json(
            { reason: `There is no workflow "${unknown[0]}" here.` },
            { status: 400 },
          )
        const saved = await webhooks.update(webhook.key, { ...webhook, workflows: asked })
        if (!saved.ok)
          return Response.json(
            { reason: saved.reason, detail: saved.detail },
            { status: saved.status },
          )
        return Response.json({ chosen: asked, available })
      }
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 })
      return Response.json({ chosen: webhook.workflows ?? [], available })
    }
    return undefined
  }
  const apiRemoteTrust: PluginApiHandler = async ({ request, pathname }) => {
    // CI access (story 160): the trust rules, for the Settings screen, as the remote serves them.
    if (
      pathname === `${paths.pluginPath}/api/remote-trust` ||
      pathname.startsWith(`${paths.pluginPath}/api/remote-trust/`)
    ) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const rest = pathname.slice(`${paths.pluginPath}/api/remote-`.length)
      return remote.trust(request, principal, rest)
    }
    return undefined
  }
  const apiFormEntries: PluginApiHandler = async ({ request, url, pathname }) => {
    // Story 542: form entries, in Approvals. Story 547: always this site's own; the live
    // site's are the live side's (`live/form-entries`), and `here=true` is ignored.
    const entriesPath = `${paths.pluginPath}/api/form-entries`
    if (pathname === entriesPath || pathname.startsWith(`${entriesPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const access = entryAccess(principal)
      const rest = pathname.slice(entriesPath.length).replace(/^\/+/, '')
      const noStore = { 'cache-control': 'no-store' }
      if (!access.read)
        return Response.json(
          { message: 'This user may not read form entries.' },
          { status: 403, headers: noStore },
        )
      // The overview, for Approvals' tree: what this person may do, the forms with their counts.
      if (rest === '' && request.method === 'GET') {
        const own = (await (
          (await entryRoutes.handle(request, url, principal, access, '')) as Response
        ).json()) as { forms: unknown[]; toReview: number }
        return Response.json({ access, ...own }, { headers: noStore })
      }
      const answered = await entryRoutes.handle(request, url, principal, access, rest)
      return answered ?? new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  // Story 547: the live site's entries, on the live side's Approvals, read and decided there
  // through its one client, naming the person.
  const apiLiveFormEntries: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!entriesSource || !core.liveSite) return new Response('Not Found', { status: 404 })
    const noStore = { 'cache-control': 'no-store' }
    const access = entryAccess(principal)
    if (!access.read)
      return Response.json(
        { message: 'This user may not read form entries.' },
        { status: 403, headers: noStore },
      )
    const rest = pathname.slice(`${pluginApiPrefix}live/form-entries`.length).replace(/^\/+/, '')
    const live = core.liveSite.site.names.live
    const answer = await passToSource(entriesSource, request, url, principal, access, rest, live)
    if (rest !== '' || request.method !== 'GET' || !answer.ok) return answer
    const read = (await answer.json()) as { toReview?: unknown }
    // What the live site said waits is what the switcher marks, as a status check would.
    if (typeof read.toReview === 'number') core.liveSite.client.heardToReview(read.toReview)
    return Response.json({ ...read, access }, { headers: noStore })
  }
  // Story 645: the site's action modules; story 722: with the header, the workspace's own. Their
  // text goes through the components' API.
  const apiActions: PluginApiHandler = async ({ request, url }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const scope = await workspaceScope(request, principal, { operationId: 'GetPartialViewByPath' })
    if (scope instanceof Response) return scope
    const go = async (): Promise<Response> => {
      const workspace = currentWorkspace()
      const readOnlyBecause = contentFilesLocked(config) ? ('locked' as const) : null
      const headers = { 'cache-control': 'no-store' }
      const workspaceFiles = workspace
        ? new Map(
            [...(await new WorkspaceFileRepository(db).files(workspace.id, 'components/'))].map(
              ([key, text]) => [key.slice('components/'.length), text] as const,
            ),
          )
        : undefined
      const module = url.searchParams.get('module')
      if (module !== null) {
        const content = workspaceFiles
          ? workspaceActionText(workspaceFiles, module)
          : actionModuleText(config.componentsDir, module)
        if (content === undefined) return new Response('Not Found', { status: 404 })
        return Response.json({ path: module, content, readOnlyBecause }, { headers })
      }
      if (url.searchParams.has('new'))
        return Response.json({ content: actionScaffold(), readOnlyBecause }, { headers })
      return Response.json(
        await readActions({
          db,
          componentsDir: config.componentsDir,
          readOnlyBecause,
          ...(workspaceFiles ? { workspaceFiles } : {}),
        }),
        { headers },
      )
    }
    return scope ? scope.run(go) : go()
  }
  const apiActionFolders: PluginApiHandler = async ({ request }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    if (!['POST', 'PUT', 'DELETE'].includes(request.method))
      return new Response('Method Not Allowed', { status: 405 })
    // Story 722: a workspace holds the modules, and their folders are the site's, as a template's are.
    if (workspaceHeaderOf(request))
      return Response.json({ ok: false, message: FOLDERS_IN_MAIN }, { status: 409 })
    const body = (await request.json().catch(() => null)) ?? {}
    const gate =
      request.method === 'PUT' && folderHoldsFiles(config.componentsDir, 'actions', body.from)
        ? await gateFiles(request, principal, [{ kind: 'types', key: null, does: 'change' }])
        : undefined
    if (gate instanceof Response)
      return Response.json({ ok: false, message: FOLDER_HOLDS_ACTIONS }, { status: 409 })
    return runGated(gate, async () =>
      folderResponse(
        await changeActionFolder(request.method, body, {
          db,
          componentsDir: config.componentsDir,
          writable: !contentFilesLocked(config),
          by: principal.id,
        }),
      ),
    )
  }
  // Story 767: the site's route modules and every address it answers, as the actions' are.
  const apiRoutes: PluginApiHandler = async ({ request, url }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const scope = await workspaceScope(request, principal, { operationId: 'GetPartialViewByPath' })
    if (scope instanceof Response) return scope
    const go = async (): Promise<Response> => {
      const readOnlyBecause = contentFilesLocked(config) ? ('locked' as const) : null
      const headers = { 'cache-control': 'no-store' }
      const module = url.searchParams.get('module')
      if (url.searchParams.has('new'))
        return Response.json({ content: routeScaffold(), readOnlyBecause }, { headers })
      const here = await routesHere()
      if (module !== null) {
        const content = here.files
          ? workspaceRouteText(here.files, module)
          : routeModuleText(config.componentsDir, module)
        if (content === undefined) return new Response('Not Found', { status: 404 })
        return Response.json({ path: module, content, readOnlyBecause }, { headers })
      }
      const leaving = url.searchParams.get('leaving')
      const routes = await here.routes()
      if (leaving !== null)
        return Response.json(
          { leaving: routesLeaving(leaving, routes, await here.callers()) },
          { headers },
        )
      return Response.json(
        readRoutes({
          componentsDir: config.componentsDir,
          ...(here.files ? { workspaceFiles: here.files } : {}),
          routes,
          pages: await here.pages(),
          nameOf: (id) =>
            (
              extensions.bundles().bundles.find((pkg) => pkg.id === id) ??
              bundles?.mounted.find((bundle) => bundle.id === id)
            )?.name,
          readOnlyBecause,
        }),
        { headers },
      )
    }
    return scope ? scope.run(go) : go()
  }
  /** Main's routes, or, in a workspace, its own: what the Routes row reads and tries (story 769). */
  const routesHere = async () => {
    const workspace = currentWorkspace()
    const named = (prefix: string, found: Iterable<[string, string]>) =>
      [...found].map(([path, text]) => [`${prefix}${path}`, text] as const)
    if (!workspace)
      return {
        files: undefined,
        routes: async () => siteRoutes.routes,
        pages: publishedPages,
        tried: core.tryRoutes,
        callers: async () =>
          new Map(
            fileAreasOf(config)
              .filter(({ prefix }) => ['components/', 'scripts/'].includes(prefix))
              .flatMap((area) => named(area.prefix, filesOfArea(area))),
          ),
      }
    const store = new WorkspaceFileRepository(db)
    const files = new Map(
      [...(await store.files(workspace.id, 'components/'))].map(
        ([key, text]) => [key.slice('components/'.length), text] as const,
      ),
    )
    return {
      files,
      routes: async () => {
        const table = await workspaceRoutes.tableOf(workspace)
        return table.kind === 'own'
          ? table.routes
          : table.kind === 'main'
            ? siteRoutes.routes
            : siteRoutes.routes.filter(({ file }) => !file)
      },
      pages: async () => {
        const { byRoute } = await (await workspaceSites.siteFor(workspace)).cache.snapshot()
        return new Map([...byRoute].map(([url, { key, name }]) => [url, { key, name }]))
      },
      tried: (changes: ReadonlyMap<string, string | null>) =>
        workspaceRoutes.tryRoutes(workspace, changes),
      callers: async () =>
        new Map([...named('components/', files), ...(await store.files(workspace.id, 'scripts/'))]),
    }
  }
  const apiRouteWrites: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const checking = pathname.endsWith('/check')
    // Story 769: a workspace holds the modules, and their folders are the site's, as actions' are.
    if (!checking && workspaceHeaderOf(request))
      return Response.json({ ok: false, message: FOLDERS_IN_MAIN }, { status: 409 })
    const body = (await request.json().catch(() => null)) ?? {}
    if (checking) {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
      // Checking loads the code, so it is held to what saving it is.
      if (contentFilesLocked(config))
        return Response.json({ ok: false, message: CONTENT_FILES_READ_ONLY }, { status: 403 })
      const scope = await workspaceScope(request, principal, { operationId: 'PostPartialView' })
      if (scope instanceof Response) return scope
      if (!scope) {
        const gate = await gateFiles(request, principal, [
          { kind: 'types', key: null, does: 'change' },
        ])
        if (gate instanceof Response) return gate
      }
      const go = async () => {
        const here = await routesHere()
        const found = await checkRouteSave(body, {
          tried: here.tried,
          routes: await here.routes(),
          pages: here.pages,
        })
        return found ? Response.json(found) : new Response('Bad Request', { status: 400 })
      }
      return scope ? scope.run(go) : go()
    }
    if (!['POST', 'PUT', 'DELETE'].includes(request.method))
      return new Response('Method Not Allowed', { status: 405 })
    return folderResponse(
      await changeRouteFolder(request.method, body, {
        db,
        componentsDir: config.componentsDir,
        writable: !contentFilesLocked(config),
        by: principal.id,
        trial: routeTrial,
      }),
    )
  }
  // Story 770: the site's middleware, in the order it runs.
  const apiMiddleware: PluginApiHandler = async ({ request, url }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const scope = await workspaceScope(request, principal, { operationId: 'GetPartialViewByPath' })
    if (scope instanceof Response) return scope
    const go = async (): Promise<Response> => {
      const workspace = currentWorkspace()
      const readOnlyBecause = contentFilesLocked(config) ? ('locked' as const) : null
      const headers = { 'cache-control': 'no-store' }
      if (url.searchParams.has('new'))
        return Response.json({ content: middlewareScaffold(), readOnlyBecause }, { headers })
      const files = workspace && (await workspaceComponents(workspace.id))
      const module = url.searchParams.get('module')
      if (module !== null) {
        const content = files
          ? workspaceMiddlewareText(files, module)
          : routeModuleText(config.componentsDir, module, MIDDLEWARE_DIR)
        if (content === undefined) return new Response('Not Found', { status: 404 })
        return Response.json({ path: module, content, readOnlyBecause }, { headers })
      }
      return Response.json(
        readMiddleware({
          componentsDir: config.componentsDir,
          chain: config.middleware,
          site: core.siteMiddleware,
          ...(workspace && files
            ? { workspace: { files, list: await workspaceMiddleware.listOf(workspace) } }
            : {}),
          readOnlyBecause,
        }),
        { headers },
      )
    }
    return scope ? scope.run(go) : go()
  }
  /** A workspace's components, by path under `components/`. */
  const workspaceComponents = async (workspace: number) =>
    new Map(
      [...(await new WorkspaceFileRepository(db).files(workspace, 'components/'))].map(
        ([key, text]) => [key.slice('components/'.length), text] as const,
      ),
    )
  const apiMiddlewareWrites: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const inWorkspace = workspaceHeaderOf(request)
    if (pathname.endsWith('/switch'))
      return middlewareSwitch.handle(request, principal, inWorkspace)
    const writable = !contentFilesLocked(config)
    if (pathname.endsWith('/move')) {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
      const scope = await workspaceScope(request, principal, { operationId: 'PostPartialView' })
      if (scope instanceof Response) return scope
      const body = (await request.json().catch(() => null)) ?? {}
      const go = async () => {
        const workspace = currentWorkspace()
        return folderResponse(
          await moveMiddleware(body, {
            writable,
            ...(workspace
              ? {
                  files: workspaceMiddlewareFiles(
                    db,
                    workspace.id,
                    await workspaceComponents(workspace.id),
                  ),
                  tried: (changes) => workspaceMiddleware.tried(workspace, changes),
                  changed: () => workspaceMiddleware.follow(workspace),
                }
              : {
                  files: mainMiddlewareFiles(db, config, principal.id),
                  tried: core.tryMiddleware,
                  changed: middlewareTrial.changed,
                }),
          }),
        )
      }
      return scope ? scope.run(go) : go()
    }
    if (!pathname.endsWith('/folders')) return new Response('Not Found', { status: 404 })
    // Story 771: a workspace holds the modules, and their folders are the site's, as actions' are.
    if (inWorkspace) return Response.json({ ok: false, message: FOLDERS_IN_MAIN }, { status: 409 })
    const body = (await request.json().catch(() => null)) ?? {}
    if (!['POST', 'PUT', 'DELETE'].includes(request.method))
      return new Response('Method Not Allowed', { status: 405 })
    return folderResponse(
      await changeRouteFolder(
        request.method,
        body,
        {
          db,
          componentsDir: config.componentsDir,
          writable,
          by: principal.id,
          trial: middlewareTrial,
        },
        MIDDLEWARE_DIR,
      ),
    )
  }
  const formsReadOnlyBecause = (principal: Principal, place: SchemaPlace) =>
    contentFilesLocked(config)
      ? 'locked'
      : !place.writable
        ? 'site'
        : !hasSection(principal, 'code')
          ? 'code'
          : null
  /** The components of a place, by path under `components/`; a workspace's are in its file list. */
  const componentFilesOf = async (place: SchemaPlace): Promise<Map<string, string>> => {
    const workspace = place.inWorkspace ? currentWorkspace() : undefined
    if (!workspace) return componentSources(config.componentsDir)
    const held = await new WorkspaceFileRepository(db).files(workspace.id, 'components/')
    return new Map([...held].map(([key, text]) => [key.slice('components/'.length), text]))
  }
  const formFilesOf = async (place: SchemaPlace) =>
    place.inWorkspace ? componentFilesOf(place) : formComponentFiles(config.componentsDir)
  // Story 747: the forms that are components.
  const apiSiteForms: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!principal.isAdmin && !hasSection(principal, 'code'))
      return new Response('Forbidden', { status: 403 })
    const rest = pathname.slice(`${pluginApiPrefix}site-forms/`.length)
    const shared = {
      schemaDir: config.schemaDir,
      writable: mayWriteDefinitions(config) && !contentFilesLocked(config),
    }
    const operation = request.method === 'GET' ? 'GetPartialViewByPath' : 'PostPartialView'
    return inDesignerPlace(request, principal, operation, shared, async (place) => {
      const answered = await answerSiteForms(request, url, rest, {
        place: {
          loaded: loadSchemaDirectory(place.schemaDir, {
            componentsDir: place.componentsDir,
          }),
          componentsDir: place.componentsDir,
          files: await componentFilesOf(place),
        },
        readOnlyBecause: formsReadOnlyBecause(principal, place),
        extensions: config.bundles
          .filter(({ id }) => bundleGrants.isOn(id))
          .map((bundle) => ({
            name: bundlePackages.find(({ id }) => id === bundle.id)?.name ?? bundle.id,
            fields: offerOf(bundle).fields,
          })),
        storesOf: core.extensionFields.storesOf,
        ...(entryAccess(principal).read
          ? { entries: (key: string) => new FormEntryRepository(db).count(key) }
          : {}),
        async write(path, content) {
          const components = managementDeps.components as FileSystemPort
          const made = await createWithFolders(components, path, content, principal.id)
          if (!made.ok) return made.detail ?? 'The form could not be written.'
          await onViewsChange(path.replace(/\.tsx$/, ''))
          await recordAudit(db, {
            category: 'schema',
            action: 'Create',
            source: 'request',
            userKey: principal.id,
            userName: principal.name,
            entityType: 'PartialView',
            entityKey: `/${path}`,
            entityName: path.split('/').at(-1) as string,
            ...clientAddress(request),
          })
          return undefined
        },
      })
      return answered ?? new Response('Not Found', { status: 404 })
    })
  }
  /** The list of forms and their folders, and what a page's form picker offers. */
  const apiForms: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const action = pathname.slice(`${paths.pluginPath}/api/forms`.length).replace(/^\//, '')
    // Story 392: a site that takes its content by change shows its forms read-only.
    const shared = {
      schemaDir: config.schemaDir,
      writable: mayWriteDefinitions(config) && !contentFilesLocked(config),
    }
    return inDesignerPlace(request, principal, 'CromboloFormDesigner', shared, async (place) => {
      if (action === '' && request.method === 'GET') {
        const { set } = loadSchemaDirectory(place.schemaDir, {
          componentsDir: place.componentsDir,
        })
        return Response.json({
          items: listSiteForms(await formFilesOf(place), set),
          folders: foldersIn(place.componentsDir, 'forms'),
          readOnlyBecause: formsReadOnlyBecause(principal, place),
        })
      }
      if (action === 'made-forms' && request.method === 'GET') {
        const made = place.inWorkspace
          ? await formsToPick(db, config, currentWorkspace())
          : core.currentForms().forms
        const { word } = await cache.fieldTools()
        return Response.json({
          items: made.map((form) => listedPick(form, word)),
          // An element of the Library a page names already (story 751).
          elements: await listFormElements(db),
        })
      }
      if (action === 'tree-folders') {
        // Forms are Code's (story 854).
        if (formsReadOnlyBecause(principal, place))
          return new Response('Forbidden', { status: 403 })
        const response = await folderAction('forms', action, request, {
          componentsDir: place.componentsDir,
          writable: place.writable,
          inWorkspace: place.inWorkspace,
          onChanged:
            !place.inWorkspace && config.schemaStore
              ? async () => {
                  await publishSchema(config.schemaStore as SchemaStore, place.schemaDir)
                }
              : undefined,
        })
        if (response) return response
      }
      return new Response('Not Found', { status: 404 })
    })
  }
  const apiAudit: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract: what the Upgrades and imports dashboard and the read-only banner read.
    //
    // Two audiences, so two answers. `health` says this node has fallen behind
    // and writes will be refused, which is the banner in the header — every
    // editor needs to see that, and gating it would leave them with failing saves
    // and no explanation. The findings name documents and the properties that are
    // unfilled: that is the Settings dashboard's material, and the dashboard's own
    // manifest is already `Umb.Condition.SectionAlias` on Settings.
    // Non-contract, Settings: the audit log dashboard's reads. Settings, as the
    // dashboard is: it names who signed in from where, and every change made.
    if (pathname === auditPath || pathname.startsWith(`${auditPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      const response = await auditHost.handle(request, pathname.slice(auditPath.length))
      if (response) return response
    }
    return undefined
  }
  const apiMediaJob: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Media: how a large branch's queued trash, move or delete is
    // getting on (story 246), for anyone with the Media section, media jobs only.
    const mediaJob = /^\/([0-9a-f-]{36})$/i.exec(
      pathname.startsWith(mediaJobsPath) ? pathname.slice(mediaJobsPath.length) : '',
    )
    if (mediaJob && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'media')) return new Response('Forbidden', { status: 403 })
      const job = await new JobRepository(db).get(mediaJob[1] as string)
      if (!job || job.owner !== CORE_JOB_OWNER || !job.name.startsWith('media.'))
        return new Response('Not Found', { status: 404 })
      return Response.json({
        id: job.id,
        state: job.state,
        progress: job.progress,
        error: job.lastError,
        finishedAt: job.finishedAt?.toISOString() ?? null,
      })
    }
    return undefined
  }
  const apiJobs: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Settings: every owner's background jobs, and retrying a
    // failed one by hand (story 187).
    if (pathname === jobsPath || pathname.startsWith(`${jobsPath}/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      if (pathname === jobsPath && request.method === 'GET') {
        const listed = await listJobs(db, readJobQuery(new URL(request.url).searchParams))
        return Response.json({
          total: listed.total,
          // Set while this node leaves its jobs to a worker and none is running.
          waitingSince: core.workerWatch.status().waitingSince,
          items: listed.items,
        })
      }
      const retry = /^\/([0-9a-f-]{36})\/retry$/i.exec(pathname.slice(jobsPath.length))
      if (retry && request.method === 'POST') {
        try {
          const done = await retryJob(db, retry[1] as string, {
            key: principal.id,
            name: principal.name,
            source: 'request',
            address: clientAddress(request),
          })
          return Response.json({ ok: true, message: done.message })
        } catch (error) {
          if (!(error instanceof BackgroundJobError)) throw error
          return Response.json(
            { ok: false, message: 'Only a job that has failed can be run again.' },
            { status: 409 },
          )
        }
      }
      return new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  const apiContentQuery: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Settings: how page addresses are built (story 110).
    // Non-contract: finding pages by their facts (story 183), as the signed-in user.
    if (pathname === contentQueryPath) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'pages')) return new Response('Forbidden', { status: 403 })
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
      const body = await request.json().catch(() => undefined)
      return answerContentQuery(db, contentQueryScope(principal), body)
    }
    return undefined
  }
  const apiUrlOptions: PluginApiHandler = async ({ request, pathname }) => {
    if (pathname === `${paths.pluginPath}/api/url-options`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      if (request.method === 'GET')
        return Response.json({
          ...(await readUrlOptions(db)),
          editable: urlSettingEditable(config, existsSync(config.schemaDir)),
        })
      if (request.method !== 'PUT') return new Response('Method Not Allowed', { status: 405 })
      const body = (await request.json().catch(() => ({}))) as { hideTopLevel?: unknown }
      if (typeof body.hideTopLevel !== 'boolean')
        return Response.json(
          { ok: false, message: 'Say whether to hide the top-level page.' },
          { status: 400 },
        )
      const outcome = await changeUrlOptions(urlChange, { hideTopLevel: body.hideTopLevel })
      log.info('{user} set page addresses to {mode} the top-level page: {outcome}', {
        user: principal.email,
        mode: body.hideTopLevel ? 'leave out' : 'include',
        outcome: outcome.ok ? 'ok' : outcome.message,
      })
      return outcome.ok
        ? Response.json({ ok: true, ...outcome.options })
        : Response.json({ ok: false, message: outcome.message }, { status: outcome.status })
    }
    return undefined
  }
  const apiOverview: PluginApiHandler = async ({ request, url, pathname }) => {
    // Non-contract: the Content section's Overview (story 236), as the user may see it.
    if (pathname === `${paths.pluginPath}/api/overview` && request.method === 'GET') {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'site')) return new Response('Forbidden', { status: 403 })
      return Response.json(await overview(db, principal, readOverviewQuery(url)), {
        headers: { 'cache-control': 'no-store' },
      })
    }
    return undefined
  }
  const inbox = createInbox({
    db,
    approvals: core.operations.approvals,
    workspaceRequests: () => workspacesApi.requests,
    publishRequests: () => workspacesApi.asking,
    comments: core.operations.comments,
    translations: core.operations.translations,
    forms: entryDeps.entryForms,
    decisions: core.entryDecisions,
  })
  // Story 868: small pictures of the people a screen names, together in one answer.
  const apiPeoplePictures: PluginApiHandler = async ({ request, url }) => {
    if (!(await authenticate(request))) return new Response('Unauthorized', { status: 401 })
    const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean)
    if (ids.length > 100 || !ids.every((id) => UUID_PATTERN.test(id)))
      return new Response('Bad Request', { status: 400 })
    return Response.json(
      { people: await core.personPictures.small(ids) },
      { headers: { 'cache-control': PRIVATE_NO_STORE } },
    )
  }
  /** Which sign-in service gives this person a picture, and whether it is the one shown. */
  const apiMyPicture: PluginApiHandler = async ({ request }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const picture = await core.personPictures.of(principal.id)
    const from = picture?.service
      ? config.backofficeIdentityProviders.find((p) => p.oidc.id === picture.serviceFrom)
      : undefined
    return Response.json(
      {
        avatarUrls: avatarUrls(picture?.avatar ?? null),
        service: from ? { name: from.oidc.name, used: picture?.own === false } : null,
      },
      { headers: { 'cache-control': PRIVATE_NO_STORE } },
    )
  }
  const apiServicePicture: PluginApiHandler = async ({ request }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (!(await core.personPictures.useService(principal.id)))
      return new Response('Not Found', { status: 404 })
    await recordAudit(db, {
      category: 'user',
      action: 'SetAvatar',
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'User',
      entityKey: principal.id,
      entityName: principal.name,
      ...clientAddress(request),
    })
    return new Response(null, { status: 204 })
  }
  const handles = createHandleApi({
    db,
    users: () => managementDeps.userManagement,
    changed: (principal, request, key, name) =>
      recordAudit(db, {
        category: 'user',
        action: 'SetHandle',
        source: 'request',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'User',
        entityKey: key,
        entityName: name,
        ...clientAddress(request),
      }),
  })
  // Story 869: what a person is mentioned by, their own or, on the Users screens, another's.
  const apiHandle: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    if (request.method === 'PUT') return handles.write(principal, request, url)
    return pathname.endsWith('/check')
      ? handles.check(principal, url)
      : handles.read(principal, url)
  }
  // Story 682: a workspace handed to the person reading it, marked read.
  const apiHandoverRead: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const id = Number(/\/handovers\/(\d+)\/read$/.exec(pathname)?.[1])
    if (!Number.isInteger(id)) return new Response('Bad Request', { status: 400 })
    const done = await new WorkspaceHandoverRepository(db).markRead(id, principal.id)
    return done ? new Response(null, { status: 204 }) : new Response('Not Found', { status: 404 })
  }
  // Stories 672 and 787: a publish without approval, or a workspace ready to merge, told to the
  // person reading it, marked read.
  const apiNotApprovedRead: PluginApiHandler = async ({ request, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const id = Number(/\/(?:not-approved|ready|request)\/(\d+)\/read$/.exec(pathname)?.[1])
    if (!Number.isInteger(id)) return new Response('Bad Request', { status: 400 })
    const done = await new ApprovalNoticeRepository(db).markRead(id, principal.id)
    return done ? new Response(null, { status: 204 }) : new Response('Not Found', { status: 404 })
  }
  // Story 595: what waits on this person, for the Inbox and the count on its tab.
  const apiInbox: PluginApiHandler = async ({ request, url }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    const answer = await answerInbox(inbox, principal, url.searchParams)
    if (!answer) return new Response('Bad Request', { status: 400 })
    return Response.json(answer, {
      headers: { 'cache-control': 'no-store' },
    })
  }
  // Story 583: a page's Comments panel, as the command line's remote has it.
  const commentRoutes = createPageCommentRoutes({
    comments: core.operations.comments,
    problem: (status, { title }) => Response.json({ message: title }, { status }),
  })
  const apiComments: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return commentRoutes.handle(
      request,
      pathname.slice(`${paths.pluginPath}/api/`.length),
      { request, url, principal },
      pluginGate,
    )
  }
  // Story 585: each page's languages and the Translations screen, as the command line has them.
  const translationRoutes = createTranslationRoutes({
    translations: core.operations.translations,
    problem: (status, { title }) => Response.json({ message: title }, { status }),
  })
  const apiTranslation: PluginApiHandler = async ({ request, url, pathname }) => {
    const principal = await authenticate(request)
    if (!principal) return new Response('Unauthorized', { status: 401 })
    return translationRoutes.handle(
      request,
      pathname.slice(`${paths.pluginPath}/api/`.length),
      { request, url, principal },
      pluginGate,
    )
  }
  const apiApprovals: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract: approval workflows (story 028) — the page's Workflow tab and the Inbox,
    // for Site or whoever a request involves (story 854); the Workflows card and its designer, for Settings (story 674).
    if (pathname.startsWith(`${paths.pluginPath}/api/approvals/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      const rest = pathname.slice(`${paths.pluginPath}/api/approvals/`.length)
      const designing =
        rest === 'workflows' ||
        rest.startsWith('workflows/') ||
        rest === 'switch' ||
        rest.startsWith('switch/')
      if (
        designing
          ? !principal.isAdmin && !hasSection(principal, 'settings')
          : !hasSection(principal, 'site') && !(await involved(principal))
      )
        return new Response('Forbidden', { status: 403 })
      const approvals = managementDeps.approvals as Approvals | undefined
      if (!approvals) return new Response('Not Found', { status: 404 })
      // Story 674: workflows are set in Main whatever workspace the request names.
      const response =
        (await handleApprovalsApi(request, rest, {
          db,
          approvals,
          principal,
          files: schemaFiles(config),
          writable: mayWriteDefinitions(config),
          codeLocked: contentFilesLocked(config),
          gate: pluginGate,
          workspaceRequests: workspacesApi.requests,
          lockedRefusal: (workspace) =>
            contentLocked(config) && !workspace.stagedChanges
              ? lockedRefusal(config.contentEditedAt ?? null)
              : undefined,
        })) ?? new Response('Not Found', { status: 404 })
      if (response.status !== 404) {
        if (request.method !== 'GET')
          log.info('{user} {verb} on approvals: {status}', {
            user: principal.email,
            verb: pathname.split('/').slice(-1)[0],
            status: response.status,
          })
        return response
      }
      return new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  const apiTransfers: PluginApiHandler = async ({ request, pathname }) => {
    // Non-contract, Packages: answering a content import's conflicts and running
    // it, from the Upgrades and imports dashboard. Packages, because installing is.
    if (pathname.startsWith(`${paths.pluginPath}/api/transfers/`)) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return new Response('Forbidden', { status: 403 })
      const action = pathname.slice(`${paths.pluginPath}/api/transfers/`.length)
      const response = await handleTransferAction(request, action, {
        db,
        config,
        user: principal.email,
        mayInstallCode: may(principal, RemotePermissions.InstallCode),
        isAdmin: principal.isAdmin,
        mayOpen: (on, key) => mayOpen(on, principal, key),
        gate: pluginGate,
        stager: (asked) => stagerFor(principal, asked),
        onApplied: () => {
          cache.invalidate()
          mediaCache.clear()
        },
      })
      if (response) {
        if (request.method === 'POST')
          log.info('{user} {verb} for the content bundle {bundle}: {status}', {
            user: principal.email,
            verb: action.split('/').pop(),
            bundle: action.split('/')[0],
            status: response.status,
          })
        return response
      }
      return new Response('Not Found', { status: 404 })
    }
    return undefined
  }
  const apiChangeReport: PluginApiHandler = async ({ request, pathname }) => {
    if (pathname === `${paths.pluginPath}/api/change-report`) {
      const principal = await authenticate(request)
      if (!principal) return new Response('Unauthorized', { status: 401 })
      if (!hasSection(principal, 'settings')) return Response.json({ health: health() })
      const findings = await readReport(db, { includeResolved: true })
      const counts: Record<string, number> = {}
      // Per source as well as overall, so the dashboard can separate a pending
      // upgrade from a content bundle waiting on a decision.
      const bySource: Record<string, Record<string, number>> = {}
      for (const f of findings) {
        if (f.status !== 'open') continue
        counts[f.kind] = (counts[f.kind] ?? 0) + 1
        const source = bySource[f.source] ?? {}
        source[f.kind] = (source[f.kind] ?? 0) + 1
        bySource[f.source] = source
      }
      // A bundle's tables are part of what an upgrade changes, so the dashboard
      // that shows an upgrade's findings shows their steps too.
      const bundles = await tablesReport(db, chains)
      const upgrades = summariseUpgrades(await readLedger(db), VERSION)
      // The answers a finding can be given, offered only to those who may import.
      const mayImport = hasSection(principal, 'settings')
      const offered = findings.map((f) =>
        f.source === 'transfer' && f.status === 'open' && mayImport
          ? { ...f, choices: choicesFor(f) }
          : f,
      )
      return Response.json({
        health: health(),
        counts,
        bySource,
        findings: offered,
        bundles,
        upgrades,
        transfers: await pendingTransfers(db),
        // Story 342: an uploaded schema waiting for an administrator.
        schemaImport: principal.isAdmin ? ((await schemaTransfer.pending()) ?? null) : null,
        mayImport,
        mayApplySchema: principal.isAdmin,
      })
    }
    return undefined
  }
  const extensionRoutes = routeTable<PluginApiCall>([
    read('*rest', apiExtensions),
    // 543: version check
    write('POST', 'install', 'allowed', apiExtensions),
    // 543: version check
    write('POST', 'uninstall', 'allowed', apiExtensions),
    // 543: version check
    write('POST', 'disable', 'allowed', apiExtensions),
    // 543: version check
    write('POST', 'enable', 'allowed', apiExtensions),
    write('POST', 'grant', 'allowed', apiExtensions),
    // 543: gives up on a job, installing and removing nothing
    write('POST', 'give-up', 'allowed', apiExtensions),
    // 544
    write('POST', 'settings', 'allowed', apiExtensions),
    write('POST', 'drop-left-data', 'allowed', apiExtensions),
    write('POST', 'schema/carried', 'allowed', apiExtensions),
    any('signers', 'allowed', apiExtensions),
    any('signers/:key', 'allowed', apiExtensions),
    any('*rest', 'content', apiExtensions),
  ])
  /**
   * Story 684: a plugin route writing types and code or settings in Main, held by a workflow
   * naming its kind. `classify` reads the write, or undefined for a read or a check; a write
   * a workspace may hold is the workspace's while the request names one.
   */
  type ClassifiedWrite = Omit<KindItem, 'key'> & { key?: string | null; inWorkspace?: boolean }
  const kinded =
    (
      classify: (
        request: Request,
        rest: string,
      ) => ClassifiedWrite | undefined | Promise<ClassifiedWrite | undefined>,
      handler: PluginApiHandler,
    ): PluginApiHandler =>
    async (call) => {
      const { request } = call
      if (request.method === 'GET' || request.method === 'HEAD') return handler(call)
      const item = await classify(request, call.pathname.slice(pluginApiPrefix.length))
      if (!item || (item.inWorkspace && workspaceHeaderOf(request))) return handler(call)
      const principal = await authenticate(request)
      if (!principal) return handler(call)
      const { inWorkspace: _, ...write } = item
      const gate = await gateFiles(request, principal, [{ ...write, key: write.key ?? null }])
      if (gate instanceof Response) return gate
      const answer = await handler(call)
      if (gate && answer?.ok) await gate.after()
      return answer
    }
  /** What a write does, by its method, where its path does not say. */
  const doingOf = (request: Request): KindItem['does'] =>
    request.method === 'DELETE' ? 'delete' : request.method === 'POST' ? 'make' : 'change'
  /** Types and code, by the type designer's routes (story 500): a check is a read. */
  const typesWrite = (request: Request, rest: string) => {
    const action = rest.replace(/^types\/?/, '')
    if (/template\/check$/.test(action)) return undefined
    const key = /[0-9a-f-]{36}/i.exec(action)?.[0] ?? null
    return {
      kind: 'types' as const,
      key,
      does: action.startsWith('tree-') ? ('move' as const) : doingOf(request),
      // Story 906: a folder, or a type moved into one, changes nothing the site shows.
      arranges: action.startsWith('tree-'),
      mainOnly: action.startsWith('member/'),
      inWorkspace: true,
    }
  }
  /** Story 906: an import is of a kind only where it brings a member type, which no workspace holds. */
  const importWrite = async (request: Request) => {
    if (request.method !== 'POST') return undefined
    const waiting = await schemaTransfer.pending()
    const brought = [...(waiting?.added ?? []), ...(waiting?.changed ?? [])]
      .map((path) => `${SCHEMA_PREFIX}${path}`)
      .find(isMemberTypeKey)
    return brought ? fileItem(brought, 'change') : undefined
  }
  /** A form's folder is code (story 527). */
  const formsWrite = async (request: Request, rest: string) => ({
    kind: 'types' as const,
    key: null,
    does: doingOf(request),
    // Story 906: a folder of forms; renamed with a form in it, what draws the form is left behind.
    arranges:
      rest.endsWith('/tree-folders') &&
      (request.method !== 'PUT' ||
        !folderHoldsFiles(
          config.componentsDir,
          'forms',
          (
            (await request
              .clone()
              .json()
              .catch(() => null)) as { from?: unknown } | null
          )?.from,
        )),
    inWorkspace: true,
  })
  const pluginApiRoutes = routeTable<PluginApiCall>([
    // classified inside seo
    any(
      'seo/*rest',
      'allowed',
      // Story 684: a page type's SEO fields are part of its file; the settings go by their scope.
      kinded(
        (_request, rest) =>
          rest === 'seo/type' ? { kind: 'types', does: 'change', inWorkspace: true } : undefined,
        apiSeo,
      ),
    ),
    any('page-sharing/*rest', 'allowed', apiPageSharing),
    any('file-item/*rest', 'allowed', apiFileItem),
    any('preview-member', 'allowed', apiPreviewMember),
    read('preview/report/:id', apiPreviewReport),
    read('preview/activity', apiPreviewActivity),
    // It reads: what the app says of its page is too long for an address.
    any('preview/app-page', 'allowed', apiPreviewAppPage),
    any('preview/developer-tools', 'allowed', apiDeveloperSwitch),
    // classified inside media-access
    any('media-access/*rest', 'allowed', apiMediaAccess),
    // classified inside git-routes
    any('git/*rest', 'allowed', apiGit),
    write('POST', 'csp-report', 'allowed', apiCspReport),
    read('actions', apiActions),
    any(
      'actions/folders',
      'content',
      // Its rename of a folder with actions in it asks the gate itself.
      apiActionFolders,
    ),
    read('routes', apiRoutes),
    any(
      'routes/:does',
      'content',
      kinded(
        (request, rest) =>
          rest.endsWith('/check')
            ? undefined
            : { kind: 'types', does: doingOf(request), arranges: rest.endsWith('/folders') },
        apiRouteWrites,
      ),
    ),
    read('middleware', apiMiddleware),
    // Story 770: it changes no code, so neither locked content nor a Main changed only from a workspace holds it.
    any('middleware/switch', 'allowed', apiMiddlewareWrites),
    any(
      'middleware/:does',
      'content',
      kinded(
        (request, rest) => ({
          kind: 'types',
          does: rest.endsWith('/move') ? 'change' : doingOf(request),
          arranges: rest.endsWith('/folders'),
          inWorkspace: true,
        }),
        apiMiddlewareWrites,
      ),
    ),
    read('types/*rest', apiTypes),
    write('POST', 'types/:key/template/check', 'allowed', apiTypes),
    any('types/*rest', 'content', kinded(typesWrite, apiTypes)),
    // classified inside dictionary-words-api
    any('dictionary/*rest', 'allowed', apiDictionary),
    // classified inside commerce-api: it reads the platform and changes nothing
    any('commerce', 'allowed', apiCommerce),
    any('commerce/*rest', 'allowed', apiCommerce),
    read('schema-import', apiSchemaImport),
    any('schema-import', 'content', apiSchemaImport),
    any('tailwind-classes', 'allowed', apiTailwindClasses),
    any('editor-types', 'allowed', apiEditorTypes),
    // classified inside bundles
    any(`${BUNDLE_API_SEGMENT}/*rest`, 'allowed', apiBundle),
    read('site/*rest', apiSite),
    // The site's own staff routes write only through site().content, which refuses while locked.
    any('site/*rest', 'allowed', apiSite),
    mount('extensions', extensionRoutes),
    mount('bundles', extensionRoutes),
    any('host-token', 'allowed', apiHostToken),
    // classified inside managed-members
    any('members/:key/manager', 'allowed', apiMemberManager),
    read('members-source', apiMembersSource),
    read('live-site', apiLiveSite),
    // Asks the live site, or an extension, whether it answers; changes nothing.
    write('POST', 'live-site/check', 'allowed', apiLiveSite),
    // classified inside form-entries-routes, on the live site
    any('live/form-entries/*rest', 'allowed', apiLiveFormEntries),
    read('data/*rest', apiData),
    read('live/data/*rest', apiData),
    read('live/received', apiLiveReceived),
    read('live/received/*rest', apiLiveReceived),
    // Writes this site only: a copy of a received file made as a media item here.
    write('POST', 'live/received/:id/library', 'content', apiLiveReceived),
    read('live/*rest', apiLive),
    // Reads only: any other method is 405.
    any('live/*rest', 'allowed', apiLive),
    read('member-groups/:name/rules', apiMemberGroupRules),
    read('members/:key/sign-ins', apiMemberSignIns),
    read('email', apiEmail),
    read('settings-attention', apiEmail),
    read('schema-transfer/export', apiSchemaTransfer),
    read('schema-transfer/import', apiSchemaTransfer),
    any('schema-transfer/export', 'content', apiSchemaTransfer),
    any('schema-transfer/import', 'content', apiSchemaTransfer),
    any('schema-transfer/import/apply', 'content', kinded(importWrite, apiSchemaTransfer)),
    read('users-managed', apiUsersManaged),
    // classified inside maintenance-api
    any('maintenance', 'allowed', apiMaintenance),
    any('site-search', 'allowed', apiSiteSearch),
    any(`${ANALYTICS}/*rest`, 'allowed', apiAnalytics),
    any(SITE_SEARCHES, 'allowed', apiSiteSearches),
    any(`${SITE_SEARCHES}/*rest`, 'allowed', apiSiteSearches),
    any(`${SYNONYMS}/*rest`, 'content', apiSynonyms),
    any('languages/*rest', 'content', apiLanguages),
    // classified inside user-logins
    any('users/*rest', 'allowed', apiUserLogins),
    // classified inside service-accounts
    any('service-accounts/*rest', 'allowed', apiServiceAccounts),
    // classified inside cli-tokens-api
    any('cli-tokens/*rest', 'allowed', apiCliTokens),
    // classified inside served-api
    any('changes/served', 'allowed', apiServed),
    // classified inside served-api
    any('notices', 'allowed', apiServed),
    // classified inside served-api
    any('notices/mine', 'allowed', apiNoticesMine),
    // Applying a change is how a locked site takes content.
    write('PUT', 'changes', 'allowed', apiManagementChange),
    write('PUT', 'changes/from-site', 'allowed', apiManagementChange),
    read('changes/:key/bundle', apiManagementChange),
    write('POST', 'changes/files/lacking', 'allowed', apiManagementChange),
    write('PUT', 'changes/files/:sha256', 'allowed', apiManagementChange),
    read('changes/files/:sha256', apiManagementChange),
    read('workspaces/:key/change', apiManagementChange),
    read('workspaces/processes', apiWorkspaceProcesses),
    read('changes/jobs', apiChangeJobs),
    read('changes/jobs/:id', apiChangeJobs),
    // classified inside workspaces
    any('workspaces/*rest', 'allowed', apiWorkspaces),
    // classified inside releases
    any('releases/*rest', 'allowed', apiReleases),
    // classified inside workspaces: a page's action is refused on a locked site, a merge as merges are
    any('publishing/:action', 'allowed', apiPublishing),
    // classified inside changes-api
    any('changes/*rest', 'allowed', apiChanges),
    // classified inside remote-undo
    any('history/*rest', 'allowed', apiHistory),
    any('media-history/*rest', 'allowed', apiMediaHistory),
    read('recycle-bin/*rest', apiRecycleBin),
    // classified inside environment-values-api
    any('environment-values/*rest', 'allowed', apiEnvironmentValues),
    any('preview-link', 'allowed', apiPreviewLink),
    // classified inside view-as
    any('view-as', 'allowed', apiViewAs),
    // 544
    any('email/settings', 'allowed', apiEmailSettings),
    // 544
    any('email/test', 'allowed', apiEmailSettings),
    // Story 708: a webhook is the environment's own, so no workflow holds it.
    any('webhooks/:key/workflows', 'allowed', apiWebhookWorkflows),
    any('remote-trust/*rest', 'allowed', apiRemoteTrust),
    // classified inside form-entries-routes
    any('form-entries/*rest', 'allowed', apiFormEntries),
    read('site-forms/*rest', apiSiteForms),
    // Story 747: what a form says as it is typed, which is a read.
    write('POST', 'site-forms/file', 'allowed', apiSiteForms),
    any(
      'site-forms/*rest',
      'content',
      kinded(() => ({ kind: 'types', does: 'make', inWorkspace: true }), apiSiteForms),
    ),
    read('forms/*rest', apiForms),
    any('forms/*rest', 'content', kinded(formsWrite, apiForms)),
    any('audit/*rest', 'allowed', apiAudit),
    read('media-jobs/:key', apiMediaJob),
    any('jobs/*rest', 'allowed', apiJobs),
    any('content-query', 'allowed', apiContentQuery),
    read('url-options', apiUrlOptions),
    any('url-options', 'content', apiUrlOptions),
    read('overview', apiOverview),
    read('people-pictures', apiPeoplePictures),
    read('my-picture', apiMyPicture),
    write('POST', 'my-picture/service', 'allowed', apiServicePicture),
    read('handle', apiHandle),
    read('handle/check', apiHandle),
    write('PUT', 'handle', 'allowed', apiHandle),
    // classified inside approvals-api
    any('approvals/*rest', 'allowed', apiApprovals),
    read('inbox', apiInbox),
    // Marks the reader's own notice read, as reading a comment does on a locked site too.
    write('POST', 'inbox/handovers/:id/read', 'allowed', apiHandoverRead),
    write('POST', 'inbox/not-approved/:id/read', 'allowed', apiNotApprovedRead),
    write('POST', 'inbox/ready/:id/read', 'allowed', apiNotApprovedRead),
    write('POST', 'inbox/request/:id/read', 'allowed', apiNotApprovedRead),
    write('POST', 'inbox/go-live/:id/read', 'allowed', apiNotApprovedRead),
    // classified inside page-comments-routes
    any('comments/*rest', 'allowed', apiComments),
    // classified inside translation-routes
    any('translation/*rest', 'allowed', apiTranslation),
    // classified inside transfer-dashboard
    any('transfers/*rest', 'allowed', apiTransfers),
    any('change-report', 'allowed', apiChangeReport),
  ])
  const pluginApiPrefix = `${paths.pluginPath}/api/`

  /**
   * The backoffice, the Management API and everything that serves an editor.
   *
   * Ordering within this function is load-bearing — `authRoutes` intercepts the
   * security paths before the generic API dispatch — but its position relative
   * to the member routes is not: `/umbraco/members` collides with neither the
   * management prefix, the SPA route list, nor the auth prefix.
   */
  async function serveBackOffice(request: Request, url: URL): Promise<Response | undefined> {
    const { pathname } = url

    if (pathname === setup.path) return setup.handle(request)
    // Until the first administrator exists there is nobody to sign in as.
    if (
      request.method === 'GET' &&
      (pathname === `${paths.backOfficePath}/login` ||
        isSpaRoute(paths.backOfficePath, pathname)) &&
      (await setup.pending())
    )
      return new Response(null, { status: 303, headers: { location: setup.path } })

    if (pathname.startsWith(pluginApiPrefix)) {
      const response = await pluginApiRoutes.handle(
        request,
        pathname.slice(pluginApiPrefix.length),
        { request, url, pathname },
        pluginGate,
      )
      if (response) return response
    }

    // Nor are its files served while it is off (story 309).
    const staticMatch = resolveStaticFile(paths, pathname, {
      site: pathname.startsWith(`${paths.pluginPath}/${SITE_CODE_SEGMENT}/`)
        ? await siteBackOffice.ready()
        : undefined,
      immutable: config.immutableAssets ?? !config.development,
    })
    if (staticMatch) {
      return (
        (await serveStaticFile(staticMatch, request)) ?? new Response('Not Found', { status: 404 })
      )
    }

    const loginAsset = resolveLoginAsset(paths.backOfficePath, pathname)
    if (loginAsset) {
      const response = await serveStaticFile(
        { file: loginAsset, cacheControl: 'no-cache' },
        request,
      )
      if (response) return response
    }

    const graphic = resolveGraphic(paths, pathname)
    if (graphic) {
      const response = await serveStaticFile({ file: graphic, cacheControl: 'no-cache' }, request)
      if (response) return response
    }

    const externalResponse = await backofficeExternal?.handle(request, pathname)
    if (externalResponse) return externalResponse
    const authResponse = await authRoutes.handle(request, pathname)
    if (authResponse) return authResponse

    if (pathname.startsWith(apiPrefix)) {
      if (pathname === `${apiPrefix}openapi.json`) {
        // Umbraco's contract with crombolo's deliberate differences (contracts/src/overrides.ts).
        return new Response(servedContract(managementApiPrefix(paths.backOfficePath)), {
          headers: { 'content-type': 'application/json' },
        })
      }
      // Story 459: a page or type an extension owns says so to a tool reading it.
      return withOwnerHeaders(
        db,
        pathname.slice(apiPrefix.length),
        await keepingSession(request, await api.dispatch(request)),
      )
    }

    // Allowing an agent (story 643): signed in first, then back here.
    if (
      pathname === `${paths.backOfficePath}/agent` &&
      request.method === 'GET' &&
      config.remote.enabled
    ) {
      const sessionId = readCookie(request, names.session)
      if (!sessionId || !(await auth.resolveActiveSession(sessionId)))
        return new Response(null, {
          status: 303,
          headers: {
            location: `${paths.backOfficePath}/login?returnUrl=${encodeURIComponent(`${pathname}${url.search}`)}`,
          },
        })
      const { importmap } = collectManifests(paths, await readyExtensions())
      const requestId = url.searchParams.get('request') ?? ''
      // A declined agent is told so in the background, from this page.
      const agent = await auth.agentOrigin(requestId)
      return backOfficePage(
        renderAgentShell(paths, importmap, { title: config.siteName, request: requestId }),
        agent ? [agent] : [],
      )
    }

    // Approving a command-line sign-in (story 107): signed in first, then back here.
    if (pathname === `${paths.backOfficePath}/device` && request.method === 'GET') {
      const sessionId = readCookie(request, names.session)
      if (!sessionId || !(await auth.resolveActiveSession(sessionId))) {
        const back = `${pathname}${url.search}`
        return new Response(null, {
          status: 303,
          headers: {
            location: `${paths.backOfficePath}/login?returnUrl=${encodeURIComponent(back)}`,
          },
        })
      }
      const { importmap } = collectManifests(paths, await readyExtensions())
      return backOfficePage(
        renderDeviceShell(paths, importmap, {
          title: config.siteName,
          userCode: url.searchParams.get('user_code') ?? undefined,
        }),
      )
    }

    // Approving a push to a protected environment (story 107): the page reads
    // and decides the job through the remote API, as the signed-in person.
    if (
      pathname === `${paths.backOfficePath}/remote-approval` &&
      request.method === 'GET' &&
      config.remote.enabled
    ) {
      const sessionId = readCookie(request, names.session)
      if (!sessionId || !(await auth.resolveActiveSession(sessionId)))
        return new Response(null, {
          status: 303,
          headers: {
            location: `${paths.backOfficePath}/login?returnUrl=${encodeURIComponent(`${pathname}${url.search}`)}`,
          },
        })
      const { importmap } = collectManifests(paths, await readyExtensions())
      return backOfficePage(
        renderRemoteApprovalShell(paths, importmap, {
          title: config.siteName,
          job: url.searchParams.get('job') ?? '',
        }),
      )
    }

    if (pathname === `${paths.backOfficePath}/login`) {
      // Story 446: one way in goes straight there; one that came back refused stays here.
      const only = config.allowLocalLogin ? undefined : config.backofficeIdentityProviders
      if (
        backofficeExternal &&
        only?.length === 1 &&
        request.method === 'GET' &&
        !url.searchParams.has('externalLoginError') &&
        !url.searchParams.has('flow')
      )
        return new Response(null, {
          status: 303,
          headers: {
            location: backofficeExternal.startUrl(
              (only[0] as (typeof only)[number]).oidc.id,
              returnTo(url) ?? paths.backOfficePath,
            ),
            'cache-control': 'no-store',
          },
        })
      const { importmap } = collectManifests(paths, await readyExtensions())
      return backOfficePage(
        renderLoginShell(paths, importmap, {
          defaultUiLanguage: config.defaultUiLanguage,
          keepUserLoggedIn: config.keepUserLoggedIn,
          title: config.siteName,
          usernameIsEmail: true,
          allowUserInvite: false,
          // Offering "forgot password" with no way to send the link is a dead
          // end that looks like a bug; without a sender the option is not there.
          allowPasswordReset: config.allowPasswordReset && canSendUserLinks(),
          disableLocalLogin: !config.allowLocalLogin,
          // Where they were going. Only a path on this site: the login page hands this to the browser once
          // the session exists, so anything else is an open redirect at the worst
          // possible moment, and `javascript:` there would run signed in.
          returnUrl: returnTo(url) ?? paths.backOfficePath,
          externalProviders: config.backofficeIdentityProviders.map((provider) => ({
            name: provider.oidc.name,
            url:
              backofficeExternal?.startUrl(
                provider.oidc.id,
                returnTo(url) ?? paths.backOfficePath,
              ) ?? '',
          })),
        }),
      )
    }

    if (isSpaRoute(paths.backOfficePath, pathname)) {
      const { importmap } = collectManifests(paths, await readyExtensions())
      return backOfficePage(
        renderBackOfficeShell(paths, importmap, {
          defaultUiLanguage: config.defaultUiLanguage,
          keepUserLoggedIn: config.keepUserLoggedIn,
          title: config.siteName,
        }),
      )
    }

    return undefined
  }

  /** A stylesheet or script the Settings section edits, from its folder; nothing else from there. */
  /**
   * A stylesheet or script of the site's: at its plain address, asked again
   * each time; at its hashed address (story 260), kept for a year when the hash
   * is of the bytes sent, and nothing when it is not.
   */
  async function serveSiteFile(
    request: Request,
    root: string,
    pathname: string,
    extension: string,
  ) {
    const fileOf = (path: string) => {
      const segments = decodeURIComponent(path).split('/').slice(2)
      const safe =
        segments.length > 0 &&
        segments.every((s) => s !== '' && s !== '.' && s !== '..' && !s.includes('\\')) &&
        segments.at(-1)?.toLowerCase().endsWith(extension)
      return safe ? Bun.file(join(root, ...segments)) : undefined
    }
    const notFound = (headers: Record<string, string> = {}) =>
      new Response('Not Found', { status: 404, headers })
    const own = fileOf(pathname)
    if (own && (await own.exists())) {
      const bytes = await own.bytes()
      return withNoCache(
        cacheable(request, siteFileResponse(own.type, bytes), bytes, { lifetime: undefined }),
      )
    }
    const hashed = splitHashedAddress(pathname)
    const file = hashed ? fileOf(hashed.path) : undefined
    if (!hashed || !file || !(await file.exists())) return notFound()
    const bytes = await file.bytes()
    // Hashed from the bytes about to be sent, so a change the watcher missed is never kept under this address.
    if (contentHash(bytes) !== hashed.hash) return notFound({ 'cache-control': 'no-store' })
    const response = siteFileResponse(file.type, bytes)
    response.headers.set('cache-control', 'public, max-age=31536000, immutable')
    return response
  }

  /**
   * Story 452: the generated stylesheet, never the site's input of the same name.
   * Its hashed address is kept for a year while this node built it.
   */
  function serveTailwind(request: Request, pathname: string, styles: SiteTailwind): Response {
    const css = pathname === TAILWIND_PATH ? styles.current()?.css : styles.kept(pathname)
    if (css === undefined)
      return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } })
    const bytes = new TextEncoder().encode(css)
    const response = siteFileResponse('text/css;charset=utf-8', bytes)
    if (pathname === TAILWIND_PATH)
      return withNoCache(cacheable(request, response, bytes, { lifetime: undefined }))
    response.headers.set('cache-control', 'public, max-age=31536000, immutable')
    return response
  }

  function siteFileResponse(type: string, bytes: Uint8Array): Response {
    // Bun.serve answers an empty file body 204, and an empty stylesheet is still one.
    return new Response(bytes.length === 0 ? '' : (bytes as BodyInit), {
      status: 200,
      headers: { 'content-type': type },
    })
  }

  function withNoCache(response: Response): Response {
    response.headers.set('cache-control', 'no-cache')
    return response
  }

  /** The item whose file is served, in the language the file is for. */
  const servedItem = async (key: string, urls: readonly string[]) => {
    const item = await mediaCache.item(key)
    if (!item?.languages) return mediaCache.byKey(key)
    for (const url of urls) {
      const found = await mediaCache.byUrl(url)
      if (found) return found
    }
    return mediaCache.byKey(key)
  }

  /**
   * An uploaded file from the media store; an image with a resize or crop query
   * is served as that variant, computed once and cached in the store.
   *
   * Only a file something owns is served (story 196): a media item, found
   * through its indexed `file_url`, or a page's upload value (`node_file`). A protected one, and its crops, go only to someone who
   * may read it, streamed by this server and kept by nobody; anyone else gets
   * 404, so a guessed or shared address does not say the file exists.
   *
   * An open file whose store serves its own bytes (a CDN, a presigned bucket
   * URL) gets the browser sent straight there. Otherwise this streams them —
   * from the local file when there is one, so a disk-backed site still gets
   * sendfile.
   */
  async function serveMedia(
    request: Request,
    pathname: string,
    search: URLSearchParams,
  ): Promise<Response> {
    const key = mediaFiles.key(pathname)
    if (!key) return new Response('Not Found', { status: 404 })
    if (isPersonPicture(key)) return servePersonPicture(request, key, search)
    const owners = new MediaAccessRepository(db)
    const urls = [`/media/${key}`, pathname]
    const owner = await owners.byUrl(urls)
    if (!owner && (await new UserRepository(db).isPicture(urls)))
      return servePersonPicture(request, key, search)
    // Story 390: on a workspace's site, a file only its own media names is served too;
    // on Main's, an unmerged file is as missing as one that is not there.
    const site = workspaceSiteScope.getStore()
    const own = !owner && !(await owners.ownedElsewhere(urls))
    const unowned = own && !(site?.workspace && (await servedThere(request, site, urls)))
    // Story 866: anywhere else, for whoever may open its item in the workspace, as its Details do.
    const opened = unowned ? await openedInWorkspace(request, urls) : undefined
    if (unowned && !opened) return new Response('Not Found', { status: 404 })
    // Story 846: an earlier version's file is for who may open the item, unless something else
    // shows it: a page's upload, or the workspace whose site this is.
    const earlier =
      owner !== undefined &&
      !owner.current &&
      !(await owners.ownedElsewhere(urls)) &&
      !(site?.workspace && (await shownInWorkspace(site.workspace.id, owner.key, urls)))
    const isProtected = owner ? earlier || mediaAccess.isProtected(owner) : opened !== undefined
    if (
      owner &&
      isProtected &&
      !(earlier
        ? await mediaAccess.mayOpen(request, owner)
        : await mediaAccess.mayRead(request, owner))
    )
      return new Response('Not Found', { status: 404 })
    // Story 659: on a workspace's site, a file its staged change carries, held apart until merged.
    const shownBy = opened ?? site?.workspace
    const staged = shownBy ? await openStaged(mediaStore, shownBy.key, key) : undefined
    if (staged)
      return new Response((await staged.bytes()) as Uint8Array<ArrayBuffer>, {
        headers: {
          'cache-control': PRIVATE_NO_STORE,
          'x-content-type-options': 'nosniff',
          'content-type': staged.contentType,
          ...(/^(?:image\/svg\+xml|text\/html|application\/xhtml\+xml|(?:text|application)\/xml)\b/.test(
            staged.contentType,
          )
            ? { 'content-security-policy': 'sandbox' }
            : {}),
        },
      })
    // Media is what someone else uploaded, served from this origin, so a browser
    // must not guess a type the store did not give.
    // A file's bytes never change at its address — a replacement is placed in a
    // new folder — so it is kept for a year unless its media item or type says
    // otherwise (story 057). Resized images follow their original.
    const item = isProtected || !owner ? undefined : await servedItem(owner.key, urls)
    const chosen = item
      ? lifetimeFor(
          caching,
          { typeAlias: item.mediaType.alias, value: (alias) => item.value(alias) },
          { site: false },
        )
      : undefined
    const cacheable = {
      'cache-control': isProtected
        ? PRIVATE_NO_STORE
        : (cacheControl(chosen) ?? 'public, max-age=31536000, immutable'),
      'x-content-type-options': 'nosniff',
      ...(caching.tagHeader && item ? { [caching.tagHeader]: item.key } : {}),
    }
    /**
     * `sandbox` for the types that carry script, which Umbraco's upload rules
     * allow into the library as ours do. Only those: opening a PDF inline is
     * something a media library is expected to do, and sandboxing every response
     * would take that away to no purpose. An `<img src>` is unaffected either way
     * — what this stops is opening an SVG or an HTML file as a page.
     */
    const protective = (contentType: string) =>
      /^(?:image\/svg\+xml|text\/html|application\/xhtml\+xml|(?:text|application)\/xml)\b/.test(
        contentType,
      )
        ? { ...cacheable, 'content-security-policy': 'sandbox' }
        : cacheable
    // A prefix may be a path on this host as well as an absolute URL, and
    // Response.redirect insists on the latter. A protected file is never sent
    // elsewhere, where nobody would check who asked.
    const elsewhereFor = (storeKey: string) =>
      isProtected ? undefined : mediaStore.publicUrl?.(storeKey)
    const sendTo = (location: string) =>
      new Response(null, { status: 302, headers: { location, ...cacheable } })
    const imaging = parseImagingQuery(search)
    const extension = key.split('.').pop()?.toLowerCase() ?? ''

    if (imaging && DEFAULT_UPLOAD_SETTINGS.imageFileTypes.includes(extension)) {
      const source = await mediaStore.get(key)
      if (source) {
        try {
          const variant = await images.variant(source, imaging)
          const elsewhere = elsewhereFor(variant.key)
          if (elsewhere) return sendTo(elsewhere)
          return new Response(variant.bytes as Uint8Array<ArrayBuffer>, {
            headers: { ...cacheable, 'content-type': variant.contentType },
          })
        } catch (error) {
          log.error('Could not process image {path}', { path: pathname, error })
        }
      }
    }

    const elsewhere = elsewhereFor(key)
    if (elsewhere) return sendTo(elsewhere)
    const stored = await mediaStore.get(key)
    if (!stored) return new Response('Not Found', { status: 404 })
    const headers = { ...protective(stored.contentType), 'content-type': stored.contentType }
    if (stored.localPath) return new Response(Bun.file(stored.localPath), { headers })
    return new Response((await stored.bytes()) as Uint8Array<ArrayBuffer>, { headers })
  }

  /**
   * Story 868: a person's picture, for anyone signed in to the back office and nobody else. Kept
   * by the browser alone, which asks again each time, and never sent to a public address.
   */
  async function servePersonPicture(
    request: Request,
    key: string,
    search: URLSearchParams,
  ): Promise<Response> {
    const missing = () =>
      new Response('Not Found', { status: 404, headers: { 'cache-control': PRIVATE_NO_STORE } })
    if (!(await callerOf(siteRequestAsked.getStore() ?? request))) return missing()
    if (!(await new UserRepository(db).isPicture([`/media/${key}`]))) return missing()
    const etag = `"${new Bun.CryptoHasher('sha1').update(`${key}?${search}`).digest('hex')}"`
    const headers = {
      'cache-control': 'private, no-cache',
      vary: 'Cookie, Authorization',
      etag,
      'x-content-type-options': 'nosniff',
    }
    if (request.headers.get('if-none-match') === etag)
      return new Response(null, { status: 304, headers })
    const source = await mediaStore.get(key)
    if (!source) return missing()
    try {
      const imaging = isPersonPicture(key) ? parseImagingQuery(search) : undefined
      const { bytes, contentType } = imaging
        ? await images.variant(source, imaging)
        : isPersonPicture(key)
          ? { bytes: await source.bytes(), contentType: source.contentType }
          : // Not prepared yet, so never the file itself.
            { bytes: await squarePicture(await source.bytes()), contentType: 'image/webp' }
      return new Response(bytes as Uint8Array<ArrayBuffer>, {
        headers: { ...headers, 'content-type': contentType },
      })
    } catch (error) {
      log.debug('A picture could not be read: {error}', { error })
      return missing()
    }
  }

  /**
   * A media file, or a variant of an image, sent to someone the media
   * capability has already let read it (story 198): streamed by this server
   * and kept by nobody, as a protected file is.
   */
  async function streamMemberFile(src: string, search: URLSearchParams): Promise<Response> {
    const key = mediaFiles.key(src)
    const source = key ? await mediaStore.get(key) : undefined
    if (!key || !source)
      return new Response('Not Found', {
        status: 404,
        headers: { 'cache-control': PRIVATE_NO_STORE },
      })
    const headers = { 'cache-control': PRIVATE_NO_STORE, 'x-content-type-options': 'nosniff' }
    const imaging = parseImagingQuery(search)
    const extension = key.split('.').pop()?.toLowerCase() ?? ''
    if (imaging && DEFAULT_UPLOAD_SETTINGS.imageFileTypes.includes(extension)) {
      try {
        const variant = await images.variant(source, imaging)
        return new Response(variant.bytes as Uint8Array<ArrayBuffer>, {
          headers: { ...headers, 'content-type': variant.contentType },
        })
      } catch (error) {
        log.error('Could not process image {path}', { path: src, error })
      }
    }
    return new Response((await source.bytes()) as Uint8Array<ArrayBuffer>, {
      headers: { ...headers, 'content-type': source.contentType },
    })
  }

  /**
   * Preview: a signed-in editor with the preview cookie sees drafts. The
   * backoffice's preview app frames `/<document key>`; a routed URL renders the
   * draft of the page it resolves to.
   */
  async function renderPreview(
    request: Request,
    pathname: string,
    host: string,
  ): Promise<RenderResult | undefined> {
    // Story 721: a workspace's site shows what would go live; its preview, its drafts.
    const site = workspaceSiteScope.getStore()
    if (site && !site.drafts) return undefined
    const editor = readCookie(request, PREVIEW_COOKIE) ? await editorOf(request) : undefined
    // Story 368: else a used preview link, for its one page.
    const link = editor ? undefined : await linkedPreview(request)
    const principal = editor ?? link?.principal
    if (!principal) return undefined
    const place = await previewPlaceOf(siteRequestAsked.getStore() ?? request)
    if (place && 'gone' in place) return { status: 'notFound' }
    const workspace = site?.drafts ? site.workspace : undefined
    if (link && !sameWorkspaceKey(link.workspace, workspace?.key)) return undefined
    const byKey = UUID_PATH.exec(pathname)
    const key = byKey?.[1] ?? (await cache.resolve(host, pathname))?.content.key
    if (!key) return undefined
    if (link && normaliseUuid(key) !== normaliseUuid(link.document)) return undefined
    const culture = link ? link.culture : new URL(request.url).searchParams.get('culture')
    const draft = await draftModel(key, culture, principal, workspace)
    if (!draft) return undefined
    // The visitor: signed out, or a stand-in member of groups the editor chose (story 443), or
    // whoever the visit is signed in as from its scratch store (story 733).
    const visiting = link?.workspace ? undefined : await members.visiting()
    const member = visiting?.member ?? (link ? undefined : await previewMember(request, principal))
    return asDeveloper(request, editor, draft, { host, pathname }, async (developer) =>
      renderer.renderModel(draft.content, draft.culture, {
        ...(await pageRequest(request)),
        member,
        ...(visiting ? { antiforgery: visiting.antiforgery } : {}),
        search: siteSearchFor(db, cache, member),
        site: siteServicesFor(member),
        // Blocks with no component say so here, and only here (story 184).
        preview: true,
        ...developer,
        // Story 724: its forms say they were drawn in a preview, and it shows what one answered.
        actions: {
          flash: siteActions.readFlash(readCookie(request, ACTION_FLASH_COOKIE)),
          place: actionPlaceField(true),
        },
      }),
    )
  }

  /**
   * Story 800: a draft drawn for an editor's preview, as a developer render with its report kept
   * where they turned Page tools on and the preview's own frame asks for it.
   */
  async function asDeveloper(
    request: Request,
    editor: Principal | undefined,
    page: { content: PublishedContent; culture: string | null },
    at: { host: string; pathname: string },
    render: (developer: { developer?: true }) => Promise<DeveloperRenderResult>,
  ): Promise<RenderResult> {
    const office = editor && drawnForTools(request, editor)
    if (!editor || !office) return render({})
    const run = previewChain.getStore()
    const lines = run?.lines ?? new LineRecorder()
    const result = await lines.run(() => render({ developer: true }))
    const shown = workspaceSiteScope.getStore()?.workspace
    const workspace = shown && (await new WorkspaceRepository(db).byId(shown.id))
    const about = {
      principal: editor,
      page: reportedPage(page),
      versions: await versionsOf(request, page.content.key),
      ...(workspace ? { workspace } : {}),
    }
    const tools = await toolsOf(db, result, about, mayOpenIn(editor, workspace))
    const code = developerToolsRefusal(config, editor) === undefined
    const marked =
      result.status === 'ok' ? { ...result, html: markedFor(result.html, tools, code) } : result
    if (!code) {
      developerPages.set(request, {
        report: await keepPageReport(db, result, about, tools),
        office,
      })
      return marked
    }
    const asked = new URL((siteRequestAsked.getStore() ?? request).url)
    const reported = await keepReport(
      db,
      result,
      {
        ...about,
        lines,
        types: reportTypes,
        tools,
        route: await routeReported(request, await requestPlace(request), {
          page,
          result,
          // The back office's frame asks for a page by its key, which is no address of the site's.
          ...(UUID_PATH.test(at.pathname) || UUID_PATH.test(asked.pathname)
            ? {}
            : { asked: { url: asked, ...at } }),
          chain: async () => run?.chain,
          ran: run?.ran ?? new Set(),
          ...(workspace ? { workspace } : {}),
        }),
      },
      config,
    )
    if (reported) developerPages.set(request, { report: reported.report.id, office, reported })
    if (reported && run) run.reported = reported
    return marked
  }

  /**
   * Story 582: what a page or Library item is called that a preview shows something of, or
   * undefined where this person may not open it.
   */
  const mayOpenIn =
    (
      principal: Principal,
      workspace: { id: number } | undefined,
      /** Every page's draft, for an app's preview: who may read each is told from where it is. */
      drafts?: PublishedCache,
    ): PageToolsAsked['mayOpen'] =>
    async ({ kind, key, culture }) => {
      if (kind === 'page' && drafts) {
        const page = await drafts.byKey(key, culture)
        // What the Delivery API leaves out is not told to the app this way either.
        if (!page || !isAllowedContentType(deliverySettings, page.contentType.alias))
          return undefined
        const above = await drafts.ancestorsOf(page, culture)
        const chain = [page, ...above].reverse().map((one) => one.key)
        return (await previewsOf(db, principal, workspace))(chain) ? page.name : undefined
      }
      if (kind === 'page') {
        if (!(await mayReadDraft(principal, key, workspace))) return undefined
        return (await cache.byKey(key, culture))?.name
      }
      const places = workspace ? createNodeLookup(db, workspace.id) : nodeLookup
      const chain = (await places.elements([key])).get(key.toLowerCase())
      if (
        !chain ||
        !mayChangeAt(principal, 'element', chain.chain, [], chain.trashed) ||
        !grantedOn(principal, 'element', chain.chain).has(ElementPermissions.Read)
      )
        return undefined
      return (await (drafts ?? cache).valueContext(culture))?.element?.(key)?.name ?? undefined
    }

  /**
   * Story 827: Page tools for a page the site's app draws in the preview window, from what the script
   * in it said, with what that is to look for. Kept nowhere.
   */
  async function appPageReport(request: Request, principal: Principal): Promise<Response> {
    const headers = { 'cache-control': PRIVATE_NO_STORE }
    const refusal = pageToolsRefusal(principal)
    if (refusal) return Response.json({ status: 403, ...refusal }, { status: 403, headers })
    const asked = appPageFrom(await request.text())
    const place = await previewPlaceOf(request)
    const workspace = place && 'workspace' in place ? place.workspace : undefined
    const answer = async (): Promise<Response> => {
      const none = () => Response.json({ title: 'There is no such page' }, { status: 404, headers })
      if (!asked || !appPreview || (place && 'gone' in place)) return none()
      const from = await draftsHere()
      const shown = await pageShown(from, new URL(request.url).host, asked)
      if (!shown || !(await mayReadDraft(principal, shown.key, workspace))) return none()
      const { key, culture } = shown
      const content = (await from.navigation(culture)).byKey(key)
      if (!content || !isAllowedContentType(deliverySettings, content.contentType.alias))
        return none()
      const context = await from.valueContext(culture)
      const items = asked.names.flatMap(({ item }) =>
        item ? (context.content?.(item) ?? context.element?.(item) ?? []) : [],
      )
      const said = await fieldsSaid(
        content,
        [...items, ...(await pagesRound(from, content, culture))],
        { named: asked.names, head: headWords(asked.head) },
      )
      const page = reportedPage({ content, culture })
      const tools = await pageToolsOf({
        page,
        data: said.data,
        fields: said.fields,
        head: await reportHead(db, headHtml(asked.head), await versionsOf(request, key)),
        typeOf: fieldsOfTypes(
          new ContentTypeRepository(
            db,
            workspace ? { workspace: { id: workspace.id, key: workspace.key } } : {},
          ),
        ),
        mayOpen: mayOpenIn(principal, workspace, from),
      })
      return Response.json(
        {
          version: DEVELOPER_REPORT_VERSION,
          id: crypto.randomUUID(),
          made: new Date().toISOString(),
          status: 'drawn',
          page: { key, name: page.name, culture },
          workspace: workspace ? { key: workspace.key, name: workspace.name } : null,
          tools,
          app: appParts(said, tools),
        },
        { headers },
      )
    }
    return workspace ? inWorkspaceOf(workspace, '', answer, { drafts: true }) : answer()
  }

  /** The back office whose Page tools a preview's page is drawn for; undefined for none. */
  const drawnForTools = (request: Request, editor: Principal): string | undefined =>
    readCookie(request, PREVIEW_COOKIE) && mayBeFramed(request)
      ? developerOffice(request, editor)
      : undefined

  /** Story 803: logs something of a page once it is drawn, and among its lines where it has them. */
  async function logOfPage(request: Request, write: () => void): Promise<void> {
    const reported = developerPages.get(request)?.reported
    if (!reported) return write()
    await reported.lines.run(async () => write())
    await keepReported(db, reported)
  }

  /** Story 805: how a page's address was matched and what a visitor there is sent. */
  const routeReported = (
    request: Request,
    place: InterceptPlace,
    asked: Omit<RouteAsked, 'origin' | 'sharing'>,
  ) =>
    reportRoute(
      { db, cache, caching },
      {
        ...asked,
        origin: publicOrigin(request, config),
        // Drawn once more, as the visitor's: what its code wraps is not done, nor listed as this page's.
        sharing: (key, culture) =>
          interceptIn(
            place,
            'Page tools, for what a visitor is sent',
            () => sharingOf(request, key, culture),
            [],
            core.interception,
          ),
      },
    )

  /** The developer renders answering a request now, for the script each carries (story 800). */
  const developerPages = new WeakMap<Request, DeveloperPage & { reported?: ReportedPage }>()

  const reportedPage = ({
    content,
    culture,
  }: {
    content: PublishedContent
    culture: string | null
  }) => ({
    key: content.key,
    name: content.name,
    type: content.contentType.alias,
    culture,
    url: content.url,
  })

  /** Story 807: a page's languages with their addresses, as `<SeoHead>` offers them. */
  const versionsOf = async (request: Request, key: string) =>
    languageVersions(urlsIn(await cache.snapshot(), key), publicOrigin(request, config))

  /** What every rendered page is told about the request and the site's search defaults. */
  async function pageRequest(request: Request) {
    return {
      origin: publicOrigin(request, config),
      url: request.url,
      headers: withoutBackOfficeCookies(request.headers, names),
      seo: (culture: string | null) => seo.siteDefaults(culture),
      signal: request.signal,
      staff: async () => (await editorOf(request)) !== undefined,
      // Story 570: an address beneath a catalogue that no page answers.
      ...(core.commerceHandles
        ? {
            productAt: (handle: string) =>
              core.commerceHandles?.productAt(handle) ?? Promise.resolve(undefined),
          }
        : {}),
    }
  }

  /**
   * The front end: resolve the route against the published cache and render.
   *
   * Public access is enforced here, not in the renderer: a protected page is
   * *rewritten* to its login or error page, as Umbraco does, so the visitor
   * keeps the URL they asked for. Preview is exempt — only a signed-in editor
   * reaches it.
   */
  /**
   * A page, through the route and page stages of the chain when it has them:
   * the route stage once the page is found (a redirect the tables answer comes
   * first), the page stage once its access is decided. Access is always checked
   * on the page that finally renders.
   */
  async function renderSite(
    request: Request,
    pathname: string,
    host: string,
    run?: ChainRun,
  ): Promise<Response> {
    if (!run) return renderPage(request, pathname, host)
    const { chain } = run
    if (hasMiddleware(chain.route) && !run.routed) {
      const resolved = run.preview ? undefined : await cache.resolve(host, pathname)
      const redirected =
        resolved?.redirect !== undefined ||
        (!resolved && !run.preview && (await cache.redirect(host, pathname)) !== undefined)
      // The redirect tables answer first, and there is no page for the later stages.
      if (redirected) return renderPage(request, pathname, host)
      run.routed = true
      return inMiddleware(run, () =>
        runStage({
          stage: 'route',
          chain: chain.route,
          request,
          budget: run.budget,
          ran: run.ran,
          context: (current) => chainContext(current, run, { page: resolved?.content }),
          inner: (current) =>
            outsideChain(() => {
              const to = new URL(current.url)
              if (to.pathname === pathname)
                return pageStage(current, pathname, host, run, resolved?.content)
              // Resolved again from the start: redirects, access, the page found there.
              assertSiteTarget(to, run)
              return renderSite(current, to.pathname, host, run)
            }),
        }),
      )
    }
    return pageStage(request, pathname, host, run)
  }

  /** The page stage: after access is decided, so it sees the page that renders and may not change it. */
  async function pageStage(
    request: Request,
    pathname: string,
    host: string,
    run: ChainRun,
    found?: PublishedContent,
  ): Promise<Response> {
    const { chain } = run
    if (!hasMiddleware(chain.page)) return renderPage(request, pathname, host)
    const resolved = found || run.preview ? undefined : await cache.resolve(host, pathname)
    const content = found ?? resolved?.content
    // A redirect has no page to see, so the redirect tables and `umbracoRedirect` answer first.
    if (
      resolved?.redirect !== undefined ||
      (!content && !run.preview && (await cache.redirect(host, pathname)) !== undefined)
    )
      return renderPage(request, pathname, host)
    const member = (run.preview ? await members.visiting() : await members.session(request))?.member
    let shown = content
    if (content) {
      const decision = await members.decide(content, member)
      if (decision.status === 'substitute')
        shown = (await cache.byKey(decision.contentKey, content.culture)) ?? content
    }
    return inMiddleware(run, () =>
      runStage({
        stage: 'page',
        chain: chain.page,
        request,
        budget: run.budget,
        ran: run.ran,
        context: (current) => chainContext(current, run, { page: shown, member }),
        inner: (current) =>
          outsideChain(() => {
            if (new URL(current.url).pathname !== pathname)
              throw new MiddlewareError(
                'the page stage',
                'A rewrite is refused in the page stage: which page renders, and who may see it, is already decided.',
              )
            return renderPage(current, pathname, host)
          }),
      }),
    )
  }

  function pageEtag(basis: string, content: PublishedContent, host: string, search: string) {
    return publishedEtag([basis, content.key, content.culture, host, search])
  }

  /**
   * A `304` for a page a cache already holds, without rendering it (story
   * 258): only to a visitor nothing personal is shown to, for the ETag this
   * server last answered the address with, while it is still the page's and
   * the page is still public.
   */
  async function unchangedPage(
    request: Request,
    pathname: string,
    host: string,
  ): Promise<Response | undefined> {
    if (rememberedPages.size === 0 || !request.headers.has('if-none-match')) return undefined
    if (personalCookies.some((name) => readCookie(request, name)) || carriesVisit(request))
      return undefined
    const search = new URL(request.url).search
    const answer = rememberedPages.get(`${host}${pathname}${search}`)
    if (!answer || !notModified(request, answer.etag)) return undefined
    const content = await cache.byKey(answer.key, answer.culture)
    const basis = validatorBasis(true)
    if (!basis || !content || pageEtag(basis, content, host, search) !== answer.etag)
      return undefined
    // Public access is not in the snapshot, and this server may not have caught up with a change to it.
    if ((await members.decide(content, undefined)).status !== 'allowed') return undefined
    return unchanged(answer.headers)
  }

  /**
   * A `'use deferred'` part for the visitor (story 263): the page it sits on,
   * as they may see it, rendered down to that part. Never kept, and nothing
   * for an address this site did not sign or a page they may not see.
   */
  function deferredPart(request: Request, url: URL): Promise<Response> {
    const module = readDeferredAddress(url.searchParams, verifyDeferred)?.module
    const from = module ? `the deferred part ${module}` : 'a deferred part'
    return renderAt(request, from, () => deferredPartOnce(request, url))
  }

  async function deferredPartOnce(request: Request, url: URL): Promise<Response> {
    const unkept = { 'cache-control': PRIVATE_NO_STORE }
    const part = readDeferredAddress(url.searchParams, verifyDeferred)
    const content = part ? await cache.byKey(part.key, part.culture) : undefined
    if (!part || !content) return new Response(null, { status: 404, headers: unkept })
    const session = await members.session(request)
    const member = session?.member
    if ((await members.decide(content, member)).status !== 'allowed')
      return new Response(null, { status: 404, headers: unkept })
    const result = await renderer.renderModel(content, part.culture, {
      member,
      antiforgery: session?.antiforgery,
      part,
      signDeferred,
      search: siteSearchFor(db, cache, member, searchCounter),
      site: siteServicesFor(member),
      actions: { place: actionPlaceField(await previewsMain(request)) },
      ...(await pageRequest(request)),
    })
    if (result.status !== 'ok') return new Response(null, { status: 404, headers: unkept })
    return new Response(result.html, {
      headers: { 'content-type': 'text/html; charset=utf-8', ...unkept },
    })
  }

  /** The group keys this user's preview cookie names; none when it is another user's. */
  function previewMemberGroupKeys(request: Request, principal: Principal) {
    return previewGroupKeys(
      readPreviewMember(readCookie(request, PREVIEW_MEMBER_COOKIE), principal.id),
    )
  }

  /**
   * The member a preview renders as (story 443): a stand-in in the groups this
   * user chose that still exist, named as they are now; signed out with none.
   */
  async function previewMember(request: Request, principal: Principal) {
    const keys = previewMemberGroupKeys(request, principal)
    if (keys.length === 0) return undefined
    const groups = await memberGroupsNamed().catch((error: unknown) => {
      if (membersSourceResponse(error)) return []
      throw error
    })
    const chosen = chosenGroups(keys, groups)
    return chosen.length > 0 ? previewStandIn(chosen.map((g) => g.name)) : undefined
  }

  /**
   * Story 799: a page's draft drawn as a developer render, signed out and sent nowhere, for the
   * report of what drew it. Undefined where whoever asks may not read it.
   */
  const developerTools = createDeveloperTools({
    db,
    config,
    mayPreviewIn,
    async draw(request, key, { principal, culture, workspace, waits }) {
      const work = async () => {
        const draft = await draftModel(key, culture, principal, workspace)
        if (!draft) return undefined
        const { content } = draft
        const address = new URL(content.url, publicOrigin(request, config))
        const place = {
          preview: true,
          workspace: workspace?.name,
          ...(workspace ? { workspaceKey: workspace.key } : {}),
        }
        const lines = new LineRecorder()
        const result = await lines.run(() =>
          interceptIn(
            place,
            `Page tools, for the page ${address.pathname}`,
            async () =>
              renderer.renderModel(content, draft.culture, {
                ...(await pageRequest(new Request(address))),
                search: siteSearchFor(db, cache, undefined),
                site: siteServicesFor(undefined),
                preview: true,
                developer: true,
                actions: { place: actionPlaceField(true) },
              }),
            [],
            core.interception,
          ),
        )
        const reported = await keepReport(
          db,
          result,
          {
            principal,
            lines,
            page: reportedPage(draft),
            versions: await versionsOf(request, content.key),
            types: reportTypes,
            waits,
            ...(workspace ? { workspace } : {}),
            route: await routeReported(request, place, {
              page: draft,
              result,
              chain: chainFor,
              ran: new Set(),
              ...(workspace ? { workspace } : {}),
            }),
          },
          config,
        )
        return reported?.report
      }
      if (!workspace) return work()
      const site = await workspaceSites.siteFor({ id: workspace.id, key: workspace.key })
      return workspaceSiteScope.run({ ...site, drafts: true }, work)
    },
  })

  /**
   * Whether a published page's copies are shared, and what stops it (story
   * 264): rendered as a signed-out visitor and sent nowhere, for the Info panel.
   */
  async function sharingOf(
    request: Request,
    key: string,
    culture: string | null,
  ): Promise<PageSharing> {
    const content = await cache.byKey(key, culture)
    if (!content) return { status: 'unpublished' }
    if ((await members.decide(content, undefined)).status !== 'allowed')
      return { status: 'membersOnly' }
    const address = new URL(content.url, publicOrigin(request, config))
    const page = new Request(address)
    // A cart is each visitor's own, whatever it reads.
    let personal = content.contentType.alias === COMMERCE_CART_TYPE_ALIAS
    const result = await renderer.renderModel(content, content.culture, {
      access: async (shown) => {
        const decision = await members.decide(shown, undefined)
        if (decision.status !== 'allowed') personal = true
        return decision
      },
      search: siteSearchFor(db, cache, undefined),
      site: siteServicesFor(undefined),
      signDeferred,
      ...(await pageRequest(page)),
      staff: async () => false,
    })
    if (result.status !== 'ok')
      return {
        status: 'notRendered',
        ...(result.status === 'error' ? { message: result.error.message } : {}),
        ...(result.status === 'outcome' && result.outcome.location
          ? { location: result.outcome.location }
          : {}),
      }
    return {
      status: personal || result.personal ? 'notShared' : 'shared',
      lifetime: pageLifetime(result),
      checkedWithoutRendering:
        publishedValidator && validatorFor(caching, [content.contentType.alias]) === 'published',
      memberFiles: result.memberFiles ?? [],
      content,
    }
  }

  /** What the Info panel is told of a page's copies. */
  async function pageSharing(request: Request, key: string, principal: Principal) {
    if (!(await canReadDocument(principal, key, nodeLookup)))
      return new Response('Not Found', { status: 404 })
    const culture = new URL(request.url).searchParams.get('culture') || null
    const sharing = await sharingOf(request, key, culture)
    if (sharing.status === 'notRendered')
      return Response.json({ status: sharing.status, message: sharing.message })
    if (sharing.status === 'unpublished' || sharing.status === 'membersOnly')
      return Response.json(sharing)
    const { status, content, lifetime, checkedWithoutRendering } = sharing
    const views = `${basename(config.componentsDir)}/`
    const memberFiles = sharing.memberFiles.map((file) =>
      file.startsWith(views) ? `/${file.slice(views.length)}` : file,
    )
    // Where its sharing is chosen: its own "Keep copies for", once its type has Caching.
    const types = new ContentTypeRepository(db)
    const type = await types.byAlias(content.contentType.alias)
    const hasKeepFor = async (
      t: Awaited<ReturnType<typeof types.byKey>>,
      seen = new Set<string>(),
    ): Promise<boolean> => {
      if (!t || seen.has(t.key)) return false
      seen.add(t.key)
      if (t.properties.some((p) => p.alias === CACHE_KEEP_FOR_ALIAS)) return true
      for (const c of t.compositions)
        if (await hasKeepFor(await types.byKey(c.contentTypeKey), seen)) return true
      return false
    }
    return Response.json({
      status,
      options: { keepFor: await hasKeepFor(type) },
      keptFor: lifetime === undefined ? null : lifetime === 'none' ? 0 : lifetime.maxAge,
      checkedWithoutRendering,
      memberFiles,
    })
  }

  /** A page's lifetime: its own "Keep copies for", its template's `revalidate`, its type's, the site's. */
  function pageLifetime(result: { content: PublishedContent; revalidate?: number | false }) {
    const item = {
      typeAlias: result.content.contentType.alias,
      value: (alias: string) => result.content.value(alias),
    }
    // A page's own "Keep copies for" still wins over its template's `revalidate`.
    return (
      (result.revalidate === undefined
        ? undefined
        : chosenLifetime(result.content.value(CACHE_KEEP_FOR_ALIAS))) ??
      revalidateLifetime(result.revalidate, caching.staleIfError) ??
      lifetimeFor(caching, item)
    )
  }

  /**
   * Story 725: a render at the request's place, its templates' wrapped operations intercepted
   * off the live site and listed in what it answers.
   */
  async function renderAt(
    request: Request,
    from: string,
    render: () => Promise<Response>,
  ): Promise<Response> {
    const intercepted: InterceptedOperation[] = []
    const response = await interceptIn(
      await requestPlace(request),
      from,
      render,
      intercepted,
      core.interception,
    )
    return answerIntercepted(response, intercepted, carryIntercepted)
  }

  /** A page, and an action's flash cleared once it has been read (story 219). */
  async function renderPage(request: Request, pathname: string, host: string): Promise<Response> {
    const response = await renderAt(request, `the page ${pathname}`, async () => {
      const answer = await renderPageOnce(request, pathname, host)
      const tools = developerPages.get(request)
      return tools ? withDeveloperScript(answer, tools) : answer
    })
    if (!readCookie(request, ACTION_FLASH_COOKIE)) return response
    // Rebuilt rather than changed: a redirect's headers cannot be.
    const headers = new Headers(response.headers)
    headers.append('set-cookie', expireCookie(ACTION_FLASH_COOKIE, config.secureCookies))
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }

  /**
   * Story 726: the page at an address as the visit's scratch store has it, off the live site;
   * undefined when the store holds nothing of it, which a request with no visit's cookie is
   * told before anything is read.
   */
  async function scratchRender(
    request: Request,
    pathname: string,
    host: string,
  ): Promise<RenderResult | undefined> {
    if (!carriesVisit(request)) return undefined
    const site = workspaceSiteScope.getStore()
    const preview = site ? Boolean(site.drafts) : await previewsMain(request)
    if (!site?.workspace && !preview) return undefined
    const place = await scratch.visitOf(request, site?.workspace?.key ?? '')
    if (!place) return undefined
    const pages = await scratchRecords<ScratchPage>(db, place, 'page')
    if (pages.length === 0) return undefined
    const held = new Map(pages.map((record) => [normaliseUuid(record.key), record.data]))
    const asked = UUID_PATH.exec(pathname)?.[1]
    const resolved = asked ? undefined : await cache.resolve(host, pathname)
    let key = asked ? normaliseUuid(asked) : resolved && normaliseUuid(resolved.content.key)
    let culture = resolved?.culture ?? null
    let url = resolved?.content.url
    if (!key || !held.has(key)) {
      if (resolved) return undefined
      for (const [made, page] of held) {
        if (!page.made || !page.published || page.deleted) continue
        const parentUrl = page.parent ? (await cache.byKey(page.parent))?.url : undefined
        if (page.parent && parentUrl === undefined) continue
        if (sameAddress(madeUrl(page, parentUrl, null), pathname)) {
          key = made
          url = madeUrl(page, parentUrl, null)
          break
        }
      }
      if (!key || !held.has(key)) return undefined
    }
    const page = held.get(key) as ScratchPage
    if (page.deleted || (!page.published && !(preview && asked))) return { status: 'notFound' }
    const workspace = site?.workspace ? { workspace: site.workspace.id } : {}
    const options = {
      nodeState: schema.nodeState,
      nodeId: schema.nodeId,
      environment: config.environment,
      ...workspace,
    }
    const live = page.made ? undefined : await loadDraftNode(db, key, options)
    const parent =
      page.made && page.parent ? await loadDraftNode(db, page.parent, options) : undefined
    const node = scratchNode(key, page, live, parent)
    const snapshot = await cache.snapshot()
    if (node.cultures.length > 0 && !culture)
      culture = snapshot.defaultCulture ?? node.cultures[0] ?? null
    const content = markScratchContent(
      contentForNode(node, url ?? `/${key}`, culture, snapshot.languages)
        .withValueContext(await cache.valueContext(culture))
        .withAncestors(await cache.ancestorsOf(node, culture)),
      node,
    )
    const editor = preview ? await editorOf(request) : undefined
    const session = editor ? await members.visiting() : await members.session(request)
    const member = session?.member ?? (editor ? await previewMember(request, editor) : undefined)
    const link = preview && !editor ? await linkedPreview(request) : undefined
    const linked =
      link &&
      sameWorkspaceKey(link.workspace, site?.workspace?.key) &&
      normaliseUuid(link.document) === key
    const reader = editor ?? (linked ? link.principal : undefined)
    const read = page.made ? page.parent : key
    const mayRead = reader && (!read || (await mayReadDraft(reader, read, site?.workspace)))
    // Drawn for its visit, it is still for its members alone: anyone else gets the page's own answer.
    if (!mayRead && (await members.decide(content, member)).status !== 'allowed') return undefined
    const shown = { content, culture }
    return asDeveloper(request, editor, shown, { host, pathname }, async (developer) =>
      renderer.renderModel(content, culture, {
        ...(await pageRequest(request)),
        member,
        ...(session ? { antiforgery: session.antiforgery } : {}),
        search: siteSearchFor(db, cache, member),
        site: siteServicesFor(member),
        ...(preview ? { preview: true } : {}),
        ...developer,
        actions: {
          flash: siteActions.readFlash(readCookie(request, ACTION_FLASH_COOKIE)),
          place: actionPlaceField(preview),
        },
      }),
    )
  }

  /**
   * Story 738: the checkout of a cart off the live site, which makes a temporary order in the
   * visit's store and goes to it, and the orders, each answered to its visit alone.
   */
  async function scratchOrders(request: Request, url: URL): Promise<Response> {
    const refused = (status: number, headers: Record<string, string> = {}) =>
      new Response(status === 404 ? 'Not Found' : null, {
        status,
        headers: { 'cache-control': PRIVATE_NO_STORE, ...headers },
      })
    if (!core.commerce || isLivePlace(await requestPlace(request))) return refused(404)
    if (request.method !== 'GET') return refused(405, { allow: 'GET' })
    if (url.pathname !== SCRATCH_CHECKOUT_PATH) {
      const key = url.pathname.slice(SCRATCH_ORDERS_PATH.length + 1)
      const visit = scratch.visiting()
      const held = visit && (await scratchRecord<HeldOrder>(db, visit, 'order', key))?.data
      if (!held) return refused(404)
      return renderAt(request, 'a temporary order', () => drawOrder(request, url, held))
    }
    // A browser reading ahead makes no order: it asks again once the link is followed.
    if (!isFollowed(request.headers)) return refused(503)
    return renderAt(request, 'the checkout', () => checkOut(request, url))
  }

  async function checkOut(request: Request, url: URL): Promise<Response> {
    const id = url.searchParams.get('cart') ?? ''
    const named = url.searchParams.get('culture')?.toLowerCase()
    const culture =
      (await cache.snapshot()).languages.find((l) => l.isoCode.toLowerCase() === named)?.isoCode ??
      null
    const goTo = (location: string, headers: Record<string, string> = {}) =>
      new Response(null, {
        status: 303,
        headers: { location, 'cache-control': PRIVATE_NO_STORE, ...headers },
      })
    const passed = orderVisits.get(request)
    const address = callerAddress(peers.get(request), request.headers.get('x-forwarded-for'))
    let cart: Cart | null
    try {
      cart =
        id && core.commerce
          ? await cartToCheckOut(core.commerce, config.commerceMarkets, id, culture ?? '', address)
          : null
    } catch {
      const down: PageOutcome = {
        status: 503,
        name: 'unavailable',
        message: SHOP_NOT_ANSWERING,
        errors: [],
      }
      // A pass opens no page of the site's, its error page included.
      if (passed)
        return new Response(genericStatusPage(down), {
          status: down.status,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': PRIVATE_NO_STORE,
          },
        })
      return statusResponse(request, url.pathname, url.host, undefined, down, {
        'cache-control': PRIVATE_NO_STORE,
      })
    }
    if (!cart || cart.lines.length === 0) {
      if (!passed) return goTo((await shopPages(url.host, culture)).cart)
      const app = appAddress(culture)
      return app ? goTo(app) : passRefused()
    }
    const key = orderKey(cart)
    const visit = scratch.visiting()
    const made = visit && (await scratchRecord(db, visit, 'order', key))
    const held: HeldOrder = { made: true, culture, order: orderOf(cart) }
    if (!made && held.order.soldOut.length > 0) return drawOrder(request, url, held)
    // Spent by the order it makes, never by a refusal the visitor can put right. A used one
    // still finds an order this same browser made.
    const unspent = !passed?.pass || (await usePass(passed.pass))
    if (!made) {
      if (!unspent) return passRefused()
      const place = scratch.here(true)
      if (!place) throw new Error('A checkout off the live site is always part of a visit.')
      await keepScratchRecord(db, place, { kind: 'order', key, data: held })
      recordIntercepted({ does: ORDER_WORDS, shows: orderWords(held) })
    }
    if (passed) {
      // The app keeps the cart's id itself, so its cart is not emptied.
      const value = signOrderVisit(previewSecret, {
        visit: passed.visit,
        ...(passed.workspace ? { workspace: passed.workspace.key } : {}),
      })
      return goTo(`${SCRATCH_ORDERS_PATH}/${key}`, {
        'set-cookie': orderVisitCookie(value, config.secureCookies),
      })
    }
    // Emptied as a placed order leaves it: the shop's own cart is left to expire.
    const cookie = cartCookieName(config.secureCookies)
    const emptied = readCookie(request, cookie) === cart.id
    return goTo(
      `${SCRATCH_ORDERS_PATH}/${key}`,
      emptied ? { 'set-cookie': expireCookie(cookie, config.secureCookies) } : {},
    )
  }

  /** The Cart page, and the shop: the first catalogue with a template, else the home page. */
  async function shopPages(host: string, culture: string | null) {
    const pages = (await cache.contentIn(culture)).filter((page) => page.url !== '#')
    const ofType = (alias: string) => pages.find((page) => page.contentType.alias === alias)
    const home = await cache.resolve(host, '/')
    const catalogue = renderer.templateOf(PRODUCT_CATALOGUE_TYPE_ALIAS)
      ? ofType(PRODUCT_CATALOGUE_TYPE_ALIAS)
      : undefined
    const cartPage = ofType(COMMERCE_CART_TYPE_ALIAS)
    const shop = catalogue?.url ?? home?.content.url ?? '/'
    return {
      shop,
      cart: cartPage?.url ?? shop,
      /** The page the order's template is drawn on, for its layout. */
      on: cartPage ?? home?.content,
      culture: culture ?? home?.culture ?? null,
    }
  }

  /** An order, or its refusal, in the site's template for it, else on Crombolo's plain page. */
  async function drawOrder(request: Request, url: URL, held: HeldOrder): Promise<Response> {
    const refusal = held.order.soldOut.length > 0
    const pages = await shopPages(url.host, held.culture)
    const passed = orderVisits.get(request)
    // Story 756: what the site's layout loads and links to is not open to a pass on a closed
    // site or in a workspace, so Crombolo's own page is drawn there.
    const open = !passed || !(closed || passed.workspace)
    const back = refusal ? pages.cart : pages.shop
    const order = {
      ...held.order,
      shopUrl: (passed && appAddress(held.culture)) ?? (open ? back : ''),
    }
    const answer = (html: string) =>
      new Response(html, {
        status: refusal ? 409 : 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': PRIVATE_NO_STORE,
          'x-robots-tag': 'noindex, nofollow',
        },
      })
    if (pages.on && open) {
      // To a pass the page is not a draft's, though its forms and what it wraps are a preview's.
      const place = await requestPlace(request)
      const preview = place.preview && !passed
      const editor = preview ? await editorOf(request) : undefined
      const session = editor ? await members.visiting() : await members.session(request)
      const member = session?.member ?? (editor ? await previewMember(request, editor) : undefined)
      const mayDraw =
        editor || (await members.decide(pages.on, member)).status === 'allowed'
          ? pages.on
          : undefined
      const result = mayDraw
        ? await renderer.renderModel(mayDraw, pages.culture, {
            ...(await pageRequest(request)),
            order,
            member,
            ...(session ? { antiforgery: session.antiforgery } : {}),
            search: siteSearchFor(db, cache, member),
            site: siteServicesFor(member),
            ...(preview ? { preview: true } : {}),
            actions: { place: actionPlaceField(place.preview) },
          })
        : { status: 'closed' as const }
      if (result.status === 'ok') return answer(result.html)
      if (result.status === 'error' && !request.signal.aborted)
        renderLog.error("Template error while rendering a temporary order's page: {detail}", {
          detail: renderer.inSource(result.error.stack ?? result.error.message),
        })
    }
    return answer(temporaryOrderPage(order, held.culture))
  }

  async function renderPageOnce(
    request: Request,
    pathname: string,
    host: string,
  ): Promise<Response> {
    const scratched = await scratchRender(request, pathname, host)
    const kept = scratched ? undefined : await unchangedPage(request, pathname, host)
    if (kept) {
      noteOnSpan({ 'crombolo.render.skipped': true })
      return kept
    }
    // The render reads the snapshot anyway: built first, so a fresh server's first page has a basis.
    if (publishedValidator) await cache.snapshot()
    const basis = publishedValidator ? validatorBasis(true) : undefined
    const preview = scratched ? undefined : await renderPreview(request, pathname, host)
    // An `api` node renders for preview and nothing else. The backoffice opens a
    // site URL to preview a draft, so the renderer has to be here; serving the
    // published site as well would mean a second public copy of it on whatever
    // address the editing box answers.
    if (!preview && !scratched && config.role === 'api')
      return new Response('Not Found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    const session = preview ? undefined : await members.session(request)
    const member = session?.member
    // What an action answered the visitor with (story 219), read once.
    const actionCookie = readCookie(request, ACTION_FLASH_COOKIE)
    const actionFlash = siteActions.readFlash(actionCookie)
    // A page that is not the same for everyone is never kept: a member's, a
    // preview, a form's answer, or anything in a members-only branch — which a
    // visitor sees as the login page, at the same address.
    // Whether the page itself read anything personal, the member included, it
    // says in its result (story 206).
    // Nor is one read in Main's preview beside its drafts: its forms say so (story 738).
    const previewing = !scratched && !preview && (await previewsMain(request))
    let personal = Boolean(scratched || preview || previewing || actionCookie)
    const rendering = performance.now()
    const requestSpan = activeSpan()
    const result =
      scratched ??
      preview ??
      (await inSpan('render', {}, async (span) => {
        const rendered = await renderer.render(pathname, host, {
          member,
          antiforgery: session?.antiforgery,
          actions: { flash: actionFlash, place: actionPlaceField(previewing) },
          access: async (content) => {
            if ((await members.decide(content, undefined)).status !== 'allowed') personal = true
            return members.decide(content, member)
          },
          search: siteSearchFor(db, cache, member, searchCounter),
          site: siteServicesFor(member),
          signDeferred,
          // Story 602: counted on the site itself, never on a workspace's or in a preview.
          ...(servingWorkspace() || previewing
            ? {}
            : { analytics: (root: string) => analytics.scriptFor(root) }),
          ...(await pageRequest(request)),
        })
        if ('content' in rendered) {
          const template = renderer.templateOf(rendered.content.contentType.alias) ?? ''
          span.setAttributes({
            'crombolo.template': template,
            'crombolo.content.type': rendered.content.contentType.alias,
            'crombolo.render.status': rendered.status,
          })
          requestSpan?.setAttribute('crombolo.content.type', rendered.content.contentType.alias)
          recordRender((performance.now() - rendering) / 1000, { 'crombolo.template': template })
        }
        return rendered
      }))
    switch (result.status) {
      case 'ok': {
        const response = new Response(result.html, {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
        // Story 263: shared with every visitor unless a file it rendered shows the member.
        if (result.memberFiles) {
          response.headers.append('vary', MEMBER_VARY)
          if (config.development && member) noteMemberFiles(result.content, result.memberFiles)
        }
        // Story 572: a cart page is the visitor's own, whatever it read.
        // Story 725: nor a page whose render intercepted anything.
        if (
          personal ||
          result.personal ||
          result.content.contentType.alias === COMMERCE_CART_TYPE_ALIAS ||
          interceptedSoFar().length > 0
        ) {
          response.headers.set('cache-control', PRIVATE_NO_STORE)
          return response
        }
        // Story 568: a product left out, or an old answer, is not kept anywhere.
        if (result.commerceIncomplete) {
          response.headers.set('cache-control', 'no-store')
          return response
        }
        const ancestors = (await cache.navigation(result.content.culture)).ancestors(result.content)
        const item = { typeAlias: result.content.contentType.alias }
        const search = new URL(request.url).search
        // A page that read the shop changes without a publish, so its ETag is over its body.
        const commerceTags = result.commerceTags ?? []
        if (commerceTags.length > 0) rememberedPages.delete(`${host}${pathname}${search}`)
        const etag =
          basis &&
          commerceTags.length === 0 &&
          validatorFor(caching, [item.typeAlias]) === 'published'
            ? pageEtag(basis, result.content, host, search)
            : undefined
        const answer = cacheable(request, response, result.html, {
          lifetime: pageLifetime(result),
          tags: [result.content.key, ...ancestors.map((a) => a.key), ...commerceTags],
          tagHeader: caching.tagHeader,
          etag,
          salt: middlewareStamp.getStore(),
          checkFloor: caching.checkFloor,
        })
        if (etag)
          rememberedPages.set(`${host}${pathname}${search}`, {
            etag,
            headers: rememberedHeaders(answer.headers, caching.tagHeader),
            key: result.content.key,
            culture: result.content.culture,
          })
        return answer
      }
      case 'redirect':
        // Umbraco's `umbracoRedirect` answers 302: the page may stop redirecting.
        return new Response(null, {
          status: 302,
          headers: { location: withQuery(result.location, request.url) },
        })
      case 'noTemplate': {
        // A type with no template has no page of its own (story 498): not found, as any other.
        if (config.pages?.notFound !== undefined)
          return statusResponse(request, pathname, host, member, {
            status: 404,
            name: 'notFound',
            errors: [],
          })
        const page = await renderNotFoundPage(request, pathname, host, member)
        if (page) return page
        return new Response('Not Found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        })
      }
      case 'outcome': {
        const { outcome } = result
        const shared = !(personal || result.personal || interceptedSoFar().length > 0)
        const headers: Record<string, string> = {
          ...(shared ? {} : { 'cache-control': PRIVATE_NO_STORE }),
        }
        if (outcome.isRedirect) {
          const location = outcome.location as string
          // The preview frame stays put, and the editor is told where visitors go.
          if (preview)
            return new Response(previewRedirectNotice(outcome.status, location), {
              headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
            })
          return new Response(null, { status: outcome.status, headers: { location, ...headers } })
        }
        return statusResponse(
          request,
          pathname,
          host,
          member,
          {
            status: outcome.status,
            name: outcome.name,
            message: outcome.message,
            errors: outcome.errors,
          },
          headers,
        )
      }
      case 'error': {
        // The visitor left and the render was stopped for it: nobody reads this
        // response, and it says nothing about the template.
        if (request.signal.aborted) return new Response(null, { status: 499 })
        if (result.error instanceof PreviewsPausedError) return pausedPreview()
        // Through `inSource`, so the file named is the one somebody can open
        // rather than the snapshot generation it was imported from.
        const detail = renderer.inSource(result.error.stack ?? result.error.message)
        const reference = requestReference()
        await logOfPage(request, () =>
          renderLog.error(
            'Template error while rendering {name} ({key}), reference {reference}: {detail}',
            {
              name: result.content.name,
              key: result.content.key,
              reference,
              detail,
            },
          ),
        )
        const described = renderer.describeError(result.error)
        return statusResponse(
          request,
          pathname,
          host,
          member,
          {
            status: 500,
            name: 'serverError',
            errors: [],
            reference,
            ...(config.errors.showDetails ? { details: described } : {}),
          },
          { 'cache-control': PRIVATE_NO_STORE },
        )
      }
      default: {
        // Only once no page answered, so a redirect can never hide live content.
        const redirect = await cache.redirect(host, pathname)
        if (redirect)
          return new Response(null, {
            status: redirect.statusCode,
            headers: {
              location: withQuery(redirect.location, request.url),
              // Umbraco sends a 301 uncacheable on purpose: browsers cache them
              // hard, so a page renamed and then renamed back would keep
              // redirecting for visitors who saw the first answer.
              'cache-control': 'no-store, must-revalidate',
              pragma: 'no-cache',
              expires: '0',
            },
          })
        // A site with nothing published is not a 404 anybody can act on, so it
        // explains itself instead. Still a 404: see `no-nodes.ts`.
        const snapshot = await cache.snapshot()
        if ([...snapshot.views.values()].every((view) => view.roots.length === 0))
          return new Response(
            noNodesPage({ siteName: config.siteName, backOfficePath: config.backOfficePath }),
            { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } },
          )
        const configured = config.pages?.notFound !== undefined
        if (configured)
          return statusResponse(request, pathname, host, member, {
            status: 404,
            name: 'notFound',
            errors: [],
          })
        const page = await renderNotFoundPage(request, pathname, host, member)
        if (page) return page
        return new Response('Not Found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        })
      }
    }
  }

  /** A file of the islands' browser code, or their manifest, by the mode the site is in. */
  async function islandFile(address: string): Promise<Response> {
    const missing = () => new Response('Not Found', { status: 404 })
    const parts = decodedParts(address)
    if (!parts) return missing()
    const typed = (file: string, cache: string) =>
      new Response(Bun.file(file), {
        headers: {
          'content-type': file.endsWith('.json')
            ? 'application/json; charset=utf-8'
            : file.endsWith('.css')
              ? 'text/css; charset=utf-8'
              : 'text/javascript; charset=utf-8',
          'cache-control': cache,
        },
      })
    const [mode, ...rest] = parts
    if (mode === 'dev') {
      if (!config.development || !config.islands?.devServer || rest.join('/') !== 'manifest.json')
        return missing()
      return Response.json(
        devServerIslandManifest(config.islands.devServer, config.componentsDir),
        {
          headers: { 'cache-control': 'no-cache' },
        },
      )
    }
    if (mode === 'vite') {
      const manifestPath = config.islands?.manifest
      if (!manifestPath) return missing()
      const file = rest.join('/')
      if (file === 'manifest.json')
        return Response.json(viteIslandManifest(config.siteDir, manifestPath), {
          headers: { 'cache-control': config.development ? 'no-cache' : 'public, max-age=60' },
        })
      if (!file || rest.some((part) => part === '' || part === '.' || part === '..'))
        return missing()
      const built = join(viteOutDir(config.siteDir, manifestPath), ...rest)
      return existsSync(built) ? typed(built, 'public, max-age=31536000, immutable') : missing()
    }
    const file = rest.join('/')
    const main = builtIslandFile(config.componentsCacheDir, mode ?? '', file)
    // Story 755: on a workspace's site, its own; on any other, nothing says it is there.
    const workspace = main ? undefined : servingWorkspace()
    const built = workspace ? await workspaceSites.islandFile(workspace, mode ?? '', file) : main
    return built ? typed(built, 'public, max-age=31536000, immutable') : missing()
  }

  /**
   * A status answered by the site's own page for it, rendered at the address
   * asked for (story 206); else, for a 404, the page `seo.notFoundPage` names;
   * else a generic page. A status page that fails or throws an outcome falls to
   * the generic page, so it never loops.
   */
  async function statusResponse(
    request: Request,
    pathname: string,
    host: string,
    member: Awaited<ReturnType<typeof members.resolve>>,
    outcome: PageOutcome,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const place = actionPlaceField(await previewsMain(request))
    const html = {
      'content-type': 'text/html; charset=utf-8',
      ...headers,
      ...(place ? { 'cache-control': PRIVATE_NO_STORE } : {}),
    }
    const kind = statusPageKind(outcome.status)
    const found = await resolveStatusPage(cache, config.pages, kind, host, pathname)
    if (found) {
      const result = await renderer.renderModel(found.content, found.culture, {
        member,
        outcome,
        search: siteSearchFor(db, cache, member),
        site: siteServicesFor(member),
        actions: { place },
        ...(await pageRequest(request)),
      })
      if (result.status === 'ok')
        return new Response(result.html, { status: outcome.status, headers: html })
      if (result.status === 'error' && !request.signal.aborted)
        renderLog.error('Template error while rendering the {kind} page {name}: {detail}', {
          kind,
          name: found.content.name,
          detail: renderer.inSource(result.error.stack ?? result.error.message),
        })
    } else if (outcome.status === 404) {
      const page = await renderNotFoundPage(request, pathname, host, member)
      if (page) return page
    }
    return new Response(genericStatusPage(outcome), { status: outcome.status, headers: html })
  }

  /**
   * The page chosen to answer an address nothing else does, with status 404. A
   * page that fails to render leaves the plain answer rather than a second error.
   */
  async function renderNotFoundPage(
    request: Request,
    pathname: string,
    host: string,
    member: Awaited<ReturnType<typeof members.resolve>>,
  ): Promise<Response | undefined> {
    const found = await seo.notFound(host, pathname)
    if (!found) return undefined
    const place = actionPlaceField(await previewsMain(request))
    const result = await renderer.renderModel(found.content, found.culture, {
      member,
      search: siteSearchFor(db, cache, member),
      site: siteServicesFor(member),
      actions: { place },
      ...(await pageRequest(request)),
    })
    if (result.status !== 'ok') {
      if (result.status === 'error' && !request.signal.aborted)
        renderLog.error('Template error while rendering the not-found page {name}: {detail}', {
          name: found.content.name,
          detail: renderer.inSource(result.error.stack ?? result.error.message),
        })
      return undefined
    }
    return new Response(result.html, {
      status: 404,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        ...(place ? { 'cache-control': PRIVATE_NO_STORE } : {}),
      },
    })
  }

  core.memory?.start()
  if (!serverOptions.besideSite) bundleAdmin.hostJobs?.begin()
  return {
    config,
    fetch,
    paths,
    db,
    auth,
    // The shared ones: a workspace's site is only ever reached through a request.
    cache: sharedCache,
    renderer: sharedRenderer,
    workspaceProcesses,
    memory: core.memory,
    workspaceHandover,
    inOneStep: workspacesApi.inOneStep,
    restoring: core.operations.restoring,
    pluginApiRoutes,
    pluginApiTables: {
      seo: seo.routes,
      'media-access': mediaAccess.routes,
      workspaces: workspacesApi.routes,
      changes: changesApi.routes,
      history: historyRoutes.routes,
      'media-history': mediaHistoryRoutes,
      'recycle-bin': binRoutes.routes,
      'environment-values': environmentValuesApi.routes,
      // These name their prefix themselves.
      comments: commentRoutes,
      translation: translationRoutes,
      ...(livePublished ? { live: livePublished.routes } : {}),
    },
    remoteRoutes: remote.routes,
    actions: core.currentActions,
    intercept: createIntercept({
      db,
      afterTimeoutMs: config.afterTimeoutMs,
      scratch,
      ports: scratchPorts(db, scratch),
      siteFor: siteServicesFor,
      membersElsewhere: core.membersSource !== undefined,
      forms: {
        said: core.currentForms,
        cache: sharedCache,
        entries: core.formEntries,
        extensionFields: core.extensionFields,
        componentsDir: config.componentsDir,
        decisions: core.entryDecisions,
      },
    }),
    importStaging: {
      stager: (principal, asked) => stagerFor(principal, asked),
      stagedFrom: (bundleId) => importStaging.stagedFrom(bundleId),
      mergedFrom: (bundleId) => importStaging.mergedFrom(bundleId),
    },
    async remoteAs(request, principal) {
      const writer = { asked: principal, goesAhead: goesAheadOf(request), since: new Date() }
      try {
        return await asMainWriter(
          writer,
          async () =>
            (await remote.handleAs(request, new URL(request.url), principal)) ??
            new Response(null, { status: 404 }),
        )
      } catch (error) {
        const refused =
          inTheWayResponse(error) ??
          publishedResponse(error) ??
          lostTextResponse(error) ??
          mayNotWriteResponse(error)
        if (refused) return refused
        throw error
      }
    },
    snapshots,
    commerce: core.commerce,
    commerceCache: core.commerceCache,
    commerceHandles: core.commerceHandles,
    customerSessions: core.customerSessions,
    seededAdminPassword,
    bundleGrants,
    backgroundJobs: jobRunner,
    sends: core.sendsRunner,
    disabledBundles: () =>
      config.bundles.flatMap((bundle) => {
        const pkg = bundlePackages.find((candidate) => candidate.id === bundle.id)
        if (!pkg || bundleGrants.isOn(bundle.id)) return []
        return [{ id: bundle.id, by: bundleGrants.state(pkg).disabledBy }]
      }),
    schema,
    poll: () => poller.poll(),
    notImplemented,
    health,
    events,
    jobs,
    runScheduledWorkspaces: goLive,
    reloadBundles: async () =>
      servesBackOffice
        ? bundleReloader.reload()
        : { added: [], removed: [], changed: [], problems: [] },
    serveOptions: {
      port: config.port,
      maxRequestBodySize: listeningBodyLimit(config),
      fetch: diagnostics.wrap(async (request, bunServer: Server<HubSocketData>) => {
        const peer = bunServer.requestIP(request)?.address
        if (peer) peers.set(request, peer)
        const requestUrl = new URL(request.url)
        const pathname = requestUrl.pathname
        // Listening with the larger limit (stories 107, 422), so every request but an
        // upload or a change taken is held to the usual one here.
        const moving = managementChange(pathname, request.method)
        if (
          listeningBodyLimit(config) > config.maxRequestBodyBytes &&
          !remote.isUpload(request, requestUrl) &&
          moving !== 'changes' &&
          moving !== 'changes/from-site' &&
          !publicUploadRoots.some((root) => takesPublicFile(request.method, pathname, root))
        ) {
          const length = Number(request.headers.get('content-length') ?? 0)
          if (length > config.maxRequestBodyBytes)
            return new Response('Payload Too Large', { status: 413 })
          if (!request.headers.has('content-length') && request.headers.has('transfer-encoding'))
            return new Response('Length Required', { status: 411 })
        }
        // An open event stream outlives Bun's idle timeout.
        if (live && pathname === LIVE_EVENTS_PATH) bunServer.timeout(request, 0)
        const hubAt = contractPathFor(paths.backOfficePath, pathname) ?? pathname
        if (hubAt === hubPath || hubAt === previewHubPath) {
          if (closed && !(await signedInToSite(request)))
            return notSignedIn(request, paths.backOfficePath, { api: true })
          const principal = await authenticate(request)
          const hub = hubAt === hubPath ? events : previewHub
          return hub.upgrade(request, bunServer, principal?.id)
        }
        // Story 1237: what somebody signed in asks for isn't cut off before it is answered.
        if (ownApis.some((api) => hubAt.startsWith(api)))
          return mayWait(
            (seconds) => bunServer.timeout(request, seconds),
            () => fetch(request),
          )
        // Story 1257: held while a job's work has the database, a visitor's is waited for too.
        if (config.dialect === 'sqlite')
          return mayWait(
            (seconds) => bunServer.timeout(request, seconds),
            () => fetch(request),
            { onlyHeld: true },
          )
        return fetch(request)
      }),
      websocket: combineHubs([events, previewHub]),
    },
    changesInHand: () => changeJobs.running(),
    async close() {
      stopHeldWarnings()
      changeJobs.stop()
      stopLongWarnings()
      clearInterval(goLiveTimer)
      core.stopTrials()
      await Promise.all([goingLive, installing])
      await workspacesApi.goLive.trialsSettled()
      picturesStopped.abort()
      await Promise.all(takingPictures)
      await bundleAdmin.hostJobs?.close()
      diagnostics.stop()
      // A run already going finishes first, or goes back in the queue: closing
      // the database under a job left its locks behind for whatever used it next.
      // What requests left until after their answers has its five seconds beside the jobs' ten.
      await Promise.all([afters.stop(), core.stopJobs()])
      if (lossesTold) await tellLosses()
      await tellingLosses
      // A dispatch a commit started finishes before the connection goes.
      await dispatcher.settled().catch(() => {})
      await searchCounter.close()
      events.stop()
      previewHub.stop()
      watcher?.close()
      viewWatcher?.close()
      await workspaceProcesses?.close()
      siteAssets.close()
      publicFiles.close()
      typeWatch?.stop()
      live?.close()
      poller.stop()
      await core.disposeActions()
      await closeTables(chains)
      await db.close()
      await stopTelemetry()
    },
  }
}

/**
 * Carries the request's query string onto a redirect target, as Umbraco does, so
 * campaign and tracking parameters survive a rename. A target that names its own
 * query wins.
 */
function withQuery(location: string, requestUrl: string): string {
  const query = new URL(requestUrl).search
  return query && !location.includes('?') ? `${location}${query}` : location
}

/** A template's `revalidate` as a lifetime: seconds, or false for as long as it is unchanged. */
function revalidateLifetime(
  revalidate: number | false | undefined,
  staleIfError?: number,
): Lifetime {
  if (revalidate === undefined) return undefined
  const onError = staleIfError ? { staleIfError } : {}
  if (revalidate === false) return { maxAge: 31_536_000, ...onError }
  if (!Number.isFinite(revalidate) || revalidate < 0) return undefined
  return revalidate === 0 ? 'none' : { maxAge: Math.floor(revalidate), ...onError }
}
