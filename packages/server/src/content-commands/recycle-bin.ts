/** `recycle-bin empty`: what it would delete, for a person to be asked about, then the deleting. */
import { hasSection } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import { currentSchemaState, DocumentRepository, NodeRepository } from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import type { CommandSite, ContentAsked } from './asked.ts'
import { kindOf } from './pages.ts'
import { reachOf } from './reach.ts'

export type BinKind = 'content' | 'media'

export interface BinItem {
  key: string
  name: string
  kind: BinKind
  /** Null where it was not recorded. */
  trashedAt: string | null
}

export interface BinEmptied {
  /** The keys of what went. */
  deleted: string[]
}

export interface BinPlan {
  items: BinItem[]
  /** How many were trashed too recently, or at an unknown time. */
  kept: number
  /** How many whoever asks may not open, which stay. */
  hidden: number
}

/** Whether whoever asks may empty a kind's bin: theirs only who starts at the top of its tree. */
const mayEmpty = ({ person }: ContentAsked, kind: BinKind): boolean =>
  !person ||
  (hasSection(person, kind === 'media' ? 'media' : 'pages') &&
    person.startNodes[kind === 'media' ? 'media' : 'document'].root)

function needBin(asked: ContentAsked, kinds: readonly BinKind[]): void {
  const refused = kinds.find((kind) => !mayEmpty(asked, kind))
  if (!refused) return
  const other = kinds.find((kind) => mayEmpty(asked, kind))
  throw new CommandRefusal(
    'refused',
    `You may not delete ${refused === 'media' ? 'media' : 'pages'} for good.`,
    other && `--${other} deletes ${other === 'media' ? 'media' : 'pages'} alone.`,
  )
}

/** The pages chosen go as one, checked or deleted together (story 816). */
async function deletePages(
  asked: ContentAsked,
  site: CommandSite,
  items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>>,
  dryRun: boolean,
  done?: BinPlan,
): Promise<void> {
  const keys = items.flatMap(({ key, kind }) => (kind === 'content' ? [normaliseUuid(key)] : []))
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
    needBin(asked, input.kinds)
    const { db, by } = site
    const state = await currentSchemaState(db)
    const cutoff =
      input.olderThan === undefined ? undefined : Date.now() - input.olderThan * 86_400_000
    const plan: BinPlan = { items: [], kept: 0, hidden: 0 }
    for (const kind of input.kinds) {
      const repo = new DocumentRepository(db, {
        kind: kind === 'media' ? 'media' : 'document',
        nodeState: { version: state.version, revision: state.revision },
        nodeId: by,
      })
      const roots = await repo.trashedRoots()
      const dates = await repo.trashedDates(roots.map((node) => node.id))
      const open = await reachOf(db, asked.person).among(roots)
      for (const node of roots) {
        if (!open.has(node.id)) {
          plan.hidden += 1
          continue
        }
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

const restored = async (db: CommandSite['db'], key: string) =>
  (await new NodeRepository(db).byKey(key))?.trashed === false

/**
 * The items planned, deleted for good through the operations: each is recorded and announced as a
 * delete from the back office's bin is, and a media item's files go with it. One gone already, or
 * restored since, is passed over; one refused tells what was deleted before it.
 */
export const emptyBin = (
  asked: ContentAsked,
  input: { items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>> },
): Promise<BinEmptied> =>
  asked.withSite(async (site) => {
    needBin(asked, [...new Set(input.items.map(({ kind }) => kind))])
    const there = await new NodeRepository(site.db).byKeys(input.items.map(({ key }) => key))
    const names = new Map(
      there.filter((node) => node.trashed).map((node) => [node.key, node.text ?? node.key]),
    )
    const items = input.items.filter(({ key }) => names.has(normaliseUuid(key)))
    await deletePages(asked, site, items, false)
    const deleted = items.filter(({ kind }) => kind === 'content').map(({ key }) => key)
    const chosen = items.filter(({ kind }) => kind === 'media')
    const media = chosen.length > 0 ? await site.media() : undefined
    for (const { key } of chosen) {
      const gone = await media?.delete(asked.actor(), key, { fromBin: true })
      if (gone && !gone.ok && (await restored(site.db, key))) continue
      if (gone && !gone.ok && gone.kind !== 'notFound')
        throw new CommandRefusal(
          kindOf(gone.kind),
          `${names.get(normaliseUuid(key))} was not deleted: ${gone.reason}`,
          undefined,
          { done: { deleted } satisfies BinEmptied },
        )
      deleted.push(key)
    }
    return { deleted }
  })
