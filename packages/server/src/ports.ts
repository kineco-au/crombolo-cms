/** Implementations of the Management API ports. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveDeliveryApiSettings } from '@crombolo/api-delivery'
import type {
  CurrentUserPort,
  FileSystemPort,
  LocalizationPort,
  ManagementApiDeps,
  ManifestPort,
  NodeLookup,
  PreviewPort,
  Principal,
  ServerPort,
  TemporaryFilePort,
  UserItemPort,
  UserTwoFactorPort,
} from '@crombolo/api-management'
import { COMMERCE_EVENT_ALIASES, WEBHOOK_EVENTS } from '@crombolo/api-management'
import { hasSection } from '@crombolo/api-management/domain'
import { AuthStore, expireCookie, serializeCookie } from '@crombolo/auth'
import {
  APP_PREVIEW_MANIFEST_ID,
  type BackOfficePaths,
  COMMERCE_MANIFEST_ID,
  collectManifests,
  type ExtensionRegistry,
  type InstalledExtension,
  LIVE_SITE_SECTIONS,
  type PackageManifest,
  type SectionSide,
  toResponseModels,
} from '@crombolo/backoffice-host'
import { MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import type { EventSink } from '@crombolo/content'
import {
  COMPONENTS_SECTION,
  CORE_SECTION_ALIASES,
  DEFAULT_UPLOAD_SETTINGS,
  FormPermissions,
  hasAccessToSensitiveData,
  INBOX_SECTION,
  isUploadAllowed,
  maySharedFields,
  PROFILE_SECTION,
  permissionsForPath,
  sectionKey,
} from '@crombolo/core'
import {
  ContentEventRepository,
  ContentTypeRepository,
  type Db,
  DynamicRootRepository,
  LanguageRepository,
  sameIso,
  TagRepository,
  UserRepository,
  type Workspace,
  type WorkspaceScope,
} from '@crombolo/data'
import { type PublishedCache, templatesIn } from '@crombolo/render'
import {
  CONTENT_TYPES_DIR,
  loadSchemaDirectory,
  type SchemaUserGroup,
  setupText,
  WORKFLOWS_DIR,
} from '@crombolo/schema'
import { createNodeLookup } from './access.ts'
import { actionFilePort, workspaceActionFilePort } from './adapters/action-file-port.ts'
import { createAuditHistory } from './adapters/audit.ts'
import { createBlueprintPort } from './adapters/blueprints.ts'
import { createPackagePort } from './adapters/bundles.ts'
import {
  inTurnFilePort,
  oneAtATime,
  recordEdit,
  recordedPuts,
  recordLanguageAdded,
} from './adapters/change-recording.ts'
import { createContentTypePort, createDataTypePort, underSchemaLock } from './adapters/content.ts'
import { createDictionaryPort } from './adapters/dictionary.ts'
import { createDocumentPort } from './adapters/documents.ts'
import { createElementPort } from './adapters/elements.ts'
import { createComponentsPort, createFileSystemPort } from './adapters/file-system.ts'
import { formFilePort } from './adapters/form-file-port.ts'
import { createDiagnosticsPort } from './adapters/health.ts'
import { createMediaPort } from './adapters/media.ts'
import { createMemberGroupPort } from './adapters/member-groups.ts'
import { createMemberPort } from './adapters/members.ts'
import { createPublicAccessPort } from './adapters/public-access.ts'
import { createRedirectPort } from './adapters/redirects.ts'
import { createReferencePort } from './adapters/references.ts'
import { createRelationPort } from './adapters/relations.ts'
import { type RouteTrial, routeFilePort } from './adapters/route-file-port.ts'
import {
  createSchemaFileWriter,
  type SchemaFiles,
  savedWhole,
  schemaFiles,
} from './adapters/schema-files.ts'
import { createSearchIndexPort } from './adapters/search-index.ts'
import { createTemplateFileStore } from './adapters/template-files.ts'
import { createTemplateQueryPort } from './adapters/template-query.ts'
import {
  createTypeTemplateFiles,
  createTypeTemplatePort,
  type TypeTemplateFiles,
} from './adapters/type-templates.ts'
import { createUserPorts, type DeclaredGroups } from './adapters/users.ts'
import { createWebhookPort } from './adapters/webhooks.ts'
import {
  recordingDictionaryPort,
  WORKSPACE_DICTIONARY,
  workspaceDictionaryPort,
} from './adapters/workspace-dictionary.ts'
import {
  compilingFilePort,
  createWorkspaceFilePort,
  type WorkspaceFileAreaOptions,
  withoutFolder,
  workflowInMainDetail,
} from './adapters/workspace-file-port.ts'
import { workspaceLocalizationPort, writeLanguagesFile } from './adapters/workspace-languages.ts'
import { analyticsInUse } from './analytics.ts'
import { backOfficeUrl } from './back-office-url.ts'
import { COMPONENT_SNIPPETS } from './component-snippets.ts'
import {
  type CromboloConfig,
  contentFilesLocked,
  contentLocked,
  type UserLinkSender,
  VERSION,
} from './config.ts'
import { announceFinished } from './content-events.ts'
import type { ContentNotifier } from './content-notifications.ts'
import { type EmailPort, emailReady, resolveEmailPort } from './email.ts'
import { createFileIntake } from './file-intake.ts'
import { type DeleteLanguage, languageDeleter } from './language-deletion.ts'
import { createLogViewerPort } from './log-viewer.ts'
import { logger } from './logging.ts'
import { managedMemberPort } from './managed-members.ts'
import { MediaFileStore } from './media-files.ts'
import { memberTypesHere } from './member-types-held.ts'
import {
  createRemoteMemberGroupPort,
  createRemoteMemberPort,
  groupNamesAt,
  type MembersSource,
  offeringHeld,
  rulesFollowRenames,
} from './members-remote.ts'
import { createModelsBuilderPort } from './models-builder.ts'
import { createNodeOperations, type NodeOperations } from './node-operations.ts'
import { createOEmbedService } from './oembed.ts'
import { avatarUrls } from './person-pictures.ts'
import { anythingScheduled, filesInTheWay } from './scheduled-in-main.ts'
import type { SchemaBoot } from './schema.ts'
import { mayWriteDefinitions } from './schema-follow.ts'
import { serviceAccountUses } from './service-accounts.ts'
import { readSiteSearchesSettings } from './site-searches.ts'
import { TwoFactorService, USER_TWO_FACTOR_PROVIDER } from './two-factor.ts'
import { inWorkspaceTypes } from './type-tree.ts'
import { createWebhookService, type WebhookService } from './webhooks.ts'
import type { WorkspaceHandover } from './workspace-handover.ts'
import { createWorkspaceSchema } from './workspace-schema.ts'
import { CONTENT_LOCKED, currentWorkspace, editedAtDetail, inWorkspaces } from './workspaces.ts'

/** Re-exported for tests; the canonical list lives in @crombolo/core. */
export const CORE_SECTIONS = CORE_SECTION_ALIASES

