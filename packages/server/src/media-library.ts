/**
 * The media library as the command line and the remote protocol read and change
 * it (story 355): a page of items, one item with its file and who may see it,
 * what uses it, its details and file changed, folders made, and its permissions
 * read and set with the Permissions dialog's own rules. Each call is made for an
 * actor; a person sees and changes only what their start nodes and permissions
 * allow, as in the back office. Writes go through the media operations.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { absentFromRule, hasSection } from '@crombolo/api-management/domain'
import {
  formFor,
  inheritedForm,
  requestFor,
  summarise,
} from '@crombolo/backoffice-host/media-access-rules'
import { type Actor, inBinRefusal, type MediaOperations } from '@crombolo/content'
import {
  type DocumentAggregate,
  type DocumentValue,
  fallbackPermissions,
  fileAddress,
  hasPathAccess,
  IMAGE_CROPPER_EDITOR_ALIAS,
  isProtectedMedia,
  MEMBER_FILE_TYPES,
  type MediaItemAccess,
  MediaPermissions,
  type MediaPolicy,
  type MediaRule,
  mediaCultures,
  mediaEdit,
  mediaViewOf,
  nearestMediaRule,
  normaliseUuid,
  ObjectTypes,
  OPEN_MEDIA,
  parseMediaPolicy,
  SystemNodes,
  sameValue,
  stampedPolicies,
} from '@crombolo/core'
import {
  appendCacheInstruction,
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  describeRefFailure,
  heldIn,
  IMAGE_ALT_TEXT_ALIAS,
  isOfType,
  LanguageRepository,
  type MediaAccessEntry,
  type MediaAccessGroup,
  type MediaAccessMember,
  MediaAccessRepository,
  MemberRepository,
  mediaGroupsRenamed,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  notHeld,
  pageTogether,
  placesIn,
  ReferenceRepository,
  ruleOf,
  SETTINGS_MEDIA_ACCESS_FILE,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import { createMediaPort } from './adapters/media.ts'
import { groupNamesHere, namedGroups } from './adapters/public-access.ts'
import { opensEverything, reachOf, resolveWithin } from './content-commands/reach.ts'
import { type KeyedItem, mergeKeyedLines, readKeyedLines, writeKeyedLines } from './keyed-lines.ts'
import type { MediaFileStore } from './media-files.ts'
import { type ItemKind, kindOfItem, openable } from './openable.ts'
import { FILE_PROPERTIES } from './seed/media-files.ts'
import { schemaLookup, siteValueRefs, typedValue, valueWriter } from './seed/values.ts'
import { recordSettingsEdit, settingsPlace } from './settings-edits.ts'
import { mediaAccessFile } from './settings-files.ts'
import { namedPath } from './undo.ts'
import { currentWorkspace } from './workspaces.ts'

/** `covered`: Main takes it from a workspace alone, or a workflow covers media there. */
export type MediaLibraryErrorKind = 'not_found' | 'usage' | 'refused' | 'forbidden' | 'covered'

/** Why a media item could not be read or changed, in words for a person. */
export class MediaLibraryError extends Error {
  constructor(
    readonly kind: MediaLibraryErrorKind,
    message: string,
    readonly hint?: string,
  ) {
    super(message)
  }
}

/** The editors an item's alternative text can be written to. */
const TEXT_EDITORS = new Set(['Umbraco.TextBox', 'Umbraco.TextArea'])

/** The most a page holds. */
export const MEDIA_PAGE_MAX = 100

export interface FocalPoint {
  left: number
  top: number
}

/** `x,y`, each from 0 to 1, as `--focal` takes it; undefined when it is not. Pure. */
export function parseFocalPoint(value: string): FocalPoint | undefined {
  const parts = value.split(',')
  if (parts.length !== 2 || parts.some((part) => part.trim() === '')) return undefined
  const [left, top] = parts.map(Number) as [number, number]
  return left >= 0 && left <= 1 && top >= 0 && top <= 1 ? { left, top } : undefined
}

export const mediaPrincipal = (actor: Actor): Principal | undefined =>
  actor.kind === 'user' ? (actor.principal as Principal) : undefined

/** A media node's ancestors' keys then its own, root first. */
export async function mediaChain(db: Db, path: string): Promise<string[]> {
  const ids = path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)
  const byId = new Map((await new NodeRepository(db).byIds(ids)).map((row) => [row.id, row]))
  return ids.flatMap((id) => {
    const row = byId.get(id)
    return row && isOfType(row, ObjectTypes.Media) ? [row.key] : []
  })
}

/** Whether a person may see a media node, where Main or a workspace has it: the Media section, within their start nodes. */
export async function maySeeMedia(
  db: Db,
  principal: Principal,
  node: NodeRow,
  workspace?: number,
): Promise<boolean> {
  if (!hasSection(principal, 'media')) return false
  if (!fallbackPermissions(principal.groups).has(MediaPermissions.Read)) return false
  const place = (await nodePlaces(db, [node], workspace)).get(node.id)
  return (
    place !== undefined && hasPathAccess(principal.startNodes.media, place.chain, place.trashed)
  )
}

/** The media item or folder a path or key names, in Main or a workspace, which the actor may see. */
export async function mediaNode(
  db: Db,
  actor: Actor,
  ref: string,
  workspace?: number,
): Promise<NodeRow> {
  const principal = mediaPrincipal(actor)
  const resolved = await resolveWithin(db, principal, [ObjectTypes.Media], ref, workspace)
  if (!resolved.ok) throw new MediaLibraryError('not_found', describeRefFailure(ref, resolved))
  const node = resolved.node
  if (!isOfType(node, ObjectTypes.Media, workspace))
    throw new MediaLibraryError('not_found', `"${ref}" is not a media item.`)
  if (principal && !(await maySeeMedia(db, principal, node, workspace)))
    throw new MediaLibraryError(
      'not_found',
      describeRefFailure(ref, { ok: false, reason: 'not-found', at: ref, candidates: [] }),
    )
  if (node.trashed)
    throw new MediaLibraryError(
      'not_found',
      (await mediaInBin(db, principal, node, workspace)) ?? `"${ref}" is in the recycle bin.`,
      '`crombolo recycle-bin restore` brings it back.',
    )
  return node
}

/** Its place by name, `/Gallery/hero.jpg`. */
const pathOf = async (db: Db, key: string, workspace?: number) =>
  `/${(await namedPath(db, key, 'media', workspace)) ?? ''}`

async function mediaDocuments(db: Db, workspace?: number) {
  const state = await currentSchemaState(db)
  return new DocumentRepository(db, {
    kind: 'media',
    workspace,
    nodeState: { version: state.version, revision: state.revision },
  })
}

/** A language as the site codes it; refused where the site has none such. */
export async function mediaLanguage(db: Db, culture: string | undefined): Promise<string | null> {
  if (!culture) return null
  const found = (await new LanguageRepository(db).all()).find(
    (each) => each.isoCode.toLowerCase() === culture.toLowerCase(),
  )
  if (!found) throw new MediaLibraryError('not_found', `The site has no language "${culture}".`)
  return found.isoCode
}

/** An item in one language as it is there, or undefined where it is not in it. */
const inLanguage = (doc: DocumentAggregate, name: string, culture: string) => {
  if (!doc.languages) return mediaViewOf({ ...doc, name })
  if (!doc.languages.names[culture]) return undefined
  return {
    culture,
    name: doc.languages.names[culture] as string,
    values: doc.values.filter((v) => v.culture === null || v.culture === culture),
  }
}

