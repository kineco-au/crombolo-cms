/** `recycle-bin empty`: what it would delete, for a person to be asked about, then the deleting. */
import { hasSection } from '@crombolo/api-management/domain'
import { deletableInBin, mayInLibrary } from '@crombolo/content'
import { normaliseUuid, ROOT_ACCESS } from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  DocumentRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { opensInBin } from '../openable.ts'
import { BIN_ITEMS, BIN_KINDS, BIN_SECTION, type BinKind, binTold, type Opens } from '../undo.ts'
import type { CommandSite, ContentAsked } from './asked.ts'
import { kindOf } from './pages.ts'

export type { BinKind }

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
  /** How many files went that were kept from media deleted before. */
  files?: number
}

export interface BinPlan {
  items: BinItem[]
  /** How many were trashed too recently, or at an unknown time. */
  kept: number
  /** How many whoever asks may not open, or not delete with all below them, which stay. */
  hidden: number
  /** The kinds whose bin stays, as whoever asks for every kind may not empty it. */
  left?: BinKind[]
  /** How many files are kept of media deleted before, where they are asked to go too. */
  files?: number
}

/** Whether whoever asks may empty a kind's bin: theirs only who starts at the top of its tree. */
const mayEmpty = ({ person }: ContentAsked, kind: BinKind): boolean =>
  !person ||
  (hasSection(person, kind === 'content' ? 'pages' : BIN_SECTION[kind]) &&
    (kind !== 'library' || mayInLibrary(person, 'emptyBin')) &&
    (person.startNodes[BIN_ITEMS[kind]] ?? ROOT_ACCESS).root)

/** Of some in the bin, those whoever asks may open; undefined for the command line itself. */
const opensOf = ({ person }: ContentAsked, db: Db): Opens | undefined =>
  person && ((nodes) => opensInBin(db, person, nodes))

const NAMED = { content: 'pages', media: 'media', library: 'Library items' } as const

function needBin(asked: ContentAsked, kinds: readonly BinKind[]): void {
  const refused = kinds.find((kind) => !mayEmpty(asked, kind))
  if (!refused) return
  const other = kinds.find((kind) => mayEmpty(asked, kind))
  throw new CommandRefusal(
    'refused',
    `You may not delete ${NAMED[refused]} for good.`,
    other && `--${other} deletes ${NAMED[other]} alone.`,
  )
}

