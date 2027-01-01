/**
 * Permission verbs.
 *
 * Umbraco 18 replaced the old single-letter action codes with verbs of the form
 * `Umb.<Entity>.<Action>`, stored one per row. Granular rows additionally carry a
 * node key and a context discriminator, so one table serves both per-document
 * ACLs and per-property field-level security.
 *
 * A verb crombolo invented carries `Crombolo.` instead, so the prefix says who
 * defined it. `Umb.` here means the verb is Umbraco's and means there what it
 * means here; `Crombolo.` means there is nothing upstream to agree with.
 */
import { currentVerb } from './renamed-names.ts'

export const DocumentPermissions = {
  Read: 'Umb.Document.Read',
  Create: 'Umb.Document.Create',
  Update: 'Umb.Document.Update',
  Delete: 'Umb.Document.Delete',
  Publish: 'Umb.Document.Publish',
  Unpublish: 'Umb.Document.Unpublish',
  Move: 'Umb.Document.Move',
  Duplicate: 'Umb.Document.Duplicate',
  Sort: 'Umb.Document.Sort',
  Rollback: 'Umb.Document.Rollback',
  Permissions: 'Umb.Document.Permissions',
  CultureAndHostnames: 'Umb.Document.CultureAndHostnames',
  PublicAccess: 'Umb.Document.PublicAccess',
  PropertyValueWrite: 'Umb.Document.PropertyValue.Write',
  RecycleBinRestore: 'Umb.DocumentRecycleBin.Restore',
} as const

export type DocumentVerb = (typeof DocumentPermissions)[keyof typeof DocumentPermissions]

/**
 * Form entries (story 542): reading them, reviewing them (approve, reject, delete), and
 * seeing the answers a form marks sensitive, which the API withholds from anyone without
 * it. Designing a form is Code's, not a verb of its own.
 *
 * `Crombolo.`-prefixed because Umbraco has no forms in core: these name nothing
 * upstream, and wearing `Umb.` would have claimed they did.
 */
export const FormPermissions = {
  EntriesRead: 'Crombolo.FormEntry.Read',
  EntriesManage: 'Crombolo.FormEntry.Manage',
  EntriesSensitive: 'Crombolo.FormEntry.Sensitive',
} as const

export type FormVerb = (typeof FormPermissions)[keyof typeof FormPermissions]

/**
 * Custom tables (stories 549, 855): seeing the personal details in them, the columns an
 * owner's anonymise rules name, which are hidden otherwise. The section is the grant to look
 * at all; this sits beside it.
 */
export const TablesPermissions = {
  Personal: 'Crombolo.Tables.Personal',
} as const

/**
 * Sending and receiving whole sites through the remote protocol (story 107). A push
 * to a protected environment replaces something people rely on, so it is a grant of
 * its own; a pull carries no people (story 478), so one grant covers it.
 */
export const RemotePermissions = {
  Pull: 'Crombolo.Remote.Pull',
  Push: 'Crombolo.Remote.Push',
  PushProtected: 'Crombolo.Remote.PushProtected',
  /** Changing a remote's schema, styles or scripts: such a bundle, or a whole-site push with InstallCode (story 167). */
  ApplyTypes: 'Crombolo.Remote.ApplyTypes',
  /** Installing a bundle's code or templates, a bundle as a dependency, or a whole-site push (stories 241, 336). */
  InstallCode: 'Crombolo.Remote.InstallCode',
  /** Staging and applying a change from another site (story 383); its templates need InstallCode too. */
  ApplyChanges: 'Crombolo.Remote.ApplyChanges',
  /** Applying a members file, listing and reverting its runs (story 477): it can set credentials. */
  ImportMembers: 'Crombolo.Remote.ImportMembers',
} as const
export type RemoteVerb = (typeof RemotePermissions)[keyof typeof RemotePermissions]

const REMOTE_VERBS: ReadonlySet<string> = new Set(Object.values(RemotePermissions))

/** A remote verb: a group holding one is only an administrator's to fill (story 302). */
export const isRemotePermission = (verb: string): boolean => REMOTE_VERBS.has(verb)

/**
 * Command-line tokens (story 351): creating one, and using it, which is
 * checked each time. Group-wide, held in the groups' fallback permissions, and
 * explicit, so an administrator holds it only while a group of theirs names it.
 */
export const CliTokenPermissions = {
  Create: 'Crombolo.Tokens.Create',
} as const

/**
 * Workspaces (story 380): publishing one, apart from editing.
 *
 * @deprecated Story 650: no longer checked. Whoever may work in a workspace publishes it,
 * when they could make each change in it directly; story 619 removes it before 1.0.
 */
export const WorkspacePermissions = {
  Publish: 'Crombolo.Workspace.Publish',
} as const

/** Permissions a group may still name that nothing checks, each going in a release. */
export const DEPRECATED_PERMISSIONS: ReadonlyMap<string, string> = new Map([
  [WorkspacePermissions.Publish, '1.0'],
])

