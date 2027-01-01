/**
 * Moving, copying, sorting and deleting pages and media (story 165), through the same operations
 * as the back office: the whole selection is checked before anything is written, and a refusal
 * names each item and why. Pages and Library items are told apart by how they are named.
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { Refusal, SelectionResult } from '@crombolo/content'
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  describeRefFailure,
  isOfType,
  looksLikeKey,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { type ContentAsked, type Place, placeOf } from './asked.ts'
import { libraryHint, needSection, notALibraryPath, oneKind, refersToLibrary } from './library.ts'
import { copyElement, moveLibrary, trashLibrary } from './library-items.ts'
import { chosenKey, madeBefore, madeIn, makeOnce } from './made.ts'
import { kindOf } from './pages.ts'
import { needTop, resolveWithin } from './reach.ts'

export type TreeKind = 'content' | 'media'

/** What a place takes for the top level of the tree. */
export const TOP = '/'

const OBJECT_TYPE: Record<TreeKind, string> = {
  content: ObjectTypes.Document,
  media: ObjectTypes.Media,
}
const NOUN: Record<TreeKind, string> = { content: 'page', media: 'media item' }

/** The node a path or uuid names, of this kind, a workspace's own among them. */
export async function resolveItem(
  db: Db,
  person: Principal | undefined,
  kind: TreeKind,
  ref: string,
  workspace?: number,
): Promise<NodeRow> {
  if (kind === 'content') notALibraryPath(ref)
  const resolved = await resolveWithin(db, person, [OBJECT_TYPE[kind]], ref, workspace)
  if (!resolved.ok)
    throw new CommandRefusal(
      'not_found',
      describeRefFailure(ref, resolved),
      kind === 'content' ? await libraryHint(db, person, ref, workspace) : undefined,
    )
  if (!isOfType(resolved.node, OBJECT_TYPE[kind], workspace))
    throw new CommandRefusal('not_found', `"${ref}" is not a ${NOUN[kind]}.`)
  return resolved.node
}

/** The node `--to` or a parent names, or null for the top level (`/`). */
export async function resolvePlace(
  db: Db,
  person: Principal | undefined,
  kind: TreeKind,
  ref: string,
  workspace?: number,
): Promise<NodeRow | null> {
  if (ref.trim() !== TOP) return resolveItem(db, person, kind, ref, workspace)
  needTop(person, kind === 'media' ? 'media' : 'document')
  return null
}

/** Each item named, once, in the order given. */
export async function resolveItems(
  db: Db,
  person: Principal | undefined,
  kind: TreeKind,
  refs: readonly string[],
  workspace?: number,
): Promise<NodeRow[]> {
  const out: NodeRow[] = []
  for (const ref of refs) {
    const node = await resolveItem(db, person, kind, ref, workspace)
    if (!out.some((seen) => seen.id === node.id)) out.push(node)
  }
  return out
}

const nameOf = (node: NodeRow | null | undefined) => node?.text ?? node?.key ?? ''

/** An operation's refusal, with each item's reasons. */
function refusedError(
  result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> },
  named: readonly NodeRow[],
  done?: unknown,
): CommandRefusal {
  const label = (key: string) => nameOf(named.find((node) => node.key === key)) || key
  return new CommandRefusal(kindOf(result.kind), result.reason, undefined, {
    ...(result.blocked
      ? {
          details: result.blocked.map(
            (entry) => `${label(entry.key)}  ${entry.reasons.join('; ')}`,
          ),
        }
      : {}),
    ...(done === undefined ? {} : { done }),
  })
}

/** The operations of a kind, in the place asked for. */
const operationsFor = (place: Place, kind: TreeKind) =>
  kind === 'content' ? place.documents() : place.media()

export interface NodeNamed {
  key: string
  name: string
}

/** A place, by what it is; null for the top level. */
export const nodeNamed = (node: NodeRow | null): NodeNamed | null =>
  node ? { key: node.key, name: nameOf(node) } : null

export interface Selected {
  /** Whether they were Library items. */
  library: boolean
  /** `waits`: a folder whose deletion waits for approval (story 1273). */
  items: Array<NodeNamed & { changed: boolean; waits?: true }>
  /** False for a dry run. */
  changed: boolean
  /** How many were changed, or would be. */
  count: number
  warnings: string[]
  workspace: string | null
}
export type Moved = Selected & { target: NodeNamed | null }

function selected(
  items: readonly NodeRow[],
  result: Extract<SelectionResult, { ok: true }>,
  dryRun: boolean,
  place: Place,
): Selected {
  const changed = new Set(result.changed)
  const given = new Map((result.named ?? []).map((n) => [n.key, n.name]))
  const out = items.map((node) => ({
    key: node.key,
    name: given.get(node.key) ?? nameOf(node),
    changed: changed.has(node.key),
  }))
  return {
    library: false,
    items: out,
    changed: !dryRun && out.some((item) => item.changed),
    count: result.changed.length,
    warnings: result.warnings ?? [],
    workspace: place.name,
  }
}