/** Of what they may open, what whoever asks may delete, with all that is below it. */
async function deletableOf(
  asked: ContentAsked,
  db: Db,
  open: ReadonlySet<number>,
  binned: readonly NodeRow[],
): Promise<ReadonlySet<number>> {
  const theirs = binned.filter(({ id }) => open.has(id))
  return new Set((await deletableInBin(db, asked.actor(), theirs)).map(({ id }) => id))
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

/** The Library's items and folders chosen go as one, checked or deleted together (story 944). */
async function deleteLibrary(
  asked: ContentAsked,
  site: CommandSite,
  items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>>,
  dryRun: boolean,
  done?: BinEmptied,
): Promise<string[]> {
  const keys = items.flatMap(({ key, kind }) => (kind === 'library' ? [key] : []))
  if (keys.length === 0) return []
  const operations = await site.library()
  const deleted = await operations.deleteFromBin(asked.libraryActor(), keys, { dryRun })
  if (!deleted.ok)
    throw new CommandRefusal(kindOf(deleted.kind), deleted.reason, undefined, done ? { done } : {})
  const went = new Set(deleted.keys)
  return keys.filter((key) => went.has(normaliseUuid(key)))
}

/** What would go, `olderThan` days in the bin or more; refused where its pages may not be deleted. */
export const planEmptyBin = (
  asked: ContentAsked,
  input: { kinds: readonly BinKind[]; olderThan?: number; permanently?: boolean },
): Promise<BinPlan> =>
  asked.withSite(async (site) => {
    // Asked for every kind, the Library's stays where it isn't theirs to empty, and is said to.
    const left: BinKind[] =
      input.kinds.length === BIN_KINDS.length && !mayEmpty(asked, 'library') ? ['library'] : []
    const kinds = input.kinds.filter((kind) => !left.includes(kind))
    needBin(asked, kinds)
    const { db, by } = site
    const opens = opensOf(asked, db)
    const state = await currentSchemaState(db)
    const cutoff =
      input.olderThan === undefined ? undefined : Date.now() - input.olderThan * 86_400_000
    const plan: BinPlan = {
      items: [],
      kept: 0,
      hidden: 0,
      ...(left.length > 0 ? { left } : {}),
    }
    const tooRecent = (at: Date | undefined) =>
      cutoff !== undefined && (!at || at.getTime() > cutoff)
    for (const kind of kinds) {
      if (kind === 'library') {
        const told = await binTold(db, { kinds: [kind], opens })
        plan.hidden += told.hidden
        for (const { key, name, trashedAt } of told.items)
          if (tooRecent(trashedAt ? new Date(trashedAt) : undefined)) plan.kept += 1
          else plan.items.push({ key, name, kind, trashedAt })
        await deleteLibrary(asked, site, plan.items, true)
        continue
      }
      const repo = new DocumentRepository(db, {
        kind: kind === 'media' ? 'media' : 'document',
        nodeState: { version: state.version, revision: state.revision },
        nodeId: by,
      })
      const roots = await repo.trashedRoots()
      const dates = await repo.trashedDates(roots.map((node) => node.id))
      const open = opens ? await deletableOf(asked, db, await opens(roots), roots) : undefined
      for (const node of roots) {
        if (open && !open.has(node.id)) {
          plan.hidden += 1
          continue
        }
        const trashedAt = dates.get(node.id)
        if (tooRecent(trashedAt)) {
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
    if (clearsKept(input)) plan.files = await (await site.media()).filesKept()
    return plan
  })

/** Nothing is left of deleted media: not that of what was deleted before either, unless by date. */
const clearsKept = (input: { permanently?: boolean; olderThan?: number }) =>
  input.permanently === true && input.olderThan === undefined

/**
 * The items planned, deleted for good through the operations: each is recorded and announced as a
 * delete from the back office's bin is, and a media item's files go with it. One gone already,
 * restored since, or not theirs to open is passed over; one refused tells what was deleted before it.
 */
export const emptyBin = (
  asked: ContentAsked,
  input: {
    items: ReadonlyArray<Pick<BinItem, 'key' | 'kind'>>
    /** Media goes with its files at once, so that no undo brings it back (story 943). */
    permanently?: boolean
    olderThan?: number
  },
): Promise<BinEmptied> =>
  asked.withSite(async (site) => {
    needBin(asked, [
      ...new Set([
        ...input.items.map(({ kind }) => kind),
        ...(input.permanently ? (['media'] as const) : []),
      ]),
    ])
    const binned = (
      await new NodeRepository(site.db).byKeys(input.items.map(({ key }) => key))
    ).filter((node) => node.trashed)
    const opens = await opensOf(asked, site.db)?.(binned)
    const open = opens && (await deletableOf(asked, site.db, opens, binned))
    const there = new Set(
      binned.filter((node) => !open || open.has(node.id)).map((node) => node.key),
    )
    const items = input.items.filter(({ key }) => there.has(normaliseUuid(key)))
    await deletePages(asked, site, items, false)
    const deleted = items.filter(({ kind }) => kind === 'content').map(({ key }) => key)
    const refused = (gone: { kind: string; reason: string }) =>
      new CommandRefusal(kindOf(gone.kind), gone.reason, undefined, {
        done: { deleted } satisfies BinEmptied,
      })
    const chosen = items.flatMap(({ key, kind }) => (kind === 'media' ? [key] : []))
    const permanently = input.permanently === true
    if (chosen.length > 0) {
      const media = await site.media()
      const gone = await media.deleteFromBin(asked.actor(), chosen, { permanently })
      const went = new Set('deleted' in gone ? gone.deleted : [])
      if (!gone.ok) {
        deleted.push(...chosen.filter((key) => went.has(normaliseUuid(key))))
        throw refused(gone)
      }
      deleted.push(...chosen.filter((key) => went.has(normaliseUuid(key))))
    }
    deleted.push(...(await deleteLibrary(asked, site, items, false, { deleted })))
    if (!clearsKept(input)) return { deleted }
    const files = await (await site.media()).deleteFilesKept(asked.actor())
    if (!files.ok) throw refused(files)
    return { deleted, files: files.files }
  })