/**
 * Permissions an administrator does not hold by being one (story 241): only a
 * group that names them grants them, so installing code on a site is always a
 * choice somebody made and the audit log recorded.
 */
export const EXPLICIT_PERMISSIONS: ReadonlySet<string> = new Set([
  RemotePermissions.InstallCode,
  CliTokenPermissions.Create,
])

/**
 * Media (story 088). Umbraco has no media verbs: a group with the Media section
 * may change everything in it. These are group-wide, held in the groups'
 * fallback permissions, since media has no per-node permissions; start nodes
 * still scope media by place.
 */
export const MediaPermissions = {
  Read: 'Crombolo.Media.Read',
  Update: 'Crombolo.Media.Update',
} as const
export type MediaVerb = (typeof MediaPermissions)[keyof typeof MediaPermissions]

/** Umbraco's element verbs, which the Library section's operations require. */
export const ElementPermissions = {
  Read: 'Umb.Element.Read',
  Create: 'Umb.Element.Create',
  Update: 'Umb.Element.Update',
  Delete: 'Umb.Element.Delete',
  Move: 'Umb.Element.Move',
  Duplicate: 'Umb.Element.Duplicate',
  Publish: 'Umb.Element.Publish',
  Unpublish: 'Umb.Element.Unpublish',
  Rollback: 'Umb.Element.Rollback',
} as const

/**
 * Verbs taken out of the catalogue (story 338), each with what replaces it, or
 * null where nothing does: a stored row or a group file naming one is read as
 * its replacement. A Library folder is governed by the Library's own verbs;
 * notifications follow seeing the page; a blueprint follows creating one; and a
 * field is always shown, with only changing it governed.
 */
export const PRUNED_PERMISSIONS: Readonly<Record<string, string | null>> = {
  'Umb.ElementContainer.Read': ElementPermissions.Read,
  'Umb.ElementContainer.Create': ElementPermissions.Create,
  'Umb.ElementContainer.Update': ElementPermissions.Update,
  'Umb.ElementContainer.Delete': ElementPermissions.Delete,
  'Umb.ElementContainer.Move': ElementPermissions.Move,
  'Umb.Document.CreateBlueprint': DocumentPermissions.Create,
  'Umb.Document.Notifications': null,
  'Umb.Document.PropertyValue.Read': null,
  // Story 542: seeing and designing forms are Code's now.
  'Crombolo.Form.Read': null,
  'Crombolo.Form.Manage': null,
}

/**
 * A verb list with each pruned verb replaced or dropped, and no repeats. A verb story 663
 * renamed is read as the one that replaced it, unless `renamed` says to leave it as written.
 */
export function withoutPrunedPermissions(
  verbs: readonly string[],
  renamed: 'as-now' | 'as-written' = 'as-now',
): string[] {
  const out = new Set<string>()
  for (const given of verbs) {
    const verb = renamed === 'as-now' ? currentVerb(given) : given
    const replaced = Object.hasOwn(PRUNED_PERMISSIONS, verb) ? PRUNED_PERMISSIONS[verb] : verb
    if (replaced !== null && replaced !== undefined) out.add(replaced)
  }
  return [...out]
}

/** The discriminator on a granular permission row. */
export type PermissionContext = 'Document' | 'Element' | 'DocumentTypeProperty'

/** Every permission verb a group can hold, for checking a declared group (story 228). */
export const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set([
  ...Object.values(DocumentPermissions),
  ...Object.values(FormPermissions),
  ...Object.values(TablesPermissions),
  ...Object.values(RemotePermissions),
  ...Object.values(MediaPermissions),
  ...Object.values(ElementPermissions),
  ...Object.values(CliTokenPermissions),
  ...Object.values(WorkspacePermissions),
])

export const ADMIN_GROUP_ALIAS = 'admin'

/** The resolved permission set for a user, assembled from all their groups. */
export interface UserPermissions {
  isAdmin: boolean
  /** Verbs granted regardless of node. */
  global: ReadonlySet<string>
  /** Verbs granted only on specific nodes, keyed by node key. */
  granular: ReadonlyMap<string, ReadonlySet<string>>
}

/**
 * Where a user may work in one tree: everywhere, or at and below the given
 * nodes. Neither means no access at all, not even to the root.
 */
export interface StartNodes {
  root: boolean
  keys: readonly string[]
}

export const ROOT_ACCESS: StartNodes = { root: true, keys: [] }

/**
 * Umbraco's path access: with root access everything, the recycle bin
 * included; otherwise a node at or below a start node, and never in the bin.
 * `chain` is the node's ancestor keys then its own, root first.
 */
export function hasPathAccess(
  start: StartNodes,
  chain: readonly string[],
  trashed: boolean,
): boolean {
  if (start.root) return true
  if (trashed) return false
  return start.keys.some((key) => chain.includes(key))
}

/** A start node's position: its ancestor keys then its own, root first; empty for the root. */
export type StartNodePath = readonly string[]

const within = (path: StartNodePath, ancestor: StartNodePath) =>
  ancestor.length <= path.length && ancestor.every((key, i) => path[i] === key)

