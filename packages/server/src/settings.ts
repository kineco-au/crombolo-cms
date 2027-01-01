/**
 * Every environment variable crombolo reads, declared once. `loadConfig` reads
 * through `setting`, and the configuration reference is generated from the list.
 */

export type SettingKind = 'string' | 'number' | 'boolean' | 'list' | 'enum'

/** What a number setting takes; `any` is any number, as its reader has always taken it. */
export type NumberTaken = 'any' | 'above-0' | 'from-0' | 'whole-from-0' | 'whole-from-1' | '0-to-1'

/** Each as a reader is told it, after "a". */
export const NUMBER_SAYS: Record<NumberTaken, string> = {
  any: 'number',
  'above-0': 'number above 0',
  'from-0': 'number, 0 or more',
  'whole-from-0': 'whole number, 0 or more',
  'whole-from-1': 'whole number, at least 1',
  '0-to-1': 'number from 0 to 1',
}

export interface Setting {
  env: string
  kind: SettingKind
  /** As a reader would see it; omitted when there is none. */
  default?: string
  /** What a number may be; any number when unset. */
  takes?: NumberTaken
  /** Where `crombolo.config.ts` holds the number, unless its own check there says more. */
  config?: string
  /** The accepted values, for an enum. */
  values?: readonly string[]
  section: string
  /** One or two plain sentences for a site owner. */
  description: string
  /** Never echoed. */
  secret?: boolean
  /** Who reads it; the server when unset. */
  appliesTo?: 'server' | 'cli' | 'both'
}

const SECTIONS = [
  'Server',
  'Database',
  'Sign-in and secrets',
  'Back office and bundles',
  'Schema',
  'Components',
  'Media',
  'E-mail',
  'Members',
  'Forms',
  'Live site',
  'Public site',
  'Remote',
  'Logging',
  'Memory',
  'Telemetry',
  'Command line',
  'AWS credentials',
] as const

/** Section headings, in display order. */
export const SETTING_SECTIONS: readonly string[] = SECTIONS

type Section = (typeof SECTIONS)[number]

