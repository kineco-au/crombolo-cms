/**
 * The scratch store's rows (story 726): what a wrapped action wrote off the live site, by the
 * tester's visit and the workspace it was in, never in the live tables. A visit whose last
 * request is an hour old is gone, whether or not the sweep has reached it yet.
 */
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'

/**
 * What a row is: a page or a member; an entry (story 743); an order a checkout made (story 738); a developer's own
 * record, `own` (story 733); a preview's post (story 802); and what goes with a visit but is nobody's record, so is never listed.
 */
export type ScratchKind =
  | 'page'
  | 'member'
  | 'entry'
  | 'order'
  | 'own'
  | 'file'
  | 'email'
  | 'token'
  | 'session'
  | 'post'

/** Kept with a visit and gone with it, and not one of its records: never listed or counted. */
export const UNLISTED_SCRATCH: readonly ScratchKind[] = [
  'file',
  'email',
  'token',
  'session',
  'post',
]

/** How long a visit's store lasts after its last request. */
export const SCRATCH_LASTS_MS = 60 * 60_000

export interface ScratchRecord<T = unknown> {
  visit: string
  /** The workspace's key; empty for Main's preview. */
  workspace: string
  kind: ScratchKind
  key: string
  email: string | null
  username: string | null
  /** The back-office person whose post kept it, by their user key; null for a link's holder. */
  person: string | null
  data: T
  madeAt: Date
  seenAt: Date
}

/** Where a visit's records are: the visit, and the workspace it was in. */
export interface ScratchPlace {
  visit: string
  workspace: string
  /**
   * Story 734: the back-office person posting, by their user key, looked up when a record is
   * kept; none for a link's holder.
   */
  person?: string | null | (() => Promise<string | null>)
  /** Story 728: kept here in place of the table, while an action is tried. */
  held?: HeldScratch
  /** Story 802: told of each record as it is kept. */
  kept?: (record: { kind: ScratchKind; key: string }) => void
}

/** A scratch store held in memory, plain enough to write to a file (story 728). */
export interface HeldScratch {
  records: HeldScratchRecord[]
}

export interface HeldScratchRecord {
  kind: ScratchKind
  key: string
  email: string | null
  username: string | null
  data: unknown
}

const lower = (text: string | null | undefined) => (text ? text.trim().toLowerCase() : null)
const cutoff = (now: number) => DbDate.toDb(new Date(now - SCRATCH_LASTS_MS))
const removed = (result: { numDeletedRows?: bigint | number }) => Number(result.numDeletedRows ?? 0)

type Row = {
  visit: string
  workspace: string
  kind: string
  record_key: string
  email: string | null
  username: string | null
  person: string | null
  data: string
  made_at: Date | string
  seen_at: Date | string
}

const recordOf = <T>(row: Row): ScratchRecord<T> => ({
  visit: row.visit,
  workspace: row.workspace,
  kind: row.kind as ScratchKind,
  key: row.record_key,
  email: row.email,
  username: row.username,
  person: row.person,
  data: JSON.parse(row.data) as T,
  madeAt: DbDate.fromDb(row.made_at) ?? new Date(0),
  seenAt: DbDate.fromDb(row.seen_at) ?? new Date(0),
})

const COLUMNS = [
  'visit',
  'workspace',
  'kind',
  'record_key',
  'email',
  'username',
  'person',
  'data',
  'made_at',
  'seen_at',
] as const

/** The record a store held in memory has, as a row is read; undefined for none. */
const heldRecord = <T>(
  at: ScratchPlace,
  held: HeldScratch,
  matches: (record: HeldScratchRecord) => boolean,
): ScratchRecord<T> | undefined => {
  const found = held.records.find(matches)
  return found && asRecord<T>(at, found)
}

const asRecord = <T>(at: ScratchPlace, found: HeldScratchRecord): ScratchRecord<T> => {
  const now = new Date()
  return {
    ...found,
    visit: at.visit,
    workspace: at.workspace,
    person: null,
    data: structuredClone(found.data) as T,
    madeAt: now,
    seenAt: now,
  }
}

/** A visit's records in a workspace, of one kind or all listed, oldest first; none once it has lapsed. */
export async function scratchRecords<T = unknown>(
  db: Db,
  at: ScratchPlace,
  kind?: ScratchKind,
  now = Date.now(),
): Promise<ScratchRecord<T>[]> {
  if (at.held)
    return at.held.records
      .filter((r) => (kind ? r.kind === kind : !UNLISTED_SCRATCH.includes(r.kind)))
      .map((r) => asRecord<T>(at, r))
  const rows = await db.q
    .selectFrom('scratch_record')
    .select(COLUMNS)
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('seen_at', '>=', cutoff(now))
    .$if(kind !== undefined, (q) => q.where('kind', '=', kind as string))
    .$if(kind === undefined, (q) => q.where('kind', 'not in', [...UNLISTED_SCRATCH]))
    .orderBy('id')
    .execute()
  return rows.map((row) => recordOf<T>(row as Row))
}

