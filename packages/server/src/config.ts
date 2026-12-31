import { existsSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { DeliveryApiOptions } from '@crombolo/api-delivery'
import type { MiddlewareChain } from '@crombolo/common'
import {
  type AnalyticsProvider,
  analyticsProviderProblems,
  type BackofficeSearchProvider,
  type CommerceConnector,
  commerceConnectorProblems,
  DEFAULT_BACKOFFICE_PATH,
  DEFAULT_PASSWORD_CONFIGURATION,
  isValidPassword,
  type SiteSearchProvider,
  type TranslationConnector,
  translationConnectorProblems,
} from '@crombolo/core'
import type { Db } from '@crombolo/data'
import {
  type CacheOptions,
  DEFAULT_RENDER_TIMEOUT_MS,
  type InterceptRule,
  type PublishedContent,
  type RedirectRule,
  type RequestMember,
  type SiteServices,
  type SnapshotLimits,
  type Validator,
} from '@crombolo/render'
import type { ServerBundle } from './bundles.ts'
import type { EmailPort } from './email.ts'
import { type ExtensionHost, hostProblem } from './extension-handler.ts'
import type { GitConfig } from './git-routes.ts'
import { checkHost, type HostConfig } from './host-config.ts'
import {
  checkIdentityProviders,
  exchangeAudienceClashes,
  exchangingProviders,
  type IdentityProvider,
  type LockedIdentityProviders,
  withShopProvider,
} from './identity-providers.ts'
import type { MediaStore } from './media-store.ts'
import { containerMemory, workspaceProcessShare } from './memory-limit.ts'
import type { JobSchedule } from './owner-jobs.ts'
import type { ProvenancePolicy, SignaturePolicy } from './provenance.ts'
import type { SchemaStore } from './schema-store.ts'
import { usableSecretKey } from './secrets.ts'
import { setting } from './settings.ts'
import type { SiteBackOfficeConfig } from './site-backoffice.ts'
import type { SiteEventHandler } from './site-events.ts'
import type { SiteDatabaseConfig, SiteQueryModules } from './site-queries.ts'
import type { TelemetryOptions } from './telemetry.ts'

export { VERSION } from './version.ts'

/**
 * Runtime settings for a site. Umbraco's equivalents live in appsettings.json;
 * a site declares these in `crombolo.config.ts` via `defineConfig`, and
 * `loadConfig` fills anything unset from the environment.
 */
/** What a process serves; see `CromboloConfig.role`. */
export const SERVER_ROLES = ['all', 'api', 'web', 'worker'] as const

export type ServerRole = (typeof SERVER_ROLES)[number]

/** Who may see the site; see `CromboloConfig.siteAccess`. */
export const SITE_ACCESS = ['public', 'users'] as const

export type SiteAccess = (typeof SITE_ACCESS)[number]

/** Delivers an invitation or password-reset link to a backoffice user, typically by e-mail. */
export type UserLinkSender = (message: {
  kind: 'invite' | 'reset'
  to: { name: string; email: string }
  link: string
  /** The inviting user's personal message, for an invitation. */
  message: string | null
}) => Promise<void>

/**
 * How much a site takes from the remote protocol (story 167), each level the
 * ones before it and more: `read` pulls, `content` applies bundles of content,
 * `all` takes whole-site pushes and bundles that change structure and code.
 */
export type RemoteAccess = 'off' | 'read' | 'content' | 'all'

export const REMOTE_ACCESS_LEVELS: readonly RemoteAccess[] = ['off', 'read', 'content', 'all']

export interface RemoteSettings {
  /** Whether the site answers the protocol at all: its access is not `off`. */
  enabled: boolean
  /** `CROMBOLO_REMOTE_ACCESS`; `all` when only `enabled` is given, as a test does. */
  access?: RemoteAccess
  /** The environment this server is, as the remote protocol names it. */
  environment: string
  /** A push here replaces something people rely on: it needs its own permission. */
  protected: boolean
  /** A push to a protected environment waits for another person's approval. */
  approvals: boolean
  /**
   * The largest push file or media file a client may upload. Every other route
   * keeps `maxRequestBodyBytes`, checked per request, since Bun's own limit is
   * the server's.
   */
  maxUploadBytes: number
  /**
   * Issuers of CI identity tokens trusted beside GitHub's and gitlab.com's (story
   * 160): a self-managed GitLab, as `CROMBOLO_REMOTE_OIDC_ISSUERS`, comma separated.
   */
  oidcIssuers?: string[]
  /**
   * A guide for coding agents working on a site from this remote (story 370):
   * an https address that discovery names as `agents.guide`.
   */
  agentsGuide?: string
}

/** Why an agents' guide address can't be advertised, or undefined when it can. */
export function agentsGuideProblem(guide: string): string | undefined {
  let url: URL
  try {
    url = new URL(guide)
  } catch {
    return `The remote's agentsGuide, "${guide}", is not an address.`
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return url.protocol === 'https:' || (url.protocol === 'http:' && local)
    ? undefined
    : `The remote's agentsGuide, ${guide}, is not https: a guide is fetched only over https.`
}

/** Whether the back office may change the site's code: its templates, stylesheets and scripts. */
export type CodeSetting = 'editable' | 'locked'

/** `CROMBOLO_CODE`, refusing the names it replaced so locked code never quietly unlocks. */
function codeSetting(): CodeSetting {
  // Read directly: they are no longer settings, only names to refuse.
  if (Bun.env.CROMBOLO_CONTENT_FILES_READONLY !== undefined)
    throw new Error(
      'CROMBOLO_CONTENT_FILES_READONLY has gone: set CROMBOLO_CODE=locked to keep templates, stylesheets and scripts read-only, or CROMBOLO_CODE=editable (story 391).',
    )
  const old = Bun.env.CROMBOLO_CONTENT_MODE
  if (old !== undefined) {
    const now = old.trim().toLowerCase() === 'production' ? 'locked' : 'editable'
    throw new Error(
      `CROMBOLO_CONTENT_MODE has gone: set CROMBOLO_CODE=${now} instead of CROMBOLO_CONTENT_MODE=${old} (story 391).`,
    )
  }
  const value = (setting('CROMBOLO_CODE') ?? 'editable').trim().toLowerCase()
  if (value !== 'editable' && value !== 'locked')
    throw new Error(`CROMBOLO_CODE is "${value}": it is editable or locked.`)
  return value
}

/** `CROMBOLO_COMPONENT_MIDDLEWARE`: whether what is in `components/middleware/` may run (story 770). */
function componentMiddlewareSetting(): boolean {
  const value = (setting('CROMBOLO_COMPONENT_MIDDLEWARE') ?? 'on').trim().toLowerCase()
  if (value !== 'on' && value !== 'off')
    throw new Error(`CROMBOLO_COMPONENT_MIDDLEWARE is "${value}": it is on or off.`)
  return value === 'on'
}

/**
 * Whether the Delivery API is public, from `CROMBOLO_DELIVERY_API_PRIVATE` (story 348):
 * unset, it serves what the site publishes. The switch it replaced is refused, since
 * ignoring `CROMBOLO_DELIVERY_API_PUBLIC=false` would quietly open a private API.
 */
function deliveryApiPublic(): boolean | undefined {
  // Read directly: it is no longer a setting, only a name to refuse.
  if (Bun.env.CROMBOLO_DELIVERY_API_PUBLIC !== undefined)
    throw new Error(
      'CROMBOLO_DELIVERY_API_PUBLIC has gone: set CROMBOLO_DELIVERY_API_PRIVATE=true to keep the Delivery API private, every request needing its key, or leave both unset for it to serve what the site publishes (story 348).',
    )
  const isPrivate = envFlag(setting('CROMBOLO_DELIVERY_API_PRIVATE'))
  return isPrivate === undefined ? undefined : !isPrivate
}

/** Whether a command needs someone signed in (story 350): `open` lets it run as the command line. */
export type CliAccess = 'open' | 'sign-in'

/** `CROMBOLO_CLI_ACCESS`, or undefined for the default, which follows `development`. */
function cliAccessSetting(): CliAccess | undefined {
  const value = setting('CROMBOLO_CLI_ACCESS')?.trim().toLowerCase()
  if (!value) return undefined
  if (value !== 'open' && value !== 'sign-in')
    throw new Error(`CROMBOLO_CLI_ACCESS is "${value}": it is open or sign-in.`)
  return value
}

/** `CROMBOLO_ENVIRONMENT`, or `local` in development and `production` otherwise (story 387). */
function environmentName(): string {
  const value =
    setting('CROMBOLO_ENVIRONMENT')?.trim().toLowerCase() ||
    (setting('NODE_ENV') === 'production' ? 'production' : 'local')
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(value))
    throw new Error(
      `CROMBOLO_ENVIRONMENT is "${value}": an environment's name is lower-case letters, digits and hyphens.`,
    )
  return value
}

/** Whether pages, media, types and code arrive only by a change (story 388). */
export type ContentSetting = 'editable' | 'locked'

/** `CROMBOLO_CONTENT`: `editable` unless set. */
function contentSetting(): ContentSetting {
  const value = (setting('CROMBOLO_CONTENT') ?? 'editable').trim().toLowerCase()
  if (value !== 'editable' && value !== 'locked')
    throw new Error(`CROMBOLO_CONTENT is "${value}": it is editable or locked.`)
  return value
}

/** Whether the back office must leave templates, stylesheets and scripts alone: locked content locks them too. */
export const contentFilesLocked = (config: Pick<CromboloConfig, 'code' | 'contentEditing'>) =>
  config.code === 'locked' || config.contentEditing === 'locked'

/** Who looks after the site's back-office people (story 389). */
/** An e-mail to a member: its subject, and text, HTML or both. */
export interface MemberEmail {
  subject: string
  text?: string
  html?: string
}

/** Story 282: how often members may ask for a link, reset and sign in. */
export interface MemberRateLimits {
  /** Links asked for one address in an hour. */
  forgotPerAddressPerHour: number
  /** Links asked for from one IP in an hour; high, for an office behind one address. */
  forgotPerIpPerHour: number
  /** Sign-ins and resets from one IP in a minute. */
  signInPerIpPerMinute: number
}

export const DEFAULT_MEMBER_RATE_LIMITS: MemberRateLimits = {
  forgotPerAddressPerHour: 3,
  forgotPerIpPerHour: 100,
  signInPerIpPerMinute: 60,
}

export interface UsersSetting {
  /** The API clients a directory signs in as; none leaves users to the site. */
  managedBy: readonly string[]
  managedAt?: string | undefined
}

/** Whether users come only from a directory outside the site (story 389). */
export const usersManaged = (config: { users?: UsersSetting }) =>
  (config.users?.managedBy.length ?? 0) > 0

/** Who defines the site's user groups (story 405): `managedAt` takes `{alias}` or `{key}`. */
export type GroupsSetting = UsersSetting

/** Links made for someone else to look at a workspace's site or Main (story 447). */
export interface LinksSetting {
  /** The longest one may last, in days; 0 makes none. */
  maxDays: number
}

/**
 * Story 447: the setting `CROMBOLO_LINK_MAX_DAYS` replaced, read for one release where
 * the new one is unset, with this said at start-up.
 */
export function replacedLinkSetting(): string | undefined {
  if (setting('CROMBOLO_WORKSPACE_LINK_MAX_DAYS') === undefined) return undefined
  return setting('CROMBOLO_LINK_MAX_DAYS') === undefined
    ? 'CROMBOLO_WORKSPACE_LINK_MAX_DAYS is read for this release only: set CROMBOLO_LINK_MAX_DAYS in its place, which caps links to Main too.'
    : 'CROMBOLO_WORKSPACE_LINK_MAX_DAYS is ignored, as CROMBOLO_LINK_MAX_DAYS is set: remove it.'
}

/**
 * Story 670: the settings this release no longer reads that the site still sets, by the name
 * it sets them with. The site starts all the same; `crombolo status` and `crombolo upgrade
 * check` name them.
 */
export function retiredSettings(config: object): string[] {
  const out: string[] = []
  // Read directly: it is no longer a setting, only a name to report.
  if (Bun.env.CROMBOLO_WORKSPACES_REQUIRED !== undefined) out.push('CROMBOLO_WORKSPACES_REQUIRED')
  if ('workspacesRequired' in config) out.push('workspacesRequired (crombolo.config.ts)')
  if ('mergeChoices' in config) out.push('mergeChoices (crombolo.config.ts)')
  return out
}

/** What a site still setting a retired setting does instead, said beside its name. */
export function retiredSettingAdvice(name: string): string {
  if (name === 'CROMBOLO_WORKSPACES_REQUIRED')
    return 'set CROMBOLO_MAIN_WORKSPACE_ONLY in its place'
  if (name.startsWith('workspacesRequired')) return 'set mainWorkspaceOnly in its place'
  if (name.startsWith('mergeChoices'))
    return "remove it, as publishing a workspace asks no questions of the site's own now"
  return 'remove it'
}

/** Whether user groups are defined only outside the site (story 405). */
export const groupsManaged = (config: { groups?: GroupsSetting }) =>
  (config.groups?.managedBy.length ?? 0) > 0

/** Whether the site takes its pages, media, types and code only by a change (story 388). */
export const contentLocked = (config: Pick<CromboloConfig, 'contentEditing'>) =>
  config.contentEditing === 'locked'

/** `CROMBOLO_REMOTE_ACCESS`, refusing the switch it replaced so a site does not quietly stop being a remote. */
function remoteAccessSetting(): RemoteAccess {
  // Read directly: it is no longer a setting, only a name to refuse.
  if (Bun.env.CROMBOLO_REMOTE_ENABLED !== undefined)
    throw new Error(
      'CROMBOLO_REMOTE_ENABLED has gone: set CROMBOLO_REMOTE_ACCESS to read, content or all instead (story 167).',
    )
  const value = (setting('CROMBOLO_REMOTE_ACCESS') ?? 'off').trim().toLowerCase()
  if (!REMOTE_ACCESS_LEVELS.includes(value as RemoteAccess))
    throw new Error(`CROMBOLO_REMOTE_ACCESS is "${value}": it is off, read, content or all.`)
  return value as RemoteAccess
}

/** The prefix every API client id carries, as the Management API requires. */
export const API_CLIENT_ID_PREFIX = 'crombolo-back-office-'

/** Refuses a seeded API client that the Management API would refuse, naming the variable. */
function checkApiClient(client: CromboloConfig['apiClient']): void {
  if (!client) return
  if (!client.id || !client.secret)
    throw new Error(
      'CROMBOLO_API_CLIENT_ID and CROMBOLO_API_CLIENT_SECRET go together: set both, or neither.',
    )
  if (
    !client.id.startsWith(API_CLIENT_ID_PREFIX) ||
    client.id.length <= API_CLIENT_ID_PREFIX.length
  )
    throw new Error(`CROMBOLO_API_CLIENT_ID must start with "${API_CLIENT_ID_PREFIX}".`)
  if (!isValidPassword(client.secret))
    throw new Error(
      `CROMBOLO_API_CLIENT_SECRET must be at least ${DEFAULT_PASSWORD_CONFIGURATION.minimumPasswordLength} characters.`,
    )
}

/**
 * Whether this site runs on the developer's own machine: development, and an
 * application URL that is unset or names localhost. What `localAdmin` needs.
 */
export function runsOnLocalhost(config: CromboloConfig): boolean {
  if (!config.development) return false
  if (!config.applicationUrl) return true
  try {
    const host = new URL(config.applicationUrl).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

/** The body limit to listen with: raised for uploads and changes. */
export function listeningBodyLimit(config: CromboloConfig): number {
  // Bun's limit is every route's: the server holds all but the uploads and the
  // change routes to the usual one (story 422).
  return Math.max(config.maxRequestBodyBytes, config.remote.maxUploadBytes)
}

/** Makes a search provider for a database; called once, when the database is opened. */
export type SearchProviderFactory<P> = (context: { db: Db }) => P

export interface SiteSearchesConfig {
  /** Count what visitors search for. Default true; CROMBOLO_COUNT_SEARCHES. */
  countSearches?: boolean
  /** Months the counts are kept; 0 keeps them all. Default 12; CROMBOLO_KEEP_SEARCHES_MONTHS. */
  keepSearchesMonths?: number
}

export interface SearchConfig {
  backoffice?: SearchProviderFactory<BackofficeSearchProvider>
  site?: SearchProviderFactory<SiteSearchProvider>
  matchLimit?: number
}

/** The analytics tools a site offers, and when their script loads (story 602). */
export interface AnalyticsConfig {
  tools: AnalyticsProvider[]
  /** `always` loads the script at once, for a site that needs no consent; `banner`, the default, waits. */
  consent?: 'banner' | 'always'
}

/** Story 699: the memory limit, and what the site does as it nears it. */
export interface MemorySettings {
  /** The container's, else `CROMBOLO_MEMORY_LIMIT_MB`; with neither, none of this runs. */
  limitMb: number | undefined
  /** `CROMBOLO_MEMORY_WARN_PERCENT`, 80. */
  warnPercent: number
  /** `CROMBOLO_MEMORY_SHED_PERCENT`, 90. */
  shedPercent: number
  /** Something starts the site again when it exits. `CROMBOLO_SUPERVISED`. */
  supervised: boolean
  /** How long still over before it restarts itself. `CROMBOLO_MEMORY_RESTART_MINUTES`, 5. */
  restartMinutes: number
  /** The least between two such restarts. `CROMBOLO_MEMORY_RESTART_EVERY_MINUTES`, 60. */
  restartEveryMinutes: number
}

export interface CromboloConfig {
  port: number
  /** The largest request body the server will read, media uploads included. */
  maxRequestBodyBytes: number
  backOfficePath: string
  defaultUiLanguage: string
  keepUserLoggedIn: boolean
  allowLocalLogin: boolean
  /**
   * Who may see the site (story 446): `public`, anyone its pages' own rules let in;
   * `users`, only someone signed in to its back office, on every role.
   * `CROMBOLO_SITE_ACCESS`. docs/configuration.md.
   */
  siteAccess: SiteAccess
  allowPasswordReset: boolean
  umbracoCssPath: string
  /**
   * Reporting true lets the client open a plain WebSocket and skip SignalR's
   * /negotiate handshake, which is the shortcut Umbraco intends for servers that
   * do not implement the full protocol.
   */
  signalRSkipNegotiation: boolean
  development: boolean
  /**
   * Which copy of the site this is (story 387): the environment whose own value a
   * property varying by environment serves. `CROMBOLO_ENVIRONMENT`; `local` in
   * development, `production` otherwise. The remote environment defaults to it.
   */
  environment: string
  /**
   * This environment's own values arrive only by a change (story 387): the editor and
   * the API refuse to set them here. `CROMBOLO_ENVIRONMENT_VALUES_READONLY`, off.
   */
  environmentValuesReadOnly: boolean
  /**
   * Open pages reload when the views, the schema or the content change, and
   * show the background type check's findings (story 214). On in development,
   * except under `bun test`.
   */
  liveReload: boolean
  /**
   * Whether someone with Code may ask what drew a page (story 799).
   * `CROMBOLO_DEVELOPER_TOOLS`; on in development only.
   */
  developerTools: boolean
  /**
   * Whether webhooks, a form's send-to-URL workflow and an identity provider's
   * test may reach loopback, private and link-local addresses (stories 301,
   * 304). `CROMBOLO_ALLOW_PRIVATE_ADDRESSES`; on in development only.
   */
  allowPrivateAddresses: boolean
  /**
   * Identity providers no change from the back office reaches (story 305), by
   * id, or all of them: `CROMBOLO_LOCKED_IDENTITY_PROVIDERS`, so a host locks
   * them without the site's code. A provider's own `locked: true` does too.
   */
  lockedIdentityProviders: LockedIdentityProviders
  /**
   * Back-office identity providers whose tokens the remote exchanges for a
   * sign-in as the person (story 364), by id, besides those the config opts
   * in: `CROMBOLO_REMOTE_EXCHANGE_PROVIDERS`.
   */
  remoteExchangeProviders: readonly string[]
  /**
   * Whether the cache-busted asset path may be cached immutably. Defaults to
   * `!development`.
   *
   * The hash in that path comes from the vendored client's `VERSION` alone, so
   * re-vendoring the *same* upstream version with different output — editing
   * `vendor-backoffice.ts`, or changing what `upstream-static/` seeds — leaves the
   * path unchanged while the bytes behind it move. Development therefore sends
   * `no-cache`, or a developer would debug a stale module graph.
   *
   * A long-lived process that vendors once wants the opposite, and wants it
   * badly: the client is ~6,500 separate modules, and re-fetching all of them on
   * every page load is enough to exhaust a browser. The browser suite sets this
   * true for exactly that reason — see `tests/browser/serve.ts`.
   */
  immutableAssets?: boolean
  /** SQLite file, or ':memory:'. Ignored when CROMBOLO_DB=postgres. */
  sqliteFile: string
  adminLogin: string
  /**
   * Seeds the first administrator of a fresh database. Unset in development, one
   * is generated and printed; unset in production, the site waits to be set up.
   */
  adminPassword: string | undefined
  /** Guards "Set up your new site". Chosen by the owner; never printed, logged or shown. */
  setupCode: string | undefined
  /**
   * The API client an unattended install seeds (story 034), so a pipeline can
   * administer a site whose backoffice only takes an identity provider. Seeded
   * once and never rotated from here; the secret is never printed or logged.
   * With it set, no password administrator is seeded unless `adminPassword` is
   * — or `localAdmin` is, on a site running on localhost.
   */
  apiClient: { id: string; secret: string } | undefined
  /**
   * Seed the password administrator even with `apiClient` set, so local
   * development keeps printing a sign-in. Honoured only on localhost
   * (`runsOnLocalhost`); ignored, with a warning, anywhere else.
   */
  localAdmin: boolean
  /** Seals secrets kept in the database, such as a webhook's typed-in headers; never stored. */
  secretKey: string | undefined
  /**
   * The `__Host-` cookie prefix requires Secure. Browsers treat http://localhost
   * as secure, so this stays on in local development.
   */
  secureCookies: boolean
  siteName: string
  /** The site's own directory: where `crombolo.config.ts` and `domains.ts` are. */
  siteDir: string
  /** Where template views live on disk. */
  componentsDir: string
  /**
   * Where content-addressed copies of `componentsDir` are written, so an edited view
   * is picked up without restarting the node.
   *
   * Inside the site by necessity, not by preference: JSX compiles to an import
   * of `@crombolo/crombolo/jsx-runtime`, which resolves by walking up from the file, so a
   * snapshot outside the site tree cannot load at all. Ephemeral — cleared at
   * boot — and never shared between nodes.
   */
  componentsCacheDir: string
  /**
   * Tuning for the views snapshot: how often a node looks for a change, how
   * long it looks eagerly after one is announced, how many generations it will
   * load before it freezes, and the caps on a tree it will copy.
   *
   * Anything unset takes `SNAPSHOT_LIMITS`, or its development override.
   */
  componentsSnapshot: Partial<SnapshotLimits>
  /**
   * How long a page may take to render, layouts included, before it fails as a
   * template error and its `signal` aborts; 0 for no limit.
   */
  renderTimeoutMs: number
  /**
   * The site's middleware, by stage (story 210): code it imports and lists,
   * each run in the order given, and `componentMiddleware()` where those kept in
   * `components/middleware/` run. docs/rendering.md, "Middleware".
   */
  middleware?: MiddlewareChain<SiteServices, PublishedContent, RequestMember>
  /** Whether the middleware kept in `components/middleware/` runs at all (story 770). */
  componentMiddleware: boolean
  /** How long the whole middleware chain may take, crombolo's own work aside; 0 for no limit. */
  middlewareTimeoutMs: number
  /**
   * Story 727: where what the site's code wraps in `interceptable` is intercepted, in place
   * of the default, everywhere but the live site. An action's own rule and an operation's win
   * over it. docs/actions.md, "Performed only on the live site".
   */
  interceptIn?: InterceptRule
  /** How long a route handler may take before it answers 504; 0 for no limit. */
  routeTimeoutMs: number
  /** How long what is given to `after()` may run before it is cut off; 0 for no limit. */
  afterTimeoutMs: number
  /** How many given to `after()` may wait on each server before the oldest are dropped; 0 for no limit. */
  afterLimit: number
  /**
   * The site's own back-office sections (story 431): places, each a menu of screens
   * the site's back-office code draws, and routes given `site()` as the signed-in
   * user. docs/rendering.md, "Staff screens".
   */
  backoffice?: SiteBackOfficeConfig
  /** Requests a minute each caller may make to the site's routes, on each server; 0 for no limit. */
  routeRateLimitPerMinute: number
  /** Where `schema/` is; sync is skipped when the directory is absent. */
  schemaDir: string
  /** Supplied at deploy time (CROMBOLO_SCHEMA_REVISION); orders deploys within one schema version. */
  schemaRevision: string
  /** This node's identity in `server` and on cache instructions. */
  nodeId: string
  /**
   * What this process serves, and whether it owns the boot's write duties.
   *
   * `all` is one process doing everything, which is every single-box site and
   * all local development. The other two split a deployment in half:
   *
   * - `api` serves the backoffice and the Management API, and owns the schema
   *   sync, the `domains.ts` and redirect convergence and the background jobs.
   *   It renders only for preview, so public traffic routed here by mistake is a
   *   404 rather than a second copy of the site.
   * - `web` serves the public site and nothing else: no backoffice, no
   *   Management API, no sign-in routes, and none of the write duties above. It
   *   neither migrates nor seeds, and refuses to boot against a database that
   *   has not been migrated yet — that is `api`'s job.
   *
   * - `worker` runs the background jobs and nothing else (story 223): no
   *   pages, back office or APIs, only `/health`. Like `web` it never migrates.
   *
   * Every split node holds a database connection and stays coherent through
   * `cache_instruction`, exactly as a load-balanced set already does. Splitting
   * needs Postgres: `locks.ts`'s SQLite manager is an in-process queue, so it
   * coordinates nothing between processes.
   */
  role: ServerRole
  /**
   * Whether an `all` or `api` node runs the background jobs (`CROMBOLO_JOBS`).
   * False leaves them to a `worker`; the node still queues them.
   */
  runJobs: boolean
  /**
   * Where the schema files live, when not in `schemaDir` on this disk. Unset means
   * the directory, which is what a repository checkout wants. Set — with
   * `s3SchemaStore` or `azureSchemaStore` — the store is the truth: it is copied
   * into `schemaCacheDir` at boot, every node reads the same copy, and a change
   * made in the backoffice is published back rather than lost with the container.
   */
  schemaStore: SchemaStore | undefined
  /** Where a `schemaStore` is materialised. Ephemeral by design: the store is the truth. */
  schemaCacheDir: string
  /**
   * Whether the backoffice may write schema files. Development only by default,
   * because a production container's disk does not survive a redeploy — unless a
   * `schemaStore` makes the writes durable, which turns this on, or
   * CROMBOLO_SCHEMA_WRITABLE says otherwise outright.
   */
  schemaWritable: boolean
  /**
   * `locked` keeps templates, stylesheets and scripts read-only in the back office,
   * for a site whose files come from its repository (stories 337, 343, 391).
   * `editable` unless set, in production too. `CROMBOLO_CODE`.
   */
  code: CodeSetting
  /**
   * `locked` makes pages, media, the Library, types, data types and code read-only in
   * the back office and the API: they arrive only by a change applied here (story
   * 388). `editable` unless set. `CROMBOLO_CONTENT`.
   */
  contentEditing: ContentSetting
  /**
   * Where a locked site's content is edited: the other site's back office, for the
   * line and link an item opened here shows, and for every refusal (story 412).
   * `CROMBOLO_CONTENT_EDITED_AT`.
   */
  contentEditedAt?: string
  /**
   * Whether a command that reads or changes the site needs a signed-in person
   * (story 350): `sign-in` unless `development`, where it is `open`.
   * `CROMBOLO_CLI_ACCESS`. docs/operations.md, "Signing in from the command line".
   */
  cliAccess: CliAccess
  /**
   * Whether people may make command-line tokens, and any is taken (story 351).
   * `CROMBOLO_CLI_TOKENS`, off unless set.
   */
  cliTokens: boolean
  /**
   * Story 389: back-office people kept in a directory outside the site. With `managedBy`
   * naming API clients, only they create, change, disable or delete a user, or change
   * whom a group holds; `managedAt` is the directory's address for one user, with
   * `{email}`, `{key}` or `{userName}`. `CROMBOLO_USERS_MANAGED_BY`, `CROMBOLO_USERS_MANAGED_AT`.
   */
  users: UsersSetting
  /**
   * Story 405: user groups defined outside the site. With `managedBy` naming API clients,
   * only they create, change or delete a group; `managedAt` is where one group is defined,
   * with `{alias}` or `{key}`. `CROMBOLO_GROUPS_MANAGED_BY`, `CROMBOLO_GROUPS_MANAGED_AT`.
   */
  groups: GroupsSetting
  /** The most days a command-line token may last. `CROMBOLO_CLI_TOKEN_MAX_DAYS`, 90. */
  cliTokenMaxDays: number
  /**
   * Workspaces are always on: `true` does nothing, and a site with `false` does not start.
   *
   * @deprecated Take it out (story 1114).
   */
  workspaces?: boolean
  /**
   * Who may stage or apply a change (story 394): `exchange` honours Apply changes only
   * for a sign-in exchanged for applying one. `CROMBOLO_APPLY_CHANGES_BY`, any unless set.
   */
  applyChangesBy: 'any' | 'exchange'
  /**
   * Story 672: whether an administrator may publish without approval, with a reason, past the
   * workflows covering a change. `CROMBOLO_PUBLISH_WITHOUT_APPROVAL`, on unless set to `false`.
   */
  publishWithoutApproval: boolean
  /**
   * Whether Main takes changes only from a workspace: every direct write to Main is refused, as if a
   * workflow covered it, administrators included. `CROMBOLO_MAIN_WORKSPACE_ONLY`, off unless `true`.
   */
  mainWorkspaceOnly: boolean
  /**
   * Story 687: workflows on or off for the whole site, winning over the toggle on the
   * Workflows card, which then shows it read only. `CROMBOLO_WORKFLOWS`; unset, the toggle decides.
   */
  workflows?: boolean
  /**
   * How many workspaces with changed views render at once on a node, each in a
   * process of its own (story 378); past it the least recently used is stopped.
   * `CROMBOLO_WORKSPACE_PROCESSES`, 10, or what the memory limit has room for (story 699).
   */
  workspaceProcesses: number
  /** A workspace's process is stopped after this long unused. `CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES`, 30. */
  workspaceProcessIdleMinutes: number
  /** A workspace's process is stopped past this much memory. `CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB`, 1024, or its share of the memory limit. */
  workspaceProcessMemoryMb: number
  /** How long a page may take in a workspace's process. `CROMBOLO_WORKSPACE_RENDER_SECONDS`, 30. */
  workspaceRenderSeconds: number
  /**
   * The fewest days between retiring a property and purging it, with its values
   * (story 382). `CROMBOLO_PURGE_AFTER_DAYS`, 0.
   */
  purgeAfterDays: number
  /**
   * Where a workspace's site is served (story 379): a host pattern with
   * `{workspace}` for its key's 32 hex digits, and `{host}` for one of the site's
   * hosts, such as `{workspace}.preview.example.com`. Unset, a workspace is
   * opened by a cookie on the site's own host. `CROMBOLO_WORKSPACES_HOST`.
   */
  workspacesHost: string | undefined
  /**
   * Links made for someone else to look (story 447): `maxDays`, the longest a link to a
   * workspace's site or to Main may last, in days; 0, the default, makes none.
   * `CROMBOLO_LINK_MAX_DAYS`.
   */
  links: LinksSetting
  /** How many workspaces' sites one node keeps ready. `CROMBOLO_WORKSPACE_SITES`, 3. */
  workspaceSites: number
  /** How long a workspace's site is kept without a visit. `CROMBOLO_WORKSPACE_SITE_IDLE_MINUTES`, 15. */
  workspaceSiteIdleMinutes: number
  /** Sync `schema/` at boot; a pipeline that runs `crombolo types sync` turns this off. */
  syncSchemaAtBoot: boolean
  /** Which database engine; from CROMBOLO_DB. */
  dialect: 'sqlite' | 'postgres'
  /** A shell command that backs up Postgres before a write, in place of a backup in `backupsDir`. */
  pgDump: string | undefined
  /** Where backups are written (story 637), against the site's folder. `CROMBOLO_BACKUPS_DIR`. */
  backupsDir: string
  /** Whether findings that need a person gate an upgrade: strict in production. */
  upgradePolicy: 'strict' | 'pending-allowed'
  /**
   * The hourly version cleanup, as Umbraco's `ContentVersionCleanupPolicy`: off
   * unless enabled, and a content type's own policy wins over these windows.
   */
  versionCleanup: {
    enabled: boolean
    keepAllVersionsNewerThanDays: number
    keepLatestVersionPerDayForDays: number
  }
  /** How many days the audit log keeps an entry; 0 keeps them forever. docs/audit-log.md. */
  auditRetentionDays: number
  /**
   * How many days what each extension did is kept for its Activity view (story
   * 327); 0 keeps none. `CROMBOLO_EXTENSION_ACTIVITY_DAYS`.
   */
  extensionActivityDays: number
  /**
   * How many days the files of media deleted for good are kept, for an undo (story 943); 0 deletes
   * them at once. `CROMBOLO_DELETED_MEDIA_DAYS`.
   */
  deletedMediaDays: number
  /**
   * How many days something stays in the recycle bin before it goes by itself (story 1152); 0 keeps
   * it until somebody deletes it. `CROMBOLO_RECYCLE_BIN_DAYS`.
   */
  recycleBinDays: number
  /**
   * How many days delivered webhooks, their log and dispatched content events
   * are kept; 0 keeps them forever. Failed work stays until retried. docs/webhooks.md.
   */
  eventRetentionDays: number
  /** Where uploaded media files live; served at `/media/`. */
  mediaDir: string
  /**
   * The media cache's memory budget in megabytes (story 197): the media items
   * used most recently are held up to about this much, the rest looked up again.
   */
  mediaCacheMegabytes?: number
  /**
   * Where the bytes of uploaded media actually go. Unset means the environment
   * decides (`CROMBOLO_MEDIA_STORE`), which defaults to `mediaDir` on this disk.
   * A site swaps in blob storage with `s3MediaStore` or `azureMediaStore`.
   */
  mediaStore: MediaStore | undefined
  /**
   * The search providers (story 273): backoffice search and site search, each
   * a factory given the database, the database's own when unset. `matchLimit`
   * caps the matches a provider outside the database gives a query that
   * filters with them in SQL. docs/search.md, "Providers".
   */
  search: SearchConfig
  /**
   * Whether what visitors search for is counted, and for how many months it is kept (story
   * 603). Either may also be set in the back office, which wins. docs/search.md.
   */
  siteSearch?: SiteSearchesConfig
  /** Where log files are written, and read by the backoffice's log viewer. */
  logsDir: string
  /** The least severe level logged: trace, debug, info, warning, error or fatal. */
  logLevel: 'trace' | 'debug' | 'info' | 'warning' | 'error' | 'fatal'
  /** Whether log events are also printed to the console. */
  logToConsole: boolean
  /** How they are printed: `text` for a person, `json` (CLEF lines) for a log collector. */
  logConsoleFormat: 'text' | 'json'
  /**
   * A per-request trace on the console, and a regular report of the heap and of
   * in-flight requests. For diagnosing a live node; both off by default.
   */
  diagnostics: { traceRequests: boolean; heapIntervalSeconds: number }
  /** Story 699: what the site does as it nears its memory limit. */
  memory: MemorySettings
  /** Stylesheets the Settings section edits, served at `/css/`. */
  stylesheetsDir: string
  /** Scripts the Settings section edits, served at `/scripts/`. */
  scriptsDir: string
  /** The site's public files, served at the root of the site (story 284). */
  publicDir: string
  /** Umbraco's `UsernameIsEmail`: a user's login is their e-mail address. */
  usernameIsEmail: boolean
  /** The site's public URL, which invitation and reset links point at. */
  applicationUrl: string
  /**
   * How invitation and reset links reach people. Without one users cannot be
   * invited and passwords cannot be reset by e-mail; in development the links
   * are printed to the console instead, unless this is `null`.
   */
  sendUserLink: UserLinkSender | null | undefined
  /**
   * How e-mail leaves this site, and the only thing that makes user invitations,
   * password resets and Forms' Send email workflow available.
   *
   * Opt-in, in three states. A port sends through it. `undefined` lets the
   * environment decide (`CROMBOLO_EMAIL_PROVIDER`, which defaults to no e-mail),
   * falling back in development to the console so a developer sees the message
   * without configuring a provider. `null` is off outright, console included.
   *
   * Nothing here throws: a site with no provider reports the features as
   * unavailable, with the reason, rather than failing when someone presses the
   * button. See `email.ts` and `docs/configuration.md`.
   */
  email: EmailPort | null | undefined
  /**
   * The commerce platform the site sells through (story 565). Unset, nothing of
   * commerce is offered. Every call to it is bounded: see `boundedCommerce`
   * and docs/commerce.md.
   */
  commerce: CommerceConnector | undefined
  /**
   * The translation service jobs can be sent to (story 600), beside a file. Unset, nothing of
   * a service is offered. Every call to it is bounded: see `boundedTranslation` and
   * docs/translation.md.
   */
  translation: TranslationConnector | undefined
  /**
   * The analytics tools a site may connect in Settings (story 602), one of which counts, and
   * whether its script waits for the site's own banner to say yes: it does unless `consent` is
   * `always`.
   * Unset, only Settings, Analytics shows, saying how to add one. docs/analytics.md.
   */
  analytics: AnalyticsConfig
  /**
   * How long a product read from the shop is used before it is asked again, and
   * how many answers each node keeps (story 568). A change the shop announces
   * drops it at once. `CROMBOLO_COMMERCE_CACHE_SECONDS`.
   */
  commerceCache: { seconds: number; entries: number }
  /**
   * The country each culture's prices are in, where its name has no region
   * (story 567): `{ en: 'AU' }`. A culture with a region (`es-ES`) is that country.
   */
  commerceMarkets: Record<string, string>
  /**
   * Whether `POST /umbraco/members/register` accepts a registration. Off by
   * default: an always-open endpoint that creates members is a decision a site
   * makes deliberately, not one a framework makes for it.
   */
  allowMemberRegistration: boolean
  /** The member type a registration creates, by alias. */
  memberRegistrationType: string
  /** Member group names a registration joins the new member to. */
  memberRegistrationGroups: string[]
  /** How long a member's session cookie is good for. */
  memberSessionMinutes: number
  /** Failed sign-ins that lock a member out; Umbraco's default is 5. 0 never locks out. */
  maxFailedPasswordAttempts: number
  /**
   * Identity providers members may sign in with on the site: `entra()`,
   * `awsIdentityCenter()`, `oidc()`. Separate from the backoffice's, so staff
   * and members can sign in through different ones.
   */
  memberIdentityProviders: readonly IdentityProvider[]
  /** Identity providers backoffice users may sign in with. `allowLocalLogin: false` makes them the only way in. */
  backofficeIdentityProviders: readonly IdentityProvider[]
  /**
   * Answering the remote protocol (story 107): a developer's `crombolo` pulls a
   * copy of this site and pushes work back. Off unless `enabled`. This server
   * offers one environment, itself, named `environment`; `protected` makes a
   * push need the protected-push permission, and `approvals` makes it wait for
   * someone else with that permission to approve it, which needs
   * `CROMBOLO_SECRET_KEY`. docs/remote-protocol.md.
   */
  remote: RemoteSettings
  /**
   * Redirects the site declares itself, built with `redirect()`. They are synced
   * into the database at boot, so the backoffice lists them beside the tracked
   * ones, and they are matched only once route resolution has found no page —
   * a rule can never make a live URL unreachable.
   */
  redirects: RedirectRule[]
  /**
   * Whether renaming or moving a published page records a redirect from the URL
   * it used to answer on. Umbraco's `DisableRedirectUrlTracking`, inverted.
   */
  trackRedirects: boolean
  /**
   * Search and sharing defaults: `/robots.txt`, `/sitemap.xml`, the site-wide
   * values `<SeoHead>` falls back to, and the page shown for an address nothing
   * answers on. Every field may also be set in the backoffice, which wins.
   */
  seo: SeoConfig
  /**
   * Pages in the content tree, by path, that answer a status a page's code ends
   * with (story 206): `notFound`, `unauthorized`, and `error` for the rest.
   */
  pages?: StatusPagesConfig
  /** Whether a server error shows its message and stack. CROMBOLO_SHOW_ERROR_DETAILS. */
  errors: ErrorsConfig
  /**
   * Tailwind on every page (story 452): the CSS for the classes the views use,
   * generated by the server and linked in each page's head. `tailwind: false`, or
   * `CROMBOLO_STYLES_TAILWIND=false`, generates and links nothing.
   */
  styles: StylesConfig
  /** Where `'use client'` islands' browser code comes from (story 209): built here, unless Vite builds it. */
  islands?: IslandsConfig
  /**
   * Umbraco's Delivery API (`docs/delivery-api.md`): off unless enabled.
   * `CROMBOLO_DELIVERY_API`, `CROMBOLO_DELIVERY_API_KEY`,
   * `CROMBOLO_DELIVERY_API_PRIVATE`, `CROMBOLO_DELIVERY_API_MEDIA`,
   * `CROMBOLO_DELIVERY_API_CORS_ORIGINS`, `CROMBOLO_DELIVERY_API_PREVIEW_URL` and
   * `CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES`; member
   * sign-in is configured here, since its clients and secrets are a list.
   */
  deliveryApi: DeliveryApiOptions
  /**
   * How long pages, Delivery API answers and media may be kept by browsers and a
   * CDN (story 057; `docs/operations.md`, "Behind a CDN"). Nothing is kept unless
   * set. `CROMBOLO_CACHE_MAX_AGE`, `CROMBOLO_CACHE_STALE_WHILE_REVALIDATE`,
   * `CROMBOLO_CACHE_TAG_HEADER`, `CROMBOLO_CACHE_VALIDATOR`, `CROMBOLO_CACHE_MODE`,
   * `CROMBOLO_CACHE_STALE_IF_ERROR` and `CROMBOLO_CACHE_CHECK_FLOOR`; per type
   * alias in code only.
   */
  cache: CacheOptions
  /**
   * Where traces, metrics and logs are sent over OpenTelemetry (story 262;
   * `docs/operations.md`, "Telemetry"). `OTEL_EXPORTER_OTLP_ENDPOINT` and
   * `OTEL_SERVICE_NAME` win; unset, nothing is sent.
   */
  telemetry: TelemetryOptions
  /**
   * The load balancers or CDN in front of the site, as addresses or IPv4
   * ranges (`10.0.0.0/8`). A request's `traceparent` is followed only from one
   * of them. `CROMBOLO_TRUSTED_PROXIES`.
   */
  trustedProxies: string[]
  /**
   * Bundles whose server half this site runs, each the result of calling the
   * factory its package exports. Imported and listed here by hand on purpose:
   * installing a bundle never makes its server code run, so the only way code
   * reaches the request path is a committed, deployed edit to this file
   * (`bundles.ts`, `docs/bundles.md`).
   */
  bundles: ServerBundle[]
  /**
   * The site's own tables (story 189): `defineSiteTables` steps, migrated with
   * crombolo's, and what an anonymised export may carry of each table.
   * docs/data-model.md, "Custom tables".
   */
  database?: SiteDatabaseConfig
  /**
   * The site's named queries (story 189): modules, each export a query run as
   * `site().queries.<module>.<export>(…)` against the site's own tables.
   */
  queries?: SiteQueryModules
  /**
   * The site's background jobs (story 187): modules, each export a job queued
   * as `site().jobs.enqueue('<module>.<export>', payload)` and run on a node
   * that owns writes. docs/rendering.md, "Background jobs".
   */
  jobs?: SiteQueryModules
  /** When the site's jobs run by themselves: cron expressions in a timezone. */
  schedules?: JobSchedule[]
  /**
   * `site().content` (story 298): the client id of the API user the site's code
   * acts as when it writes pages. Its permissions bound what the code may do, and
   * every change is audited as it. Without it, each write answers `forbidden`.
   */
  content?: {
    actAs?: string
    /**
     * Story 543: on a locked site, the service account at `contentEditedAt` it signs in as to
     * read the extensions installed there.
     * `CROMBOLO_CONTENT_CLIENT_ID` and `CROMBOLO_CONTENT_CLIENT_SECRET`.
     */
    client?: { id: string; secret: string }
  }
  /**
   * `site().members` (story 207): the client id of the API user jobs and event
   * handlers act as, and the member groups site code may change, by name: those a
   * member may join or leave, and those jobs and staff may change too.
   */
  /** Story 542: on the site that keeps the form entries, who may say whom they act for. */
  forms?: {
    /**
     * On the site that holds the entries, the service accounts whose `Crombolo-Acting-For`
     * header names who acted, in the audit. `CROMBOLO_FORMS_ACTORS_FROM`.
     */
    actorsFrom?: readonly string[]
  }
  /**
   * Story 545: the live site this site's content goes to. Named, the members and form
   * entries there are worked on from here, through its remote protocol, and the back
   * office shows it as a second side. docs/configuration.md, "The live site".
   */
  liveSite?: LiveSiteSetting
  members?: {
    actAs?: string
    /**
     * Story 445: the API clients a directory outside the site provisions members as. A
     * member one of them creates is changed only by it. `CROMBOLO_MEMBERS_MANAGED_BY`.
     */
    managedBy?: readonly string[]
    /**
     * Story 444: on the site that holds the members, the service accounts whose
     * `Crombolo-Acting-For` header names who acted, in the audit. `CROMBOLO_MEMBERS_ACTORS_FROM`.
     */
    actorsFrom?: readonly string[]
    groups?: { selfService?: readonly string[]; managed?: readonly string[] }
    /**
     * Story 282: the site's page that sets a new password, a path such as
     * `/account/reset-password`. The e-mailed link is it, with `?token=`. Without it a
     * member cannot reset their password, and `forgot-password` says so.
     */
    resetPasswordPage?: string
    /** Story 282: the site's own e-mail with the link, in place of crombolo's words. */
    resetPasswordEmail?: (
      member: { name: string; email: string; username: string },
      link: string,
    ) => MemberEmail | Promise<MemberEmail>
    /** Story 282: how often members may ask, reset and sign in; each limit by itself. */
    rateLimits?: Partial<MemberRateLimits>
  }
  /**
   * Handlers for content events, by the names webhooks use (story 298), each run
   * as a site job on a node that owns writes: `(event, { db, site, job })`.
   * docs/rendering.md, "Content events".
   */
  events?: Readonly<Record<string, SiteEventHandler>>
  /**
   * The server variables a webhook header's `env:NAME` may name besides
   * `CROMBOLO_WEBHOOK_*` (story 301). docs/webhooks.md.
   */
  webhooks?: { headerVariables?: readonly string[] }
  /**
   * Installed extensions the site's code grants and sets (story 310), by bundle
   * id: what it grants, as "Developer installed", and settings, which lock them
   * in the back office. Plain data: nothing is imported.
   * docs/bundles.md, "Extensions run once granted".
   */
  extensions?: Readonly<Record<string, ExtensionEntry>>
  /**
   * Keys this site trusts to sign the site bundles it applies, locked in
   * Settings (story 316): a person's, a CI job's or another site's public line.
   */
  trustedKeys?: readonly { name: string; publicKey: string; kind?: 'user' | 'site' }[]
  /** CI builds this site trusts to sign them, by Sigstore: `org/repo@v*` (story 316). */
  trustedSources?: readonly { name: string; source: string }[]
  /**
   * Package names this installation provides to every site it runs, rather
   * than the site choosing them (story 177): a whole-site file leaves them out
   * of what it requires, so the site starts anywhere without them. Set by
   * whoever runs the installation, in code only, as `bundles` is.
   */
  hostProvided: readonly string[]
  /**
   * Whether installing a bundle from the Marketplace also applies the content it
   * carries — its schema, components and content — straight after `bun add`. On
   * by default; a load-balanced site that wants content to arrive only with a
   * deploy turns it off, and an install can decline it for itself.
   */
  applyBundleContentOnInstall: boolean
  /**
   * Whether the Packages section may install and remove packages on the running
   * site (`bun add` on the node that served the request). Off, the Marketplace
   * still lists packages and says to add them to `package.json` and deploy:
   * what a site of several nodes, or of containers that start afresh, needs —
   * an install there reaches one node and is lost at its next restart. On unless
   * set, or unless a schema store is configured, which says the same thing
   * about the nodes' disks. `CROMBOLO_RUNTIME_INSTALLS`.
   */
  runtimeInstalls: boolean
  /**
   * Where a host that installs packages for the site says to go instead (story
   * 181), shown by the Marketplace while `runtimeInstalls` is off in place of
   * "add it to package.json and deploy". `CROMBOLO_INSTALLS_ELSEWHERE_MESSAGE`
   * and `CROMBOLO_INSTALLS_ELSEWHERE_URL`.
   */
  installsElsewhere?: { message: string; url?: string }
  /**
   * The host's own code that adds, upgrades and removes extensions' files (story 824), so the
   * Marketplace installs while `runtimeInstalls` is off. Read only then. In code only.
   */
  installsThrough?: ExtensionHost
  /**
   * The host delivers the site's own code (story 1220): its config, `package.json`, lockfile and
   * server code stay out of every change, and an import names what it left out. In code only.
   */
  codeFromHost?: boolean
  /**
   * What this site takes of a bundle's signature (story 060):
   * `CROMBOLO_BUNDLE_SIGNATURES` and `CROMBOLO_BUNDLE_SOURCES`.
   */
  bundlePolicy: ProvenancePolicy
  /**
   * Where the Packages section's Marketplace sends someone browsing for
   * extensions. Never framed — npm refuses to be framed — so the native view
   * uses it as the link out while listing the registry itself.
   */
  marketplaceUrl: string
  /** The npm keyword a package publishes to be discoverable here. */
  packageKeyword: string
  /** The registry the marketplace searches. Overridden by tests, and by a mirror. */
  npmRegistry: string
  /**
   * Source control for the schema, so a change made on a running site reaches the
   * repository without an editor meeting git. Unset means the feature does not
   * exist: no route, no credentials. Set with `gitHub({ repository, token })`.
   */
  git: GitConfig | undefined
  /**
   * The host this installation's back office vouches for its user to (story
   * 178): its origin, the key that signs host tokens, and that key's id. From
   * `crombolo.config.ts` only; without it no token is issued.
   */
  host: HostConfig | undefined
}

/** One installed extension, as the config grants and sets it (story 310). */
export interface ExtensionEntry {
  /** Exactly the permissions it may use; a version asking for more is off until this names it. */
  grant?: readonly string[]
  /** The origins its `http.outbound` may reach, when it asks for any. */
  origins?: readonly string[]
  /** Its settings' values, locked in the back office. */
  settings?: Readonly<Record<string, unknown>>
  /**
   * On a developer's machine only: more for its process to read and reach while
   * the extension is being worked on. Refused when `NODE_ENV` is `production`.
   */
  dev?: { allowRead?: readonly string[]; allowNet?: readonly string[] }
  /** How long a route, event or workflow of it may take, in milliseconds: 30 seconds unless set. */
  timeoutMs?: number
}

export type SiteConfig = CromboloConfig

export const DEFAULTS = {
  // The same port the container stack publishes, so the backoffice is at one
  // address whichever way the site was started. Only one of the two can hold it;
  // `assertPortAvailable` says so rather than letting the bind fail obscurely.
  port: 8080,
  // Bun's own default is 128 MB, which every unauthenticated endpoint that reads
  // a body would otherwise accept. 32 MiB leaves room for the media library —
  // Kestrel's default, which Umbraco runs behind, is about 30 MB.
  maxRequestBodyBytes: 32 * 1024 * 1024,
  backOfficePath: DEFAULT_BACKOFFICE_PATH,
  defaultUiLanguage: 'en-US',
  keepUserLoggedIn: false,
  allowLocalLogin: true,
  siteAccess: 'public' as SiteAccess,
  allowPasswordReset: false,
  umbracoCssPath: '/css',
  signalRSkipNegotiation: true,
  sqliteFile: 'crombolo.sqlite',
  adminLogin: 'admin@crombolo.local',
  secureCookies: true,
  siteName: 'Crombolo',
  componentsDir: 'components',
  componentsCacheDir: join('.crombolo', 'components'),
  renderTimeoutMs: DEFAULT_RENDER_TIMEOUT_MS,
  componentMiddleware: true,
  middlewareTimeoutMs: 2_000,
  routeTimeoutMs: 10_000,
  afterTimeoutMs: 10_000,
  afterLimit: 1_000,
  routeRateLimitPerMinute: 2_000,
  schemaDir: 'schema',
  schemaRevision: '0',
  mediaDir: 'media',
  mediaCacheMegabytes: 64,
  stylesheetsDir: 'css',
  logsDir: 'logs',
  backupsDir: 'backups',
  scriptsDir: 'scripts',
  publicDir: 'public',
  marketplaceUrl: 'https://www.npmjs.com/search?q=keywords%3Acrombolo-extension',
  packageKeyword: 'crombolo-extension',
  npmRegistry: 'https://registry.npmjs.org',
  keepAllVersionsNewerThanDays: 7,
  keepLatestVersionPerDayForDays: 90,
  auditRetentionDays: 365,
  extensionActivityDays: 14,
  deletedMediaDays: 30,
  recycleBinDays: 30,
  eventRetentionDays: 30,
  memberRegistrationType: 'Member',
  memberSessionMinutes: 60 * 24 * 14,
  maxFailedPasswordAttempts: 5,
} as const

/**
 * A misspelt role is refused rather than defaulted: silently falling back to
 * `all` would put a second set of background jobs and a second schema sync on a
 * node meant to be read-only, which is the failure this flag exists to prevent.
 */
function assertRole(value: string): asserts value is ServerRole {
  if (!(SERVER_ROLES as readonly string[]).includes(value))
    throw new Error(`role must be one of ${SERVER_ROLES.join(', ')}, not '${value}'.`)
}

function roleFromEnvironment(value: string | undefined): ServerRole {
  if (value === undefined || value === '') return 'all'
  assertRole(value)
  return value
}

/** A misspelt value is refused: defaulting to `public` would open a site meant to be closed. */
function siteAccessFrom(value: string | undefined): SiteAccess {
  if (value === undefined || value === '') return 'public'
  if ((SITE_ACCESS as readonly string[]).includes(value)) return value as SiteAccess
  throw new Error(`CROMBOLO_SITE_ACCESS must be ${SITE_ACCESS.join(' or ')}, not '${value}'.`)
}

function bundleSignatures(value: string | undefined): SignaturePolicy {
  if (value === undefined || value === '' || value === 'optional') return 'optional'
  if (value === 'required') return 'required'
  throw new Error(`CROMBOLO_BUNDLE_SIGNATURES must be optional or required, not '${value}'.`)
}

function jobsFromEnvironment(value: string | undefined): boolean {
  if (value === undefined || value === '' || value === 'on') return true
  if (value === 'off') return false
  throw new Error(`CROMBOLO_JOBS must be on or off, not '${value}'.`)
}

/** A node told to leave jobs alone, or a worker on a database it cannot share, is refused. */
function assertJobs(config: Pick<CromboloConfig, 'role' | 'runJobs' | 'dialect'>): void {
  if (!config.runJobs && (config.role === 'web' || config.role === 'worker'))
    throw new Error(
      `CROMBOLO_JOBS=off applies to an api or all node; a ${config.role} node ${config.role === 'web' ? 'never runs jobs' : 'only runs jobs'}.`,
    )
  if (config.role === 'worker' && config.dialect !== 'postgres')
    throw new Error('A worker needs Postgres: SQLite cannot be shared between processes.')
}

/** Which page answers an address nothing else does, optionally for one hostname or language. */
export interface NotFoundRule {
  /** The page's key. */
  document: string
  host?: string
  culture?: string
}

/** A status page for one hostname or language; the most specific match wins. */
export interface StatusPageRule {
  /** The page's path in the content tree, as a visitor would ask for it. */
  path: string
  host?: string
  culture?: string
}

/** A status page: a path, or rules choosing one per hostname or language. */
export type StatusPage = string | StatusPageRule[]

export interface StatusPagesConfig {
  /** 404; wins over `seo.notFoundPage`. */
  notFound?: StatusPage
  /** 401. */
  unauthorized?: StatusPage
  /** 400, 403, 410, 422 and 500. */
  error?: StatusPage
}

export interface IslandsConfig {
  /** A Vite manifest, relative to the site: its build is served, and Crombolo bundles nothing. */
  manifest?: string
  /** A running Vite dev server, such as `http://localhost:5173`, to load islands from in development. */
  devServer?: string
}

export interface StylesConfig {
  /** Generate and link Tailwind. Default true; CROMBOLO_STYLES_TAILWIND. */
  tailwind: boolean
}

export interface ErrorsConfig {
  /** A server error's message, source and stack on the error page. Default: in development only. */
  showDetails: boolean
}

export interface SeoConfig {
  /** Serve `/sitemap.xml`. Default true; CROMBOLO_SITEMAP. */
  sitemap?: boolean
  /** False keeps search engines out entirely — a staging site. Default true; CROMBOLO_INDEXABLE. */
  indexable?: boolean
  /** The rules in `/robots.txt`; the sitemap's address is added to them. */
  robotsTxt?: string
  /** `og:site_name`; the site's name when unset. */
  siteName?: string
  /** Added to every page title, such as ` | Acme`. */
  titleSuffix?: string
  /** Shown when a page without its own image is shared: an address, or a media item's key. */
  defaultImage?: string
  /** A page key, or rules choosing one per hostname or language; `pages.notFound` wins. */
  notFoundPage?: string | NotFoundRule[]
  /** Story 636: a page key, or rules choosing one per hostname or language, shown while the site is upgraded. */
  holdingPage?: string | NotFoundRule[]
  /**
   * Where visitors see the site, when that is not here — an app on another host
   * (story 055): used for preferred addresses, the sitemap and `robots.txt`.
   * CROMBOLO_PUBLIC_URL.
   */
  publicUrl?: string
}

/** A site's config file exports `defineConfig({...})`; unset keys come from the environment. */
export function defineConfig(overrides: Partial<CromboloConfig> = {}): Partial<CromboloConfig> {
  return overrides
}

/** Where installs happen, from the environment; only set when it names a message. */
function installsElsewhereFromEnv(): Pick<CromboloConfig, 'installsElsewhere'> {
  const message = setting('CROMBOLO_INSTALLS_ELSEWHERE_MESSAGE')
  if (!message) return {}
  const url = setting('CROMBOLO_INSTALLS_ELSEWHERE_URL')
  return { installsElsewhere: { message, ...(url ? { url } : {}) } }
}

/** The config of the site in `dir`: its `crombolo.config.ts`, then environment, then defaults. */
export async function loadSiteConfig(
  dir: string,
  options: {
    /** Told what stops the site from starting, for `upgrade check` to say. */
    stops?: (settings: { removed: string[]; renamed: RenamedSetting[] }) => void
  } = {},
): Promise<CromboloConfig> {
  const file = join(dir, 'crombolo.config.ts')
  const overrides = existsSync(file)
    ? ((await import(file)).default as Partial<CromboloConfig>)
    : {}
  if (!options.stops) return loadConfig(overrides, dir)
  options.stops({ removed: removedSettings(overrides), renamed: renamedSettings(overrides) })
  return configFrom(
    Object.fromEntries(
      Object.entries(overrides).filter(
        ([key]) => key !== 'workspaces' && !RENAMED_KEYS.some(([was]) => was === key),
      ),
    ),
    dir,
  )
}

/** Settings story 794 renamed, in `crombolo.config.ts` and in the environment. */
const RENAMED_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['mainMergeOnly', 'mainWorkspaceOnly'],
  ['mergeWithoutApproval', 'publishWithoutApproval'],
]
const RENAMED_ENV: ReadonlyArray<readonly [string, string]> = [
  ['CROMBOLO_MAIN_MERGE_ONLY', 'CROMBOLO_MAIN_WORKSPACE_ONLY'],
  ['CROMBOLO_MERGE_WITHOUT_APPROVAL', 'CROMBOLO_PUBLISH_WITHOUT_APPROVAL'],
]

export interface RenamedSetting {
  was: string
  now: string
}

/**
 * Each setting given by a name from before story 794, whatever its value and with the new one
 * beside it or not. A site with any does not start.
 */
export function renamedSettings(config: object): RenamedSetting[] {
  // Read directly: they are no longer settings, only names to refuse.
  const env = RENAMED_ENV.filter(([was]) => Bun.env[was] !== undefined)
  const keys = RENAMED_KEYS.filter(([was]) => was in config)
  return [...env, ...keys].map(([was, now]) => ({ was, now }))
}

export const renamedSettingWords = ({ was, now }: RenamedSetting) => `\`${was}\` is now \`${now}\`.`

/**
 * Story 1114: each setting turning workspaces off, which nothing can now. A site with any does
 * not start.
 */
export function removedSettings(config: object): string[] {
  // Read directly: it is no longer a setting, only a value to refuse.
  const env = Bun.env.CROMBOLO_WORKSPACES?.trim().toLowerCase() === 'false'
  const key = (config as { workspaces?: unknown }).workspaces === false
  return [...(env ? ['CROMBOLO_WORKSPACES=false'] : []), ...(key ? ['`workspaces: false`'] : [])]
}

export const removedSettingWords = (was: string) =>
  `${was} is no longer supported, as Main is changed through workspaces. Remove it to start the site.`

/** Builds the effective config: explicit values, then environment, then defaults. */
export function loadConfig(
  overrides: Partial<CromboloConfig> = {},
  cwd = process.cwd(),
): CromboloConfig {
  const removed = removedSettings(overrides)
  if (removed.length > 0) throw new Error(removed.map(removedSettingWords).join(' '))
  const renamed = renamedSettings(overrides)
  if (renamed.length > 0)
    throw new Error(
      `${renamed.map(renamedSettingWords).join(' ')} Rename ${renamed.length === 1 ? 'it' : 'them'} to start.`,
    )
  return configFrom(overrides, cwd)
}

function configFrom(overrides: Partial<CromboloConfig>, cwd: string): CromboloConfig {
  const memory = memorySettings()
  const share = workspaceProcessShare(memory.limitMb)
  const fromEnv: CromboloConfig = {
    port: Number(setting('PORT') ?? DEFAULTS.port),
    maxRequestBodyBytes: setting('CROMBOLO_MAX_REQUEST_BODY_MB')
      ? Number(setting('CROMBOLO_MAX_REQUEST_BODY_MB')) * 1024 * 1024
      : DEFAULTS.maxRequestBodyBytes,
    backOfficePath: setting('CROMBOLO_BACKOFFICE_PATH') ?? DEFAULTS.backOfficePath,
    defaultUiLanguage: DEFAULTS.defaultUiLanguage,
    keepUserLoggedIn: DEFAULTS.keepUserLoggedIn,
    allowLocalLogin: DEFAULTS.allowLocalLogin,
    siteAccess: siteAccessFrom(setting('CROMBOLO_SITE_ACCESS')),
    allowPasswordReset: DEFAULTS.allowPasswordReset,
    umbracoCssPath: DEFAULTS.umbracoCssPath,
    signalRSkipNegotiation: DEFAULTS.signalRSkipNegotiation,
    development: setting('NODE_ENV') !== 'production',
    environment: environmentName(),
    environmentValuesReadOnly: envFlag(setting('CROMBOLO_ENVIRONMENT_VALUES_READONLY')) === true,
    sqliteFile: setting('CROMBOLO_SQLITE_FILE') ?? DEFAULTS.sqliteFile,
    adminLogin: setting('CROMBOLO_ADMIN_LOGIN') ?? DEFAULTS.adminLogin,
    adminPassword: setting('CROMBOLO_ADMIN_PASSWORD'),
    apiClient:
      setting('CROMBOLO_API_CLIENT_ID') || setting('CROMBOLO_API_CLIENT_SECRET')
        ? {
            id: setting('CROMBOLO_API_CLIENT_ID') ?? '',
            secret: setting('CROMBOLO_API_CLIENT_SECRET') ?? '',
          }
        : undefined,
    localAdmin: setting('CROMBOLO_LOCAL_ADMIN') === 'true',
    setupCode: setting('CROMBOLO_SETUP_CODE'),
    secretKey: setting('CROMBOLO_SECRET_KEY'),
    secureCookies: setting('CROMBOLO_INSECURE_COOKIES') !== 'true',
    siteName: setting('CROMBOLO_SITE_NAME') ?? DEFAULTS.siteName,
    siteDir: cwd,
    componentsDir: setting('CROMBOLO_COMPONENTS_DIR') ?? DEFAULTS.componentsDir,
    componentsCacheDir: setting('CROMBOLO_COMPONENTS_CACHE_DIR') ?? DEFAULTS.componentsCacheDir,
    componentsSnapshot: {
      ...(setting('CROMBOLO_COMPONENTS_GATE_MS')
        ? { gateTtlMs: Number(setting('CROMBOLO_COMPONENTS_GATE_MS')) }
        : {}),
      ...(setting('CROMBOLO_COMPONENTS_GENERATION_LIMIT')
        ? { maxGenerations: Number(setting('CROMBOLO_COMPONENTS_GENERATION_LIMIT')) }
        : {}),
      ...(setting('CROMBOLO_COMPONENTS_KEEP')
        ? { keep: Number(setting('CROMBOLO_COMPONENTS_KEEP')) }
        : {}),
      ...(setting('CROMBOLO_COMPONENTS_SWAP_MS')
        ? { minSwapIntervalMs: Number(setting('CROMBOLO_COMPONENTS_SWAP_MS')) }
        : {}),
    },
    renderTimeoutMs: Number(setting('CROMBOLO_RENDER_TIMEOUT_MS') ?? DEFAULTS.renderTimeoutMs),
    componentMiddleware: componentMiddlewareSetting(),
    middlewareTimeoutMs: Number(
      setting('CROMBOLO_MIDDLEWARE_TIMEOUT_MS') ?? DEFAULTS.middlewareTimeoutMs,
    ),
    routeTimeoutMs: Number(setting('CROMBOLO_ROUTE_TIMEOUT_MS') ?? DEFAULTS.routeTimeoutMs),
    afterTimeoutMs: Number(setting('CROMBOLO_AFTER_TIMEOUT_MS') ?? DEFAULTS.afterTimeoutMs),
    afterLimit: Number(setting('CROMBOLO_AFTER_LIMIT') ?? DEFAULTS.afterLimit),
    routeRateLimitPerMinute: Number(
      setting('CROMBOLO_ROUTE_RATE_LIMIT_PER_MINUTE') ?? DEFAULTS.routeRateLimitPerMinute,
    ),
    schemaDir: setting('CROMBOLO_SCHEMA_DIR') ?? DEFAULTS.schemaDir,
    schemaRevision: setting('CROMBOLO_SCHEMA_REVISION') ?? DEFAULTS.schemaRevision,
    nodeId: setting('CROMBOLO_NODE_ID') ?? `${hostname()}:${process.pid}`,
    role: roleFromEnvironment(setting('CROMBOLO_ROLE')),
    runJobs: jobsFromEnvironment(setting('CROMBOLO_JOBS')),
    git: undefined,
    schemaStore: undefined,
    schemaCacheDir: setting('CROMBOLO_SCHEMA_CACHE_DIR') ?? join(tmpdir(), 'crombolo-schema'),
    // Resolved again below, once it is known whether a store was configured.
    schemaWritable:
      setting('CROMBOLO_SCHEMA_WRITABLE') !== undefined
        ? setting('CROMBOLO_SCHEMA_WRITABLE') === 'true'
        : setting('NODE_ENV') !== 'production',
    syncSchemaAtBoot: setting('CROMBOLO_SYNC_SCHEMA_AT_BOOT') !== 'false',
    code: codeSetting(),
    contentEditing: contentSetting(),
    contentEditedAt: setting('CROMBOLO_CONTENT_EDITED_AT') || undefined,
    // Resolved again below, once it is known whether this is development.
    cliAccess: cliAccessSetting() as CliAccess,
    cliTokens: setting('CROMBOLO_CLI_TOKENS') === 'true',
    users: {
      managedBy: (setting('CROMBOLO_USERS_MANAGED_BY') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
      managedAt: setting('CROMBOLO_USERS_MANAGED_AT') || undefined,
    },
    groups: {
      managedBy: (setting('CROMBOLO_GROUPS_MANAGED_BY') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
      managedAt: setting('CROMBOLO_GROUPS_MANAGED_AT') || undefined,
    },
    cliTokenMaxDays: Math.floor(positiveNumber(setting('CROMBOLO_CLI_TOKEN_MAX_DAYS'), 90)),
    applyChangesBy: (setting('CROMBOLO_APPLY_CHANGES_BY') || 'any') as 'any' | 'exchange',
    publishWithoutApproval: setting('CROMBOLO_PUBLISH_WITHOUT_APPROVAL') !== 'false',
    mainWorkspaceOnly: envFlag(setting('CROMBOLO_MAIN_WORKSPACE_ONLY')) === true,
    ...(setting('CROMBOLO_WORKFLOWS')
      ? { workflows: setting('CROMBOLO_WORKFLOWS') !== 'false' }
      : {}),
    purgeAfterDays: Math.floor(nonNegativeNumber(setting('CROMBOLO_PURGE_AFTER_DAYS'), 0)),
    workspacesHost: setting('CROMBOLO_WORKSPACES_HOST') || undefined,
    links: {
      maxDays: Math.floor(
        nonNegativeNumber(
          setting('CROMBOLO_LINK_MAX_DAYS') ?? setting('CROMBOLO_WORKSPACE_LINK_MAX_DAYS'),
          0,
        ),
      ),
    },
    workspaceSites: Math.floor(positiveNumber(setting('CROMBOLO_WORKSPACE_SITES'), 3)),
    workspaceSiteIdleMinutes: positiveNumber(setting('CROMBOLO_WORKSPACE_SITE_IDLE_MINUTES'), 15),
    workspaceProcesses: Math.floor(
      positiveNumber(setting('CROMBOLO_WORKSPACE_PROCESSES'), share.processes),
    ),
    workspaceProcessIdleMinutes: positiveNumber(
      setting('CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES'),
      30,
    ),
    workspaceProcessMemoryMb: positiveNumber(
      setting('CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB'),
      share.memoryMb,
    ),
    workspaceRenderSeconds: positiveNumber(setting('CROMBOLO_WORKSPACE_RENDER_SECONDS'), 30),
    dialect: setting('CROMBOLO_DB') === 'postgres' ? 'postgres' : 'sqlite',
    pgDump: setting('CROMBOLO_PG_DUMP'),
    backupsDir: setting('CROMBOLO_BACKUPS_DIR') ?? DEFAULTS.backupsDir,
    upgradePolicy:
      setting('CROMBOLO_UPGRADE_POLICY') === 'pending-allowed' ||
      (setting('CROMBOLO_UPGRADE_POLICY') === undefined && setting('NODE_ENV') !== 'production')
        ? 'pending-allowed'
        : 'strict',
    versionCleanup: {
      enabled: setting('CROMBOLO_VERSION_CLEANUP') === 'true',
      keepAllVersionsNewerThanDays: Number(
        setting('CROMBOLO_VERSION_CLEANUP_KEEP_ALL_DAYS') ?? DEFAULTS.keepAllVersionsNewerThanDays,
      ),
      keepLatestVersionPerDayForDays: Number(
        setting('CROMBOLO_VERSION_CLEANUP_KEEP_LATEST_DAYS') ??
          DEFAULTS.keepLatestVersionPerDayForDays,
      ),
    },
    auditRetentionDays: nonNegative(
      setting('CROMBOLO_AUDIT_RETENTION_DAYS'),
      DEFAULTS.auditRetentionDays,
    ),
    extensionActivityDays: nonNegative(
      setting('CROMBOLO_EXTENSION_ACTIVITY_DAYS'),
      DEFAULTS.extensionActivityDays,
    ),
    deletedMediaDays: nonNegative(
      setting('CROMBOLO_DELETED_MEDIA_DAYS'),
      DEFAULTS.deletedMediaDays,
    ),
    recycleBinDays: nonNegative(setting('CROMBOLO_RECYCLE_BIN_DAYS'), DEFAULTS.recycleBinDays),
    eventRetentionDays: nonNegative(
      setting('CROMBOLO_EVENT_RETENTION_DAYS'),
      DEFAULTS.eventRetentionDays,
    ),
    mediaDir: setting('CROMBOLO_MEDIA_DIR') ?? DEFAULTS.mediaDir,
    mediaCacheMegabytes: positiveNumber(
      setting('CROMBOLO_MEDIA_CACHE_MB'),
      DEFAULTS.mediaCacheMegabytes,
    ),
    mediaStore: undefined,
    search: {},
    siteSearch: siteSearchesFromEnv(),
    logsDir: setting('CROMBOLO_LOGS_DIR') ?? DEFAULTS.logsDir,
    logLevel: parseLogLevel(setting('CROMBOLO_LOG_LEVEL')),
    logToConsole: setting('CROMBOLO_LOG_TO_CONSOLE') !== 'false',
    logConsoleFormat:
      setting('CROMBOLO_LOG_CONSOLE_FORMAT')?.toLowerCase() === 'json' ? 'json' : 'text',
    diagnostics: {
      traceRequests: setting('CROMBOLO_TRACE_REQUESTS') === 'true',
      heapIntervalSeconds: Math.max(0, Number(setting('CROMBOLO_HEAP_INTERVAL_SECONDS') ?? 0) || 0),
    },
    memory,
    stylesheetsDir: setting('CROMBOLO_CSS_DIR') ?? DEFAULTS.stylesheetsDir,
    scriptsDir: setting('CROMBOLO_SCRIPTS_DIR') ?? DEFAULTS.scriptsDir,
    publicDir: setting('CROMBOLO_PUBLIC_DIR') ?? DEFAULTS.publicDir,
    usernameIsEmail: setting('CROMBOLO_USERNAME_IS_EMAIL') !== 'false',
    applicationUrl: setting('CROMBOLO_APPLICATION_URL') ?? '',
    sendUserLink: undefined,
    email: undefined,
    commerce: undefined,
    translation: undefined,
    analytics: { tools: [], consent: 'banner' },
    commerceCache: {
      seconds: numberSetting('CROMBOLO_COMMERCE_CACHE_SECONDS') ?? 60,
      entries: 10_000,
    },
    commerceMarkets: {},
    allowMemberRegistration: setting('CROMBOLO_ALLOW_MEMBER_REGISTRATION') === 'true',
    memberRegistrationType:
      setting('CROMBOLO_MEMBER_REGISTRATION_TYPE') ?? DEFAULTS.memberRegistrationType,
    memberRegistrationGroups: (setting('CROMBOLO_MEMBER_REGISTRATION_GROUPS') ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    memberSessionMinutes: Number(
      setting('CROMBOLO_MEMBER_SESSION_MINUTES') ?? DEFAULTS.memberSessionMinutes,
    ),
    maxFailedPasswordAttempts: Number(
      setting('CROMBOLO_MAX_FAILED_PASSWORD_ATTEMPTS') ?? DEFAULTS.maxFailedPasswordAttempts,
    ),
    // No environment variable: a provider is a preset, which is code.
    memberIdentityProviders: [],
    backofficeIdentityProviders: [],
    remote: {
      enabled: remoteAccessSetting() !== 'off',
      access: remoteAccessSetting(),
      environment: setting('CROMBOLO_REMOTE_ENVIRONMENT') || environmentName(),
      protected: setting('CROMBOLO_REMOTE_PROTECTED') !== 'false',
      approvals: setting('CROMBOLO_REMOTE_APPROVALS') === 'true',
      maxUploadBytes: Number(setting('CROMBOLO_REMOTE_MAX_UPLOAD_GB') ?? 50) * 1024 ** 3,
      oidcIssuers: (setting('CROMBOLO_REMOTE_OIDC_ISSUERS') ?? '')
        .split(',')
        .map((issuer) => issuer.trim())
        .filter(Boolean),
      agentsGuide: setting('CROMBOLO_REMOTE_AGENTS_GUIDE') || undefined,
    },
    redirects: [],
    trackRedirects: setting('CROMBOLO_TRACK_REDIRECTS') !== 'false',
    applyBundleContentOnInstall: setting('CROMBOLO_APPLY_BUNDLE_CONTENT') !== 'false',
    // Resolved again below, once it is known whether a store was configured.
    runtimeInstalls: setting('CROMBOLO_RUNTIME_INSTALLS') !== 'false',
    bundlePolicy: {
      signatures: bundleSignatures(setting('CROMBOLO_BUNDLE_SIGNATURES')),
      sources: (setting('CROMBOLO_BUNDLE_SOURCES') ?? '')
        .split(',')
        .map((source) => source.trim())
        .filter(Boolean),
    },
    // Resolved again below, once it is known whether this is development.
    errors: { showDetails: envFlag(setting('CROMBOLO_SHOW_ERROR_DETAILS')) ?? false },
    developerTools: envFlag(setting('CROMBOLO_DEVELOPER_TOOLS')) ?? false,
    styles: { tailwind: envFlag(setting('CROMBOLO_STYLES_TAILWIND')) ?? true },
    liveReload: envFlag(setting('CROMBOLO_LIVE_RELOAD')) ?? false,
    allowPrivateAddresses: envFlag(setting('CROMBOLO_ALLOW_PRIVATE_ADDRESSES')) ?? false,
    lockedIdentityProviders: lockedProviders(setting('CROMBOLO_LOCKED_IDENTITY_PROVIDERS')),
    remoteExchangeProviders: (setting('CROMBOLO_REMOTE_EXCHANGE_PROVIDERS') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
    seo: stripUndefined({
      sitemap: envFlag(setting('CROMBOLO_SITEMAP')),
      indexable: envFlag(setting('CROMBOLO_INDEXABLE')),
      publicUrl: setting('CROMBOLO_PUBLIC_URL') || undefined,
    }),
    deliveryApi: stripUndefined({
      enabled: envFlag(setting('CROMBOLO_DELIVERY_API')),
      apiKey: setting('CROMBOLO_DELIVERY_API_KEY') || undefined,
      publicAccess: deliveryApiPublic(),
      media:
        envFlag(setting('CROMBOLO_DELIVERY_API_MEDIA')) === undefined
          ? undefined
          : { enabled: envFlag(setting('CROMBOLO_DELIVERY_API_MEDIA')) },
      cors:
        setting('CROMBOLO_DELIVERY_API_CORS_ORIGINS') === undefined
          ? undefined
          : {
              allowedOrigins: (setting('CROMBOLO_DELIVERY_API_CORS_ORIGINS') ?? '')
                .split(',')
                .map((origin) => origin.trim())
                .filter(Boolean),
            },
      preview: stripUndefined({
        url: setting('CROMBOLO_DELIVERY_API_PREVIEW_URL') || undefined,
        tokenMinutes:
          setting('CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES') === undefined
            ? undefined
            : Number(setting('CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES')),
      }),
    }),
    telemetry: {},
    trustedProxies: (setting('CROMBOLO_TRUSTED_PROXIES') ?? '')
      .split(',')
      .map((proxy) => proxy.trim())
      .filter(Boolean),
    cache: stripUndefined({
      maxAge: numberSetting('CROMBOLO_CACHE_MAX_AGE'),
      staleWhileRevalidate: numberSetting('CROMBOLO_CACHE_STALE_WHILE_REVALIDATE'),
      tagHeader: setting('CROMBOLO_CACHE_TAG_HEADER') || undefined,
      validator: validatorSetting('CROMBOLO_CACHE_VALIDATOR'),
      mode: setting('CROMBOLO_CACHE_MODE') === 'check' ? ('check' as const) : undefined,
      staleIfError: numberSetting('CROMBOLO_CACHE_STALE_IF_ERROR'),
      checkFloor: numberSetting('CROMBOLO_CACHE_CHECK_FLOOR'),
    }),
    // No environment variable: a bundle is an import, which is code.
    bundles: [],
    // Nor here: it is the installation's decision about that code.
    hostProvided: [],
    marketplaceUrl: setting('CROMBOLO_MARKETPLACE_URL') ?? DEFAULTS.marketplaceUrl,
    ...installsElsewhereFromEnv(),
    packageKeyword: setting('CROMBOLO_PACKAGE_KEYWORD') ?? DEFAULTS.packageKeyword,
    npmRegistry: setting('CROMBOLO_NPM_REGISTRY') ?? DEFAULTS.npmRegistry,
    // Nor here: a host reads its own variables inside `defineConfig`, if it wants them.
    host: undefined,
  }
  const merged: CromboloConfig = { ...fromEnv, ...stripUndefined(overrides) }
  merged.links = { ...fromEnv.links, ...stripUndefined(overrides.links ?? {}) }
  merged.styles = { ...fromEnv.styles, ...stripUndefined(overrides.styles ?? {}) }
  merged.commerceCache = {
    ...fromEnv.commerceCache,
    ...stripUndefined(overrides.commerceCache ?? {}),
  }
  for (const [culture, country] of Object.entries(merged.commerceMarkets ?? {}))
    if (typeof country !== 'string' || !/^[A-Za-z]{2}$/.test(country))
      throw new Error(
        `commerceMarkets.${culture} is ${String(country)} in crombolo.config.ts: it is a two-letter country code, such as AU.`,
      )
  for (const [name, value] of Object.entries(merged.commerceCache))
    if (!(typeof value === 'number' && Number.isFinite(value) && value >= 0))
      throw new Error(
        `commerceCache.${name} is ${String(value)} in crombolo.config.ts: it is a number, 0 or more.`,
      )
  if (typeof merged.styles.tailwind !== 'boolean')
    throw new Error(
      `styles.tailwind is ${String(merged.styles.tailwind)} in crombolo.config.ts: it is true or false.`,
    )
  if (!(Number.isFinite(merged.links.maxDays) && merged.links.maxDays >= 0))
    throw new Error(
      `links.maxDays is ${String(merged.links.maxDays)} in crombolo.config.ts: it is a number of days, 0 for none.`,
    )
  // The file is checked as the environment is: an unknown value must not fall back to editable.
  if ('contentMode' in overrides)
    throw new Error(
      `contentMode has gone from crombolo.config.ts: set code: '${(overrides as { contentMode?: string }).contentMode === 'production' ? 'locked' : 'editable'}' instead (story 391).`,
    )
  if (merged.contentEditing !== 'editable' && merged.contentEditing !== 'locked')
    throw new Error(
      `contentEditing is "${String(merged.contentEditing)}" in crombolo.config.ts: it is editable or locked.`,
    )
  if (merged.code !== 'editable' && merged.code !== 'locked')
    throw new Error(
      `code is "${String(merged.code)}" in crombolo.config.ts: it is editable or locked.`,
    )
  if (merged.commerce !== undefined) {
    const problems = commerceConnectorProblems(merged.commerce)
    if (problems.length > 0)
      throw new Error(
        `commerce in crombolo.config.ts is not a commerce connector: ${problems.join(', ')} (docs/commerce.md).`,
      )
  }
  merged.analytics = analyticsOf(overrides.analytics)
  if (merged.translation !== undefined) {
    const problems = translationConnectorProblems(merged.translation)
    if (problems.length > 0)
      throw new Error(
        `translation in crombolo.config.ts is not a translation connector: ${problems.join(', ')} (docs/translation.md).`,
      )
  }
  merged.cliAccess ??= merged.development ? 'open' : 'sign-in'
  if (merged.cliAccess !== 'open' && merged.cliAccess !== 'sign-in')
    throw new Error(
      `cliAccess is "${String(merged.cliAccess)}" in crombolo.config.ts: it is open or sign-in.`,
    )
  if (
    !Array.isArray(merged.users?.managedBy) ||
    merged.users.managedBy.some((id) => typeof id !== 'string' || !id.trim())
  )
    throw new Error('users.managedBy in crombolo.config.ts is a list of API client ids.')
  if (merged.users.managedAt !== undefined && !/^https?:\/\//.test(merged.users.managedAt))
    throw new Error(
      `users.managedAt is "${merged.users.managedAt}": it is an http or https address, with {email}, {key} or {userName}.`,
    )
  if (
    !Array.isArray(merged.groups?.managedBy) ||
    merged.groups.managedBy.some((id) => typeof id !== 'string' || !id.trim())
  )
    throw new Error('groups.managedBy in crombolo.config.ts is a list of API client ids.')
  const membersManagedBy =
    merged.members?.managedBy ??
    (setting('CROMBOLO_MEMBERS_MANAGED_BY') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
  if (
    !Array.isArray(membersManagedBy) ||
    membersManagedBy.some((id) => typeof id !== 'string' || !id.trim())
  )
    throw new Error('members.managedBy in crombolo.config.ts is a list of API client ids.')
  if (membersManagedBy.length > 0)
    merged.members = { ...merged.members, managedBy: membersManagedBy }
  refuseReplacedByLiveSite(merged)
  const members = membersActorsFrom(merged.members)
  if (members) merged.members = members
  const contentClient = contentClientOf(merged.content)
  if (contentClient) merged.content = { ...merged.content, client: contentClient }
  const formsActors = formsActorsFrom(merged.forms)
  if (formsActors) merged.forms = formsActors
  else delete merged.forms
  const liveSite = loadLiveSite(merged.liveSite)
  if (liveSite) merged.liveSite = liveSite
  else delete merged.liveSite
  const resetPage = merged.members?.resetPasswordPage
  if (resetPage !== undefined && (typeof resetPage !== 'string' || !/^\/(?!\/)/.test(resetPage)))
    throw new Error(
      `members.resetPasswordPage is "${resetPage}": it is a path on this site, starting with /.`,
    )
  for (const [name, value] of Object.entries(merged.members?.rateLimits ?? {}))
    if (!Number.isInteger(value) || (value as number) < 1)
      throw new Error(`members.rateLimits.${name} is ${value}: it is a whole number, at least 1.`)
  if (merged.groups.managedAt !== undefined && !/^https?:\/\//.test(merged.groups.managedAt))
    throw new Error(
      `groups.managedAt is "${merged.groups.managedAt}": it is an http or https address, with {alias} or {key}.`,
    )
  if (merged.applyChangesBy !== 'any' && merged.applyChangesBy !== 'exchange')
    throw new Error(
      `applyChangesBy is "${String(merged.applyChangesBy)}": it is any or exchange (CROMBOLO_APPLY_CHANGES_BY).`,
    )
  merged.memberIdentityProviders = merged.memberIdentityProviders.map((provider) =>
    provider.kind === 'shop'
      ? withShopProvider(
          provider,
          merged.commerce?.customerSignIn?.provider(),
          usableSecretKey(merged.secretKey),
        )
      : provider,
  )
  checkIdentityProviders(merged.memberIdentityProviders, 'member')
  checkIdentityProviders(merged.backofficeIdentityProviders, 'backoffice')
  for (const clash of exchangeAudienceClashes(
    exchangingProviders(merged.backofficeIdentityProviders, merged.remoteExchangeProviders),
    merged.backofficeIdentityProviders,
  ))
    throw new Error(clash)
  // Field by field, so a site setting its title suffix keeps the environment's switches.
  merged.seo = { ...fromEnv.seo, ...stripUndefined(overrides.seo ?? {}) }
  merged.siteSearch = { ...fromEnv.siteSearch, ...stripUndefined(overrides.siteSearch ?? {}) }
  const months = merged.siteSearch.keepSearchesMonths
  if (months !== undefined && !(Number.isInteger(months) && months >= 0))
    throw new Error(
      `siteSearch.keepSearchesMonths is ${months}: it is a whole number of months (CROMBOLO_KEEP_SEARCHES_MONTHS).`,
    )
  merged.remote = { ...fromEnv.remote, ...stripUndefined(overrides.remote ?? {}) }
  // An override that says only `enabled` means everything, as before story 167.
  if (overrides.remote?.enabled !== undefined && overrides.remote.access === undefined)
    merged.remote.access = overrides.remote.enabled ? 'all' : 'off'
  merged.remote.access ??= merged.remote.enabled ? 'all' : 'off'
  merged.remote.enabled = merged.remote.access !== 'off'
  if (merged.remote.agentsGuide) {
    const problem = agentsGuideProblem(merged.remote.agentsGuide)
    if (problem) throw new Error(problem)
  }
  merged.errors = {
    showDetails:
      overrides.errors?.showDetails ??
      envFlag(setting('CROMBOLO_SHOW_ERROR_DETAILS')) ??
      merged.development,
  }
  merged.developerTools =
    overrides.developerTools ?? envFlag(setting('CROMBOLO_DEVELOPER_TOOLS')) ?? merged.development
  merged.liveReload =
    overrides.liveReload ??
    envFlag(setting('CROMBOLO_LIVE_RELOAD')) ??
    (merged.development && setting('NODE_ENV') !== 'test')
  merged.allowPrivateAddresses =
    overrides.allowPrivateAddresses ??
    envFlag(setting('CROMBOLO_ALLOW_PRIVATE_ADDRESSES')) ??
    merged.development
  if (overrides.webhooks && 'allowPrivateAddresses' in overrides.webhooks)
    throw new Error(
      'webhooks.allowPrivateAddresses is now CROMBOLO_ALLOW_PRIVATE_ADDRESSES (allowPrivateAddresses in the config), which covers forms and identity providers too (story 304).',
    )
  checkApiClient(merged.apiClient)
  checkHost(merged.host, merged.backofficeIdentityProviders, merged.lockedIdentityProviders)
  // The key itself is refused, so a config left over from before says so rather
  // than starting without the feature it asked for.
  if ('assistant' in overrides)
    throw new Error(
      "The AI assistant was removed from crombolo in 0.26 (story 179), so 'assistant' is no longer a setting. See the 0.26 release notes, and 'Tools a host provides' in docs/bundles.md for how a host offers such a tool now.",
    )
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(merged.remote.environment))
    throw new Error(
      `remote.environment "${merged.remote.environment}" must be lower case letters, digits and dashes.`,
    )
  merged.cache = { ...fromEnv.cache, ...stripUndefined(overrides.cache ?? {}) }
  merged.deliveryApi = {
    ...fromEnv.deliveryApi,
    ...stripUndefined(overrides.deliveryApi ?? {}),
    media: { ...fromEnv.deliveryApi.media, ...(overrides.deliveryApi?.media ?? {}) },
    cors: { ...fromEnv.deliveryApi.cors, ...stripUndefined(overrides.deliveryApi?.cors ?? {}) },
    preview: {
      ...fromEnv.deliveryApi.preview,
      ...stripUndefined(overrides.deliveryApi?.preview ?? {}),
    },
  }
  // A schema store makes backoffice writes durable, so it carries writability with
  // it — that is the point of configuring one. An explicit setting still wins.
  if (
    merged.schemaStore &&
    setting('CROMBOLO_SCHEMA_WRITABLE') === undefined &&
    overrides.schemaWritable === undefined
  ) {
    merged.schemaWritable = true
  }
  // Likewise a store says the nodes' disks do not last, so an install on one of
  // them would not either. An explicit setting still wins.
  if (
    merged.schemaStore &&
    setting('CROMBOLO_RUNTIME_INSTALLS') === undefined &&
    overrides.runtimeInstalls === undefined
  ) {
    merged.runtimeInstalls = false
  }
  // Relative paths are relative to the site, not to wherever the process started.
  merged.siteDir = resolve(cwd, merged.siteDir)
  // Against the site rather than the working directory: it has to sit where the
  // JSX runtime resolves from, which is the site's own tree.
  merged.componentsCacheDir = resolve(merged.siteDir, merged.componentsCacheDir)
  merged.componentsDir = resolve(cwd, merged.componentsDir)
  merged.schemaDir = resolve(cwd, merged.schemaDir)
  merged.mediaDir = resolve(cwd, merged.mediaDir)
  merged.logsDir = resolve(cwd, merged.logsDir)
  merged.backupsDir = resolve(merged.siteDir, merged.backupsDir)
  merged.stylesheetsDir = resolve(cwd, merged.stylesheetsDir)
  merged.scriptsDir = resolve(cwd, merged.scriptsDir)
  merged.publicDir = resolve(cwd, merged.publicDir)
  merged.applicationUrl = (merged.applicationUrl || `http://localhost:${merged.port}`).replace(
    /\/$/,
    '',
  )
  if (merged.sqliteFile !== ':memory:') merged.sqliteFile = resolve(cwd, merged.sqliteFile)
  // Checked on the merged value, so a typo in `crombolo.config.ts` is refused on
  // the same terms as one in the environment.
  assertRole(merged.role)
  assertJobs(merged)
  siteAccessFrom(merged.siteAccess)
  const installs = hostProblem(merged.installsThrough)
  if (installs) throw new Error(`${installs} (docs/bundles.md)`)
  return merged
}

/** `true`/`false` from the environment; undefined when unset, so a default applies. */
/** A whole number of at least 0; anything else falls back, rather than ageing the log out by accident. */
/** The config's analytics, each tool checked to be one and named once. */
function analyticsOf(given: Partial<AnalyticsConfig> | undefined): AnalyticsConfig {
  const consent = given?.consent ?? 'banner'
  if (consent !== 'banner' && consent !== 'always')
    throw new Error(
      `analytics.consent is "${String(consent)}" in crombolo.config.ts: it is banner or always (docs/analytics.md).`,
    )
  const tools = given?.tools ?? []
  if (!Array.isArray(tools))
    throw new Error('analytics.tools in crombolo.config.ts is a list of tools (docs/analytics.md).')
  const seen = new Set<string>()
  for (const tool of tools) {
    const problems = analyticsProviderProblems(tool)
    if (problems.length > 0)
      throw new Error(
        `analytics.tools in crombolo.config.ts holds something that is not an analytics tool: ${problems.join(', ')} (docs/analytics.md).`,
      )
    if (seen.has(tool.id))
      throw new Error(`analytics.tools in crombolo.config.ts names ${tool.name} twice.`)
    seen.add(tool.id)
  }
  return { tools, consent }
}

function siteSearchesFromEnv(): SiteSearchesConfig {
  const months = setting('CROMBOLO_KEEP_SEARCHES_MONTHS')
  return stripUndefined({
    countSearches: envFlag(setting('CROMBOLO_COUNT_SEARCHES')),
    keepSearchesMonths: months === undefined ? undefined : nonNegative(months, 12),
  })
}

function nonNegative(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? Number.NaN : Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

function lockedProviders(value: string | undefined): LockedIdentityProviders {
  const ids = (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  return ids.includes('all') ? 'all' : ids
}

function envFlag(value: string | undefined): boolean | undefined {
  return value === undefined ? undefined : value !== 'false'
}

const LOG_LEVELS = ['trace', 'debug', 'info', 'warning', 'error', 'fatal'] as const

function parseLogLevel(value: string | undefined): CromboloConfig['logLevel'] {
  const level = value?.toLowerCase()
  return (LOG_LEVELS as readonly string[]).includes(level ?? '')
    ? (level as CromboloConfig['logLevel'])
    : 'info'
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>
}

/**
 * The database a banner or log line should name. The Postgres URL carries the
 * password, so only its host and database are shown.
 */
export function describeDatabase(
  config: Pick<CromboloConfig, 'dialect' | 'sqliteFile'>,
  url: string | undefined = setting('CROMBOLO_POSTGRES_URL') ?? setting('DATABASE_URL'),
): string {
  if (config.dialect !== 'postgres') return config.sqliteFile
  if (!url) return 'postgres'
  try {
    const parsed = new URL(url)
    return `postgres ${parsed.host}${parsed.pathname}`
  } catch {
    return 'postgres'
  }
}

/** A whole number of seconds from the environment; undefined when unset or not one. */
/** A positive number from a setting, else the default. */
function positiveNumber(raw: string | undefined, fallback: number): number {
  const value = Number(raw)
  return raw !== undefined && raw !== '' && Number.isFinite(value) && value > 0 ? value : fallback
}

/** A container's own limit wins over the setting, which is for where there is none to read. */
function memorySettings(): MemorySettings {
  const given = positiveNumber(setting('CROMBOLO_MEMORY_LIMIT_MB'), 0)
  const percent = (raw: string | undefined, fallback: number) =>
    Math.min(100, positiveNumber(raw, fallback))
  return {
    limitMb: containerMemory()?.limitMb ?? (given > 0 ? given : undefined),
    warnPercent: percent(setting('CROMBOLO_MEMORY_WARN_PERCENT'), 80),
    shedPercent: percent(setting('CROMBOLO_MEMORY_SHED_PERCENT'), 90),
    supervised: envFlag(setting('CROMBOLO_SUPERVISED')) === true,
    restartMinutes: positiveNumber(setting('CROMBOLO_MEMORY_RESTART_MINUTES'), 5),
    restartEveryMinutes: positiveNumber(setting('CROMBOLO_MEMORY_RESTART_EVERY_MINUTES'), 60),
  }
}

/** Zero or more from a setting, else the default. */
function nonNegativeNumber(raw: string | undefined, fallback: number): number {
  const value = Number(raw)
  return raw !== undefined && raw !== '' && Number.isFinite(value) && value >= 0 ? value : fallback
}

function validatorSetting(name: Parameters<typeof setting>[0]): Validator | undefined {
  const raw = setting(name)?.trim()
  return raw === 'published' || raw === 'body' ? raw : undefined
}

function numberSetting(name: Parameters<typeof setting>[0]): number | undefined {
  const raw = setting(name)
  if (raw === undefined || raw.trim() === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

const clientIds = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)

/** Story 444: `members.actorsFrom`, from the file or else the environment. */
function membersActorsFrom(members: CromboloConfig['members']): CromboloConfig['members'] {
  const actorsFrom = members?.actorsFrom ?? clientIds(setting('CROMBOLO_MEMBERS_ACTORS_FROM'))
  if (
    !Array.isArray(actorsFrom) ||
    actorsFrom.some((entry) => typeof entry !== 'string' || !entry.trim())
  )
    throw new Error('members.actorsFrom in crombolo.config.ts is a list of API client ids.')
  return actorsFrom.length > 0 ? { ...members, actorsFrom } : members
}

/** Story 543: `content.client`, from the file or else the environment; undefined when unnamed. */
function contentClientOf(
  content: CromboloConfig['content'],
): { id: string; secret: string } | undefined {
  const id = content?.client?.id ?? setting('CROMBOLO_CONTENT_CLIENT_ID')
  const secret = content?.client?.secret ?? setting('CROMBOLO_CONTENT_CLIENT_SECRET')
  if (!id && !secret) return undefined
  if (!id || !secret)
    throw new Error(
      'content.client names a service account by both its id and its secret (CROMBOLO_CONTENT_CLIENT_ID and CROMBOLO_CONTENT_CLIENT_SECRET).',
    )
  return { id, secret }
}

/** Story 542: `forms.actorsFrom`, from the file or else the environment. */
function formsActorsFrom(forms: CromboloConfig['forms']): CromboloConfig['forms'] {
  const actorsFrom = forms?.actorsFrom ?? clientIds(setting('CROMBOLO_FORMS_ACTORS_FROM'))
  if (
    !Array.isArray(actorsFrom) ||
    actorsFrom.some((entry) => typeof entry !== 'string' || !entry.trim())
  )
    throw new Error('forms.actorsFrom in crombolo.config.ts is a list of API client ids.')
  return actorsFrom.length > 0 ? { actorsFrom } : undefined
}

/** Story 545: how long a call to the live site may take, unless `liveSite.timeoutMs` says. */
export const LIVE_SITE_TIMEOUT_MS = 5000

/** Story 545: each side's name in the back office, unless `liveSite.names` says. */
export const SIDE_NAMES = { here: 'This site', live: 'Live site' } as const

/** Story 545: the live site, as a config file or the environment names it. */
export interface LiveSiteSetting {
  /** Its address, such as `https://www.example.com`. `CROMBOLO_LIVE_SITE`. */
  address: string
  /**
   * The service account there this site signs in as. `CROMBOLO_LIVE_SITE_CLIENT_ID` and
   * `CROMBOLO_LIVE_SITE_CLIENT_SECRET`.
   */
  client?: { id: string; secret: string }
  /** How long, in milliseconds, a call to it may take. 5000 by default. */
  timeoutMs?: number
  /** Each side's name in the back office: "This site" and "Live site" by default. */
  names?: { here?: string; live?: string }
}

/** Story 545: the live site as loaded, every part filled in. */
export interface LiveSite {
  address: string
  client: { id: string; secret: string }
  timeoutMs: number
  names: { here: string; live: string }
}

/**
 * Story 545: the live site the config names, its defaults filled in; undefined when it names
 * none, or no account there. Pure.
 */
export function namedLiveSite(config: Pick<CromboloConfig, 'liveSite'>): LiveSite | undefined {
  const given = config.liveSite
  if (!given?.address || !given.client) return undefined
  return {
    address: given.address.replace(/\/+$/, ''),
    client: given.client,
    timeoutMs: given.timeoutMs ?? LIVE_SITE_TIMEOUT_MS,
    names: {
      here: given.names?.here ?? SIDE_NAMES.here,
      live: given.names?.live ?? SIDE_NAMES.live,
    },
  }
}

/** The settings `liveSite` replaced, each with the one to use now. */
const REPLACED_BY_LIVE_SITE: ReadonlyArray<[string, string, string]> = [
  ['members', 'source', 'liveSite.address (CROMBOLO_LIVE_SITE)'],
  [
    'members',
    'client',
    'liveSite.client (CROMBOLO_LIVE_SITE_CLIENT_ID and CROMBOLO_LIVE_SITE_CLIENT_SECRET)',
  ],
  ['members', 'timeoutMs', 'liveSite.timeoutMs (CROMBOLO_LIVE_SITE_TIMEOUT_MS)'],
  ['forms', 'entriesSource', 'liveSite.address (CROMBOLO_LIVE_SITE)'],
  [
    'forms',
    'client',
    'liveSite.client (CROMBOLO_LIVE_SITE_CLIENT_ID and CROMBOLO_LIVE_SITE_CLIENT_SECRET)',
  ],
  ['forms', 'timeoutMs', 'liveSite.timeoutMs (CROMBOLO_LIVE_SITE_TIMEOUT_MS)'],
]

const REPLACED_VARIABLES: ReadonlyArray<[string, string]> = [
  ['CROMBOLO_MEMBERS_SOURCE', 'CROMBOLO_LIVE_SITE'],
  ['CROMBOLO_MEMBERS_CLIENT_ID', 'CROMBOLO_LIVE_SITE_CLIENT_ID'],
  ['CROMBOLO_MEMBERS_CLIENT_SECRET', 'CROMBOLO_LIVE_SITE_CLIENT_SECRET'],
  ['CROMBOLO_FORM_ENTRIES_SOURCE', 'CROMBOLO_LIVE_SITE'],
  ['CROMBOLO_FORMS_CLIENT_ID', 'CROMBOLO_LIVE_SITE_CLIENT_ID'],
  ['CROMBOLO_FORMS_CLIENT_SECRET', 'CROMBOLO_LIVE_SITE_CLIENT_SECRET'],
]

/**
 * Story 545: `members.source`, `forms.entriesSource` and the settings beside them are
 * refused, naming the `liveSite` setting to use, so a site never starts without the live
 * site it named.
 */
function refuseReplacedByLiveSite(config: Partial<CromboloConfig>): void {
  for (const [group, key, now] of REPLACED_BY_LIVE_SITE) {
    const held = (config as Record<string, Record<string, unknown> | undefined>)[group]
    if (held && held[key] !== undefined)
      throw new Error(`${group}.${key} is now ${now}: rename it to start (story 545).`)
  }
  // Read directly: they are no longer settings, only names to refuse.
  for (const [old, now] of REPLACED_VARIABLES)
    if (Bun.env[old] !== undefined)
      throw new Error(`${old} is now ${now}: rename it to start (story 545).`)
}

/** Story 545: `liveSite`, from the file or else the environment, each part refused with a sentence when it can't be used. */
function loadLiveSite(given: LiveSiteSetting | undefined): LiveSite | undefined {
  const address = given?.address ?? setting('CROMBOLO_LIVE_SITE')
  if (address === undefined || address === '') return undefined
  if (typeof address !== 'string' || !isSiteAddress(address))
    throw new Error(
      `liveSite.address is "${String(address)}": it is the address of the live site, such as https://www.example.com (CROMBOLO_LIVE_SITE).`,
    )
  const id = given?.client?.id ?? setting('CROMBOLO_LIVE_SITE_CLIENT_ID')
  const secret = given?.client?.secret ?? setting('CROMBOLO_LIVE_SITE_CLIENT_SECRET')
  if (!id || !secret)
    throw new Error(
      `liveSite.address is ${address}, but no service account there is named: set liveSite.client, or CROMBOLO_LIVE_SITE_CLIENT_ID and CROMBOLO_LIVE_SITE_CLIENT_SECRET.`,
    )
  const fromEnv = setting('CROMBOLO_LIVE_SITE_TIMEOUT_MS')
  const timeoutMs = given?.timeoutMs ?? (fromEnv?.trim() ? Number(fromEnv) : LIVE_SITE_TIMEOUT_MS)
  if (!(Number.isSafeInteger(timeoutMs) && timeoutMs >= 1))
    throw new Error(
      `liveSite.timeoutMs is ${String(given?.timeoutMs ?? fromEnv)}: it is a whole number of milliseconds, at least 1.`,
    )
  const names = sideNames(given?.names)
  return { address: address.replace(/\/+$/, ''), client: { id, secret }, timeoutMs, names }
}

/** Each side's name, from the file, else `CROMBOLO_SIDE_NAMES` ("here,live"), else the defaults. */
function sideNames(given: LiveSiteSetting['names']): LiveSite['names'] {
  const [hereEnv, liveEnv] = (setting('CROMBOLO_SIDE_NAMES') ?? '').split(',').map((n) => n.trim())
  const here = given?.here ?? (hereEnv || SIDE_NAMES.here)
  const live = given?.live ?? (liveEnv || SIDE_NAMES.live)
  for (const [which, name] of [
    ['here', here],
    ['live', live],
  ] as const)
    if (typeof name !== 'string' || !name.trim() || name.length > 40)
      throw new Error(
        `liveSite.names.${which} is "${String(name)}": it is a name of 1 to 40 characters (CROMBOLO_SIDE_NAMES).`,
      )
  return { here: here.trim(), live: live.trim() }
}

/** An http or https address with a host and no path, query or fragment beyond `/`. Pure. */
function isSiteAddress(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname !== '' &&
      (url.pathname === '/' || url.pathname === '') &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}