const DECLARED = [
  // Server
  {
    env: 'NODE_ENV',
    kind: 'string',
    section: 'Server',
    description:
      '`production` turns off the development conveniences: generated admin passwords, writable schema files, e-mail to the console and relaxed upgrade checks.',
  },
  {
    env: 'PORT',
    kind: 'number',
    config: 'port',
    default: '8080',
    section: 'Server',
    description: 'The HTTP port. The application URL defaults to localhost on this port.',
  },
  {
    env: 'CROMBOLO_SITE_NAME',
    kind: 'string',
    default: 'Crombolo',
    section: 'Server',
    description: "The site's name, shown in the back office and used when a page is shared.",
  },
  {
    env: 'CROMBOLO_APPLICATION_URL',
    kind: 'string',
    default: 'http://localhost:<port>',
    section: 'Server',
    description: "The site's public address, which invitation and password-reset links point at.",
  },
  {
    env: 'CROMBOLO_ROLE',
    kind: 'enum',
    values: ['all', 'api', 'web', 'worker'],
    default: 'all',
    section: 'Server',
    description:
      'What this process serves: everything, the back office and its API, the public site alone, or only the background jobs. Splitting needs Postgres; a misspelt role stops the server.',
  },
  {
    env: 'CROMBOLO_SITE_ACCESS',
    kind: 'enum',
    values: ['public', 'users'],
    default: 'public',
    section: 'Server',
    description:
      'Who may see the site: anyone, or only people signed in to its back office, on every node. The site and its back office must be on one host.',
  },
  {
    env: 'CROMBOLO_JOBS',
    kind: 'enum',
    values: ['on', 'off'],
    default: 'on',
    section: 'Server',
    description:
      'Whether an all or api node runs the background jobs. Off leaves them to a worker; the node still queues them.',
  },
  {
    env: 'CROMBOLO_NODE_ID',
    kind: 'string',
    default: 'host:pid',
    section: 'Server',
    description:
      "This node's name, stamped on schema syncs, content changes and the upgrade history.",
  },
  {
    env: 'CROMBOLO_MAX_REQUEST_BODY_MB',
    kind: 'number',
    config: 'maxRequestBodyBytes',
    default: '32',
    section: 'Server',
    description: 'The largest request body the server reads, media uploads included.',
  },
  {
    env: 'CROMBOLO_INSECURE_COOKIES',
    kind: 'boolean',
    default: 'false',
    section: 'Server',
    description:
      'Drops the secure cookie requirements, for a plain-http host that is not localhost.',
  },

  // Database
  {
    env: 'CROMBOLO_DB',
    kind: 'enum',
    values: ['sqlite', 'postgres'],
    default: 'sqlite',
    section: 'Database',
    description: 'Which database engine the site runs on.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_SQLITE_FILE',
    kind: 'string',
    default: 'crombolo.sqlite',
    section: 'Database',
    description: 'The SQLite file, relative to the site, or `:memory:`.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_POSTGRES_URL',
    kind: 'string',
    section: 'Database',
    description: 'The Postgres connection string. Required when the database is Postgres.',
    secret: true,
    appliesTo: 'both',
  },
  {
    env: 'DATABASE_URL',
    kind: 'string',
    section: 'Database',
    description: 'Used as the Postgres connection string when `CROMBOLO_POSTGRES_URL` is unset.',
    secret: true,
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_LOCK_TIMEOUT_SECONDS',
    kind: 'number',
    takes: 'above-0',
    default: '15',
    section: 'Database',
    description:
      'How long a content write waits for another, or a request for a database connection, before it gives up and answers 503.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_PG_DUMP',
    kind: 'string',
    section: 'Database',
    description:
      'A shell command that backs up Postgres before a repair, an upgrade, an import or a purge, in place of the backup written to the backups folder. It is given `CROMBOLO_BACKUP_STAMP` and `CROMBOLO_BACKUP_REASON`.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_BACKUPS_DIR',
    kind: 'string',
    default: 'backups',
    section: 'Database',
    description:
      'Where `crombolo backup`, and the backup taken before an upgrade, an import or a purge, are written; the newest ten are kept.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_UPGRADE_POLICY',
    kind: 'enum',
    values: ['strict', 'pending-allowed'],
    default: 'strict in production, else pending-allowed',
    section: 'Database',
    description: 'Whether findings that need a person stop an upgrade.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_VERSION_CLEANUP',
    kind: 'boolean',
    default: 'false',
    section: 'Database',
    description: 'Runs the hourly clean-up of old content versions.',
  },
  {
    env: 'CROMBOLO_VERSION_CLEANUP_KEEP_ALL_DAYS',
    kind: 'number',
    config: 'versionCleanup.keepAllVersionsNewerThanDays',
    default: '7',
    section: 'Database',
    description:
      "The clean-up keeps every version newer than this many days. A content type's own policy wins.",
  },
  {
    env: 'CROMBOLO_VERSION_CLEANUP_KEEP_LATEST_DAYS',
    kind: 'number',
    config: 'versionCleanup.keepLatestVersionPerDayForDays',
    default: '90',
    section: 'Database',
    description: "After that, it keeps each day's latest version for this many days.",
  },
  {
    env: 'CROMBOLO_AUDIT_RETENTION_DAYS',
    kind: 'number',
    takes: 'whole-from-0',
    config: 'auditRetentionDays',
    default: '365',
    section: 'Database',
    description: 'How many days the audit log keeps an entry. `0` keeps them all.',
  },
  {
    env: 'CROMBOLO_COUNT_SEARCHES',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description:
      'Counts what visitors search the site for, listed in the back office under Insights. Nothing is kept of who searched. Settings, under Search, can change it.',
  },
  {
    env: 'CROMBOLO_KEEP_SEARCHES_MONTHS',
    kind: 'number',
    takes: 'whole-from-0',
    default: '12',
    section: 'Public site',
    description:
      'How many months the counts of what visitors search for are kept. `0` keeps them all. Settings, under Search, can change it.',
  },
  {
    env: 'CROMBOLO_EXTENSION_ACTIVITY_DAYS',
    kind: 'number',
    takes: 'whole-from-0',
    config: 'extensionActivityDays',
    default: '14',
    section: 'Database',
    description:
      'How many days what each extension did is kept for its Activity view in Settings, under Extensions. `0` keeps nothing.',
  },
  {
    env: 'CROMBOLO_DELETED_MEDIA_DAYS',
    kind: 'number',
    takes: 'whole-from-0',
    config: 'deletedMediaDays',
    default: '30',
    section: 'Database',
    description:
      'How many days the files of media deleted for good are kept, so that undoing the deletion brings them back. Nobody is served them meanwhile. `0` deletes them at once.',
  },
  {
    env: 'CROMBOLO_RECYCLE_BIN_DAYS',
    kind: 'number',
    takes: 'whole-from-0',
    config: 'recycleBinDays',
    default: '30',
    section: 'Database',
    description:
      'How many days something stays in the recycle bin before it goes by itself, counted from its deletion, or from the upgrade to 0.118.0 or the day this was turned on where that is later. The change that deleted it can still be undone. `0` keeps it until somebody deletes it.',
  },
  {
    env: 'CROMBOLO_EVENT_RETENTION_DAYS',
    kind: 'number',
    takes: 'whole-from-0',
    config: 'eventRetentionDays',
    default: '30',
    section: 'Database',
    description:
      'How many days delivered webhooks, their log, and sent change events are kept. Failed ones stay until retried. `0` keeps them all.',
  },

  // Sign-in and secrets
  {
    env: 'CROMBOLO_ALLOW_PRIVATE_ADDRESSES',
    kind: 'boolean',
    section: 'Sign-in and secrets',
    description:
      "Lets webhooks and an identity provider's test reach loopback, private and link-local addresses, for an intranet. On in development, off otherwise.",
  },
  {
    env: 'CROMBOLO_ADMIN_LOGIN',
    kind: 'string',
    default: 'admin@crombolo.local',
    section: 'Sign-in and secrets',
    description: 'The login of the first administrator.',
  },
  {
    env: 'CROMBOLO_ADMIN_PASSWORD',
    kind: 'string',
    default: 'generated in development',
    section: 'Sign-in and secrets',
    description:
      "The first administrator's password, used only when the database is created. Unset in production, the site is set up in the browser.",
    secret: true,
  },
  {
    env: 'CROMBOLO_SETUP_CODE',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      'Guards "Set up your new site" in production: 16 or more characters, chosen by you. Remove it once the site is set up.',
    secret: true,
  },
  {
    env: 'CROMBOLO_API_CLIENT_ID',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      'An API client an unattended install creates in the administrators group; it starts `crombolo-back-office-`. With it, no password administrator is created unless `CROMBOLO_ADMIN_PASSWORD` is set.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_API_CLIENT_SECRET',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      "That client's secret, set together with the id. It is used once, when the client is created.",
    secret: true,
  },
  {
    env: 'CROMBOLO_LOCAL_ADMIN',
    kind: 'boolean',
    default: 'false',
    section: 'Sign-in and secrets',
    description:
      'Creates the password administrator even when an API client is set. Honoured only on localhost.',
  },
  {
    env: 'CROMBOLO_LOCKED_IDENTITY_PROVIDERS',
    kind: 'list',
    section: 'Sign-in and secrets',
    description:
      "Identity providers nobody can change in the back office, by id, separated by commas, or `all`: they sign in by the site's configuration alone. A provider declared `locked: true` is locked too.",
  },
  {
    env: 'CROMBOLO_REMOTE_EXCHANGE_PROVIDERS',
    kind: 'list',
    section: 'Sign-in and secrets',
    description:
      "Back-office identity providers, by id, separated by commas, whose tokens the remote exchanges for a sign-in as the person they name, besides those the site's configuration opts in.",
  },
  {
    env: 'CROMBOLO_SECRET_KEY',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      "Seals secrets kept in the database, such as a webhook's typed-in headers and two-factor keys; 32 or more characters. Features that need it are not offered without it.",
    secret: true,
  },
  {
    env: 'CROMBOLO_USERNAME_IS_EMAIL',
    kind: 'boolean',
    default: 'true',
    section: 'Sign-in and secrets',
    description: "A back office user's login is their e-mail address.",
  },
  {
    env: 'CROMBOLO_USERS_MANAGED_BY',
    kind: 'list',
    section: 'Sign-in and secrets',
    description:
      'The API clients a directory outside the site signs in as. Set, only they add, change, disable or remove back office users or change whom a group holds; each person keeps their own language, avatar, password and two-factor.',
  },
  {
    env: 'CROMBOLO_USERS_MANAGED_AT',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      "The directory's address for one user, with `{email}`, `{key}` or `{userName}` filled in: the Users section links each person there.",
  },
  {
    env: 'CROMBOLO_MEMBERS_MANAGED_BY',
    kind: 'list',
    section: 'Sign-in and secrets',
    description:
      'The API clients a directory outside the site provisions members as. A member one of them creates is changed only by it: their name, e-mail, username, approval, groups, properties and removal. Their password and two-factor stay theirs.',
  },
  {
    env: 'CROMBOLO_GROUPS_MANAGED_BY',
    kind: 'list',
    section: 'Sign-in and secrets',
    description:
      'The API clients that define the user groups, outside the site. Set, only they create, change or remove a group: its name, sections, levels, start nodes, languages and per-item permissions.',
  },
  {
    env: 'CROMBOLO_GROUPS_MANAGED_AT',
    kind: 'string',
    section: 'Sign-in and secrets',
    description:
      'Where one group is defined, with `{alias}` or `{key}` filled in: the User Groups section links each group there.',
  },

  // Back office and bundles
  {
    env: 'CROMBOLO_BACKOFFICE_PATH',
    kind: 'string',
    default: '/crombolo',
    section: 'Back office and bundles',
    description: 'Where the back office is served.',
  },
  {
    env: 'CROMBOLO_CSS_DIR',
    kind: 'string',
    default: 'css',
    section: 'Back office and bundles',
    description: 'The stylesheets the Settings section edits, served at `/css/`.',
  },
  {
    env: 'CROMBOLO_SCRIPTS_DIR',
    kind: 'string',
    default: 'scripts',
    section: 'Back office and bundles',
    description: 'The scripts the Settings section edits, served at `/scripts/`.',
  },
  {
    env: 'CROMBOLO_PUBLIC_DIR',
    kind: 'string',
    default: 'public',
    section: 'Back office and bundles',
    description: "The site's own files, served at the root of the site at the same paths.",
  },
  {
    env: 'CROMBOLO_APPLY_BUNDLE_CONTENT',
    kind: 'boolean',
    default: 'true',
    section: 'Back office and bundles',
    description:
      'Installing a bundle from the Marketplace also applies the schema, components and content it carries.',
  },
  {
    env: 'CROMBOLO_RUNTIME_INSTALLS',
    kind: 'boolean',
    default: 'true, false with a schema store',
    section: 'Back office and bundles',
    description:
      'The Packages section installs and removes packages on the running site. Off, they are added to `package.json` and deployed.',
  },
  {
    env: 'CROMBOLO_DENO',
    kind: 'string',
    default: 'the binary the `deno` package installed',
    section: 'Back office and bundles',
    description:
      'The Deno binary installed extensions run under, each in a process of its own. Set it where Deno publishes no build, such as Alpine.',
  },
  {
    env: 'CROMBOLO_BUNDLE_SIGNATURES',
    kind: 'enum',
    values: ['optional', 'required'],
    default: 'optional',
    section: 'Back office and bundles',
    description:
      'Whether this site installs only extensions signed in GitHub Actions with `crombolo bundle sign`. A signature that does not check out is refused either way. Site bundles have their own rule: in production, only from a signer on Settings → Trusted signers.',
  },
  {
    env: 'CROMBOLO_BUNDLE_SOURCES',
    kind: 'list',
    section: 'Back office and bundles',
    description:
      'Where a signed bundle has to come from, separated by commas: `org/*`, `org/repo`, or `org/repo@v*` for its tags. Empty takes signed extensions from anywhere. Each is also a trusted CI build for site bundles, locked on Settings → Trusted signers.',
  },
  {
    env: 'CROMBOLO_INSTALLS_ELSEWHERE_MESSAGE',
    kind: 'string',
    section: 'Back office and bundles',
    description:
      'With runtime installs off, what the Marketplace says about where bundles are added, in place of "add it to package.json and deploy". For a host that installs them itself.',
  },
  {
    env: 'CROMBOLO_INSTALLS_ELSEWHERE_URL',
    kind: 'string',
    section: 'Back office and bundles',
    description: 'A link shown with that message: the host’s own place for installing bundles.',
  },
  {
    env: 'CROMBOLO_MARKETPLACE_URL',
    kind: 'string',
    default: 'https://www.npmjs.com/search?q=keywords%3Acrombolo-extension',
    section: 'Back office and bundles',
    description: 'Where the Marketplace sends someone browsing for bundles.',
  },
  {
    env: 'CROMBOLO_PACKAGE_KEYWORD',
    kind: 'string',
    default: 'crombolo-extension',
    section: 'Back office and bundles',
    description: 'The npm keyword a bundle publishes under to be found by the Marketplace.',
  },
  {
    env: 'CROMBOLO_NPM_REGISTRY',
    kind: 'string',
    default: 'https://registry.npmjs.org',
    section: 'Back office and bundles',
    description: 'The registry the Marketplace searches, such as a mirror.',
  },

  // Schema
  {
    env: 'CROMBOLO_SCHEMA_DIR',
    kind: 'string',
    default: 'schema',
    section: 'Schema',
    description: 'Where the schema files live. Nothing is synced when the folder is absent.',
  },
  {
    env: 'CROMBOLO_SCHEMA_REVISION',
    kind: 'string',
    default: '0',
    section: 'Schema',
    description: 'Set by a deploy, to order deploys of the same schema version.',
  },
  {
    env: 'CROMBOLO_SCHEMA_CACHE_DIR',
    kind: 'string',
    default: '<temp>/crombolo-schema',
    section: 'Schema',
    description: 'Where a schema kept in cloud storage is copied to when the server starts.',
  },
  {
    env: 'CROMBOLO_SCHEMA_WRITABLE',
    kind: 'boolean',
    default: 'true unless production or with a schema store',
    section: 'Schema',
    description: 'Whether the back office may change the schema files.',
  },
  {
    env: 'CROMBOLO_CODE',
    kind: 'enum',
    values: ['editable', 'locked'],
    default: 'editable',
    section: 'Schema',
    description:
      'Locked, the back office cannot change templates, stylesheets and scripts, for a site whose files come from its repository.',
  },
  {
    env: 'CROMBOLO_ENVIRONMENT',
    kind: 'string',
    default: 'local in development, otherwise production',
    section: 'Schema',
    description:
      'Which copy of the site this is. A property that varies by environment shows this environment’s own value where it has one, and the shared value otherwise.',
  },
  {
    env: 'CROMBOLO_ENVIRONMENT_VALUES_READONLY',
    kind: 'boolean',
    default: 'false',
    section: 'Schema',
    description:
      'Whether values set for one environment can only arrive here by a change, rather than being set in this copy of the site.',
  },
  {
    env: 'CROMBOLO_CONTENT',
    kind: 'enum',
    values: ['editable', 'locked'],
    default: 'editable',
    section: 'Schema',
    description:
      'Locked, its content cannot be changed here: it arrives only by a change applied from the site where it is made. Members, form entries and what visitors send are written as before. See "What a locked site takes".',
  },
  {
    env: 'CROMBOLO_CONTENT_EDITED_AT',
    kind: 'string',
    default: '',
    section: 'Schema',
    description:
      "Where a locked site's content is edited: the address of the other site's back office, which an item opened here links to and every refusal of a write names.",
  },
  {
    env: 'CROMBOLO_CONTENT_CLIENT_ID',
    kind: 'string',
    section: 'Schema',
    description:
      'On a locked site, the client id of the service account at `CROMBOLO_CONTENT_EDITED_AT` it signs in as to read the extensions installed there.',
  },
  {
    env: 'CROMBOLO_CONTENT_CLIENT_SECRET',
    kind: 'string',
    section: 'Schema',
    description: "That service account's secret.",
    secret: true,
  },
  {
    env: 'CROMBOLO_PURGE_AFTER_DAYS',
    kind: 'number',
    takes: 'from-0',
    config: 'purgeAfterDays',
    default: '0',
    section: 'Schema',
    description:
      'The fewest days between removing a property from a type and deleting its values for good. A purge sooner than that is refused.',
  },
  {
    env: 'CROMBOLO_WORKSPACES_HOST',
    kind: 'string',
    section: 'Schema',
    description:
      'Where a workspace is looked at before it is published: a host with `{workspace}` in it, such as `{workspace}.preview.example.com`, and `{host}` for one of the site’s own hosts. Unset, a workspace is opened in a browser on the site’s own address.',
  },
  {
    env: 'CROMBOLO_LINK_MAX_DAYS',
    kind: 'number',
    takes: 'from-0',
    default: '0',
    section: 'Schema',
    description:
      'The longest a link made for someone to look at a workspace or at Main may last, in days. 0 makes no such links.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_LINK_MAX_DAYS',
    kind: 'number',
    takes: 'from-0',
    section: 'Schema',
    description:
      'Replaced by CROMBOLO_LINK_MAX_DAYS, and read for this release only where that is unset, with a warning at start-up.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_SITES',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceSites',
    default: '3',
    section: 'Schema',
    description: 'How many workspaces one server keeps ready to be looked at at once.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_SITE_IDLE_MINUTES',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceSiteIdleMinutes',
    default: '15',
    section: 'Schema',
    description: 'How long a workspace is kept ready after the last time it was looked at.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_PROCESSES',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceProcesses',
    default: '10',
    section: 'Schema',
    description:
      'How many workspaces with changed templates one server shows at once, each kept apart from the site. Past it, the one least recently looked at is stopped, and started again when next asked for. Where the memory limit is known, the default is as many as half of it has room for at 192 MB each: 1 on 512 MB.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_PROCESS_IDLE_MINUTES',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceProcessIdleMinutes',
    default: '30',
    section: 'Schema',
    description:
      'How long a workspace with changed templates is kept running after the last time it was looked at.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_PROCESS_MEMORY_MB',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceProcessMemoryMb',
    default: '1024',
    section: 'Schema',
    description:
      'How much memory a workspace with changed templates may use before it is stopped, to start again when next asked for. Where the memory limit is known, the default is its share of half of it.',
  },
  {
    env: 'CROMBOLO_WORKSPACE_RENDER_SECONDS',
    kind: 'number',
    takes: 'above-0',
    config: 'workspaceRenderSeconds',
    default: '30',
    section: 'Schema',
    description:
      'How long a page of a workspace with changed templates may take to show before it is stopped and the page answers with an error.',
  },
  {
    env: 'CROMBOLO_PUBLISH_WITHOUT_APPROVAL',
    kind: 'boolean',
    default: 'true',
    section: 'Schema',
    appliesTo: 'both',
    description:
      'Whether an administrator may publish without approval, typing a reason, past the workflows covering a change: on a workspace waiting for approval, on a page in Main and from the command line. The approvers passed over are told.',
  },
  {
    env: 'CROMBOLO_MAIN_WORKSPACE_ONLY',
    kind: 'boolean',
    default: 'false',
    section: 'Schema',
    appliesTo: 'both',
    description:
      'Whether Main takes changes only from a workspace: every change to pages, media, the Library, types and code and settings is made in a workspace, administrators included, but for folders and member types, and reaches Main when the workspace is published. Where a workflow covers a change, the workspace still waits for approval.',
  },
  {
    env: 'CROMBOLO_WORKFLOWS',
    kind: 'boolean',
    section: 'Schema',
    appliesTo: 'both',
    description:
      'Turns approval workflows on or off for the whole site, winning over the toggle on the Workflows card. Unset, the toggle decides.',
  },
  {
    env: 'CROMBOLO_APPLY_CHANGES_BY',
    kind: 'enum',
    values: ['any', 'exchange'],
    default: 'any',
    section: 'Schema',
    description:
      "Who may stage or apply a change from another copy of the site. `exchange`: only a sign-in exchanged through an identity provider's `applyAudience`, so a person's own sign-in never can.",
  },
  {
    env: 'CROMBOLO_SYNC_SCHEMA_AT_BOOT',
    kind: 'boolean',
    default: 'true',
    section: 'Schema',
    description:
      'Syncs the schema files when the server starts. Turn it off when a deploy runs `crombolo types sync` itself.',
  },

  // Components
  {
    env: 'CROMBOLO_COMPONENTS_DIR',
    kind: 'string',
    default: 'components',
    section: 'Components',
    description: "Where the site's page views and components live.",
  },
  {
    env: 'CROMBOLO_COMPONENTS_CACHE_DIR',
    kind: 'string',
    default: '.crombolo/components',
    section: 'Components',
    description:
      'Where components are copied so that an edit is picked up without a restart. Inside the site. Copies that no server has used for an hour are cleared when one starts.',
  },
  {
    env: 'CROMBOLO_COMPONENTS_GATE_MS',
    kind: 'number',
    config: 'componentsSnapshot.gateTtlMs',
    default: '5000, 500 in development',
    section: 'Components',
    description: 'How often a node looks for changed components, in milliseconds.',
  },
  {
    env: 'CROMBOLO_COMPONENTS_SWAP_MS',
    kind: 'number',
    config: 'componentsSnapshot.minSwapIntervalMs',
    default: '10000, 0 in development',
    section: 'Components',
    description:
      'The least time between two changes being picked up, in milliseconds. A save made in the back office is never held back by it.',
  },
  {
    env: 'CROMBOLO_COMPONENTS_GENERATION_LIMIT',
    kind: 'number',
    config: 'componentsSnapshot.maxGenerations',
    default: '250',
    section: 'Components',
    description:
      'How many changes a node picks up before it stops taking more and keeps serving the last.',
  },
  {
    env: 'CROMBOLO_COMPONENTS_KEEP',
    kind: 'number',
    config: 'componentsSnapshot.keep',
    default: '3, all in development',
    section: 'Components',
    description: 'How many earlier copies are kept on disk, for an instant return to one.',
  },
  {
    env: 'CROMBOLO_RENDER_TIMEOUT_MS',
    kind: 'number',
    config: 'renderTimeoutMs',
    default: '10000',
    section: 'Components',
    description:
      'How long a page may take to render, layouts included, before it fails, in milliseconds. `0` for no limit.',
  },
  {
    env: 'CROMBOLO_ROUTE_RATE_LIMIT_PER_MINUTE',
    kind: 'number',
    config: 'routeRateLimitPerMinute',
    default: '2000',
    section: 'Components',
    description:
      "Requests a minute each caller may make to the site's route handlers, on each server, before a 429. High enough to stop only a flood. `0` for no limit.",
  },
  {
    env: 'CROMBOLO_ROUTE_TIMEOUT_MS',
    kind: 'number',
    config: 'routeTimeoutMs',
    default: '10000',
    section: 'Components',
    description:
      'How long a route handler may take before it answers 504, in milliseconds. `0` for no limit.',
  },
  {
    env: 'CROMBOLO_AFTER_TIMEOUT_MS',
    kind: 'number',
    config: 'afterTimeoutMs',
    default: '10000',
    section: 'Components',
    description:
      'How long code given to `after()`, which runs once an answer has been sent, may take before it is cut off, in milliseconds. `0` for no limit.',
  },
  {
    env: 'CROMBOLO_AFTER_LIMIT',
    kind: 'number',
    config: 'afterLimit',
    default: '1000',
    section: 'Components',
    description:
      'How many calls of `after()` may be waiting to run at once on each server, before the oldest are dropped. `0` for no limit.',
  },
  {
    env: 'CROMBOLO_COMPONENT_MIDDLEWARE',
    kind: 'enum',
    values: ['on', 'off'],
    default: 'on',
    section: 'Components',
    description:
      'Off, none of the middleware kept in `components/middleware/` is run, whatever is turned on in the back office.',
  },
  {
    env: 'CROMBOLO_MIDDLEWARE_TIMEOUT_MS',
    kind: 'number',
    config: 'middlewareTimeoutMs',
    default: '2000',
    section: 'Components',
    description:
      "How long a site's whole middleware chain may take, in milliseconds, not counting the page it renders. `0` for no limit.",
  },

  // Media
  {
    env: 'CROMBOLO_MEDIA_DIR',
    kind: 'string',
    default: 'media',
    section: 'Media',
    description: 'Where uploaded files live on this disk, served at `/media/`.',
  },
  {
    env: 'CROMBOLO_MEDIA_CACHE_MB',
    kind: 'number',
    takes: 'above-0',
    config: 'mediaCacheMegabytes',
    default: '64',
    section: 'Media',
    description:
      'How much memory, in megabytes, each server gives to the media items it has used most recently. Others are looked up when asked for.',
  },
  {
    env: 'CROMBOLO_MEDIA_STORE',
    kind: 'enum',
    values: ['filesystem', 's3', 'azure'],
    default: 'filesystem',
    section: 'Media',
    description: 'Where media files are kept. An unrecognised value falls back to the file system.',
  },
  {
    env: 'CROMBOLO_MEDIA_PUBLIC_URL',
    kind: 'string',
    section: 'Media',
    description:
      'A CDN in front of the media folder: browsers are sent there instead of being served by this server.',
  },
  {
    env: 'CROMBOLO_MEDIA_S3_BUCKET',
    kind: 'string',
    section: 'Media',
    description: 'S3: the bucket.',
  },
  {
    env: 'CROMBOLO_MEDIA_S3_REGION',
    kind: 'string',
    section: 'Media',
    description: "S3: the bucket's region.",
  },
  {
    env: 'CROMBOLO_MEDIA_S3_ENDPOINT',
    kind: 'string',
    section: 'Media',
    description: 'S3: the endpoint, for an S3-compatible store such as R2, Spaces or MinIO.',
  },
  {
    env: 'CROMBOLO_MEDIA_S3_ACCESS_KEY_ID',
    kind: 'string',
    section: 'Media',
    description: "S3: the access key. Unset, the client's usual credentials are used.",
  },
  {
    env: 'CROMBOLO_MEDIA_S3_SECRET_ACCESS_KEY',
    kind: 'string',
    section: 'Media',
    description: "S3: the access key's secret.",
    secret: true,
  },
  {
    env: 'CROMBOLO_MEDIA_S3_SESSION_TOKEN',
    kind: 'string',
    section: 'Media',
    description: 'S3: a session token, for temporary credentials.',
    secret: true,
  },
  {
    env: 'CROMBOLO_MEDIA_S3_PREFIX',
    kind: 'string',
    section: 'Media',
    description: 'S3: a folder inside the bucket to keep media under.',
  },
  {
    env: 'CROMBOLO_MEDIA_S3_PUBLIC_URL',
    kind: 'string',
    section: 'Media',
    description: 'S3: a public address for the bucket, such as a CDN, that browsers are sent to.',
  },
  {
    env: 'CROMBOLO_MEDIA_S3_PRESIGN_SECONDS',
    kind: 'number',
    section: 'Media',
    description:
      'S3: sends browsers to a signed bucket address that lasts this many seconds. Use this or a public address, not both.',
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_ACCOUNT',
    kind: 'string',
    section: 'Media',
    description: 'Azure: the storage account.',
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_CONTAINER',
    kind: 'string',
    default: 'media',
    section: 'Media',
    description: 'Azure: the blob container.',
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_KEY',
    kind: 'string',
    section: 'Media',
    description: "Azure: the account's key.",
    secret: true,
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_SAS',
    kind: 'string',
    section: 'Media',
    description: 'Azure: a shared access signature, instead of the key.',
    secret: true,
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_ENDPOINT',
    kind: 'string',
    section: 'Media',
    description: 'Azure: the blob endpoint, for a sovereign cloud or a local emulator.',
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_PREFIX',
    kind: 'string',
    section: 'Media',
    description: 'Azure: a folder inside the container to keep media under.',
  },
  {
    env: 'CROMBOLO_MEDIA_AZURE_PUBLIC_URL',
    kind: 'string',
    section: 'Media',
    description:
      'Azure: a public address for the container, such as a CDN, that browsers are sent to.',
  },

  // E-mail
  {
    env: 'CROMBOLO_EMAIL_PROVIDER',
    kind: 'enum',
    values: ['none', 'resend', 'postmark', 'ses', 'custom'],
    default: 'none',
    section: 'E-mail',
    description:
      'How e-mail is sent. Without one, invitations, password resets and form e-mails are unavailable; development prints messages to the console.',
  },
  {
    env: 'CROMBOLO_EMAIL_FROM',
    kind: 'string',
    section: 'E-mail',
    description: 'The sender address. Every provider needs it, and verifies its domain.',
  },
  {
    env: 'CROMBOLO_EMAIL_FROM_NAME',
    kind: 'string',
    section: 'E-mail',
    description: 'The name shown beside the sender address.',
  },
  {
    env: 'CROMBOLO_EMAIL_API_KEY',
    kind: 'string',
    section: 'E-mail',
    description:
      "The provider's key: Resend's API key, Postmark's server token, or a bearer token for a custom endpoint.",
    secret: true,
  },
  {
    env: 'CROMBOLO_EMAIL_URL',
    kind: 'string',
    default: "the provider's own API",
    section: 'E-mail',
    description:
      'The address messages are sent to. Required for a custom endpoint, an override for the others. Must be HTTPS unless it is on this machine.',
  },
  {
    env: 'CROMBOLO_EMAIL_POSTMARK_STREAM',
    kind: 'string',
    default: 'outbound',
    section: 'E-mail',
    description: 'Postmark: the message stream to send on.',
  },
  {
    env: 'CROMBOLO_EMAIL_SES_REGION',
    kind: 'string',
    default: 'AWS_REGION',
    section: 'E-mail',
    description: 'SES: the region to send from.',
  },
  {
    env: 'CROMBOLO_EMAIL_SES_ACCESS_KEY_ID',
    kind: 'string',
    default: 'AWS_ACCESS_KEY_ID',
    section: 'E-mail',
    description: 'SES: the access key, when it differs from the standard AWS one.',
  },
  {
    env: 'CROMBOLO_EMAIL_SES_SECRET_ACCESS_KEY',
    kind: 'string',
    default: 'AWS_SECRET_ACCESS_KEY',
    section: 'E-mail',
    description: "SES: that access key's secret.",
    secret: true,
  },
  {
    env: 'CROMBOLO_EMAIL_SES_CONFIGURATION_SET',
    kind: 'string',
    section: 'E-mail',
    description: 'SES: the configuration set that governs sending.',
  },
  {
    env: 'CROMBOLO_EMAIL_SES_ENDPOINT',
    kind: 'string',
    default: 'the regional SES address',
    section: 'E-mail',
    description: 'SES: a private endpoint to send through instead.',
  },

  // Members
  {
    env: 'CROMBOLO_ALLOW_MEMBER_REGISTRATION',
    kind: 'boolean',
    default: 'false',
    section: 'Members',
    description: 'Lets visitors register as members of the site.',
  },
  {
    env: 'CROMBOLO_MEMBER_REGISTRATION_TYPE',
    kind: 'string',
    default: 'Member',
    section: 'Members',
    description: 'The member type a registration creates, by alias.',
  },
  {
    env: 'CROMBOLO_MEMBER_REGISTRATION_GROUPS',
    kind: 'list',
    section: 'Members',
    description: 'The member groups a registration joins, separated by commas.',
  },
  {
    env: 'CROMBOLO_MEMBER_SESSION_MINUTES',
    kind: 'number',
    config: 'memberSessionMinutes',
    default: '20160',
    section: 'Members',
    description: "How long a member's sign-in lasts, in minutes. The default is 14 days.",
  },
  {
    env: 'CROMBOLO_MAX_FAILED_PASSWORD_ATTEMPTS',
    kind: 'number',
    config: 'maxFailedPasswordAttempts',
    default: '5',
    section: 'Members',
    description: 'Failed member sign-ins before the member is locked out. `0` never locks out.',
  },
  {
    env: 'CROMBOLO_MEMBERS_ACTORS_FROM',
    kind: 'list',
    section: 'Members',
    description:
      'On the site that holds the members: the service accounts, by client id, trusted to say who they act for. A member change through one is recorded in the audit as made by that person, through the account.',
  },

  // Forms
  {
    env: 'CROMBOLO_FORMS_ACTORS_FROM',
    kind: 'list',
    section: 'Forms',
    description:
      'On the site that holds the entries: the service accounts, by client id, trusted to say who they act for. A review through one is recorded in the audit as made by that person, through the account.',
  },

  // Live site
  {
    env: 'CROMBOLO_LIVE_SITE',
    kind: 'string',
    section: 'Live site',
    description:
      "The address of the live site this site's content goes to, such as `https://www.example.com`. Set, the members and form entries kept there are worked on from here, and the back office shows the live site beside this one.",
  },
  {
    env: 'CROMBOLO_LIVE_SITE_CLIENT_ID',
    kind: 'string',
    section: 'Live site',
    description:
      'The client id of the service account on the live site this site signs in as. Required with `CROMBOLO_LIVE_SITE`.',
  },
  {
    env: 'CROMBOLO_LIVE_SITE_CLIENT_SECRET',
    kind: 'string',
    section: 'Live site',
    description: "That service account's secret.",
    secret: true,
  },
  {
    env: 'CROMBOLO_LIVE_SITE_TIMEOUT_MS',
    kind: 'number',
    takes: 'whole-from-1',
    default: '5000',
    section: 'Live site',
    description:
      'How long, in milliseconds, a call to the live site may take before it counts as not answering.',
  },
  {
    env: 'CROMBOLO_SIDE_NAMES',
    kind: 'list',
    default: 'This site,Live site',
    section: 'Live site',
    description:
      "Each side's name in the back office: this site's, then the live site's, separated by a comma.",
  },

  // Public site
  {
    env: 'CROMBOLO_INDEXABLE',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description:
      'Off keeps search engines out entirely, for a staging site: robots are refused, there is no sitemap and every page asks not to be indexed.',
  },
  {
    env: 'CROMBOLO_PUBLIC_URL',
    kind: 'string',
    section: 'Public site',
    description:
      'Where visitors see the site, when that is an app on another address, such as https://www.example.com. Used for preferred addresses, the sitemap and robots.txt.',
  },
  {
    env: 'CROMBOLO_SHOW_ERROR_DETAILS',
    kind: 'boolean',
    section: 'Public site',
    description:
      "Shows a server error's message, the template file and line, and the stack on the error page. On in development, off otherwise; with it off a visitor sees only the error's reference, which the log carries too.",
  },
  {
    env: 'CROMBOLO_DEVELOPER_TOOLS',
    kind: 'boolean',
    section: 'Public site',
    description:
      'Lets whoever holds Code ask what drew a page: its components, their files and what each was given. On in development, off otherwise.',
  },
  {
    env: 'CROMBOLO_LIVE_RELOAD',
    kind: 'boolean',
    section: 'Public site',
    description:
      'Reloads open pages when the components, the schema or the content change, and shows type errors on them. On in development, off in production and under `bun test`.',
  },
  {
    env: 'CROMBOLO_STYLES_TAILWIND',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description:
      "Generates the Tailwind CSS for the classes the views use and links it in every page's head, Tailwind's base reset included. `false` generates and links nothing; `styles.tailwind` in `crombolo.config.ts` does the same.",
  },
  {
    env: 'CROMBOLO_SITEMAP',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description: 'Serves `/sitemap.xml`.',
  },
  {
    env: 'CROMBOLO_TRACK_REDIRECTS',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description: 'Renaming or moving a page records a redirect from the address it had.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API',
    kind: 'boolean',
    default: 'true',
    section: 'Public site',
    description:
      'The Delivery API, which serves the published pages anyone may see as JSON. false turns it off.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API_KEY',
    kind: 'string',
    section: 'Public site',
    description:
      'The key that unlocks a private Delivery API, and previews of unpublished content.',
    secret: true,
  },
  {
    env: 'CROMBOLO_DELIVERY_API_PRIVATE',
    kind: 'boolean',
    default: 'false',
    section: 'Public site',
    description:
      'Makes the Delivery API private: every request needs the key. Unset, it serves what the site publishes.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API_MEDIA',
    kind: 'boolean',
    default: 'false',
    section: 'Public site',
    description: 'The Delivery API serves media as well as content.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API_CORS_ORIGINS',
    kind: 'list',
    default: 'any site, while the API is public',
    section: 'Public site',
    description:
      'Narrows which other sites may call the Delivery API from the browser, such as https://app.example.com, separated by commas.',
  },
  {
    env: 'CROMBOLO_CACHE_MAX_AGE',
    kind: 'number',
    takes: 'from-0',
    config: 'cache.maxAge',
    section: 'Public site',
    description:
      'Seconds browsers and a CDN may reuse a page, an API answer or a media item before asking again; 0 keeps nothing. Unset, nothing is kept.',
  },
  {
    env: 'CROMBOLO_CACHE_STALE_WHILE_REVALIDATE',
    kind: 'number',
    takes: 'from-0',
    config: 'cache.staleWhileRevalidate',
    section: 'Public site',
    description: 'Seconds an out-of-date copy may still be shown while a fresh one is fetched.',
  },
  {
    env: 'CROMBOLO_CACHE_TAG_HEADER',
    kind: 'string',
    section: 'Public site',
    description:
      'The header your CDN purges by, such as Surrogate-Key or Cache-Tag. Set, every answer lists the pages and media in it.',
  },
  {
    env: 'CROMBOLO_CACHE_MODE',
    kind: 'enum',
    values: ['lifetime', 'check'],
    default: 'lifetime',
    section: 'Public site',
    description:
      'How a CDN keeps copies: for the lifetime set above, or, with check, kept and checked back with the site before each use, served at once while checking and while the site is down. Check suits a CDN with no purge set up.',
  },
  {
    env: 'CROMBOLO_CACHE_STALE_IF_ERROR',
    kind: 'number',
    takes: 'from-0',
    config: 'cache.staleIfError',
    default: '604800',
    section: 'Public site',
    description:
      'Seconds a kept copy may still be served while the site is answering with errors. Applies whenever copies are kept.',
  },
  {
    env: 'CROMBOLO_CACHE_CHECK_FLOOR',
    kind: 'number',
    takes: 'from-0',
    config: 'cache.checkFloor',
    default: '60',
    section: 'Public site',
    description:
      'With check, seconds a copy is kept before checking when checking means showing the page again, so each CDN location does so at most this often.',
  },
  {
    env: 'CROMBOLO_COMMERCE_CACHE_SECONDS',
    kind: 'number',
    takes: 'from-0',
    default: '60',
    section: 'Public site',
    description:
      'Seconds a product read from the shop is used before the shop is asked again. A change the shop announces shows at once.',
  },
  {
    env: 'CROMBOLO_CACHE_VALIDATOR',
    kind: 'string',
    default: 'body',
    section: 'Public site',
    description:
      'How a CDN checking a kept copy is answered: body renders the page and compares it; published answers from what was last published, without rendering. Use published only when no page shows the time or anything else that changes without a publish.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API_PREVIEW_URL',
    kind: 'string',
    section: 'Public site',
    description:
      'Where Preview opens a page in your app, such as https://app.example.com/preview?path={path}&token={token}.',
  },
  {
    env: 'CROMBOLO_DELIVERY_API_PREVIEW_TOKEN_MINUTES',
    kind: 'number',
    config: 'deliveryApi.preview.tokenMinutes',
    default: '60',
    section: 'Public site',
    description: 'How long a preview opened in your app keeps working.',
  },

  // Remote
  {
    env: 'CROMBOLO_REMOTE_ACCESS',
    kind: 'string',
    default: 'off',
    section: 'Remote',
    description:
      'What `crombolo` may do to this site from elsewhere: `off`, `read` (pull), `content` (apply bundles of content) or `all` (whole-site pushes, and bundles that change content types, views or code). Who may do it is still up to their permissions. Above `off`, a person’s agent may sign in at `/crombolo/mcp` too, with no more than the level allows.',
  },
  {
    env: 'CROMBOLO_REMOTE_ENVIRONMENT',
    kind: 'string',
    default: "the site's environment, CROMBOLO_ENVIRONMENT",
    section: 'Remote',
    description:
      'The name this site goes by for pull and push: lower case letters, digits and dashes.',
  },
  {
    env: 'CROMBOLO_REMOTE_PROTECTED',
    kind: 'boolean',
    default: 'true',
    section: 'Remote',
    description: 'A push here needs the protected-push permission.',
  },
  {
    env: 'CROMBOLO_REMOTE_APPROVALS',
    kind: 'boolean',
    default: 'false',
    section: 'Remote',
    description:
      'A push to a protected site waits for someone else to approve it. Needs `CROMBOLO_SECRET_KEY`.',
  },
  {
    env: 'CROMBOLO_REMOTE_MAX_UPLOAD_GB',
    kind: 'number',
    config: 'remote.maxUploadBytes',
    default: '8',
    section: 'Remote',
    description:
      'The largest push, media file, public file or change a client may upload, in gigabytes, a fraction such as `0.5` among them; the public files of a change count together: a change is taken up to this size wherever workspaces or remote access are on. Every other request keeps the usual body limit.',
  },
  {
    env: 'CROMBOLO_REMOTE_AGENTS_GUIDE',
    kind: 'string',
    default: '',
    section: 'Remote',
    description:
      'An https address of a guide for coding agents working on a site from this remote, which discovery names and `crombolo pull` writes into AGENTS.md.',
  },
  {
    env: 'CROMBOLO_REMOTE_OIDC_ISSUERS',
    kind: 'string',
    default: '',
    section: 'Remote',
    description:
      "A self-managed GitLab's address, or several separated by commas, whose CI jobs may sign in beside GitHub Actions and gitlab.com. Each job still needs a trust rule in Settings.",
  },

  // Logging
  {
    env: 'CROMBOLO_LOGS_DIR',
    kind: 'string',
    default: 'logs',
    section: 'Logging',
    description: 'Where log files are written, a file a day, read by the back office log viewer.',
  },
  {
    env: 'CROMBOLO_LOG_LEVEL',
    kind: 'enum',
    values: ['trace', 'debug', 'info', 'warning', 'error', 'fatal'],
    default: 'info',
    section: 'Logging',
    description: 'The least severe level logged.',
  },
  {
    env: 'CROMBOLO_LOG_TO_CONSOLE',
    kind: 'boolean',
    default: 'true',
    section: 'Logging',
    description: 'Log events are also printed to the console.',
  },
  {
    env: 'CROMBOLO_LOG_CONSOLE_FORMAT',
    kind: 'enum',
    values: ['text', 'json'],
    default: 'text',
    section: 'Logging',
    description:
      'How events are printed on the console: `text` to be read, or `json`, one line per event as the log files hold it, for a log collector. The container image sets `json`.',
  },
  {
    env: 'CROMBOLO_TRACE_REQUESTS',
    kind: 'boolean',
    default: 'false',
    section: 'Logging',
    description: 'Prints a line on the console as each request arrives and as it is answered.',
  },
  {
    env: 'CROMBOLO_HEAP_INTERVAL_SECONDS',
    kind: 'number',
    takes: 'from-0',
    config: 'diagnostics.heapIntervalSeconds',
    default: '0',
    section: 'Logging',
    description:
      'Every this many seconds, prints the memory in use and the requests in flight. `0` is off.',
  },

  // Memory (story 699)
  {
    env: 'CROMBOLO_MEMORY_LIMIT_MB',
    kind: 'number',
    takes: 'from-0',
    config: 'memory.limitMb',
    section: 'Memory',
    description:
      'The memory the site may have, for an instance that is not a container with a limit of its own, which is read and wins. With neither, the site does not watch its memory.',
  },
  {
    env: 'CROMBOLO_MEMORY_WARN_PERCENT',
    kind: 'number',
    takes: 'above-0',
    config: 'memory.warnPercent',
    default: '80',
    section: 'Memory',
    description:
      'Past this much of the memory limit, administrators are told the site is close to it.',
  },
  {
    env: 'CROMBOLO_MEMORY_SHED_PERCENT',
    kind: 'number',
    takes: 'above-0',
    config: 'memory.shedPercent',
    default: '90',
    section: 'Memory',
    description:
      'Past this much of the memory limit, previews of workspaces with changed templates and the background jobs that can wait are paused until the site has been under the warning for a minute.',
  },
  {
    env: 'CROMBOLO_SUPERVISED',
    kind: 'boolean',
    default: 'false',
    section: 'Memory',
    description:
      'Says that something starts the site again when it exits: a container’s restart policy, systemd or a hosting platform. A site still short of memory with everything paused then restarts itself. `crombolo start` alone does not start it again.',
  },
  {
    env: 'CROMBOLO_MEMORY_RESTART_MINUTES',
    kind: 'number',
    takes: 'above-0',
    config: 'memory.restartMinutes',
    default: '5',
    section: 'Memory',
    description:
      'How long a supervised site stays short of memory, with everything paused, before it restarts itself. One already short this soon after starting does not: a restart would not help.',
  },
  {
    env: 'CROMBOLO_MEMORY_RESTART_EVERY_MINUTES',
    kind: 'number',
    takes: 'above-0',
    config: 'memory.restartEveryMinutes',
    default: '60',
    section: 'Memory',
    description: 'The least time between two such restarts.',
  },

  // Telemetry (story 262): OpenTelemetry's own variables, read as its specification names them.
  {
    env: 'OTEL_EXPORTER_OTLP_ENDPOINT',
    kind: 'string',
    section: 'Telemetry',
    description:
      'The OpenTelemetry collector traces, metrics and logs are sent to, such as `https://otlp.example.com`. Unset, nothing is sent.',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
    kind: 'string',
    section: 'Telemetry',
    description: 'Where traces alone are sent, in place of the collector above.',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
    kind: 'string',
    section: 'Telemetry',
    description: 'Where metrics alone are sent, in place of the collector above.',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT',
    kind: 'string',
    section: 'Telemetry',
    description: 'Where log lines alone are sent, in place of the collector above.',
  },
  {
    env: 'OTEL_METRIC_EXPORT_INTERVAL',
    kind: 'number',
    takes: 'above-0',
    default: '60000',
    section: 'Telemetry',
    description: 'Milliseconds between sending the metrics.',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_HEADERS',
    kind: 'string',
    section: 'Telemetry',
    description:
      'Headers sent with every export, usually the API key, as `name=value` pairs separated by commas. Never shown in the back office.',
  },
  {
    env: 'OTEL_EXPORTER_OTLP_PROTOCOL',
    kind: 'enum',
    values: ['http/protobuf', 'http/json'],
    default: 'http/protobuf',
    section: 'Telemetry',
    description: 'How exports are written.',
  },
  {
    env: 'OTEL_SERVICE_NAME',
    kind: 'string',
    section: 'Telemetry',
    description: "The name the site's telemetry is filed under; the site's name when unset.",
  },
  {
    env: 'OTEL_RESOURCE_ATTRIBUTES',
    kind: 'string',
    section: 'Telemetry',
    description:
      'More attributes for everything sent, such as `deployment.environment.name=production`, separated by commas.',
  },
  {
    env: 'OTEL_TRACES_SAMPLER',
    kind: 'string',
    default: 'parentbased_always_on',
    section: 'Telemetry',
    description:
      'Which traces are kept: `parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` keeps a tenth, for a busy site.',
  },
  {
    env: 'OTEL_TRACES_SAMPLER_ARG',
    kind: 'number',
    takes: '0-to-1',
    section: 'Telemetry',
    description: "The sampler's ratio, from 0 to 1.",
  },
  {
    env: 'CROMBOLO_TRUSTED_PROXIES',
    kind: 'list',
    section: 'Telemetry',
    description:
      'The load balancers or CDN in front of the site, as addresses or ranges such as `10.0.0.0/8`, separated by commas. A trace a request arrives with is continued only from one of them.',
  },

  // Command line
  {
    env: 'CROMBOLO_BOOT_ATTEMPTS',
    kind: 'number',
    takes: 'above-0',
    default: '10',
    section: 'Command line',
    description:
      'How many times `crombolo start` tries to start the site, waiting longer each time, before it exits.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_ACTOR',
    kind: 'string',
    default: 'the account running the command',
    section: 'Command line',
    description: 'Who the audit log records for a command, for a pipeline acting for someone.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_PROFILE',
    kind: 'string',
    section: 'Command line',
    description:
      'The profile a command acts on when it is not given `--profile`, for a shell or a job.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_WORKSPACE',
    kind: 'string',
    section: 'Command line',
    description:
      'The workspace a command reads and changes when it is not given `--workspace`, for a shell or a job.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_PROFILES_FILE',
    kind: 'string',
    default: '~/.crombolo/profiles',
    section: 'Command line',
    description: 'Where the profiles are kept, for tests and unusual machines.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_PROFILE_URL',
    kind: 'string',
    section: 'Command line',
    description:
      "The address of a hosted site a command acts on when neither `--profile` nor CROMBOLO_PROFILE names one: how a CI job names its site. A Next.js front end reads it as the CMS's address.",
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_PROFILE_ENVIRONMENT',
    kind: 'string',
    section: 'Command line',
    description: "With CROMBOLO_PROFILE_URL: that site's environment, when it has more than one.",
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_CREDENTIALS',
    kind: 'enum',
    values: ['keychain', 'file'],
    default: 'the keychain where there is one',
    section: 'Command line',
    description:
      "Where sign-ins are kept: the operating system's keychain, or ~/.crombolo/credentials, which only you can read. Left unset, a machine with no keychain uses the file.",
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_CREDENTIALS_FILE',
    kind: 'string',
    default: '~/.crombolo/credentials',
    section: 'Command line',
    description:
      'The file sign-ins are kept in when they are not in the keychain, for tests and unusual machines.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_CLI_ACCESS',
    kind: 'enum',
    values: ['open', 'sign-in'],
    default: '`sign-in` in production, `open` otherwise',
    section: 'Command line',
    description:
      'Whether a command that reads or changes the site needs someone signed in with `crombolo login`. At `open` it runs as the command line unless someone is signed in; at `sign-in` it acts as the person, with their permissions.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_CLI_TOKENS',
    kind: 'boolean',
    default: 'false',
    section: 'Command line',
    description:
      'Whether people may create command-line tokens, for a script or a CI job to run commands as them. Off, no token is made and every existing one is refused, but kept.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_CLI_TOKEN_MAX_DAYS',
    kind: 'number',
    takes: 'above-0',
    config: 'cliTokenMaxDays',
    default: '90',
    section: 'Command line',
    description: 'The most days a command-line token may last.',
    appliesTo: 'both',
  },
  {
    env: 'CROMBOLO_TOKEN',
    kind: 'string',
    section: 'Command line',
    description:
      "A command-line token: commands act as the person who made it, here or on a hosted site, before anyone's stored sign-in.",
    secret: true,
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_BUNDLE_PASSPHRASE',
    kind: 'string',
    section: 'Command line',
    description: 'The passphrase for an encrypted content file, instead of being asked for it.',
    secret: true,
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_DEBUG',
    kind: 'boolean',
    default: 'false',
    section: 'Command line',
    description: 'Adds the stack trace to an unexpected error.',
    appliesTo: 'cli',
  },
  {
    env: 'CROMBOLO_TEMPLATES_DIR',
    kind: 'string',
    default: 'the templates the command line ships',
    section: 'Command line',
    description: 'Where `crombolo init` finds its site templates, for trying a changed one.',
    appliesTo: 'cli',
  },

  // AWS credentials
  {
    env: 'AWS_REGION',
    kind: 'string',
    section: 'AWS credentials',
    description: 'The AWS region, for SES e-mail when it sets none.',
  },
  {
    env: 'AWS_ACCESS_KEY_ID',
    kind: 'string',
    section: 'AWS credentials',
    description: 'A static AWS access key, for SES e-mail.',
  },
  {
    env: 'AWS_SECRET_ACCESS_KEY',
    kind: 'string',
    section: 'AWS credentials',
    description: "That access key's secret.",
    secret: true,
  },
  {
    env: 'AWS_SESSION_TOKEN',
    kind: 'string',
    section: 'AWS credentials',
    description: 'A session token, for temporary AWS credentials.',
    secret: true,
  },
] as const satisfies readonly (Setting & { section: Section })[]