const CULTURES = [
  { name: 'en-US', englishName: 'English (United States)' },
  { name: 'en-GB', englishName: 'English (United Kingdom)' },
  { name: 'da-DK', englishName: 'Danish (Denmark)' },
  { name: 'de-DE', englishName: 'German (Germany)' },
  { name: 'fr-FR', englishName: 'French (France)' },
  { name: 'nl-NL', englishName: 'Dutch (Netherlands)' },
  { name: 'sv-SE', englishName: 'Swedish (Sweden)' },
]

function createServerPort(config: CromboloConfig, canSendUserLinks: () => boolean): ServerPort {
  return {
    // Story 080 derives this from migration state; until then the site is always up.
    status: () => ({ serverStatus: 'Run' }),
    configuration: () => ({
      // Reported false when no link could be delivered, so the client does not
      // offer a reset that goes nowhere. `email.ts` has the reason.
      allowPasswordReset: config.allowPasswordReset && canSendUserLinks(),
      versionCheckPeriod: 0,
      allowLocalLogin: config.allowLocalLogin,
      umbracoCssPath: config.umbracoCssPath,
      signalR: { skipNegotiation: config.signalRSkipNegotiation },
    }),
    information: () => ({
      version: VERSION,
      assemblyVersion: VERSION,
      baseUtcOffset: '00:00:00',
      // Stories 337, 343, 391: the back office keeps templates read-only in its Production mode, so it follows the code setting.
      runtimeMode: contentFilesLocked(config) ? 'Production' : 'BackofficeDevelopment',
      isDebugMode: false,
    }),
  }
}

/** Umbraco's preview cookie; with a signed-in editor it turns on draft rendering. */
export const PREVIEW_COOKIE = 'UMB_PREVIEW'

function createPreviewPort(
  config: CromboloConfig,
  inApp?: PreviewPort['inApp'],
  inWorkspace?: PreviewInWorkspace,
  end?: (request: Request) => Promise<string[]>,
): PreviewPort {
  return {
    enter: async (principal) => [
      serializeCookie({ name: PREVIEW_COOKIE, value: 'preview', secure: config.secureCookies }),
      ...(inWorkspace ? [await inWorkspace.enter(principal)] : []),
    ],
    exit: async (request) => [
      expireCookie(PREVIEW_COOKIE, config.secureCookies),
      ...(inWorkspace ? [inWorkspace.exit()] : []),
      ...(end && request ? await end(request) : []),
    ],
    inApp,
  }
}

/** Story 721: the cookie naming the workspace a preview shows, set or cleared as it is entered. */
export interface PreviewInWorkspace {
  enter(principal: Principal | undefined): Promise<string>
  exit(): string
}

function createManifestPort(
  paths: BackOfficePaths,
  extensions: () => Promise<readonly InstalledExtension[]>,
  omit: readonly string[],
  site?: () => Promise<PackageManifest | undefined>,
  sides?: Readonly<Record<string, SectionSide>>,
): ManifestPort {
  return {
    list: async (visibility) => {
      const own = await site?.()
      return toResponseModels(
        collectManifests(paths, await extensions(), {
          omit,
          more: own ? [own] : [],
          ...(sides ? { sides } : {}),
        }).all,
        paths.cacheBustHash,
        visibility,
      )
    },
  }
}

function createLocalizationPort(
  db: Db | undefined,
  files?: SchemaFiles,
  onChange?: () => void,
): LocalizationPort {
  const repo = db ? new LanguageRepository(db) : undefined
  const fallback = [
    {
      isoCode: 'en-US',
      name: 'English (United States)',
      isDefault: true,
      isMandatory: true,
      fallbackIsoCode: null,
    },
  ]
  const port: LocalizationPort = {
    cultures: () => CULTURES,
    allLanguages: async () =>
      repo
        ? (await repo.all()).map((l) => ({
            isoCode: l.isoCode,
            name: l.cultureName,
            isDefault: l.isDefault,
            isMandatory: l.isMandatory,
            fallbackIsoCode: l.fallbackIsoCode,
          }))
        : fallback,
    async language(isoCode) {
      const found = repo ? await repo.byIso(isoCode) : undefined
      if (!found) return repo ? undefined : fallback.find((l) => l.isoCode === isoCode)
      return {
        isoCode: found.isoCode,
        name: found.cultureName,
        isDefault: found.isDefault,
        isMandatory: found.isMandatory,
        fallbackIsoCode: found.fallbackIsoCode,
      }
    },
    async saveLanguage(language) {
      if (!db) return
      if (files) await createSchemaFileWriter(db, files).assertNotHeld()
      const saved = await savedWhole(db, files, async (tx, on) => {
        await new LanguageRepository(tx).save({
          isoCode: language.isoCode,
          cultureName: language.name,
          isDefault: language.isDefault,
          isMandatory: language.isMandatory,
          fallbackIsoCode: language.fallbackIsoCode,
        })
        if (on) await createSchemaFileWriter(tx, on).writeLanguages()
        return { ok: true as const }
      })
      if (!saved.ok && saved.status === 409) return { refused: saved.reason }
      if (!saved.ok) throw new Error(saved.reason)
      onChange?.()
    },
    // `localizationIn` deletes one, from the site's files too.
    deleteLanguage: async () => 'not-found',
  }
  return db ? underSchemaLock(db, port, ['saveLanguage']) : port
}

/**
 * Story 392: in a workspace, the languages it holds; in Main, each write by someone
 * recorded as their change to `schema/languages.ts`.
 */
