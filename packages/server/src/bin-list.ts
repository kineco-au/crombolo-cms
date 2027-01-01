/** The recycle bin as the back office lists it, for the person asking (story 1154). docs/workspaces.md. */
import type { Principal } from '@crombolo/api-management/domain'
import {
  deletableInBin,
  mayAt,
  mayChangeMedia,
  mayInLibrary,
  mayRestore,
  userActor,
  WRITE_VERBS,
} from '@crombolo/content'
import { type MediaPolicy, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type Db,
  type KeptMediaRule,
  limitsBack,
  MediaAccessRepository,
  mediaRuleOf,
  NodeRepository,
  type NodeRow,
  type PageAccess,
  PublicAccessRepository,
  type RestoreOf,
  restoreOf,
  WorkspaceRepository,
  whyNotOutOfBin,
} from '@crombolo/data'
import { opensInBin } from './openable.ts'
import { type BinKind, type BinTop, binDetails, binKindsOf, binTops, type Who } from './undo.ts'

export interface BinAsked {
  person: Principal
  recycleBinDays?: number
  /** The workspace it is read in, by its id; none for Main. */
  workspace?: number | undefined
  /** Whether nothing is changed here, as on a site whose content is changed on another. */
  locked?: boolean
}

export interface BinPlace {
  /** What it was in, by name, top first; null for one the person may not open. */
  names: Array<string | null>
  /** Deleted, or in the bin itself. */
  gone: boolean
}

export interface BinRow {
  key: string
  name: string
  kind: BinKind
  folder?: true
  trashedAt: string | null
  by: Who
  place: BinPlace
  /** How many went with it. */
  below: number
  goesAt: string | null
  /** A change that is open brings it back. */
  restoring?: true
  /** An open workspace has edited it, or something below it, so it doesn't go by itself (story 1329). */
  edited?: true
  /** The deleted types it waits for, by name. */
  typeGone?: string[]
}

export interface BinList {
  items: BinRow[]
  total: number
  /** How many more the person may not open; not said of a search. */
  hidden: number
  /** How many of the total aren't theirs to delete, for a page below that isn't: *Empty* leaves them. */
  held: number
  may: { empty: boolean }
}

export interface BinnedItem extends BinRow {
  /** What it was deleted with, where that is not itself. */
  with?: { key: string; name: string | null }
  /** The change that deleted it. */
  change?: string
  went: Array<{ key: string; name: string; folder?: true }>
  /** How many more went with it that the person may not open, or beyond the first of them. */
  wentHidden: number
  may: { restore: boolean; delete: boolean }
}

/** Who will see something restored: everyone, nobody, any member, or members by their groups and how many by name. */
export type Sees =
  | { everyone: true }
  | { nobody: true }
  | { signedIn: true }
  | { groups: string[]; members: number }

export interface BinRestore {
  back: BinPlace & { key: string | null; may: boolean }
  /** The names down to the place that was named, where one was. */
  to?: { names: Array<string | null> }
  below: number
  /** Media has no draft: it is served as soon as it is back. */
  live?: true
  /** Null for a Library item, which nobody sees by itself. */
  sees: Sees | null
}

/** How many of what went with an item are named. */
const NAMED = 100

const OBJECTS: Record<BinKind, readonly string[]> = {
  content: [ObjectTypes.Document, ObjectTypes.WorkspaceDocument],
  media: [ObjectTypes.Media, ObjectTypes.WorkspaceMedia],
  library: [ObjectTypes.Element, ObjectTypes.WorkspaceElement, ObjectTypes.ElementContainer],
}

const idsOf = ({ path }: Pick<NodeRow, 'path'>) =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

const folderOf = (node: NodeRow) =>
  node.objectType === ObjectTypes.ElementContainer ? { folder: true as const } : {}

/** What a person may do in one of the bins, whatever it holds. Pure. */
export function mayInBin(
  person: Principal,
  kind: BinKind,
): { restore: boolean; delete: boolean; empty: boolean } {
  if (kind === 'content')
    return {
      restore: mayAt(person, WRITE_VERBS.restore, 'bin'),
      delete: mayAt(person, WRITE_VERBS.delete, 'bin'),
      empty: mayAt(person, WRITE_VERBS.emptyBin, 'bin'),
    }
  if (kind === 'media') {
    const may = mayChangeMedia(person, 'bin')
    return { restore: may, delete: may, empty: may }
  }
  return {
    restore: mayInLibrary(person, 'restore'),
    delete: mayInLibrary(person, 'delete'),
    empty: mayInLibrary(person, 'emptyBin'),
  }
}

