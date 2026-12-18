/**
 * Story 623: one node serving the back office is what is tested. Two `api` or `all` nodes
 * live together longer than a deploy takes are named in a warning: once in the log, in the
 * Settings health check and in `crombolo status`. Never refused, and `/health` stays 200: a
 * deploy that starts the new node before stopping the old runs two for a while.
 *
 * Each back-office node notes, in `key_value`, when it first saw each other one live; the
 * health check and `crombolo status` read that note against the nodes live now.
 */
import {
  type Db,
  deleteKeyValue,
  type LiveNode,
  liveNodes,
  readKeyValue,
  writeKeyValue,
} from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'

export const BACK_OFFICE_KEY = 'Crombolo.Cluster.BackOffice'

/** Longer than a deploy takes. */
export const BACK_OFFICE_LIMIT_MS = 10 * 60_000

/** A node not seen for this long is not live, so one that crashed stops counting once it ages out. */
export const BACK_OFFICE_LIVE_MS = 60_000

/** Each back-office node live, and since when it has been live beside another. */
export type BackOfficeSeen = Record<string, string>

export interface BackOfficeOverlap {
  nodes: string[]
  /** Since when two of them have been live together. */
  since: string
  minutes: number
}

/** A node serving the back office. A row from before roles were recorded is not counted. */
export const servesBackOffice = (role: string | null): boolean => role === 'api' || role === 'all'

const backOfficeIds = (live: readonly LiveNode[]): string[] =>
  live.filter((node) => servesBackOffice(node.role)).map((node) => node.nodeId)

/**
 * The note to keep, given the nodes live now and the note before: each back-office node
 * live keeps when it was first seen beside another, one new to it is seen now, and with one
 * or none there is nothing to note. Pure.
 */
export function nextSeen(
  live: readonly LiveNode[],
  before: BackOfficeSeen | undefined,
  now: Date,
): BackOfficeSeen | undefined {
  const ids = backOfficeIds(live)
  if (ids.length < 2) return undefined
  return Object.fromEntries(ids.map((id) => [id, before?.[id] ?? now.toISOString()]))
}

/**
 * Whether two or more back-office nodes have been live together past the limit, and which:
 * together since the second of them was first seen, so a node that replaced another within
 * the limit warns nobody. Pure.
 */
export function backOfficeOverlap(
  live: readonly LiveNode[],
  seen: BackOfficeSeen | undefined,
  now: Date,
  limitMs = BACK_OFFICE_LIMIT_MS,
): BackOfficeOverlap | undefined {
  const ids = backOfficeIds(live)
  if (ids.length < 2) return undefined
  const times = ids.map((id) => Date.parse(seen?.[id] ?? now.toISOString())).sort((a, b) => a - b)
  const since = times[1] as number
  const together = now.getTime() - since
  if (together < limitMs) return undefined
  return {
    nodes: ids,
    since: new Date(since).toISOString(),
    minutes: Math.floor(together / 60_000),
  }
}

const listed = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** The words of the health check and `crombolo status`. */
export const overlapWarning = (overlap: Pick<BackOfficeOverlap, 'nodes' | 'minutes'>): string =>
  `Multiple API servers are running: ${listed(overlap.nodes)}, for ${overlap.minutes} minutes. Running multiple API servers at once is not supported. Stop all but one.`

/** The words of the log, said once. */
export const overlapLogLine = (nodes: readonly string[]): string =>
  `Multiple API servers are running: ${listed(nodes)}. Running multiple API servers at once is not supported (docs/operations.md).`

function parse(value: string | undefined): BackOfficeSeen | undefined {
  if (!value) return undefined
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as BackOfficeSeen) : undefined
  } catch {
    return undefined
  }
}

export async function readBackOfficeSeen(db: Db): Promise<BackOfficeSeen | undefined> {
  return parse(await readKeyValue(db, BACK_OFFICE_KEY))
}

/** What the health check and `crombolo status` say: read only. */
export async function readBackOfficeOverlap(
  db: Db,
  now: Date = new Date(),
): Promise<BackOfficeOverlap | undefined> {
  const live = await liveNodes(db, { seenWithinMs: BACK_OFFICE_LIVE_MS })
  return backOfficeOverlap(live, await readBackOfficeSeen(db), now)
}

/** Brings the note up to date with the nodes live now, writing only when it changes. */
export async function observeBackOffice(
  db: Db,
  now: Date = new Date(),
): Promise<BackOfficeOverlap | undefined> {
  const live = await liveNodes(db, { seenWithinMs: BACK_OFFICE_LIVE_MS })
  const before = await readBackOfficeSeen(db)
  const next = nextSeen(live, before, now)
  if (!next) {
    if (before) await deleteKeyValue(db, BACK_OFFICE_KEY)
  } else if (JSON.stringify(next) !== JSON.stringify(before)) {
    await writeKeyValue(db, BACK_OFFICE_KEY, JSON.stringify(next))
  }
  return backOfficeOverlap(live, next, now)
}

export interface BackOfficeWatch {
  /** Looks now; the timer calls this too. */
  check(): Promise<BackOfficeOverlap | undefined>
  start(): void
  stop(): void
}

/**
 * Run on each back-office node of a Postgres site, where roles can be split: it keeps the
 * note, and says so once in the log for each time two have been live together too long.
 */
export function createBackOfficeWatch(options: {
  db: Db
  config: Pick<CromboloConfig, 'role' | 'dialect'>
  intervalMs?: number
  now?: () => Date
  /** Where the warning is said; the log by default. */
  warn?: (line: string) => void
}): BackOfficeWatch {
  const now = options.now ?? (() => new Date())
  const warn = options.warn ?? ((line: string) => logger('cluster').warning(line))
  let said: string | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const watch: BackOfficeWatch = {
    async check() {
      const overlap = await observeBackOffice(options.db, now())
      if (!overlap) said = undefined
      else if (said !== overlap.since) {
        said = overlap.since
        warn(overlapLogLine(overlap.nodes))
      }
      return overlap
    },
    start() {
      if (timer || options.config.dialect !== 'postgres') return
      if (!servesBackOffice(options.config.role)) return
      void watch.check().catch(() => {})
      timer = setInterval(() => void watch.check().catch(() => {}), options.intervalMs ?? 60_000)
      timer.unref()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = undefined
    },
  }
  return watch
}