function localizationIn(
  db: Db | undefined,
  shared: LocalizationPort,
  schemaDir: string,
  remove: DeleteLanguage,
  /** Brings a workspace to Main's types and languages. */
  follow: (workspace: Workspace) => Promise<unknown>,
): LocalizationPort {
  if (!db) return shared
  const ts = join(schemaDir, 'languages.ts')
  const file = () => 'schema/languages.ts'
  const text = async () =>
    existsSync(ts) ? readFileSync(ts, 'utf8') : writeLanguagesFile(await shared.allLanguages())
  /** Story 789: the languages as they would be, before any is saved. */
  const held = async (languages: Awaited<ReturnType<typeof shared.allLanguages>>) => {
    if (!(await anythingScheduled(db))) return
    const now = existsSync(ts) ? readFileSync(ts, 'utf8') : null
    await filesInTheWay(db, [
      { path: file(), before: now, after: writeLanguagesFile(languages, now ?? undefined) },
    ])
  }
  const recorded: LocalizationPort = {
    ...shared,
    saveLanguage: (language, by) =>
      oneAtATime(db, async () => {
        const all = await shared.allLanguages()
        await held([
          ...all
            .filter((l) => !sameIso(l.isoCode, language.isoCode))
            .map((l) => (language.isDefault ? { ...l, isDefault: false } : l)),
          language,
        ])
        const before = by ? await text() : ''
        const refused = await shared.saveLanguage(language)
        if (refused) return refused
        if (!by) return
        await recordEdit(db, by, file(), before, await text())
        if (!all.some((l) => sameIso(l.isoCode, language.isoCode)))
          await recordLanguageAdded(db, by, language.isoCode, language.name)
      }),
    async deleteLanguage(isoCode, by) {
      const result = await remove(isoCode, { by })
      if (typeof result === 'string' || 'refused' in result) return result
      return 'in-use'
    },
  }
  return inWorkspaces(recorded, (w) =>
    underSchemaLock(
      db,
      workspaceLocalizationPort(db, shared, w.id, undefined, () => follow(w)),
      ['saveLanguage', 'deleteLanguage'],
    ),
  )
}

function createCurrentUserPort(
  config: CromboloConfig,
  db: Db | undefined,
  nodes: NodeLookup | undefined,
  involved?: (principal: Principal) => Promise<boolean>,
): CurrentUserPort {
  const languages = db ? new LanguageRepository(db) : undefined
  return {
    async get(principal: Principal) {
      // The verbs on every node a group sets explicitly, calculated as a check would
      const explicit = [...new Set(principal.groups.flatMap((g) => [...g.granular.keys()]))]
      const found = nodes && explicit.length > 0 ? await nodes.documents(explicit) : new Map()
      const permissions = explicit.flatMap((key) => {
        const node = found.get(key)
        return node
          ? [
              {
                $type: 'DocumentPermissionPresentationModel' as const,
                document: { id: key },
                verbs: [...permissionsForPath(principal.groups, node.chain)],
              },
            ]
          : []
      })
      const { document, media, element, blueprint } = principal.startNodes
      return {
        id: principal.id,
        userName: principal.userName,
        name: principal.name,
        email: principal.email,
        isAdmin: principal.isAdmin,
        languageIsoCode: principal.languageIsoCode ?? config.defaultUiLanguage,
        documentStartNodeIds: document.keys.map((id) => ({ id })),
        hasDocumentRootAccess: document.root,
        mediaStartNodeIds: media.keys.map((id) => ({ id })),
        hasMediaRootAccess: media.root,
        elementStartNodeIds: element.keys.map((id) => ({ id })),
        hasElementRootAccess: element.root,
        documentBlueprintStartNodeIds: (blueprint?.keys ?? []).map((id) => ({ id })),
        hasDocumentBlueprintRootAccess: blueprint?.root ?? false,
        avatarUrls: principal.avatarUrls,
        languages:
          principal.hasAccessToAllLanguages && languages
            ? (await languages.all()).map((l) => l.isoCode)
            : principal.languages,
        hasAccessToAllLanguages: principal.hasAccessToAllLanguages,
        hasAccessToInvariantForVariant: maySharedFields(principal.groups),
        hasAccessToSensitiveData: hasAccessToSensitiveData(principal.groups),
        fallbackPermissions: principal.permissions,
        permissions,
        allowedSections: shownSections(
          principal,
          db
            ? (await readSiteSearchesSettings(db, config)).effective.countSearches ||
                (await analyticsInUse(db, config.analytics))
            : true,
          (await involved?.(principal)) ?? false,
        ),
        userGroupIds: principal.groupKeys.map((id) => ({ id })),
      }
    },
  }
}

function createUserItemPort(db: Db): UserItemPort {
  const users = new UserRepository(db)
  return {
    async items(keys) {
      return (await users.byKeys(keys)).map((user) => ({
        key: user.key,
        name: user.name,
        avatarUrls: avatarUrls(user.avatar),
        kind: user.kind,
      }))
    },
  }
}

/**
 * Invitations and password resets through the e-mail port.
 *
 * Plain text on purpose: both messages are one sentence and a link, and an HTML
 * template for them would be a thing to maintain for no gain.
 *
 * A delivery failure throws. `sendLink` turns that into `false`, which is how
 * resending an invitation reports `CannotInvite` instead of claiming it went.
 */
const userLinkViaEmail =
  (port: EmailPort, siteName: string): UserLinkSender =>
  async ({ kind, to, link, message }) => {
    const invite = kind === 'invite'
    const result = await port.send({
      to: [{ email: to.email, name: to.name }],
      subject: invite ? `You have been invited to ${siteName}` : `Reset your ${siteName} password`,
      text: [
        `Hello ${to.name},`,
        '',
        invite
          ? `You have been invited to the ${siteName} backoffice.`
          : `Someone asked to reset the password for your ${siteName} account.`,
        ...(message ? ['', message] : []),
        '',
        invite ? 'Accept the invitation:' : 'Reset your password:',
        link,
        '',
        invite
          ? 'The link expires, so accept it soon.'
          : 'If this was not you, nothing has changed and you can ignore this message.',
      ].join('\n'),
    })
    if (!result.ok) {
      logger('users').error('Could not send the {kind} e-mail to {email}: {detail}', {
        kind,
        email: to.email,
        detail: result.error,
      })
      throw new Error(result.error)
    }
  }

