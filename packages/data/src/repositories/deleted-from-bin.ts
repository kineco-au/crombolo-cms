/** What the change that moved an item to the recycle bin keeps once it is deleted there (story 931). */
import type { Db } from '../database.ts'
import { ChangeRepository } from './changes.ts'
import type { DocumentRepository } from './documents.ts'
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
  if (change) await changes.keptWith(change, node.key, await keptBelow(db, repo, node))
}
