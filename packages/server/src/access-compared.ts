/**
 * Whether one person has everything another has (story 857), so may change how they sign in.
 * docs/permissions.md, "Changing how someone signs in".
 */
import type { NodeChain, NodeLookup, Principal } from '@crombolo/api-management/domain'
import { sectionsOf } from '@crombolo/api-management/domain'
import { AuthStore } from '@crombolo/auth'
import {
  hasAccessToSensitiveData,
  maySharedFields,
  normaliseUuid,
  permissionsForPath,
  propertyValuePermissions,
  type StartNodes,
} from '@crombolo/core'
import { type Db, readWorkflows, UserGroupRepository } from '@crombolo/data'
import { loadAccess } from './access.ts'

/** What someone's groups give them. */
export type Access = Pick<
  Principal,
  | 'allowedSections'
  | 'permissions'
  | 'hasAccessToAllLanguages'
  | 'languages'
  | 'startNodes'
  | 'groups'
> & {
  /** What being in a group gives besides: groups to hand out, stages to approve. */
  standing: ReadonlySet<string>
}

const TREES = ['document', 'media', 'element', 'blueprint'] as const
type Tree = (typeof TREES)[number]

/** Where each start node and each page with an exception sits, by tree. */
export type Places = Record<Tree, ReadonlyMap<string, NodeChain>>

const NOWHERE: StartNodes = { root: false, keys: [] }
const within = (all: ReadonlySet<string>, some: Iterable<string>) =>
  [...some].every((item) => all.has(item))
/** An item that is not here is taken as standing alone, so a right on it still counts. */
const chainOf = (places: Places, tree: Tree, key: string): readonly string[] =>
  places[tree].get(key)?.chain ?? [key]

/** Whether `mine` holds everything `theirs` does. Pure. */
export function coversAccess(mine: Access, theirs: Access, places: Places): boolean {
  if (!within(sectionsOf(mine), sectionsOf(theirs))) return false
  if (!within(new Set(mine.permissions), theirs.permissions)) return false
  if (!within(mine.standing, theirs.standing)) return false
  if (!mine.hasAccessToAllLanguages) {
    if (theirs.hasAccessToAllLanguages) return false
    if (!within(new Set(mine.languages), theirs.languages)) return false
  }
  if (maySharedFields(theirs.groups) && !maySharedFields(mine.groups)) return false
  if (hasAccessToSensitiveData(theirs.groups) && !hasAccessToSensitiveData(mine.groups))
    return false
  for (const tree of TREES) {
    const held = mine.startNodes[tree] ?? NOWHERE
    const wanted = theirs.startNodes[tree] ?? NOWHERE
    if (held.root) continue
    if (wanted.root) return false
    if (!wanted.keys.every((key) => chainOf(places, tree, key).some((k) => held.keys.includes(k))))
      return false
  }
  const properties = [mine, theirs].flatMap((a) =>
    a.groups.flatMap((g) => [...(g.properties?.keys() ?? [])]),
  )
  for (const property of new Set(properties))
    if (
      !within(
        propertyValuePermissions(mine.groups, property),
        propertyValuePermissions(theirs.groups, property),
      )
    )
      return false
  // A page's verbs change only where a group sets them, so those pages and the starts are every case.
  const start = theirs.startNodes.document
  const exceptions = [mine, theirs]
    .flatMap((a) => a.groups.flatMap((g) => [...g.granular.keys()]))
    .filter(
      (key) =>
        start.root ||
        !places.document.has(key) ||
        chainOf(places, 'document', key).some((k) => start.keys.includes(k)),
    )
  const chains = [
    ...(start.root ? [[]] : []),
    ...[...new Set([...start.keys, ...exceptions])].map((key) => chainOf(places, 'document', key)),
  ]
  return chains.every((chain) =>
    within(permissionsForPath(mine.groups, chain), permissionsForPath(theirs.groups, chain)),
  )
}

/**
 * What being in these groups gives that no area or permission says: the groups they may add
 * people to, the workflow stages they approve, and permissions of a kind only an extension knows.
 */
async function standingOf(db: Db, groupKeys: readonly string[]): Promise<Set<string>> {
  const repository = new UserGroupRepository(db)
  const groups = await repository.byKeys(groupKeys)
  const aliases = new Set(groups.map((g) => g.alias))
  const standing = new Set((await repository.ownedBy(groupKeys)).map((key) => `owns ${key}`))
  for (const { workflow } of await readWorkflows(db))
    for (const stage of workflow.stages)
      if (stage.approvers.some((alias) => aliases.has(alias)))
        standing.add(`approves ${workflow.alias} ${stage.alias}`)
  for (const row of groups.flatMap((g) => g.granular))
    if (row.context !== 'Document' && row.context !== 'DocumentTypeProperty' && row.permission)
      standing.add(`holds ${row.context} ${row.key ?? ''} ${row.permission}`)
  return standing
}

async function placesOf(nodes: NodeLookup, mine: Access, theirs: Access): Promise<Places> {
  const starts = (tree: Tree) => theirs.startNodes[tree]?.keys ?? []
  const pages = [mine, theirs].flatMap((a) => a.groups.flatMap((g) => [...g.granular.keys()]))
  return {
    document: await nodes.documents([...new Set([...starts('document'), ...pages])]),
    media: await nodes.media(starts('media')),
    element: await nodes.elements(starts('element')),
    blueprint: await nodes.blueprints(starts('blueprint')),
  }
}

/**
 * Whether the person asking, with the rights they are asking with, has everything this
 * user's groups give them.
 */
export async function hasAllThatUserHas(
  db: Db,
  nodes: NodeLookup,
  principal: Principal,
  userId: number,
): Promise<boolean> {
  if (principal.ci || !principal.groups || !principal.startNodes) return false
  const theirs = await new AuthStore(db).loadAuthorization(userId)
  if (theirs.isAdmin) return false
  const access: Access = {
    allowedSections: theirs.appAliases,
    permissions: theirs.permissions,
    hasAccessToAllLanguages: theirs.hasAccessToAllLanguages,
    ...(await loadAccess(db, userId)),
    standing: await standingOf(db, theirs.groupKeys.map(normaliseUuid)),
  }
  const mine: Access = { ...principal, standing: await standingOf(db, principal.groupKeys) }
  return coversAccess(mine, access, await placesOf(nodes, mine, access))
}
