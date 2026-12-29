/**
 * The pages a public access rule sends visitors to, its sign-in and no-access pages (story
 * 816): what removing, restoring or merging pages would do to them. docs/data-model.md.
 */

import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { type PageAccess, storedAccess } from './public-access.ts'

/** A page whose rule names one that is going, or that is in the recycle bin. */
export interface PageUsing {
  key: string
  name: string
  trashed: boolean
  /** The page of those asked about that it is in the way of. */
  of: string
  /** A blueprint, which keeps the rule of the page it was made from (story 1010). */
  blueprint?: true
}

/** What a change does to a page and all beneath it: where they end, or the parent they move to. */
export type PageFate = 'bin' | 'gone' | 'live' | { under: number }

type Standing = 'live' | 'bin' | 'gone'

export interface AccessPlace {
  id: number
  key: string
  name: string
  path: string
  trashed: boolean
  blueprint?: true
}

/** A page's rule, with its sign-in page and its no-access page; undefined for one not there. */
export interface AccessUse {
  page: AccessPlace
  keys: [login: string, error: string]
  uses: [login: AccessPlace | undefined, error: AccessPlace | undefined]
}

export const usingOf = ({ key, name, trashed, blueprint }: AccessPlace, of: string): PageUsing => ({
  key,
  name,
  trashed,
  of,
  ...(blueprint ? { blueprint } : {}),
})

