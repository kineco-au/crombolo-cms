/**
 * A change moved from one site to another (story 383). Exported, it is a change
 * bundle: its identity, the changes it needs, each file and page it touched as
 * they stood before and after, and the media files it added or replaced.
 * Staged, it is a workspace on the target holding it, made for it and edited by
 * nobody, served at the workspace's address. Applied, it is that workspace's
 * merge (story 380): only what the change altered is written, a field the target
 * changed since is a conflict, and a refused apply changes nothing and leaves
 * the workspace for the conflict to be settled in. docs/changes.md.
 */

import type { Principal } from '@crombolo/api-management/domain'
import { REMOVED_PAGE_PREFIX } from '@crombolo/content'
import type { DocumentAggregate } from '@crombolo/core'
import {
  isFileObjectKey,
  normaliseUuid,
  ObjectTypes,
  templateKeyFor,
  validationPath,
} from '@crombolo/core'
import {
  ACCESS_PREFIX,
  appliedWith,
  ChangeRepository,
  ChangeSourceRepository,
  ComponentRepository,
  type ContentKind,
  type Db,
  DbDate,
  DictionaryRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  fromDbBool,
  LEFT_OUT_PREFIX,
  ORDER_PREFIX,
  type PageAccess,
  type PagePlace,
  PLACE_PREFIX,
  PublicAccessRepository,
  pageAccess,
  SCHEDULE_PREFIX,
  SIBLINGS_PREFIX,
  SITE_DICTIONARY_FILE,
  SiteFileRepository,
  TransferRunRepository,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import {
  type BundleNode,
  type ChangeBundle,
  type ChangeBundleFile,
  type ChangeBundlePage,
  type ChangeExtension,
  type ChangeOrder,
  type ChangePageState,
  type ChangeValue,
  loadBundle,
  type PageSchedule,
} from '@crombolo/transfer'
import { fileClass } from './adapters/change-recording.ts'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import {
  readDictionaryLines,
  WORKSPACE_DICTIONARY,
  writeDictionaryLines,
} from './adapters/workspace-dictionary.ts'
import {
  checkVersions,
  extensionsNamed,
  type InstalledExtension,
  itemsCarried,
} from './extension-versions.ts'
import { GROUPS_NEED_ADMINISTRATOR, mayChangeGroups } from './group-files.ts'
import type { MediaFileStore } from './media-files.ts'
import { groupLackingAt, groupsNotLookedUp } from './members-remote.ts'
import type { WorkspaceMerging } from './node-operations.ts'
import { readUdt, type UdtItem } from './udt.ts'

type PageKind = ChangeBundlePage['kind']
const PAGE_KINDS: readonly PageKind[] = ['document', 'media', 'element', 'blueprint']
const isPageKind = (kind: string): kind is PageKind => (PAGE_KINDS as string[]).includes(kind)

/** A page, media item, Library item or blueprint as a site bundle carries it (story 399). */
export interface SitePage {
  kind: PageKind
  parentKey: string | null
  contentTypeKey: string
  contentTypeAlias: string
  componentKey: string | null
  state: ChangePageState
}

/** A site's items, by key: each file's text, and each page as it stands. */
export interface SiteSnapshot {
  files: Record<string, string>
  pages: Record<string, SitePage>
}

/** What staging a site bundle did, or would do with `check`. */
export type SiteStageOutcome =
  | {
      ok: true
      workspace: Workspace | undefined
      skipped: string[]
      conflicts: ChangeConflict[]
      pages: Array<{ key: string; name: string; action: string }>
      files: Array<{ path: string; class: string }>
      /** What the bundle carries that this does not stage, by its path in the bundle. */
      leftOut: string[]
    }
  | { ok: false; status: number; code: string; title: string; detail?: string }

/** Story 434: the step staging a page was at, said when it fails. */
type StagingStep =
  | 'read'
  | 'make'
  | 'change'
  | 'publish'
  | 'unpublish'
  | 'move'
  | 'place'
  | 'delete'

const STEP_WORDS: Record<StagingStep, string> = {
  read: 'staged',
  make: 'made',
  change: 'changed',
  publish: 'published',
  unpublish: 'unpublished',
  move: 'moved',
  place: 'put in its place among its siblings',
  delete: 'deleted',
}

/** A bundle's section path as a workspace keeps its files; undefined for one not staged. */
export function siteFileKey(path: string): string | undefined {
  if (path.startsWith('schema/') || path.startsWith('components/') || path.startsWith('scripts/'))
    return path
  if (path.startsWith('styles/')) return `stylesheets/${path.slice('styles/'.length)}`
  return undefined
}

/** Where a whole site's bundle carries its dictionary. */
export const SITE_DICTIONARY = 'dictionary.udt'

/** A bundle's dictionary as a workspace keeps it, an item a line; undefined when it is not one. Pure. */
export function siteDictionaryLines(udt: string): string | undefined {
  const tree = readUdt(udt)
  if (!tree) return undefined
  const flat: Array<{
    key: string
    name: string
    parentKey: string | null
    translations: UdtItem['translations']
  }> = []
  const walk = (item: UdtItem, parentKey: string | null) => {
    flat.push({
      key: normaliseUuid(item.key),
      name: item.name,
      parentKey,
      translations: item.translations,
    })
    for (const child of item.children) walk(child, normaliseUuid(item.key))
  }
  for (const item of tree) walk(item, null)
  return writeDictionaryLines(flat)
}

/**
 * Story 402: a bundle's dictionary as this site would hold it. An item whose key the site
 * has not got is matched to the site's item of the same name, as `dictionary import`
 * matches a file's; a translation for a language the site lacks is dropped, and named in
 * `dropped`. Pure.
 */
export function fitDictionary(
  lines: string,
  site: ReadonlyArray<{ key: string; name: string }>,
  languages: ReadonlySet<string>,
): { lines: string; dropped: string[] } {
  const keys = new Set(site.map((i) => normaliseUuid(i.key)))
  const byName = new Map(site.map((i) => [i.name, normaliseUuid(i.key)]))
  const items = readDictionaryLines(lines)
  const renamed = new Map<string, string>()
  for (const item of items) {
    const key = normaliseUuid(item.key)
    const named = byName.get(item.name)
    renamed.set(key, !keys.has(key) && named ? named : key)
  }
  const dropped: string[] = []
  const fitted = items.map((item) => ({
    key: renamed.get(normaliseUuid(item.key)) as string,
    name: item.name,
    parentKey: item.parentKey
      ? (renamed.get(normaliseUuid(item.parentKey)) ?? normaliseUuid(item.parentKey))
      : null,
    translations: item.translations.filter((t) => {
      if (languages.has(t.isoCode.toLowerCase())) return true
      dropped.push(`dictionary: ${item.name} (${t.isoCode})`)
      return false
    }),
  }))
  return { lines: writeDictionaryLines(fitted), dropped }
}

/**
 * Story 402: the dictionary staged, measured item by item: what the base has and the
 * bundle lacks keeps the base's line, unless `prune`, so nothing is deleted unasked. Pure.
 */
export function stagedDictionary(bundle: string, base: string | null, prune: boolean): string {
  if (prune || base === null) return bundle
  const items = readDictionaryLines(bundle)
  const carried = new Set(items.map((i) => normaliseUuid(i.key)))
  for (const item of readDictionaryLines(base))
    if (!carried.has(normaliseUuid(item.key))) items.push(item)
  return writeDictionaryLines(items)
}

/** A bundle's node as the state a change carries. Pure. */
export function siteStateOf(node: BundleNode): ChangePageState {
  const invariant = node.variants.find((v) => v.culture === null) ?? node.variants[0]
  const names: Record<string, string> = {}
  for (const v of node.variants) if (v.culture) names[v.culture] = v.name
  return {
    name: invariant?.name ?? '',
    values: node.values.map((v) => ({
      alias: v.property,
      culture: v.culture,
      segment: v.segment,
      ...(v.environment ? { environment: v.environment } : {}),
      value: v.value,
    })),
    ...(Object.keys(names).length > 0 ? { names } : {}),
    published: node.variants.some((v) => v.published),
  }
}

/** Whether two page states are the same, field by field, with the same place. Pure. */
const samePage = (a: SitePage, b: SitePage) =>
  a.parentKey === b.parentKey &&
  a.state.published === b.state.published &&
  JSON.stringify([...fieldsOf(a.state)].sort()) === JSON.stringify([...fieldsOf(b.state)].sort())

/** Story 458: the kind of a change bundle sent back to where a staged change was made. */
export const SENT_BACK = 'send-back'

/** One thing a change could not do on this site, in the words it is shown in. */
export interface ChangeConflict {
  change: string
  item: string
  says: string
}

export interface StageOutcome {
  workspace: Workspace | undefined
  /** Changes this site already holds, which were skipped. */
  skipped: string[]
  conflicts: ChangeConflict[]
  /** Story 403: refused before anything was staged; `conflicts` names what it needs. */
  refused?: boolean
  /** Story 460: what is staged as it comes but should be known, such as a group this site lacks. */
  notes?: ChangeConflict[]
  /** Story 462: staged, it waits for this site to run the extension version a change names. */
  waiting?: ChangeConflict[]
}

export type ApplyOutcome =
  | { ok: true; skipped: string[]; changeId: string | null }
  | {
      ok: false
      skipped: string[]
      conflicts: ChangeConflict[]
      /** Where the change waits, for the conflict to be settled and merged. */
      workspace: string | null
    }

export interface ChangeTransferOptions {
  db: Db
  repository: DocumentRepositoryOptions
  /** What this site calls itself, written into what it exports. */
  siteName: () => string
  media: MediaFileStore
  schema: () =>
    | {
        snapshot(workspaceId: number): Promise<void>
        build(workspace: WorkspaceScope): Promise<void>
        /** Story 399: a file as Shared has it now, and every file it has. */
        textNow?(key: string): Promise<string | null>
        copiedNow?(): Promise<Map<string, string>>
        /** Story 493: brings the list of the site's files to the disk before it is read. */
        reconcile?(): Promise<boolean>
        /** Story 458: the files a workspace's merge finds in conflict, with each one's base. */
        plan?(workspaceId: number): Promise<{
          conflicts: ReadonlyArray<{ path: string; definition: boolean; base: string | null }>
        }>
      }
    | undefined
  merge: () => WorkspaceMerging | undefined
  /** Story 425: whether the site takes its content only by a change, so nobody reorders here. */
  locked?: () => boolean
  /** Story 405: whether user groups are defined outside the site, so a change carrying one is refused. */
  groupsManaged?: () => boolean
  /** Story 460: the member groups a rule here may name; by default the site's own. */
  memberGroups?: () => Promise<readonly string[]>
  /** Story 494: the site that holds the members, where another does. */
  membersHeldAt?: () => string | undefined
  /** Story 462: the extensions installed here, by id; none when not given. */
  installed?: () => ReadonlyMap<string, InstalledExtension>
}

const fieldOf = (v: {
  alias: string
  culture: string | null
  segment: string | null
  environment?: string | null
}) => `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}|${v.environment ?? ''}`
/** A field as a staged change names it, as a workspace's merge does: no empty environment. */
const mergeFieldOf = (field: string) => (field.startsWith('@') ? field : field.replace(/\|$/, ''))
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const MEDIA_URL = /\/media\/[^"'\s?#\\]+/g
const UUID = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi

function stateOf(doc: DocumentAggregate): ChangePageState {
  const invariant = doc.variants.find((v) => v.culture === null) ?? doc.variants[0]
  const names: Record<string, string> = {}
  for (const v of doc.variants) if (v.culture) names[v.culture] = v.name
  return {
    name: invariant?.name ?? '',
    values: doc.values.map((v) => ({
      alias: v.alias,
      culture: v.culture,
      segment: v.segment,
      ...(v.environment ? { environment: v.environment } : {}),
      value: v.value,
    })),
    ...(Object.keys(names).length > 0 ? { names } : {}),
    published: doc.published,
  }
}

/**
 * Story 411: a page's place as its change recorded it, over the states read back, which
 * name where the page is now: whether it was published, and where it was moved from.
 */
function placeOn(page: ChangeBundlePage, place: { before: PagePlace; after: PagePlace }) {
  if (page.before) page.before.published = place.before.published
  if (page.after) page.after.published = place.after.published
  if (place.before.parentKey !== place.after.parentKey || place.before.trashed) {
    page.parentKey = place.after.parentKey
    page.beforeParentKey = place.before.parentKey
  }
  if (place.before.trashed) page.restored = true
}

/** Every field of a page's state, values and names alike, by one key. */
function fieldsOf(state: ChangePageState | null): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (!state) return out
  out.set('@name', state.name)
  for (const [culture, name] of Object.entries(state.names ?? {})) out.set(`@name:${culture}`, name)
  for (const v of state.values) out.set(fieldOf(v), v.value)
  // Story 460: who may see it, where the change touched it.
  if (state.access !== undefined)
    out.set(ACCESS_FIELD, state.access === null ? null : pageAccess(state.access))
  // Story 464: its template, by alias, where the change carries it.
  if (state.template !== undefined) out.set(TEMPLATE_FIELD, state.template)
  return out
}

/** Story 460: who may see a page, as a field of its state. */
const ACCESS_FIELD = '@access'

/** Story 464: a page's template, as a field of its state: its alias, or `null` for none. */
const TEMPLATE_FIELD = '@template'

/** The kinds of page a template renders. */
const TEMPLATED: ReadonlySet<PageKind> = new Set(['document', 'blueprint'])

/** A view's path, as a change or a workspace carries it, for a template's alias. */
const viewPaths = (alias: string) => [`components/${alias}.tsx`, `components/${alias}.ts`]

/** A field as a conflict names it to a person. */
const fieldSaid = (field: string) =>
  field === ACCESS_FIELD
    ? 'who may see it'
    : field === TEMPLATE_FIELD
      ? 'its template'
      : (field.split('|')[0] as string)

/** A File's upload (story 450), carried beside the media files under its own key. */
const FILE_OBJECT = /files\/[0-9a-f-]{36}\/\d+\/[^"'\s?#\\]+/g
/** The media files and File uploads a page's state names, which its change carries. Pure. */
export const carriedFilesIn = (state: Pick<ChangePageState, 'values'> | null) => {
  const text = JSON.stringify(state?.values ?? [])
  return new Set([...(text.match(MEDIA_URL) ?? []), ...(text.match(FILE_OBJECT) ?? [])])
}
/** The store key a carried file is kept under: a media URL's, or a File upload's own. */
const carriedKey = (media: MediaFileStore, url: string) =>
  isFileObjectKey(url) ? url : media.key(url)

/** Why a change cannot be exported, as the remote says it. */
export class ChangeExportRefused extends Error {
  constructor(
    readonly code: 'bundle-before-files',
    readonly title: string,
    readonly detail: string,
  ) {
    super(title)
  }
}

export function createChangeTransfer(options: ChangeTransferOptions) {
  const { db } = options
  const installed = () => options.installed?.() ?? new Map<string, InstalledExtension>()
  /** Story 462: the extensions owning what a change carries, at the version it was made with. */
  const namedFor = (change: Pick<ChangeBundle, 'pages' | 'files'>, at?: Date) =>
    extensionsNamed(db, installed(), itemsCarried(change).keys(), at)
  const repo = (kind: PageKind, workspace?: number) =>
    new DocumentRepository(db, {
      ...options.repository,
      ...(workspace === undefined ? {} : { workspace }),
    }).ofKind(kind as ContentKind)

  async function stateAt(kind: PageKind, eventId: number | null) {
    if (eventId === null) return null
    const found = await repo(kind).atVersion(String(eventId))
    if (!found) return null
    if (!TEMPLATED.has(kind)) return found.document
    // Story 464: the template the page had at that version, which `atVersion` reads as now.
    const version = await db.q
      .selectFrom('document_version as dv')
      .leftJoin('node as tn', 'tn.id', 'dv.template_id')
      .select('tn.unique_id as template_key')
      .where('dv.id', '=', eventId)
      .executeTakeFirst()
    if (!version) return found.document
    const componentKey = version.template_key ? normaliseUuid(String(version.template_key)) : null
    return { ...found.document, componentKey }
  }

  /** The change that left a page as this one found it: the one whose event it started from. */
  async function lastChangeOfNode(
    nodeKey: string,
    from: number | null,
    self: string,
  ): Promise<string | null> {
    if (from === null) return null
    const rows = await db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select(['r.change_key', 'c.event_id'])
      .where('c.node_key', '=', nodeKey)
      .where('r.status', '=', 'applied')
      .where('c.event_id', '<=', from)
      .orderBy('c.event_id', 'desc')
      .execute()
    const earlier = rows.find((r) => String(r.change_key) !== self)
    return earlier?.change_key ? String(earlier.change_key) : null
  }

  /** The changes that made the pages and media a state refers to. */
  async function madeBy(states: ReadonlyArray<ChangePageState | null>, self: string) {
    const keys = new Set<string>()
    for (const state of states)
      for (const m of JSON.stringify(state?.values ?? []).match(UUID) ?? [])
        keys.add(normaliseUuid(m))
    if (keys.size === 0) return []
    const rows = await db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select('r.change_key')
      .where('c.node_key', 'in', [...keys])
      .where('c.action', '=', 'create')
      .where('r.status', '=', 'applied')
      .execute()
    return rows.map((r) => String(r.change_key ?? '')).filter((k) => k && k !== self)
  }

  async function mediaBytes(urls: Iterable<string>): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>()
    for (const url of urls) {
      const key = carriedKey(options.media, url)
      const file = key ? await options.media.store.get(key) : undefined
      if (file) out.set(url, new Uint8Array(await file.bytes()))
    }
    return out
  }

  function bundleOf(input: {
    key: string
    name: string | null
    kind: string
    madeBy: string | null
    createdAt: Date
    depends: Iterable<string>
    files: ChangeBundleFile[]
    pages: ChangeBundlePage[]
    orders?: ChangeOrder[]
    includes?: readonly string[]
    /** Story 462: absent only for a site bundle, which names none. */
    extensions?: ChangeExtension[]
    leftOut?: readonly string[]
  }): ChangeBundle {
    const added = new Set<string>()
    for (const page of input.pages) {
      const before = carriedFilesIn(page.before)
      for (const url of carriedFilesIn(page.after)) if (!before.has(url)) added.add(url)
    }
    return {
      key: normaliseUuid(input.key),
      name: input.name,
      kind: input.kind,
      madeBy: input.madeBy,
      createdAt: input.createdAt.toISOString(),
      source: options.siteName(),
      depends: [...new Set(input.depends)].filter((k) => k !== input.key).sort(),
      ...(input.includes && input.includes.length > 0
        ? { includes: [...new Set(input.includes)].sort() }
        : {}),
      ...(input.extensions ? { extensions: input.extensions } : {}),
      ...(input.leftOut && input.leftOut.length > 0 ? { leftOut: [...input.leftOut] } : {}),
      files: input.files,
      pages: input.pages,
      media: [...added].sort(),
      ...(input.orders && input.orders.length > 0 ? { orders: input.orders } : {}),
    }
  }

  /** Story 464: the site's templates' aliases, by key. */
  const templateAliases = async (): Promise<ReadonlyMap<string, string>> =>
    new Map((await new ComponentRepository(db).all()).map((t) => [normaliseUuid(t.key), t.alias]))

  const pageOf = (
    key: string,
    kind: PageKind,
    action: ChangeBundlePage['action'],
    shape: DocumentAggregate,
    before: DocumentAggregate | null,
    after: DocumentAggregate | null,
    lastChange: string | null,
    aliases: ReadonlyMap<string, string>,
  ): ChangeBundlePage => {
    // Story 464: each state names its template by alias, the same on every site.
    const templated = (doc: DocumentAggregate): ChangePageState => ({
      ...stateOf(doc),
      ...(TEMPLATED.has(kind)
        ? {
            template: doc.componentKey
              ? (aliases.get(normaliseUuid(doc.componentKey)) ?? null)
              : null,
          }
        : {}),
    })
    return {
      key: normaliseUuid(key),
      kind,
      action,
      parentKey: shape.parentKey,
      ...(before && after && before.parentKey !== after.parentKey
        ? { beforeParentKey: before.parentKey }
        : {}),
      contentTypeKey: shape.contentTypeKey,
      contentTypeAlias: shape.contentTypeAlias,
      componentKey: shape.componentKey,
      before: before ? templated(before) : null,
      after: after ? templated(after) : null,
      lastChange,
    }
  }

  /** A change made here, as a bundle with the media it carries. */
  async function exportChange(id: string) {
    await options.schema()?.reconcile?.()
    const changes = new ChangeRepository(db)
    const change = await changes.byId(id)
    if (!change) return undefined
    // Story 492: a bundle applied before the site's files were listed recorded none of its own.
    if (
      (change.kind === 'bundle' || change.kind === 'replace') &&
      !(await new SiteFileRepository(db).treeOf(change.id))
    )
      throw new ChangeExportRefused(
        'bundle-before-files',
        'This change was applied from a site file before the files it wrote were recorded, so it cannot be moved as a change',
        'Its pages are recorded and its templates, definitions and stylesheets are not. Move the site file it came from instead, or stage the whole site as a change (`crombolo changes stage`).',
      )
    const files: ChangeBundleFile[] = []
    const items = await changes.itemsOf(change.id, { pages: true })
    const removed = new Map(
      items
        .filter((i) => i.path.startsWith(REMOVED_PAGE_PREFIX) && i.before)
        .map((i) => [
          normaliseUuid(i.path.slice(REMOVED_PAGE_PREFIX.length)),
          JSON.parse(i.before as string),
        ]),
    ) as Map<string, DocumentAggregate>
    // Story 395: a page's schedule, as the change set it.
    const schedules = new Map(
      items
        .filter((i) => i.path.startsWith(SCHEDULE_PREFIX) && i.after !== null)
        .map((i) => [
          normaliseUuid(i.path.slice(SCHEDULE_PREFIX.length)),
          JSON.parse(i.after as string) as PageSchedule,
        ]),
    )
    // Story 460: who may see each page, before and after the change.
    const rules = new Map(
      items
        .filter((i) => i.path.startsWith(ACCESS_PREFIX))
        .map((i) => [
          normaliseUuid(i.path.slice(ACCESS_PREFIX.length)),
          {
            before: JSON.parse(i.before ?? 'null') as PageAccess | null,
            after: JSON.parse(i.after ?? 'null') as PageAccess | null,
          },
        ]),
    )
    // Story 411: where each page stood before and after, and the orders it set.
    const places = new Map(
      items
        .filter((i) => i.path.startsWith(PLACE_PREFIX) && i.before && i.after)
        .map((i) => [
          normaliseUuid(i.path.slice(PLACE_PREFIX.length)),
          {
            before: JSON.parse(i.before as string) as PagePlace,
            after: JSON.parse(i.after as string) as PagePlace,
          },
        ]),
    )
    // Story 425: the order each parent's children stood in when it made or moved a page there.
    const siblings = new Map(
      items
        .filter((i) => i.path.startsWith(SIBLINGS_PREFIX) && i.after)
        .map((i) => [
          i.path.slice(SIBLINGS_PREFIX.length),
          JSON.parse(i.after as string) as string[],
        ]),
    )
    const orders: ChangeOrder[] = items
      .filter((i) => i.path.startsWith(ORDER_PREFIX) && i.before && i.after)
      .map((i) => {
        const parent = i.path.slice(ORDER_PREFIX.length)
        return {
          parentKey: parent === 'root' ? null : parent,
          keys: JSON.parse(i.after as string) as string[],
          before: JSON.parse(i.before as string) as string[],
        }
      })
    const leftOut = items
      .filter((i) => i.path.startsWith(LEFT_OUT_PREFIX))
      .map((i) => i.path.slice(LEFT_OUT_PREFIX.length))
      .sort()
    for (const item of items) {
      if (
        item.path.startsWith(LEFT_OUT_PREFIX) ||
        item.path.startsWith(REMOVED_PAGE_PREFIX) ||
        item.path.startsWith(SCHEDULE_PREFIX) ||
        item.path.startsWith(ACCESS_PREFIX) ||
        item.path.startsWith(PLACE_PREFIX) ||
        item.path.startsWith(SIBLINGS_PREFIX) ||
        item.path.startsWith(ORDER_PREFIX)
      )
        continue
      const versions = await changes.versions(item.path)
      const at = versions.findIndex((v) => v.changeId === change.id)
      const earlier = at > 0 ? versions[at - 1] : undefined
      const earlierChange = earlier ? await changes.byId(earlier.changeId) : undefined
      files.push({
        path: item.path,
        kind: item.kind,
        class: item.class,
        before: item.before,
        after: item.after,
        lastChange: earlierChange?.key ?? null,
      })
    }
    const pages: ChangeBundlePage[] = []
    const depends: string[] = []
    const aliases = await templateAliases()
    for (const row of await new TransferRunRepository(db).changes(change.id)) {
      if (!isPageKind(row.kind)) continue
      const before =
        (await stateAt(row.kind, row.beforeEventId)) ??
        removed.get(normaliseUuid(row.nodeKey)) ??
        null
      const after = row.action === 'recycle' ? null : await stateAt(row.kind, row.eventId)
      const shape = after ?? before
      if (!shape) continue
      const action =
        row.action === 'create' ? 'create' : row.action === 'recycle' ? 'delete' : 'update'
      const schedule = schedules.get(normaliseUuid(row.nodeKey))
      const page = pageOf(
        row.nodeKey,
        row.kind,
        action,
        shape,
        before,
        after,
        await lastChangeOfNode(row.nodeKey, row.beforeEventId, change.key),
        aliases,
      )
      if (page.after && schedule) page.after.schedule = schedule
      const rule = rules.get(normaliseUuid(row.nodeKey))
      if (rule) {
        if (page.before) page.before.access = rule.before
        if (page.after) page.after.access = rule.after
      }
      const place = places.get(normaliseUuid(row.nodeKey))
      if (place) placeOn(page, place)
      if (page.kind === 'document' && (action === 'create' || page.beforeParentKey !== undefined)) {
        const among = siblings.get(page.parentKey ? normaliseUuid(page.parentKey) : 'root')
        if (among) page.siblings = among
      }
      pages.push(page)
      depends.push(...(await madeBy([page.after], change.key)))
      if (page.lastChange && page.action !== 'create') depends.push(page.lastChange)
    }
    for (const f of files) if (f.lastChange) depends.push(f.lastChange)
    const bundle = bundleOf({
      key: change.key,
      name: change.name,
      kind: change.kind,
      madeBy: change.madeBy,
      createdAt: change.startedAt,
      depends,
      files,
      pages,
      orders,
      // Story 458: the changes its run applied besides itself, which it carries.
      includes: await changes.includedIn(change.id, change.key),
      extensions: await namedFor({ pages, files }, change.startedAt),
      leftOut,
    })
    return { change: bundle, media: await mediaBytes(bundle.media) }
  }

  /** An open workspace, as the change its merge will be: it keeps the workspace's key. */
  async function exportWorkspace(workspace: Workspace) {
    const files: ChangeBundleFile[] = (
      await new WorkspaceFileRepository(db).changes(workspace.id)
    ).map((c) => ({
      path: c.path,
      kind: c.path.startsWith('schema/') ? 'definition' : 'file',
      class: c.class ?? 'none',
      before: c.base,
      after: c.now,
      lastChange: null,
    }))
    const pages: ChangeBundlePage[] = []
    const aliases = await templateAliases()
    const made = (
      await Promise.all(PAGE_KINDS.map((kind) => repo(kind, workspace.id).workspaceMergePages()))
    ).flat()
    for (const page of made) {
      if (!isPageKind(page.kind)) continue
      const after = await repo(page.kind, workspace.id).byKey(page.key)
      const before = page.made ? null : await stateAt(page.kind, page.baseEvent)
      const shape = after ?? before
      if (!shape) continue
      const out = pageOf(
        page.key,
        page.kind,
        page.made ? 'create' : 'update',
        shape,
        before,
        after ?? null,
        null,
        aliases,
      )
      // Story 460: who may see it, where the workspace changed it.
      const rule = page.fields.find((f) => f.field === ACCESS_FIELD)
      if (rule && out.after && !same(rule.mine, rule.base) && !(page.made && rule.mine === null)) {
        out.after.access = (rule.mine ?? null) as PageAccess | null
        if (out.before) out.before.access = (rule.base ?? null) as PageAccess | null
      }
      pages.push(out)
    }
    for (const pending of await new WorkspaceRepository(db).pending(workspace.id)) {
      if (pending.kind !== 'delete' && pending.kind !== 'trash') continue
      if (!pending.key) continue
      const kind = (pending.objectKind ?? 'document') as PageKind
      if (!isPageKind(kind)) continue
      const before = (await repo(kind).byKey(pending.key)) ?? null
      if (before)
        pages.push(pageOf(pending.key, kind, 'delete', before, before, null, null, aliases))
    }
    const bundle = bundleOf({
      key: workspace.key,
      name: workspace.name,
      kind: 'workspace',
      madeBy: workspace.ownerKey,
      createdAt: new Date(),
      depends: [],
      files,
      pages,
      extensions: await namedFor({ pages, files }),
    })
    return { change: bundle, media: await mediaBytes(bundle.media) }
  }

  /** Every page edited since a point, as one change: each as it stood then, and now. */
  async function exportSince(at: Date) {
    await options.schema()?.reconcile?.()
    const rows = await db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select(['n.unique_id as key', 'n.node_object_type as type'])
      .where('v.workspace_id', 'is', null)
      .where('n.workspace_id', 'is', null)
      .where('v.version_date', '>', DbDate.toDb(at) as never)
      .groupBy(['n.unique_id', 'n.node_object_type'])
      .execute()
    const pages: ChangeBundlePage[] = []
    const aliases = await templateAliases()
    for (const row of rows) {
      const key = normaliseUuid(String(row.key))
      for (const kind of PAGE_KINDS) {
        const r = repo(kind)
        const now = await r.byKey(key)
        if (!now) continue
        const versions = await r.versions(key)
        const then = versions
          .filter((v) => new Date(v.versionDate) <= at)
          .sort((a, b) => new Date(b.versionDate).getTime() - new Date(a.versionDate).getTime())[0]
        const before = then ? await stateAt(kind, Number(then.id)) : null
        pages.push(pageOf(key, kind, before ? 'update' : 'create', now, before, now, null, aliases))
        break
      }
    }
    const bundle = bundleOf({
      key: crypto.randomUUID(),
      name: `Page edits since ${at.toISOString()}`,
      kind: 'edits',
      madeBy: null,
      createdAt: new Date(),
      depends: [],
      files: [],
      pages,
      extensions: await namedFor({ pages, files: [] }),
    })
    return { change: bundle, media: await mediaBytes(bundle.media) }
  }

  /**
   * Puts changes into a workspace on this site: each file with the change's
   * before as its base, so the merge goes three ways against this site's now;
   * each page with only the fields the change altered, a field this site
   * changed since being a conflict.
   */
  async function stage(
    bundles: ReadonlyArray<{ change: ChangeBundle; media: Map<string, Uint8Array> }>,
    principal: Principal,
    into?: Workspace,
    /** Story 400: staged only to see what it would do, so the workspace raises nothing. */
    quiet = false,
    /** Story 462: applied at once, so a change that would wait for an upgrade is refused. */
    refuseWaiting = false,
  ): Promise<StageOutcome> {
    const changes = new ChangeRepository(db)
    const keys = bundles.map((b) => b.change.key)
    // Story 421: a change staged into this workspace already counts as here, as one held does.
    const stagedHere = new Set((into?.stagedChanges ?? []).map((s) => normaliseUuid(s.key)))
    const held = new Set([...(await changes.held(keys)), ...stagedHere])
    const skipped = keys.filter((k) => held.has(normaliseUuid(k)))
    const todo = bundles.filter((b) => !held.has(normaliseUuid(b.change.key)))
    const conflicts: ChangeConflict[] = []
    if (todo.length === 0) return { workspace: into, skipped, conflicts }

    // Story 405: a group's definition is the directory's, never a change's.
    if (options.groupsManaged?.()) {
      const carrying = todo.filter((b) =>
        b.change.files.some((f) => f.path.startsWith('schema/user-groups/')),
      )
      if (carrying.length > 0)
        return {
          workspace: undefined,
          skipped,
          refused: true,
          conflicts: carrying.map((b) => ({
            change: b.change.key,
            item: 'user groups',
            says: `"${b.change.name ?? b.change.key}": this site's user groups are defined outside it, so the change cannot carry one.`,
          })),
        }
    }
    // Story 482: a group's rights arrive only from an administrator, signed in.
    if (!mayChangeGroups(principal)) {
      const carrying: ChangeConflict[] = []
      for (const b of todo)
        for (const f of b.change.files) {
          if (!f.path.startsWith('schema/user-groups/') || f.after === null) continue
          if (((await options.schema()?.textNow?.(f.path)) ?? null) === f.after) continue
          carrying.push({
            change: b.change.key,
            item: f.path,
            says: `"${b.change.name ?? b.change.key}" carries the user group ${f.path}, new here or not as it is here. ${GROUPS_NEED_ADMINISTRATOR.title}: never CI, an API client or a tool acting for a person.`,
          })
        }
      if (carrying.length > 0)
        return { workspace: undefined, skipped, refused: true, conflicts: carrying }
    }
    // Story 458: a change sent back is worked in where it arrives, in a workspace of its own.
    if (into && todo.some((b) => b.change.kind === SENT_BACK))
      return {
        workspace: undefined,
        skipped,
        refused: true,
        conflicts: todo
          .filter((b) => b.change.kind === SENT_BACK)
          .map((b) => ({
            change: b.change.key,
            item: 'workspace',
            says: `"${b.change.name ?? b.change.key}" was sent back, so it is staged into a workspace of its own to be worked in, never into another.`,
          })),
      }
    // Story 403: what a page needs that neither this site, the workspace nor the change has.
    const lacking = await lackingIn(todo, into)
    // Story 464: a template a page takes that this site lacks.
    const templates = await templatesLacking(todo, into)
    lacking.push(...templates.refused)
    // Story 462: an extension it names newer here or missing, or an item only this site's owns.
    const waiting: ChangeConflict[] = []
    for (const { change } of todo) {
      const versions = await checkVersions(db, installed, change)
      for (const r of versions.refused)
        lacking.push({
          change: change.key,
          item: r.item,
          says: `"${change.name ?? change.key}": ${r.says}`,
        })
      for (const w of versions.waiting)
        waiting.push({ change: change.key, item: w.extension.name, says: w.says })
    }
    if (lacking.length > 0)
      return { workspace: undefined, skipped, conflicts: lacking, refused: true }
    if (refuseWaiting && waiting.length > 0)
      return { workspace: undefined, skipped, conflicts: waiting, refused: true }

    const coming = new Set(todo.map((b) => normaliseUuid(b.change.key)))
    const known = new Set([
      ...(await changes.held(todo.flatMap((b) => b.change.depends))),
      ...stagedHere,
    ])
    const workspaces = new WorkspaceRepository(db)
    let workspace = into
    if (!workspace) {
      const name =
        todo.length === 1
          ? `Change: ${todo[0]?.change.name ?? todo[0]?.change.key}`
          : `${todo.length} changes`
      workspace = await workspaces.open({ name, ownerKey: principal.id, quiet })
      await options.schema()?.snapshot(workspace.id)
    }
    const store = new WorkspaceFileRepository(db)
    // Story 458: what the changes staged here carry of this site's own, sent back and settled
    // where they were made. An item this site last changed by one of them is not a conflict.
    const included = new Set(
      [...(workspace.stagedChanges ?? []), ...todo.map((b) => b.change)].flatMap((c) =>
        (c.includes ?? []).map(normaliseUuid),
      ),
    )
    const lastHere = new Map<string, Promise<boolean>>()
    const excused = (item: { page: string } | { file: string }): Promise<boolean> => {
      if (included.size === 0) return Promise.resolve(false)
      const id = 'page' in item ? `page:${normaliseUuid(item.page)}` : `file:${item.file}`
      let found = lastHere.get(id)
      if (!found) {
        found = changes.touching(item).then((touched) => {
          const last = touched[0]?.key
          return last !== undefined && included.has(normaliseUuid(last))
        })
        lastHere.set(id, found)
      }
      return found
    }
    /** Story 458: a file this site last changed by a change staged here includes is taken whole. */
    const sharedText = async (path: string) => (await options.schema()?.textNow?.(path)) ?? null
    /** Story 439: each change's bases, for the fields it brought that this site changed since. */
    const basesOf = new Map<string, Record<string, Record<string, unknown>>>()
    for (const { change, media } of todo) {
      const bases: Record<string, Record<string, unknown>> = {}
      basesOf.set(change.key, bases)
      const held = (pageKey: string, field: string, base: unknown) => {
        const key = normaliseUuid(pageKey)
        bases[key] = { ...bases[key], [field]: base ?? null }
      }
      const missing = change.depends.filter(
        (d) => !known.has(normaliseUuid(d)) && !coming.has(normaliseUuid(d)),
      )
      const named = change.name ?? change.key
      const conflict = (item: string, says: string) =>
        conflicts.push({ change: change.key, item, says: `"${named}": ${says}` })
      /** Says so, and answers true, when an item is not as the change found it for want of another change. */
      const moved = (item: string): boolean => {
        if (missing.length === 0) return false
        conflict(
          item,
          `${item} is not as the change found it, and it needs ${missing.map((m) => `"${m}"`).join(', ')}, which this site does not have.`,
        )
        return true
      }

      let typesChanged = false
      for (const file of change.files) {
        // A workspace holds the dictionary only once it changes it: until then it is Shared's.
        const now =
          (await store.files(workspace.id, file.path)).get(file.path) ??
          (file.path === SITE_DICTIONARY_FILE ? await sharedText(file.path) : null)
        // Story 459: here already as the change leaves it, it is held, whatever the change found.
        if (now === file.after) continue
        const taken = options.schema()?.textNow && (await excused({ file: file.path }))
        if (now !== file.before && missing.length > 0 && !taken) moved(file.path)
        // Staged over a change before it here that left the file as this one found it, the
        // file keeps the base that one gave it (this site's own), so the merge brings both;
        // otherwise this change's before is the base, and the merge goes three ways.
        const earlier =
          now === file.before
            ? (await store.changes(workspace.id, file.path)).find((c) => c.path === file.path)
            : undefined
        await store.rebase(
          workspace.id,
          file.path,
          taken ? await sharedText(file.path) : earlier ? earlier.base : file.before,
          file.after,
        )
        if (file.path.startsWith('schema/')) typesChanged = true
      }
      // Story 434: the types a change makes are there before its pages, which may be of them.
      if (typesChanged) await options.schema()?.build({ id: workspace.id, key: workspace.key })
      for (const [url, bytes] of media) {
        const key = carriedKey(options.media, url)
        if (key) await options.media.store.put(key, bytes)
      }
      // Story 430: a branch is binned whole, so a page it deletes goes before those below it.
      const deleted = new Map(
        change.pages.filter((p) => p.action === 'delete').map((p) => [normaliseUuid(p.key), p]),
      )
      const depth = (page: ChangeBundlePage): number => {
        let n = 0
        for (let at = page; n <= deleted.size; n++) {
          const above = at.parentKey ? deleted.get(normaliseUuid(at.parentKey)) : undefined
          if (!above) break
          at = above
        }
        return n
      }
      const ordered =
        change.kind === 'site'
          ? [
              ...change.pages.filter((p) => p.action !== 'delete'),
              ...[...deleted.values()].sort((a, b) => depth(a) - depth(b)),
            ]
          : change.pages
      for (const page of ordered) {
        const step: { at: StagingStep } = { at: 'read' }
        try {
          await stagePage(
            workspace,
            page,
            conflict,
            moved,
            step,
            held,
            () => excused({ page: page.key }),
            (alias) => templateHere(alias, templates.brought, quiet),
          )
        } catch (error) {
          // Story 421: a page that cannot be staged is a conflict naming it, never a 500.
          // Story 434: saying which step failed, "here already" only for making it.
          const label = `"${page.after?.name ?? page.before?.name ?? page.key}"`
          conflict(
            label,
            step.at === 'make' && /unique|duplicate/i.test(String(error))
              ? `${label} is here already under its key, so it could not be made again.`
              : `${label} could not be ${STEP_WORDS[step.at]} here.`,
          )
        }
      }
      for (const order of change.orders ?? []) await stageOrder(workspace, order, conflict)
      // Story 456: a page the change leaves holding blocks a save would refuse is a conflict.
      for (const page of ordered) {
        if (page.action === 'delete') continue
        const here = repo(page.kind, workspace.id)
        const staged = await here.byKey(page.key)
        if (!staged) continue
        const label = `"${page.after?.name ?? page.key}"`
        for (const error of await here.validate(
          { key: page.key, values: staged.values, variants: staged.variants },
          null,
          'blocks',
        ))
          conflict(
            label,
            `${label} holds what a save refuses, at ${validationPath(error)}: ${error.messages.join(' ')}`,
          )
      }
    }
    const staged = [...(workspace.stagedChanges ?? [])]
    for (const { change } of todo) {
      // Story 395: a schedule is set on Shared by the merge (story 423), which drops a workspace's.
      const schedules = change.pages.flatMap((p) =>
        p.after?.schedule ? [{ key: p.key, kind: p.kind, entries: p.after.schedule }] : [],
      )
      const bases = basesOf.get(change.key) ?? {}
      if (!staged.some((s) => s.key === change.key))
        staged.push({
          key: change.key,
          name: change.name,
          ...(schedules.length > 0 ? { schedules } : {}),
          ...(Object.keys(bases).length > 0 ? { bases } : {}),
          ...(change.includes && change.includes.length > 0 ? { includes: change.includes } : {}),
          ...(change.extensions && change.extensions.length > 0
            ? { extensions: change.extensions }
            : {}),
        })
    }
    // Story 458: what a change staged here before left in conflict with this site's own
    // change, which one staged since includes, is taken as the changes staged here leave it.
    if (included.size > 0) {
      for (const [at, entry] of staged.entries()) {
        if (!entry.bases) continue
        const bases = { ...entry.bases }
        for (const key of Object.keys(bases)) if (await excused({ page: key })) delete bases[key]
        const { bases: _, ...rest } = entry
        staged[at] = Object.keys(bases).length > 0 ? { ...rest, bases } : rest
      }
      if (options.schema()?.textNow)
        for (const file of await store.changes(workspace.id))
          if (await excused({ file: file.path }))
            await store.rebase(workspace.id, file.path, await sharedText(file.path), file.now)
    }
    // Story 458: sent back to where a change staged here was made, it is worked in here.
    await workspaces.setStaged(workspace.id, staged, !todo.some((b) => b.change.kind === SENT_BACK))
    const notes = [
      ...(await groupsLacking(todo)),
      ...templates.notes,
      // Story 492: what a site file wrote that its change does not carry.
      ...todo.flatMap(({ change }) =>
        (change.leftOut ?? []).map((item) => ({
          change: change.key,
          item,
          says: `"${change.name ?? change.key}": ${item} was written where this change was made and is not part of it. Move it with the site's files.`,
        })),
      ),
    ]
    return {
      workspace: (await workspaces.byKey(workspace.key)) ?? workspace,
      skipped,
      conflicts,
      ...(notes.length > 0 ? { notes } : {}),
      ...(waiting.length > 0 ? { waiting } : {}),
    }
  }

  /**
   * Story 403: each type and block element type a change's new pages use that this site does
   * not have, the workspace does not hold, and the change does not carry. A template is not
   * refused: a page whose template key is unknown here is staged as one is today.
   */
  async function lackingIn(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    into: Workspace | undefined,
  ): Promise<ChangeConflict[]> {
    const out: ChangeConflict[] = []
    const typeRows = await db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      // A workspace's type is marked on its type row; its node row is Shared's (story 434).
      .select(['n.unique_id', 't.alias', 't.workspace_id'])
      .execute()
    const here = typeRows.filter(
      (r) => r.workspace_id === null || (into !== undefined && Number(r.workspace_id) === into.id),
    )
    const typeKeys = new Set(here.map((r) => normaliseUuid(String(r.unique_id))))
    const typeAliases = new Set(here.map((r) => String(r.alias).toLowerCase()))
    for (const { change } of todo) {
      const named = change.name ?? change.key
      const carried = new Set(
        change.files.flatMap((f) =>
          /^schema\/(content|media|member)-types\//.test(f.path) && f.after
            ? [(/^alias\s*=\s*"([^"]+)"/m.exec(f.after)?.[1] ?? '').toLowerCase()]
            : [],
        ),
      )
      const carriesTypes = carried.size > 0
      const needs = (page: ChangeBundlePage, what: string) =>
        out.push({
          change: change.key,
          item: page.key,
          says: `"${named}": "${page.after?.name ?? page.key}" needs ${what}, which this site does not have.`,
        })
      // Story 460: the sign-in and error pages a rule names, here, in the workspace or coming.
      for (const page of change.pages) {
        const rule = page.action === 'delete' ? undefined : page.after?.access
        if (!rule) continue
        for (const [key, what] of [
          [rule.loginNode, 'sign-in'],
          [rule.errorNode, 'error'],
        ] as const)
          if (!(await pageIsHere(key, todo, into)))
            needs(page, `its ${what} page (${normaliseUuid(key)}), which who may see it names`)
      }
      for (const page of change.pages) {
        if (page.action === 'delete' || !page.after) continue
        if (await repo(page.kind).byKey(page.key)) continue
        const alias = page.contentTypeAlias.toLowerCase()
        if (
          !typeKeys.has(normaliseUuid(page.contentTypeKey)) &&
          !typeAliases.has(alias) &&
          !carried.has(alias)
        )
          needs(
            page,
            `the ${page.kind === 'media' ? 'media' : 'document'} type "${page.contentTypeAlias}"`,
          )
        if (carriesTypes) continue
        const blocks = new Set(
          [
            ...JSON.stringify(page.after.values).matchAll(
              /contentTypeKey\\?"\s*:\s*\\?"([0-9a-f-]{36})/gi,
            ),
          ].map((m) => normaliseUuid(m[1] as string)),
        )
        for (const key of blocks)
          if (!typeKeys.has(key)) needs(page, `a block's element type (${key})`)
      }
    }
    return out
  }

  /**
   * Story 464: each template a page takes, as the change makes it or sets it, that this site
   * has not got. One the changes or the workspace bring the view of is made at staging; else
   * a page left published refuses the change, and one left unpublished is staged with none.
   */
  async function templatesLacking(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    into: Workspace | undefined,
  ): Promise<{ refused: ChangeConflict[]; notes: ChangeConflict[]; brought: Set<string> }> {
    const refused: ChangeConflict[] = []
    const notes: ChangeConflict[] = []
    const brought = new Set<string>()
    const components = new ComponentRepository(db)
    const views = new Set(
      todo.flatMap(({ change }) => change.files.filter((f) => f.after !== null).map((f) => f.path)),
    )
    if (into)
      for (const file of await new WorkspaceFileRepository(db).changes(into.id))
        if (file.now !== null) views.add(file.path)
    for (const { change } of todo) {
      const named = change.name ?? change.key
      for (const page of change.pages) {
        const alias = page.action === 'delete' ? undefined : page.after?.template
        if (typeof alias !== 'string' || !TEMPLATED.has(page.kind)) continue
        if (page.before && page.before.template === alias) continue
        if (brought.has(alias) || (await components.byAlias(alias))) continue
        if (viewPaths(alias).some((path) => views.has(path))) {
          brought.add(alias)
          continue
        }
        const label = `"${named}": "${page.after?.name ?? page.key}"`
        if (page.after?.published)
          refused.push({
            change: change.key,
            item: page.key,
            says: `${label} is published with the template "${alias}", which this site does not have: stage the change that brings its view first.`,
          })
        else
          notes.push({
            change: change.key,
            item: page.key,
            says: `${label} uses the template "${alias}", which this site does not have, so it is staged with none.`,
          })
      }
    }
    return { refused, notes, brought }
  }

  /**
   * Story 464: this site's key for a template a change names by alias. One the change brings
   * is made at staging, a row with no view until its merge, unless only checking.
   */
  async function templateHere(
    alias: string | null,
    brought: ReadonlySet<string>,
    checking: boolean,
  ): Promise<string | null> {
    if (alias === null) return null
    const components = new ComponentRepository(db)
    const found = await components.byAlias(alias)
    if (found) return found.key
    if (!brought.has(alias) || checking) return null
    return (
      await components.save({ key: templateKeyFor(alias), name: alias, alias, content: null })
    ).key
  }

  /** Story 460: whether a page a rule names is here, in the workspace, or made by a change coming. */
  async function pageIsHere(
    key: string,
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    into: Workspace | undefined,
  ): Promise<boolean> {
    const wanted = normaliseUuid(key)
    if (
      todo.some((b) =>
        b.change.pages.some(
          (p) => p.kind === 'document' && p.action !== 'delete' && normaliseUuid(p.key) === wanted,
        ),
      )
    )
      return true
    if (await repo('document').byKey(wanted)) return true
    return into !== undefined && (await repo('document', into.id).byKey(wanted)) !== undefined
  }

  /** Story 460: each group a carried rule names that this site has not got: staged, and said. */
  async function groupsLacking(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
  ): Promise<ChangeConflict[]> {
    const named = todo.flatMap(({ change }) =>
      change.pages.flatMap((page) =>
        page.action !== 'delete' && page.after?.access
          ? [{ change, page, groups: page.after.access.memberGroups }]
          : [],
      ),
    )
    if (!named.some((n) => n.groups.length > 0)) return []
    // Members another site holds may not answer: the rule is staged all the same.
    const heldAt = options.membersHeldAt?.()
    const known = await memberGroupNames().catch(() => undefined)
    // Story 494: the site holding the members did not answer: said once, for every such page.
    if (!known) {
      const asked = named.filter((n) => n.groups.length > 0)
      const first = asked[0]
      return heldAt && first
        ? [
            {
              change: first.change.key,
              item: first.page.key,
              says: groupsNotLookedUp(
                heldAt,
                asked.map((n) => n.page.after?.name ?? n.page.key),
              ),
            },
          ]
        : []
    }
    const here = new Set(known)
    return named.flatMap(({ change, page, groups }) =>
      groups
        .filter((g) => !here.has(g))
        .map((group) => ({
          change: change.key,
          item: page.key,
          says: heldAt
            ? `"${change.name ?? change.key}": ${groupLackingAt(heldAt, page.after?.name ?? page.key, group)}`
            : `"${change.name ?? change.key}": "${page.after?.name ?? page.key}" is for members of "${group}", a group this site does not have: nobody here is in it until someone is.`,
        })),
    )
  }

  /** The member groups a rule here may name. */
  async function memberGroupNames(): Promise<readonly string[]> {
    if (options.memberGroups) return options.memberGroups()
    const rows = await db.q
      .selectFrom('node')
      .select('text')
      .where('node_object_type', '=', ObjectTypes.MemberGroup)
      .execute()
    return rows.map((r) => String(r.text ?? ''))
  }

  /** Story 403: the page's type as this site keys it: by its key, or else by its alias. */
  async function typeKeyHere(
    page: ChangeBundlePage,
    workspace: Workspace,
  ): Promise<string | undefined> {
    const rows = await db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      // A workspace's type is marked on its type row; its node row is Shared's (story 434).
      .select(['n.unique_id', 't.alias', 't.workspace_id'])
      .where((eb) =>
        eb.or([
          eb('n.unique_id', '=', normaliseUuid(page.contentTypeKey)),
          eb('t.alias', '=', page.contentTypeAlias),
        ]),
      )
      .execute()
    const usable = rows.filter(
      (r) => r.workspace_id === null || Number(r.workspace_id) === workspace.id,
    )
    const byKey = usable.find(
      (r) => normaliseUuid(String(r.unique_id)) === normaliseUuid(page.contentTypeKey),
    )
    const found = byKey ?? usable.find((r) => String(r.alias) === page.contentTypeAlias)
    // Story 434: never another workspace's, whose discard it would then stand in the way of.
    return found ? String(found.unique_id) : undefined
  }

  /** Story 460: who may see a page in a workspace: as it set it, else as Shared has it. */
  async function accessHere(here: DocumentRepository, key: string): Promise<PageAccess | null> {
    const own = await here.workspaceAccess(key)
    return own !== undefined ? own : new PublicAccessRepository(db).ruleOf(key)
  }

  async function stagePage(
    workspace: Workspace,
    page: ChangeBundlePage,
    conflict: (item: string, says: string) => void,
    moved: (item: string) => boolean,
    step: { at: StagingStep } = { at: 'read' },
    /** Story 439: a field this site changed since, brought anyway, with what the change found. */
    held: (pageKey: string, field: string, base: unknown) => void = () => {},
    /** Story 458: whether this site last changed the page by a change one staged here includes. */
    excused: () => Promise<boolean> = async () => false,
    /** Story 464: this site's key for a template the change names by alias. */
    template: (alias: string | null) => Promise<string | null> = async (alias) =>
      alias === null ? null : ((await new ComponentRepository(db).byAlias(alias))?.key ?? null),
  ) {
    /** Story 464: a template this site has by key, as the change names it: by alias. */
    const aliasHere = async (key: string | null) =>
      key ? ((await new ComponentRepository(db).byKey(key))?.alias ?? null) : null
    const doing = <T>(at: StagingStep, run: () => Promise<T>): Promise<T> => {
      step.at = at
      return run()
    }
    const shared = repo(page.kind)
    const here = repo(page.kind, workspace.id)
    // Story 421: the workspace first, which holds what changes staged before this one made.
    const target = (await here.byKey(page.key)) ?? (await shared.byKey(page.key))
    const label = `"${page.after?.name ?? page.before?.name ?? page.key}"`

    const node = await shared.nodes.byKey(page.key)
    if (page.action === 'delete') {
      // Story 430: in this site's bin already, there it stays.
      if (!target || (node?.trashed && !(await comingOut(workspace, node)))) return
      const nowFields = fieldsOf(stateOf(target))
      if (page.before?.access !== undefined)
        nowFields.set(ACCESS_FIELD, await accessHere(here, page.key))
      if (page.before?.template !== undefined)
        nowFields.set(TEMPLATE_FIELD, await aliasHere(target.componentKey))
      if (!same([...nowFields].sort(), [...fieldsOf(page.before)].sort()) && !(await excused())) {
        moved(label)
        conflict(label, `${label} was changed here since, so it is not deleted.`)
        return
      }
      if (await stillUsed(page)) {
        conflict(label, `${label} is still used here, so it is not deleted.`)
        return
      }
      // Story 430: a change destroys nothing; a blueprint has no bin.
      step.at = 'delete'
      if (page.kind === 'blueprint') await here.delete(page.key)
      else await here.moveToRecycleBin(page.key)
      return
    }

    const after = page.after as ChangePageState
    if (!target) {
      // Changed by the change, and never made here: the change that made it is missing.
      // Story 411: one restored from the bin, deleted here for good, is made again.
      if (page.action === 'update' && page.before && !page.restored && moved(label)) return
      const clash = await sameAddress(page, after.name)
      if (clash) {
        conflict(label, `${label} was made here too, as "${clash}", at the same address.`)
        return
      }
      const contentTypeKey = await typeKeyHere(page, workspace)
      if (!contentTypeKey) {
        conflict(
          label,
          `${label} needs the content type ${page.contentTypeAlias ?? page.contentTypeKey}, which this site does not have: stage the change that makes it first.`,
        )
        return
      }
      // Story 464: its template, as this site keys the alias; a bundle without one, as it was.
      const componentKey =
        after.template !== undefined ? await template(after.template) : page.componentKey
      step.at = 'make'
      await here.create({
        key: page.key,
        contentTypeKey,
        componentKey,
        parentKey: page.parentKey,
        values: after.values,
        variants: variantsOf(after),
      })
      if (after.published) await doing('publish', () => here.publish(page.key, null))
      await doing('place', () => placeAmong(here, page))
      // Story 460: who may see it, as the change made it.
      if (after.access)
        await doing('change', () =>
          here.setWorkspaceAccess(page.key, pageAccess(after.access as PageAccess)),
        )
      return
    }

    // Story 430: an earlier change staged here that bins it is undone by one that brings it back.
    if (node) await new WorkspaceRepository(db).dropPending(workspace.id, node.id, ['trash'])
    // Story 411: restored from the bin there, and in this site's bin, it comes out here too.
    const binned = node?.trashed === true && !(await comingOut(workspace, node))
    if (node && binned) {
      const parent = page.parentKey ? await shared.nodes.byKey(page.parentKey) : undefined
      if (parent?.trashed && !(await comingOut(workspace, parent))) {
        conflict(label, `${label} is in the recycle bin here, and so is the page it belongs under.`)
        return
      }
      await doing('move', () => here.move(page.key, page.parentKey))
      await doing('place', () => placeAmong(here, page))
      if (page.restored) return
    }
    const now = (await here.byKey(page.key)) ?? target
    const nowFields = fieldsOf(stateOf(now))
    // Story 460: who may see it here: as staged before this, else as this site has it.
    if (after.access !== undefined || page.before?.access !== undefined)
      nowFields.set(ACCESS_FIELD, await accessHere(here, page.key))
    // Story 464: its template here, by alias, as the change carries it.
    if (after.template !== undefined || page.before?.template !== undefined)
      nowFields.set(TEMPLATE_FIELD, await aliasHere(now.componentKey))
    const beforeFields = fieldsOf(page.before)
    const afterFields = fieldsOf(after)
    const taken = new Map<string, unknown>()
    for (const field of new Set([...beforeFields.keys(), ...afterFields.keys()])) {
      const b = beforeFields.get(field)
      const a = afterFields.get(field)
      if (same(a, b)) continue
      const n = nowFields.get(field)
      if (same(n, a)) continue
      if (same(n, b) || (await excused())) taken.set(field, a)
      else {
        // Story 439: brought in, its base what the change found, so the merge asks which.
        // A change this site lacks is named too, as the likely reason it differs.
        moved(label)
        taken.set(field, a)
        // Story 464: the merge compares templates by key, derived from the alias (story 465).
        held(
          page.key,
          mergeFieldOf(field),
          field === TEMPLATE_FIELD && typeof b === 'string' ? templateKeyFor(b) : b,
        )
        conflict(
          label,
          `${label}: ${fieldSaid(field)} was changed here since. Choose which to keep in the workspace's conflicts.`,
        )
      }
    }
    // Story 460: the rule goes on the staged copy as it is, beside the page's content.
    const rule = taken.get(ACCESS_FIELD) as PageAccess | null | undefined
    const ruleTaken = taken.delete(ACCESS_FIELD)
    if (ruleTaken) await doing('change', () => here.setWorkspaceAccess(page.key, rule ?? null))
    if (taken.size > 0) {
      const values: ChangeValue[] = now.values.map((v) =>
        taken.has(fieldOf(v)) ? { ...v, value: taken.get(fieldOf(v)) } : v,
      )
      for (const v of after.values)
        if (taken.has(fieldOf(v)) && !values.some((x) => fieldOf(x) === fieldOf(v))) values.push(v)
      const variants = now.variants.map((v) => ({
        culture: v.culture,
        segment: v.segment,
        name: String(
          taken.get(v.culture ? `@name:${v.culture}` : '@name') ??
            (v.culture === null ? taken.get('@name') : undefined) ??
            v.name,
        ),
      }))
      const componentKey = taken.has(TEMPLATE_FIELD)
        ? await template((taken.get(TEMPLATE_FIELD) as string | null | undefined) ?? null)
        : now.componentKey
      step.at = 'change'
      await here.update({
        key: page.key,
        contentTypeKey: now.contentTypeKey,
        componentKey,
        parentKey: now.parentKey,
        values: values as never,
        variants,
      })
    }
    if (!binned && page.beforeParentKey !== undefined && now.parentKey !== page.parentKey) {
      if (now.parentKey === page.beforeParentKey || (await excused())) {
        await doing('move', () => here.move(page.key, page.parentKey))
        await doing('place', () => placeAmong(here, page))
      } else {
        moved(label)
        conflict(label, `${label} was moved here since.`)
      }
    }
    if ((taken.size > 0 || binned) && after.published)
      await doing('publish', () => here.publish(page.key, null))
    // Story 411: unpublished by the change, and published here, it is unpublished here too.
    if (page.before?.published && !after.published && now.published)
      await doing('unpublish', () => here.unpublish(page.key, null))
  }

  /**
   * Story 425: a page a change made or moved, put where it stood among its parent's
   * children there: after the nearest one before it that this site has, else before the
   * nearest after it. The others keep their order, and it is never a conflict.
   */
  async function placeAmong(here: DocumentRepository, page: ChangeBundlePage) {
    if (!page.siblings || page.kind !== 'document') return
    const key = normaliseUuid(page.key)
    const now = (await here.children(page.parentKey, 0, 10_000)).items.map((n) =>
      normaliseUuid(n.key),
    )
    const wanted = page.siblings.map(normaliseUuid)
    const at = wanted.indexOf(key)
    if (at < 0 || !now.includes(key)) return
    const rest = now.filter((k) => k !== key)
    const before = wanted
      .slice(0, at)
      .reverse()
      .find((k) => rest.includes(k))
    const after = before ? undefined : wanted.slice(at + 1).find((k) => rest.includes(k))
    if (!before && !after) return
    const index = before ? rest.indexOf(before) + 1 : rest.indexOf(after as string)
    const next = [...rest.slice(0, index), key, ...rest.slice(index)]
    if (next.join() === now.join()) return
    await here.sort(
      page.parentKey,
      next.map((k, sortOrder) => ({ key: k, sortOrder })),
    )
  }

  /**
   * Story 411: a parent's children put in the order a change set, those this site has in
   * that order and the rest after; a parent reordered here since the change began is a
   * conflict, as a moved page is. Story 425: not where content is locked, where nobody
   * reorders and another order is only pages having arrived in another.
   */
  async function stageOrder(
    workspace: Workspace,
    order: ChangeOrder,
    conflict: (item: string, says: string) => void,
  ) {
    const here = repo('document', workspace.id)
    if (order.parentKey && !(await here.byKey(order.parentKey))) return
    const now = (await here.children(order.parentKey, 0, 10_000)).items.map((n) =>
      normaliseUuid(n.key),
    )
    const wanted = order.keys.map(normaliseUuid)
    const found = new Set(order.before.map(normaliseUuid))
    const both = new Set(now.filter((k) => found.has(k)))
    const seq = (keys: readonly string[]) => keys.filter((k) => both.has(k)).join()
    if (seq(now) === seq(wanted)) return
    if (!options.locked?.() && seq(now) !== seq(order.before.map(normaliseUuid))) {
      const parent = order.parentKey ? await here.byKey(order.parentKey) : undefined
      const named = parent
        ? `"${(parent.variants.find((v) => v.culture === null) ?? parent.variants[0])?.name ?? order.parentKey}"`
        : 'The top level'
      conflict(named, `${named}'s pages were put in another order here since.`)
      return
    }
    const present = new Set(now)
    const next = [
      ...wanted.filter((k) => present.has(k)),
      ...now.filter((k) => !wanted.includes(k)),
    ]
    await here.sort(
      order.parentKey,
      next.map((key, sortOrder) => ({ key, sortOrder })),
    )
  }

  const variantsOf = (state: ChangePageState) =>
    state.names && Object.keys(state.names).length > 0
      ? Object.entries(state.names).map(([culture, name]) => ({ culture, segment: null, name }))
      : [{ culture: null, segment: null, name: state.name }]

  /** Whether the workspace takes the page, or one above it, out of the bin. */
  async function comingOut(workspace: Workspace, node: { id: number; path: string }) {
    const branch = new Set(node.path.split(',').map(Number)).add(node.id)
    return (await new WorkspaceRepository(db).pending(workspace.id)).some(
      (p) => p.kind === 'move' && branch.has(p.nodeId),
    )
  }

  /** Whether a value in use outside the page and its branch, draft or published, names the page. */
  async function stillUsed(page: ChangeBundlePage): Promise<boolean> {
    const plain = normaliseUuid(page.key)
    const going = await repo(page.kind).nodes.byKey(page.key)
    const rows = await db.q
      .selectFrom('property_value as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select([
        'v.id',
        'v.node_id',
        'v.property_type_id',
        'v.language_id',
        'v.segment',
        'v.environment',
        'v.event_id',
        'v.is_current',
        'n.unique_id',
        'n.path',
      ])
      .where('v.workspace_id', 'is', null)
      .where((eb) =>
        eb.or([
          eb('v.varchar_value', 'like', `%${plain}%`),
          eb('v.text_value', 'like', `%${plain}%`),
          eb('v.text_value', 'like', `%${plain.replaceAll('-', '')}%`),
        ]),
      )
      .execute()
    for (const row of rows) {
      if (going && `${row.path},`.startsWith(`${going.path},`)) continue
      if (fromDbBool(row.is_current)) return true
      const published = (await repo('document').eventMarkers(String(row.unique_id)))?.published
      if (published === undefined || Number(row.event_id) > published) continue
      // The published value is the latest at or before the published event.
      const later = await db.q
        .selectFrom('property_value')
        .select('id')
        .where('workspace_id', 'is', null)
        .where('node_id', '=', row.node_id)
        .where('property_type_id', '=', row.property_type_id)
        .where('language_id', row.language_id === null ? 'is' : '=', row.language_id)
        .where('segment', row.segment === null ? 'is' : '=', row.segment)
        .where('environment', row.environment === null ? 'is' : '=', row.environment)
        .where('event_id', '<=', published)
        .where('id', '>', row.id)
        .executeTakeFirst()
      if (!later) return true
    }
    return false
  }

  /** The name of another page already at the address a new one would take. */
  async function sameAddress(page: ChangeBundlePage, name: string): Promise<string | undefined> {
    const parent = page.parentKey ? await repo(page.kind).byKey(page.parentKey) : undefined
    const siblings = await db.q
      .selectFrom('node')
      .select(['unique_id', 'text', 'parent_id'])
      .where('workspace_id', 'is', null)
      .where('text', '=', name)
      .execute()
    const parentId = parent
      ? (
          await db.q
            .selectFrom('node')
            .select('id')
            .where('unique_id', '=', page.parentKey as string)
            // Story 436: Shared's, as the siblings it is compared with are.
            .where('workspace_id', 'is', null)
            .executeTakeFirst()
        )?.id
      : -1
    const clash = siblings.find(
      (s) =>
        Number(s.parent_id) === Number(parentId) && normaliseUuid(String(s.unique_id)) !== page.key,
    )
    return clash ? String(clash.text) : undefined
  }

  /**
   * Applies changes: staged, then merged. Anything refused leaves the workspace
   * holding them, open to edit, and changes nothing here.
   */
  async function apply(
    bundles: ReadonlyArray<{ change: ChangeBundle; media: Map<string, Uint8Array> }>,
    principal: Principal,
    run: { userId?: number; accepted?: readonly string[] },
  ): Promise<ApplyOutcome> {
    const staged = await stage(bundles, principal, undefined, false, true)
    if (staged.refused)
      return { ok: false, skipped: staged.skipped, conflicts: staged.conflicts, workspace: null }
    const workspace = staged.workspace
    if (!workspace) return { ok: true, skipped: staged.skipped, changeId: null }
    // Story 457: left locked, to be rejected, sent back, or opened to work in.
    if (staged.conflicts.length > 0)
      return {
        ok: false,
        skipped: staged.skipped,
        conflicts: staged.conflicts,
        workspace: workspace.key,
      }
    return mergeStaged(workspace, principal, run, staged.skipped)
  }

  /** A staged workspace's merge, recording each change it applies. */
  async function mergeStaged(
    workspace: Workspace,
    principal: Principal,
    run: { userId?: number; accepted?: readonly string[] },
    skipped: string[] = [],
  ): Promise<ApplyOutcome> {
    const merging = options.merge()
    if (!merging) throw new Error('Workspaces are not turned on for this site.')
    const staged = workspace.stagedChanges ?? []
    const outcome = await merging.run(workspace, principal, {
      ...(run.userId === undefined ? {} : { userId: run.userId }),
      ...(run.accepted ? { accepted: run.accepted } : {}),
      // Story 458: one opened to work in is a change of its own, including those staged.
      ...(staged.length === 1 && workspace.stagedReadOnly ? { changeKey: staged[0]?.key } : {}),
      appliedChanges: appliedWith(staged),
    })
    if (!outcome.ok)
      return {
        ok: false,
        skipped,
        conflicts: outcome.blockers.map((says) => ({ change: workspace.key, item: '', says })),
        workspace: workspace.key,
      }
    return { ok: true, skipped, changeId: outcome.changeId ?? null }
  }

  /**
   * Story 458: the items a staged workspace's merge finds in conflict: each page with what
   * the staged changes found of the fields in conflict, and each file with its base.
   */
  async function conflictsIn(workspace: Workspace) {
    const pages = new Map<string, { name: string; found: Map<string, unknown> }>()
    const plan = await options.merge()?.preview(workspace)
    for (const c of plan?.conflicts ?? []) {
      const key = normaliseUuid(c.key)
      const page = pages.get(key) ?? { name: c.name, found: new Map() }
      page.found.set(c.field, c.base)
      pages.set(key, page)
    }
    for (const p of plan?.pending ?? [])
      if (p.conflict && p.pending.key && !pages.has(normaliseUuid(p.pending.key)))
        pages.set(normaliseUuid(p.pending.key), { name: p.pending.name, found: new Map() })
    const files = new Map<string, { name: string; base: string | null }>()
    for (const c of (await options.schema()?.plan?.(workspace.id))?.conflicts ?? [])
      files.set(c.definition ? `${WORKSPACE_SCHEMA_PREFIX}${c.path}` : c.path, {
        name: c.path,
        base: c.base,
      })
    return { pages, files }
  }

  /** Story 458: the change here that last changed each item a staged workspace has in conflict. */
  async function lastChanges(workspace: Workspace) {
    const changes = new ChangeRepository(db)
    const { pages, files } = await conflictsIn(workspace)
    const last = async (item: { page: string } | { file: string }) => {
      const found = (await changes.touching(item))[0]
      return found ? { key: found.key, name: found.name } : null
    }
    const pageChanges = new Map<string, { key: string; name: string | null } | null>()
    for (const key of pages.keys()) pageChanges.set(key, await last({ page: key }))
    const fileChanges = new Map<string, { key: string; name: string | null } | null>()
    for (const [path, file] of files) fileChanges.set(file.name, await last({ file: path }))
    return { pages: pageChanges, files: fileChanges }
  }

  /**
   * Story 458: this site's changes behind a staged workspace's conflicts, as one change to
   * send back to where the staged changes were made. For each item in conflict, the changes
   * here that touched it, newest first, back to the one that found it as the staged changes
   * did, stopping at one the other site holds: one taken from another site, or sent back
   * before. None left is a refusal naming what the other site holds.
   */
  async function sendBack(
    workspace: Workspace,
    principal: Principal,
  ): Promise<
    | { ok: true; change: ChangeBundle; media: Map<string, Uint8Array>; sent: string[] }
    | { ok: false; says: string; holders: string[] }
  > {
    const changes = new ChangeRepository(db)
    const { pages, files } = await conflictsIn(workspace)
    const behind = new Map<string, { id: string; key: string; name: string | null }>()
    const holders = new Map<string, string>()
    const walk = async (
      item: { page: string } | { file: string },
      foundAt: (c: {
        id: string
        beforeEventId: number | null
        before: string | null
      }) => Promise<boolean>,
    ) => {
      const touched = await changes.touching(item)
      const taken = await changes.takenFromElsewhere(touched.map((t) => t.key))
      const sent = await changes.sentBackIn(touched.map((t) => t.key))
      for (const c of touched) {
        const key = normaliseUuid(c.key)
        const named = `"${c.name ?? c.key}"`
        if (taken.has(key)) {
          holders.set(key, `${named} (${c.key}), which came from there`)
          return
        }
        const before = sent.get(key)
        if (before) {
          holders.set(
            key,
            `${named} (${c.key}), sent back in "${before.name ?? before.key}" (${before.key})`,
          )
          return
        }
        behind.set(key, { id: c.id, key: c.key, name: c.name })
        if (await foundAt(c)) return
      }
    }
    for (const [key, page] of pages)
      await walk({ page: key }, async (c) => {
        if (c.beforeEventId === null || page.found.size === 0) return true
        let doc: DocumentAggregate | null = null
        for (const kind of PAGE_KINDS) {
          const at = await stateAt(kind, c.beforeEventId)
          if (at && normaliseUuid(at.key) === key) {
            doc = at
            break
          }
        }
        if (!doc) return true
        const then = new Map([...fieldsOf(stateOf(doc))].map(([f, v]) => [mergeFieldOf(f), v]))
        // Story 464: its template, by key, as the merge's conflicts name it.
        if (page.found.has(TEMPLATE_FIELD))
          then.set(TEMPLATE_FIELD, doc.componentKey ? normaliseUuid(doc.componentKey) : null)
        // Story 460: who may see it, as the change found it where it changed it; else as found.
        if (page.found.has(ACCESS_FIELD)) {
          const item = (await changes.itemsOf(c.id, { pages: true })).find(
            (i) => i.path === `${ACCESS_PREFIX}${key}`,
          )
          then.set(
            ACCESS_FIELD,
            item ? JSON.parse(item.before ?? 'null') : page.found.get(ACCESS_FIELD),
          )
        }
        return [...page.found].every(([field, value]) => same(then.get(field), value))
      })
    for (const [path, file] of files)
      await walk({ file: path }, async (c) => c.before === null || c.before === file.base)
    if (behind.size === 0) {
      const named = [...holders.values()]
      return {
        ok: false,
        holders: [...holders.keys()],
        says:
          named.length > 0
            ? `Where its changes were made holds every change behind its conflicts already: ${named.join('; ')}. What it sends next should settle them; this workspace can still be opened to work in here.`
            : 'No change made here is behind its conflicts, so there is nothing to send back. This workspace can still be opened to work in here.',
      }
    }
    const dated = []
    for (const c of behind.values())
      dated.push({ c, at: (await changes.byId(c.id))?.startedAt.getTime() ?? 0 })
    dated.sort((a, b) => a.at - b.at)
    const parts: ChangeBundle[] = []
    const media = new Map<string, Uint8Array>()
    for (const { c } of dated) {
      await changes.closeIfOpen(c.id)
      const out = await exportChange(c.id)
      if (!out) continue
      parts.push(out.change)
      for (const [url, bytes] of out.media) media.set(url, bytes)
    }
    const names = (workspace.stagedChanges ?? []).map((c) => `"${c.name ?? c.key}"`).join(', ')
    const change = combined(parts, {
      key: crypto.randomUUID(),
      name: `Sent back over ${names || `"${workspace.name}"`}`,
      madeBy: principal.id,
    })
    const sent = parts.map((p) => p.key)
    await changes.sentBack({ key: change.key, name: change.name }, sent)
    return {
      ok: true,
      change,
      media: new Map([...media].filter(([url]) => change.media.includes(url))),
      sent,
    }
  }

  /**
   * Story 458: changes taken as one, oldest first: each item as the first of them found it
   * and the last of them left it, naming them all as `includes`.
   */
  function combined(
    parts: readonly ChangeBundle[],
    input: { key: string; name: string; madeBy: string | null },
  ): ChangeBundle {
    const files = new Map<string, ChangeBundleFile>()
    const pages = new Map<string, ChangeBundlePage>()
    const orders = new Map<string, ChangeOrder>()
    for (const part of parts) {
      for (const file of part.files) {
        const first = files.get(file.path)
        files.set(
          file.path,
          first
            ? { ...first, after: file.after, class: fileClass(file.path, first.before, file.after) }
            : { ...file },
        )
      }
      for (const page of part.pages) {
        const key = normaliseUuid(page.key)
        const first = pages.get(key)
        if (!first) {
          pages.set(key, { ...page })
          continue
        }
        const from = first.beforeParentKey !== undefined ? first.beforeParentKey : first.parentKey
        const { beforeParentKey: _moved, siblings: _among, restored: _out, ...rest } = page
        const siblings = page.siblings ?? first.siblings
        pages.set(key, {
          ...rest,
          action: first.action === 'create' ? 'create' : page.action,
          // Story 460: who may see it as the first that touched it found it, and the last left it.
          before:
            first.before && first.before.access === undefined && page.before?.access !== undefined
              ? { ...first.before, access: page.before.access }
              : first.before,
          after:
            page.after && page.after.access === undefined && first.after?.access !== undefined
              ? { ...page.after, access: first.after.access }
              : page.after,
          lastChange: first.lastChange,
          ...(from !== page.parentKey ? { beforeParentKey: from } : {}),
          ...(first.restored || page.restored ? { restored: true as const } : {}),
          ...(siblings ? { siblings } : {}),
        })
      }
      for (const order of part.orders ?? []) {
        const at = order.parentKey ?? ''
        const first = orders.get(at)
        orders.set(at, first ? { ...first, keys: order.keys } : { ...order })
      }
    }
    // Made and deleted among them, there is nothing of it to send.
    for (const [key, page] of pages)
      if (page.action === 'create' && page.after === null) pages.delete(key)
    const keys = new Set(parts.map((p) => normaliseUuid(p.key)))
    // Story 462: each extension at the version the last of them to name it was made with.
    const extensions = new Map<string, ChangeExtension>()
    for (const part of parts) for (const e of part.extensions ?? []) extensions.set(e.id, e)
    return bundleOf({
      key: input.key,
      name: input.name,
      kind: SENT_BACK,
      madeBy: input.madeBy,
      createdAt: new Date(),
      depends: parts.flatMap((p) => p.depends).filter((d) => !keys.has(normaliseUuid(d))),
      files: [...files.values()].filter((f) => f.before !== f.after),
      pages: [...pages.values()],
      orders: [...orders.values()],
      includes: [...keys],
      extensions: [...extensions.values()].sort((a, b) => a.id.localeCompare(b.id)),
    })
  }

  /** A page as Shared has it now, as a site bundle would carry it. */
  async function pageNow(key: string): Promise<SitePage | null> {
    for (const kind of PAGE_KINDS) {
      const doc = await repo(kind).byKey(key)
      if (doc)
        return {
          kind,
          parentKey: doc.parentKey,
          contentTypeKey: doc.contentTypeKey,
          contentTypeAlias: doc.contentTypeAlias,
          componentKey: doc.componentKey,
          state: stateOf(doc),
        }
    }
    return null
  }

  /** A page as it stood at `at`: its latest version then, or none when it came later. */
  async function pageAt(key: string, at: Date): Promise<SitePage | null> {
    for (const kind of PAGE_KINDS) {
      const r = repo(kind)
      const now = await r.byKey(key)
      if (!now) continue
      const then = (await r.versions(key))
        .filter((v) => new Date(v.versionDate) <= at)
        .sort((a, b) => new Date(b.versionDate).getTime() - new Date(a.versionDate).getTime())[0]
      const doc = then ? await stateAt(kind, Number(then.id)) : null
      if (!doc) return null
      return {
        kind,
        parentKey: doc.parentKey,
        contentTypeKey: doc.contentTypeKey,
        contentTypeAlias: doc.contentTypeAlias,
        componentKey: doc.componentKey,
        state: stateOf(doc),
      }
    }
    return null
  }

  /** A file as it stood when a change finished at `at`: its text after the last change by then. */
  async function fileAt(key: string, at: Date): Promise<string | null> {
    const changes = new ChangeRepository(db)
    const versions = await changes.versions(key)
    let latest: { after: string | null } | undefined
    let later: { before: string | null } | undefined
    for (const v of versions) {
      const made = await changes.byId(v.changeId)
      const when = made?.finishedAt ?? made?.startedAt
      if (!when) continue
      const item = (await changes.itemsOf(v.changeId)).find((i) => i.path === key)
      if (!item) continue
      if (when <= at) latest = { after: item.after }
      else if (!later) later = { before: item.before }
    }
    if (latest) return latest.after
    if (later) return later.before
    return (await options.schema()?.textNow?.(key)) ?? null
  }

  /** Every page, media item, Library item and blueprint in Shared, by key. */
  async function sharedPageKeys(): Promise<string[]> {
    const rows = await db.q
      .selectFrom('node')
      .select('unique_id')
      .where('workspace_id', 'is', null)
      .where('trashed', '=', db.dialect.boolValue(false) as boolean)
      .where('node_object_type', 'in', [
        ObjectTypes.Document,
        ObjectTypes.Media,
        ObjectTypes.Element,
        ObjectTypes.DocumentBlueprint,
      ])
      .execute()
    return rows.map((r) => normaliseUuid(String(r.unique_id)))
  }

  /**
   * Story 399: a site bundle staged into a workspace as a change, measured from a base: the
   * source's last merged staging, the site as a change left it, or the site now. What the
   * base had and the bundle lacks is deleted only with `prune`.
   */
  async function stageSite(
    input: {
      dir: string
      source: string
      into: string
      base?: string
      prune?: boolean
      check?: boolean
    },
    principal: Principal,
    /** Whether the person may stage this change: one carrying code needs Install code. */
    mayStage: (change: ChangeBundle) => boolean = () => true,
  ): Promise<SiteStageOutcome> {
    const refused = (status: number, code: string, title: string, detail?: string) =>
      ({ ok: false, status, code, title, ...(detail ? { detail } : {}) }) as const
    await options.schema()?.reconcile?.()
    const loaded = loadBundle(input.dir)
    if (!loaded.set || loaded.problems.length > 0)
      return refused(
        400,
        'not-a-site',
        'It is not a site bundle this site can read',
        loaded.problems.map((p) => `${p.file}: ${p.message}`).join(' '),
      )
    if (loaded.set.sealed)
      return refused(400, 'sealed', 'Its content is sealed: export it with its content open')

    // What the bundle carries, as this site would hold it.
    const leftOut: string[] = []
    const after: SiteSnapshot = { files: {}, pages: {} }
    for (const [path, onDisk] of loaded.files) {
      const key = siteFileKey(path)
      if (key) after.files[key] = await Bun.file(onDisk).text()
      else if (path === SITE_DICTIONARY) {
        const lines = siteDictionaryLines(await Bun.file(onDisk).text())
        if (lines !== undefined) after.files[WORKSPACE_DICTIONARY] = lines
        else leftOut.push(path)
      } else leftOut.push(path)
    }
    const components = new ComponentRepository(db)
    for (const node of loaded.set.nodes) {
      if (node.kind === 'element-folder') {
        leftOut.push(`nodes/${node.key}.json`)
        continue
      }
      after.pages[normaliseUuid(node.key)] = {
        kind: node.kind,
        parentKey: node.parent ? normaliseUuid(node.parent) : null,
        contentTypeKey: node.contentType.key,
        contentTypeAlias: node.contentType.alias,
        componentKey: node.template
          ? ((await components.byAlias(node.template))?.key ?? null)
          : null,
        state: siteStateOf(node),
      }
    }

    // What it is measured from.
    const sources = new ChangeSourceRepository(db)
    const fileKeys = new Set(Object.keys(after.files))
    const pageKeys = new Set(Object.keys(after.pages))
    let base: SiteSnapshot
    const stored = await sources.base(input.source)
    if (input.base === 'now' || (input.base && input.base !== 'now')) {
      const at =
        input.base === 'now'
          ? undefined
          : await (async () => {
              const found = await db.q
                .selectFrom('content_transfer_run')
                .select(['finished_at', 'started_at'])
                .where('change_key', '=', normaliseUuid(input.base as string))
                .executeTakeFirst()
              return found
                ? (DbDate.fromDb((found.finished_at ?? found.started_at) as never) as Date)
                : null
            })()
      if (at === null)
        return refused(404, 'no-base', `There is no change ${input.base} here to measure from`)
      if (input.prune) {
        for (const key of (await options.schema()?.copiedNow?.())?.keys() ?? []) fileKeys.add(key)
        for (const key of await sharedPageKeys()) pageKeys.add(key)
      }
      base = { files: {}, pages: {} }
      for (const key of fileKeys) {
        const text = at ? await fileAt(key, at) : ((await options.schema()?.textNow?.(key)) ?? null)
        if (text !== null) base.files[key] = text
      }
      for (const key of pageKeys) {
        const page = at ? await pageAt(key, at) : await pageNow(key)
        if (page) base.pages[key] = page
      }
    } else if (stored) base = JSON.parse(stored) as SiteSnapshot
    else
      return refused(
        409,
        'base-required',
        `Nothing has been merged from ${input.source} yet: name its base`,
        'Give base=now to measure from the site as it is, or base=<change key> to measure from the site as that change left it.',
      )

    // Story 402: the dictionary as this site holds one, then measured item by item. The
    // source's next base is the bundle as fitted, not what is staged.
    let remembered: SiteSnapshot = after
    if (after.files[WORKSPACE_DICTIONARY] !== undefined) {
      const fitted = fitDictionary(
        after.files[WORKSPACE_DICTIONARY],
        await new DictionaryRepository(db).all(),
        new Set(
          (await db.q.selectFrom('language').select('iso_code').execute()).map((r) =>
            String(r.iso_code).toLowerCase(),
          ),
        ),
      )
      leftOut.push(...fitted.dropped)
      remembered = { ...after, files: { ...after.files, [WORKSPACE_DICTIONARY]: fitted.lines } }
      after.files[WORKSPACE_DICTIONARY] = stagedDictionary(
        fitted.lines,
        base.files[WORKSPACE_DICTIONARY] ?? null,
        input.prune === true,
      )
    }

    // The change: what differs between the base and the bundle.
    const files: ChangeBundleFile[] = []
    for (const key of new Set([...Object.keys(after.files), ...Object.keys(base.files)])) {
      const before = base.files[key] ?? null
      const now = after.files[key] ?? null
      if (before === now) continue
      if (now === null && !input.prune) continue
      files.push({
        path: key,
        kind: key.startsWith('schema/') ? 'definition' : 'file',
        class: fileClass(key, before, now),
        before,
        after: now,
        lastChange: null,
      })
    }
    const pages: ChangeBundlePage[] = []
    for (const key of new Set([...Object.keys(after.pages), ...Object.keys(base.pages)])) {
      const before = base.pages[key] ?? null
      const now = after.pages[key] ?? null
      if (before && now && samePage(before, now)) continue
      if (!now && !input.prune) continue
      const shape = (now ?? before) as SitePage
      pages.push({
        key,
        kind: shape.kind,
        action: !before ? 'create' : !now ? 'delete' : 'update',
        parentKey: shape.parentKey,
        ...(before && now && before.parentKey !== now.parentKey
          ? { beforeParentKey: before.parentKey }
          : {}),
        contentTypeKey: shape.contentTypeKey,
        contentTypeAlias: shape.contentTypeAlias,
        componentKey: shape.componentKey,
        before: before?.state ?? null,
        after: now?.state ?? null,
        lastChange: null,
      })
    }
    const change = bundleOf({
      key: crypto.randomUUID(),
      name: input.into,
      kind: 'site',
      madeBy: principal.id,
      createdAt: new Date(),
      depends: [],
      files,
      pages,
    })
    if (!mayStage(change))
      return refused(
        403,
        'forbidden',
        'You may not stage this site here',
        'It carries templates or the site\'s own code, which needs "Install code on this site" (Crombolo.Remote.InstallCode).',
      )
    const media = new Map<string, Uint8Array>()
    for (const url of change.media) {
      const onDisk = loaded.blobs.get(url.replace(/^\/media\//, '')) ?? loaded.blobs.get(url)
      if (onDisk) media.set(url, new Uint8Array(await Bun.file(onDisk).arrayBuffer()))
    }
    const told = {
      pages: change.pages.map((p) => ({
        key: p.key,
        name: p.after?.name ?? p.before?.name ?? p.key,
        action: p.action,
      })),
      files: change.files.map((f) => ({ path: f.path, class: f.class })),
      leftOut,
    }

    const workspaces = new WorkspaceRepository(db)
    if (input.check) {
      const outcome = await stage([{ change, media }], principal, undefined, true)
      if (outcome.workspace)
        await workspaces.discard(outcome.workspace.id, principal.id, { quiet: true })
      return { ok: true, ...outcome, workspace: undefined, ...told }
    }

    // Into the workspace named, replacing what this source staged there before.
    const named = /^[0-9a-f-]{36}$/i.test(input.into)
      ? await workspaces.byKey(input.into)
      : (await workspaces.forUser(principal.id, principal.groupKeys)).find(
          (w) => w.state === 'open' && w.name === input.into,
        )
    const before = await sources.stagedFrom(input.source)
    let into = named?.state === 'open' ? named : undefined
    if (before !== undefined && (!into || into.id === before)) {
      await workspaces.discard(before, principal.id)
      into = undefined
    }
    const outcome = await stage([{ change, media }], principal, into)
    if (outcome.workspace) {
      if (!into) await workspaces.rename(outcome.workspace.id, named?.name ?? input.into)
      await sources.staged(outcome.workspace.id, input.source, JSON.stringify(remembered))
    }
    return { ok: true, ...outcome, ...told }
  }

  return {
    exportChange,
    exportWorkspace,
    exportSince,
    stage,
    stageSite,
    apply,
    mergeStaged,
    sendBack,
    lastChanges,
  }
}

export type ChangeTransfer = ReturnType<typeof createChangeTransfer>
