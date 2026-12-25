/**
 * The jobs a site's host carries out (story 824): one under way for each extension, kept by the
 * database, and claimed by one server at a time. Every change is held to the claim it was made
 * under and to the job still being under way, so a server that lost either changes nothing.
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export type ExtensionJobKind = 'install' | 'upgrade' | 'remove'

/**
 * Under way: `asking`, not accepted yet; `working`, accepted; `ready`, the host is done and
 * what arrived is checked; `finishing`, granted or being taken out; `restarting`. The rest are ends.
 */
export type ExtensionJobState =
  | 'asking'
  | 'working'
  | 'ready'
  | 'finishing'
  | 'restarting'
  | 'done'
  | 'refused'
  | 'failed'
  | 'not-started'
  | 'given-up'

export interface ExtensionJobRow {
  key: string
  kind: ExtensionJobKind
  extensionId: string
  packageName: string
  title: string
  version: string
  fromVersion: string | null
  /** What the person agreed to, as whoever started it wrote it. */
  agreed: unknown
  /** What of Crombolo's own part is behind it. */
  carried: unknown
  askedByKey: string | null
  askedByName: string
  askedByEmail: string | null
  askedAt: Date
  state: ExtensionJobState
  /** The host's last line. */
  message: string | null
  reasons: string[]
  answeredAt: Date
  nextAt: Date
  endedAt: Date | null
  endedBy: string | null
}

export type ExtensionJobStart = Pick<
  ExtensionJobRow,
  | 'key'
  | 'kind'
  | 'extensionId'
  | 'packageName'
  | 'title'
  | 'version'
  | 'fromVersion'
  | 'agreed'
  | 'askedByKey'
  | 'askedByName'
  | 'askedByEmail'
  | 'askedAt'
>

export type ExtensionJobChange = Partial<
  Pick<ExtensionJobRow, 'state' | 'message' | 'carried' | 'answeredAt' | 'nextAt'>
>

/** How long an ended job is kept, where no later one of its extension replaced it. */
export const EXTENSION_JOB_KEPT_MS = 30 * 24 * 60 * 60_000

const date = (value: unknown): Date => DbDate.fromDb(value as string) ?? new Date(0)

const parsed = (value: string): unknown => {
  try {
    return JSON.parse(value)
  } catch {
    return {}
  }
}

const text = (value: unknown): string | null => (value as string | null) ?? null

const rowOf = (row: Record<string, unknown>): ExtensionJobRow => {
  const reasons = parsed(String(row.reasons))
  return {
    key: String(row.job_key),
    kind: row.kind as ExtensionJobKind,
    extensionId: String(row.extension_id),
    packageName: String(row.package_name),
    title: String(row.title),
    version: String(row.version),
    fromVersion: text(row.from_version),
    agreed: parsed(String(row.agreed)),
    carried: parsed(String(row.carried)),
    askedByKey: text(row.asked_by_key),
    askedByName: String(row.asked_by_name),
    askedByEmail: text(row.asked_by_email),
    askedAt: date(row.asked_at),
    state: row.state as ExtensionJobState,
    message: text(row.message),
    reasons: Array.isArray(reasons) ? reasons.map(String) : [],
    answeredAt: date(row.answered_at),
    nextAt: date(row.next_at),
    endedAt: row.ended_at ? date(row.ended_at) : null,
    endedBy: text(row.ended_by),
  }
}

export class ExtensionJobRepository {
  constructor(private readonly db: Db) {}