/** Development's stand-in for e-mail: the link a person would have been sent, on the console. */
const logUserLink: UserLinkSender = async ({ kind, to, link }) => {
  logger('users').info(
    `${kind === 'invite' ? 'Invitation' : 'Password reset'} for {email}: {link}`,
    {
      email: to.email,
      link,
    },
  )
}

/**
 * How a user link is delivered, given the port that is available.
 *
 * The console keeps a developer's invitation flow working with nothing
 * configured — `resolveEmailPort` hands back the log port in development — and
 * reports as unavailable, so nobody mistakes it for delivery. In production with
 * no provider there is no sender, and the features that need one say so.
 */
export function resolveUserLinkSender(
  config: Pick<CromboloConfig, 'sendUserLink' | 'siteName' | 'development' | 'email'>,
  email: EmailPort | undefined,
): UserLinkSender | undefined {
  // An explicit sender wins, and `null` means nobody can be invited and no
  // password can be reset — the site saying so outranks a configured provider.
  if (config.sendUserLink !== undefined) return config.sendUserLink ?? undefined
  // `email: null` is off outright, console included: a site that says it has no
  // e-mail must behave that way in development too, or the difference between
  // environments is only discovered in production.
  if (config.email === null) return undefined
  if (email?.provider === 'none') return config.development ? logUserLink : undefined
  if (email?.provider === 'log') return logUserLink
  if (email) return userLinkViaEmail(email, config.siteName)
  return config.development ? logUserLink : undefined
}

export interface DepsOptions {
  /** Published pages a site route answers in place of, for the health check (story 211). */
  hiddenByRoutes?: () => Promise<Array<{ route: string; owner: string; page: string; url: string }>>
  /** The member groups the site's routes are limited to (story 850). */
  routeGroups?: () => readonly string[]
  /** Granted extensions that could not start, and why (story 311). */
  failedExtensions?: () => readonly { id: string; reason: string }[]
  /** Extensions whose `layout` setting names a layout the site no longer has (story 312). */
  lostLayouts?: () => readonly { id: string; layout: string }[]
  siteSettingsFindings?: () => Promise<
    Array<{ kind: 'second' | 'deep'; name: string; counted?: string }>
  >
  config: CromboloConfig
  paths: BackOfficePaths
  /** The site's installed npm extensions, which contribute their manifests. */
  extensions: ExtensionRegistry
  /** Those extensions with their back-office code built (story 320); `extensions.list()` when absent. */
  readyExtensions?: () => Promise<readonly InstalledExtension[]>
  /** The site's own sections (story 431), once their code is built. */
  siteManifest?: () => Promise<PackageManifest | undefined>
  /** Omitted only by tests that exercise the contract without a database. */
  db?: Db
  /** Where document operations announce what they did; nothing hears them when absent. */
  contentEvents?: EventSink
  /** Told when something was put in the event outbox, so it goes out now (story 171). */
  nudgeEvents?: () => void
  /** When the browser session a request came in ends; undefined for a token. */
  sessionEnds?: (request: Request) => Date | undefined
  /** The site's webhooks, shared with the delivery job and the event source. */
  webhooks?: WebhookService
  /** Required alongside `db` to serve documents, which invalidate the cache. */
  cache?: PublishedCache
  /** Where a page previews in the site's app (story 053); unset, Preview is Umbraco's own. */
  previewInApp?: PreviewPort['inApp']
  previewInWorkspace?: PreviewInWorkspace
  /** Exit preview: ends the visit's scratch store (story 726), answering the cookies that go. */
  endPreview?: (request: Request) => Promise<string[]>
  schema?: SchemaBoot
  /** Uploaded files; one is made on `config.mediaDir` when omitted. */
  mediaFiles?: MediaFileStore
  /** How oEmbed providers are reached; the global fetch unless a test supplies one. */
  fetch?: typeof fetch
  /**
   * The resolved e-mail port. Passed in by `createServer`, which resolves it
   * once, so a misconfigured provider warns on boot rather than on every call.
   */
  email?: EmailPort
  /**
   * A template was written or removed here. The server takes a new snapshot and
   * tells the other nodes to look; without it they keep the view they imported.
   */
  onViewsChange?: (alias: string) => void | Promise<void>
  /** Tries a change to the site's routes, and serves it once written (story 767). */
  routeTrial?: RouteTrial
  /** The same for a workspace's own, by its id (story 769). */
  workspaceRouteTrial?: (workspace: number) => RouteTrial
  /** Tries a change to the site's middleware, and runs it once written (story 770). */
  middlewareTrial?: RouteTrial
  /** The same for a workspace's own, by its id (story 771). */
  workspaceMiddlewareTrial?: (workspace: number) => RouteTrial
  /** Whether a page type has a template (story 498); the site's own files when not given. */
  hasTemplate?: (typeAlias: string) => boolean
  /** Items were queued for the search index; the indexer can start on them now. */
  onSearchQueued?: () => void
  /** Queues content notifications for changes made outside the router (story 045). */
  notifier?: ContentNotifier
  /** The node's document and media operations, when it has built them already. */
  operations?: NodeOperations
  /** Story 444: the live site, which holds this site's members, when `liveSite` is set (545). */
  membersSource?: MembersSource
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  handover?: () => WorkspaceHandover | undefined
  /** Story 854: whether a request in the Inbox is this person's to read. */
  involved?: (principal: Principal) => Promise<boolean>
}

function createTemporaryFilePort(files: MediaFileStore): TemporaryFilePort {
  return {
    async save(id, file) {
      if (!isUploadAllowed(file.name, DEFAULT_UPLOAD_SETTINGS))
        return { ok: false, reason: `Files of this type may not be uploaded: '${file.name}'.` }
      if (
        DEFAULT_UPLOAD_SETTINGS.maxFileSize !== null &&
        file.size > DEFAULT_UPLOAD_SETTINGS.maxFileSize
      )
        return { ok: false, reason: 'The file is larger than uploads may be.' }
      const saved = await files.saveTemporary(id, file)
      return { ok: true, file: saved }
    },
    get: (id) => files.temporary(id),
    read: (id) => files.readTemporary(id),
    remove: async (id) => files.deleteTemporary(id),
  }
}