/**
 * Where a user may work in one tree (story 339): their groups' start nodes
 * together, the topmost of any that nest. Callers leave out nodes that no longer
 * exist or are in the recycle bin.
 */
export function unionStartNodes(group: readonly StartNodePath[]): StartNodes {
  let kept: StartNodePath[] = []
  for (const path of group) {
    if (kept.some((k) => within(path, k))) continue
    kept = kept.filter((k) => !within(k, path))
    kept.push(path)
  }
  return {
    root: kept.some((path) => path.length === 0),
    keys: kept.filter((path) => path.length > 0).map((path) => path[path.length - 1] as string),
  }
}

/** One group's verbs: its defaults, and the nodes it sets explicitly (an empty list denies all). */
export interface GroupGrant {
  key: string
  alias: string
  defaults: readonly string[]
  granular: ReadonlyMap<string, readonly string[]>
  /** Property types the group sets explicitly, by property type key: their value verbs. */
  properties?: ReadonlyMap<string, readonly string[]>
  /** Whether the group changes what every language of a page shares; unset counts as yes. */
  sharedFields?: boolean
}

/** Whether a user may change what every language shares: any of their groups may. Pure. */
export const maySharedFields = (groups: readonly GroupGrant[]): boolean =>
  groups.some((group) => group.sharedFields !== false)

/**
 * Umbraco's `HasAccessToSensitiveData`: membership of the Sensitive data group.
 * Without it, values of member properties marked sensitive are withheld.
 */
export function hasAccessToSensitiveData(groups: ReadonlyArray<{ alias: string }>): boolean {
  return groups.some((group) => group.alias === 'sensitiveData')
}

/** Whether these verbs, held with these groups, name reviewing form entries without the sensitive answers it needs (story 854). */
export const reviewsAlone = (
  verbs: readonly string[],
  groups: ReadonlyArray<{ alias: string }>,
): boolean =>
  verbs.includes(FormPermissions.EntriesManage) &&
  !verbs.includes(FormPermissions.EntriesSensitive) &&
  !hasAccessToSensitiveData(groups)

/** The verbs with reviewing form entries left out where it would be held without their sensitive answers. */
export const withoutLoneReview = (
  verbs: readonly string[],
  groups: ReadonlyArray<{ alias: string }>,
): string[] =>
  reviewsAlone(verbs, groups)
    ? verbs.filter((verb) => verb !== FormPermissions.EntriesManage)
    : [...verbs]

const OUTSIDE = 'outside:'

/** A chain's key whose permissions count and at which nobody's start reaches what is below it (story 1247). */
export const asOutside = (key: string): string => `${OUTSIDE}${key}`

export const isOutside = (key: string): boolean => key.startsWith(OUTSIDE)

/** The key itself of an item in a chain. */
export const keyInChain = (key: string): string =>
  isOutside(key) ? key.slice(OUTSIDE.length) : key

/**
 * The verbs a user holds on a node, as Umbraco calculates them: for each group,
 * the nearest node on the path (the node itself first) that the group sets
 * explicitly replaces its defaults; the result is the union over groups.
 * `chain` is the node's ancestor keys then its own, root first; empty for the
 * root itself.
 */
export function permissionsForPath(
  groups: readonly GroupGrant[],
  chain: readonly string[],
): Set<string> {
  const verbs = new Set<string>()
  for (const group of groups) {
    let granted = group.defaults
    for (let i = chain.length - 1; i >= 0; i--) {
      const explicit = group.granular.get(keyInChain(chain[i] as string))
      if (explicit) {
        granted = explicit
        break
      }
    }
    for (const verb of granted) verbs.add(verb)
  }
  return verbs
}

/** The verbs a user's groups hold everywhere: their defaults, for what has no per-node permissions. */
export function fallbackPermissions(groups: readonly GroupGrant[]): Set<string> {
  return new Set(groups.flatMap((group) => group.defaults))
}

/**
 * The value verbs a user holds on a property type, as Umbraco's client reads
 * them: a group that sets the property explicitly replaces its defaults with
 * that setting; the result is the union over groups.
 */
export function propertyValuePermissions(
  groups: readonly GroupGrant[],
  propertyTypeKey: string,
): Set<string> {
  const verbs = new Set<string>()
  const key = propertyTypeKey.toLowerCase()
  for (const group of groups)
    for (const verb of group.properties?.get(key) ?? group.defaults) verbs.add(verb)
  return verbs
}

/**
 * An administrator bypasses the permission tables, matching Umbraco: membership
 * of the admin group is the check, not an exhaustive grant list. The one
 * exception is `EXPLICIT_PERMISSIONS`, held only where a group names them.
 */
export function hasPermission(
  permissions: UserPermissions,
  verb: string,
  nodeKey?: string,
): boolean {
  if (permissions.isAdmin && !EXPLICIT_PERMISSIONS.has(verb)) return true
  if (permissions.global.has(verb)) return true
  if (!nodeKey) return false
  return permissions.granular.get(nodeKey)?.has(verb) === true
}
