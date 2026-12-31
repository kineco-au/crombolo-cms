/**
 * The public files of a publish or an undo, copied from the media store beside where they go before
 * its transaction begins (story 1221), so that however large they are nothing waits for them and
 * one that can't be copied refuses it while nothing has changed. docs/workspaces.md, "Public files".
 */
import { existsSync, linkSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isPublicFileKey, readPublicLine } from '@crombolo/core'
import { whileNothingIsSent } from './change-requests.ts'
import { FileMergeRefused } from './file-merge-refused.ts'
import { logger } from './logging.ts'
import {
  hashAhead,
  moveHash,
  type PublicBytesFor,
  PublicBytesLost,
  publicLineAt,
} from './public-bytes.ts'

const FOLDER = '.publishing-'
/** One nothing was written in for this long was left by a server that stopped. */
const LEFT_MS = 60 * 60_000

export interface ReadyPublicFiles {
  /** Puts the bytes this key is to have at `target`; false where they were not made ready. */
  putAt(key: string, line: string, target: string): boolean
  /** Whether what a file said before is kept, so that undoing it can put it back. */
  keeps(line: string): boolean
}

/** A hidden folder in `public/` to write in, taken away after `work`. */
export async function besidePublic<T>(
  dir: string,
  work: (folder: string) => Promise<T>,
): Promise<T> {
  const folder = join(dir, `${FOLDER}${crypto.randomUUID()}`)
  const made = !existsSync(dir)
  try {
    return await work(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
    if (made && existsSync(dir) && readdirSync(dir).length === 0) rmSync(dir, { recursive: true })
  }
}

export interface PublicWrite {
  key: string
  line: string | null
}

const refused = (key: string, error: unknown): FileMergeRefused => {
  if (error instanceof PublicBytesLost)
    return new FileMergeRefused(
      `The bytes of ${key} can’t be found on this site, so nothing was changed. Put the file in the workspace again.`,
    )
  const full = ['ENOSPC', 'EDQUOT'].includes((error as { code?: string })?.code ?? '')
  return new FileMergeRefused(
    full
      ? `There is no room for ${key} on the site’s server, so nothing was changed.`
      : `${key} can’t be written on the site’s server, so nothing was changed.`,
  )
}

/** Runs `work` with every public file it writes ready, and with what they replace kept. */
export async function withPublicReady<T>(
  dir: string,
  bytes: PublicBytesFor,
  writes: readonly PublicWrite[],
  work: (ready: ReadyPublicFiles) => Promise<T>,
): Promise<T> {
  const files = writes.filter(({ key }) => isPublicFileKey(key))
  const at = new Map<string, string>()
  const kept = new Set<string>()
  const ready: ReadyPublicFiles = {
    putAt(key, line, target) {
      const from = at.get(`${key}\n${line}`)
      if (!from || !existsSync(from)) return false
      // Left where it is too, for a transaction that has to be tried again.
      try {
        linkSync(from, target)
      } catch (error) {
        if ((error as { code?: string }).code === 'EEXIST') throw error
        renameSync(from, target)
      }
      moveHash(from, target)
      return true
    },
    keeps: (line) => kept.has(line),
  }
  if (files.length === 0) return work(ready)
  return besidePublic(dir, async (folder) => {
    await whileNothingIsSent(async () => {
      const store = await bytes()
      for (const [n, { key, line }] of files.entries()) {
        const there = join(dir, ...key.slice(key.indexOf('/') + 1).split('/'))
        try {
          await hashAhead([there])
          const now = publicLineAt(there)
          if (now !== null) {
            await store.keep(there)
            kept.add(now)
          }
          const wanted = line === null || line === now ? undefined : readPublicLine(line)
          if (!wanted || at.has(`${key}\n${line}`)) continue
          const target = join(folder, String(n))
          await store.place(wanted, target)
          at.set(`${key}\n${line}`, target)
        } catch (error) {
          logger('publish').error('{file} could not be made ready: {error}', {
            file: key,
            error: String(error),
          })
          throw refused(key, error)
        }
      }
    })
    return work(ready)
  })
}

/** Takes away what a server that stopped had made ready. */
export function sweepPublicReady(dir: string | undefined, now = Date.now()): void {
  if (!dir || !existsSync(dir)) return
  for (const { name } of readdirSync(dir, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory() && entry.name.startsWith(FOLDER),
  )) {
    const folder = join(dir, name)
    try {
      const written = [folder, ...readdirSync(folder).map((file) => join(folder, file))].map(
        (path) => statSync(path).mtimeMs,
      )
      if (now - Math.max(...written) > LEFT_MS) rmSync(folder, { recursive: true, force: true })
    } catch {
      // Its own publish has just taken it away.
    }
  }
}