/** The languages an item is in; none where it is the same in every one. */
const languagesOf = (doc: DocumentAggregate | undefined) =>
  doc?.languages ? mediaCultures(doc.languages) : []

const propertyValue = (values: readonly DocumentValue[], alias: string) =>
  values.find((v) => v.alias === alias && v.segment === null)?.value

const numberOf = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

const focalOf = (file: unknown): FocalPoint | null => {
  const focal = (file as { focalPoint?: FocalPoint | null } | null)?.focalPoint
  return focal && typeof focal.left === 'number' && typeof focal.top === 'number'
    ? { left: focal.left, top: focal.top }
    : null
}

/** One item of a page: what the list shows. */
export interface MediaListItem {
  key: string
  name: string
  path: string
  /** The media type's alias. */
  type: string
  folder: boolean
  /** In bytes; null for a folder, or a file whose size is not known. */
  size: number | null
  /** The languages it is in; none where it is the same in every one. */
  languages: string[]
}

export interface MediaPage {
  total: number
  items: MediaListItem[]
}

export interface MediaQuery {
  /** The folder whose items `list` gives, and below which `find` looks; the top when absent. */
  under?: string
  /** A media type, by alias. */
  type?: string
  /** Text the name holds, for `find`. */
  name?: string
  /** Names and sizes in this language, and the default's where an item is not in it. */
  culture?: string
  skip?: number
  take?: number
}

/** The paging a request or a flag asks for: 25 by default, at most 100. Pure. */
export const mediaPaging = (skip?: number, take?: number) => ({
  skip: Math.max(0, Math.floor(Number(skip) || 0)),
  take: Math.min(MEDIA_PAGE_MAX, Math.max(1, Math.floor(Number(take) || 25))),
})

/** The media types that hold a file; the others are folders. */
async function fileTypeIds(db: Db): Promise<Set<number>> {
  const rows = await db.q
    .selectFrom('property_type')
    .select('content_type_id')
    .where('alias', '=', 'umbracoFile')
    .execute()
  return new Set(rows.map((row) => Number(row.content_type_id)))
}

async function pageOf(
  db: Db,
  actor: Actor,
  query: MediaQuery,
  below: 'children' | 'descendants',
  workspace?: number,
): Promise<MediaPage> {
  const { skip, take } = mediaPaging(query.skip, query.take)
  const folder = query.under ? await mediaNode(db, actor, query.under, workspace) : undefined
  const culture = await mediaLanguage(db, query.culture)
  const principal = mediaPrincipal(actor)
  const start = principal?.startNodes.media
  let startIds: number[] | undefined
  if (start && !start.root) {
    const nodes = new NodeRepository(db)
    startIds = (await Promise.all(start.keys.map((key) => nodes.byKey(key)))).flatMap((row) =>
      row ? [row.id] : [],
    )
    if (startIds.length === 0) return { total: 0, items: [] }
  }
  const name = query.name?.trim().toLowerCase()
  let q = db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .where('n.node_object_type', '=', ObjectTypes.Media)
    .where('n.trashed', '=', db.dialect.boolValue(false))
  const held =
    workspace === undefined ? undefined : await heldIn(db, workspace, 'media', ObjectTypes.Media)
  if (held) q = q.where(notHeld(db, held, 'n.id'))
  if (below === 'children') q = q.where('n.parent_id', '=', folder?.id ?? SystemNodes.Root)
  else if (folder) q = q.where('n.path', 'like', `${folder.path},%`)
  if (query.type) q = q.where('ct.alias', '=', query.type)
  if (name && culture) {
    const named = db.q
      .selectFrom('document_culture_variation as v')
      .innerJoin('language as l', 'l.id', 'v.language_id')
      .select('v.node_id')
      .where('v.name', 'is not', null)
      .where('v.name', '!=', '')
    q = q.where((eb) =>
      eb.or([
        eb(
          'n.id',
          'in',
          named
            .where('l.iso_code', '=', culture)
            .where((v) => v(v.fn<string>('lower', ['v.name']), 'like', `%${name}%`)),
        ),
        eb.and([
          eb('n.id', 'not in', named),
          eb(eb.fn<string>('lower', ['n.text']), 'like', `%${name}%`),
        ]),
      ]),
    )
  } else if (name) q = q.where((eb) => eb(eb.fn<string>('lower', ['n.text']), 'like', `%${name}%`))
  if (startIds) {
    const ids = startIds
    q = q.where((eb) =>
      eb.or(
        ids.flatMap((id) => [eb('n.path', 'like', `%,${id},%`), eb('n.path', 'like', `%,${id}`)]),
      ),
    )
  }
  const own = (held?.items ?? []).filter(({ node, place, rights, doc }) => {
    if (place.binned) return false
    const above = place.ids.slice(0, -1)
    if (below === 'children' ? above.at(-1) !== folder?.id : folder && !above.includes(folder.id))
      return false
    if (query.type && doc.contentTypeAlias !== query.type) return false
    if (start && !hasPathAccess(start, rights.chain, rights.trashed)) return false
    if (!name) return true
    const named = culture ? Object.values(doc.languages?.names ?? {}).some(Boolean) : false
    const called = named ? doc.languages?.names[culture as string] : node.text
    return (called ?? '').toLowerCase().includes(name)
  })
  const counted = await q.select((eb) => eb.fn.countAll().as('n')).execute()
  const listed = q
    .select(['n.id', 'n.unique_id', 'n.text', 'ct.alias', 'c.content_type_id'])
    .orderBy('n.text')
    .orderBy('n.id')
  type Listed = Awaited<ReturnType<typeof listed.execute>>[number]
  let rows: Listed[]
  if (held) {
    const ids = await pageTogether(
      db,
      q.select(['n.id', 'n.text as k']),
      own.map(({ node }) => [node.id, node.text ?? ''] as const),
      { as: 'text', dir: 'asc', skip, take },
    )
    const found = new Map<number, Listed>()
    if (ids.length > 0)
      for (const row of await listed.where('n.id', 'in', ids).execute())
        found.set(Number(row.id), row)
    const typeIds = await db.q
      .selectFrom('content')
      .select(['node_id', 'content_type_id'])
      .where('node_id', 'in', [0, ...ids])
      .execute()
    for (const { node, doc } of own)
      found.set(node.id, {
        id: node.id,
        unique_id: node.key,
        text: node.text,
        alias: doc.contentTypeAlias,
        content_type_id: Number(
          typeIds.find((each) => Number(each.node_id) === node.id)?.content_type_id ?? 0,
        ),
      })
    rows = ids.flatMap((id) => found.get(id) ?? [])
  } else rows = await listed.offset(skip).limit(take).execute()
  const withFile = await fileTypeIds(db)
  const repo = await mediaDocuments(db, workspace)
  const nodes = new NodeRepository(db, { workspace })
  const placed = new Map(own.map(({ node, place }) => [node.id, place.ids]))
  /** Where the workspace has it, by the names it has there. */
  const placeOf = async (ids: readonly number[]) => {
    const above = (await Promise.all(ids.map((id) => nodes.byId(id)))).flatMap((row) => row ?? [])
    return `/${(await nodes.namedIn(above, workspace)).map((row) => row.text ?? row.key).join('/')}`
  }
  const items: MediaListItem[] = []
  for (const row of rows) {
    const key = normaliseUuid(String(row.unique_id))
    const folderType = !withFile.has(Number(row.content_type_id))
    const ids = placed.get(Number(row.id))
    const doc = folderType ? undefined : await repo.byKey(key)
    const shown =
      doc &&
      ((culture && inLanguage(doc, row.text ?? '', culture)) ||
        mediaViewOf({ ...doc, name: row.text ?? '' }))
    items.push({
      key,
      name: (culture && shown?.name) || (row.text ?? ''),
      path: ids ? await placeOf(ids) : await pathOf(db, key, workspace),
      type: row.alias,
      folder: folderType,
      size: shown ? numberOf(propertyValue(shown.values, 'umbracoBytes')) : null,
      languages: languagesOf(doc),
    })
  }
  return { total: Number(counted[0]?.n ?? 0) + own.length, items }
}

