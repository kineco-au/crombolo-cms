/**
 * The files of media deleted for good (story 943): out of reach at once, kept for as long as the
 * site says, and gone after that. docs/changes.md, "The files of deleted media".
 */
import { mediaFiles, ObjectTypes } from '@crombolo/core'
import {
  allFilesKept,
  asServer,
  assertLocksStand,
  ChangeRepository,
  type Db,
  type FileKept,
  filesKept,
  filesNotNeeded,
  forgetFiles,
  keepFiles,
  keptNoMore,
  Locks,
  type RemovedWith,
  readKeyValue,
  writeKeyValue,
} from '@crombolo/data'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'

const DAY = 86_400_000
/** How many files are dealt with at a time, under the lock every media write takes. */
const BATCH = 200
/** How many of those the store moves at once, so a batch in a bucket takes a second or two. */
const AT_ONCE = 10

/**
 * Does this for each, `AT_ONCE` together, as long as the lock it is done under stands. One that
 * fails stops the rest, once those begun have ended.
 */
async function each<T>(all: readonly T[], work: (one: T) => Promise<unknown>): Promise<void> {
  for (let n = 0; n < all.length; n += AT_ONCE) {
    await assertLocksStand()
    for (const done of await Promise.allSettled(all.slice(n, n + AT_ONCE).map(work)))
      if (done.status === 'rejected') throw done.reason
  }
}

export type DeletedMedia = ReturnType<typeof deletedMedia>

/** The site's media files, with those of deleted media kept for `days`. */
export function deletedMedia(db: Db, files: MediaFileStore, days: number) {
  const locked = <T>(work: () => Promise<T>) =>
    asServer(() => db.locks.withLock(Locks.MediaTree, work))
  const batches = (srcs: readonly string[]) => {
    const all = [...new Set(srcs)]
    return Array.from({ length: Math.ceil(all.length / BATCH) }, (_, n) =>
      all.slice(n * BATCH, (n + 1) * BATCH),
    )
  }
  /** Takes away those of these files that nothing names any more. */
  const hold = async (srcs: readonly string[], now = Date.now()): Promise<void> => {
    for (const some of batches(srcs))
      await locked(async () => {
        const going = await filesNotNeeded(db, some)
        const kept = await filesKept(db, going)
        if (days <= 0) await each(going, (src) => files.remove(src))
        else {
          const until = new Date(now + days * DAY).toISOString()
          const keeping = going.map((src) => ({
            src,
            place: kept.get(src)?.place ?? crypto.randomUUID(),
            until,
          }))
          // Said first, so a server that stops here leaves nothing that is kept for ever.
          await keepFiles(db, keeping)
          const missing: string[] = []
          await each(keeping, async ({ src, place }) => {
            if (!(await files.keep(src, place)) && !(await files.holdsKept(src, place)))
              missing.push(src)
          })
          await keptNoMore(db, missing)
        }
        await forgetFiles(db, going)
      })
  }

  /** Those nothing names go from where they are served; each keeps the time it had. */
  const putAway = async (srcs: Iterable<string>): Promise<void> => {
    for (const some of batches([...srcs]))
      await locked(async () => {
        const kept = await filesKept(db, some)
        const going = new Set(await filesNotNeeded(db, some))
        await each([...kept.values()], async ({ src, place }) => {
          if (going.has(src)) await files.keep(src, place)
        })
        await keepFiles(
          db,
          [...kept.values()].map(({ back: _, ...file }) => file),
        )
      })
  }

  return {
    putAway,
    remove: (src: string) => files.remove(src),
    whole: files.whole.bind(files) as MediaFileStore['whole'],
    hold,

    /** Whether the site has a file, where it is served from or kept. */
    async holds(src: string): Promise<boolean> {
      if (await files.holds(src)) return true
      const kept = (await filesKept(db, [src])).get(src)
      return kept !== undefined && files.holdsKept(src, kept.place)
    },

    /**
     * Puts these files where they are served from again, those that are kept. Each is still kept
     * for its time, as the workspace they may come back in can be dropped. `on`: the transaction
     * this is asked in.
     */
    async bringBack(srcs: Iterable<string>, on: Db = db): Promise<void> {
      const kept = [...(await filesKept(on, srcs)).values()]
      // Said first: one an undo then has no use for is taken away again.
      await keepFiles(
        on,
        kept.filter((file) => !file.back).map((file) => ({ ...file, back: true })),
      )
      for (const file of kept) await files.bringBack(file.src, file.place)
    },

    /** Deletes those whose time is up; `now` null: all of them. Answers how many. */
    async clear(now: Date | null = new Date()): Promise<number> {
      const over = (file: FileKept) => now === null || new Date(file.until) <= now
      let cleared = 0
      for (const some of batches((await allFilesKept(db)).filter(over).map(({ src }) => src)))
        await locked(async () => {
          // Asked again under the lock: one deleted again since has a time of its own.
          const going = [...(await filesKept(db, some)).values()].filter(over)
          await each(going, ({ src, place }) => files.removeKept(src, place))
          await keptNoMore(
            db,
            going.map(({ src }) => src),
          )
          cleared += going.length
        })
      return cleared
    },

    kept: async (): Promise<number> => (await allFilesKept(db)).length,

    /**
     * Takes away what an undo that was not finished put back, and once for each site the files that
     * publishes before 0.117.0 left behind.
     */
    async settle(): Promise<void> {
      const back = (await allFilesKept(db)).flatMap(({ src, back }) => (back ? [src] : []))
      if (back.length > 0) await putAway(back)
      if (await readKeyValue(db, LEFT_BEHIND)) return
      const left = await leftByPublishes(db)
      const there: string[] = []
      for (const src of left) if (await files.holds(src)) there.push(src)
      await hold(there)
      await writeKeyValue(db, LEFT_BEHIND, new Date().toISOString())
      if (there.length > 0)
        logger('media').info('The files of {count} deleted media items are kept for {days} days', {
          count: there.length,
          days,
        })
    },
  }
}

const LEFT_BEHIND = 'Crombolo.MediaFilesLeftByPublishes'

/** The files of the media that changes deleted, whatever has become of them. */
async function leftByPublishes(db: Db): Promise<Set<string>> {
  const types = new Set(
    (
      await db.q
        .selectFrom('node')
        .select('unique_id')
        .where('node_object_type', '=', ObjectTypes.MediaType)
        .execute()
    ).map((row) => String(row.unique_id).toLowerCase()),
  )
  const runs = await db.q
    .selectFrom('content_transfer_change')
    .select('run_id')
    .distinct()
    .where('kind', '=', 'media')
    .where('action', '=', 'recycle')
    .execute()
  const changes = new ChangeRepository(db)
  const out = new Set<string>()
  for (const { run_id } of runs)
    for (const item of await changes.itemsOf(String(run_id), { pages: true })) {
      if (!item.path.startsWith('pages/') || !item.before) continue
      const was = JSON.parse(item.before) as Partial<RemovedWith> | null
      if (!was?.values || !types.has(String(was.contentTypeKey).toLowerCase())) continue
      for (const { src } of mediaFiles(was.values)) out.add(src)
    }
  return out
}
