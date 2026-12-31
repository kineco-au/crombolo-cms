/**
 * How a command names Library elements and folders (story 361): `library:/<folder…>/<name>`, as
 * content files write the path after the scheme, or a key; `library:/` is the Library's top. A
 * path with no scheme is always a page, so no page name is reserved.
 */
import type { Principal } from '@crombolo/api-management/domain'
import { type ElementOperations, mayInLibrary, type Refusal } from '@crombolo/content'
import type { ElementWriteKind } from '@crombolo/content/rules'
import {
  type ContentTypeAggregate,
  type DocumentAggregate,
  type DocumentValidationError,
  ObjectTypes,
  validationPath,
} from '@crombolo/core'
import {
  type Db,
  type DocumentRepository,
  describeRefFailure,
  isOfType,
  looksLikeKey,
  NodeRepository,
  type NodeRow,
  pathSegments,
} from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import type { PropertyEditor } from '../seed/values.ts'
import { type ContentAsked, placeOf } from './asked.ts'
import { languageHint, type PageSite, withPages } from './pages.ts'
import { holdsSectionOf, reachOf, resolveWithin } from './reach.ts'

export const LIBRARY_SCHEME = 'library:'

const LIBRARY_TYPES: readonly string[] = [ObjectTypes.ElementContainer, ObjectTypes.Element]
const isLibraryNode = (node: NodeRow, workspace?: number) =>
  LIBRARY_TYPES.some((type) => isOfType(node, type, workspace))
export const isFolder = (node: NodeRow) => node.objectType === ObjectTypes.ElementContainer

/** The path after `library:`, when a reference has the scheme; undefined otherwise. */
export function libraryPath(ref: string): string | undefined {
  const trimmed = ref.trim()
  return trimmed.toLowerCase().startsWith(LIBRARY_SCHEME)
    ? trimmed.slice(LIBRARY_SCHEME.length)
    : undefined
}

/**
 * Whether a reference names something in the Library: one with the scheme, or a
 * key the Library has. A key is looked up among pages and the Library alike.
 */
export async function inLibrary(
  db: Db,
  person: Principal | undefined,
  ref: string,
  workspace?: number,
): Promise<boolean> {
  if (libraryPath(ref) !== undefined) return true
  if (!looksLikeKey(ref.trim())) return false
  const node = await new NodeRepository(db, { workspace }).byKey(ref.trim())
  return (
    node !== undefined &&
    isLibraryNode(node, workspace) &&
    (await reachOf(db, person, workspace).holds(node))
  )
}

/** Whether a reference is the Library's top, `library:/`. */
export const isLibraryTop = (ref: string): boolean => {
  const path = libraryPath(ref)
  return path !== undefined && pathSegments(path).length === 0
}

/** A hint at the Library form, when a page path names nothing but the Library has it. */
export async function libraryHint(
  db: Db,
  person: Principal | undefined,
  ref: string,
  workspace?: number,
): Promise<string | undefined> {
  if (!holdsSectionOf(person, true)) return undefined
  if (looksLikeKey(ref.trim()) || libraryPath(ref) !== undefined) return undefined
  const found = await resolveWithin(db, person, LIBRARY_TYPES, ref, workspace)
  return found.ok && isLibraryNode(found.node, workspace)
    ? `In the Library, name it library:/${pathSegments(ref).join('/')}`
    : undefined
}

/** A hint at the page form, when a Library path names nothing but a page has it. */
async function pageHint(
  db: Db,
  person: Principal | undefined,
  ref: string,
  workspace?: number,
): Promise<string | undefined> {
  const path = libraryPath(ref)
  if (path === undefined || !holdsSectionOf(person, false)) return undefined
  const found = await resolveWithin(db, person, [ObjectTypes.Document], path, workspace)
  return found.ok && isOfType(found.node, ObjectTypes.Document, workspace)
    ? `A page is named by its path alone: /${pathSegments(path).join('/')}`
    : undefined
}

/** The Library item a reference names: an element or a folder; null for the top. */
export async function resolveLibrary(
  db: Db,
  person: Principal | undefined,
  ref: string,
  workspace?: number,
): Promise<NodeRow | null> {
  const path = libraryPath(ref)
  if (path !== undefined && pathSegments(path).length === 0) return null
  const resolved = await resolveWithin(db, person, LIBRARY_TYPES, path ?? ref, workspace)
  if (!resolved.ok)
    throw new CommandRefusal(
      'not_found',
      describeRefFailure(ref, resolved),
      await pageHint(db, person, ref, workspace),
    )
  if (!isLibraryNode(resolved.node, workspace))
    throw new CommandRefusal(
      'not_found',
      `"${ref}" is not in the Library.`,
      'A page is named by its path or key with no library: in front.',
    )
  return resolved.node
}

/** A page path given where a Library item is needed, or the reverse, refused naming the other. */
export function oneKind(refs: ReadonlyArray<{ ref: string; library: boolean }>): boolean {
  const library = refs.filter((r) => r.library)
  if (library.length > 0 && library.length < refs.length)
    throw new CommandRefusal(
      'usage',
      'Name pages or Library items, not both: each is checked by its own rules.',
      'Run it once for the pages and once for the Library items, named library:/…',
    )
  return library.length > 0
}

