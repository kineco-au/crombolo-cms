/**
 * The `content` commands on a Library path (story 361): what each does for an
 * element or a folder, through the Library operations. The page operations hand
 * over here when they are given `library:/…`.
 */
import { FOLDER_HOLDS_ITEMS } from '@crombolo/content'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import { FolderRepository, NodeRepository, type NodeRow, pathSegments } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { segmentOf } from '../seed/export.ts'
import { seedKey } from '../seed/keys.ts'
import type { ContentAsked } from './asked.ts'
import type { ContentMade, ContentUpdated, NewContent, UpdateContent } from './content.ts'
import {
  findElement,
  findLibraryItem,
  inLibrary,
  isFolder,
  isLibraryTop,
  LIBRARY_SCHEME,
  type LibrarySite,
  libraryPath,
  needLibraryVerb,
  needSection,
  refusedInLibrary,
  resolveLibrary,
  withLibrary,
} from './library.ts'
import { chosenKey, madeBefore, madeIn, makeOnce } from './made.ts'
import { languageNamed, languagesPublished, variantsNamed, withValuesSet } from './pages.ts'
import { type BroughtBack, type PublishContent, type Published, standingOf } from './publish.ts'
import { needTop, resolveWithin } from './reach.ts'
import type { Copied, CopyContent, DeleteContent, Moved, NodeNamed, Selected } from './tree.ts'

const ELEMENT = { objectType: ObjectTypes.Element }

const nameOf = (node: NodeRow | null) => node?.text ?? node?.key ?? ''

const nodeNamed = (node: NodeRow | null): NodeNamed | null =>
  node ? { key: node.key, name: nameOf(node) } : null

/** Each Library item named, once, in the order given; the top refused. */
async function libraryItems(site: LibrarySite, refs: readonly string[]): Promise<NodeRow[]> {
  const out: NodeRow[] = []
  for (const ref of refs) {
    const node = await resolveLibrary(site.db, site.person, ref, site.workspace?.id)
    if (!node)
      throw new CommandRefusal('usage', 'library:/ is the top of the Library: name an item in it.')
    if (!out.some((seen) => seen.id === node.id)) out.push(node)
  }
  return out
}

/** The folder `--to` names in the Library, or null for its top; a page path refused. */
async function libraryPlace(site: LibrarySite, to: string): Promise<NodeRow | null> {
  if (!(await inLibrary(site.db, site.person, to, site.workspace?.id)))
    throw new CommandRefusal(
      'usage',
      `--to "${to}" is a page path: Library items go into a Library folder.`,
      'Name one as library:/<folder>, or library:/ for the top of the Library.',
    )
  if (isLibraryTop(to)) {
    needTop(site.person, 'element')
    return null
  }
  const node = await resolveLibrary(site.db, site.person, to, site.workspace?.id)
  if (node && !isFolder(node))
    throw new CommandRefusal('refused', `--to names an element: Library items go into folders.`)
  return node
}

/** An operation's refusal, with what was done to the items before it. */
const refusedAfter = (result: Parameters<typeof refusedInLibrary>[0], done: unknown) => {
  const { kind, message, hint, details } = refusedInLibrary(result)
  return new CommandRefusal(kind, message, hint, { ...(details ? { details } : {}), done })
}

/** Refuses the whole selection for the first in the recycle bin, before anything is done (story 1150). */
async function refuseBinned(
  asked: ContentAsked,
  site: LibrarySite,
  items: readonly NodeRow[],
): Promise<void> {
  for (const { key } of items) {
    const reason = await site.items.inBinWords(asked.libraryActor(), key)
    if (reason) throw refusedInLibrary({ ok: false, kind: 'conflict', status: 409, reason })
  }
}

/** Elements and folders moved, with what folders hold. */
export function moveLibrary(
  asked: ContentAsked,
  { refs, to, dryRun }: { refs: readonly string[]; to: string; dryRun: boolean },
): Promise<Moved> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const items = await libraryItems(site, refs)
    const target = await libraryPlace(site, to)
    const parentId = target?.id ?? SystemNodes.Root
    for (const node of items) {
      needLibraryVerb(asked.person, isFolder(node) ? 'moveFolder' : 'move')
      if (target && (target.id === node.id || `${target.path},`.startsWith(`${node.path},`)))
        throw new CommandRefusal(
          'refused',
          `Nothing was moved: ${nameOf(node)} cannot go inside itself.`,
        )
    }
    await refuseBinned(asked, site, items)
    const out: Selected['items'] = []
    const answer = (): Moved => ({
      ...selected(out, dryRun, site, items),
      target: nodeNamed(target),
    })
    for (const node of items) {
      const already = node.parentId === parentId
      if (!already && !dryRun) {
        const moved = isFolder(node)
          ? await site.items.moveFolder(asked.libraryActor(), node.key, target?.key ?? null)
          : await site.items.move(asked.libraryActor(), node.key, target?.key ?? null)
        if (!moved.ok) throw refusedAfter(moved, answer())
      }
      out.push({ key: node.key, name: nameOf(node), changed: !already })
    }
    return answer()
  })
}

