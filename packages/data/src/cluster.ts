/**
 * Multi-node plumbing: node identity in `server`, and the polled
 * `cache_instruction` table that tells other nodes what changed.
 * docs/schema-as-code.md, "Cache coherence".
 */

import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { sql } from './query.ts'
import { inChunks } from './read-ahead.ts'

/**
 * `views` is a code change, not a data one: a template was written, so every
 * node has to look at its views tree again. `schema` and `content` invalidate
 * the published cache; this one makes a node take a new snapshot. `public-files`
 * is a site's `public/` folder changed by something a watcher cannot see, so a
 * node lists it again (story 285). `extensions` is an extension granted, turned
 * on or off, or removed: each node starts or stops it to match (story 346).
 */
export type CacheInstructionKind =
  | 'schema'
  | 'content'
  | 'components'
  | 'public-files'
  | 'extensions'
  /** A shop's products changed (story 568): each node drops them from its product cache. */
  | 'commerce'
  /** What waits on people changed (story 595): each node tells its open back offices. */
  | 'inbox'

/** Kinds about a site's files, code, shop or inbox, not published content: they move no checkpoint. */
const isFileChange = (kind: CacheInstructionKind) =>
  kind === 'components' ||
  kind === 'public-files' ||
  kind === 'extensions' ||
  kind === 'commerce' ||
  kind === 'inbox'

export interface CacheInstruction {
  id: number
  kind: CacheInstructionKind
  payload: Record<string, unknown>
  createdBy: string | null
  createdAt: number
  /** The content checkpoint it moved to (story 174); null for a views instruction. */
  checkpoint: number | null
}

/**
 * What a media change touched (story 197), as a `content` instruction carries
 * it: `{ media: [keys], moved?: [paths] }`. `moved` holds the old paths
 * (`-1,1050`) of items that moved, so the items below them are dropped too.
 */
export interface MediaChangePayload {
  media: string[]
  moved?: string[]
}

/** What an instruction changes: the page snapshot, and the media cache. */
export interface InstructionEffects {
  pages: boolean
  media: 'keep' | 'clear' | { keys: string[]; moved: string[] }
}

/** Payload fields that change only what the page snapshot holds. */
const PAGE_ONLY = new Set([
  'key',
  'redirects',
  'domains',
  'dictionary',
  'elements',
  'urls',
  'publicAccess',
])

const strings = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((v) => typeof v === 'string')
    ? (value as string[])
    : undefined

/**
 * What an instruction asks of a node's caches (story 197). A media change names
 * its items and leaves the pages alone; a page change leaves media alone; a
 * schema change, a bulk change such as an import, or anything not recognised
 * empties both, which is never wrong, only slower. Pure.
 */
export function instructionEffects(
  kind: CacheInstructionKind,
  payload: Record<string, unknown>,
): InstructionEffects {
  if (isFileChange(kind)) return { pages: false, media: 'keep' }
  if (kind === 'schema') return { pages: true, media: 'clear' }
  const fields = Object.keys(payload)
  const keys = strings(payload.media)
  if (keys) {
    const pages = fields.some((field) => field !== 'media' && field !== 'moved')
    return { pages, media: { keys, moved: strings(payload.moved) ?? [] } }
  }
  if (payload.media === true)
    return { pages: fields.some((field) => field !== 'media'), media: 'clear' }
  const pagesOnly = fields.length > 0 && fields.every((field) => PAGE_ONLY.has(field))
  return { pages: true, media: pagesOnly ? 'keep' : 'clear' }
}

/** The instructions numbered after `after` up to `upTo`, in checkpoint order: what a node missed. */
export async function instructionsBetween(
  db: Db,
  after: number,
  upTo: number,
): Promise<CacheInstruction[]> {
  const rows = await db.q
    .selectFrom('cache_instruction')
    .select(INSTRUCTION_COLUMNS)
    .where('checkpoint', '>', after)
    .where('checkpoint', '<=', upTo)
    .orderBy('checkpoint')
    .execute()
  return rows.map(instructionOf)
}

