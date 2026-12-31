/**
 * Authorization for every Management API call, as Umbraco's policies apply it:
 * first the sections an operation's controller demands (any one of a set, and
 * every set), then, for documents and media, the caller's start nodes and the
 * permission verbs the operation needs on the nodes it names, and for elements
 * the verbs it needs. Users and user groups carry rules about the people
 * involved, which their port enforces. See docs/backoffice-hosting.md for the
 * tables' provenance.
 */
import { ELEMENT_VERBS as L, WRITE_VERBS as W } from '@crombolo/content/rules'
import type { OperationInfo } from '@crombolo/contracts'
import {
  type AppAlias,
  type AreaName,
  DocumentPermissions as D,
  ElementPermissions as E,
  fallbackPermissions,
  hasPathAccess,
  MediaPermissions as M,
  permissionsForPath,
  RemotePermissions,
  type StartNodes,
  sectionKey,
} from '@crombolo/core'
import type { Principal } from './router.ts'

export { deniedPropertyWrite, type PropertyValueRef } from '@crombolo/content/rules'

/**
 * Operations behind Umbraco's `DenyLocalLoginIfConfigured` policy: the contract
 * marks them secured, but while local login is allowed the policy lets anyone
 * through, since the login page calls them before anyone has signed in.
 */
export const LOCAL_LOGIN_OPERATIONS: ReadonlySet<string> = new Set([
  'GetSecurityConfiguration',
  'PostSecurityForgotPassword',
  'PostSecurityForgotPasswordReset',
])

/**
 * The sections a caller holds, normalised the one way.
 *
 * Aliases arrive either bare or as manifest aliases depending on where they were
 * read, so every check goes through this rather than comparing what it was given.
 */
export const sectionsOf = (principal: Pick<Principal, 'allowedSections'>): Set<string> =>
  new Set(principal.allowedSections.map(sectionKey))

/**
 * Whether a caller holds a section, named in either vocabulary. For the routes
 * outside the contract — the plugin endpoints — which have no operation for
 * `authorize` to look up but must answer to the same rule as the operations they
 * stand next to.
 */
export const hasSection = (principal: Principal, section: AreaName): boolean =>
  sectionsOf(principal).has(sectionKey(section))

/** A node's ancestor keys then its own, root first, and whether it is in the recycle bin. */
export interface NodeChain {
  chain: string[]
  trashed: boolean
}

/** Where nodes sit, for start-node and per-node permission checks. */
export interface NodeLookup {
  documents(keys: readonly string[]): Promise<Map<string, NodeChain>>
  media(keys: readonly string[]): Promise<Map<string, NodeChain>>
  /** Blueprints and the folders that hold them. */
  blueprints(keys: readonly string[]): Promise<Map<string, NodeChain>>
  /** Library elements and the folders that hold them (story 635). */
  elements(keys: readonly string[]): Promise<Map<string, NodeChain>>
  /** Every document below `key`. */
  documentDescendants(key: string): Promise<NodeChain[]>
  /** The document a version belongs to. */
  versionDocument(versionId: string): Promise<string | undefined>
  /**
   * Story 890: where nodes sit in the workspace a request is answered in; undefined in Main, and
   * for a workspace that is not this person's, which is answered as one that is not there.
   */
  inWorkspace?(
    request: Request,
    principal: Principal,
    operation: OperationInfo,
  ): Promise<NodeLookup | undefined>
  /**
   * Story 665: in the request's workspace, whether a covering workflow approves this person
   * publishing (or scheduling) or taking down the page, which then needs Update instead.
   */
  approvedHere?(
    request: Request,
    principal: Principal,
    key: string,
    act: 'publish' | 'unpublish',
  ): Promise<boolean>
}

/** Story 665: the writes whose Publish or Unpublish a workspace's workflow may stand in for. */
const APPROVED_IN_WORKSPACE: Readonly<Record<string, 'publish' | 'unpublish'>> = {
  PutDocumentByIdPublish: 'publish',
  PutDocumentByIdUpdateAndPublish: 'publish',
  PutDocumentByIdUnpublish: 'unpublish',
}

type Sections = readonly AppAlias[]

const CONTENT: Sections = ['site']
/** The places under Site (story 385), each a grant of its own; Code is types and forms too (story 854). */
const PAGES: Sections = ['pages']
const CODE: Sections = ['code']
/** Blueprints are kept in the Library, and by whoever shapes the types (story 277). */
const BLUEPRINTS: Sections = ['code', 'library']
const MEDIA: Sections = ['media']
const SETTINGS: Sections = ['settings']
const USERS: Sections = ['users']
const MEMBERS: Sections = ['members']
const TRANSLATION: Sections = ['translation']
const LIBRARY: Sections = ['library']
/** SectionAccessFor{Content,Media,Element}Tree: pickers open these trees from anywhere. */
const ANY_TREE: Sections = [
  'site',
  'pages',
  'media',
  'users',
  'settings',
  'code',
  'members',
  'library',
]