/** The Library's folders are Main's and every workspace's alike. */
export const SHARED_FOLDERS =
  'Library folders are the same in every workspace, so that part is changed now.'

function selected(
  items: Selected['items'],
  dryRun: boolean,
  { place }: Pick<LibrarySite, 'place'>,
  nodes: readonly NodeRow[],
): Selected {
  const folders = new Set(nodes.filter(isFolder).map((node) => node.key))
  const moved = items.some((item) => item.changed && folders.has(item.key))
  const count = items.filter((item) => item.changed).length
  return {
    library: true,
    items,
    changed: !dryRun && count > 0,
    count,
    warnings: moved && !dryRun && place.name !== null ? [SHARED_FOLDERS] : [],
    workspace: place.name,
  }
}

/** Why anything but a folder isn't deleted where no workspace is named; a command names one instead. */
export const ONLY_FOLDERS = 'Only a Library folder is deleted without a workspace.'

const waitsWords = (name: string) => `"${name}" is waiting for approval.`

/** Elements and folders moved to the Library's recycle bin. */
export function trashLibrary(
  asked: ContentAsked,
  { refs, dryRun, foldersOnly }: DeleteContent,
): Promise<Selected> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const items = await libraryItems(site, refs)
    if (foldersOnly && !items.every(isFolder)) throw new CommandRefusal('usage', ONLY_FOLDERS)
    for (const node of items)
      needLibraryVerb(asked.person, isFolder(node) ? 'trashFolder' : 'trash')
    if (site.workspace)
      await refuseBinned(
        asked,
        site,
        items.filter((node) => node.trashed),
      )
    // A folder goes for every workspace at once, so never with the items in it.
    const folders = new FolderRepository(site.db, ObjectTypes.ElementContainer, ObjectTypes.Element)
    if (site.place.name !== null)
      for (const node of items)
        if (!node.trashed && isFolder(node) && (await folders.holdsItems(node.key)))
          throw new CommandRefusal('refused', FOLDER_HOLDS_ITEMS)
    const out: Selected['items'] = []
    const waiting: string[] = []
    for (const node of items) {
      let waits = false
      if (!node.trashed && isFolder(node)) {
        const operations = dryRun ? (await site.place.tried()).library : site.items
        const trashed = await operations.trashFolder(asked.libraryActor(), node.key)
        if (!trashed.ok) throw refusedAfter(trashed, selected(out, dryRun, site, items))
        waits = trashed.waits === true
        if (waits) waiting.push(waitsWords(trashed.change?.name ?? nameOf(node)))
      } else if (!node.trashed && !dryRun) {
        const trashed = await site.items.trash(asked.libraryActor(), node.key)
        if (!trashed.ok) throw refusedAfter(trashed, selected(out, dryRun, site, items))
      }
      out.push({
        key: node.key,
        name: nameOf(node),
        changed: !node.trashed && !waits,
        ...(waits ? { waits } : {}),
      })
    }
    const done = selected(out, dryRun, site, items)
    return { ...done, warnings: [...done.warnings, ...waiting] }
  })
}

/** An element copied into a folder, as a draft with a free name; in a workspace too (story 906). */
export function copyElement(
  asked: ContentAsked,
  { key: asKey, ref, to, dryRun }: Omit<CopyContent, 'descendants'>,
): Promise<Copied> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const element = await findElement(site, ref).catch((error) => {
      if (error instanceof CommandRefusal && error.kind === 'refused')
        throw new CommandRefusal('refused', 'A folder is not copied: copy the elements in it.')
      throw error
    })
    const target = await libraryPlace(site, to)
    const answer: Copied = {
      library: true,
      key: null,
      name: nameOf(element.node),
      target: nodeNamed(target),
      changed: false,
      workspace: site.place.name,
    }
    if (dryRun) {
      try {
        needLibraryVerb(asked.person, 'copy')
      } catch (error) {
        if (!(error instanceof CommandRefusal)) throw error
        throw new CommandRefusal(error.kind, error.message, undefined, { done: answer })
      }
      return answer
    }
    const key = asKey === undefined ? undefined : chosenKey(asKey)
    const { doc } = element
    const making = {
      ...ELEMENT,
      contentTypeKey: doc.contentTypeKey,
      parentKey: target?.key ?? null,
      workspace: madeIn(site.place),
    }
    return makeOnce(
      async () =>
        key !== undefined && (await madeBefore(site.db, asked.person, key, making))
          ? { ...answer, key, changed: true }
          : undefined,
      async () => {
        const copied = await site.items.copy(asked.libraryActor(), doc.key, making.parentKey, {
          includeDescendants: false,
          ...(key === undefined ? {} : { key }),
        })
        if (!copied.ok) throw refusedInLibrary(copied)
        return { ...answer, key: copied.key, changed: true }
      },
    )
  })
}

