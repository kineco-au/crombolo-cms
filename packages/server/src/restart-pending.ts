/**
 * Code installed but not yet running (story 241). Installing a bundle, or the
 * code a bundle carries, changes the site's files; the server only loads code
 * at boot, so the change is live after `crombolo restart`. Each install adds a
 * reason here, and a server that boots clears it, since it now runs that code.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const FILE = join('.crombolo', 'restart-pending.json')

export interface RestartPending {
  /** When the first change waiting for a restart was made. */
  since: string
  /** What is waiting, one line each, in the order it was installed. */
  reasons: string[]
}

/** What is waiting for a restart on this site, or undefined when nothing is. */
export function restartPending(siteDir: string): RestartPending | undefined {
  const file = join(siteDir, FILE)
  if (!existsSync(file)) return undefined
  try {
    const read = JSON.parse(readFileSync(file, 'utf8')) as Partial<RestartPending>
    return {
      since: typeof read.since === 'string' ? read.since : new Date(0).toISOString(),
      reasons: Array.isArray(read.reasons)
        ? read.reasons.filter((r): r is string => typeof r === 'string')
        : [],
    }
  } catch {
    return undefined
  }
}

/** What is waiting, as a person is told of it. */
export const restartPendingSays = ({ since, reasons }: RestartPending): string =>
  `Code installed since ${new Date(since).toLocaleString('en-GB')} runs once the site restarts: ${reasons.join('; ')}.`

/** Records that installed code waits for a restart. */
export function markRestartPending(siteDir: string, reason: string): RestartPending {
  const now = restartPending(siteDir)
  const next: RestartPending = {
    since: now?.since ?? new Date().toISOString(),
    reasons: [...(now?.reasons ?? []), reason],
  }
  const file = join(siteDir, FILE)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
  return next
}

/** Of what waits now, what came after `read`, which a server saw before it read the site's code. */
export function pendingSince(
  now: RestartPending | undefined,
  read: RestartPending | undefined,
): string[] {
  const known = read?.reasons ?? []
  const reasons = now?.reasons ?? []
  return known.every((reason, i) => reasons[i] === reason) ? reasons.slice(known.length) : reasons
}

/** A server that booted runs the site's code as it was when it had read `read`. */
export function clearRestartPending(siteDir: string, read?: RestartPending): void {
  const reasons = pendingSince(restartPending(siteDir), read)
  rmSync(join(siteDir, FILE), { force: true })
  for (const reason of reasons) markRestartPending(siteDir, reason)
}