export const SETTINGS: readonly Setting[] = DECLARED

/** The name of a declared setting. */
export type SettingName = (typeof DECLARED)[number]['env']

const NAMES: ReadonlySet<string> = new Set(SETTINGS.map((entry) => entry.env))

/** The raw environment value of a declared setting; unset is undefined. */
export function setting(name: SettingName): string | undefined {
  if (!NAMES.has(name)) throw new Error(`${name} is not a declared setting.`)
  return Bun.env[name]
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ')
}

function shownDefault(entry: Setting): string {
  if (entry.default === undefined) return '—'
  return /\s/.test(entry.default) ? cell(entry.default) : `\`${cell(entry.default)}\``
}

function shownKind(entry: Setting): string {
  if (entry.kind === 'enum') return (entry.values ?? []).map((value) => `\`${value}\``).join(', ')
  if (entry.kind === 'boolean') return '`true` / `false`'
  if (entry.kind === 'number') return NUMBER_SAYS[entry.takes ?? 'any']
  return entry.kind
}

function shownDescription(entry: Setting): string {
  const notes: string[] = []
  if (entry.appliesTo === 'cli') notes.push('Read by the command line.')
  if (entry.appliesTo === 'both') notes.push('Read by the server and the command line.')
  if (entry.secret) notes.push('Kept secret: never printed.')
  return cell([entry.description, ...notes].join(' '))
}

/** The settings reference: a table per section, in display order. */
export function settingsMarkdown(): string {
  const parts: string[] = []
  for (const section of SETTING_SECTIONS) {
    const entries = SETTINGS.filter((entry) => entry.section === section)
    if (entries.length === 0) continue
    parts.push(`### ${section}`, '')
    parts.push('| Setting | Takes | Default | Description |', '| --- | --- | --- | --- |')
    for (const entry of entries)
      parts.push(
        `| \`${entry.env}\` | ${shownKind(entry)} | ${shownDefault(entry)} | ${shownDescription(entry)} |`,
      )
    parts.push('')
  }
  return parts.join('\n').trimEnd()
}
