/**
 * Permissions, sections and webhook events by plain names (story 254): what a
 * person types at the command line, beside the verbs and aliases that are
 * stored. A permission's plain name is always `area:action`, since read,
 * publish and the rest exist for pages, Library items, media and forms alike.
 * A name from before story 663 is read as the one that replaced it.
 */
import {
  CliTokenPermissions,
  DocumentPermissions,
  ElementPermissions,
  FormPermissions,
  MediaPermissions,
  RemotePermissions,
  TablesPermissions,
  WorkspacePermissions,
} from './permissions.ts'
import { currentArea, currentPermissionName, currentVerb } from './renamed-names.ts'
import { SECTION_ALIASES } from './sections.ts'

export interface PermissionName {
  /** `pages:publish` */
  name: string
  area: string
  /** `Umb.Document.Publish`, as a group stores it. */
  verb: string
  /** What it allows, in a line. */
  says: string
  /** Story 650: still read where a group names it, but nothing checks it. */
  deprecated?: true
  /** Story 853: for trusted people only, and what someone with it can do. */
  trusted?: string
}

const kebab = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()

const area = (
  name: string,
  verbs: Record<string, string>,
  says: Record<string, string>,
  strip = '',
): PermissionName[] =>
  Object.entries(verbs).map(([key, verb]) => ({
    name: `${name}:${kebab(key.slice(strip.length))}`,
    area: name,
    verb,
    says: says[key] ?? key,
  }))

/** What someone holding any permission of form entries can do (story 853). */
const FORM_ENTRIES_TRUSTED = 'They can read names, email addresses and other personal details.'

export const PERMISSION_NAMES: readonly PermissionName[] = [
  ...area('pages', DocumentPermissions, {
    Read: 'See pages',
    Create: 'Create pages',
    Update: 'Change pages',
    Delete: 'Delete pages',
    Publish: 'Publish pages',
    Unpublish: 'Unpublish pages',
    Move: 'Move pages',
    Duplicate: 'Copy pages',
    Sort: 'Change the order of pages',
    Rollback: "Put back a page's earlier version",
    Permissions: 'Set who may do what on a page',
    CultureAndHostnames: "Set a page's languages and hostnames",
    PublicAccess: 'Restrict a page to members',
    PropertyValueWrite: "Change a page's protected values",
    RecycleBinRestore: 'Restore pages from the recycle bin',
  }),
  ...area('library', ElementPermissions, {
    Read: 'See Library items',
    Create: 'Create Library items',
    Update: 'Change Library items',
    Delete: 'Delete Library items',
    Move: 'Move Library items',
    Duplicate: 'Copy Library items',
    Publish: 'Publish Library items',
    Unpublish: 'Unpublish Library items',
    Rollback: "Put back a Library item's earlier version",
  }),
  ...area('media', MediaPermissions, { Read: 'See media', Update: 'Change media' }),
  ...area(
    'form-entries',
    FormPermissions,
    {
      EntriesRead: 'Read form entries',
      EntriesManage: 'Approve, reject and delete form entries',
      EntriesSensitive: 'See the answers a form marks sensitive',
    },
    'Entries',
  ).map((p) => ({ ...p, trusted: FORM_ENTRIES_TRUSTED })),
  ...area('tables', TablesPermissions, { Personal: 'See personal details in custom tables' }),
  ...area('remote', RemotePermissions, {
    Pull: "Pull a site's content",
    Push: 'Push a site',
    PushProtected: 'Push to a protected environment',
    ApplyTypes: "Change a site's definitions, views, styles or code from a bundle or push",
    InstallCode: 'Install the code a bundle carries',
    ApplyChanges: 'Apply a change from another copy of the site',
    ImportMembers: 'Import members from a members file',
  }),
  ...area('tokens', CliTokenPermissions, {
    Create: 'Create tokens that let scripts run commands as you',
  }),
  ...area('workspaces', WorkspacePermissions, {
    Publish: 'No longer checked: whoever may work in a workspace publishes it. Goes in 1.0',
  }).map((p) => ({ ...p, deprecated: true as const })),
]

/** The permissions a group may be given, as lists show them: none deprecated. */
export const LISTED_PERMISSION_NAMES: readonly PermissionName[] = PERMISSION_NAMES.filter(
  (p) => !p.deprecated,
)

export type PermissionLookup =
  | { ok: true; verb: string }
  | { ok: false; reason: string; candidates: readonly string[] }