interface MoveInput {
  refs: readonly string[]
  /** The place, or `/` for the top level; `library:/…` for Library items. */
  to: string
  dryRun: boolean
}

const moveItems = (asked: ContentAsked, kind: TreeKind, input: MoveInput): Promise<Moved> =>
  asked.withSite(async (site) => {
    const { db } = site
    const place = await placeOf(site, asked)
    const { workspace } = place
    const items = await resolveItems(db, asked.person, kind, input.refs, workspace?.id)
    const target = await resolvePlace(db, asked.person, kind, input.to, workspace?.id)
    const operations = await operationsFor(place, kind)
    const result = await operations.moveMany(
      asked.actor(),
      items.map((node) => node.key),
      target?.key ?? null,
      { dryRun: input.dryRun },
    )
    if (!result.ok) throw refusedError(result, items)
    return { ...selected(items, result, input.dryRun, place), target: nodeNamed(target) }
  })

const trashItems = (
  asked: ContentAsked,
  kind: TreeKind,
  input: { refs: readonly string[]; dryRun: boolean },
): Promise<Selected> =>
  asked.withSite(async (site) => {
    const place = await placeOf(site, asked)
    const { workspace } = place
    const items = await resolveItems(site.db, asked.person, kind, input.refs, workspace?.id)
    const operations = await operationsFor(place, kind)
    const result = await operations.trashMany(
      asked.actor(),
      items.map((node) => node.key),
      { dryRun: input.dryRun },
    )
    if (!result.ok) throw refusedError(result, items)
    return selected(items, result, input.dryRun, place)
  })

/** Whether they are all Library items; pages and Library items together are refused. */
async function areLibrary(asked: ContentAsked, refs: readonly string[]): Promise<boolean> {
  const kinds = []
  for (const ref of refs) kinds.push({ ref, library: await refersToLibrary(asked, ref) })
  return oneKind(kinds)
}

/** `content move`: pages with those below them, or Library items into a folder. */
export async function moveContent(asked: ContentAsked, input: MoveInput): Promise<Moved> {
  if (await areLibrary(asked, input.refs)) return moveLibrary(asked, input)
  needSection(asked.person, false)
  return moveItems(asked, 'content', input)
}

/** `media move`: media items and folders, with what is in them. */
export const moveMedia = (asked: ContentAsked, input: MoveInput): Promise<Moved> =>
  moveItems(asked, 'media', input)

export interface DeleteContent {
  refs: readonly string[]
  dryRun: boolean
  /** Refuses anything but Library folders, as where no workspace is named (story 1273). */
  foldersOnly?: boolean
}

/** `content delete`: pages with those below them, or Library items, to the recycle bin. */
export async function deleteContent(asked: ContentAsked, input: DeleteContent): Promise<Selected> {
  if (await areLibrary(asked, input.refs)) return trashLibrary(asked, input)
  needSection(asked.person, false)
  return trashItems(asked, 'content', input)
}

/** `media delete`: media items, and what is in them, to the recycle bin. */
export const deleteMedia = (
  asked: ContentAsked,
  input: { refs: readonly string[]; dryRun: boolean },
): Promise<Selected> => trashItems(asked, 'media', input)

export interface Copied {
  library: boolean
  /** The copy; null for a dry run. */
  key: string | null
  /** The name of what was copied. */
  name: string
  target: NodeNamed | null
  changed: boolean
  workspace: string | null
}

export interface CopyContent {
  /** The copy's key, chosen so that asking again makes no second one (`made.ts`). */
  key?: string
  ref: string
  to: string
  descendants: boolean
  dryRun: boolean
}

/** `content copy`: a page, and its branch with `descendants`; or a Library element. */
export async function copyContent(asked: ContentAsked, input: CopyContent): Promise<Copied> {
  if (await refersToLibrary(asked, input.ref)) return copyElement(asked, input)
  needSection(asked.person, false)
  return asked.withSite(async (site) => {
    const { db } = site
    const place = await placeOf(site, asked)
    const { workspace } = place
    const page = await resolveItem(db, asked.person, 'content', input.ref, workspace?.id)
    const target = await resolvePlace(db, asked.person, 'content', input.to, workspace?.id)
    const operations = await place.documents()
    const key = input.key === undefined ? undefined : chosenKey(input.key)
    const answer = (copied: string | null): Copied => ({
      library: false,
      key: copied,
      name: nameOf(page),
      target: nodeNamed(target),
      changed: !input.dryRun,
      workspace: place.name,
    })
    const before = async () => {
      if (key === undefined || input.dryRun) return undefined
      const type = (await operations.repository.byKey(page.key))?.contentTypeKey ?? ''
      const making = {
        objectType: ObjectTypes.Document,
        contentTypeKey: type,
        parentKey: target?.key ?? null,
        workspace: madeIn(place),
      }
      return (await madeBefore(db, asked.person, key, making)) ? answer(key) : undefined
    }
    return makeOnce(before, async () => {
      const result = await operations.copy(asked.actor(), page.key, target?.key ?? null, {
        includeDescendants: input.descendants,
        dryRun: input.dryRun,
        ...(key === undefined ? {} : { key }),
      })
      if (!result.ok) throw refusedError(result, [page])
      return answer(result.key)
    })
  })
}

