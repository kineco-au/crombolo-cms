/** Of what a list or a refusal names, what the person asking may open; the rest is counted (stories 894 and 905). */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { mayInLibrary } from '@crombolo/content'
import {
  ElementPermissions,
  fallbackPermissions,
  MediaPermissions,
  ObjectTypes,
} from '@crombolo/core'
import {
  type Db,
  isWorkspaceMember,
  NodeRepository,
  type NodeRow,
  type ReferencingNode,
  WorkspaceRepository,
} from '@crombolo/data'
import { opensEverything, reachOf } from './content-commands/reach.ts'
import type { DefinitionProblem, DefinitionsRefused } from './definition-tree.ts'
import { type TypeInUse, typeKept, typeWaitedFor } from './file-merge-refused.ts'

export type ItemKind = 'page' | 'media' | 'library' | 'member' | 'other'

const KINDS: Record<string, ItemKind> = {
  [ObjectTypes.Document]: 'page',
  [ObjectTypes.WorkspaceDocument]: 'page',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'library',
  [ObjectTypes.WorkspaceElement]: 'library',
  [ObjectTypes.Member]: 'member',
}

export const kindOfItem = (objectType: string | null): ItemKind =>
  KINDS[objectType ?? ''] ?? 'other'

const SECTIONS: Partial<Record<ItemKind, Parameters<typeof hasSection>[1]>> = {
  page: 'pages',
  media: 'media',
  library: 'library',
  member: 'members',
}

/** What stands for something in a list the person may not open, where one is named at a time. */
export const HIDDEN_PAGE = 'A page you may not open'
export const HIDDEN_ITEM = 'An item you may not open'

/** Of these workspaces, those a person may not use. */
export async function closedTo(
  db: Db,
  person: Principal,
  ids: readonly number[],
): Promise<Set<number>> {
  const all = ids.length > 0 ? await new WorkspaceRepository(db).byIds(ids) : []
  const closed = all.filter((one) => !isWorkspaceMember(one, person.id, person.groupKeys ?? []))
  return new Set(closed.map((one) => one.id))
}

/**
 * Of these nodes, the ids of those a person may open, each where the workspace has it. One a
 * workspace made is for those who may use that workspace, or are asking in it.
 */
export async function openableNodes(
  db: Db,
  person: Principal,
  nodes: readonly NodeRow[],
  workspace?: number,
  /** `anySection`: whether they have the section it is worked on in is not asked. */
  { anySection = false }: { anySection?: boolean } = {},
): Promise<ReadonlySet<number>> {
  const made = new Set(nodes.flatMap((node) => node.workspaceId ?? []))
  if (workspace !== undefined) made.delete(workspace)
  const closed = await closedTo(db, person, [...made])
  const theirs = nodes.filter((node) => {
    if (node.workspaceId && closed.has(node.workspaceId)) return false
    const section = SECTIONS[kindOfItem(node.objectType)]
    return anySection || !section || hasSection(person, section)
  })
  const out = new Set<number>()
  for (const [place, some] of Map.groupBy(theirs, (node) => node.workspaceId ?? workspace))
    for (const id of await reachOf(db, person, place).among(some)) out.add(id)
  return out
}

/** Those of the items found that a person may open. */
export async function openable<T extends Pick<ReferencingNode, 'id'>>(
  db: Db,
  person: Principal,
  found: readonly T[],
  workspace?: number,
): Promise<T[]> {
  const rows = await new NodeRepository(db).byIds(found.map((ref) => ref.id))
  const theirs = await openableNodes(db, person, rows, workspace)
  return found.filter((ref) => theirs.has(ref.id))
}

/** The verb a kind is read by, where a group holds it for the whole tree. */
const READS: Partial<Record<ItemKind, string>> = {
  media: MediaPermissions.Read,
  library: ElementPermissions.Read,
}

/** Whether there is no page, media item, Library item or member they may not open (story 994). */
export function readsEverything(person: Principal): boolean {
  if (person.isAdmin) return true
  const verbs = fallbackPermissions(person.groups)
  return opensEverything(person) && Object.values(READS).every((verb) => verbs.has(verb))
}

/** Of these nodes of Main, the ids of those a person may open on their own screens (story 994). */
export async function readableNodes(
  db: Db,
  person: Principal,
  nodes: readonly NodeRow[],
): Promise<ReadonlySet<number>> {
  if (readsEverything(person)) return new Set(nodes.map((node) => node.id))
  const verbs = fallbackPermissions(person.groups)
  const read = nodes.filter((node) => {
    const verb = READS[kindOfItem(node.objectType)]
    return !verb || verbs.has(verb)
  })
  return openableNodes(db, person, read)
}

