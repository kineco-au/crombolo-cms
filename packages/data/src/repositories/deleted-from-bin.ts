/** What the change that moved an item to the recycle bin keeps once it is deleted there (story 931). */
import type { Db } from '../database.ts'
import { ChangeRepository } from './changes.ts'
import type { DocumentRepository } from './documents.ts'
import { type KeptLimits, keptLimits } from './kept-limits.ts'
import type { NodeRow } from './nodes.ts'
import { keptBelow } from './removed-below.ts'

/**
 * As something in the recycle bin is deleted for good: what is below it goes in the change that
 * moved it there, where there is one, so undoing that brings it all back.
 */
export async function keepBelowInBin(
  db: Db,
  repo: DocumentRepository,
  node: NodeRow,
): Promise<void> {
  const changes = new ChangeRepository(db)
  const change = await changes.binnedBy(node.key)
  if (!change) return
  const top = await changes.limitsKept(change, node.key)
  const beyond = top && standsOver(top)
  await changes.keptWith(
    change,
    node.key,
    // Where the change does not say who might see the one at the top, it can't of those below.
    await keptBelow(db, repo, node, async (some) =>
      beyond ? keptLimits(db, some, { beyond }) : new Map(),
    ),
  )
}

/** The rule an item gave what was below it: its own, or the one above. Pure. */
const standsOver = ({ access, media }: KeptLimits): KeptLimits => ({
  ...(access ? { access: { own: null, above: access.own ?? access.above } } : {}),
  ...(media ? { media: { ...media, own: null, above: media.own ?? media.above } } : {}),
})