const TREES: Record<string, Sections> = {
  document: ANY_TREE,
  media: ANY_TREE,
  element: ANY_TREE,
  'document-type': CODE,
  'document-blueprint': BLUEPRINTS,
  // A member type's fields are chosen from them.
  'data-type': ['code', 'members'],
  'media-type': CODE,
  'member-type': MEMBERS,
  template: ['code', 'site'],
  dictionary: ['translation', 'settings'],
  'partial-view': CODE,
  script: CODE,
  stylesheet: CODE,
  'relation-type': SETTINGS,
  'static-file': ['settings', 'site', 'media', 'members'],
  'member-group': MEMBERS,
}

/**
 * What changing each kind of definition, setting or file needs, by area, every set by any
 * one of its areas: what a direct write asks, and a workspace's merge (story 650).
 * `admin` is an administrator's alone, and `install-code` theirs or whoever's holds that permission.
 */
export const CHANGE_NEEDS = {
  /** Page, block and data types, and media types: a type is changed with its file. */
  type: [CODE],
  /** Member types are the site's settings, in `schema/` (story 540), and Members' (story 854). */
  memberType: [MEMBERS],
  /** Templates, shared code, stylesheets and scripts. */
  code: [CODE],
  form: [CODE],
  /** Workflows are set in Settings, and are code (story 674). */
  workflow: [SETTINGS, CODE],
  language: [TRANSLATION],
  dictionary: [TRANSLATION],
  webhook: [SETTINGS],
  /** SEO, synonyms and extensions' settings (story 544). */
  settings: [SETTINGS],
  /** Who may see each media folder. */
  mediaAccess: [MEDIA],
  /** The site's config, packages and server code (story 1220). */
  siteCode: 'install-code',
  /** User groups, the site's own settings file and its table rows. */
  admin: 'admin',
} as const satisfies Record<string, readonly Sections[] | 'admin' | 'install-code'>

export type ChangeArea = keyof typeof CHANGE_NEEDS

/** Whether a person may change something of an area, as `CHANGE_NEEDS` says. Pure. */
export function mayChangeArea(principal: Principal, area: ChangeArea): boolean {
  const needs = CHANGE_NEEDS[area]
  if (needs === 'admin') return principal.isAdmin
  if (needs === 'install-code')
    return principal.isAdmin || principal.permissions.includes(RemotePermissions.InstallCode)
  return needs.every((set) => set.some((s) => hasSection(principal, s)))
}

const SETTINGS_AREAS = new Set([
  'log-viewer',
  'health-check',
  'health-check-group',
  'search',
  'models-builder',
  'profiling',
  'published-cache',
  'telemetry',
  'webhook',
  'relation-type',
])

/** Code's areas (story 385): what Settings held for components before. */
const CODE_AREAS = new Set(['partial-view', 'script', 'stylesheet'])

/** Type actions only the Settings section may take, beyond every write. */
const TYPE_ADMIN_ACTIONS = new Set([
  'configuration',
  'available-compositions',
  'composition-references',
  'export',
  'import',
  'copy',
  'move',
  'template',
  'folder',
])

/**
 * The sections an operation demands: every set must be satisfied, each by any
 * one of its sections; the string `admin` requires the admin group. Operations
 * absent here need only a signed-in backoffice user.
 */
