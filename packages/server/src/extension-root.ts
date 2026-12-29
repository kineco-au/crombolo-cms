/**
 * What an extension owns in the site (story 459): its root page at the path it declares,
 * made at install under the page at the parent path, guarded while it is installed and
 * sent to the recycle bin when it is removed; and the pages and types its package ships,
 * recorded so editing one says whose it is. docs/extensions.md, "Its root".
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  type BundlePackage,
  type ExtensionRoot,
  rootParentPath,
  rootSegment,
  underRoot,
} from '@crombolo/backoffice-host/registry'
import type { ItemCheck, ItemCheckResult, ProtectedAction } from '@crombolo/content'
import {
  normaliseUuid,
  ObjectTypes,
  SEED_NAMESPACE,
  SystemNodes,
  sameValue,
  uuidV5,
} from '@crombolo/core'
import {
  AccessPageError,
  appendCacheInstruction,
  appliedValueKey,
  ContentAppliedRepository,
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  type ExtensionItem,
  type ExtensionItemKind,
  ExtensionItemRepository,
  heldSchemaState,
  itemsUsing,
  LanguageRepository,
  Locks,
  NodeRepository,
  type NodeRow,
  PublishBlockedError,
  WorkspaceRefusedError,
} from '@crombolo/data'
import { URL_NAME_ALIAS, urlSegmentFor } from '@crombolo/render'
import {
  DEFINITION_EXTENSION,
  dataTypeKeyFor,
  loadSchemaDirectory,
  saidOfText,
  typeKeyFor,
} from '@crombolo/schema'
import type { CarriedSections } from './bundle-sections.ts'
import type { CromboloConfig } from './config.ts'
import { syncSchemaDirectory } from './schema.ts'
import { publishSchema } from './schema-store.ts'
import { siteRoutesNow } from './site-routes.ts'

/** The root page's key: the same on every site that installs the extension. Pure. */
export const extensionRootKey = (packageName: string): string =>
  uuidV5(`extension-root:${packageName}`, SEED_NAMESPACE)

/** The line a page the extension ships, or its root, shows where it is edited. Pure. */
export const pageWarning = (name: string): string =>
  `This content belongs to the extension ${name}. Any changes here are lost if the extension is reinstalled or upgraded.`

/** The line a content, media or data type it ships shows. Pure. */
export const typeWarning = (name: string): string =>
  `This type belongs to the extension ${name}. Any changes here are lost if the extension is reinstalled or upgraded.`

/** A page as the tree walk sees it. */
interface PathPage {
  node: NodeRow
  name: string
}

const segmentOf = (node: NodeRow): string => urlSegmentFor(node.text ?? '', null)

async function documentChildren(db: Db, parentId: number): Promise<NodeRow[]> {
  return (await new NodeRepository(db).children(parentId, ObjectTypes.Document, 0, 10_000)).items
}

/**
 * The page answering a path in Main's tree, drafts included: `/` is the first page at
 * the top; below it, each segment a child's name gives, the top's other pages answering
 * their own segment, as Umbraco's default URLs have it. A page's URL name is not read.
 */
export async function pageAtPath(db: Db, path: string): Promise<PathPage | undefined> {
  const tops = await documentChildren(db, SystemNodes.Root)
  const home = tops[0]
  if (!home) return undefined
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) return { node: home, name: home.text ?? '' }
  let candidates = [...(await documentChildren(db, home.id)), ...tops.slice(1)]
  let found: NodeRow | undefined
  for (const segment of segments) {
    found = candidates.find((node) => segmentOf(node) === segment)
    if (!found) return undefined
    candidates = await documentChildren(db, found.id)
  }
  return found ? { node: found, name: found.text ?? '' } : undefined
}