/** The same of nodes by id. */
export const readableIds = async (
  db: Db,
  person: Principal,
  ids: readonly number[],
): Promise<ReadonlySet<number>> =>
  readableNodes(db, person, await new NodeRepository(db).byIds([...new Set(ids)]))

/** Of these nodes in the recycle bin, those a person may open, by id. */
export async function opensInBin(
  db: Db,
  person: Principal,
  nodes: readonly NodeRow[],
): Promise<ReadonlySet<number>> {
  const library = mayInLibrary(person, 'read')
  return readableNodes(
    db,
    person,
    nodes.filter((node) => library || node.objectType !== ObjectTypes.ElementContainer),
  )
}

/** `A`, `A and B`, `A, B and C`; with some not named, `A and 2 you may not open`. Pure. */
export function namesJoined(names: readonly string[], hidden = 0): string {
  if (hidden > 0 && names.length === 0)
    return `${hidden} ${hidden === 1 ? 'item' : 'items'} you may not open`
  const all = hidden > 0 ? [...names, `${hidden} you may not open`] : names
  return all.length <= 1 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`
}

/** What uses something, by name, as a refusal says it to this person. */
export async function namesTold(
  db: Db,
  person: Principal,
  items: ReadonlyArray<{ id: number; name: string }>,
  workspace?: number,
): Promise<string> {
  const theirs = await openable(db, person, items, workspace)
  return namesJoined(
    theirs.map((item) => item.name),
    items.length - theirs.length,
  )
}

/** What waits in the bin for each type that goes, the first few this person may open named (stories 1026, 1041). */
export async function waitsTold(
  db: Db,
  person: Principal,
  waiting: readonly TypeInUse[],
  workspace?: number,
): Promise<Array<{ type: string; counted: string; says: string }>> {
  return Promise.all(
    waiting.map(async (one) => {
      const theirs = await openable(db, person, one.items, workspace)
      const few = theirs.slice(0, 5).map((item) => `"${item.name}"`)
      const more = theirs.length - few.length
      const names = [...few, ...(more > 0 ? [`${more} more`] : [])]
      const says = typeWaitedFor(one, namesJoined(names, one.items.length - theirs.length))
      return { type: one.type, counted: typeWaitedFor(one), says }
    }),
  )
}

/** The items of a plan, what waits in the bin for a type that goes named as this person may open it. */
export async function waitingTold<T extends { kind: string; subject: string; says: string }>(
  db: Db,
  person: Principal,
  { items, waiting = [] }: { items: readonly T[]; waiting?: readonly TypeInUse[] },
  workspace?: number,
): Promise<T[]> {
  const told = await waitsTold(db, person, waiting, workspace)
  return items.map((item) => {
    if (item.kind !== 'type-retired') return item
    const said = told.filter((one) => one.type === item.subject)
    return {
      ...item,
      says: said.reduce((says, one) => says.replace(one.counted, () => one.says), item.says),
    }
  })
}

/** Why definitions are refused, the items still using a type named only where the person may open them. */
export async function problemsTold(
  db: Db,
  person: Principal,
  { problems, inUse }: DefinitionsRefused,
  workspace?: number,
): Promise<readonly DefinitionProblem[]> {
  if (!inUse?.named) return problems
  const theirs = await openable(db, person, inUse.items, workspace)
  if (theirs.length === inUse.items.length) return problems
  const told = namesJoined(
    theirs.slice(0, 5).map((item) => JSON.stringify(item.name)),
    inUse.items.length - theirs.length,
  )
  return problems.map((problem) => ({
    ...problem,
    message: problem.message.replace(inUse.named, () => ` (${told})`),
  }))
}

/**
 * Why a type taken away is kept, naming the first few of what is made of it that this person may
 * open; for `null`, where more than one may read it, only how many there are (story 920).
 */
export async function typeKeptTold(
  db: Db,
  person: Principal | null,
  inUse: TypeInUse,
  workspace?: number,
): Promise<string> {
  if (!person) return typeKept(inUse)
  const theirs = await openable(db, person, inUse.items, workspace)
  const hidden = inUse.items.length - theirs.length
  const few = theirs.slice(0, 5).map((item) => `"${item.name}"`)
  const more = theirs.length - few.length
  if (hidden > 0)
    return typeKept(inUse, namesJoined([...few, ...(more > 0 ? [`${more} more`] : [])], hidden))
  return typeKept(inUse, `${few.join(', ')}${more > 0 ? ` and ${more} more` : ''}`)
}