/** How many are below something, in the bin with it. */
async function countBelow(db: Db, node: NodeRow, workspace: number | undefined): Promise<number> {
  const row = await db.q
    .selectFrom('node')
    .select((eb) => eb.fn.countAll().as('n'))
    .where('path', 'like', `${node.path},%`)
    .where((eb) =>
      workspace === undefined
        ? eb('workspace_id', 'is', null)
        : eb.or([eb('workspace_id', 'is', null), eb('workspace_id', '=', workspace)]),
    )
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

/** The names down to a place, as this person may be told them. */
async function namesTo(db: Db, person: Principal, key: string | null) {
  const nodes = new NodeRepository(db)
  const at = key === null ? undefined : await nodes.byKey(key)
  if (!at) return []
  const chain = (await nodes.byIds(idsOf(at))).sort((a, b) => a.level - b.level)
  const theirs = await opensInBin(db, person, chain)
  return (await nodes.namedIn(chain, undefined)).map((node) =>
    theirs.has(node.id) ? (node.text ?? '') : null,
  )
}

async function rowsOf(
  db: Db,
  kind: BinKind,
  tops: readonly BinTop[],
  asked: BinAsked,
): Promise<BinRow[]> {
  const items = await binDetails(db, kind, tops, asked.recycleBinDays)
  const workspaces = new WorkspaceRepository(db)
  const places = new Map<string | null, Promise<Array<string | null>>>()
  const namesOf = (key: string | null) => {
    const known = places.get(key) ?? namesTo(db, asked.person, key)
    places.set(key, known)
    return known
  }
  const out: BinRow[] = []
  for (const [at, { from, lacks, ...item }] of items.entries()) {
    const { node } = tops[at] as BinTop
    out.push({
      ...item,
      place: { names: from.gone ? [] : await namesOf(from.key), gone: from.gone },
      below: await countBelow(db, node, asked.workspace),
      ...((await workspaces.movingOutOfBin(node.id)).length > 0
        ? { restoring: true }
        : (await workspaces.worksOn(node))
          ? { edited: true }
          : {}),
      ...(lacks?.types.length ? { typeGone: lacks.types } : {}),
    })
  }
  return out
}

/** What is in one of the bins, newest first; undefined where it isn't theirs to see. */
export async function binList(
  db: Db,
  kind: BinKind,
  asked: BinAsked & { search?: string; skip?: number; take?: number },
): Promise<BinList | undefined> {
  const { person, workspace, skip = 0, take = 50 } = asked
  if (!binKindsOf(person).includes(kind)) return undefined
  const all = await binTops(db, kind, workspace)
  const theirs = await opensInBin(
    db,
    person,
    all.map(({ node }) => node),
  )
  const open = all.flatMap(({ node }) => (theirs.has(node.id) ? [node] : []))
  const held = open.length - (await deletableInBin(db, userActor(person), open)).length
  const wanted = (asked.search ?? '').trim().toLowerCase()
  const found = all
    .filter(({ node }) => theirs.has(node.id) && (node.text ?? '').toLowerCase().includes(wanted))
    .sort(
      (a, b) =>
        (b.trashedAt?.getTime() ?? 0) - (a.trashedAt?.getTime() ?? 0) || b.node.id - a.node.id,
    )
  return {
    items: await rowsOf(db, kind, found.slice(skip, skip + take), asked),
    total: found.length,
    hidden: wanted ? 0 : all.length - theirs.size,
    held: wanted ? 0 : held,
    may: { empty: canChange(asked) && open.length > held && mayInBin(person, kind).empty },
  }
}

/** The bin is Main's alone, and is left as it is where content is changed on another site. */
const canChange = ({ workspace, locked }: BinAsked) => workspace === undefined && !locked

interface InBin {
  kind: BinKind
  node: NodeRow
  top: BinTop
}

/** Something in the bin that this person may open, and what it was put there with. */
async function inBin(db: Db, key: string, asked: BinAsked): Promise<InBin | undefined> {
  const { person, workspace } = asked
  const nodes = new NodeRepository(db, { workspace })
  const node = await nodes.byKey(normaliseUuid(key))
  if (!node?.trashed || (node.workspaceId !== null && node.workspaceId !== workspace))
    return undefined
  const kind = binKindsOf(person).find((one) => OBJECTS[one].includes(node.objectType ?? ''))
  if (!kind || !(await opensInBin(db, person, [node])).has(node.id)) return undefined
  const top = (await binTops(db, kind, workspace)).find((one) => one.node.id === idsOf(node)[0])
  return top && { kind, node, top }
}

/** One in the bin, with what went with it and what may be done with it. */
export async function binnedItem(
  db: Db,
  key: string,
  asked: BinAsked,
): Promise<BinnedItem | undefined> {
  const found = await inBin(db, key, asked)
  if (!found) return undefined
  const { person, workspace } = asked
  const { kind, node, top } = found
  const alone = node.id === top.node.id
  const [row] = await rowsOf(db, kind, [top], asked)
  if (!row) return undefined
  const below = await new NodeRepository(db, { workspace }).below(node, OBJECTS[kind], workspace)
  const theirs = await opensInBin(db, person, alone ? below : [top.node, ...below])
  const went = below.filter(({ id }) => theirs.has(id)).slice(0, NAMED)
  const change = alone && workspace === undefined ? await deletedBy(db, node) : undefined
  const may = mayInBin(person, kind)
  const can = alone && canChange(asked)
  return {
    ...row,
    key: normaliseUuid(node.key),
    name: node.text ?? node.key,
    ...folderOf(node),
    ...(alone
      ? {}
      : {
          with: {
            key: normaliseUuid(top.node.key),
            name: theirs.has(top.node.id) ? (top.node.text ?? '') : null,
          },
        }),
    ...(change === undefined ? {} : { change }),
    below: below.length,
    went: went.map((one) => ({
      key: normaliseUuid(one.key),
      name: one.text ?? '',
      ...folderOf(one),
    })),
    wentHidden: below.length - went.length,
    may: {
      restore: can && may.restore && !row.restoring && !row.typeGone,
      delete: can && may.delete,
    },
  }
}

const deletedBy = async (db: Db, node: NodeRow) =>
  (await restoreOf(db, normaliseUuid(node.key), null))?.change

const seesPage = (rule: PageAccess | null): Sees =>
  rule
    ? { groups: [...rule.memberGroups], members: rule.memberUserNames.length }
    : { everyone: true }

const seesMedia = (rule: KeptMediaRule | null, policy: MediaPolicy): Sees => {
  if (policy === 'public') return { everyone: true }
  if (policy === 'none') return { nobody: true }
  if (policy === 'members') return { signedIn: true }
  if (policy === 'creator') return { groups: [], members: 1 }
  if (policy === 'inherit' && (!rule || rule.publicRead)) return { everyone: true }
  if (!rule) return { nobody: true }
  const groups = rule.groups.filter(({ read }) => read).map(({ name }) => name)
  const members = rule.members.filter(({ read }) => read).length
  return groups.length + members > 0 ? { groups, members } : { nobody: true }
}

/** Who will see something once it is back in `to`, by the rules the restore leaves on it and over it. */
async function seenBy(db: Db, { node, kind, to, items }: RestoreOf): Promise<Sees | null> {
  const [own] = items
  if (!own || (kind !== 'document' && kind !== 'media')) return null
  const back = (await limitsBack(db, [own])).get(normaliseUuid(node.key))
  if (kind === 'document') {
    const access = new PublicAccessRepository(db)
    const rule = back?.access ?? (await access.ruleOf(node.key))
    const over = rule || !to ? undefined : await access.entryFor(to)
    return seesPage(rule ?? (over ? await access.ruleOf(over.nodeKey) : null))
  }
  const access = new MediaAccessRepository(db)
  const entry = back?.media?.rule ? undefined : await access.byNodeKey(node.key)
  const rule = back?.media?.rule ?? (entry ? mediaRuleOf(entry) : null)
  const over = rule || !to ? undefined : await access.ruleFor(to)
  const policy =
    back?.media?.policies?.readPolicy ??
    (await access.itemAccess(node.key))?.readPolicy ??
    'inherit'
  return seesMedia(rule ?? (over ? mediaRuleOf(over) : null), policy)
}

/** What restoring one does, to where it was or `to` a place that is named, null for the top level. */
export async function binRestore(
  db: Db,
  key: string,
  to: string | null | undefined,
  asked: BinAsked,
): Promise<BinRestore | undefined> {
  const found = await inBin(db, key, asked)
  if (!found || found.node.id !== found.top.node.id) return undefined
  const { person } = asked
  const { node, kind } = found
  const was = await restoreOf(db, node.key, undefined)
  if (!was || (await whyNotOutOfBin(db, node))) return undefined
  const nodes = new NodeRepository(db)
  const parent = was.to ? await nodes.byKey(was.to) : undefined
  const gone = was.to === undefined || parent?.trashed === true
  const chain = parent
    ? (await nodes.byIds(idsOf(parent)))
        .sort((a, b) => a.level - b.level)
        .map((one) => normaliseUuid(one.key))
    : 'root'
  const opens = async (at: NodeRow | undefined) =>
    at !== undefined && (await opensInBin(db, person, [at])).has(at.id)
  const named = to ? await nodes.byKey(normaliseUuid(to)) : undefined
  // A place that isn't there is answered as one they may not open.
  const closed = to ? !(await opens(named)) : false
  // Who will see it waits for a place that is theirs to open.
  const from = gone || (parent && !(await opens(parent))) ? undefined : was
  const there = to === undefined ? from : closed ? undefined : await restoreOf(db, node.key, to)
  return {
    back: {
      key: gone ? null : (was.to ?? null),
      names: gone ? [] : await namesTo(db, person, was.to ?? null),
      gone,
      may: canChange(asked) && !gone && mayRestore(person as never, was.kind, chain, true),
    },
    ...(to === undefined ? {} : { to: { names: closed ? [null] : await namesTo(db, person, to) } }),
    below: await countBelow(db, node, undefined),
    ...(kind === 'media' ? { live: true as const } : {}),
    sees: there ? await seenBy(db, there) : null,
  }
}
