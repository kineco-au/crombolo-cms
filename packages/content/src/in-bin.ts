/** Story 1150: what is in the recycle bin stays as it was deleted, until it is restored. docs/workspaces.md. */
import type { DocumentRepository, NodeRow } from '@crombolo/data'

/** `change` is anything done to it; `remove` restores it or deletes it for good, which what was deleted alone may be. */
export type InBinAct = 'change' | 'remove'

/** Why the first of these in the recycle bin is left as it is, naming what to restore where `mayName` allows. */
export async function inBinRefusal(
  repo: Pick<DocumentRepository, 'nodes' | 'standingOf'>,
  nodes: readonly NodeRow[],
  mayName: (key: string) => Promise<boolean>,
  act: InBinAct = 'change',
): Promise<string | undefined> {
  if (nodes.length === 0) return undefined
  const places = await repo.standingOf(nodes)
  for (const node of nodes) {
    const place = places.get(node.id)
    if (!place?.binned) continue
    const [topId] = place.ids
    if (topId === undefined || topId === node.id) {
      if (act === 'change') return `"${node.text ?? ''}" is in the recycle bin. Restore it first.`
      continue
    }
    const top = await repo.nodes.byId(topId)
    const named = top && (await mayName(top.key)) ? `"${top.text ?? ''}"` : undefined
    const went = `"${node.text ?? ''}" was deleted with ${named ?? 'what it was in'}.`
    return act === 'remove' ? went : `${went} Restore ${named ?? 'that'} first.`
  }
  return undefined
}

/** Thrown in a write's transaction, for one that went to the recycle bin after it was asked. */
export class InBinError extends Error {}
