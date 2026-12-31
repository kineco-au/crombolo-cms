/**
 * What of the site's trees a person may name and be told of: what their start folders hold. The
 * rest is answered as if it were not there, the folders above a start folder aside, whose names
 * a path to it goes through.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { mayAt } from '@crombolo/content'
import {
  DocumentPermissions,
  type GroupGrant,
  hasPathAccess,
  ObjectTypes,
  ROOT_ACCESS,
  type StartNodes,
  SystemNodes,
} from '@crombolo/core'
import {
  type Db,
  looksLikeKey,
  type NodeRefResolution,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  pathSegments,
  resolveNodeRef,
} from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'

const KIND: Record<string, 'document' | 'media' | 'element'> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.ElementContainer]: 'element',
}

const isPage = (node: NodeRow) => KIND[node.objectType ?? ''] === 'document'

const idsOf = (node: Pick<NodeRow, 'path'>): number[] =>
  node.path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

export interface Reach {
  /** Of these nodes, the ids of those they may open. */
  among(nodes: readonly NodeRow[]): Promise<ReadonlySet<number>>
  /** Whether they may open a node: one in their start folders, a page also by its own permission. */
  holds(node: NodeRow): Promise<boolean>
  /** Whether they may be told its name: one they may open, or one above a start folder. */
  names(node: NodeRow): Promise<boolean>
}

/** Whether some group they are in reads every page, whatever is set on one. */
export const browsesEverything = (groups: readonly GroupGrant[]) =>
  groups.some(
    (group) =>
      group.defaults.includes(DocumentPermissions.Read) &&
      [...group.granular.values()].every((verbs) => verbs.includes(DocumentPermissions.Read)),
  )

/** Whether there is nothing in the trees they may not open, so that a list need not be looked through. */
export const opensEverything = (person: Principal): boolean =>
  (['document', 'media', 'element'] as const).every(
    (tree) => (person.startNodes[tree] ?? ROOT_ACCESS).root,
  ) &&
  (['pages', 'media', 'library', 'members'] as const).every((name) => hasSection(person, name)) &&
  browsesEverything(person.groups)

const EVERYTHING: Reach = {
  among: async (nodes) => new Set(nodes.map((node) => node.id)),
  holds: async () => true,
  names: async () => true,
}

/** Undefined for the command line itself, which reaches everything. */
export function reachOf(db: Db, person: Principal | undefined, workspace?: number): Reach {
  if (!person) return EVERYTHING
  const nodes = new NodeRepository(db, { workspace })
  const startOf = (node: NodeRow): StartNodes => {
    const kind = KIND[node.objectType ?? '']
    return (kind && person.startNodes[kind]) ?? ROOT_ACCESS
  }
  const among = async (asked: readonly NodeRow[]) => {
    const placed = asked.filter((node) => isPage(node) || !startOf(node).root)
    const places = await nodePlaces(db, placed, workspace)
    const beyond = placed.filter((node) => {
      const place = places.get(node.id)
      if (!place) return true
      return isPage(node)
        ? !mayAt(person, [DocumentPermissions.Read], place.chain, place.trashed)
        : !hasPathAccess(startOf(node), place.chain, place.trashed)
    })
    const out = new Set(asked.map((node) => node.id))
    for (const node of beyond) out.delete(node.id)
    return out
  }
  const holds = async (node: NodeRow) => (await among([node])).has(node.id)
  return {
    among,
    holds,
    async names(node) {
      if (await holds(node)) return true
      const start = startOf(node)
      if (start.root || node.trashed) return false
      return (await nodes.byKeys(start.keys)).some((row) => idsOf(row).includes(node.id))
    },
  }
}

