/** Who is at a piece of work kept in a file, so that one starting knows what a server that stopped left (story 952). */
import { hostname } from 'node:os'

/** How long whoever marked a piece of work on another machine is taken to be at it still. */
export const AT_WORK_ELSEWHERE_MS = 2 * 60_000

export interface WorkMark {
  host: string
  pid: number
  /** When this process began: another given its number since isn't it. */
  since: number
  at: number
}

const since = Math.round(Date.now() - process.uptime() * 1000)

export const workMark = (): WorkMark => ({
  host: hostname(),
  pid: process.pid,
  since,
  at: Date.now(),
})

export const isThisProcess = (mark: WorkMark): boolean =>
  mark.host === hostname() && mark.pid === process.pid && mark.since === since

const HOUR = 60 * 60_000

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Whether whoever made the mark may still be at it. One on another machine can't be asked, so it
 * is taken to be for `elsewhereMs`; so is one here whose number another process may have by now.
 */
export function stillAtWork(mark: WorkMark, elsewhereMs = HOUR, now = Date.now()): boolean {
  if (mark.host !== hostname()) return now - mark.at < elsewhereMs
  if (mark.pid === process.pid) return mark.since === since
  return runs(mark.pid) && now - mark.at < Math.max(elsewhereMs, 24 * HOUR)
}