/** Whether a site route's path answers at `path` or below it. Pure. */
export function routeAnswers(route: string, path: string): boolean {
  const fixed = route.replace(/[:*(].*$/, '').replace(/\/+$/, '') || '/'
  if (fixed !== '/' && (underRoot(path, fixed) || underRoot(fixed, path))) return true
  try {
    return new URLPattern({ pathname: route }).test({ pathname: path })
  } catch {
    return false
  }
}

/** The site routes the server mounts, but for those of `except`'s own extension. */
async function siteRoutePaths(
  config: CromboloConfig,
  except: string,
): Promise<{ path: string; owner: string }[]> {
  return [
    ...(await siteRoutesNow(config)).map(({ route }) => ({
      path: route.path,
      owner: "the site's route",
    })),
    ...config.bundles
      .filter((bundle) => bundle.id !== except)
      .flatMap((bundle) =>
        (bundle.routes ?? [])
          .filter((route) => route.options.audience !== 'backoffice')
          .map((route) => ({ path: route.path, owner: `the bundle ${bundle.id}'s route` })),
      ),
  ]
}

/** A page the package ships, as an install checks its key. */
export interface ShippedPage {
  key: string
  name: string
}

/** The pages a package's payload ships, read from its `nodes/`. */
export function shippedPagesIn(contentDir: string | undefined): ShippedPage[] {
  if (!contentDir) return []
  const dir = join(contentDir, 'nodes')
  if (!existsSync(dir)) return []
  const out: ShippedPage[] = []
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json')) continue
    try {
      const node = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        key?: unknown
        kind?: unknown
        variants?: { name?: unknown }[]
      }
      if (node.kind !== 'document' || typeof node.key !== 'string') continue
      const name = node.variants?.[0]?.name
      out.push({ key: node.key, name: typeof name === 'string' ? name : node.key })
    } catch {}
  }
  return out
}

/**
 * Why an extension cannot be installed here as its root and pages are, if it cannot: its
 * path answered by a page, a site route or another extension, no page at its parent path,
 * or a key it ships held here by something else. Read only.
 */
export async function extensionInstallProblem(
  db: Db,
  config: CromboloConfig,
  pkg: Pick<BundlePackage, 'id' | 'name' | 'packageName' | 'field'>,
  pages: readonly ShippedPage[],
): Promise<string | undefined> {
  const items = new ExtensionItemRepository(db)
  const nodes = new NodeRepository(db)
  const root = pkg.field.root
  const label = pkg.name
  if (root) {
    for (const other of await items.roots())
      if (
        other.extensionId !== pkg.id &&
        other.path &&
        (underRoot(other.path, root.path) || underRoot(root.path, other.path))
      )
        return `${label} cannot be installed at ${root.path}: the extension ${other.extensionName} owns ${other.path}.`
    const route = (await siteRoutePaths(config, pkg.id)).find((r) =>
      routeAnswers(r.path, root.path),
    )
    if (route)
      return `${label} cannot be installed at ${root.path}: ${route.owner} ${route.path} answers there.`
    const parentPath = rootParentPath(root.path)
    const parent = await pageAtPath(db, parentPath)
    if (!parent)
      return `${label} cannot be installed at ${root.path}: no page answers ${parentPath}, which its root page goes under.`
    const there = await pageAtPath(db, root.path)
    if (there && normaliseUuid(there.node.key) !== extensionRootKey(pkg.packageName))
      return `${label} cannot be installed at ${root.path}: the page "${there.name}" answers there.`
    const held = await nodes.byKey(extensionRootKey(pkg.packageName))
    if (held && held.objectType !== ObjectTypes.Document)
      return `${label} cannot be installed: its root page's key ${held.key} is another item's here.`
  }
  for (const page of pages) {
    const held = await nodes.byKey(page.key)
    if (!held) continue
    const owner = await items.ownerOf(page.key)
    if (owner && owner.extensionId !== pkg.id)
      return `${label} cannot be installed: the page "${page.name}" it ships has the key ${page.key}, which the extension ${owner.extensionName} owns here.`
    if (held.objectType !== ObjectTypes.Document)
      return `${label} cannot be installed: the page "${page.name}" it ships has the key ${page.key}, which another item here holds.`
  }
  return undefined
}

/**
 * The root page, made under the page at its parent path, of its type, in the parent's
 * languages, and published where the parent is; one already here is kept as it is, and
 * one in the recycle bin is restored under the parent. In the install's transaction,
 * which holds the content-tree lock, after the schema its type may come in.
 */