const quoted = (name: string) => `"${name}"`
const listed = (parts: readonly string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

/** Why pages may not go or come back, naming those `shown` allows and counting the rest. Pure. */
export function accessPageWords(
  act: 'remove' | 'restore',
  pages: readonly PageUsing[],
  shown: (key: string) => boolean,
): string {
  const each = [...new Map(pages.map((page) => [page.key, page])).values()]
  const named = each.filter((page) => shown(page.key))
  const others = each.length - named.length
  const which = listed([
    ...named.map((page) =>
      act === 'remove' && page.trashed
        ? `${quoted(page.name)} (in the recycle bin)`
        : page.blueprint
          ? `the blueprint ${quoted(page.name)}`
          : quoted(page.name),
    ),
    ...(others === 0 ? [] : [others === 1 ? 'another page' : `${others} other pages`]),
  ])
  if (act === 'restore')
    return `The sign-in or no-access page of ${which} is in the recycle bin. Restore it first.`
  const what = each.every((page) => page.blueprint) ? 'blueprint' : 'page'
  const those = each.length === 1 ? `that ${what}` : `those ${what}s`
  // Who may see one of these can't be set anew.
  const binned = each.filter((page) => page.trashed || page.blueprint).length
  const first =
    binned === 0
      ? `Give ${those} another first.`
      : binned === each.length
        ? `Delete ${those} first.`
        : `Give ${those} another, or delete them, first.`
  return `Used as the sign-in or no-access page of ${which}. ${first}`
}

/**
 * Pages that may not go, being another's sign-in or no-access page, or may not come back
 * without their own. Its message names no page: `said` does, for whoever may open them.
 */
export class AccessPageError extends Error {
  constructor(
    readonly act: 'remove' | 'restore',
    readonly pages: readonly PageUsing[],
  ) {
    super(accessPageWords(act, pages, () => false))
  }

  /** In words, naming the pages `mayOpen` allows, or all of them for `everyone`. */
  async said(mayOpen: ((key: string) => Promise<boolean>) | 'everyone'): Promise<string> {
    if (mayOpen === 'everyone') return accessPageWords(this.act, this.pages, () => true)
    const shown = new Set<string>()
    for (const { key } of this.pages) if (await mayOpen(key)) shown.add(key)
    return accessPageWords(this.act, this.pages, (key) => shown.has(key))
  }
}

const placeOf = (node: NodeRow): AccessPlace => ({
  id: node.id,
  key: normaliseUuid(node.key),
  name: node.text ?? node.key,
  path: node.path,
  trashed: node.trashed,
  ...isBlueprint(node.objectType),
})
const BLUEPRINTS = [ObjectTypes.DocumentBlueprint, ObjectTypes.WorkspaceDocumentBlueprint]
const isBlueprint = (objectType: string | null): Pick<AccessPlace, 'blueprint'> =>
  objectType && BLUEPRINTS.some((type) => type === normaliseUuid(objectType))
    ? { blueprint: true }
    : {}

/** The rules of Main's pages, or with a workspace, as it has them. */
export async function accessUses(db: Db, workspace?: number): Promise<AccessUse[]> {
  const rows = await db.q
    .selectFrom('public_access as a')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .innerJoin('node as l', 'l.id', 'a.login_node_id')
    .innerJoin('node as e', 'e.id', 'a.error_node_id')
    .select([
      'n.id as n_id',
      'n.unique_id as n_key',
      'n.text as n_text',
      'n.path as n_path',
      'n.trashed as n_trashed',
      'n.node_object_type as n_type',
      'l.id as l_id',
      'l.unique_id as l_key',
      'l.text as l_text',
      'l.path as l_path',
      'l.trashed as l_trashed',
      'e.id as e_id',
      'e.unique_id as e_key',
      'e.text as e_text',
      'e.path as e_path',
      'e.trashed as e_trashed',
    ])
    .orderBy('n.id')
    .execute()
  const read = (row: (typeof rows)[number], as: 'n' | 'l' | 'e'): AccessPlace => ({
    id: Number(row[`${as}_id`]),
    key: normaliseUuid(String(row[`${as}_key`])),
    name: String(row[`${as}_text`] ?? row[`${as}_key`]),
    path: String(row[`${as}_path`]),
    trashed: fromDbBool(row[`${as}_trashed`]),
  })
  const shared = rows.map((row): AccessUse => {
    const [login, error] = [read(row, 'l'), read(row, 'e')]
    return {
      page: { ...read(row, 'n'), ...isBlueprint(row.n_type) },
      keys: [login.key, error.key],
      uses: [login, error],
    }
  })
  if (workspace === undefined) return shared
  const own = await db.q
    .selectFrom('workspace_document')
    .select(['node_id', 'access'])
    .where('workspace_id', '=', workspace)
    .where('access', 'is not', null)
    .orderBy('node_id')
    .execute()
  const set = new Map(own.map((row) => [Number(row.node_id), storedAccess(row.access) ?? null]))
  return [...shared.filter((use) => !set.has(use.page.id)), ...(await usesOf(db, set, workspace))]
}

/** Rules by the node they are on, each with the pages it names as Main or a workspace has them. */
export async function usesOf(
  db: Db,
  rules: ReadonlyMap<number, PageAccess | null>,
  workspace?: number,
): Promise<AccessUse[]> {
  const nodes = new NodeRepository(db, { workspace })
  const held = [...rules].flatMap(([id, rule]) => (rule ? [{ id, rule }] : []))
  const pages = new Map<number, NodeRow>()
  for (const some of inChunks(held))
    for (const node of await nodes.byIds(some.map(({ id }) => id))) pages.set(node.id, node)
  const named = new Map<string, AccessPlace>()
  for (const keys of inChunks(
    new Set(held.flatMap(({ rule }) => [rule.loginNode, rule.errorNode])),
  ))
    for (const node of await nodes.byKeys(keys)) named.set(normaliseUuid(node.key), placeOf(node))
  return held.flatMap(({ id, rule }) => {
    const page = pages.get(id)
    if (!page) return []
    const keys: AccessUse['keys'] = [normaliseUuid(rule.loginNode), normaliseUuid(rule.errorNode)]
    return [{ page: placeOf(page), keys, uses: [named.get(keys[0]), named.get(keys[1])] }]
  })
}

const idsOf = (path: string) => path.split(',').map(Number).filter(Number.isFinite)

/** Where a page ends once `fates` are done, and the page whose fate it shares. */
function standings(
  fates: ReadonlyMap<number, PageFate>,
  parents: ReadonlyMap<number, AccessPlace>,
): (place: AccessPlace) => { standing: Standing; by?: number } {
  return (place) => {
    let { path, trashed } = place
    let by: number | undefined
    // A move is followed to its new parent, each once.
    const followed = new Set<number>()
    for (;;) {
      let to: number | undefined
      for (const id of idsOf(path).reverse()) {
        const fate = fates.get(id)
        if (fate === undefined || followed.has(id)) continue
        if (typeof fate === 'string') return { standing: fate, by: id }
        followed.add(id)
        by ??= id
        to = fate.under
        break
      }
      if (to === undefined) return { standing: trashed ? 'bin' : 'live', by }
      const parent = parents.get(to)
      path = parent?.path ?? ''
      trashed = parent?.trashed ?? false
    }
  }
}

/** A page left without one its rule names. */
export interface LeftWithout {
  page: AccessPlace
  which: 'sign-in' | 'error'
  key: string
  /** The page it names, where it is there at all, and how that one ends. */
  use: AccessPlace | undefined
  standing: Standing
  /** The pages whose fates took the page, and the one it names, where they are. */
  pageBy?: number
  useBy?: number
}

/**
 * The pages whose sign-in or no-access page is not there for them once `fates` are done: a page
 * in the tree needs both in the tree, one in the recycle bin needs both not deleted.
 */
export async function leftWithout(
  db: Db,
  uses: readonly AccessUse[],
  fates: ReadonlyMap<number, PageFate>,
): Promise<LeftWithout[]> {
  if (uses.length === 0) return []
  const under = [...fates.values()].flatMap((fate) =>
    typeof fate === 'object' ? [fate.under] : [],
  )
  const parents = new Map<number, AccessPlace>()
  for (const some of inChunks(new Set(under.filter((id) => id !== SystemNodes.Root))))
    for (const node of await new NodeRepository(db).byIds(some)) parents.set(node.id, placeOf(node))
  const ends = standings(fates, parents)
  return uses.flatMap(({ page, keys, uses: named }) => {
    const { standing: stands, by: pageBy } = ends(page)
    if (stands === 'gone') return []
    return named.flatMap((use, n): LeftWithout[] => {
      const { standing, by: useBy } = use ? ends(use) : { standing: 'gone' as const, by: undefined }
      if (standing === 'live' || (stands === 'bin' && standing === 'bin')) return []
      const which = n === 0 ? 'sign-in' : 'error'
      return [{ page, which, key: keys[n] as string, use, standing, pageBy, useBy }]
    })
  })
}

/** What waits for a workspace's merge, as fates: a page going is going whatever else it does. */
export async function pendingFates(db: Db, workspace: number): Promise<Map<number, PageFate>> {
  const rows = await db.q
    .selectFrom('workspace_pending')
    .select(['node_id', 'kind', 'target_parent_id'])
    .where('workspace_id', '=', workspace)
    .where('kind', 'in', ['move', 'trash', 'delete'])
    .orderBy('id')
    .execute()
  return fatesOf(
    rows.map((row) => ({
      nodeId: Number(row.node_id),
      kind: String(row.kind),
      targetParentId: row.target_parent_id === null ? null : Number(row.target_parent_id),
    })),
  )
}

/** The same of pending changes already read. Pure. */
export function fatesOf(
  pending: ReadonlyArray<{ nodeId: number; kind: string; targetParentId: number | null }>,
): Map<number, PageFate> {
  const fates = new Map<number, PageFate>()
  for (const { nodeId, kind, targetParentId } of pending)
    if (kind === 'move') {
      if (typeof fates.get(nodeId) !== 'string')
        fates.set(nodeId, { under: targetParentId ?? SystemNodes.Root })
    } else if (kind === 'delete') fates.set(nodeId, 'gone')
    else if (kind === 'trash' && fates.get(nodeId) !== 'gone') fates.set(nodeId, 'bin')
  return fates
}

/** The pages that stop these being removed or restored, seen from Main or a workspace. */
export async function inTheWay(
  db: Db,
  act: 'trash' | 'delete' | 'restore',
  nodes: ReadonlyArray<Pick<NodeRow, 'id' | 'key' | 'path' | 'workspaceId'>>,
  workspace?: number,
): Promise<PageUsing[]> {
  if (nodes.length === 0) return []
  const uses = await accessUses(db, workspace)
  if (uses.length === 0) return []
  const fates = workspace === undefined ? new Map() : await pendingFates(db, workspace)
  // A Main page waiting to move beneath one made in the workspace stays put when that one goes.
  const made = new Set(nodes.flatMap((node) => (node.workspaceId === workspace ? [node.id] : [])))
  if (workspace !== undefined && made.size > 0) {
    const targets = [...fates].flatMap(([id, fate]) =>
      typeof fate === 'object' && fate.under > 0 ? [{ id, under: fate.under }] : [],
    )
    const paths = new Map<number, string>()
    for (const some of inChunks(new Set(targets.map((t) => t.under))))
      for (const node of await new NodeRepository(db).byIds(some)) paths.set(node.id, node.path)
    for (const { id, under } of targets)
      if (idsOf(paths.get(under) ?? '').some((above) => made.has(above))) fates.delete(id)
  }
  const asked = new Map(nodes.map((node) => [node.id, normaliseUuid(node.key)]))
  for (const { id } of nodes)
    fates.set(id, act === 'trash' ? 'bin' : act === 'delete' ? 'gone' : 'live')
  return (await leftWithout(db, uses, fates)).flatMap(({ page, pageBy, useBy }) => {
    const of = asked.get((act === 'restore' ? pageBy : useBy) ?? Number.NaN)
    return of ? [usingOf(page, of)] : []
  })
}

const leftId = ({ page, which, key }: LeftWithout) => `${page.key}|${which}|${key}`

/**
 * For a write that removes, restores and sets rules at once, in its transaction: reads which
 * pages have no sign-in or no-access page before it. Called after it, what it answers refuses
 * any it left without one.
 */
export async function watchAccessPages(db: Db): Promise<() => Promise<void>> {
  const none = new Map<number, PageFate>()
  const uses = await accessUses(db)
  const already = new Set((await leftWithout(db, uses, none)).map(leftId))
  const binned = new Set(
    uses.flatMap((use) => use.uses.flatMap((place) => (place?.trashed ? [place.key] : []))),
  )
  return async () => {
    const left = (await leftWithout(db, await accessUses(db), none)).filter(
      (one) => !already.has(leftId(one)),
    )
    if (left.length === 0) return
    const taken = left.filter((one) => !binned.has(one.key))
    const using = (taken.length > 0 ? taken : left).map(({ page, key }) => usingOf(page, key))
    throw new AccessPageError(taken.length > 0 ? 'remove' : 'restore', using)
  }
}

/** What `rules` and `fates` together would leave without a page, that is not so already. */
export async function newlyLeftWithout(
  db: Db,
  rules: ReadonlyMap<number, PageAccess | null>,
  fates: ReadonlyMap<number, PageFate>,
): Promise<LeftWithout[]> {
  const now = await accessUses(db)
  const already = new Set((await leftWithout(db, now, new Map())).map(leftId))
  const then = [
    ...now.filter((use) => !rules.has(use.page.id)),
    ...(rules.size === 0 ? [] : await usesOf(db, rules)),
  ]
  return (await leftWithout(db, then, fates)).filter((one) => !already.has(leftId(one)))
}