/** Where Postgres says an instruction was written, so nodes poll now rather than on their timer. */
export const CACHE_INSTRUCTION_CHANNEL = 'crombolo_cache_instruction'

/** Where a node that leaves its jobs to a worker says it left work (story 223). */
export const JOBS_CHANNEL = 'crombolo_jobs'

/** What a write left for the jobs: the event outbox, the search queue, or a queued job. */
export type JobWake = 'events' | 'search' | 'jobs'

/** Tells a listening worker there is work; Postgres only, which a worker needs. */
export async function notifyJobs(db: Db, work: JobWake): Promise<void> {
  if (db.dialect.name !== 'postgres') return
  await db.q.selectNoFrom(sql`pg_notify(${JOBS_CHANNEL}, ${work})`.as('n')).execute()
}

/**
 * Tells the other nodes what changed. A `content` or `schema` instruction moves
 * the content checkpoint (story 174): called on the change's own transaction,
 * the checkpoint row stays locked until that commits, so no change can commit
 * later with a smaller number. Called outside one, it takes its own, after the
 * change it announces — never before it. Answers the checkpoint, or null for a
 * views instruction, which is not published content.
 */
export async function appendCacheInstruction(
  db: Db,
  instruction: { kind: CacheInstructionKind; payload?: Record<string, unknown>; by?: string },
): Promise<number | null> {
  return appendCacheInstructions(db, instruction.kind, [instruction.payload ?? {}], instruction.by)
}

/** The same of several changes of a kind, each with a checkpoint of its own; answers the last. */
export async function appendCacheInstructions(
  db: Db,
  kind: CacheInstructionKind,
  payloads: ReadonlyArray<Record<string, unknown>>,
  by?: string,
): Promise<number | null> {
  if (payloads.length === 0) return null
  return db.transaction(async (tx) => {
    const last = isFileChange(kind) ? null : await advanceCheckpoint(tx, payloads.length)
    const at = DbDate.toDb(new Date())
    const rows = payloads.map((payload, n) => ({
      kind,
      payload: JSON.stringify(payload),
      created_at: at,
      created_by: by ?? null,
      checkpoint: last === null ? null : last - payloads.length + 1 + n,
    }))
    for (const some of inChunks(rows))
      await tx.q.insertInto('cache_instruction').values(some).execute()
    // Delivered at commit, so a write that rolls back wakes nobody.
    if (tx.dialect.name === 'postgres')
      await tx.q
        .selectNoFrom(sql`pg_notify(${CACHE_INSTRUCTION_CHANNEL}, ${kind})`.as('n'))
        .execute()
    return last
  })
}

/**
 * Tells every node, this one included, that what waits on people changed (story 595). On the
 * change's own transaction, so nobody looks before it commits.
 */
export async function inboxChanged(db: Db): Promise<void> {
  await appendCacheInstruction(db, { kind: 'inbox' })
}

/**
 * Tells every node that a release, or what is scheduled, changed (story 791). An `inbox`
 * instruction that says so, as a server on an earlier release knows that kind.
 */
export async function releasesChanged(db: Db): Promise<void> {
  await appendCacheInstruction(db, { kind: 'inbox', payload: { releases: true } })
}

/**
 * Tells the other nodes that something went live or came down (story 829), so each tells its open
 * back offices as the node that wrote it has. An `inbox` instruction, as `releasesChanged` is.
 */
export async function publishedChanged(db: Db, by: string): Promise<void> {
  await appendCacheInstruction(db, { kind: 'inbox', payload: { published: true }, by })
}

/**
 * Tells every node that the search and sharing settings changed (story 892), so each reads them
 * again. An `inbox` instruction, as `releasesChanged` is.
 */
export async function searchSettingsChanged(db: Db): Promise<void> {
  await appendCacheInstruction(db, { kind: 'inbox', payload: { searchSettings: true } })
}

/**
 * Tells every node that someone's picture changed (story 868), so open back offices show the new
 * one. An `inbox` instruction, as `releasesChanged` is.
 */
export async function pictureChanged(db: Db, person: string): Promise<void> {
  await appendCacheInstruction(db, { kind: 'inbox', payload: { picture: person } })
}