export async function placeExtensionRoot(
  tx: Db,
  pkg: Pick<BundlePackage, 'name' | 'packageName'>,
  root: ExtensionRoot,
  nodeId: string,
): Promise<{ node: NodeRow } | { problem: string }> {
  const key = extensionRootKey(pkg.packageName)
  const state = await heldSchemaState(tx)
  const repo = new DocumentRepository(tx, {
    nodeState: { version: state.version, revision: state.revision },
    nodeId,
    inTreeLock: true,
  })
  const nodes = new NodeRepository(tx)
  const parentPath = rootParentPath(root.path)
  const existing = await nodes.byKey(key)
  if (existing && !existing.trashed) return { node: existing }
  const parent = await pageAtPath(tx, parentPath)
  if (!parent)
    return {
      problem: `${pkg.name} cannot be installed at ${root.path}: no page answers ${parentPath}, which its root page goes under.`,
    }
  if (existing) {
    try {
      await repo.restore(key, parent.node.key)
    } catch (error) {
      if (error instanceof WorkspaceRefusedError)
        return { problem: `${pkg.name} cannot be installed at ${root.path}. ${error.message}` }
      if (!(error instanceof AccessPageError)) throw error
      const why = await error.said(async (page) => page === normaliseUuid(key))
      return { problem: `${pkg.name} cannot be installed at ${root.path}. ${why}` }
    }
    return { node: (await nodes.byKey(key)) as NodeRow }
  }
  const type = await new ContentTypeRepository(tx).byAlias(root.type)
  if (!type)
    return {
      problem: `${pkg.name}'s root page is of the type "${root.type}", which neither the site nor the extension has.`,
    }
  let cultures: string[] = []
  if (type.variesByCulture) {
    const above = await repo.byKey(parent.node.key)
    cultures = (above?.variants ?? [])
      .map((variant) => variant.culture)
      .filter((culture): culture is string => Boolean(culture))
    if (cultures.length === 0) {
      const fallback = (await new LanguageRepository(tx).all()).find((l) => l.isDefault)
      if (fallback) cultures = [fallback.isoCode]
    }
  }
  const name = rootSegment(root.path)
  const input = {
    key,
    contentTypeKey: type.key,
    parentKey: parent.node.key,
    values: [],
    variants:
      cultures.length > 0
        ? cultures.map((culture) => ({ culture, segment: null, name }))
        : [{ culture: null, segment: null, name }],
  }
  // Published where it can be: under a draft parent, or of a type whose values it lacks, a draft.
  try {
    const made = await repo.createAndPublish(input, cultures.length > 0 ? cultures : null)
    if (!made.ok) await repo.create(input)
  } catch (error) {
    if (!(error instanceof PublishBlockedError)) throw error
    await repo.create(input)
  }
  return { node: (await nodes.byKey(key)) as NodeRow }
}