/** A Library item's place by name: `library:/Menus/Main`. */
export async function libraryPathOf(
  db: Db,
  node: NodeRow | null,
  workspace?: number,
): Promise<string> {
  if (!node) return `${LIBRARY_SCHEME}/`
  const ids = node.path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)
  const nodes = new NodeRepository(db, { workspace })
  const rows = await nodes.namedIn(await nodes.byIds(ids), workspace)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const names = ids.flatMap((id) => {
    const row = byId.get(id)
    return row && isLibraryNode(row, workspace) ? [row.text ?? row.key] : []
  })
  return `${LIBRARY_SCHEME}/${names.join('/')}`
}

/** Refused for want of what opens pages, here and on a hosted site. */
export const PAGES_NEEDED = "Pages need the Pages section, which your groups don't give you."

/**
 * The section a path needs, for someone signed in: Library for the Library, else Pages,
 * which is what opens pages since story 385; Content alone opens nothing (story 419).
 */
export function needSection(person: Principal | undefined, library: boolean): void {
  if (!holdsSectionOf(person, library))
    throw new CommandRefusal(
      'refused',
      library
        ? "The Library needs the Library section, which your groups don't give you."
        : PAGES_NEEDED,
    )
}

/** A Library verb the person asking needs before anything is read or changed. */
export function needLibraryVerb(person: Principal | undefined, kind: ElementWriteKind): void {
  if (person && !mayInLibrary(person, kind))
    throw new CommandRefusal('refused', 'You may not do that in the Library.')
}

export interface LibrarySite extends PageSite {
  items: ElementOperations
  elements: DocumentRepository
}

/** The Library's operations, in the place asked for. */
export async function withLibrary<T>(
  asked: ContentAsked,
  work: (site: LibrarySite) => Promise<T>,
  options: { reading?: boolean } = {},
): Promise<T> {
  return withPages(
    asked,
    async (site) =>
      work({
        ...site,
        items: await site.place.library(),
        elements: site.operations.repository.ofKind('element'),
        get workspace() {
          return site.workspace
        },
      }),
    options,
  )
}

export interface FoundElement {
  folder: false
  node: NodeRow
  doc: DocumentAggregate
  type: ContentTypeAggregate
  editors: Map<string, PropertyEditor>
  /** `library:/Menus/Main` */
  path: string
}

export interface FoundFolder {
  folder: true
  node: NodeRow
  path: string
}

/** The element a reference names, with its type and its properties' editors, or the folder. */
export async function findLibraryItem(
  site: LibrarySite,
  ref: string,
): Promise<FoundElement | FoundFolder> {
  const node = await resolveLibrary(site.db, site.person, ref, site.workspace?.id)
  if (!node)
    throw new CommandRefusal('usage', 'library:/ is the top of the Library: name an item in it.')
  const path = await libraryPathOf(site.db, node, site.workspace?.id)
  if (isFolder(node)) return { folder: true, node, path }
  const doc = await site.elements.byKey(node.key)
  if (!doc) throw new CommandRefusal('not_found', `"${ref}" is not in the Library.`)
  const type = await site.lookup.typeByKey('document', doc.contentTypeKey)
  if (!type) throw new CommandRefusal('not_found', `The type of "${ref}" is not on this site.`)
  return {
    folder: false,
    node,
    doc,
    type,
    editors: await site.lookup.editorsOf('document', type),
    path,
  }
}

/** The element a reference names; a folder refused. */
export async function findElement(site: LibrarySite, ref: string): Promise<FoundElement> {
  const found = await findLibraryItem(site, ref)
  if (found.folder)
    throw new CommandRefusal('refused', `${found.path} is a Library folder, not an element.`)
  return found
}

/** A Library operation's refusal as the command's failure, with each property's reasons. */
export function refusedInLibrary(result: Refusal): CommandRefusal {
  const errors = (result as { errors?: DocumentValidationError[] }).errors ?? []
  return new CommandRefusal(
    result.kind === 'notFound' ? 'not_found' : 'refused',
    `Nothing was changed: ${result.reason}`,
    languageHint(result),
    errors.length > 0 ? { details: errors.map(errorLine) } : {},
  )
}

/** Whether a command's reference is in the Library, opening the site only to look a key up. */
export async function refersToLibrary(
  asked: ContentAsked,
  ref: string,
  options: { reading?: boolean } = {},
): Promise<boolean> {
  if (libraryPath(ref) !== undefined) return true
  if (!looksLikeKey(ref.trim())) return false
  return asked.withSite(async (site) => {
    const { workspace } = await placeOf(site, asked, options)
    return inLibrary(site.db, asked.person, ref, workspace?.id)
  })
}

/** A Library path given where a page is needed, refused naming the page form. */
export function notALibraryPath(ref: string, what = 'This'): void {
  const path = libraryPath(ref)
  if (path !== undefined)
    throw new CommandRefusal(
      'usage',
      `${what} works on pages, and "${ref}" is in the Library.`,
      `A page is named by its path alone: /${pathSegments(path).join('/')}`,
    )
}

/** What a save found wrong with one property. */
export const errorLine = (e: DocumentValidationError): string =>
  `${e.alias}${e.culture ? ` (${e.culture})` : ''}${e.path ? ` at ${validationPath(e)}` : ''}: ${e.messages.join('; ')}`
