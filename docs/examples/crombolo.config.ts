/**
 * Every field a site can set in crombolo.config.ts, with the variable that sets
 * it from the environment where there is one. A reference, not a site to copy:
 * set only what differs from the defaults. Type-checked with the repository, so
 * it stays true to the config (docs/configuration.md).
 */
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  awsIdentityCenter,
  defineConfig,
  defineSiteTables,
  entra,
  gitHub,
  oidc,
  redirect,
  resendEmail,
  s3MediaStore,
} from '@crombolo/crombolo'
import { deepl } from '@crombolo/deepl'
import { googleAnalytics } from '@crombolo/google-analytics'
import { plausible } from '@crombolo/plausible'
import { redirects } from '@crombolo/simple-redirects'

const env = process.env

export default defineConfig({
  // ── The site ────────────────────────────────────────────────────────────────
  siteName: 'Riverside Bakery', // CROMBOLO_SITE_NAME
  applicationUrl: 'https://www.riverside-bakery.example', // CROMBOLO_APPLICATION_URL
  code: 'locked', // CROMBOLO_CODE: templates, styles and scripts read-only
  environment: 'production', // CROMBOLO_ENVIRONMENT: which copy of the site this is
  environmentValuesReadOnly: false, // CROMBOLO_ENVIRONMENT_VALUES_READONLY: its own values only by a change
  contentEditing: 'editable', // CROMBOLO_CONTENT: locked takes pages, media, types and code only by a change
  contentEditedAt: 'https://edit.example.com/crombolo', // CROMBOLO_CONTENT_EDITED_AT: where a locked site's content is edited
  cliAccess: 'sign-in', // CROMBOLO_CLI_ACCESS: commands act as the person signed in
  cliTokens: true, // CROMBOLO_CLI_TOKENS: tokens let scripts run commands as a person
  cliTokenMaxDays: 90, // CROMBOLO_CLI_TOKEN_MAX_DAYS
  users: {
    managedBy: [], // CROMBOLO_USERS_MANAGED_BY: API clients a directory outside the site signs in as
    managedAt: 'https://people.example.com/users/{email}', // CROMBOLO_USERS_MANAGED_AT
  },
  groups: {
    managedBy: [], // CROMBOLO_GROUPS_MANAGED_BY: API clients that define the user groups outside the site
    managedAt: 'https://people.example.com/groups/{alias}', // CROMBOLO_GROUPS_MANAGED_AT
  },
  applyChangesBy: 'any', // CROMBOLO_APPLY_CHANGES_BY: exchange, to stage or apply only by an exchanged sign-in
  publishWithoutApproval: true, // CROMBOLO_PUBLISH_WITHOUT_APPROVAL: false, so no administrator publishes without approval
  mainWorkspaceOnly: false, // CROMBOLO_MAIN_WORKSPACE_ONLY: true, so Main takes changes only from a workspace
  workflows: true, // CROMBOLO_WORKFLOWS: approval workflows on or off, over the Workflows card's toggle; leave out to let it decide
  purgeAfterDays: 0, // CROMBOLO_PURGE_AFTER_DAYS: fewest days between retiring a property and purging it
  workspacesHost: '{workspace}.preview.example.com', // CROMBOLO_WORKSPACES_HOST: where a workspace is looked at
  links: {
    maxDays: 7, // CROMBOLO_LINK_MAX_DAYS: longest a link to a workspace or Shared lasts; 0 makes none
  },
  workspaceSites: 3, // CROMBOLO_WORKSPACE_SITES: workspaces one server keeps ready
  workspaceSiteIdleMinutes: 15, // CROMBOLO_WORKSPACE_SITE_IDLE_MINUTES: kept that long after a visit
  workspaceProcesses: 10, // CROMBOLO_WORKSPACE_PROCESSES: workspaces with changed templates shown at once
  workspaceProcessIdleMinutes: 30, // CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES: kept running that long unused
  workspaceProcessMemoryMb: 1024, // CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB: stopped past this much memory
  workspaceRenderSeconds: 30, // CROMBOLO_WORKSPACE_RENDER_SECONDS: how long one of its pages may take

  // ── Where its files are (relative to this file) ─────────────────────────────
  siteDir: '.',
  schemaDir: 'schema', // CROMBOLO_SCHEMA_DIR
  componentsDir: 'components', // CROMBOLO_COMPONENTS_DIR
  componentsCacheDir: '.crombolo/views', // CROMBOLO_COMPONENTS_CACHE_DIR
  stylesheetsDir: 'css', // CROMBOLO_CSS_DIR
  scriptsDir: 'scripts', // CROMBOLO_SCRIPTS_DIR
  publicDir: 'public', // CROMBOLO_PUBLIC_DIR
  mediaDir: 'media', // CROMBOLO_MEDIA_DIR
  logsDir: 'logs', // CROMBOLO_LOGS_DIR
  backupsDir: 'backups', // CROMBOLO_BACKUPS_DIR

  // ── Server ──────────────────────────────────────────────────────────────────
  port: 8080, // PORT
  role: 'all', // CROMBOLO_ROLE: all, api, web or worker
  runJobs: true, // CROMBOLO_JOBS
  nodeId: 'web-1', // CROMBOLO_NODE_ID
  development: false, // from NODE_ENV
  maxRequestBodyBytes: 50 * 1024 * 1024, // CROMBOLO_MAX_REQUEST_BODY_MB
  trustedProxies: ['10.0.0.0/8'], // CROMBOLO_TRUSTED_PROXIES
  secureCookies: true, // CROMBOLO_INSECURE_COOKIES turns it off
  allowPrivateAddresses: false, // CROMBOLO_ALLOW_PRIVATE_ADDRESSES
  immutableAssets: true, // config only: on unless in development
  liveReload: false, // CROMBOLO_LIVE_RELOAD
  developerTools: false, // CROMBOLO_DEVELOPER_TOOLS

  // ── Database ────────────────────────────────────────────────────────────────
  // The Postgres address and password stay in CROMBOLO_POSTGRES_URL: there is no field.
  dialect: 'postgres', // CROMBOLO_DB
  sqliteFile: 'crombolo.sqlite', // CROMBOLO_SQLITE_FILE
  pgDump: 'pg_dump "$CROMBOLO_POSTGRES_URL" -f "backup-$CROMBOLO_BACKUP_STAMP.sql"', // CROMBOLO_PG_DUMP
  upgradePolicy: 'strict', // CROMBOLO_UPGRADE_POLICY
  database: {
    tables: defineSiteTables([]), // the site's own tables, migrated with crombolo's
  },

  // ── Schema ──────────────────────────────────────────────────────────────────
  schemaRevision: 'build-1234', // CROMBOLO_SCHEMA_REVISION
  schemaStore: undefined, // config only: schemaStoreOver(store), to keep the schema in cloud storage
  schemaCacheDir: '/tmp/crombolo-schema', // CROMBOLO_SCHEMA_CACHE_DIR
  schemaWritable: false, // CROMBOLO_SCHEMA_WRITABLE
  syncSchemaAtBoot: true, // CROMBOLO_SYNC_SCHEMA_AT_BOOT

  // ── Rendering ───────────────────────────────────────────────────────────────
  componentsSnapshot: { maxGenerations: 3 },
  renderTimeoutMs: 10_000, // CROMBOLO_RENDER_TIMEOUT_MS
  middleware: {
    request: [
      {
        name: 'security-headers',
        handle: async (request, next) => {
          const response = await next(request)
          response.headers.set('x-frame-options', 'DENY')
          return response
        },
      },
    ],
  },
  middlewareTimeoutMs: 2_000, // CROMBOLO_MIDDLEWARE_TIMEOUT_MS
  componentMiddleware: true, // CROMBOLO_COMPONENT_MIDDLEWARE
  routeTimeoutMs: 10_000, // CROMBOLO_ROUTE_TIMEOUT_MS
  afterTimeoutMs: 10_000, // CROMBOLO_AFTER_TIMEOUT_MS
  afterLimit: 1_000, // CROMBOLO_AFTER_LIMIT
  routeRateLimitPerMinute: 60, // CROMBOLO_ROUTE_RATE_LIMIT_PER_MINUTE
  islands: { manifest: 'dist/islands/manifest.json' },
  pages: { notFound: '/not-found', unauthorized: '/sign-in', error: '/error' },
  errors: { showDetails: false }, // CROMBOLO_SHOW_ERROR_DETAILS
  styles: { tailwind: true }, // CROMBOLO_STYLES_TAILWIND: Tailwind generated and linked on every page (story 452)

  // ── Addresses ───────────────────────────────────────────────────────────────
  redirects: [redirect('/old-menu', '/menu'), redirect('/blog/*', '/news')],
  trackRedirects: true, // CROMBOLO_TRACK_REDIRECTS

  // ── Search & sharing ────────────────────────────────────────────────────────
  seo: {
    sitemap: true, // CROMBOLO_SITEMAP
    indexable: true, // CROMBOLO_INDEXABLE
    robotsTxt: 'User-agent: *\nDisallow: /checkout',
    siteName: 'Riverside Bakery',
    titleSuffix: ' | Riverside Bakery',
    defaultImage: '/images/share.jpg',
    notFoundPage: '/not-found',
    publicUrl: 'https://www.riverside-bakery.example',
  },
  search: { matchLimit: 500 }, // backoffice and site providers default to the database's own
  siteSearch: {
    countSearches: true, // CROMBOLO_COUNT_SEARCHES
    keepSearchesMonths: 12, // CROMBOLO_KEEP_SEARCHES_MONTHS
  },

  // ── Caching ─────────────────────────────────────────────────────────────────
  cache: {
    maxAge: 60, // CROMBOLO_CACHE_MAX_AGE
    staleWhileRevalidate: 300,
    staleIfError: 86_400,
    tagHeader: 'Surrogate-Key',
    types: { newsArticle: { maxAge: 300 } },
  },

  // ── Media ───────────────────────────────────────────────────────────────────
  mediaStore: s3MediaStore({
    bucket: 'riverside-media',
    region: 'ap-southeast-2',
  }), // CROMBOLO_MEDIA_STORE and CROMBOLO_MEDIA_*
  mediaCacheMegabytes: 256, // CROMBOLO_MEDIA_CACHE_MB

  // ── E-mail ──────────────────────────────────────────────────────────────────
  email: resendEmail({
    apiKey: env.RESEND_API_KEY ?? '',
    from: { email: 'hello@riverside-bakery.example', name: 'Riverside Bakery' },
  }), // CROMBOLO_EMAIL_*; null turns e-mail off
  sendUserLink: undefined, // how invitations and resets are sent; from `email` unless set

  // ── Commerce ────────────────────────────────────────────────────────────────
  commerce: sampleCommerce(), // the platform the site sells through; unset, none (docs/commerce.md)
  commerceCache: { seconds: 60, entries: 10_000 }, // how long a product is used before the shop is asked again
  commerceMarkets: { en: 'AU' }, // the country a culture without a region prices in (docs/commerce.md, Markets)

  // ── Translation ─────────────────────────────────────────────────────────────
  translation: deepl({ key: process.env.DEEPL_API_KEY }), // the service jobs can be sent to; unset, none (docs/translation.md)

  // ── Analytics ───────────────────────────────────────────────────────────────
  analytics: {
    tools: [
      plausible({ key: process.env.PLAUSIBLE_API_KEY }),
      googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY }),
    ],
    consent: 'banner',
  }, // the tools Settings offers, their keys from the environment, and whether a page waits for the banner (docs/analytics.md)

  // ── Back office ─────────────────────────────────────────────────────────────
  backOfficePath: '/crombolo', // CROMBOLO_BACKOFFICE_PATH
  defaultUiLanguage: 'en-US',
  keepUserLoggedIn: false,
  allowLocalLogin: true,
  siteAccess: 'public', // CROMBOLO_SITE_ACCESS: 'users' opens the site only to back-office users (446)
  allowPasswordReset: true,
  usernameIsEmail: true,
  umbracoCssPath: 'css',
  signalRSkipNegotiation: false,

  // ── Signing in, first run, keys ─────────────────────────────────────────────
  // Secrets are better left to the environment; each has a variable.
  secretKey: env.CROMBOLO_SECRET_KEY, // CROMBOLO_SECRET_KEY
  adminLogin: 'admin@riverside-bakery.example', // CROMBOLO_ADMIN_LOGIN
  adminPassword: env.CROMBOLO_ADMIN_PASSWORD, // CROMBOLO_ADMIN_PASSWORD
  setupCode: env.CROMBOLO_SETUP_CODE, // CROMBOLO_SETUP_CODE
  localAdmin: false, // CROMBOLO_LOCAL_ADMIN
  apiClient: undefined, // CROMBOLO_API_CLIENT_ID and CROMBOLO_API_CLIENT_SECRET
  backofficeIdentityProviders: [
    entra({
      tenantId: env.ENTRA_TENANT_ID ?? '',
      clientId: env.ENTRA_CLIENT_ID ?? '',
      locked: true,
    }),
  ],
  lockedIdentityProviders: [], // CROMBOLO_LOCKED_IDENTITY_PROVIDERS
  remoteExchangeProviders: [], // CROMBOLO_REMOTE_EXCHANGE_PROVIDERS
  host: undefined, // a host service the back office vouches for its user to

  // ── Members ─────────────────────────────────────────────────────────────────
  allowMemberRegistration: true, // CROMBOLO_ALLOW_MEMBER_REGISTRATION
  memberRegistrationType: 'Member',
  memberRegistrationGroups: ['Customers'],
  memberSessionMinutes: 60 * 24 * 14,
  maxFailedPasswordAttempts: 5,
  memberIdentityProviders: [
    oidc({
      id: 'google',
      name: 'Google',
      issuer: 'https://accounts.google.com',
      clientId: env.GOOGLE_CLIENT_ID ?? '',
    }),
    awsIdentityCenter({ issuer: 'https://example.awsapps.com', clientId: 'riverside' }),
  ],

  // ── Delivery API, for a front end built apart ───────────────────────────────
  deliveryApi: {
    enabled: true, // CROMBOLO_DELIVERY_API
    publicAccess: false,
    apiKey: env.CROMBOLO_DELIVERY_API_KEY, // CROMBOLO_DELIVERY_API_KEY
    allowedContentTypeAliases: [],
    disallowedContentTypeAliases: ['settings'],
    media: { enabled: true, publicAccess: true },
    cors: { allowedOrigins: ['https://app.riverside-bakery.example'] },
    preview: { url: 'https://app.riverside-bakery.example/api/preview?path={path}&token={token}' },
  },

  // ── Moving and deploying ────────────────────────────────────────────────────
  remote: {
    enabled: true,
    access: 'content', // CROMBOLO_REMOTE_ACCESS
    environment: 'production', // CROMBOLO_REMOTE_ENVIRONMENT
    protected: true,
    approvals: true,
    maxUploadBytes: 500 * 1024 * 1024,
    oidcIssuers: ['https://gitlab.riverside-bakery.example'],
    agentsGuide: 'https://riverside-bakery.example/agents-guide.md', // CROMBOLO_REMOTE_AGENTS_GUIDE
  },
  git: { provider: gitHub({ repository: 'riverside/site', token: env.GITHUB_TOKEN ?? '' }) },

  // ── Extensions and bundles ──────────────────────────────────────────────────
  bundles: [redirects()],
  extensions: {
    'acme-seo': { grant: ['content:read'], settings: { region: 'au' }, timeoutMs: 5_000 },
  },
  trustedKeys: [{ name: 'Riverside CI', publicKey: 'MCowBQYDK2VwAyEA…', kind: 'site' }],
  trustedSources: [{ name: 'Our extensions', source: 'github.com/riverside/*' }],
  bundlePolicy: { signatures: 'required', sources: ['github.com/riverside/*'] },
  hostProvided: [],
  applyBundleContentOnInstall: true,
  runtimeInstalls: false, // CROMBOLO_RUNTIME_INSTALLS
  installsElsewhere: { message: 'Extensions are installed by the hosting team.' },
  installsThrough: {
    install: () => ({ ok: true }),
    upgrade: () => ({ ok: true }),
    remove: () => ({ ok: true }),
    status: () => ({ state: 'done' }),
    restart: () => ({ ok: true }),
    noAnswerMinutes: 30,
  },
  codeFromHost: false,
  marketplaceUrl: 'https://marketplace.crombolo.example', // CROMBOLO_MARKETPLACE_URL
  packageKeyword: 'crombolo-bundle',
  npmRegistry: 'https://registry.npmjs.org', // CROMBOLO_NPM_REGISTRY
  webhooks: { headerVariables: ['SEARCH_SERVICE_TOKEN'] },

  // ── Jobs, events and site code ──────────────────────────────────────────────
  jobs: {},
  queries: {},
  schedules: [{ job: 'reports.weekly', cron: '0 6 * * 1', timezone: 'Australia/Sydney' }],
  events: {},
  content: { actAs: 'automation@riverside-bakery.example' },

  // ── Housekeeping ────────────────────────────────────────────────────────────
  versionCleanup: {
    enabled: true, // CROMBOLO_VERSION_CLEANUP
    keepAllVersionsNewerThanDays: 7,
    keepLatestVersionPerDayForDays: 90,
  },
  auditRetentionDays: 365, // CROMBOLO_AUDIT_RETENTION_DAYS
  extensionActivityDays: 30,
  deletedMediaDays: 30, // CROMBOLO_DELETED_MEDIA_DAYS: how long an undo can bring deleted media back
  recycleBinDays: 30, // CROMBOLO_RECYCLE_BIN_DAYS: 0 keeps what is in the recycle bin until somebody deletes it
  eventRetentionDays: 30,

  // ── Logs and telemetry ──────────────────────────────────────────────────────
  logLevel: 'info', // CROMBOLO_LOG_LEVEL
  logToConsole: true,
  logConsoleFormat: 'text', // CROMBOLO_LOG_CONSOLE_FORMAT; json for a log collector
  diagnostics: { traceRequests: false, heapIntervalSeconds: 0 },
  // CROMBOLO_MEMORY_*; a container's own limit is read, and this one is for where there is none
  memory: {
    limitMb: 2048,
    warnPercent: 80,
    shedPercent: 90,
    supervised: true, // CROMBOLO_SUPERVISED: something starts the site again when it exits
    restartMinutes: 5,
    restartEveryMinutes: 60,
  },
  telemetry: { endpoint: 'https://otel.riverside-bakery.example', serviceName: 'riverside' },
})