/** One record, by its key; undefined when the visit holds none. */
export async function scratchRecord<T = unknown>(
  db: Db,
  at: ScratchPlace,
  kind: ScratchKind,
  key: string,
  now = Date.now(),
): Promise<ScratchRecord<T> | undefined> {
  if (at.held)
    return heldRecord<T>(at, at.held, (r) => r.kind === kind && r.key === key.toLowerCase())
  const row = await db.q
    .selectFrom('scratch_record')
    .select(COLUMNS)
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', kind)
    .where('record_key', '=', key.toLowerCase())
    .where('seen_at', '>=', cutoff(now))
    .executeTakeFirst()
  return row ? recordOf<T>(row as Row) : undefined
}

/** The visit's member with this e-mail address or sign-in name, any case. */
export async function scratchMemberBy<T = unknown>(
  db: Db,
  at: ScratchPlace,
  field: 'email' | 'username',
  value: string,
  now = Date.now(),
): Promise<ScratchRecord<T> | undefined> {
  if (at.held)
    return heldRecord<T>(at, at.held, (r) => r.kind === 'member' && r[field] === lower(value))
  const row = await db.q
    .selectFrom('scratch_record')
    .select(COLUMNS)
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', 'member')
    .where(field, '=', lower(value) ?? '')
    .where('seen_at', '>=', cutoff(now))
    .executeTakeFirst()
  return row ? recordOf<T>(row as Row) : undefined
}

/**
 * Story 734: the records a person's own visits made in a workspace, of one kind or all, oldest
 * first; another person's, and a link holder's, are never among them.
 */
export async function scratchRecordsOf<T = unknown>(
  db: Db,
  workspace: string,
  person: string,
  kind?: ScratchKind,
  now = Date.now(),
): Promise<ScratchRecord<T>[]> {
  const rows = await db.q
    .selectFrom('scratch_record')
    .select(COLUMNS)
    .where('workspace', '=', workspace)
    .where('person', '=', lower(person) ?? '')
    .where('seen_at', '>=', cutoff(now))
    .$if(kind !== undefined, (q) => q.where('kind', '=', kind as string))
    .$if(kind === undefined, (q) => q.where('kind', 'not in', [...UNLISTED_SCRATCH]))
    .orderBy('id')
    .execute()
  return rows.map((row) => recordOf<T>(row as Row))
}

/**
 * Story 734: destroys what a person's own visits made in a workspace, and answers how many
 * records went and the visits they were made in.
 */
export async function clearScratchOf(
  db: Db,
  workspace: string,
  person: string,
): Promise<{ cleared: number; visits: string[] }> {
  const who = lower(person) ?? ''
  const held = await db.q
    .selectFrom('scratch_record')
    .select('visit')
    .distinct()
    .where('workspace', '=', workspace)
    .where('person', '=', who)
    .execute()
  const theirs = () =>
    db.q.deleteFrom('scratch_record').where('workspace', '=', workspace).where('person', '=', who)
  const cleared = removed(
    await theirs()
      .where('kind', 'not in', [...UNLISTED_SCRATCH])
      .executeTakeFirst(),
  )
  await theirs().execute()
  return { cleared, visits: held.map((row) => row.visit) }
}

/** Keeps a record, or its new state; the visit's other records are seen now too. */
export async function keepScratchRecord(
  db: Db,
  at: ScratchPlace,
  record: {
    kind: ScratchKind
    key: string
    email?: string | null
    username?: string | null
    data: unknown
  },
  now = Date.now(),
): Promise<void> {
  if (at.held) {
    const key = record.key.toLowerCase()
    const others = at.held.records.filter((r) => r.kind !== record.kind || r.key !== key)
    at.held.records = [
      ...others,
      {
        kind: record.kind,
        key,
        email: lower(record.email),
        username: lower(record.username),
        data: JSON.parse(JSON.stringify(record.data)),
      },
    ]
    return
  }
  const seen = DbDate.toDb(new Date(now))
  const values = {
    email: lower(record.email),
    username: lower(record.username),
    person: lower(typeof at.person === 'function' ? await at.person() : at.person),
    data: JSON.stringify(record.data),
    seen_at: seen,
  }
  await db.q
    .insertInto('scratch_record')
    .values({
      visit: at.visit,
      workspace: at.workspace,
      kind: record.kind,
      record_key: record.key.toLowerCase(),
      ...values,
      made_at: seen,
    })
    .onConflict((oc) =>
      oc.columns(['visit', 'workspace', 'kind', 'record_key']).doUpdateSet(values),
    )
    .execute()
  at.kept?.({ kind: record.kind, key: record.key.toLowerCase() })
  await touchScratchVisit(db, at.visit, now)
}