/** The items in a folder, or at the top, by name, a page at a time: Main's, or a workspace's. */
export const listMedia = (db: Db, actor: Actor, query: MediaQuery = {}, workspace?: number) =>
  pageOf(db, actor, query, 'children', workspace)

/** The items whose names hold `name`, anywhere below `under`, a page at a time. */
export async function findMedia(
  db: Db,
  actor: Actor,
  query: MediaQuery & { name: string },
  workspace?: number,
) {
  if (!query.name.trim()) throw new MediaLibraryError('usage', 'Give some of the name to find.')
  return pageOf(db, actor, query, 'descendants', workspace)
}

/** What uses a page or media item: its name, what it is, where and of which type. */
export interface Reference {
  key: string
  name: string
  kind: ItemKind
  path: string | null
  type: string | null
}

export interface ReferencePage {
  /** All that use it, those not named among them. */
  total: number
  /** How many of them the person asking may not open; absent from an older site. */
  hidden?: number
  items: Reference[]
}

/**
 * What uses a page or media item, from the values as they are now: pickers,
 * links and images in rich text, as the back office's "Used by" finds them.
 * What the person asking may not open is counted and not named; undefined for
 * the command line itself, which is told everything.
 */
export async function referencesTo(
  db: Db,
  key: string,
  person: Principal | undefined,
  paging: { skip?: number; take?: number } = {},
): Promise<ReferencePage> {
  const { skip, take } = mediaPaging(paging.skip, paging.take)
  const workspace = currentWorkspace()?.id
  const references = new ReferenceRepository(db, { workspace })
  const limited = person && !opensEverything(person) ? person : undefined
  const all = limited && (await references.referencedBy(key, 0, Number.MAX_SAFE_INTEGER))
  const theirs = all && (await openable(db, limited, all.items, workspace))
  const found = all
    ? { total: all.total, items: (theirs ?? []).slice(skip, skip + take) }
    : await references.referencedBy(key, skip, take)
  const items: Reference[] = []
  for (const ref of found.items) {
    const kind = kindOfItem(ref.objectType)
    const named =
      kind === 'page'
        ? await namedPath(db, ref.key, 'content', workspace)
        : kind === 'media' || kind === 'library'
          ? await namedPath(db, ref.key, kind, workspace)
          : undefined
    items.push({
      key: normaliseUuid(ref.key),
      name: ref.name ?? '',
      kind,
      path: named === undefined ? null : kind === 'library' ? `library:/${named}` : `/${named}`,
      type: ref.contentTypeAlias,
    })
  }
  return { total: found.total, hidden: found.total - (theirs?.length ?? found.total), items }
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`

const listed = (parts: string[]) =>
  parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) as string}`

/** "Used by 3 pages and 2 you may not open", or "Nothing uses it." when nothing does. Pure. */
export function usedByWords(references: ReferencePage): string {
  if (references.total === 0) return 'Nothing uses it.'
  const { hidden = 0 } = references
  const named = references.total - hidden
  if (named === 0) return `Used by ${plural(hidden, 'item')} you may not open.`
  const withheld = hidden ? [`${hidden} you may not open`] : []
  if (references.items.length < named)
    return `Used by ${listed([plural(named, 'item'), ...withheld])}.`
  const count = (kind: Reference['kind']) => references.items.filter((r) => r.kind === kind).length
  const parts = [
    count('page') ? plural(count('page'), 'page') : '',
    count('media') ? plural(count('media'), 'media item') : '',
    count('library') ? plural(count('library'), 'Library item') : '',
    count('member') ? plural(count('member'), 'member') : '',
    count('other') ? plural(count('other'), 'other item') : '',
    ...withheld,
  ].filter(Boolean)
  return `Used by ${listed(parts)}.`
}

/** One media item as `media show` gives it. */
export interface MediaItem {
  key: string
  name: string
  path: string
  type: { alias: string; name: string }
  folder: boolean
  /** The folder it is in; null at the top. */
  parent: { key: string; name: string; path: string } | null
  /** The address its file is served at; null for a folder or an item with no file. */
  file: string | null
  size: number | null
  width: number | null
  height: number | null
  extension: string | null
  /** Its alternative text; null where its type has none, or none is set. */
  alt: string | null
  focal: FocalPoint | null
  /** The language its name, file and words here are in; null where it is the same in every one. */
  culture: string | null
  /** Each language it is in, with its name and file there; none where it is the same in every one. */
  languages: Array<{ culture: string; name: string; file: string | null }>
  /** Who may see it and change it, in the dialog's words. */
  access: string
  protected: boolean
  references?: ReferencePage
}

const notIn = (ref: string, culture: string, doc: DocumentAggregate) =>
  new MediaLibraryError(
    'not_found',
    `"${ref}" is not in ${culture}. It is in ${listed(languagesOf(doc))}.`,
  )

/** One item: its type, folder, file, size, alternative text, focal point and who may see it. */
export async function showMedia(
  db: Db,
  actor: Actor,
  ref: string,
  options: {
    references?: boolean
    skip?: number
    take?: number
    culture?: string
    /** As this workspace has it. */
    workspace?: WorkspaceScope
  } = {},
): Promise<MediaItem> {
  const { workspace } = options
  const culture = await mediaLanguage(db, options.culture)
  const node = await mediaNode(db, actor, ref, workspace?.id)
  const doc = await (await mediaDocuments(db, workspace?.id)).byKey(node.key)
  if (!doc) throw new MediaLibraryError('not_found', `"${ref}" is not a media item.`)
  const type = await new ContentTypeRepository(db, { kind: 'media', workspace }).byKey(
    doc.contentTypeKey,
  )
  const folder = !type?.properties.some((p) => p.alias === 'umbracoFile')
  const nodes = new NodeRepository(db, { workspace: workspace?.id })
  const parent = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
  const text = node.text ?? ''
  const shown = culture ? inLanguage(doc, text, culture) : mediaViewOf({ ...doc, name: text })
  if (!shown) throw notIn(ref, culture as string, doc)
  const { values } = shown
  const file = propertyValue(values, 'umbracoFile')
  const alt = propertyValue(values, IMAGE_ALT_TEXT_ALIAS)
  const state = await describeMediaAccess({ db }, node.key)
  return {
    key: node.key,
    name: shown.culture ? shown.name : text,
    path: await pathOf(db, node.key, workspace?.id),
    type: { alias: doc.contentTypeAlias, name: type?.name ?? doc.contentTypeAlias },
    folder,
    parent:
      parent && parent.objectType === ObjectTypes.Media
        ? {
            key: parent.key,
            name: parent.text ?? '',
            path: await pathOf(db, parent.key, workspace?.id),
          }
        : null,
    file: fileAddress(file),
    size: numberOf(propertyValue(values, 'umbracoBytes')),
    width: numberOf(propertyValue(values, 'umbracoWidth')),
    height: numberOf(propertyValue(values, 'umbracoHeight')),
    extension: (propertyValue(values, 'umbracoExtension') as string | undefined) || null,
    alt: typeof alt === 'string' && alt !== '' ? alt : null,
    focal: focalOf(file),
    culture: shown.culture,
    languages: Object.entries(doc.languages?.names ?? {}).map(([iso, name]) => ({
      culture: iso,
      name,
      file: fileAddress(
        doc.values.find((v) => v.alias === 'umbracoFile' && v.culture === iso)?.value,
      ),
    })),
    access: state ? summarise(state) : '',
    protected: state?.protected ?? false,
    ...(options.references
      ? { references: await referencesTo(db, node.key, mediaPrincipal(actor), options) }
      : {}),
  }
}

/** What `media update` changes; each absent part is left as it is. */
export interface MediaChange {
  /** The language changed, or given the item where it is not in it; the default when absent. */
  culture?: string
  /** Takes the item out of `culture`: its name, file and values there. */
  remove?: boolean
  /** Other properties, by alias, in the shorthand content files use. */
  set?: ReadonlyArray<readonly [string, string]>
  name?: string
  alt?: string
  focal?: FocalPoint
  file?: File
}

/** What the media operations and the file store are, for a change. */
export interface MediaWriter {
  db: Db
  media: MediaOperations
  files: MediaFileStore
  /** The workspace the operations are in; none in Main. */
  workspace?: WorkspaceScope | undefined
}

export interface MediaUpdated {
  key: string
  name: string
  path: string
  /** What changed, of name, alt, focal, file, values and language; empty when nothing did. */
  changed: Array<'name' | 'alt' | 'focal' | 'file' | 'values' | 'language'>
  /** The language it changed in; null where it is the same in every one. */
  culture: string | null
  /** With a new file: what uses the item, which keeps working since its key is kept. */
  references?: ReferencePage
}

/** The editor each property of a media type uses, by alias. */
export async function editorsOf(
  db: Db,
  typeKey: string,
  workspace?: WorkspaceScope,
): Promise<Map<string, string>> {
  const types = new ContentTypeRepository(db, { kind: 'media', workspace })
  const properties = (await types.byKey(typeKey))?.properties
  const dataTypes = new DataTypeRepository(db, { workspace })
  const out = new Map<string, string>()
  for (const p of properties ?? [])
    out.set(p.alias, (await dataTypes.byKey(p.dataTypeKey))?.editorAlias ?? '')
  return out
}

/**
 * Refuses alternative text or a focal point a media type cannot hold, naming
 * the item and its type, as `media import` and `media update` both check.
 */
export async function checkMediaDetails(
  db: Db,
  type: { key: string; name: string },
  shown: string,
  details: { alt?: string; focal?: FocalPoint },
  would = false,
  workspace?: WorkspaceScope,
): Promise<void> {
  const editors = await editorsOf(db, type.key, workspace)
  const is = would ? 'would be' : 'is'
  if (details.alt !== undefined && !TEXT_EDITORS.has(editors.get(IMAGE_ALT_TEXT_ALIAS) ?? ''))
    throw new MediaLibraryError(
      'refused',
      `${shown} ${is} a ${type.name}, which has no text field for its alternative text.`,
    )
  if (details.focal && editors.get('umbracoFile') !== IMAGE_CROPPER_EDITOR_ALIAS)
    throw new MediaLibraryError(
      'refused',
      `${shown} ${is} a ${type.name}, which has no focal point.`,
    )
}

/** Values a change sets, each converted by its property's editor; refused, naming it, where one cannot be. */
async function valuesSet(
  db: Db,
  doc: DocumentAggregate,
  set: ReadonlyArray<readonly [string, string]>,
  culture: string | null,
  workspace: WorkspaceScope | undefined,
  person: Principal | undefined,
): Promise<Array<[string, unknown]>> {
  const lookup = schemaLookup(db, workspace)
  const editors = await lookup.editorsOf('media', { key: normaliseUuid(doc.contentTypeKey) })
  const { convert } = valueWriter(
    lookup,
    siteValueRefs(db, workspace?.id, undefined, (types, ref) =>
      resolveWithin(db, person, types, ref, workspace?.id),
    ),
  )
  const out: Array<[string, unknown]> = []
  for (const [alias, text] of set) {
    const property = editors.get(alias)
    if (!property || FILE_PROPERTIES.has(alias))
      throw new MediaLibraryError(
        'refused',
        `Nothing was changed: "${doc.contentTypeAlias}" has no property "${alias}" to set.`,
      )
    if (culture && !property.variesByCulture)
      throw new MediaLibraryError(
        'refused',
        `Nothing was changed: "${alias}" is the same in every language, so it takes no --culture.`,
      )
    const converted = await convert(
      property.editor,
      typedValue(property.editor, text),
      doc.key,
      alias,
    )
    if (!converted.ok)
      throw new MediaLibraryError('refused', `Nothing was changed: ${alias}: ${converted.message}.`)
    out.push([alias, converted.value])
  }
  return out
}

/**
 * Changes an item's name, alternative text, focal point or file, through the
 * media operations, audited as the actor. A new file keeps the item's key, so
 * pickers, links and images that name it show the new file; the old file goes.
 */
export async function updateMedia(
  writer: MediaWriter,
  actor: Actor,
  ref: string,
  change: MediaChange,
  options: { dryRun?: boolean } = {},
): Promise<MediaUpdated> {
  const { db, workspace } = writer
  const culture = await mediaLanguage(db, change.culture)
  const node = await mediaNode(db, actor, ref, workspace?.id)
  const doc = await (await mediaDocuments(db, workspace?.id)).byKey(node.key)
  if (!doc) throw new MediaLibraryError('not_found', `"${ref}" is not a media item.`)
  const types = new ContentTypeRepository(db, { kind: 'media', workspace })
  const type = await types.byKey(doc.contentTypeKey)
  const typeName = type?.name ?? doc.contentTypeAlias
  const shown = node.text ?? ref
  if (culture && !doc.languages)
    throw new MediaLibraryError(
      'refused',
      `${shown} is a ${typeName}, which does not vary by language.`,
      'Without --culture, it changes for every language.',
    )
  if (change.remove && !culture)
    throw new MediaLibraryError('usage', 'Name the language to take away, with --culture.')
  if (change.remove && !languagesOf(doc).includes(culture as string))
    throw notIn(ref, culture as string, doc)
  const typeNamed = { key: doc.contentTypeKey, name: typeName }
  await checkMediaDetails(db, typeNamed, shown, change, false, workspace)
  if (change.name !== undefined && change.name.trim() === '')
    throw new MediaLibraryError('usage', 'A media item needs a name.')
  if (change.file) {
    const extension = change.file.name.split('.').pop()?.toLowerCase() ?? ''
    const taking = await createMediaPort(db).typesForExtension(
      change.file.name.includes('.') ? extension : '',
    )
    if (!taking.some((t) => normaliseUuid(t.key) === normaliseUuid(doc.contentTypeKey))) {
      const takers = taking.map((t) => t.name)
      throw new MediaLibraryError(
        'refused',
        `${shown} is a ${typeName}, which does not take a .${extension} file.`,
        takers.length > 0
          ? `A ${listed(takers)} would: import it as a new item instead.`
          : 'No media type on this site takes it.',
      )
    }
  }

  const changed: MediaUpdated['changed'] = []
  // A language it is not in yet starts with none of the default's file or words.
  const text = node.text ?? ''
  const view = culture
    ? (inLanguage(doc, text, culture) ?? {
        culture,
        name: text,
        values: doc.values.filter((v) => v.culture === null),
      })
    : mediaViewOf({ ...doc, name: text })
  const { values } = view
  const added = culture !== null && !languagesOf(doc).includes(culture)
  const edited: Record<string, unknown> = {}
  const name = view.culture ? view.name : text
  if (change.remove) changed.push('language')
  if (change.name !== undefined && (added || change.name !== name)) changed.push('name')
  if (change.alt !== undefined && propertyValue(values, IMAGE_ALT_TEXT_ALIAS) !== change.alt) {
    edited[IMAGE_ALT_TEXT_ALIAS] = change.alt
    changed.push('alt')
  }
  const fileValue = values.find((v) => v.alias === 'umbracoFile' && v.segment === null)
  const focalWas = focalOf(fileValue?.value)
  const focal = change.focal ?? focalWas
  if (change.focal && (focalWas?.left !== change.focal.left || focalWas?.top !== change.focal.top))
    changed.push('focal')
  if (change.file) changed.push('file')
  if (change.set?.length) {
    const set = await valuesSet(db, doc, change.set, culture, workspace, mediaPrincipal(actor))
    for (const [alias, value] of set)
      if (!sameValue(propertyValue(values, alias), value)) {
        edited[alias] = value
        if (!changed.includes('values')) changed.push('values')
      }
  }
  if (added && changed.length > 0) changed.push('language')
  const references = change.file
    ? await referencesTo(db, node.key, mediaPrincipal(actor), { take: MEDIA_PAGE_MAX })
    : undefined
  const done = async (): Promise<MediaUpdated> => ({
    key: node.key,
    name: change.name ?? name,
    path: await pathOf(db, node.key, workspace?.id),
    changed,
    culture: view.culture,
    ...(references ? { references } : {}),
  })
  if (changed.length === 0 || options.dryRun) return done()

  const editors = await editorsOf(db, doc.contentTypeKey, workspace)
  const cropper = editors.get('umbracoFile') === IMAGE_CROPPER_EDITOR_ALIAS
  let upload: string | undefined
  if (change.file) {
    upload = crypto.randomUUID()
    await writer.files.saveTemporary(upload, change.file)
  }
  if (upload || changed.includes('focal')) {
    const was = (fileValue?.value ?? {}) as Record<string, unknown>
    edited.umbracoFile = upload
      ? cropper
        ? {
            temporaryFileId: upload,
            crops: Array.isArray(was.crops) ? was.crops : [],
            focalPoint: focal,
          }
        : { temporaryFileId: upload }
      : { ...was, focalPoint: focal }
  }
  const saved = await writer.media.save(actor, node.key, {
    contentTypeKey: doc.contentTypeKey,
    parentKey: doc.parentKey,
    ...(change.remove
      ? { values: [], variants: [{ culture, segment: null, name: '' }] }
      : mediaEdit(doc, culture, { name: change.name, values: edited })),
  })
  if (!saved.ok)
    throw new MediaLibraryError(
      saved.kind === 'notFound'
        ? 'not_found'
        : saved.kind === 'forbidden'
          ? 'forbidden'
          : 'refused',
      saved.reason,
    )
  return done()
}

export interface FoldersMade {
  /** The folder the path names. */
  key: string
  path: string
  /** The folders made, top first; empty when they were all there. */
  made: string[]
}

/** Each folder along `path` that is missing, through the media operations; none already there. */
export async function makeFolders(
  writer: Pick<MediaWriter, 'db' | 'media' | 'workspace'>,
  actor: Actor,
  path: string,
): Promise<FoldersMade> {
  const { db } = writer
  const names = path
    .split('/')
    .map((name) => name.trim())
    .filter(Boolean)
  if (names.length === 0)
    throw new MediaLibraryError('usage', 'Name the folder to make, as /Gallery/2026.')
  const { workspace } = writer
  const nodes = new NodeRepository(db, { workspace: workspace?.id })
  const folderTypes = await createMediaPort(db).folderTypes()
  const folderType = folderTypes.find((t) => t.name === 'Folder') ?? folderTypes[0]
  const withFile = await fileTypeIds(db)
  const reach = reachOf(db, mediaPrincipal(actor), workspace?.id)
  const made: string[] = []
  let parent: NodeRow | undefined
  for (const [index, name] of names.entries()) {
    const shown = `/${names.slice(0, index + 1).join('/')}`
    const at = parent?.id ?? SystemNodes.Root
    const named = workspace
      ? await nodes.childrenCalled(at, [ObjectTypes.Media], name, workspace.id)
      : await nodes.childrenNamed(at, [ObjectTypes.Media], name)
    // What they may not be told of is as if it were not there: making one there is refused.
    const there: NodeRow[] = []
    for (const row of named) if (await reach.names(row)) there.push(row)
    if (there.length > 1)
      throw new MediaLibraryError('refused', `More than one item is named ${shown}.`)
    const found = there[0]
    if (found) {
      const typeId = await db.q
        .selectFrom('content')
        .select('content_type_id')
        .where('node_id', '=', found.id)
        .executeTakeFirst()
      if (typeId && withFile.has(Number(typeId.content_type_id)))
        throw new MediaLibraryError('refused', `${shown} is a file, not a folder.`)
      parent = found
      continue
    }
    if (!folderType)
      throw new MediaLibraryError('refused', 'This site has no media folder type to make one with.')
    const key = crypto.randomUUID()
    const created = await writer.media.create(actor, {
      key,
      contentTypeKey: folderType.key,
      parentKey: parent?.key ?? null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    if (!created.ok)
      throw new MediaLibraryError(
        created.kind === 'forbidden' ? 'forbidden' : 'refused',
        `${shown} was not made: ${created.reason}`,
      )
    parent = await nodes.byKey(created.key)
    if (!parent) throw new MediaLibraryError('refused', `${shown} was made, and is not found.`)
    made.push(shown)
  }
  return { key: (parent as NodeRow).key, path: `/${names.join('/')}`, made }
}

/** What reading or setting media permissions needs beyond the database. */
export interface MediaAccessContext {
  db: Db
  /** The folders wired bundles declare (story 198), by bundle name and node path. */
  bundleFolders?(): ReadonlyArray<{ bundle: string; nodePath: string }>
  /** Told after a change, with the item's key, for the media cache here. */
  onChange?(key: string): void | Promise<void>
  /** This server's name, on the cache instruction an item's change appends. */
  nodeId?: string
  /** Story 444: the member groups by name, and a creator's name, when another site holds the members. */
  memberGroups?(fresh?: boolean): Promise<string[]>
  memberName?(key: string): Promise<string | undefined>
}

/** A rule as the back office sends and shows it. */
export interface RuleBody {
  publicRead: boolean
  groups: MediaAccessGroup[]
  members?: MediaAccessMember[]
  newRead: MediaAccessEntry['newRead']
  newWrite: MediaAccessEntry['newWrite']
  /** File types members may upload below (story 198); empty is none. */
  memberTypes: string[]
  /** The largest file a member may upload below, in bytes; null sets none. */
  memberMaxBytes: number | null
}

const ruleBody = (entry: MediaAccessEntry): RuleBody => ({
  publicRead: entry.publicRead,
  groups: entry.groups,
  ...(entry.members?.length ? { members: [...entry.members] } : {}),
  newRead: entry.newRead,
  newWrite: entry.newWrite,
  memberTypes: entry.memberTypes,
  memberMaxBytes: entry.memberMaxBytes,
})

/** The bundles that use a folder: those declaring it, or one below it. Sorted, each once. */
export const bundlesUsing = (context: MediaAccessContext, id: number): string[] =>
  [
    ...new Set(
      (context.bundleFolders?.() ?? [])
        .filter((folder) => `,${folder.nodePath},`.includes(`,${id},`))
        .map((folder) => folder.bundle),
    ),
  ].sort()

/** What the Permissions dialog shows for a folder or item. */
export async function describeMediaAccess(context: MediaAccessContext, key: string) {
  const { db } = context
  const workspace = currentWorkspace()?.id
  const nodes = new NodeRepository(db, { workspace })
  const repo = new MediaAccessRepository(db, { workspace })
  const [node] = await nodes.namedIn(
    [await nodes.byKey(key)].flatMap((row) => row ?? []),
    workspace,
  )
  if (!node || !isOfType(node, ObjectTypes.Media, workspace)) return undefined
  const view = await workspaceView(db)
  const own = view ? ruleInView(view, node) : await repo.byNodeKey(key)
  const inherited = view
    ? await inheritedInView(view, node, nodes)
    : await repo.ruleFor(key, { above: true })
  const held = (await repo.itemAccess(key)) ?? {
    readPolicy: 'inherit' as const,
    writePolicy: 'inherit' as const,
    creatorMemberKey: null,
  }
  const item = node.workspaceId
    ? await madeItem(repo, view, node, held, inherited)
    : view && !held.creatorMemberKey
      ? itemInView(view, node.key, held)
      : held
  const fileRows = await db.q
    .selectFrom('content')
    .select('file_url')
    .where('node_id', '=', node.id)
    .execute()
  const above = inherited ? await nodes.byKey(inherited.nodeKey) : undefined
  const [from] = await nodes.namedIn(above ? [above] : [], workspace)
  const creatorName = !item.creatorMemberKey
    ? undefined
    : context.memberName
      ? await context.memberName(item.creatorMemberKey).catch(() => undefined)
      : (await new MemberRepository(db).byKey(item.creatorMemberKey))?.name
  const effective = own ?? inherited
  return {
    key: node.key,
    name: node.text ?? '',
    hasParent: node.parentId > 0,
    hasFile: Boolean(fileRows[0]?.file_url),
    own: own ? ruleBody(own) : null,
    inherited:
      inherited && from
        ? { from: { key: from.key, name: from.text ?? '' }, ...ruleBody(inherited) }
        : null,
    item: {
      readPolicy: item.readPolicy,
      writePolicy: item.writePolicy,
      creator: item.creatorMemberKey
        ? { key: item.creatorMemberKey, name: creatorName ?? null }
        : null,
    },
    protected: node.trashed || isProtectedMedia(item, effective ? ruleOf(effective) : undefined),
    memberGroups: context.memberGroups
      ? await context.memberGroups().catch(() => [])
      : await groupNamesHere(db),
    memberFileTypes: MEMBER_FILE_TYPES.map((type) => ({ id: type.id, label: type.label })),
    usedBy: bundlesUsing(context, node.id),
  }
}

export type MediaAccessState = NonNullable<Awaited<ReturnType<typeof describeMediaAccess>>>

/** What may be refused of a person reading or changing a node's permissions; undefined when allowed. */
export async function mediaAccessRefusal(
  db: Db,
  principal: Principal,
  node: NodeRow,
  change: boolean,
): Promise<'section' | 'forbidden' | undefined> {
  if (!hasSection(principal, 'media')) return 'section'
  if (!(await maySeeMedia(db, principal, node, currentWorkspace()?.id))) return 'forbidden'
  if (change && !fallbackPermissions(principal.groups).has(MediaPermissions.Update))
    return 'forbidden'
  return undefined
}

/** Why who may see one in the recycle bin is left as it is (story 1150). */
export async function mediaInBin(
  db: Db,
  principal: Principal | undefined,
  node: NodeRow,
  workspace = currentWorkspace()?.id,
): Promise<string | undefined> {
  const repo = new DocumentRepository(db, { kind: 'media', workspace })
  return inBinRefusal(repo, [node], async (key) => {
    const top = await repo.nodes.byKey(key)
    return !principal || (!!top && (await maySeeMedia(db, principal, top, workspace)))
  })
}

/**
 * A rule and an item's own policies saved as the dialog saves them; `rule` null takes the rule
 * off. In a workspace they go to its copy of the media access file, but for the policies of an
 * item a member uploaded, which are the site's own (story 544); in Main, recorded as `by`'s
 * edit. The refusal's words, or undefined once saved.
 */
export async function saveMediaAccess(
  context: MediaAccessContext,
  key: string,
  asked: {
    rule?: RuleBody | null
    item?: { readPolicy: MediaPolicy; writePolicy: MediaPolicy }
  },
  by?: string,
): Promise<string | undefined> {
  const rule = asked.rule && (await ruleNamed(context, key, asked.rule))
  if (typeof rule === 'string') return rule
  return saveNamed(context, key, { ...asked, rule }, by)
}

/**
 * Story 914: a rule with its groups as they are named; the words where a group or member it names
 * doesn't exist. One deleted since the rule here, or above, named it is kept: it lets nobody in.
 */
async function ruleNamed(
  context: MediaAccessContext,
  key: string,
  rule: RuleBody,
): Promise<RuleBody | string> {
  const { db } = context
  const state = await describeMediaAccess(context, key)
  const held = [state?.own, state?.inherited].flatMap((one) => one ?? [])
  const heldGroups = new Set(held.flatMap((one) => one.groups.map((g) => g.name)))
  const heldMembers = new Set(held.flatMap((one) => (one.members ?? []).map((m) => m.key)))
  const { found, absent } = await namedGroups(
    rule.groups.map((g) => g.name).filter((name) => !heldGroups.has(name)),
    context.memberGroups ?? (() => groupNamesHere(db)),
  )
  const members: string[] = []
  for (const { key: member } of rule.members ?? []) {
    if (heldMembers.has(member)) continue
    const there = context.memberName
      ? (await context.memberName(member)) !== undefined
      : (await new MemberRepository(db).byKey(member)) !== undefined
    if (!there) members.push(member)
  }
  const missing = absentFromRule({ groups: absent, members })
  if (missing) return missing
  const called = new Map(found.map((name) => [name.toLowerCase(), name]))
  return {
    ...rule,
    groups: mediaGroupsRenamed(rule.groups, (name) =>
      heldGroups.has(name) ? name : (called.get(name.toLowerCase()) ?? name),
    ),
  }
}

async function saveNamed(
  context: MediaAccessContext,
  key: string,
  body: {
    rule?: RuleBody | null
    item?: { readPolicy: MediaPolicy; writePolicy: MediaPolicy }
  },
  by?: string,
): Promise<string | undefined> {
  const { db } = context
  if (!currentWorkspace()) {
    await recordSettingsEdit(db, SETTINGS_MEDIA_ACCESS_FILE, by, (tx) =>
      saveShared({ ...context, db: tx }, key, body),
    )
    return undefined
  }
  const nodeKey = normaliseUuid(key)
  const { rule, item } = body
  const workspace = currentWorkspace()?.id
  const made = (await new NodeRepository(db, { workspace }).byKey(nodeKey))?.workspaceId != null
  const memberUpload =
    item !== undefined &&
    !made &&
    Boolean((await new MediaAccessRepository(db).itemAccess(nodeKey))?.creatorMemberKey)
  const fileItem = memberUpload ? undefined : item
  if (rule !== undefined || fileItem) {
    const place = settingsPlace(db, SETTINGS_MEDIA_ACCESS_FILE)
    const lines = readKeyedLines(await place.read())
    if (rule === null) lines.delete(`${RULE}${nodeKey}`)
    else if (rule) lines.set(`${RULE}${nodeKey}`, ruleLine(nodeKey, rule))
    if (fileItem) {
      // One made there says it inherits, or its publish would give it its folder's for new files.
      if (!made && fileItem.readPolicy === 'inherit' && fileItem.writePolicy === 'inherit')
        lines.delete(`${ITEM}${nodeKey}`)
      else
        lines.set(`${ITEM}${nodeKey}`, {
          key: `${ITEM}${nodeKey}`,
          read: fileItem.readPolicy,
          write: fileItem.writePolicy,
        })
    }
    const refused = await place.write(lines.size > 0 ? writeKeyedLines(lines.values()) : null, by)
    if (refused) return refused
  }
  if (memberUpload && item) await saveShared(context, key, { item })
  return undefined
}

async function saveShared(
  context: MediaAccessContext,
  key: string,
  body: {
    rule?: RuleBody | null
    item?: { readPolicy: MediaPolicy; writePolicy: MediaPolicy }
  },
): Promise<void> {
  const { rule, item } = body
  await context.db.transaction(async (tx) => {
    const writing = new MediaAccessRepository(tx)
    if (rule === null) await writing.remove(key)
    else if (rule) await writing.save({ nodeKey: key, ...rule })
    if (item) await writing.setItemAccess(key, item)
    // The item carries its own settings in every server's media cache (story 197).
    if (item)
      await appendCacheInstruction(tx, {
        kind: 'content',
        payload: { media: [normaliseUuid(key)] },
        by: context.nodeId,
      })
  })
  await context.onChange?.(normaliseUuid(key))
}

const RULE = 'rule:'
const ITEM = 'item:'

/** A rule as the media access file holds it (settings-files.ts). Pure. */
const ruleLine = (nodeKey: string, rule: RuleBody): KeyedItem => ({
  key: `${RULE}${nodeKey}`,
  publicRead: rule.publicRead,
  groups: [...rule.groups]
    .map((g) => ({ name: g.name, read: g.read, write: g.write }))
    .sort((a, b) => a.name.localeCompare(b.name)),
  members: [...(rule.members ?? [])]
    .map((m) => ({ key: normaliseUuid(m.key), read: m.read, write: m.write }))
    .sort((a, b) => (a.key < b.key ? -1 : 1)),
  newRead: rule.newRead,
  newWrite: rule.newWrite,
  memberTypes: [...rule.memberTypes].sort(),
  memberMaxBytes: rule.memberMaxBytes,
})

/** The media access file as a publish of the workspace leaves it, by key; undefined where it is Main's. */
async function workspaceView(
  db: Db,
  workspace = currentWorkspace()?.id,
): Promise<Map<string, KeyedItem> | undefined> {
  if (workspace === undefined) return undefined
  const files = new WorkspaceFileRepository(db)
  const own = (await files.changes(workspace, SETTINGS_MEDIA_ACCESS_FILE)).at(0)
  if (!own) return undefined
  const main = await mediaAccessFile.shared(db, SETTINGS_MEDIA_ACCESS_FILE)
  const merged = mergeKeyedLines(own.base, own.now, main, { prefer: 'mine' })
  return readKeyedLines(merged?.text ?? own.now)
}

/** Gives media copied from one workspace to another the policies and creator it has there. */
export async function copyMediaPolicies(
  db: Db,
  key: string,
  from: number,
  to: number,
): Promise<void> {
  const source = new MediaAccessRepository(db, { workspace: from })
  const held = await source.itemAccess(key)
  if (!held) return
  const target = new MediaAccessRepository(db, { workspace: to })
  await target.setCreator(key, held.creatorMemberKey)
  const view = await workspaceView(db, from)
  if (view?.has(`${ITEM}${normaliseUuid(key)}`))
    await target.setItemAccess(key, itemInView(view, key, held))
  else if (!(await source.stampedAtPublish(key))) await target.setItemAccess(key, held)
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

/** The rule a node's line sets, as the repository gives one. Pure. */
function ruleInView(view: Map<string, KeyedItem>, node: NodeRow): MediaAccessEntry | undefined {
  const line = view.get(`${RULE}${normaliseUuid(node.key)}`)
  if (!line) return undefined
  const members = list<MediaAccessMember>(line.members)
  return {
    nodeKey: node.key,
    nodeId: node.id,
    publicRead: line.publicRead === true,
    groups: list<MediaAccessGroup>(line.groups),
    ...(members.length > 0 ? { members } : {}),
    newRead: (line.newRead ?? null) as MediaAccessEntry['newRead'],
    newWrite: (line.newWrite ?? null) as MediaAccessEntry['newWrite'],
    memberTypes: list<string>(line.memberTypes),
    memberMaxBytes: typeof line.memberMaxBytes === 'number' ? line.memberMaxBytes : null,
  }
}

/** The nearest rule above a node in the workspace's file. */
async function inheritedInView(
  view: Map<string, KeyedItem>,
  node: NodeRow,
  nodes: NodeRepository,
): Promise<MediaAccessEntry | undefined> {
  const ids = node.path
    .split(',')
    .map(Number)
    .filter((id) => id > 0 && id !== node.id)
  const above = (await nodes.byIds(ids)).sort((a, b) => b.level - a.level)
  for (const row of above) {
    const rule = ruleInView(view, row)
    if (rule) return rule
  }
  return undefined
}

/** An item's own policies as the workspace's file sets them; inherit where it has no line. Pure. */
function itemInView(
  view: Map<string, KeyedItem>,
  key: string,
  held: { creatorMemberKey: string | null },
) {
  const line = view.get(`${ITEM}${normaliseUuid(key)}`)
  return {
    readPolicy: parseMediaPolicy(line?.read),
    writePolicy: parseMediaPolicy(line?.write),
    creatorMemberKey: held.creatorMemberKey,
  }
}

/** Who may read an item of a workspace's, as its settings and its place will be once it is published. */
export async function mediaOncePublished(
  db: Db,
  workspace: number,
  nodeId: number,
): Promise<{ access: MediaItemAccess; rule: MediaRule | undefined; trashed: boolean } | undefined> {
  const nodes = new NodeRepository(db, { workspace })
  const found = await nodes.byId(nodeId)
  if (!found) return undefined
  const place = (await placesIn(db, workspace)).of(found)
  const node = { ...found, path: place.ids.join(',') }
  const repo = new MediaAccessRepository(db, { workspace })
  const view = await workspaceView(db, workspace)
  const rules = view ? undefined : new Map((await repo.allRules()).map((r) => [r.nodeId, r]))
  const own = view && ruleInView(view, node)
  const over = view && (await inheritedInView(view, node, nodes))
  const above = rules
    ? nearestMediaRule(place.ids.slice(0, -1).join(','), rules)
    : over && ruleOf(over)
  const held = (await repo.itemsAccess([node.id])).get(node.id) ?? OPEN_MEDIA
  const isSet = view?.has(`${ITEM}${normaliseUuid(node.key)}`)
  const access =
    node.workspaceId && !isSet && (await repo.stampedAtPublish(node.key))
      ? { ...held, ...stampedPolicies(above) }
      : view && (isSet || (!node.workspaceId && !held.creatorMemberKey))
        ? itemInView(view, node.key, held)
        : held
  return {
    access,
    rule: rules?.get(node.id) ?? (own ? ruleOf(own) : above),
    trashed: place.binned || place.gone,
  }
}

/** The policies of an item made in a workspace: as set there, or what its publish will give it. */
async function madeItem(
  repo: MediaAccessRepository,
  view: Map<string, KeyedItem> | undefined,
  node: NodeRow,
  held: MediaItemAccess,
  above: MediaAccessEntry | undefined,
): Promise<MediaItemAccess> {
  if (view?.has(`${ITEM}${normaliseUuid(node.key)}`)) return itemInView(view, node.key, held)
  if (!(await repo.stampedAtPublish(node.key))) return held
  return { ...held, ...stampedPolicies(above ? ruleOf(above) : undefined) }
}

/** A folder's or item's permissions as `media access show` gives them. */
export interface MediaAccessView {
  key: string
  name: string
  path: string
  /** The dialog's one-line summary. */
  summary: string
  /** The dialog's form: who may see and change it, and whether it follows the folder above. */
  form: ReturnType<typeof formFor>
  /** Everything the dialog reads, including what `set` does not change. */
  state: MediaAccessState
}

async function accessView(context: MediaAccessContext, node: NodeRow): Promise<MediaAccessView> {
  const state = await describeMediaAccess(context, node.key)
  if (!state) throw new MediaLibraryError('not_found', 'The media item could not be found.')
  return {
    key: node.key,
    name: node.text ?? '',
    path: await pathOf(context.db, node.key, currentWorkspace()?.id),
    summary: summarise(state),
    form: formFor(state),
    state,
  }
}

const accessRefused = async (
  context: MediaAccessContext,
  actor: Actor,
  node: NodeRow,
  change: boolean,
) => {
  const principal = mediaPrincipal(actor)
  const refused = principal && (await mediaAccessRefusal(context.db, principal, node, change))
  if (refused === 'section')
    throw new MediaLibraryError('forbidden', 'Media permissions need the Media section.')
  if (refused)
    throw new MediaLibraryError(
      'forbidden',
      change
        ? 'You do not have permission to change who can see this.'
        : `You may not see "${node.text ?? node.key}".`,
    )
}

/** Who may see and change a folder or item. */
export async function mediaAccess(
  context: MediaAccessContext,
  actor: Actor,
  ref: string,
): Promise<MediaAccessView> {
  const node = await mediaNode(context.db, actor, ref, currentWorkspace()?.id)
  await accessRefused(context, actor, node, false)
  return accessView(context, node)
}

/** What `media access set` changes; each absent part is kept as it is. */
export interface MediaAccessChange {
  /** Who may see it: anyone with the link, or back-office users only. */
  see?: 'anyone' | 'back-office'
  /** Member groups, by name, given `level`. */
  groups?: string[]
  /** `read`: they may see it; `change`: see and change it; `none`: neither. */
  level?: 'read' | 'change' | 'none'
  /** True: follow the folder above again. False: its own settings, starting from the folder above's. */
  inherit?: boolean
}

/**
 * The dialog's form with a change made, refused when it names a group the site
 * does not have. Pure: the dialog's own rules turn the form into what is saved.
 */
export function changedForm(state: MediaAccessState, change: MediaAccessChange) {
  if (change.inherit === true) return { ...inheritedForm(state), inherit: true }
  const form = { ...formFor(state), inherit: false }
  form.groups = form.groups.map((g) => ({ ...g }))
  if (change.see) {
    form.read = change.see === 'anyone' ? 'public' : 'private'
    form.allMembers = false
  }
  for (const wanted of change.groups ?? []) {
    const row = form.groups.find((g) => g.name.toLowerCase() === wanted.trim().toLowerCase())
    if (!row || !state.memberGroups.some((name) => name.toLowerCase() === row.name.toLowerCase()))
      throw new MediaLibraryError(
        'not_found',
        `There is no member group "${wanted}".`,
        state.memberGroups.length > 0
          ? `The site's member groups are ${listed(state.memberGroups)}.`
          : 'This site has no member groups yet.',
      )
    const level = change.level ?? 'read'
    row.read = level !== 'none'
    row.write = level === 'change'
    if (level === 'read') {
      form.read = 'custom'
      form.allMembers = false
    }
    if (level === 'change') form.write = 'custom'
  }
  return form
}

/**
 * Sets who may see and change a folder or item, as the Permissions dialog sets
 * them; what the change does not name (chosen members, member uploads and the
 * defaults for new files) is kept.
 */
export async function setMediaAccess(
  context: MediaAccessContext,
  actor: Actor,
  ref: string,
  change: MediaAccessChange,
): Promise<MediaAccessView> {
  const node = await mediaNode(context.db, actor, ref, currentWorkspace()?.id)
  await accessRefused(context, actor, node, true)
  const binned = await mediaInBin(context.db, mediaPrincipal(actor), node)
  if (binned) throw new MediaLibraryError('refused', binned)
  const state = await describeMediaAccess(context, node.key)
  if (!state) throw new MediaLibraryError('not_found', 'The media item could not be found.')
  const request = requestFor(changedForm(state, change), state.item)
  const refused = await saveMediaAccess(
    context,
    node.key,
    {
      rule: request.rule as RuleBody | null,
      item: request.item as { readPolicy: MediaPolicy; writePolicy: MediaPolicy },
    },
    mediaPrincipal(actor)?.id,
  )
  if (refused) throw new MediaLibraryError('refused', refused)
  return accessView(context, node)
}

/** A change to permissions as a request body gives it; a sentence when it is not one. Pure. */
export function readAccessChange(raw: unknown): MediaAccessChange | string {
  if (!raw || typeof raw !== 'object') return 'Send the change to make.'
  const body = raw as Record<string, unknown>
  const out: MediaAccessChange = {}
  if (body.see !== undefined) {
    if (body.see !== 'anyone' && body.see !== 'back-office') return 'see is anyone or back-office.'
    out.see = body.see
  }
  if (body.groups !== undefined) {
    if (!Array.isArray(body.groups) || body.groups.some((g) => typeof g !== 'string' || !g.trim()))
      return 'groups is a list of member group names.'
    out.groups = body.groups as string[]
  }
  if (body.level !== undefined) {
    if (body.level !== 'read' && body.level !== 'change' && body.level !== 'none')
      return 'level is read, change or none.'
    out.level = body.level
  }
  if (body.inherit !== undefined) {
    if (typeof body.inherit !== 'boolean') return 'inherit is true or false.'
    out.inherit = body.inherit
  }
  if (out.inherit === true && (out.see || out.groups))
    return 'Following the folder above takes no other change.'
  return out
}