export function sectionRequirements(operation: OperationInfo): Array<Sections | 'admin'> {
  const [area = '', second = '', third = ''] = operation.path
    .replace(/^\/umbraco\/management\/api\/v1(?:\.\d+)?\//, '')
    .split('/')
  const write = operation.method !== 'get'
  const action = second.startsWith('{') ? third : second
  const typeAdmin = write || TYPE_ADMIN_ACTIONS.has(action)
  if (SETTINGS_AREAS.has(area)) return [SETTINGS]
  if (CODE_AREAS.has(area)) return [CODE]
  switch (area) {
    case 'tree':
      return TREES[second] ? [TREES[second]] : []
    case 'recycle-bin':
      return [second === 'media' ? MEDIA : second === 'element' ? LIBRARY : PAGES]
    case 'collection':
      return [second === 'media' ? MEDIA : PAGES]
    case 'filter':
      if (second === 'data-type') return [['site', 'code', 'members']]
      if (second === 'user' || second === 'user-group') return [USERS]
      if (second === 'member') return [MEMBERS]
      return []
    case 'redirect-management':
    case 'document':
    case 'document-version':
      return [PAGES]
    case 'relation':
    case 'oembed':
    case 'dynamic-root':
      return [CONTENT]
    case 'document-type':
      if (second === 'folder') return [CODE]
      if (third === 'blueprint') return [['site', 'library', 'code'], CONTENT]
      if (write) return [['site', 'library', 'code'], ...CHANGE_NEEDS.type]
      return typeAdmin ? [['site', 'library', 'code'], CODE] : [['site', 'library', 'code']]
    case 'document-blueprint':
      if (second === 'from-document' || third === 'scaffold') return [CONTENT]
      return [BLUEPRINTS]
    case 'data-type':
      if (second === 'folder') return [CODE]
      if (write) return [['site', 'library', 'media', 'members', 'code'], ...CHANGE_NEEDS.type]
      return typeAdmin
        ? [['site', 'library', 'media', 'members', 'code'], CODE]
        : [['site', 'library', 'media', 'members', 'code']]
    case 'media':
      return [MEDIA]
    case 'media-type':
      if (second === 'folder') return [CODE]
      if (write) return [['media', 'code'], ...CHANGE_NEEDS.type]
      return typeAdmin ? [['media', 'code'], CODE] : [['media', 'code']]
    case 'member-type':
      if (second === 'folder') return [MEMBERS]
      // Story 540: the site's settings, in `schema/`, not code: Members' to change (story 854).
      if (write) return [['settings', 'code', 'members'], ...CHANGE_NEEDS.memberType]
      return typeAdmin
        ? [['settings', 'code', 'members'], MEMBERS]
        : [['settings', 'code', 'members']]
    case 'member':
    case 'member-group':
      return [MEMBERS]
    case 'template':
      return write ? [['code', 'site'], ...CHANGE_NEEDS.code] : [['code', 'site']]
    case 'language':
      // Story 419: languages are Translation's, beside the dictionary.
      return write ? [...CHANGE_NEEDS.language] : []
    case 'dictionary':
      return [...CHANGE_NEEDS.dictionary]
    case 'user':
      return second === 'current' ? [] : [USERS]
    case 'user-group':
      return [USERS]
    case 'element':
    case 'element-version':
      return [LIBRARY]
    // Bundles is a Settings tool (story 238).
    case 'package':
      return [SETTINGS]
    case 'upgrade':
      return ['admin']
    case 'server':
      return []
    default:
      return []
  }
}

/** Where a rule finds the node it checks: a path or query parameter, a body field, or a fixed place. */
type NodeRef =
  | { param: string }
  | { query: string; orRoot?: true }
  | { body: readonly string[] }
  | { version: string }
  /** Every value of a repeated query parameter. */
  | { queries: string }
  | 'root'
  | 'bin'

interface DocumentRule {
  verbs: readonly string[]
  node: NodeRef
  /** Every descendant too. */
  branch?: boolean
  /** Also check the cultures the body names. */
  cultures?: boolean
}

const id: NodeRef = { param: 'id' }
// The writes take their verbs from the operations' table, which applies them again.
const DOCUMENT_RULES: Record<string, readonly DocumentRule[]> = {
  GetDocumentById: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdPublished: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdAuditLog: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdReferencedBy: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdReferencedDescendants: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdDomains: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdNotifications: [{ verbs: [D.Read], node: id }],
  PutDocumentByIdNotifications: [{ verbs: [D.Read], node: id }],
  GetDocumentByIdPreviewUrl: [{ verbs: [D.Read], node: id }],
  GetDocumentVersion: [{ verbs: [D.Read], node: { query: 'documentId' } }],
  GetDocumentVersionById: [{ verbs: [D.Read], node: { version: 'id' } }],
  PutDocumentVersionByIdPreventCleanup: [{ verbs: [D.Update], node: { version: 'id' } }],
  // The list view: it answers with the children's own property values, so it is
  // a read of the branch and not merely of the tree, and Umbraco filters it per
  // item (ContentListViewService.FilterAuthorizedKeysAsync). Requiring Read on
  // the parent is the same boundary expressed once: a caller who cannot reach the
  // parent's path cannot reach anything below it either.
  GetCollectionDocumentById: [{ verbs: [D.Read], node: id }],
  PostDocument: [{ verbs: W.create, node: { body: ['parent', 'id'] } }],
  PostDocumentValidate: [{ verbs: [D.Create], node: { body: ['parent', 'id'] } }],
  PutDocumentById: [{ verbs: W.save, node: id }],
  PatchDocumentByIdPatch: [{ verbs: W.save, node: id }],
  PutDocumentByIdValidate: [{ verbs: [D.Update], node: id }],
  PostDocumentCreateAndPublish: [
    { verbs: [...W.create, ...W.publish], node: { body: ['parent', 'id'] }, cultures: true },
  ],
  PutDocumentByIdUpdateAndPublish: [{ verbs: [...W.save, ...W.publish], node: id, cultures: true }],
  PutDocumentByIdPublish: [{ verbs: W.publish, node: id, cultures: true }],
  PutDocumentByIdPublishWithDescendants: [
    { verbs: W.publish, node: id, branch: true, cultures: true },
  ],
  PutDocumentByIdUnpublish: [{ verbs: W.unpublish, node: id, cultures: true }],
  DeleteDocumentById: [{ verbs: W.delete, node: id }],
  PutDocumentByIdMoveToRecycleBin: [{ verbs: W.trash, node: id }],
  PutDocumentByIdMove: [
    { verbs: W.move, node: id },
    { verbs: W.intoTarget, node: { body: ['target', 'id'] } },
  ],
  PostDocumentByIdCopy: [
    { verbs: W.copy, node: id },
    { verbs: W.intoTarget, node: { body: ['target', 'id'] } },
  ],
  PutDocumentSort: [
    { verbs: W.sort, node: { body: ['parent', 'id'] } },
    { verbs: W.sort, node: { body: ['sorting', '*', 'id'] } },
  ],
  PutDocumentByIdSortChildren: [{ verbs: W.sort, node: id }],
  PutDocumentRootSortChildren: [{ verbs: W.sort, node: 'root' }],
  GetDocumentByIdPublicAccess: [{ verbs: [D.PublicAccess], node: id }],
  PostDocumentByIdPublicAccess: [{ verbs: W.publicAccess, node: id }],
  PutDocumentByIdPublicAccess: [{ verbs: W.publicAccess, node: id }],
  DeleteDocumentByIdPublicAccess: [{ verbs: W.publicAccess, node: id }],
  PutDocumentByIdDomains: [{ verbs: W.domains, node: id }],
  PostDocumentVersionByIdRollback: [{ verbs: W.rollback, node: { version: 'id' } }],
  PostDocumentBlueprintFromDocument: [
    { verbs: [D.Read, D.Create], node: { body: ['document', 'id'] } },
  ],
  DeleteRecycleBinDocument: [{ verbs: W.emptyBin, node: 'bin' }],
  DeleteRecycleBinDocumentById: [{ verbs: W.delete, node: 'bin' }],
  PutRecycleBinDocumentByIdRestore: [{ verbs: W.restore, node: 'bin' }],
  GetRecycleBinDocumentByIdOriginalParent: [{ verbs: [D.Read], node: 'bin' }],
}

/**
 * Media and Library verbs are the groups' fallback ones (neither has per-node permissions),
 * on top of the start-node path checks on the nodes a rule names. Trees and
 * items stay open to pickers, as for documents.
 */
interface TreeRule {
  verbs: readonly string[]
  nodes: readonly NodeRef[]
}

const MEDIA_RULES: Record<string, TreeRule> = {
  GetMediaById: { verbs: [M.Read], nodes: [id] },
  // As for documents above. `id` is a query parameter here and omitting it means
  // the root, so the rule says so rather than leaving the absent case unchecked.
  GetCollectionMedia: { verbs: [M.Read], nodes: [{ query: 'id', orRoot: true }] },
  GetMediaByIdAuditLog: { verbs: [M.Read], nodes: [id] },
  GetMediaByIdReferencedBy: { verbs: [M.Read], nodes: [id] },
  GetMediaByIdReferencedDescendants: { verbs: [M.Read], nodes: [id] },
  GetRecycleBinMediaByIdOriginalParent: { verbs: [M.Read], nodes: ['bin'] },
  PutMediaById: { verbs: [M.Update], nodes: [id] },
  PutMediaByIdValidate: { verbs: [M.Update], nodes: [id] },
  DeleteMediaById: { verbs: [M.Update], nodes: [id] },
  PutMediaByIdMove: { verbs: [M.Update], nodes: [id, { body: ['target', 'id'] }] },
  PutMediaByIdMoveToRecycleBin: { verbs: [M.Update], nodes: [id] },
  PutMediaByIdSortChildren: { verbs: [M.Update], nodes: [id] },
  PostMedia: { verbs: [M.Update], nodes: [{ body: ['parent', 'id'] }] },
  PostMediaValidate: { verbs: [M.Update], nodes: [{ body: ['parent', 'id'] }] },
  PutMediaSort: {
    verbs: [M.Update],
    nodes: [{ body: ['parent', 'id'] }, { body: ['sorting', '*', 'id'] }],
  },
  PutMediaRootSortChildren: { verbs: [M.Update], nodes: ['root'] },
  DeleteRecycleBinMedia: { verbs: [M.Update], nodes: ['bin'] },
  DeleteRecycleBinMediaById: { verbs: [M.Update], nodes: ['bin'] },
  PutRecycleBinMediaByIdRestore: { verbs: [M.Update], nodes: ['bin'] },
}

/**
 * The element and element folder verbs each Library operation needs, held in
 * the groups' fallback permissions: the Library operations' own table (story 361);
 * and the places it names, each within the caller's Library folder (story 635).
 */
const parent: NodeRef = { body: ['parent', 'id'] }
const target: NodeRef = { body: ['target', 'id'] }
const ELEMENT_RULES: Record<string, TreeRule> = {
  GetElementById: { verbs: L.read, nodes: [id] },
  GetElementBatch: { verbs: L.read, nodes: [{ queries: 'id' }] },
  GetElementByIdPublished: { verbs: L.read, nodes: [id] },
  GetElementByIdAuditLog: { verbs: L.read, nodes: [id] },
  GetElementByIdReferencedBy: { verbs: L.read, nodes: [id] },
  GetElementVersion: { verbs: L.read, nodes: [{ query: 'elementId' }] },
  GetElementVersionById: { verbs: L.read, nodes: [{ version: 'id' }] },
  GetRecycleBinElementByIdOriginalParent: { verbs: L.read, nodes: ['bin'] },
  PostElement: { verbs: L.create, nodes: [parent] },
  PostElementValidate: { verbs: L.create, nodes: [parent] },
  PutElementById: { verbs: L.save, nodes: [id] },
  PutElementByIdValidate: { verbs: L.save, nodes: [id] },
  PutElementVersionByIdPreventCleanup: { verbs: L.save, nodes: [{ version: 'id' }] },
  PostElementCreateAndPublish: { verbs: L.createAndPublish, nodes: [parent] },
  PutElementByIdUpdateAndPublish: { verbs: L.saveAndPublish, nodes: [id] },
  PutElementByIdPublish: { verbs: L.publish, nodes: [id] },
  PutElementByIdUnpublish: { verbs: L.unpublish, nodes: [id] },
  DeleteElementById: { verbs: L.delete, nodes: [id] },
  PutElementByIdMoveToRecycleBin: { verbs: L.trash, nodes: [id] },
  PutElementByIdMove: { verbs: L.move, nodes: [id, target] },
  PostElementByIdCopy: { verbs: L.copy, nodes: [id, target] },
  PostElementVersionByIdRollback: { verbs: L.rollback, nodes: [{ version: 'id' }] },
  DeleteRecycleBinElementById: { verbs: L.delete, nodes: ['bin'] },
  PutRecycleBinElementByIdRestore: { verbs: L.restore, nodes: ['bin'] },
  DeleteRecycleBinElement: { verbs: L.emptyBin, nodes: ['bin'] },
  GetElementFolderById: { verbs: L.read, nodes: [id] },
  GetElementFolderByIdReferencedDescendants: { verbs: L.read, nodes: [id] },
  GetRecycleBinElementFolderByIdOriginalParent: { verbs: L.read, nodes: ['bin'] },
  PostElementFolder: { verbs: L.createFolder, nodes: [parent] },
  PutElementFolderById: { verbs: L.renameFolder, nodes: [id] },
  DeleteElementFolderById: { verbs: L.deleteFolder, nodes: [id] },
  PutElementFolderByIdMoveToRecycleBin: { verbs: L.trashFolder, nodes: [id] },
  DeleteRecycleBinElementFolderById: { verbs: L.delete, nodes: ['bin'] },
  PutElementFolderByIdMove: { verbs: L.moveFolder, nodes: [id, target] },
  PutRecycleBinElementFolderByIdRestore: { verbs: L.restore, nodes: ['bin'] },
}

/** Values at `path` in `body`; `*` walks every element of an array. A missing or null step means the root. */
/** The blueprints and folders an operation works on, each within the caller's blueprint start. */
const BLUEPRINT_RULES: Record<string, readonly NodeRef[]> = {
  GetDocumentBlueprintById: [id],
  GetDocumentBlueprintByIdAuditLog: [id],
  GetDocumentBlueprintByIdScaffold: [id],
  PutDocumentBlueprintById: [id],
  DeleteDocumentBlueprintById: [id],
  PutDocumentBlueprintByIdMove: [id, { body: ['target', 'id'] }],
  PostDocumentBlueprint: [{ body: ['parent', 'id'] }],
  PostDocumentBlueprintFromDocument: [{ body: ['parent', 'id'] }],
  GetDocumentBlueprintFolderById: [id],
  PostDocumentBlueprintFolder: [{ body: ['parent', 'id'] }],
  PutDocumentBlueprintFolderById: [id],
  DeleteDocumentBlueprintFolderById: [id],
  PutDocumentBlueprintFolderByIdMove: [id, { body: ['target', 'id'] }],
}

function pick(body: unknown, path: readonly string[]): Array<string | null> {
  let current: unknown[] = [body]
  for (const step of path) {
    const next: unknown[] = []
    for (const value of current) {
      if (value === null || value === undefined) {
        next.push(null)
        continue
      }
      if (step === '*') {
        if (Array.isArray(value)) next.push(...value)
      } else next.push((value as Record<string, unknown>)[step] ?? null)
    }
    current = next
  }
  return current.map((v) => (typeof v === 'string' ? v : null))
}

function culturesIn(body: unknown): string[] {
  const b = (body ?? {}) as Record<string, unknown>
  const out: string[] = []
  for (const field of ['cultures', 'culturesToPublish'])
    if (Array.isArray(b[field]))
      out.push(...((b[field] as unknown[]).filter((c) => typeof c === 'string') as string[]))
  if (Array.isArray(b.publishSchedules))
    for (const schedule of b.publishSchedules as Array<Record<string, unknown>>)
      if (typeof schedule?.culture === 'string') out.push(schedule.culture)
  return out
}

/** Whether the user may work in every culture named. */
export function hasCultureAccess(principal: Principal, cultures: readonly string[]): boolean {
  if (principal.hasAccessToAllLanguages) return true
  const allowed = new Set(principal.languages.map((l) => l.toLowerCase()))
  return cultures.every((c) => allowed.has(c.toLowerCase()))
}

/** Root and the recycle bin are reached only with root access, and hold the groups' default verbs. */
const fixedPlaceAllows = (start: StartNodes, principal: Principal, verbs: readonly string[]) => {
  if (!start.root) return false
  const granted = permissionsForPath(principal.groups, [])
  return verbs.every((v) => granted.has(v))
}

/**
 * Whether someone is given the whole of a tree, so that an item whose place can't be found is the
 * handler's to answer; to anyone else it is refused (story 988). For pages, by a group that holds
 * the verbs and sets none on a page of its own.
 */
const givenWhole = (start: StartNodes, principal: Principal, verbs?: readonly string[]): boolean =>
  start.root &&
  (verbs === undefined ||
    verbs.every((verb) =>
      principal.groups.some((g) => g.granular.size === 0 && g.defaults.includes(verb)),
    ))

async function resolveKeys(
  ref: NodeRef,
  params: Readonly<Record<string, string>>,
  url: URL,
  body: () => Promise<unknown>,
  nodes: NodeLookup,
): Promise<Array<string | 'root' | 'bin'>> {
  if (ref === 'root' || ref === 'bin') return [ref]
  if ('param' in ref) return params[ref.param] ? [params[ref.param] as string] : []
  if ('query' in ref) {
    const value = url.searchParams.get(ref.query)
    if (value) return [value]
    // An absent parameter means the root for an operation that says so, rather
    // than nothing to check — otherwise omitting it is how the check is skipped.
    return ref.orRoot ? ['root'] : []
  }
  if ('queries' in ref) return url.searchParams.getAll(ref.queries)
  if ('version' in ref) {
    const version = params[ref.version]
    // One that is nowhere stands for itself, and has no place.
    return version ? [(await nodes.versionDocument(version)) ?? version] : []
  }
  return pick(await body(), ref.body).map((key) => key ?? 'root')
}

/**
 * Keys the caller is denied Read on as children of a parent they can read. A
 * child can only lose what its parent grants by an explicit setting on the child
 * itself, so the candidates are the nodes the caller's groups set explicitly; a
 * candidate that is not a child of this parent filters nothing.
 */
export function deniedChildren(principal: Principal, parentChain: readonly string[]): string[] {
  const candidates = new Set(principal.groups.flatMap((g) => [...g.granular.keys()]))
  return [...candidates].filter(
    (key) => !permissionsForPath(principal.groups, [...parentChain, key]).has(D.Read),
  )
}

/** Whether the caller may read a document's draft, as opening it asks: Content, Pages, its path, and Read on it. */
export async function canReadDocument(
  principal: Principal,
  key: string,
  nodes: NodeLookup,
): Promise<boolean> {
  const node = (await nodes.documents([key])).get(key.toLowerCase())
  return node !== undefined && canReadDocumentAt(principal, node.chain, node.trashed)
}

/** `canReadDocument` for a document whose place is known: its ancestors' keys then its own. Pure. */
export function canReadDocumentAt(
  principal: Principal,
  chain: readonly string[],
  trashed = false,
): boolean {
  return hasSection(principal, 'pages') && readsDocumentAt(principal, chain, trashed)
}

/**
 * `canReadDocumentAt` without asking for Pages: for a page someone was given in another way, such
 * as a translation job shared with them. Pure.
 */
export function readsDocumentAt(
  principal: Principal,
  chain: readonly string[],
  trashed = false,
): boolean {
  if (!hasSection(principal, 'site')) return false
  if (!hasPathAccess(principal.startNodes.document, chain, trashed)) return false
  return permissionsForPath(principal.groups, chain).has(D.Read)
}

/** The kinds of node a person changes: pages, media, Library items and blueprints. */
export type ChangeKind = 'document' | 'media' | 'element' | 'blueprint'

/** What a change does to a node, in words every kind shares (story 650). */
export type ChangeAct =
  | 'read'
  | 'create'
  | 'update'
  | 'publish'
  | 'unpublish'
  | 'move'
  /** Where a moved node lands. */
  | 'into'
  | 'sort'
  | 'delete'
  /** Who may see a page. */
  | 'access'

/** The areas each kind needs, every set by any one of its areas: as `sectionRequirements` asks. */
const KIND_SECTIONS: Record<ChangeKind, readonly Sections[]> = {
  document: [PAGES],
  media: [MEDIA],
  element: [LIBRARY],
  blueprint: [BLUEPRINTS],
}

/** The verbs each act needs, per kind: media has one, a blueprint none beyond its place. */
const KIND_VERBS: Record<ChangeKind, Partial<Record<ChangeAct, readonly string[]>>> = {
  document: {
    read: [D.Read],
    create: [D.Create],
    update: [D.Update],
    publish: [D.Publish],
    unpublish: [D.Unpublish],
    move: [D.Move],
    into: [D.Create],
    sort: [D.Sort],
    delete: [D.Delete],
    access: [D.PublicAccess],
  },
  media: {
    read: [M.Read],
    create: [M.Update],
    update: [M.Update],
    move: [M.Update],
    into: [M.Update],
    sort: [M.Update],
    delete: [M.Update],
  },
  element: {
    read: [E.Read],
    create: [E.Create],
    update: [E.Update],
    publish: [E.Publish],
    unpublish: [E.Unpublish],
    move: [E.Move],
    into: [E.Move],
    sort: [E.Update],
    delete: [E.Delete],
  },
  blueprint: {},
}

/** Where a person's work of a kind starts. Pure. */
export function startOf(principal: Principal, kind: ChangeKind): StartNodes {
  if (kind === 'document') return principal.startNodes.document
  if (kind === 'media') return principal.startNodes.media
  if (kind === 'element') return principal.startNodes.element
  return principal.startNodes.blueprint ?? NO_START
}

/** The verbs a person holds on a node of a kind: per place for pages, group-wide for the rest. Pure. */
export function grantedOn(
  principal: Principal,
  kind: ChangeKind,
  chain: readonly string[],
): ReadonlySet<string> {
  return kind === 'document'
    ? permissionsForPath(principal.groups, chain)
    : fallbackPermissions(principal.groups)
}

/**
 * Whether a person may make a change to a node of a kind at a place, its ancestors' keys
 * then its own: the kind's areas, its start place and the verbs each act needs. What a
 * direct write and a workspace's merge both ask (story 650). Pure.
 */
export function mayChangeAt(
  principal: Principal,
  kind: ChangeKind,
  chain: readonly string[],
  acts: readonly ChangeAct[],
  trashed = false,
): boolean {
  if (!KIND_SECTIONS[kind].every((set) => set.some((s) => hasSection(principal, s)))) return false
  if (!hasPathAccess(startOf(principal, kind), chain, trashed)) return false
  const granted = grantedOn(principal, kind, chain)
  return acts.every((act) => (KIND_VERBS[kind][act] ?? []).every((v) => granted.has(v)))
}

/**
 * Whether the caller holds every verb on a document at a place, its ancestors'
 * keys then its own, with Content as well as Pages: what reading one in a workspace
 * or a translation asks (story 380). Pure.
 */
export function mayDocumentAt(
  principal: Principal,
  chain: readonly string[],
  verbs: readonly string[],
): boolean {
  if (!hasSection(principal, 'site') || !hasSection(principal, 'pages')) return false
  if (!hasPathAccess(startOf(principal, 'document'), chain, false)) return false
  const granted = grantedOn(principal, 'document', chain)
  return verbs.every((v) => granted.has(v))
}

/**
 * What a token exchanged through a provider may not do (story 364): set or
 * reset a password, change two-factor sign-in, or make an API key, any of
 * which would outlast its fifteen minutes.
 */
export const EXCHANGE_REFUSED_OPERATIONS: ReadonlySet<string> = new Set([
  'PostUserCurrentChangePassword',
  'PostUserByIdChangePassword',
  'PostUserByIdResetPassword',
  'PostUserCurrent2faByProviderName',
  'DeleteUserCurrent2faByProviderName',
  'DeleteUserById2faByProviderName',
  'PostUserByIdClientCredentials',
])

const NO_START: StartNodes = { root: false, keys: [] }

/** Whether a page may be started from every blueprint: someone given no folder of them is not limited to one. Pure. */
export const startsFromAny = (start: StartNodes): boolean => start.root || start.keys.length === 0

/** Evaluates the operation's section requirements, then its node rules. */
export async function authorize(
  operation: OperationInfo,
  params: Readonly<Record<string, string>>,
  request: Request,
  principal: Principal,
  nodes: NodeLookup | undefined,
): Promise<boolean> {
  if (principal.viaExchange && EXCHANGE_REFUSED_OPERATIONS.has(operation.operationId)) return false
  const sections = sectionsOf(principal)
  for (const requirement of sectionRequirements(operation)) {
    if (requirement === 'admin') {
      if (!principal.isAdmin) return false
    } else if (!requirement.some((s) => sections.has(s))) return false
  }
  // Administrators are not exempt: their group holds every verb and the root, as in Umbraco
  if (!nodes) return true

  const held = await nodes.inWorkspace?.(request, principal, operation)
  const reads = operation.method === 'get'
  type Trees = 'documents' | 'media' | 'elements' | 'blueprints'
  /** Where each node is: in the workspace a request is in, and for a change in Main as well. */
  const placesOf = async (tree: Trees, keys: readonly string[]) => {
    const wanted = keys.filter((key) => key !== 'root' && key !== 'bin')
    const found = [await (held ?? nodes)[tree](wanted)]
    if (held && !reads) found.push(await nodes[tree](wanted))
    return (key: string) => found.flatMap((places) => places.get(key.toLowerCase()) ?? [])
  }
  /** Every page below one, in the same places. */
  const branchOf = async (key: string) => [
    ...(await (held ?? nodes).documentDescendants(key)),
    ...(held && !reads ? await nodes.documentDescendants(key) : []),
  ]

  const url = new URL(request.url)
  let parsed: Promise<unknown> | undefined
  const body = () => {
    parsed ??= request
      .clone()
      .json()
      .catch(() => undefined)
    return parsed
  }

  for (const rule of DOCUMENT_RULES[operation.operationId] ?? []) {
    const start = startOf(principal, 'document')
    const keys = await resolveKeys(rule.node, params, url, body, held ?? nodes)
    const at = await placesOf('documents', keys)
    for (const key of keys) {
      if (key === 'root' || key === 'bin') {
        if (!fixedPlaceAllows(start, principal, rule.verbs)) return false
        continue
      }
      const places = at(key)
      if (places.length === 0) {
        if (!givenWhole(start, principal, rule.verbs)) return false
        continue
      }
      for (const target of rule.branch ? [...places, ...(await branchOf(key))] : places) {
        if (!hasPathAccess(start, target.chain, target.trashed)) return false
        const granted = grantedOn(principal, 'document', target.chain)
        if (rule.verbs.every((v) => granted.has(v))) continue
        const act = rule.branch ? undefined : APPROVED_IN_WORKSPACE[operation.operationId]
        const approved =
          act !== undefined &&
          granted.has(D.Update) &&
          nodes.approvedHere !== undefined &&
          (await nodes.approvedHere(request, principal, key, act))
        if (!approved) return false
      }
    }
    if (rule.cultures && !hasCultureAccess(principal, culturesIn(await body()))) return false
  }

  const fallback = fallbackPermissions(principal.groups)
  /** Whether every node a rule names is within `start`; the root and the bin need all of it. */
  const within = async (start: StartNodes, refs: readonly NodeRef[], tree: Trees) => {
    for (const ref of refs) {
      const keys = await resolveKeys(ref, params, url, body, held ?? nodes)
      const at = await placesOf(tree, keys)
      for (const key of keys) {
        if (key === 'root' || key === 'bin') {
          if (!start.root) return false
          continue
        }
        const places = at(key)
        // Of a list, the handler leaves out those they may not open, and those with no place.
        if (typeof ref === 'object' && 'queries' in ref) continue
        if (places.length === 0 && !givenWhole(start, principal)) return false
        if (!places.every((node) => hasPathAccess(start, node.chain, node.trashed))) return false
      }
    }
    return true
  }

  const element = ELEMENT_RULES[operation.operationId]
  if (element) {
    if (!element.verbs.every((v) => fallback.has(v))) return false
    if (!(await within(startOf(principal, 'element'), element.nodes, 'elements'))) return false
  }

  for (const ref of BLUEPRINT_RULES[operation.operationId] ?? []) {
    const start = startOf(principal, 'blueprint')
    if (operation.operationId === 'GetDocumentBlueprintByIdScaffold' && startsFromAny(start)) break
    const keys = await resolveKeys(ref, params, url, body, held ?? nodes)
    const at = await placesOf('blueprints', keys)
    for (const key of keys) {
      if (key === 'root') {
        if (!start.root) return false
        continue
      }
      const places = at(key)
      if (places.length === 0 && !givenWhole(start, principal)) return false
      if (!places.every((node) => hasPathAccess(start, node.chain, false))) return false
    }
  }

  const media = MEDIA_RULES[operation.operationId]
  if (media) {
    if (!media.verbs.every((v) => fallback.has(v))) return false
    if (!(await within(startOf(principal, 'media'), media.nodes, 'media'))) return false
  }
  return true
}