/** A type's file by its path in a site or a package, as the kind of item it is. */
function itemKindOf(path: string): ExtensionItemKind | undefined {
  if (!path.endsWith(DEFINITION_EXTENSION)) return undefined
  if (path.startsWith('components/media-types/')) return 'media-type'
  if (path.startsWith('components/data-types/')) return 'data-type'
  if (/^components\/content-types\//.test(path)) return 'content-type'
  return undefined
}

/** A type's file: its kind, key and alias; undefined for anything else. */
function typeInFile(
  path: string,
  text: string,
): { kind: ExtensionItemKind; key: string; alias: string } | undefined {
  const kind = itemKindOf(path)
  if (!kind) return undefined
  const said = saidOfText(path, text)
  if (!said || (said.what !== 'type' && said.what !== 'data-type')) return undefined
  const { alias, key } = said.value
  const derived =
    kind === 'data-type'
      ? dataTypeKeyFor(alias)
      : typeKeyFor(kind === 'media-type' ? 'media' : 'document', alias)
  return { kind, key: normaliseUuid(key ?? derived), alias }
}

/** Story 462: the type a file at a path defines (`components/content-types/x.type.ts`), if one. */
export function typeOfSchemaFile(
  path: string,
  text: string | null,
): { kind: ExtensionItemKind; key: string; alias: string } | undefined {
  if (text === null) return undefined
  try {
    return typeInFile(path, text)
  } catch {
    return undefined
  }
}

/** The paths of a package's schema and components that may be types' files. */
const carriedTypePaths = (carried: CarriedSections) => [
  ...(carried.carries.schema ?? []),
  ...(carried.carries.components ?? []),
]

/** The content, media and data types a package carries. */
export function shippedTypes(
  carried: CarriedSections,
): { kind: ExtensionItemKind; key: string; alias: string }[] {
  const out: { kind: ExtensionItemKind; key: string; alias: string }[] = []
  for (const path of carriedTypePaths(carried)) {
    const file = carried.files.get(path)
    if (!itemKindOf(path) || !file) continue
    const type = typeInFile(path, readFileSync(file, 'utf8'))
    if (type) out.push(type)
  }
  return out
}

/** The files of `carried` defining a type of these keys: an extension's own, on an upgrade. */
export function typePathsOf(carried: CarriedSections, keys: ReadonlySet<string>): Set<string> {
  const out = new Set<string>()
  for (const path of carriedTypePaths(carried)) {
    const file = carried.files.get(path)
    if (!itemKindOf(path) || !file) continue
    const type = typeInFile(path, readFileSync(file, 'utf8'))
    if (type && keys.has(type.key)) out.add(path)
  }
  return out
}

/** Records what an install left the extension owning: its root, its pages and its types. */
export async function recordExtensionItems(
  tx: Db,
  pkg: Pick<BundlePackage, 'id' | 'name' | 'packageName' | 'field'>,
  pages: readonly ShippedPage[],
  carried: CarriedSections,
): Promise<void> {
  const root = pkg.field.root
  await new ExtensionItemRepository(tx).record(
    { id: pkg.id, name: pkg.name, packageName: pkg.packageName },
    [
      ...(root
        ? [{ kind: 'root' as const, key: extensionRootKey(pkg.packageName), path: root.path }]
        : []),
      ...pages.map((page) => ({ kind: 'page' as const, key: page.key })),
      ...shippedTypes(carried),
    ],
    ['root', 'page', 'content-type', 'media-type', 'data-type'],
  )
}

/**
 * Records the types an installed extension ships that its install did not: releases before
 * 0.103 missed its data and media types. One whose content was never applied is left alone.
 */
export async function recordMissedTypes(
  db: Db,
  packages: readonly Pick<BundlePackage, 'id' | 'name' | 'packageName' | 'field' | 'contentDir'>[],
): Promise<void> {
  const items = new ExtensionItemRepository(db)
  for (const pkg of packages) {
    if (pkg.field.bundleType !== 'extension' || !pkg.contentDir) continue
    const owned = await items.of(pkg.id)
    if (owned.length === 0) continue
    const known = new Set(owned.map((item) => item.key))
    const missed = [...shippedTypeFiles(pkg.contentDir).values()].filter(
      (type) => !known.has(type.key),
    )
    if (missed.length > 0)
      await items.record(
        { id: pkg.id, name: pkg.name, packageName: pkg.packageName },
        missed.map(({ kind, key, alias }) => ({ kind, key, alias })),
        [],
      )
  }
}

/**
 * Story 459: the root page of an extension that carries no content, made as an install's
 * content run makes it, and recorded as its own. Answers why it could not be, if it could not.
 */
export async function placeRootAlone(
  db: Db,
  config: Pick<CromboloConfig, 'nodeId'>,
  pkg: Pick<BundlePackage, 'id' | 'name' | 'packageName' | 'field'>,
): Promise<string | undefined> {
  const root = pkg.field.root
  if (!root) return undefined
  const placed = await db.locks.withLock(Locks.ContentTree, () =>
    db.transaction(async (tx) => {
      const made = await placeExtensionRoot(tx, pkg, root, config.nodeId)
      if ('problem' in made) return made.problem
      await recordExtensionItems(tx, pkg, [], { carries: {}, files: new Map() })
      return undefined
    }),
  )
  if (placed) return placed
  await appendCacheInstruction(db, {
    kind: 'content',
    payload: { extension: pkg.id },
    by: config.nodeId,
  }).catch(() => null)
  return undefined
}

/** The refusal a protected page's move, trash or delete gets, naming the extension. */
const protectedReason = (root: ExtensionItem, page: string | undefined): string =>
  `${page ? `"${page}" holds the root of` : 'This page is the root of'} the extension ${root.extensionName}, which owns ${root.path}: it cannot be moved or deleted while the extension is installed.`

/**
 * Story 459: why these pages may not be moved, trashed or deleted: an installed
 * extension's root, or a page above one, which would take it along.
 */
export async function protectedPageReason(
  db: Db,
  keys: readonly string[],
  _action: ProtectedAction,
): Promise<string | undefined> {
  const roots = await new ExtensionItemRepository(db).roots()
  if (roots.length === 0) return undefined
  const wanted = new Set(keys.map(normaliseUuid))
  const nodes = new NodeRepository(db)
  for (const root of roots) {
    if (wanted.has(root.key)) return protectedReason(root, undefined)
    const node = await nodes.byKey(root.key)
    if (!node) continue
    const above = node.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0 && id !== node.id)
    for (const row of await nodes.byIds(above))
      if (wanted.has(normaliseUuid(row.key))) return protectedReason(root, row.text ?? undefined)
  }
  return undefined
}

