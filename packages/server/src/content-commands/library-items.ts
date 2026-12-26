/**
 * The `content` commands on a Library path (story 361): what each does for an
 * element or a folder, through the Library operations. The page operations hand
 * over here when they are given `library:/…`.
 */
import { SystemNodes } from '@crombolo/core'
import type { NodeRow } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import type { ContentAsked } from './asked.ts'
import {
  findElement,
  inLibrary,
  isFolder,
  isLibraryTop,
  type LibrarySite,
  needLibraryVerb,
  needSection,
  refusedInLibrary,
  resolveLibrary,
  withLibrary,
} from './library.ts'
import type { Copied, Moved, NodeNamed, Selected } from './tree.ts'

const nameOf = (node: NodeRow | null) => node?.text ?? node?.key ?? ''

const nodeNamed = (node: NodeRow | null): NodeNamed | null =>
  node ? { key: node.key, name: nameOf(node) } : null

/** Each Library item named, once, in the order given; the top refused. */
async function libraryItems(site: LibrarySite, refs: readonly string[]): Promise<NodeRow[]> {
  const out: NodeRow[] = []
  for (const ref of refs) {
    const node = await resolveLibrary(site.db, ref)
    if (!node)
      throw new CommandRefusal('usage', 'library:/ is the top of the Library: name an item in it.')
    if (!out.some((seen) => seen.id === node.id)) out.push(node)
  }
  return out
}

/** The folder `--to` names in the Library, or null for its top; a page path refused. */
async function libraryPlace(site: LibrarySite, to: string): Promise<NodeRow | null> {
  if (!(await inLibrary(site.db, to)))
    throw new CommandRefusal(
      'usage',
      `--to "${to}" is a page path: Library items go into a Library folder.`,
      'Name one as library:/<folder>, or library:/ for the top of the Library.',
    )
  if (isLibraryTop(to)) return null
  const node = await resolveLibrary(site.db, to)
  if (node && !isFolder(node))
    throw new CommandRefusal('refused', `--to names an element: Library items go into folders.`)
  return node
}

/** An operation's refusal, with what was done to the items before it. */
const refusedAfter = (result: Parameters<typeof refusedInLibrary>[0], done: unknown) => {
  const { kind, message, hint, details } = refusedInLibrary(result)
  return new CommandRefusal(kind, message, hint, { ...(details ? { details } : {}), done })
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
    const out: Selected['items'] = []
    const answer = (): Moved => ({ ...selected(out, dryRun), target: nodeNamed(target) })
    for (const node of items) {
      const already = node.parentId === parentId && !node.trashed
      if (!already && !dryRun) {
        const moved = isFolder(node)
          ? await site.items.moveFolder(asked.actor(), node.key, target?.key ?? null)
          : await site.items.move(asked.actor(), node.key, target?.key ?? null)
        if (!moved.ok) throw refusedAfter(moved, answer())
      }
      out.push({ key: node.key, name: nameOf(node), changed: !already })
    }
    return answer()
  })
}

function selected(items: Selected['items'], dryRun: boolean): Selected {
  const count = items.filter((item) => item.changed).length
  return {
    library: true,
    items,
    changed: !dryRun && count > 0,
    count,
    warnings: [],
    workspace: null,
  }
}

/** Elements and folders moved to the Library's recycle bin. */
export function trashLibrary(
  asked: ContentAsked,
  { refs, dryRun }: { refs: readonly string[]; dryRun: boolean },
): Promise<Selected> {
  needSection(asked.person, true)
  return withLibrary(asked, async (site) => {
    const items = await libraryItems(site, refs)
    for (const node of items)
      needLibraryVerb(asked.person, isFolder(node) ? 'trashFolder' : 'trash')
    const out: Selected['items'] = []
    for (const node of items) {
      if (!node.trashed && !dryRun) {
        const trashed = isFolder(node)
          ? await site.items.trashFolder(asked.actor(), node.key)
          : await site.items.trash(asked.actor(), node.key)
        if (!trashed.ok) throw refusedAfter(trashed, selected(out, dryRun))
      }
      out.push({ key: node.key, name: nameOf(node), changed: !node.trashed })
    }
    return selected(out, dryRun)
  })
}

/** An element copied into a folder, as a draft with a free name; in Main only (story 684). */
export function copyElement(
  asked: ContentAsked,
  { ref, to, dryRun }: { ref: string; to: string; dryRun: boolean },
): Promise<Copied> {
  if (asked.workspace !== undefined)
    throw new CommandRefusal('usage', 'A Library item is shown and copied in Main only.')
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
      workspace: null,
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
    const copied = await site.items.copy(asked.actor(), element.doc.key, target?.key ?? null)
    if (!copied.ok) throw refusedInLibrary(copied)
    return { ...answer, key: copied.key, changed: true }
  })
}