/** A child named on the command line: by its name under the parent, or as a path or uuid. */
async function childOf(
  db: Db,
  person: Principal | undefined,
  parent: NodeRow | null,
  ref: string,
  children: readonly NodeRow[],
  workspace?: number,
): Promise<NodeRow> {
  const trimmed = ref.trim()
  if (!looksLikeKey(trimmed) && !trimmed.includes('/')) {
    const named = children.filter(
      (node) => (node.text ?? '').toLowerCase() === trimmed.toLowerCase(),
    )
    if (named.length === 1) return named[0] as NodeRow
    if (named.length > 1)
      throw new CommandRefusal(
        'usage',
        `More than one page under ${nameOf(parent) || 'the top level'} is named "${trimmed}".`,
        `Name it by key: ${named.map((node) => node.key).join(', ')}`,
      )
  }
  const node = await resolveItem(db, person, 'content', trimmed, workspace)
  if (!children.some((child) => child.id === node.id))
    throw new CommandRefusal(
      'usage',
      `"${ref}" is not directly under ${nameOf(parent) || 'the top level'}.`,
      undefined,
      { details: children.map((child) => nameOf(child)) },
    )
  return node
}

export interface Sorted {
  parent: NodeNamed | null
  order: NodeNamed[]
  /** Whether the order is another than it was. */
  differs: boolean
  /** False for a dry run. */
  changed: boolean
  workspace: string | null
}

/**
 * `content sort`: the children named come first, in the order given; the rest
 * follow in the order they had.
 */
export async function sortContent(
  asked: ContentAsked,
  input: { parent: string; children: readonly string[]; dryRun: boolean },
): Promise<Sorted> {
  for (const ref of [input.parent, ...input.children])
    if (await refersToLibrary(asked, ref))
      throw new CommandRefusal(
        'refused',
        'The Library keeps no order of its own.',
        'Its items are listed by name; a menu keeps the order of its items: `crombolo content menu move`.',
      )
  needSection(asked.person, false)
  return asked.withSite(async (site) => {
    const { db } = site
    const place = await placeOf(site, asked)
    const { workspace } = place
    const parent = await resolvePlace(db, asked.person, 'content', input.parent, workspace?.id)
    const page = await new NodeRepository(db).children(
      parent?.id ?? SystemNodes.Root,
      ObjectTypes.Document,
      0,
      Number.MAX_SAFE_INTEGER,
      false,
      [],
      workspace?.id,
    )
    const current = await new NodeRepository(db).namedIn(page.items, workspace?.id)
    // Named, what the workspace moves there is put in order too (story 1301).
    const coming = workspace
      ? await new NodeRepository(db).namedIn(
          await new DocumentRepository(db).inWorkspace(workspace.id).movedIn(parent?.key ?? null),
          workspace.id,
        )
      : []
    const chosen: NodeRow[] = []
    for (const ref of input.children) {
      const all = [...current, ...coming]
      const child = await childOf(db, asked.person, parent, ref, all, workspace?.id)
      if (chosen.some((seen) => seen.id === child.id))
        throw new CommandRefusal('usage', `"${nameOf(child)}" is named twice.`)
      chosen.push(child)
    }
    const order = [...chosen, ...current.filter((node) => !chosen.some((n) => n.id === node.id))]
    const differs = order.some((node, index) => current[index]?.id !== node.id)
    const answer: Sorted = {
      parent: nodeNamed(parent),
      order: order.map((node) => ({ key: node.key, name: nameOf(node) })),
      differs,
      changed: differs && !input.dryRun,
      workspace: place.name,
    }
    if (!differs) return answer
    const operations = await place.documents()
    const sorted = await operations.sort(
      asked.actor(),
      parent?.key ?? null,
      order.map((node, index) => ({ key: node.key, sortOrder: index })),
      { dryRun: input.dryRun },
    )
    if (!sorted.ok) throw refusedError(sorted, order, answer)
    return answer
  })
}