/**
 * Story 459: a save of an extension's root whose name, or URL name, would give it
 * another segment than its path's is refused: its address stays its path.
 */
export function createExtensionRootCheck(db: Db) {
  return async (item: ItemCheck): Promise<ItemCheckResult | undefined> => {
    const owner = await new ExtensionItemRepository(db).ownerOf(item.key)
    if (owner?.kind !== 'root' || !owner.path) return undefined
    const wanted = rootSegment(owner.path)
    const urlNames = item.values
      .filter((value) => value.alias === URL_NAME_ALIAS && typeof value.value === 'string')
      .map((value) => String(value.value))
      .filter((value) => value.trim().length > 0)
    const given = urlNames.length > 0 ? urlNames : [...(item.names ?? [item.name])]
    const wrong = given.find((name) => urlSegmentFor(name, null) !== wanted)
    if (wrong === undefined) return undefined
    return {
      refused: `"${wrong}" would move this page from ${owner.path}: it is the root of the extension ${owner.extensionName}, and its address stays ${owner.path} while the extension is installed. Give it a name, or a URL name, that makes "${wanted}".`,
    }
  }
}

/** What an item's owner answers: the extension, what it owns this as, and the line to show. */
export interface OwnerAnswer {
  extension: { id: string; name: string }
  kind: ExtensionItemKind
  warning: string
}

/** The installed extension that owns an item, with the line it shows; undefined for none. */
export async function ownerOfItem(db: Db, key: string): Promise<OwnerAnswer | undefined> {
  const owner = await new ExtensionItemRepository(db).ownerOf(key)
  if (!owner) return undefined
  const page = owner.kind === 'root' || owner.kind === 'page'
  return {
    extension: { id: owner.extensionId, name: owner.extensionName },
    kind: owner.kind,
    warning: page ? pageWarning(owner.extensionName) : typeWarning(owner.extensionName),
  }
}

/**
 * `GET …/crombolo/api/extensions/owner/{key}`: the owner, or `null` for an item no extension
 * owns. Not a 404: the back office asks for every item it opens, and the site's own are most.
 */
export async function answerOwner(db: Db, key: string): Promise<Response> {
  const answer = await ownerOfItem(db, key).catch(() => undefined)
  return Response.json(answer ?? null)
}

/** The response headers that name an item's owner to a tool reading it. */
export const OWNED_BY_HEADER = 'Crombolo-Owned-By'
export const OWNER_WARNING_HEADER = 'Crombolo-Owner-Warning'

const ITEM_PATH = /^(?:v\d+\/)?(document|document-type|media-type|data-type)\/([0-9a-f-]{36})$/i

/** Printable ASCII for a header: anything else percent-encoded. Pure. */
const headerSafe = (text: string): string =>
  text.replace(/[^\x20-\x7e]/g, (c) => encodeURIComponent(c))

/**
 * A Management API answer about a page or type an extension owns, with the headers that
 * say so: its id, and the line the back office shows. `rest` is the path after the API's
 * prefix; any other answer goes back as it came.
 */
export async function withOwnerHeaders(
  db: Db,
  rest: string,
  response: Response,
): Promise<Response> {
  const match = ITEM_PATH.exec(rest)
  if (!match || response.status >= 300) return response
  const answer = await ownerOfItem(db, match[2] as string).catch(() => undefined)
  if (!answer) return response
  const out = new Response(response.body, response)
  out.headers.set(OWNED_BY_HEADER, answer.extension.id)
  out.headers.set(OWNER_WARNING_HEADER, headerSafe(answer.warning))
  return out
}

