/** What a person may do with the pages below one that is deleted (story 1250). docs/permissions.md. */
import { DocumentPermissions as D, ObjectTypes } from '@crombolo/core'
import { type Db, DocumentRepository, type NodePlace, type NodeRow } from '@crombolo/data'
import { openInBin } from './access-pages.ts'
import type { Actor, ContentPrincipal } from './actor.ts'
import { mayAt } from './policy.ts'

export interface PageBelow {
  /** Where it is asked about: in Main and, from a workspace, where that has it too. */
  places: readonly NodePlace[]
}

/** Whether no page can be another matter than the one above it, so that none has to be read. Pure. */
export const sameBelow = ({ startNodes, groups }: ContentPrincipal): boolean =>
  startNodes.document.root && groups.every(({ granular }) => granular.size === 0)

/** Of these pages, those the person lacks one of `verbs` on. Pure. */
export const lackedOf = <T extends PageBelow>(
  principal: ContentPrincipal,
  verbs: readonly string[],
  pages: readonly T[],
): T[] =>
  pages.filter(
    ({ places }) => !places.every(({ chain, trashed }) => mayAt(principal, verbs, chain, trashed)),
  )

export const lackedSaid = (count: number): string =>
  `You may not delete ${count} ${count === 1 ? 'page' : 'pages'} below it, so nothing was deleted.`

/** How many pages below one that goes aren't the person's to delete; `apart` go or stay by themselves. */
export async function lackedBelow(
  db: Db,
  principal: ContentPrincipal,
  key: string,
  at: { workspace?: number | undefined; inBin?: boolean; apart?: ReadonlySet<string> } = {},
): Promise<number> {
  if (sameBelow(principal)) return 0
  const pages = await new DocumentRepository(db, { workspace: at.workspace }).placesBelow(key)
  const going = pages.filter(({ from }) => !from.some((one) => at.apart?.has(one)))
  return lackedOf(principal, at.inBin ? [D.Read, D.Delete] : [D.Delete], going).length
}

/** Of what is in the recycle bin, what the actor may delete: they may open it, and all below it is theirs. */
export async function deletableInBin(
  db: Db,
  actor: Actor,
  binned: readonly NodeRow[],
): Promise<NodeRow[]> {
  const open = await openInBin(db, actor, binned)
  if (actor.kind !== 'user' || sameBelow(actor.principal)) return open
  if (!open.some(({ objectType }) => objectType === ObjectTypes.Document)) return open
  const pages = await new DocumentRepository(db).placesInBin()
  const kept = new Set(
    lackedOf(actor.principal, [D.Read, D.Delete], pages).flatMap(({ above }) => above),
  )
  return open.filter(({ key }) => !kept.has(key))
}