export function createDeps(options: DepsOptions): ManagementApiDeps {
  // `createServer` resolves the port and passes it in; a test calling this
  // directly gets the same answer from the same config.
  const email = options.email ?? resolveEmailPort(options.config)
  // Asked each time: e-mail set up in Settings starts and stops without a restart (story 340).
  const sendUserLink = () => resolveUserLinkSender(options.config, email)
  /** A media type or a language is part of what media is shown as, so what is kept of both goes. */
  const everythingChanged = () => {
    options.cache?.invalidate()
    options.cache?.media?.clear()
  }
  const mediaFiles =
    options.mediaFiles ?? new MediaFileStore(options.config.mediaStore ?? options.config.mediaDir)
  const workspaceSchema =
    options.db && options.schema
      ? createWorkspaceSchema(options.db, options.config, options.schema)
      : undefined
  const deps: ManagementApiDeps = {
    server: createServerPort(options.config, () => Boolean(sendUserLink())),
    preview: createPreviewPort(
      options.config,
      options.previewInApp,
      options.previewInWorkspace,
      options.endPreview,
    ),
    // Without an app to preview in, Preview in app contributes no extension.
    manifests: createManifestPort(
      options.paths,
      options.readyExtensions ?? (async () => options.extensions.list()),
      [
        ...(options.previewInApp ? [] : [APP_PREVIEW_MANIFEST_ID]),
        // Story 566: with no shop named, nothing offers its pickers.
        ...(options.config.commerce ? [] : [COMMERCE_MANIFEST_ID]),
      ],
      options.siteManifest,
      // Story 545: with a live site named, its members are on the live side; 547: Approvals on both.
      options.config.liveSite ? LIVE_SITE_SECTIONS : undefined,
    ),
    localization: localizationIn(
      options.db,
      createLocalizationPort(
        options.db,
        options.db ? schemaFiles(options.config) : undefined,
        everythingChanged,
      ),
      options.config.schemaDir,
      options.db
        ? languageDeleter({
            db: options.db,
            config: options.config,
            media: mediaFiles,
            changed: everythingChanged,
          })
        : async () => 'not-found',
      async (w) => workspaceSchema?.follow({ id: w.id, key: w.key }),
    ),
    currentUser: createCurrentUserPort(
      options.config,
      options.db,
      options.db ? createNodeLookup(options.db) : undefined,
      options.involved,
    ),
  }
  deps.temporaryFiles = createTemporaryFilePort(mediaFiles)
  const operations =
    options.operations ??
    (options.db
      ? createNodeOperations({
          db: options.db,
          config: options.config,
          cache: options.cache,
          nodeState: options.schema?.nodeState,
          nodeId: options.schema?.nodeId,
          mediaFiles,
          email,
          notifier: options.notifier,
          contentEvents: options.contentEvents,
          webhooks: options.webhooks,
          nudgeEvents: options.nudgeEvents,
          backOfficeUrl: backOfficeUrl(options.config),
        })
      : undefined)
  const valueIntake =
    operations?.valueIntake ?? (options.db ? createFileIntake(options.db, mediaFiles) : undefined)
  deps.oembed = createOEmbedService(options.fetch)
  // The whole components tree, which is one root with folders rather than
  // Umbraco's split of ~/Views and ~/Views/Partials. The backoffice reaches it
  // through the partial-view file API because that one is path-addressed and
  // already understands folders; the template API is id-addressed and cannot
  // express a folder at all.
  const readOnly = contentFilesLocked(options.config)
  const puts = (prefix: string) =>
    options.db ? recordedPuts(options.db, options.config, prefix) : undefined
  // Story 377: with the header, a workspace's own copy, kept in its file list.
  // Story 381: Main's own, each direct write recorded as its author's change.
  const workspaceFiles = (
    shared: FileSystemPort,
    area: Omit<WorkspaceFileAreaOptions, 'readOnly' | 'main'>,
    /** What a workspace's copy is held to besides, as Main's is: its actions' names (story 722). */
    own?: (port: FileSystemPort, workspace: number) => FileSystemPort,
  ) =>
    options.db
      ? inWorkspaces(inTurnFilePort(options.db, shared), (w) =>
          (own ?? ((port: FileSystemPort) => port))(
            createWorkspaceFilePort(options.db as Db, w.id, { ...area, readOnly, main: shared }),
            w.id,
          ),
        )
      : shared
  // Stories 767, 770: a route or a middleware is loaded to be checked, so never where the code is locked.
  const triedRoutes = (port: FileSystemPort, workspace?: number) => {
    const trial =
      workspace === undefined ? options.routeTrial : options.workspaceRouteTrial?.(workspace)
    return trial && !readOnly ? routeFilePort(port, trial) : port
  }
  const triedMiddleware = (port: FileSystemPort, workspace?: number) => {
    const trial =
      workspace === undefined
        ? options.middlewareTrial
        : options.workspaceMiddlewareTrial?.(workspace)
    return trial && !readOnly ? routeFilePort(port, trial, MIDDLEWARE_DIR) : port
  }
  deps.components = workspaceFiles(
    withoutFolder(
      actionFilePort(
        actionFilePort(
          actionFilePort(
            compilingFilePort(
              triedMiddleware(
                triedRoutes(
                  formFilePort(
                    createComponentsPort(
                      options.config.componentsDir,
                      readOnly,
                      puts('components/'),
                    ),
                  ),
                ),
              ),
            ),
            options.config.componentsDir,
          ),
          options.config.componentsDir,
          ROUTES_DIR,
        ),
        options.config.componentsDir,
        MIDDLEWARE_DIR,
      ),
      `${WORKFLOWS_DIR}/`,
      workflowInMainDetail,
      'components/',
    ),
    {
      prefix: 'components/',
      extension: '.tsx',
      also: ['.ts'],
      rewrites: ['.cshtml'],
      compiles: true,
      mainOnly: { [`${WORKFLOWS_DIR}/`]: workflowInMainDetail },
    },
    (port, workspace) =>
      workspaceActionFilePort(
        workspaceActionFilePort(
          workspaceActionFilePort(
            compilingFilePort(
              triedMiddleware(triedRoutes(formFilePort(port), workspace), workspace),
            ),
          ),
          ROUTES_DIR,
        ),
        MIDDLEWARE_DIR,
      ),
  )
  deps.componentSnippets = COMPONENT_SNIPPETS
  deps.stylesheets = workspaceFiles(
    createFileSystemPort(options.config.stylesheetsDir, {
      extension: '.css',
      readOnly,
      put: puts('stylesheets/'),
    }),
    { prefix: 'stylesheets/', extension: '.css' },
  )
  deps.scripts = workspaceFiles(
    createFileSystemPort(options.config.scriptsDir, {
      extension: '.js',
      readOnly,
      put: puts('scripts/'),
    }),
    { prefix: 'scripts/', extension: '.js' },
  )
  if (options.db) {
    const dynamicRoots = new DynamicRootRepository(options.db)
    deps.dynamicRoots = { resolve: (query) => dynamicRoots.resolve(query) }
    deps.diagnostics = createDiagnosticsPort({
      config: options.config,
      db: options.db,
      media: mediaFiles.store,
      email,
      nodeState: options.schema?.nodeState,
      hiddenByRoutes: options.hiddenByRoutes,
      membersSource: options.membersSource,
      routeGroups: options.routeGroups,
      siteSettingsFindings: options.siteSettingsFindings,
      bundleProblems: () => options.extensions.bundles().problems,
      failedExtensions: options.failedExtensions,
      lostLayouts: options.lostLayouts,
    })
    const tags = new TagRepository(options.db)
    deps.tags = { list: (filter) => tags.all(filter) }
    deps.users = createUserItemPort(options.db)
    const store = new AuthStore(options.db)
    const userPorts = createUserPorts(options.db, {
      config: Object.defineProperty({ ...options.config }, 'sendUserLink', {
        get: sendUserLink,
        enumerable: true,
      }),
      mediaFiles,
      nodes: createNodeLookup(options.db),
      declaredGroups: () => declaredGroups(options.config),
      serviceAccountUses: () => serviceAccountUses(options.config),
      handover: options.handover,
      endSessions: async (userId) => {
        await store.endAllSessionsForUser(userId)
      },
      // Through the outbox, as a page's own changes are (story 171).
      onPagePermissionsChanged: async (principal, nodeKeys) => {
        const notifier = options.notifier
        const db = options.db
        if (!notifier || !db) return
        await db.transaction(async (tx) => {
          for (const key of nodeKeys) {
            const notification = await notifier.factsFor(
              tx,
              { actions: ['Umb.Document.Permissions'], key, keyKind: 'document' },
              { key: principal.id, name: principal.name },
            )
            if (notification)
              await new ContentEventRepository(tx).record({
                kind: 'permissionsChanged',
                entityType: 'Document',
                entityKey: key,
                facts: { v: 1, notification },
                actor: { kind: 'user', name: principal.name, userKey: principal.id },
              })
          }
        })
        options.nudgeEvents?.()
      },
    })
    // Story 032: the authenticator provider, offered only where secrets can be sealed.
    const twoFactor = new TwoFactorService(options.db, {
      secretKey: options.config.secretKey,
      issuer: options.config.siteName,
    })
    const configuration = userPorts.users.configuration
    const currentConfiguration = userPorts.users.currentConfiguration
    deps.userManagement = {
      ...userPorts.users,
      configuration: () => ({ ...configuration(), allowTwoFactor: twoFactor.available }),
      currentConfiguration: (request) => ({
        ...currentConfiguration(request),
        keepUserLoggedIn: options.config.keepUserLoggedIn,
        timeoutUtc: options.sessionEnds?.(request)?.toISOString() ?? null,
        allowTwoFactor: twoFactor.available,
      }),
      twoFactor: userTwoFactorPort(twoFactor),
    }
    deps.userGroups = userPorts.groups
    deps.userData = userPorts.userData
    // Story 390: with the header, a workspace's media.
    const mediaOptions = {
      nodeState: options.schema?.nodeState,
      nodeId: options.schema?.nodeId,
      valueIntake,
    }
    deps.media = inWorkspaces(createMediaPort(options.db, mediaOptions), (w) =>
      createMediaPort(options.db as Db, { ...mediaOptions, workspace: w.id }),
    )
    // Every media write, whoever starts it (story 165).
    deps.mediaOperations = operations
      ? inWorkspaces(operations.media, operations.mediaIn)
      : undefined
    // Story 392: with the header, a workspace's blueprints.
    const blueprintsIn = (workspace?: number) =>
      createBlueprintPort(options.db as Db, {
        nodeState: options.schema?.nodeState,
        valueIntake,
        workspace,
      })
    deps.blueprints = inWorkspaces(blueprintsIn(), (w) => blueprintsIn(w.id))
    // Story 376: a request in a workspace reads and writes its own copy of the types,
    // built from its copy of the files at its first schema save.
    const db = options.db
    const inWorkspace = (workspace: Workspace) => ({
      workspace: { id: workspace.id, key: workspace.key },
      beforeWrite: () =>
        workspaceSchema?.ensureBuilt({ id: workspace.id, key: workspace.key }) ?? Promise.resolve(),
    })
    // Story 498: a page type's template is the file of its name, written where the components are.
    const hasTemplate =
      options.hasTemplate ??
      ((alias: string) => templatesIn(options.config.componentsDir, 'type').has(alias))
    const templatesFor = (files: Pick<SchemaFiles, 'schemaDir' | 'componentsDir'>) =>
      createTypeTemplateFiles({
        schemaDir: files.schemaDir,
        componentsDir: files.componentsDir ?? options.config.componentsDir,
        components: deps.components as FileSystemPort,
        onChange: options.onViewsChange,
        readOnly: contentFilesLocked(options.config),
      })
    const typeTemplates = templatesFor(options.config)
    /** A page type's templates where the request is: a workspace's own files, or the site's. */
    const templatesHere = <T>(
      use: (files: TypeTemplateFiles, workspace?: WorkspaceScope) => Promise<T>,
    ): Promise<T> => {
      const workspace = currentWorkspace()
      return workspace
        ? inWorkspaceTypes(
            db,
            workspace,
            schemaFiles(options.config),
            options.config.siteDir,
            (own) => use(templatesFor(own), workspace),
            async () => {},
          )
        : use(typeTemplates)
    }
    const typePort = (kind: 'document' | 'media' | 'member', workspace?: Workspace) =>
      createContentTypePort(db, schemaFiles(options.config), {
        nodeState: options.schema?.nodeState,
        kind,
        onSaved: () => (kind === 'media' ? everythingChanged() : options.cache?.invalidate()),
        ...(kind === 'document'
          ? {
              templates: templatesHere,
              hasTemplate,
              onMoved: () => options.onViewsChange?.(CONTENT_TYPES_DIR),
            }
          : {}),
        ...(workspace ? inWorkspace(workspace) : {}),
      })
    deps.contentTypes = inWorkspaces(typePort('document'), (w) => typePort('document', w))
    deps.mediaTypes = inWorkspaces(typePort('media'), (w) => typePort('media', w))
    const memberTypePort = (workspace?: Workspace) => {
      const port = typePort('member', workspace)
      return options.membersSource ? offeringHeld(port, options.membersSource.client) : port
    }
    deps.memberTypes = inWorkspaces(memberTypePort(), memberTypePort)
    deps.dataTypes = inWorkspaces(createDataTypePort(db, schemaFiles(options.config)), (w) =>
      createDataTypePort(db, schemaFiles(options.config), inWorkspace(w)),
    )
    deps.templates = createTypeTemplatePort(options.db, typeTemplates, templatesHere)
    deps.logViewer = createLogViewerPort(options.db, options.config)
    deps.modelsBuilder = createModelsBuilderPort(options.config)
    const ownMembers = createMemberPort(options.db, {
      nodeState: options.schema?.nodeState,
      nodeId: options.schema?.nodeId,
      valueIntake,
      apiMemberUserNames: resolveDeliveryApiSettings(
        options.config.deliveryApi,
      ).memberAuthorization.clientCredentialsFlow.associatedMembers.map((m) => m.userName),
    })
    const elsewhere = options.membersSource
    if (elsewhere) {
      // Story 444: another site holds the members; this one keeps none.
      deps.memberGroups = createRemoteMemberGroupPort(elsewhere.client, {
        renames: rulesFollowRenames(options.db, () => options.cache?.invalidate()),
        onChange: () => elsewhere.forgetGroups(),
      })
      deps.members = createRemoteMemberPort(elsewhere.client, {
        validate: ownMembers.validate,
        types: memberTypesHere(options.db),
      })
    } else {
      deps.memberGroups = createMemberGroupPort(options.db, {
        onChange: () => options.cache?.invalidate(),
      })
      deps.members = managedMemberPort(
        options.db,
        ownMembers,
        options.config.members?.managedBy ?? [],
      )
    }
    deps.publicAccess = createPublicAccessPort(options.db, {
      nodeId: options.schema?.nodeId,
      workspace: () => currentWorkspace()?.id,
      onChange: () => options.cache?.invalidate(),
      ...(elsewhere ? { named: remoteNames(elsewhere) } : {}),
    })
    const elementOptions = {
      nodeState: options.schema?.nodeState,
      nodeId: options.schema?.nodeId,
      valueIntake,
    }
    deps.elements = inWorkspaces(
      createElementPort(options.db, {
        ...elementOptions,
        onChange: () => options.cache?.invalidate(),
      }),
      (w) => createElementPort(options.db as Db, { ...elementOptions, workspace: w.id }),
    )
    // Every Library write, whoever starts it (story 361).
    deps.elementOperations = operations
      ? inWorkspaces(operations.elements, operations.elementsIn)
      : undefined
    deps.references = createReferencePort(options.db)
    deps.relations = createRelationPort(options.db)
    const webhooks =
      options.webhooks ??
      createWebhookService({
        db: options.db,
        secretKey: options.config.secretKey,
        bundles: options.config.bundles,
      })
    deps.webhooks = createWebhookPort(webhooks)
    // Story 568: a shop's events are offered only where a shop is named.
    if (!options.config.commerce)
      deps.webhooks.events = () =>
        WEBHOOK_EVENTS.filter((event) => !COMMERCE_EVENT_ALIASES.has(event.alias))
    const config = options.config
    deps.redirects = createRedirectPort(options.db, options.cache, {
      isTracking: config.trackRedirects,
      onChange: () => options.cache?.invalidate(),
      nodeId: options.schema?.nodeId,
      locked: () => {
        if (!contentLocked(config)) return undefined
        const at = config.contentEditedAt?.trim()
        return {
          title: CONTENT_LOCKED.title,
          detail: at ? editedAtDetail(at) : CONTENT_LOCKED.detail,
        }
      },
    })
    deps.packages = createPackagePort(options.db, {
      siteName: options.config.siteName,
      nodeId: options.config.nodeId,
      marketplaceUrl: options.config.marketplaceUrl,
      secretKey: options.config.secretKey,
      componentFiles: createTemplateFileStore(
        options.config.componentsDir,
        options.onViewsChange,
        contentFilesLocked(options.config),
      ),
      componentsDir: options.config.componentsDir,
      mediaStore: mediaFiles.store,
      components: deps.components,
      stylesheets: deps.stylesheets,
      scripts: deps.scripts,
      schemaDir: options.config.schemaDir,
    })
    deps.auditHistory = createAuditHistory(options.db, options.config.auditRetentionDays)
    if (options.cache) {
      const cache = options.cache
      deps.templateQuery = createTemplateQueryPort({
        cache,
        types: new ContentTypeRepository(options.db),
      })
      deps.searchIndex = createSearchIndexPort(options.db, options.onSearchQueued)
      deps.publishedCache = {
        reload: () => {
          cache.invalidate()
          cache.media?.clear()
        },
        rebuild: async () => {
          cache.invalidate()
          cache.media?.clear()
          await cache.fresh()
        },
        isRebuilding: () => false,
      }
    }
    // Story 392: in a workspace, the dictionary it holds.
    deps.dictionary = inWorkspaces(
      recordingDictionaryPort(
        options.db as Db,
        createDictionaryPort(options.db, mediaFiles, {
          onChange: () => {
            options.cache?.invalidate()
            options.nudgeEvents?.()
          },
          nodeId: options.schema?.nodeId,
          finished: (tx, change, at) => announceFinished(tx, change, webhooks, at),
        }),
        async (by, before, after, tx) => {
          await recordEdit(tx ?? (options.db as Db), by, WORKSPACE_DICTIONARY, before, after)
        },
        {
          tx: (tx) => createDictionaryPort(tx, mediaFiles, { nodeId: options.schema?.nodeId }),
          changed: () => options.cache?.invalidate(),
        },
      ),
      (w) =>
        underSchemaLock(options.db as Db, workspaceDictionaryPort(options.db as Db, w.id), [
          'create',
          'update',
          'move',
          'delete',
        ]),
    )
    if (operations && options.cache) {
      const cache = options.cache
      const db = options.db
      const documentOptions = {
        nodeState: options.schema?.nodeState,
        nodeId: options.schema?.nodeId,
        valueIntake,
      }
      // Story 375: a request in a workspace reads and writes the workspace's pages.
      const pageTemplates = {
        hasTemplate:
          options.hasTemplate ??
          ((alias: string) => templatesIn(options.config.componentsDir, 'type').has(alias)),
      }
      deps.documents = inWorkspaces(
        {
          ...createDocumentPort(db, cache, documentOptions, () => emailReady(email)),
          ...pageTemplates,
        },
        (workspace) => ({
          ...createDocumentPort(db, cache, { ...documentOptions, workspace: workspace.id }, () =>
            emailReady(email),
          ),
          ...pageTemplates,
        }),
      )
    }
    if (deps.documents && operations) {
      deps.approvals = operations.approvals
      deps.documentOperations = inWorkspaces(operations.documents, operations.documentsIn)
    }
  }
  return deps
}

