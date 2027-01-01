/** What is said of a job from its row, and of what it ends with (story 1257). Pure. */
import type { ChangeJobKind } from '@crombolo/data'

/** How often a server that runs a job says that it is alive. */
export const BEAT_SECONDS = 10
/** One not heard from for this many beats has stopped. */
const MISSED_BEATS = 6
/** One begun by a server before 0.118.0 says nothing between two steps. */
const SILENT_BEFORE_SECONDS = 10 * 60

/** The time after which one that was last heard from before it has stopped. */
export const silentSince = (beatSeconds: number | null, now = Date.now()): Date =>
  new Date(now - (beatSeconds === null ? SILENT_BEFORE_SECONDS : beatSeconds * MISSED_BEATS) * 1000)

export type JobStands =
  /** It has ended, or waits for somebody. */
  | 'as-it-says'
  | 'running'
  /** Its server stopped, after its work was committed or before. */
  | 'happened'
  | 'stopped'

export function jobStands(
  job: {
    state: string
    heartbeatAt: Date
    beatSeconds: number | null
    markedAt?: Date | undefined
  },
  /** `runsHere`: whether this very process has it in hand, however long it was silent. */
  { runsHere, now = Date.now() }: { runsHere: boolean; now?: number },
): JobStands {
  if (job.state !== 'running' && job.state !== 'queued') return 'as-it-says'
  if (runsHere || job.heartbeatAt >= silentSince(job.beatSeconds, now)) return 'running'
  return job.markedAt ? 'happened' : 'stopped'
}

const KEY = '[0-9a-f-]{36}'
const PUBLISH = new RegExp(
  `^(workspaces/publish|(workspaces|releases)/${KEY}/publish|workspaces/${KEY}/(without-approval|send)|approvals/workspaces?/[^/]+/approve)$`,
  'i',
)
const UNDO = new RegExp(`^changes/${KEY}/revert$`, 'i')

/** The kind of job a request may be waited for as, by its path under the environment or the API. */
export function changeJobKind(
  method: string,
  path: string,
  query: URLSearchParams,
): ChangeJobKind | undefined {
  if (method === 'POST')
    return PUBLISH.test(path) ? 'publish' : UNDO.test(path) ? 'undo' : undefined
  if (method !== 'PUT') return undefined
  if (path === 'changes/from-site') return 'stage'
  if (path !== 'changes') return undefined
  return query.get('stage') === 'true' || query.get('check') === 'true' ? 'stage' : 'publish'
}

/** Whether a request asks to be answered before its work is done (RFC 7240). */
export const wantsJob = (request: Request): boolean =>
  (request.headers.get('prefer') ?? '')
    .split(',')
    .some((one) => one.split(';')[0]?.trim().toLowerCase() === 'respond-async')

/**
 * How a job ends with an answer of this status. One whose work was committed is never failed: what
 * went wrong came after it, and its client reads the change instead of the answer.
 */
export function endsAs(
  status: number,
  happened: boolean,
): { state: 'done' | 'refused' | 'failed'; answered: boolean } {
  if (status < 400) return { state: 'done', answered: true }
  if (status !== 500) return { state: 'refused', answered: true }
  return happened ? { state: 'done', answered: false } : { state: 'failed', answered: true }
}