/** An installed extension's root, as Installed and a remove's warning name it. */
export interface RootSummary {
  key: string
  name: string
  path: string
  /** The pages under it, in Main and not in the recycle bin. */
  pages: number
  /** What removing the extension does with them. */
  warning: string
}

/** The line a remove shows for an extension with a root. Pure. */
export function rootRemovalLine(root: { name: string; path: string; pages: number }): string {
  const under =
    root.pages === 0
      ? ','
      : root.pages === 1
        ? ', and the page under it,'
        : `, and the ${root.pages} pages under it,`
  return `Its root, ${root.name} (${root.path})${under} ${root.pages === 0 ? 'goes' : 'go'} to the recycle bin.`
}

/** An installed extension's root page, with how many pages are under it; undefined for none. */
export async function rootSummary(db: Db, extensionId: string): Promise<RootSummary | undefined> {
  const root = (await new ExtensionItemRepository(db).of(extensionId)).find(
    (item) => item.kind === 'root',
  )
  if (!root?.path) return undefined
  const nodes = new NodeRepository(db)
  const node = await nodes.byKey(root.key)
  if (!node || node.trashed) return undefined
  const pages = (await nodes.descendants(node, [ObjectTypes.Document])).length
  const summary = {
    key: root.key,
    name: node.text ?? rootSegment(root.path),
    path: root.path,
    pages,
  }
  return { ...summary, warning: rootRemovalLine(summary) }
}

/**
 * Story 459: removing an extension sends its root and everything under it to the recycle
 * bin, and marks what it owns removed, its types kept until the bin holds none of their
 * content. Answers the root it sent there, if any; throws `AccessPageError`, with nothing
 * removed, where a page outside it signs in on one of its pages.
 */
export async function removeExtensionItems(
  db: Db,
  config: CromboloConfig,
  extensionId: string,
): Promise<RootSummary | undefined> {
  const summary = await new DocumentRepository(db, { nodeId: config.nodeId }).atomically(
    async (pages, tx) => {
      const root = await rootSummary(tx, extensionId)
      if (root) await pages.moveToRecycleBin(root.key)
      await new ExtensionItemRepository(tx).remove(extensionId)
      return root
    },
  )
  await sweepExtensionTypes(db, config)
  return summary
}

/** The pages a refusal may name to who manages extensions: an administrator's all, or none. */
export const openableBy = (actor: { isAdmin: boolean; source: 'request' | 'cli' }) =>
  actor.isAdmin || actor.source === 'cli' ? ('everyone' as const) : async () => false

/**
 * Story 816: why an extension's root may not go, one of its pages being the sign-in or
 * no-access page of one that stays, named where this person may open it.
 */
export async function rootInUse(
  db: Db,
  extensionId: string,
  mayOpen: Parameters<AccessPageError['said']>[0],
): Promise<string | undefined> {
  const root = await rootSummary(db, extensionId)
  if (!root) return undefined
  try {
    await new DocumentRepository(db).assertAccess('trash', [root.key])
    return undefined
  } catch (error) {
    if (error instanceof AccessPageError) return error.said(mayOpen)
    throw error
  }
}

/** The file defining a type in the site, found by its key. */
function schemaFileOf(
  config: Pick<CromboloConfig, 'schemaDir' | 'componentsDir'>,
  item: Pick<ExtensionItem, 'kind' | 'key'>,
): string | undefined {
  const loaded = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
  for (const file of loaded.files.values()) {
    const shown = file.startsWith(config.componentsDir)
      ? `components${file.slice(config.componentsDir.length)}`
      : `schema${file.slice(config.schemaDir.length)}`
    if (!existsSync(file)) continue
    const type = typeInFile(shown.split(sep).join('/'), readFileSync(file, 'utf8'))
    if (type?.kind === item.kind && type.key === item.key) return file
  }
  return undefined
}

/**
 * The types removed extensions left that no content is of any more, the bin included, and no page has blocks of,
 * taken out of the site's schema; a data type once its extension's other types have
 * gone and no type of the site's uses it. Run once the bin is emptied, a page is deleted from it, and at start. Answers
 * the aliases removed. A sync that refuses puts the files back, and they wait.
 */