/**
 * Moves the checkpoint on by `by`, holding its row until `tx` commits. An upsert,
 * so a row lost to a truncate is started again rather than silently not counted.
 */
async function advanceCheckpoint(tx: Db, by: number): Promise<number> {
  const row = await tx.q
    .insertInto('content_checkpoint')
    .values({ id: 1, n: by })
    .onConflict((oc) =>
      oc.column('id').doUpdateSet((eb) => ({ n: eb('content_checkpoint.n', '+', by) })),
    )
    .returning('n')
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

/**
 * Waits until `db` has committed at least `checkpoint`, looking every
 * `everyMs`, and answers whether it got there before `timeoutMs` ran out. For a
 * reader that may lag — a replica (story 121) — to catch up to the change it
 * was told of, or for its caller to fall back to the primary.
 */
export async function waitForCheckpoint(
  db: Db,
  checkpoint: number,
  timeoutMs: number,
  everyMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if ((await latestCheckpoint(db)) >= checkpoint) return true
    if (Date.now() >= deadline) return false
    await Bun.sleep(Math.min(everyMs, Math.max(0, deadline - Date.now())))
  }
}

/** When the first change after `checkpoint` was recorded: how long a node serving it has been behind. */
export async function changedSince(db: Db, checkpoint: number): Promise<Date | undefined> {
  const row = await db.q
    .selectFrom('cache_instruction')
    .select((eb) => eb.fn.min('created_at').as('at'))
    .where('checkpoint', '>', checkpoint)
    .executeTakeFirst()
  return DbDate.fromDb(row?.at) ?? undefined
}

