/**
 * Story 816: who is told which pages use a sign-in or no-access page, and what a workspace's
 * merge would leave without one. docs/workspaces.md.
 */
import { DocumentPermissions as D, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type AccessPlace,
  type AccessUse,
  accessPageWords,
  accessUses,
  type Db,
  fatesOf,
  leftWithout,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  type PageAccess,
  type PageUsing,
  usesOf,
  usingOf,
} from '@crombolo/data'
import type { Actor, MediaActor } from './actor.ts'
import { ofPage } from './blockers-told.ts'
import { mayAt, mayChangeMedia, opensAt } from './policy.ts'
import type { MergeFinding, MergePlan } from './workspace-merge.ts'

/** Whether an actor may open a page, by its key: only a user is held to their pages. */
export function mayOpenPage(
  db: Db,
  actor: Actor,
  workspace?: number,
): (key: string) => Promise<boolean> {
  return async (key) => {
    if (actor.kind !== 'user') return true
    const nodes = new NodeRepository(db, { workspace })
    const node = await nodes.byKey(key)
    if (!node) return false
    const place = (await nodePlaces(db, [node], workspace)).get(node.id)
    return place !== undefined && mayAt(actor.principal, [D.Read], place.chain, place.trashed)
  }
}

const TREES: Record<string, Parameters<typeof opensAt>[1]> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.ElementContainer]: 'element',
}

/** Of what is in the recycle bin, what this actor may open. */
export async function openInBin(
  db: Db,
  actor: Actor | MediaActor,
  binned: readonly NodeRow[],
): Promise<NodeRow[]> {
  if (actor.kind !== 'user') return [...binned]
  const places = await nodePlaces(db, binned)
  return binned.filter((node) => {
    const [tree, place] = [TREES[node.objectType ?? ''], places.get(node.id)]
    return !tree || (place && opensAt(actor.principal, tree, place.chain, place.trashed))
  })
}

/** Whether a person may open an item or a Library folder, by its key; nobody else is told. */
export function personOpens(db: Db, actor: Actor): (key: string) => Promise<boolean> {
  return async (key) => {
    if (actor.kind !== 'user') return false
    const node = await new NodeRepository(db).byKey(key)
    const tree = TREES[node?.objectType ?? '']
    if (!node || !tree) return false
    const place = (await nodePlaces(db, [node])).get(node.id)
    return place !== undefined && opensAt(actor.principal, tree, place.chain, place.trashed)
  }
}

/** Whether something is in the recycle bin where this actor may not open it. */
export async function closedInBin(
  db: Db,
  actor: Actor | MediaActor,
  key: string,
): Promise<boolean> {
  if (actor.kind !== 'user') return false
  const node = await new NodeRepository(db).byKey(key)
  return node?.trashed === true && (await openInBin(db, actor, [node])).length === 0
}

/** The same of a page or a media folder, whose children have an order. */
export function mayOpenParent(db: Db, actor: Actor): (key: string) => Promise<boolean> {
  const openPage = mayOpenPage(db, actor)
  return async (key) => {
    if (actor.kind !== 'user') return true
    const node = await new NodeRepository(db).byKey(key)
    if (node?.objectType !== ObjectTypes.Media) return openPage(key)
    const place = (await nodePlaces(db, [node])).get(node.id)
    return place !== undefined && mayChangeMedia(actor.principal, place.chain, place.trashed)
  }
}

const missingWords = (name: string, which: string, key: string, use: AccessPlace | undefined) =>
  use
    ? `"${name}": who may see it names its ${which} page, which is in the recycle bin in Main.`
    : `"${name}": who may see it names its ${which} page (${key}), which Main does not have.`

/** Where a finding names a page its rule has lost: `<page>|<the page it names>`. */
const ACCESS_PAGE_GONE = 'access-page-gone:'
const ACCESS_PAGE_USED = 'access-page-used:'

/** Whether a finding is one of these, asked again once the workspaces before it are in Main. */
export const ofAccessPages = (finding: MergeFinding): boolean =>
  finding.id.startsWith(ACCESS_PAGE_GONE) || finding.id.startsWith(ACCESS_PAGE_USED)

/** The key of the page a rule names that Main does not have, for one another workspace makes. */
export const accessPageGone = (finding: MergeFinding): string | undefined =>
  finding.id.startsWith(ACCESS_PAGE_GONE) ? finding.id.split('|')[1] : undefined

/**
 * What a workspace's merge would leave amiss: a rule it brings, or a page it takes out of the
 * bin, whose sign-in or no-access page Main has not; and a page it removes that one uses.
 * A page left so in Main already, which the merge does not touch, is not its to answer.
 */
export async function accessFindings(
  db: Db,
  workspace: number,
  plan: Pick<MergePlan, 'pages' | 'pending'>,
): Promise<MergeFinding[]> {
  const taken = new Map<number, PageAccess | null>()
  const replaced = new Set<string>()
  for (const { page, take } of plan.pages) {
    const field = take.find((f) => f.field === '@access')
    if (!field) continue
    taken.set(page.nodeId, (field.mine ?? null) as PageAccess | null)
    replaced.add(normaliseUuid(page.key))
  }
  const uses: AccessUse[] = [
    ...(await accessUses(db)).filter((use) => !replaced.has(use.page.key)),
    ...(await usesOf(db, taken, workspace)),
  ]
  const fates = fatesOf(plan.pending.map(({ pending }) => pending))
  const removed = new Map(plan.pending.map(({ pending }) => [pending.nodeId, pending]))
  const out: MergeFinding[] = []
  const using = new Map<number, PageUsing[]>()
  for (const left of await leftWithout(db, uses, fates)) {
    const { page, which, key, use, standing, useBy, pageBy } = left
    const going = useBy === undefined ? undefined : removed.get(useBy)
    if (going && standing !== 'live') {
      const of = going.key ?? String(going.nodeId)
      using.set(going.nodeId, [...(using.get(going.nodeId) ?? []), usingOf(page, of)])
    } else if (replaced.has(page.key) || (page.trashed && pageBy !== undefined))
      out.push({
        id: `${ACCESS_PAGE_GONE}${page.key}|${key}`,
        key: page.key,
        name: page.name,
        blocking: true,
        says: missingWords(page.name, which, key, use),
        tells: ofPage(page.key, page.name),
      })
  }
  for (const [nodeId, pages] of using)
    out.push({
      id: `${ACCESS_PAGE_USED}${removed.get(nodeId)?.key ?? nodeId}`,
      key: removed.get(nodeId)?.key ?? null,
      name: removed.get(nodeId)?.name ?? '',
      blocking: true,
      says: accessPageWords('remove', pages, () => false),
      using: pages,
    })
  return [...new Map(out.map((finding) => [finding.id, finding])).values()]
}

/** Findings as one person reads them, the pages they may open named. */
export async function findingsFor(
  findings: readonly MergeFinding[],
  mayOpen: (key: string) => Promise<boolean>,
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  for (const { using, ...finding } of findings) {
    if (!using) {
      out.push(finding)
      continue
    }
    const shown = new Set<string>()
    for (const { key } of using) if (await mayOpen(key)) shown.add(key)
    out.push({ ...finding, says: accessPageWords('remove', using, (key) => shown.has(key)) })
  }
  return out
}