/** Writes a record's new state where it still is: one that has gone stays gone, and no visit is seen for it. */
export async function changeScratchRecord(
  db: Db,
  at: Pick<ScratchPlace, 'visit' | 'workspace'>,
  { kind, key, data }: { kind: ScratchKind; key: string; data: unknown },
): Promise<void> {
  await db.q
    .updateTable('scratch_record')
    .set({ data: JSON.stringify(data) })
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', kind)
    .where('record_key', '=', key.toLowerCase())
    .execute()
}

/** Lets go of all but the newest of a visit's records of one kind in a workspace. */
export async function trimScratchRecords(
  db: Db,
  at: Pick<ScratchPlace, 'visit' | 'workspace'>,
  kind: ScratchKind,
  most: number,
): Promise<void> {
  const oldest = await db.q
    .selectFrom('scratch_record')
    .select('id')
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', kind)
    .orderBy('id', 'desc')
    .offset(most)
    .limit(1)
    .executeTakeFirst()
  if (!oldest) return
  await db.q
    .deleteFrom('scratch_record')
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', kind)
    .where('id', '<=', oldest.id)
    .execute()
}

/** Destroys one record a visit holds, and answers whether it was there and still lasted. */
export async function dropScratchRecord(
  db: Db,
  at: ScratchPlace,
  kind: ScratchKind,
  key: string,
  now = Date.now(),
): Promise<boolean> {
  if (at.held) {
    const before = at.held.records.length
    at.held.records = at.held.records.filter((r) => r.kind !== kind || r.key !== key.toLowerCase())
    return at.held.records.length < before
  }
  const gone = await db.q
    .deleteFrom('scratch_record')
    .where('visit', '=', at.visit)
    .where('workspace', '=', at.workspace)
    .where('kind', '=', kind)
    .where('record_key', '=', key.toLowerCase())
    .where('seen_at', '>=', cutoff(now))
    .executeTakeFirst()
  return removed(gone) > 0
}

/** Story 764: destroys the e-mails visits were shown of an entry that has been deleted. */
export async function dropScratchEmailsOf(db: Db, entry: string): Promise<void> {
  await db.q
    .deleteFrom('scratch_record')
    .where('kind', '=', 'email')
    .where('data', 'like', `%"${entry}"%`)
    .execute()
}

/** Destroys what these visits keep in a workspace beside their records: sessions, links, e-mails. */
export async function dropUnlistedScratch(
  db: Db,
  workspace: string,
  visits: readonly string[],
): Promise<void> {
  if (visits.length === 0) return
  await db.q
    .deleteFrom('scratch_record')
    .where('workspace', '=', workspace)
    .where('visit', 'in', [...visits])
    .where('kind', 'in', [...UNLISTED_SCRATCH])
    .execute()
}

/** A request of the visit: its records last another hour, unless they have already lapsed. */
export async function touchScratchVisit(db: Db, visit: string, now = Date.now()): Promise<void> {
  await db.q
    .updateTable('scratch_record')
    .set({ seen_at: DbDate.toDb(new Date(now)) })
    .where('visit', '=', visit)
    .where('seen_at', '>=', cutoff(now))
    .execute()
}

/** Whether a visit holds anything, in any workspace. */
export async function holdsScratch(db: Db, visit: string, now = Date.now()): Promise<boolean> {
  const row = await db.q
    .selectFrom('scratch_record')
    .select('id')
    .where('visit', '=', visit)
    .where('seen_at', '>=', cutoff(now))
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}

/** Destroys what a visit holds, in a workspace or everywhere, and answers how many went. */
export async function clearScratchVisit(
  db: Db,
  visit: string,
  workspace?: string,
): Promise<number> {
  return removed(
    await db.q
      .deleteFrom('scratch_record')
      .where('visit', '=', visit)
      .$if(workspace !== undefined, (q) => q.where('workspace', '=', workspace as string))
      .executeTakeFirst(),
  )
}

/** Destroys every visit's records in a workspace: it was merged or discarded. */
export async function clearScratchWorkspace(db: Db, workspace: string): Promise<number> {
  return removed(
    await db.q.deleteFrom('scratch_record').where('workspace', '=', workspace).executeTakeFirst(),
  )
}

/** Destroys the records of every visit whose last request is an hour old. */
export async function sweepScratchRecords(db: Db, now = Date.now()): Promise<number> {
  return removed(
    await db.q.deleteFrom('scratch_record').where('seen_at', '<', cutoff(now)).executeTakeFirst(),
  )
}