/** The latest committed checkpoint: every change numbered at or below it has committed. */
export async function latestCheckpoint(db: Db): Promise<number> {
  const row = await db.q
    .selectFrom('content_checkpoint')
    .select('n')
    .where('id', '=', 1)
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

/**
 * Deletes instructions older than `before`, keeping the newest, whose id a
 * starting node reads its position from. Every node starts from there, so
 * nothing older is ever read again.
 */
export async function pruneCacheInstructions(db: Db, before: Date): Promise<number> {
  const rows = await db.q
    .deleteFrom('cache_instruction')
    .where('created_at', '<', DbDate.toDb(before))
    .where('id', '<', (eb) => eb.selectFrom('cache_instruction').select(eb.fn.max('id').as('max')))
    .returning('id')
    .execute()
  return rows.length
}

/** The highest instruction id, so a fresh node ignores history. */
export async function latestCacheInstructionId(db: Db): Promise<number> {
  const row = await db.q
    .selectFrom('cache_instruction')
    .select((eb) => eb.fn.max('id').as('n'))
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}

/** The oldest instruction still held, or undefined when there are none. */
export async function oldestCacheInstructionId(db: Db): Promise<number | undefined> {
  const row = await db.q
    .selectFrom('cache_instruction')
    .select((eb) => eb.fn.min('id').as('n'))
    .executeTakeFirst()
  return row?.n === null || row?.n === undefined ? undefined : Number(row.n)
}

export async function cacheInstructionsAfter(db: Db, afterId: number): Promise<CacheInstruction[]> {
  const rows = await db.q
    .selectFrom('cache_instruction')
    .select(INSTRUCTION_COLUMNS)
    .where('id', '>', afterId)
    .orderBy('id')
    .execute()
  return rows.map(instructionOf)
}

const INSTRUCTION_COLUMNS = [
  'id',
  'kind',
  'payload',
  'created_by',
  'created_at',
  'checkpoint',
] as const

const instructionOf = (row: Record<string, unknown>): CacheInstruction => ({
  id: Number(row.id),
  kind: String(row.kind) as CacheInstructionKind,
  payload: row.payload ? (JSON.parse(String(row.payload)) as Record<string, unknown>) : {},
  createdBy: (row.created_by as string | null) ?? null,
  createdAt: DbDate.fromDb(row.created_at)?.getTime() ?? 0,
  checkpoint:
    row.checkpoint === null || row.checkpoint === undefined ? null : Number(row.checkpoint),
})

export interface ServerIdentity {
  nodeId: string
  version: string
  revision: string
  /** `all`, `api` or `web`: what this node serves, so the cluster can be read back by role. */
  role?: string
  /** The Crombolo release this node runs; `version` is the schema set's. */
  cromboloVersion?: string
  /** The id of the folder it runs in; none where that has none yet (story 1220). */
  place?: string | undefined
  /** The content checkpoint its published cache serves, and when it was built (story 174). */
  served?: { checkpoint: number; at: Date }
}

/** Records this node in `server`; called at boot and on each poll. */
export async function touchServer(db: Db, identity: ServerIdentity): Promise<void> {
  const now = DbDate.toDb(new Date())
  const role = identity.role ?? null
  const crombolo = identity.cromboloVersion ?? null
  const place = identity.place ?? null
  const served = identity.served?.checkpoint ?? null
  const servedAt = identity.served ? DbDate.toDb(identity.served.at) : null
  // One statement, so a boot and a poll writing at once can't both find no row and
  // both insert one.
  await db.q
    .insertInto('server')
    .values({
      node_id: identity.nodeId,
      version: identity.version,
      revision: identity.revision,
      role,
      crombolo_version: crombolo,
      place,
      last_seen: now,
      served_checkpoint: served,
      served_at: servedAt,
    })
    .onConflict((conflict) =>
      conflict.column('node_id').doUpdateSet({
        version: identity.version,
        revision: identity.revision,
        role,
        crombolo_version: crombolo,
        place,
        last_seen: now,
        served_checkpoint: sql<number>`coalesce(${served}, ${sql.ref('server.served_checkpoint')})`,
        served_at: sql<string>`coalesce(${servedAt}, ${sql.ref('server.served_at')})`,
      }),
    )
    .execute()
}

export interface LiveNode {
  nodeId: string
  /** Null for a row written before roles were recorded. */
  role: string | null
  version: string | null
  revision: string | null
  /** Null for a row written before node releases were recorded. */
  cromboloVersion: string | null
  lastSeen: Date
  /** The checkpoint it last reported serving, and when that snapshot was built; null before. */
  servedCheckpoint: number | null
  servedAt: Date | null
}

/** The nodes that have polled within `seenWithinMs`: the cluster as it stands. */
export async function liveNodes(db: Db, options: { seenWithinMs: number }): Promise<LiveNode[]> {
  const rows = await db.q
    .selectFrom('server')
    .select([
      'node_id',
      'role',
      'version',
      'revision',
      'crombolo_version',
      'last_seen',
      'served_checkpoint',
      'served_at',
    ])
    .where('last_seen', '>=', DbDate.toDb(new Date(Date.now() - options.seenWithinMs)))
    .orderBy('node_id')
    .execute()
  return rows.map((row) => ({
    nodeId: String(row.node_id),
    role: (row.role as string | null) ?? null,
    version: (row.version as string | null) ?? null,
    revision: (row.revision as string | null) ?? null,
    cromboloVersion: (row.crombolo_version as string | null) ?? null,
    lastSeen: DbDate.fromDb(row.last_seen) as Date,
    servedCheckpoint:
      row.served_checkpoint === null || row.served_checkpoint === undefined
        ? null
        : Number(row.served_checkpoint),
    servedAt: DbDate.fromDb(row.served_at) ?? null,
  }))
}

export interface ServerPlace {
  nodeId: string
  cromboloVersion: string | null
  /** The id of the folder it runs in; null where that has none, or its release says none. */
  place: string | null
}

/** Where each running server's files are. Apart from `liveNodes`, which an upgrade asks before the column is there. */
export async function serverPlaces(
  db: Db,
  options: { seenWithinMs: number },
): Promise<ServerPlace[]> {
  const rows = await db.q
    .selectFrom('server')
    .select(['node_id', 'crombolo_version', 'place'])
    .where('last_seen', '>=', DbDate.toDb(new Date(Date.now() - options.seenWithinMs)))
    .orderBy('node_id')
    .execute()
  return rows.map((row) => ({
    nodeId: String(row.node_id),
    cromboloVersion: (row.crombolo_version as string | null) ?? null,
    place: (row.place as string | null) ?? null,
  }))
}