/** The folder a new element goes in, by its names from the top; refused when there is none. */
async function folderAt(site: LibrarySite, parts: readonly string[]): Promise<NodeRow | null> {
  if (parts.length === 0) {
    needTop(site.person, 'element')
    return null
  }
  const resolved = await resolveWithin(
    site.db,
    site.person,
    [ObjectTypes.ElementContainer],
    parts.join('/'),
    site.workspace?.id,
  )
  if (!resolved.ok || resolved.node.objectType !== ObjectTypes.ElementContainer)
    throw new CommandRefusal(
      'refused',
      `Nothing was made: the Library has no folder ${LIBRARY_SCHEME}/${parts.join('/')}.`,
      "Folders are made in the back office's Library, or by content files.",
    )
  return resolved.node
}

/** An element of an element type, in a folder that exists. */
export async function newElement(asked: ContentAsked, input: NewContent): Promise<ContentMade> {
  if (input.blueprint !== undefined)
    throw new CommandRefusal(
      'usage',
      'Blueprints start pages, not Library elements: leave out --blueprint.',
    )
  const typed = input.type
  if (typed === undefined)
    throw new CommandRefusal('usage', 'Say what kind of element it is: --type.')
  const parts = pathSegments(libraryPath(input.path) ?? '')
  const name = parts.pop()
  if (!name)
    throw new CommandRefusal(
      'usage',
      'Give the new element a path ending in its name: library:/Menus/Main.',
    )
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const type = await site.lookup.typeOf('document', typed)
    if (!type)
      throw new CommandRefusal(
        'not_found',
        `The site has no element type called "${typed}".`,
        '`crombolo types list` lists them.',
      )
    if (!type.isElement)
      throw new CommandRefusal(
        'refused',
        `Nothing was made: "${type.name}" is a page type, and the Library holds elements.`,
        `A page is made with a path alone: crombolo content new /${[...parts, name].join('/')} --type ${type.alias}`,
      )
    if (!type.allowedInLibrary)
      throw new CommandRefusal(
        'refused',
        `Nothing was made: "${type.name}" is not one the Library offers.`,
        `\`crombolo types update ${type.alias} --library\` offers it there.`,
      )
    const parent = await folderAt(site, parts)
    const workspace = site.workspace?.id
    const nodes = new NodeRepository(site.db, { workspace })
    const taken = await nodes.childrenCalled(
      parent?.id ?? SystemNodes.Root,
      [ObjectTypes.ElementContainer, ObjectTypes.Element],
      name,
      workspace,
    )
    const path = `${LIBRARY_SCHEME}/${[...parts, name].join('/')}`
    const derived = seedKey(`library/${[...parts, name].map(segmentOf).join('/')}`)
    const chosen = input.key === undefined ? undefined : chosenKey(input.key, derived)
    if (taken.some((node) => node.key !== chosen))
      throw new CommandRefusal(
        'refused',
        `Nothing was made: there is already "${name}" there.`,
        `\`crombolo content update ${path}\` changes it.`,
      )
    const key = chosen ?? ((await nodes.byKey(derived)) ? crypto.randomUUID() : derived)
    const editors = await site.lookup.editorsOf('document', type)
    const values = await withValuesSet(
      site,
      { key, type, editors },
      [],
      input.sets,
      [],
      input.culture ?? null,
    )
    const culture = type.variesByCulture ? (input.culture ?? site.languages[0] ?? null) : null
    const answer: ContentMade = {
      library: true,
      key,
      name,
      path,
      changed: false,
      published: false,
      workspace: site.place.name,
      type: type.name,
      values: values.map((v) => ({ alias: v.alias, culture: v.culture })),
      named: [],
    }
    const element = {
      key,
      contentTypeKey: type.key,
      componentKey: null,
      parentKey: parent?.key ?? null,
      values,
      variants: [{ culture, segment: null, name }],
    }
    const done = input.dryRun
      ? answer
      : { ...answer, changed: true, published: input.publish === true }
    const making = () => ({
      ...ELEMENT,
      contentTypeKey: type.key,
      parentKey: element.parentKey,
      workspace: madeIn(site.place),
    })
    return makeOnce(
      async () =>
        chosen !== undefined && (await madeBefore(site.db, asked.person, chosen, making()))
          ? done
          : undefined,
      async () => {
        const items = input.dryRun ? (await site.place.tried()).library : site.items
        const created = input.publish
          ? await items.createAndPublish(asked.libraryActor(), element, null)
          : await items.create(asked.libraryActor(), element)
        if (!created.ok) throw refusedInLibrary(created)
        return done
      },
    )
  })
}