export async function sweepExtensionTypes(db: Db, config: CromboloConfig): Promise<string[]> {
  const items = new ExtensionItemRepository(db)
  const waiting = await items.removedTypes()
  if (waiting.length === 0) return []
  const documents = new ContentTypeRepository(db)
  const media = new ContentTypeRepository(db, { kind: 'media' })
  const going: ExtensionItem[] = []
  const staying = new Set<string>()
  for (const item of waiting) {
    if (item.kind === 'data-type') continue
    const count = await (item.kind === 'media-type' ? media : documents).contentCount(item.key)
    const { blocks } = await itemsUsing(db, {
      key: item.key,
      kind: item.kind === 'media-type' ? 'media' : 'document',
    })
    if (count === 0 && blocks.length === 0) going.push(item)
    else staying.add(item.extensionId)
  }
  const leaving = new Set(going.map((item) => item.key))
  const dataTypes = new DataTypeRepository(db)
  for (const item of waiting) {
    if (item.kind !== 'data-type' || staying.has(item.extensionId)) continue
    const users = await dataTypes.referencedBy(item.key)
    const elsewhere = await dataTypes.usedInWorkspace(item.key)
    if (!elsewhere && users.every((user) => leaving.has(user.contentType.key))) going.push(item)
  }
  if (going.length === 0) return []
  const removed: { item: ExtensionItem; file: string | undefined; text: string | undefined }[] = []
  for (const item of going) {
    const file = schemaFileOf(config, item)
    const text = file ? readFileSync(file, 'utf8') : undefined
    if (file) rmSync(file, { force: true })
    removed.push({ item, file, text })
  }
  if (removed.some((entry) => entry.file)) {
    const report = await syncSchemaDirectory(
      db,
      config,
      { nodeId: config.nodeId, revision: config.schemaRevision },
      { running: true },
    ).catch(() => undefined)
    if (!report || report.action === 'refused' || report.action === 'skipped-older') {
      for (const entry of removed)
        if (entry.file && entry.text) writeFileSync(entry.file, entry.text)
      return []
    }
    if (config.schemaStore) await publishSchema(config.schemaStore, config.schemaDir)
  }
  const byExtension = new Map<string, ExtensionItem[]>()
  for (const { item } of removed)
    byExtension.set(item.extensionId, [...(byExtension.get(item.extensionId) ?? []), item])
  for (const [id, list] of byExtension) await items.forget(id, list)
  return removed.flatMap(({ item }) => (item.alias ? [item.alias] : []))
}

/** What an upgrade replaces that the site changed since the extension was installed. */
export interface UpgradeChanges {
  extension: { id: string; name: string; version: string }
  /** Its pages changed here since the install applied them. */
  pages: { key: string; name: string }[]
  /** Its types whose definition here is not the one the installed version shipped. */
  types: { kind: ExtensionItemKind; key: string; alias: string }[]
  /** The fields the site added to its types, which go with the upgrade, values and all. */
  fields: { type: string; alias: string }[]
  /** Each of them as a line to show before the upgrade runs; one line when there are none. */
  lines: string[]
}

const KIND_WORDS: Partial<Record<ExtensionItemKind, string>> = {
  'content-type': 'content type',
  'media-type': 'media type',
  'data-type': 'data type',
}

/** The lines an upgrade shows of what it replaces. Pure. */
export function upgradeLines(
  name: string,
  changes: Pick<UpgradeChanges, 'pages' | 'types' | 'fields'>,
): string[] {
  if (changes.pages.length + changes.types.length + changes.fields.length === 0)
    return [`Nothing ${name} ships has been changed here since it was installed.`]
  return [
    ...changes.pages.map(
      (page) =>
        `The page "${page.name}" was changed here since ${name} was installed: the upgrade replaces it with the new version's.`,
    ),
    ...changes.types.map(
      (type) =>
        `The ${KIND_WORDS[type.kind] ?? 'type'} "${type.alias}" was changed here since ${name} was installed: the upgrade replaces it with the new version's.`,
    ),
    ...changes.fields.map(
      (field) =>
        `The field "${field.alias}" this site added to "${field.type}" goes with the upgrade, and its values with it.`,
    ),
  ]
}

/** A definition as compared across sites: its key aside, which a sync may write back. */
const definitionOf = (file: string, text: string) => {
  const said = saidOfText(file, text)
  const parsed =
    said && (said.what === 'type' || said.what === 'data-type')
      ? (said.value as unknown as Record<string, unknown>)
      : undefined
  if (!parsed) return undefined
  const { key: _key, ...rest } = parsed
  return rest
}

