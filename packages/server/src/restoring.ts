/**
 * What keeps servers and other restores off a site for all of the time a backup is put back on it
 * (stories 952, 1136 and 1144). docs/operations.md, "Backing up and restoring".
 */
import { readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { type Db, fileHeld, holdFile, holdPostgres, restoreHolder } from '@crombolo/data'
import { writeFileAtomic } from './atomic-write.ts'
import type { CromboloConfig } from './config.ts'
import { setting } from './settings.ts'
import { stillAtWork, type WorkMark, workMark } from './work-mark.ts'

type Site = Pick<CromboloConfig, 'backupsDir' | 'dialect' | 'sqliteFile'>

/** Beside the backups while one is put back. */
const NOTE = '.restoring.json'
/** How long a restore waits for a server that is starting. */
const STARTING_MS = 15_000

export interface RestoreUnderWay {
  backup: string
  /** The backup taken of the site as it was; none until it is, and nothing is written before. */
  before?: string
  by?: WorkMark
  /** Whoever made it holds a lock while at work, so one that nobody holds was stopped. */
  locks?: true
}

const onFile = ({ dialect, sqliteFile }: Site) => dialect === 'sqlite' && sqliteFile !== ':memory:'
/** On SQLite one beside the database too, as that is what servers of another folder share. */
const notesOf = (site: Site) => [
  join(site.backupsDir, NOTE),
  ...(onFile(site) ? [`${site.sqliteFile}-restoring`] : []),
]
const lockOf = (site: Site) => `${site.sqliteFile}-restoring-lock`
const urlOf = ({ dialect }: Site) =>
  dialect === 'postgres' ? (setting('CROMBOLO_POSTGRES_URL') ?? setting('DATABASE_URL')) : undefined

function noted(site: Site): RestoreUnderWay | undefined {
  for (const file of notesOf(site))
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {}
  return undefined
}

/** A restore that began and hasn't ended: the site may be part one and part the other. */
export function restoreCutShort(site: Site): RestoreUnderWay | undefined {
  const note = noted(site)
  return note && (note.before || (note.by && stillAtWork(note.by))) ? note : undefined
}

const began = (backup: string, at: Date | number) =>
  `Restoring ${backup} began at ${new Date(at).toISOString()}`

/** What to do about one, for whoever starts the site or asks after its health. */
export function restoreCutShortSaid({ backup, before, by }: RestoreUnderWay): string {
  const again = `\`crombolo restore ${backup}\` again${before ? `, or \`crombolo restore ${before}\` to have the site as it was` : ''}.`
  return by && stillAtWork(by)
    ? `${began(backup, by.at)} and may still be running. The site can start once it is done. If it was stopped, run ${again}`
    : `Restoring ${backup} was cut short, so this site is only partly restored. Run ${again}`
}

/** The restore this site is in, from its note or, wherever it runs, from its database. */
export async function restoreSaid(db: Db, site: Site): Promise<string | undefined> {
  const note = restoreCutShort(site)
  if (note) return restoreCutShortSaid(note)
  const holder = await restoreHolder(db)
  return holder && runningSaid(holder)
}

const runningSaid = ({ backup, at }: { backup: string; at: Date | number }) =>
  `${began(backup, at)} and is still running. The site can start once it is done.`

/** The restore that a note of this site says began, unless it was stopped before it wrote anything. */
export function restoreNoted(site: Site): string | undefined {
  const note = noted(site)
  const at = note?.before || (note && onFile(site) && fileHeld(lockOf(site)))
  return note && at ? restoreCutShortSaid(note) : undefined
}

/** Keeps restores off while a server starts; `refused` says which one is there, or was cut short. */
export async function keepRestoresOff(
  site: Site,
): Promise<{ refused: string } | { release(): Promise<void> }> {
  const note = noted(site)
  const url = urlOf(site)
  const hold = url ? await holdPostgres(url) : { release: async () => {} }
  if ('heldBy' in hold)
    return {
      refused: note
        ? restoreCutShortSaid(note)
        : hold.heldBy
          ? runningSaid(hold.heldBy)
          : 'A backup is being restored on this database. The site can start once that is done.',
    }
  const refused = restoreNoted(site)
  if (refused === undefined) return hold
  await hold.release()
  return { refused }
}

/** Why nothing may open the site's database now, as a restore is at it or was cut short. */
export async function restoreInTheWay(site: Site): Promise<string | undefined> {
  const kept = await keepRestoresOff(site)
  if ('refused' in kept) return kept.refused
  await kept.release()
  return undefined
}

const taken = ({ backup, at }: { backup: string; at: Date | number }) =>
  `${began(backup, at)} and hasn't ended. Nothing was restored. Wait until it is done, then restore again.`

/** Takes the site for a restore of `backup`, and notes that it began; `refused` says who has it. */
export async function beginRestore(site: Site, backup: string) {
  const url = urlOf(site)
  const free = onFile(site) ? holdFile(lockOf(site)) : undefined
  const hold = url
    ? await holdPostgres(url, { backup, waitMs: STARTING_MS })
    : { release: async () => free?.() }
  const note = noted(site)
  if ('heldBy' in hold)
    return {
      refused: hold.heldBy
        ? taken(hold.heldBy)
        : 'A server is starting on this database. Nothing was restored. Wait until it has started, then restore again.',
    }
  if (onFile(site) && !free)
    return {
      refused: note?.by
        ? taken({ backup: note.backup, at: note.by.at })
        : 'Another restore of this site has begun. Nothing was restored. Wait until it is done, then restore again.',
    }
  // One of 0.117 holds no lock, and says only which process it is.
  if (note?.by && !note.locks && note.by.host === hostname() && stillAtWork(note.by)) {
    await hold.release()
    return { refused: taken({ backup: note.backup, at: note.by.at }) }
  }
  const write = (now: RestoreUnderWay) => {
    for (const file of notesOf(site)) writeFileAtomic(file, JSON.stringify(now), 0o600)
  }
  const now: RestoreUnderWay = {
    backup,
    ...(note?.before ? { before: note.before } : {}),
    by: workMark(),
    locks: true,
  }
  try {
    write(now)
  } catch (error) {
    await hold.release()
    throw error
  }
  return {
    /** The one before it that was stopped partway, whose `before` has the site as it was. */
    cutShort: note?.before ? { ...note, before: note.before } : undefined,
    backedUp(before: string) {
      now.before = before
      write(now)
    },
    /** Lets the site go: whole, or `partly` restored where it failed once it had written. */
    async end({ partly }: { partly: boolean }) {
      const { by: _, ...left } = now
      if (partly) write(left)
      else for (const file of notesOf(site)) rmSync(file, { force: true })
      await hold.release()
    },
  }
}