/** An element's values and name, or a folder's name. */
export async function updateElement(
  asked: ContentAsked,
  input: UpdateContent,
): Promise<ContentUpdated> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const found = await findLibraryItem(site, input.ref)
    const items = input.dryRun ? (await site.place.tried()).library : site.items
    const answer = {
      library: true,
      key: found.node.key,
      path: found.path,
      was: found.path,
      changed: input.dryRun !== true,
      published: false,
      cultures: [],
      workspace: site.place.name,
      named: [],
    }
    const { sets, unset = [] } = input
    if (found.folder) {
      if (sets.length > 0 || unset.length > 0 || input.publish || input.name === undefined)
        throw new CommandRefusal(
          'refused',
          `${found.path} is a folder: it has only a name, --name.`,
        )
      const renamed = await items.renameFolder(asked.libraryActor(), found.node.key, input.name)
      if (!renamed.ok) throw refusedInLibrary(renamed)
      return { ...answer, folder: true, workspace: null }
    }
    const { doc, type } = found
    const asCulture = input.culture === undefined ? undefined : languageNamed(site, input.culture)
    if (input.culture && !type.variesByCulture)
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: "${type.name}" elements are the same in every language.`,
      )
    const values = await withValuesSet(
      site,
      { key: doc.key, type, editors: found.editors },
      doc.values,
      sets,
      unset,
      asCulture ?? null,
    )
    const culture = type.variesByCulture ? (asCulture ?? site.languages[0] ?? null) : null
    const variants = variantsNamed(doc, culture, input.name)
    const element = {
      key: doc.key,
      contentTypeKey: doc.contentTypeKey,
      componentKey: null,
      parentKey: doc.parentKey,
      values,
      variants,
    }
    const saved = input.publish
      ? await items.saveAndPublish(
          asked.libraryActor(),
          doc.key,
          element,
          asCulture === undefined ? null : [asCulture],
        )
      : await items.save(asked.libraryActor(), doc.key, element)
    if (!saved.ok) throw refusedInLibrary(saved)
    if (input.dryRun) return { ...answer, folder: false }
    return {
      ...answer,
      folder: false,
      published: input.publish === true,
      cultures: input.publish ? languagesPublished(type, variants, asCulture) : [],
    }
  })
}

/** An element taken down, going live with its workspace again. */
export function bringBackElement(
  asked: ContentAsked,
  { ref, cultures }: { ref: string; cultures: readonly string[] },
): Promise<BroughtBack> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const { doc, node, path } = await findElement(site, ref)
    const back = await site.items.bringBack(
      asked.libraryActor(),
      doc.key,
      cultures.length > 0 ? [...cultures] : null,
    )
    if (!back.ok) throw refusedInLibrary(back)
    return {
      library: true,
      key: doc.key,
      name: nameOf(node),
      path,
      cultures: [...cultures],
      workspace: site.place.name,
    }
  })
}

/**
 * One element published or taken down: in a workspace, live or down once that is published; in
 * Main, now. A menu changes the site once published.
 */
export function publishElement(
  asked: ContentAsked,
  { ref, publishing, descendants, cultures, dryRun }: PublishContent,
): Promise<Published> {
  if (descendants)
    throw new CommandRefusal(
      'usage',
      'A Library element has nothing below it: leave out --descendants.',
    )
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const element = await findLibraryItem(site, ref)
    if (element.folder)
      throw new CommandRefusal(
        'refused',
        `${element.path} is a folder: ${publishing ? 'publish' : 'unpublish'} the elements in it.`,
      )
    const { key } = element.doc
    const done = (pages: Published['pages']): Published => ({
      library: true,
      pages,
      path: element.path,
      cultures: [...cultures],
      workspace: site.place.name,
    })
    const named = cultures.length > 0 ? [...cultures] : null
    needLibraryVerb(asked.person, publishing ? 'publish' : 'unpublish')
    const held =
      site.place.name === null
        ? undefined
        : site.elements.inWorkspace(site.place.workspace?.id ?? 0)
    const standing = held && publishing ? await standingOf(held, key, named) : undefined
    if (standing) return done([{ key, name: nameOf(element.node), changed: false, standing }])
    const items = dryRun ? (await site.place.tried()).library : site.items
    const does = publishing ? (held ? 'bringBack' : 'publish') : 'unpublish'
    const result = await items[does](asked.libraryActor(), key, named)
    if (!result.ok) throw refusedInLibrary(result)
    return done([{ key, name: nameOf(element.node), changed: true }])
  })
}