interface ShippedTypeFile {
  kind: ExtensionItemKind
  key: string
  alias: string
  file: string
  text: string
}

/** The type files a package ships, by key: each one's path in it and its text. */
function shippedTypeFiles(contentDir: string | undefined): Map<string, ShippedTypeFile> {
  const out = new Map<string, ShippedTypeFile>()
  if (!contentDir) return out
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else {
        const file = relative(contentDir, path).split(sep).join('/')
        if (!itemKindOf(file)) continue
        const text = readFileSync(path, 'utf8')
        const type = typeInFile(file, text)
        if (type) out.set(type.key, { ...type, file, text })
      }
    }
  }
  walk(join(contentDir, 'schema'))
  walk(join(contentDir, 'components'))
  return out
}

/**
 * Story 459: what upgrading an installed extension replaces that this site changed: each
 * page it ships whose values, names or place differ from what its install applied, each
 * type whose definition differs from the one the installed version ships (read from the
 * package still in its root), and each field the site added to one. Read only.
 */
export async function upgradeChanges(
  db: Db,
  config: Pick<CromboloConfig, 'schemaDir' | 'componentsDir'>,
  pkg: Pick<BundlePackage, 'id' | 'name' | 'version' | 'contentDir'>,
): Promise<UpgradeChanges> {
  const owned = await new ExtensionItemRepository(db).of(pkg.id)
  const pages: UpgradeChanges['pages'] = []
  const ownPages = owned.filter((item) => item.kind === 'page')
  const applied = await new ContentAppliedRepository(db).byKeys(ownPages.map((item) => item.key))
  const state = await currentSchemaState(db)
  const documents = new DocumentRepository(db, {
    nodeState: { version: state.version, revision: state.revision },
  })
  for (const item of ownPages) {
    const base = applied.get(item.key)
    const current = await documents.byKey(item.key)
    if (!base || !current) continue
    const values = new Map(
      current.values.map((v) => [
        appliedValueKey(v.alias, v.culture, v.segment, v.environment),
        v.value,
      ]),
    )
    // Before 0.117.0 a field with a value for an environment kept only one of its values.
    const unsure = new Set(
      base.byEnvironment
        ? []
        : current.values.flatMap((v) =>
            v.environment ? [appliedValueKey(v.alias, v.culture, v.segment)] : [],
          ),
    )
    const heldIn = (key: string, value: unknown) =>
      unsure.has(key)
        ? current.values.some(
            (v) =>
              appliedValueKey(v.alias, v.culture, v.segment) === key && sameValue(v.value, value),
          )
        : sameValue(values.get(key), value)
    const names = new Map(current.variants.map((v) => [v.culture ?? '', v.name]))
    const changed =
      Object.entries(base.values).some(([key, value]) => !heldIn(key, value)) ||
      Object.entries(base.names).some(([culture, name]) => names.get(culture) !== name)
    if (changed) pages.push({ key: item.key, name: current.variants[0]?.name ?? item.key })
  }
  const shipped = shippedTypeFiles(pkg.contentDir)
  const types: UpgradeChanges['types'] = []
  const fields: UpgradeChanges['fields'] = []
  for (const item of owned) {
    if (!['content-type', 'media-type', 'data-type'].includes(item.kind)) continue
    const theirs = shipped.get(item.key)
    const file = schemaFileOf(config, item)
    if (!theirs || !file) continue
    const here = definitionOf(theirs.file, readFileSync(file, 'utf8'))
    const there = definitionOf(theirs.file, theirs.text)
    if (!here || !there) continue
    const alias = item.alias ?? String(here.alias ?? item.key)
    if (JSON.stringify(here) !== JSON.stringify(there))
      types.push({ kind: item.kind, key: item.key, alias })
    const theirFields = new Set(
      ((there.properties as { alias: string }[] | undefined) ?? []).map((p) => p.alias),
    )
    for (const property of (here.properties as { alias: string }[] | undefined) ?? [])
      if (!theirFields.has(property.alias)) fields.push({ type: alias, alias: property.alias })
  }
  const changes = { pages, types, fields }
  return {
    extension: { id: pkg.id, name: pkg.name, version: pkg.version },
    ...changes,
    lines: upgradeLines(pkg.name, changes),
  }
}