  /**
   * Starts a job in place of the extension's last one; false while one of it is under way.
   * Jobs past their time go too.
   */
  async start(job: ExtensionJobStart): Promise<boolean> {
    const at = DbDate.toDb(job.askedAt)
    const old = DbDate.toDb(new Date(job.askedAt.getTime() - EXTENSION_JOB_KEPT_MS))
    return this.db.transaction(async (tx) => {
      const made = await tx.q
        .insertInto('extension_job')
        .values({
          job_key: job.key,
          kind: job.kind,
          extension_id: job.extensionId,
          package_name: job.packageName,
          title: job.title.slice(0, 255),
          version: job.version,
          from_version: job.fromVersion,
          open_id: job.extensionId,
          open_name: job.packageName,
          agreed: JSON.stringify(job.agreed),
          carried: '{}',
          asked_by_key: job.askedByKey,
          asked_by_name: job.askedByName.slice(0, 255),
          asked_by_email: job.askedByEmail?.slice(0, 255) ?? null,
          asked_at: at,
          state: 'asking',
          reasons: '[]',
          answered_at: at,
          next_at: at,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning('id')
        .executeTakeFirst()
      if (!made) return false
      await tx.q
        .deleteFrom('extension_job')
        .where('ended_at', 'is not', null)
        .where((eb) =>
          eb.or([
            eb('extension_id', '=', job.extensionId),
            eb('package_name', '=', job.packageName),
            eb('ended_at', '<', old),
          ]),
        )
        .execute()
      return true
    })
  }

  /** Every job kept, oldest first. */
  async all(): Promise<ExtensionJobRow[]> {
    const rows = await this.db.q.selectFrom('extension_job').selectAll().orderBy('id').execute()
    return rows.map(rowOf)
  }

  async byKey(key: string): Promise<ExtensionJobRow | undefined> {
    const row = await this.db.q
      .selectFrom('extension_job')
      .selectAll()
      .where('job_key', '=', key)
      .executeTakeFirst()
    return row ? rowOf(row) : undefined
  }

  /** The one under way for an extension, by its id or its package's name. */
  async underWay(name: string): Promise<ExtensionJobRow | undefined> {
    const row = await this.db.q
      .selectFrom('extension_job')
      .selectAll()
      .where((eb) => eb.or([eb('open_id', '=', name), eb('open_name', '=', name)]))
      .executeTakeFirst()
    return row ? rowOf(row) : undefined
  }

  /** Takes a job that is due and nobody holds, until `until`; false when it could not. */
  async claim(key: string, claim: string, now: Date, until: Date): Promise<boolean> {
    const at = DbDate.toDb(now)
    const taken = await this.db.q
      .updateTable('extension_job')
      .set({ claim, claimed_until: DbDate.toDb(until) })
      .where('job_key', '=', key)
      .where('ended_at', 'is', null)
      .where('next_at', '<=', at)
      .where((eb) => eb.or([eb('claimed_until', 'is', null), eb('claimed_until', '<', at)]))
      .executeTakeFirst()
    return Number(taken.numUpdatedRows) > 0
  }

  /** Holds a claim longer; false once it is another's. */
  async renew(key: string, claim: string, until: Date): Promise<boolean> {
    const held = await this.db.q
      .updateTable('extension_job')
      .set({ claimed_until: DbDate.toDb(until) })
      .where('job_key', '=', key)
      .where('claim', '=', claim)
      .where('ended_at', 'is', null)
      .executeTakeFirst()
    return Number(held.numUpdatedRows) > 0
  }

  async release(key: string, claim: string): Promise<void> {
    await this.db.q
      .updateTable('extension_job')
      .set({ claim: null, claimed_until: null })
      .where('job_key', '=', key)
      .where('claim', '=', claim)
      .execute()
  }

  /** Changes a job under way, by whoever holds it; false when it ended or the claim was lost. */
  async change(key: string, claim: string, change: ExtensionJobChange): Promise<boolean> {
    const done = await this.db.q
      .updateTable('extension_job')
      .set({
        // Always something to set, so a guard alone is a statement too.
        claim,
        ...(change.state ? { state: change.state } : {}),
        ...(change.message !== undefined ? { message: change.message } : {}),
        ...(change.carried !== undefined ? { carried: JSON.stringify(change.carried) } : {}),
        ...(change.answeredAt ? { answered_at: DbDate.toDb(change.answeredAt) } : {}),
        ...(change.nextAt ? { next_at: DbDate.toDb(change.nextAt) } : {}),
      })
      .where('job_key', '=', key)
      .where('claim', '=', claim)
      .where('ended_at', 'is', null)
      .executeTakeFirst()
    return Number(done.numUpdatedRows) > 0
  }

  /**
   * Ends a job: by whoever holds it, or with `from`, by anyone while it is in one of those
   * states. False when it had ended, or was not theirs to end.
   */
  async end(
    key: string,
    held: { claim: string } | { from: readonly ExtensionJobState[] },
    end: {
      state: ExtensionJobState
      at: Date
      by?: string | null
      reasons?: readonly string[]
      message?: string | null
      /** What was agreed without what must not outlast the job, such as a setting kept secret. */
      agreed: unknown
      carried?: unknown
    },
  ): Promise<boolean> {
    const ended = await this.db.q
      .updateTable('extension_job')
      .set({
        state: end.state,
        ended_at: DbDate.toDb(end.at),
        ended_by: end.by?.slice(0, 255) ?? null,
        reasons: JSON.stringify(end.reasons ?? []),
        ...(end.message !== undefined ? { message: end.message } : {}),
        agreed: JSON.stringify(end.agreed),
        ...(end.carried !== undefined ? { carried: JSON.stringify(end.carried) } : {}),
        open_id: null,
        open_name: null,
        claim: null,
        claimed_until: null,
      })
      .where('job_key', '=', key)
      .where('ended_at', 'is', null)
      .where((eb) =>
        'claim' in held ? eb('claim', '=', held.claim) : eb('state', 'in', [...held.from]),
      )
      .executeTakeFirst()
    return Number(ended.numUpdatedRows) > 0
  }

  /** Forgets how an extension's last job ended, once that no longer matters. */
  async forgetEnded(extensionId: string): Promise<void> {
    await this.db.q
      .deleteFrom('extension_job')
      .where('extension_id', '=', extensionId)
      .where('ended_at', 'is not', null)
      .execute()
  }
}