/** Story 444: a rule's names, as the site that holds the members knows them. */
function remoteNames(source: MembersSource) {
  return {
    async groups(names: readonly string[]) {
      const byName = new Map((await source.groups()).map((g) => [g.name, g]))
      return names.flatMap((name) => {
        const group = byName.get(name)
        return group ? [{ id: group.key, name: group.name, flags: [] }] : []
      })
    },
    async members(usernames: readonly string[]) {
      const keys: string[] = []
      for (const username of usernames) {
        const member = await source.members.byUsername(username)
        if (member) keys.push(member.id)
      }
      return source.members.items(keys)
    },
    groupNames: (fresh?: boolean) => groupNamesAt(source, fresh),
    login: async (username: string) => (await source.members.byUsername(username))?.username,
  }
}

/** The user operations' view of two-factor sign-in: the one authenticator provider. */
function userTwoFactorPort(service: TwoFactorService): UserTwoFactorPort {
  const provider = USER_TWO_FACTOR_PROVIDER
  return {
    providerName: provider,
    async list(userKey) {
      return [
        {
          providerName: provider,
          isEnabledOnUser: (await service.providers(userKey)).includes(provider),
        },
      ]
    },
    setup(account) {
      const setup = service.setup(account)
      return setup.ok
        ? {
            ok: true,
            secret: setup.value.secret,
            qrCodeSetupImageUrl: setup.value.qrCodeSetupImageUrl,
          }
        : { ok: false, message: setup.message }
    },
    async enable(userKey, code, secret) {
      const enabled = await service.enable(userKey, provider, secret, code)
      return enabled.ok
        ? { ok: true, recoveryCodes: enabled.value.recoveryCodes }
        : {
            ok: false,
            message: enabled.message,
            alreadyEnabled: enabled.reason === 'alreadyEnabled',
          }
    },
    async disable(userKey, code) {
      const disabled = await service.disable(userKey, provider, code)
      return disabled.ok ? { ok: true } : { ok: false, message: disabled.message }
    },
    reset: (userKey) => service.reset(userKey, provider),
  }
}