/** `resolveNodeRef`, as this person may be answered: what they may not open is not found. */
export async function resolveWithin(
  db: Db,
  person: Principal | undefined,
  objectTypes: readonly string[],
  ref: string,
  workspace?: number,
): Promise<NodeRefResolution> {
  const found = await resolveNodeRef(db, objectTypes, ref, workspace)
  if (!person) return found
  const reach = reachOf(db, person, workspace)
  const trimmed = ref.trim()
  if (looksLikeKey(trimmed))
    return found.ok && !(await reach.holds(found.node))
      ? { ok: false, reason: 'not-found', at: trimmed, candidates: [] }
      : found
  const nodes = new NodeRepository(db, { workspace })
  /** Not found at `segment`, with what they may be told is there instead. */
  const nothing = async (parentId: number, segment: string): Promise<NodeRefResolution> => {
    const there: NodeRow[] = []
    for (const type of objectTypes) {
      const all = Number.MAX_SAFE_INTEGER
      const { items } = await nodes.children(parentId, type, 0, all, false, [], workspace)
      for (const row of items) if (await reach.names(row)) there.push(row)
    }
    const candidates = (await nodes.namedIn(there, workspace)).flatMap((row) =>
      row.text && row.text.toLowerCase() !== segment.toLowerCase() ? [row.text] : [],
    )
    return { ok: false, reason: 'not-found', at: segment, candidates }
  }
  let parentId: number = SystemNodes.Root
  const segments = pathSegments(trimmed)
  /** The first page on the way they may not be told of, which a path that fails below stops at. */
  let hidden: { parentId: number; segment: string } | undefined
  for (const [index, segment] of segments.entries()) {
    const matches = await nodes.childrenCalled(parentId, objectTypes, segment, workspace)
    const told: NodeRow[] = []
    for (const row of matches) if (await reach.names(row)) told.push(row)
    const [next = matches[0]] = told
    if (told.length > 1)
      return { ok: false, reason: 'ambiguous', at: segment, candidates: told.map((m) => m.key) }
    if (!next || (told.length === 0 && matches.length > 1)) {
      const stop = hidden ?? { parentId, segment }
      return nothing(stop.parentId, stop.segment)
    }
    if (told.length === 0) hidden ??= { parentId, segment }
    if (index === segments.length - 1) {
      if (await reach.holds(next))
        return { ok: true, node: (await nodes.namedIn([next], workspace))[0] as NodeRow }
      const stop = hidden ?? { parentId, segment }
      return nothing(stop.parentId, stop.segment)
    }
    parentId = next.id
  }
  return { ok: false, reason: 'not-found', at: trimmed, candidates: [] }
}

/** `resolveWithin` for a path; a key is found as it is, for a caller that checks what it finds. */
export const resolveNamed = (
  db: Db,
  person: Principal | undefined,
  objectTypes: readonly string[],
  ref: string,
  workspace?: number,
): Promise<NodeRefResolution> =>
  resolveWithin(db, looksLikeKey(ref) ? undefined : person, objectTypes, ref, workspace)

/** Whether there is something with this key that they may open. */
export async function mayOpen(
  db: Db,
  person: Principal | undefined,
  key: string,
  /** What it answers for a key nothing has. */
  { gone = false, workspace }: { gone?: boolean; workspace?: number } = {},
): Promise<boolean> {
  if (!person) return true
  const node = await new NodeRepository(db, { workspace }).byKey(key)
  return node ? reachOf(db, person, workspace).holds(node) : gone
}

/** Refused at the top of a tree they do not start at, before what is there is read. */
export function needTop(person: Principal | undefined, tree: 'document' | 'media' | 'element') {
  if (!person || (person.startNodes[tree] ?? ROOT_ACCESS).root) return
  throw new CommandRefusal(
    'refused',
    tree === 'element' ? 'You may not do that in the Library.' : 'You may not do that here.',
  )
}

/** Whether they hold the section a kind of content is worked on in. */
export const holdsSectionOf = (person: Principal | undefined, library: boolean): boolean =>
  !person || hasSection(person, library ? 'library' : 'pages')
