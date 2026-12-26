/** `recycle-bin empty`: what it would delete, for a person to be asked about, then the deleting. */
import { currentSchemaState, DocumentRepository } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import type { CommandSite, ContentAsked } from './asked.ts'

export type BinKind = 'content' | 'media'

export interface BinItem {
  key: string
  name: string
  kind: BinKind
  /** Null where it was not recorded. */
  trashedAt: string | null
}

export interface BinPlan {
  items: BinItem[]
  /** How many were trashed too recently, or at an unknown time. */
  kept: number
}

/** The pages chosen go as one, checked or deleted together (story 816). */
async function deletePages(
  asked: ContentAsked,
  site: CommandSite,
  items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>>,
  dryRun: boolean,
  done?: BinPlan,
): Promise<void> {
  const keys = items.flatMap(({ key, kind }) => (kind === 'content' ? [key] : []))
  if (keys.length === 0) return
  const operations = await site.documents()
  const deleted = await operations.deleteFromBin(asked.actor(), keys, { dryRun })
  if (!deleted.ok)
    throw new CommandRefusal('refused', deleted.reason, undefined, done ? { done } : {})
}

/** What would go, `olderThan` days in the bin or more; refused where its pages may not be deleted. */
export const planEmptyBin = (
  asked: ContentAsked,
  input: { kinds: readonly BinKind[]; olderThan?: number },
): Promise<BinPlan> =>
  asked.withSite(async (site) => {
    const { db, by } = site
    const state = await currentSchemaState(db)
    const cutoff =
      input.olderThan === undefined ? undefined : Date.now() - input.olderThan * 86_400_000
    const plan: BinPlan = { items: [], kept: 0 }
    for (const kind of input.kinds) {
      const repo = new DocumentRepository(db, {
        kind: kind === 'media' ? 'media' : 'document',
        nodeState: { version: state.version, revision: state.revision },
        nodeId: by,
      })
      const roots = await repo.trashedRoots()
      const dates = await repo.trashedDates(roots.map((node) => node.id))
      for (const node of roots) {
        const trashedAt = dates.get(node.id)
        if (cutoff !== undefined && (!trashedAt || trashedAt.getTime() > cutoff)) {
          plan.kept += 1
          continue
        }
        plan.items.push({
          key: node.key,
          name: node.text ?? node.key,
          kind,
          trashedAt: trashedAt?.toISOString() ?? null,
        })
      }
    }
    await deletePages(asked, site, plan.items, true, plan)
    return plan
  })

/**
 * The items planned, deleted for good through the operations: each is recorded and announced as a
 * delete from the back office's bin is, and a media item's files go with it.
 */
export const emptyBin = (
  asked: ContentAsked,
  input: { items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>> },
): Promise<void> =>
  asked.withSite(async (site) => {
    await deletePages(asked, site, input.items, false)
    const chosen = input.items.filter(({ kind }) => kind === 'media')
    if (chosen.length === 0) return
    const media = await site.media()
    for (const { key } of chosen) await media.delete(asked.actor(), key, { fromBin: true })
  })