export { schemaFiles } from './adapters/schema-files.ts'
export { backOfficeUrl, documentEditUrl } from './back-office-url.ts'

/**
 * The user groups `schema/user-groups/` declares (story 228), read when a group
 * is saved, and written back where the schema files are writable.
 */
function declaredGroups(
  config: Pick<CromboloConfig, 'nodeId' | 'schemaDir' | 'schemaWritable' | 'componentsDir'>,
): DeclaredGroups {
  const dir = join(config.schemaDir, 'user-groups')
  const groups = new Map<string, SchemaUserGroup>()
  const fileOf = new Map<string, string>()
  const loaded = existsSync(dir)
    ? loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
    : undefined
  for (const group of loaded?.set.userGroups ?? []) {
    const file = loaded?.files.get(`user-group:${group.alias}`)
    if (!file) continue
    groups.set(group.alias.toLowerCase(), group)
    fileOf.set(group.alias.toLowerCase(), file)
  }
  return {
    groups,
    writable: mayWriteDefinitions(config),
    write(group) {
      mkdirSync(dir, { recursive: true })
      // Back into the file it came from, whatever that file is called.
      const file = fileOf.get(group.alias.toLowerCase()) ?? join(dir, `${group.alias}.ts`)
      writeFileSync(
        file,
        setupText(
          file,
          existsSync(file) ? readFileSync(file, 'utf8') : undefined,
          { kind: 'userGroup', group },
          { schemaDir: config.schemaDir },
        ),
      )
    },
  }
}

/**
 * Whether someone finds the Inbox (story 854): an administrator, whoever may read form entries
 * (story 542) or has Site, whose mentions land there (story 583), or is involved in a request.
 */
export const seesInbox = (principal: Principal, involved: boolean): boolean =>
  principal.isAdmin ||
  principal.permissions.includes(FormPermissions.EntriesRead) ||
  hasSection(principal, 'site') ||
  involved

/**
 * The sections the back office shows: those held, the Inbox for whoever `seesInbox`, the
 * Components menu for whoever has Code (story 854) and everyone's own profile (story 870), none
 * a grant of its own. Insights is
 * left out where it has nothing to list: no searches counted (story 603) and no analytics tool
 * set up (story 602).
 */
export function shownSections(principal: Principal, insights = true, involved = false): string[] {
  const sections = principal.allowedSections.filter(
    (section) => insights || sectionKey(section) !== 'insights',
  )
  if (hasSection(principal, 'code')) sections.push(COMPONENTS_SECTION)
  if (seesInbox(principal, involved)) sections.push(INBOX_SECTION)
  sections.push(PROFILE_SECTION)
  return sections
}