/** The stored verb a plain name or a verb names; a bare action is refused with the names it could mean. */
export function permissionVerb(given: string): PermissionLookup {
  const typed = given.trim().toLowerCase()
  const wanted = currentPermissionName(typed)
  const verb = currentVerb(typed).toLowerCase()
  const found = PERMISSION_NAMES.find((p) => p.name === wanted || p.verb.toLowerCase() === verb)
  if (found) return { ok: true, verb: found.verb }
  const sameAction = PERMISSION_NAMES.filter((p) => p.name.endsWith(`:${wanted}`))
  if (sameAction.length > 0)
    return {
      ok: false,
      reason: `"${given}" needs its area: ${sameAction.map((p) => p.name).join(', ')}`,
      candidates: sameAction.map((p) => p.name),
    }
  return {
    ok: false,
    reason: `"${given}" is not a permission. \`crombolo users groups permissions\` lists them`,
    candidates: PERMISSION_NAMES.map((p) => p.name),
  }
}

/** A stored verb's plain name, or the verb itself when it has none. */
export const permissionName = (verb: string): string => {
  const current = currentVerb(verb)
  return PERMISSION_NAMES.find((p) => p.verb === current)?.name ?? verb
}

export interface SectionName {
  name: keyof typeof SECTION_ALIASES
  says: string
  /** Story 853: for trusted people only, and what someone with it can do. */
  trusted?: string
}

export const SECTION_NAMES: readonly SectionName[] = [
  {
    name: 'site',
    says: 'The places under Content, what a workspace holds: each of the next five is one',
  },
  { name: 'pages', says: 'The pages of the site' },
  { name: 'media', says: 'Images, documents and other files' },
  { name: 'library', says: 'Items kept once and used on many pages' },
  { name: 'translation', says: 'Dictionary items and languages: the words the site shows in each' },
  {
    name: 'code',
    says: 'Types, forms, templates, components, stylesheets, scripts and workflows',
    trusted: 'What they write runs on the server and can reach everything on it.',
  },
  {
    name: 'insights',
    says: "The site's analytics: its most viewed pages, and what visitors search for",
  },
  {
    name: 'releases',
    says: 'Workspaces that go live together',
    trusted: 'They can choose what goes live together, and when.',
  },
  {
    name: 'tables',
    says: "Rows kept by the site's own code and its extensions, to read only",
    trusted: 'They can read rows that may hold personal details.',
  },
  {
    name: 'members',
    says: 'The people who sign in to the site, their groups and types',
    trusted: "They can read members' personal details, and change or delete their accounts.",
  },
  {
    name: 'users',
    says: 'The people who work in the back office, and their groups',
    trusted: "They can see everyone's email address, and reset their passwords.",
  },
  {
    name: 'settings',
    says: "Redirects, logs, webhooks, extensions and the site's other tools",
    trusted:
      'They can hide the site from search engines, redirect visitors, and see who signed in and from where.',
  },
]

/** The seven for trusted people only (story 853), in the order they are said, as the back office labels them. */
const TRUSTED_AREAS: ReadonlyArray<{ area: SectionName['name'] | 'form-entries'; label: string }> =
  [
    { area: 'settings', label: 'Settings' },
    { area: 'code', label: 'Code' },
    { area: 'form-entries', label: 'Form entries' },
    { area: 'members', label: 'Members' },
    { area: 'tables', label: 'Custom tables' },
    { area: 'releases', label: 'Releases' },
    { area: 'users', label: 'Users' },
  ]

/** The labels of what a group holds that is for trusted people only; any permission of form entries counts. */
export function trustedAreasOf(group: {
  sections: readonly string[]
  permissions: readonly string[]
}): string[] {
  const held = new Set<string | undefined>(group.sections.map(areaName))
  if (
    group.permissions.some((verb) => {
      const current = currentVerb(verb)
      return PERMISSION_NAMES.some((p) => p.area === 'form-entries' && p.verb === current)
    })
  )
    held.add('form-entries')
  return TRUSTED_AREAS.filter(({ area }) => held.has(area)).map(({ label }) => label)
}

/** What a marked area or permission lets someone do, as the command line says it. */
export const trustedLine = (trusted: string): string =>
  `Trusted people only: ${trusted.charAt(0).toLowerCase()}${trusted.slice(1)}`

const AREA_NAMES_BY_ALIAS = new Map(
  Object.entries(SECTION_ALIASES).map(([name, alias]) => [alias.toLowerCase(), name]),
)

/**
 * The area a name or a section alias names, whichever way it is typed and whether or not it
 * is a name from before story 663; undefined for what is no area of the back office's own.
 */
export function areaName(given: string): keyof typeof SECTION_ALIASES | undefined {
  const typed = given.trim()
  const byAlias = AREA_NAMES_BY_ALIAS.get(currentArea(typed).toLowerCase())
  if (byAlias) return byAlias as keyof typeof SECTION_ALIASES
  const bare = currentArea(typed.toLowerCase())
  return Object.hasOwn(SECTION_ALIASES, bare) ? (bare as keyof typeof SECTION_ALIASES) : undefined
}

/** An event's plain name from its display name: "Content Published" is `content-published`. */
export const eventName = (displayName: string): string =>
  displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
