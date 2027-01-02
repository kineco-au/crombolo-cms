/**
 * The texts kept once each by hash (`file_blob`), stored and collected in one way (story 924):
 * a text is held from when it is stored until what names it is committed, and only one that
 * nothing names or holds is collected. docs/changes.md, "Storing and collecting texts". The line
 * that stands for a public file is `public_blob`'s (story 1221), and is read and held as a text is.
 */
import { createHash } from 'node:crypto'
import { type PublicBytes, publicLine, readPublicLine } from '@crombolo/core'
import manifest from '../../package.json' with { type: 'json' }
import { afterCommit } from '../after-commit.ts'
import { insideTransaction } from '../ambient.ts'
import { retryContention } from '../busy.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock, sql } from '../query.ts'
import { inChunks } from '../read-ahead.ts'
import { compareVersions } from '../schema-state.ts'

/** The hash a file is kept by: the SHA-256 of its text, in hex. */
export const fileHash = (text: string): string => createHash('sha256').update(text).digest('hex')

/** The release that first held texts so; an earlier one collects whatever is not named yet. */
const HOLDS_SINCE = '0.116.0'
const SEEN_WITHIN_MS = 60_000

/** Every column that names a text. */
export const NAMES_TEXTS = [
  ['workspace_file', 'hash'],
  ['workspace_file', 'base_hash'],
  ['change_item', 'before_hash'],
  ['change_item', 'after_hash'],
  ['site_file', 'hash'],
  ['file_tree_entry', 'hash'],
] as const

/** Those whose rows are never deleted, so what they name is never collected. */
const HISTORY = NAMES_TEXTS.filter(
  ([table]) => table === 'change_item' || table === 'file_tree_entry',
)

/**
 * Asked as each database answers fast: Postgres reads a long `NOT IN` list again for every text, and
 * SQLite a table with no index for every `NOT EXISTS`.
 */
const namedByNothing = ({ q, dialect }: Db) =>
  sql<boolean>`${sql.join(
    NAMES_TEXTS.map(([table, column]) => {
      const name = sql.ref<string | null>(`${table}.${column}`)
      return dialect.name === 'postgres'
        ? sql`NOT EXISTS ${q.selectFrom(table).select(name.as('hash')).where(name, '=', sql.ref<string>('file_blob.hash'))}`
        : sql`file_blob.hash NOT IN ${q.selectFrom(table).select(name.as('hash')).where(name, 'is not', null)}`
    }),
    sql` AND `,
  )}`

/**
 * Whether a server is running that stores and collects texts as releases before 0.116.0 did. A
 * command of 0.118.0 or later isn't seen here, so a later change can't rest on this to know of one.
 */
async function besideOlder(db: Db): Promise<boolean> {
  const rows = await db.q
    .selectFrom('server')
    .select('crombolo_version')
    .distinct()
    .where('last_seen', '>=', DbDate.toDb(new Date(Date.now() - SEEN_WITHIN_MS)))
    .execute()
  return rows.some(
    ({ crombolo_version: release }) =>
      !release ||
      (compareVersions(release, HOLDS_SINCE) < 0 && compareVersions(release, manifest.version) < 0),
  )
}

/**
 * Stores `texts` and runs `name`, which names them, in one transaction. Each text, and each kept
 * already under `hashes`, is held until it commits: nobody collects it, and other saves of the
 * same text hold it too, without waiting.
 */
export async function namingTexts<T>(
  db: Db,
  held: { texts?: Iterable<string | null>; hashes?: Iterable<string | null> },
  name: (tx: Db) => Promise<T>,
): Promise<T> {
  const texts = new Map<string, string>()
  const lines = new Map<string, PublicBytes>()
  for (const text of held.texts ?? []) {
    if (text === null) continue
    const bytes = readPublicLine(text)
    if (bytes) lines.set(fileHash(text), bytes)
    else texts.set(fileHash(text), text)
  }
  const hashes = new Set(texts.keys())
  for (const hash of held.hashes ?? []) if (hash !== null) hashes.add(hash)
  const run = () =>
    db.transaction(async (tx) => {
      // In one order, so two saves of the same texts never wait for each other.
      for (const some of inChunks([...hashes].sort())) await hold(tx, some, texts)
      for (const some of inChunks([...lines.keys()].sort())) await holdLines(tx, some, lines)
      return name(tx)
    })
  return insideTransaction() ? run() : retryContention(run)
}

/** Holds the line of each public file, noting one that is not there; its bytes are the server's to keep. */
async function holdLines(
  tx: Db,
  hashes: readonly string[],
  lines: ReadonlyMap<string, PublicBytes>,
): Promise<void> {
  let left = hashes
  for (let go = 0; left.length > 0; go++) {
    if (go === 20) throw new Error('A public file could not be noted: it was removed each time.')
    const there = await lockedLines(tx, left)
    left = left.filter((hash) => !there.has(hash))
    if (left.length === 0) return
    const now = DbDate.toDb(new Date())
    const noted = await tx.q
      .insertInto('public_blob')
      .values(
        left.map((hash) => ({
          hash,
          ...(lines.get(hash) as PublicBytes),
          stored_as: null,
          stored_at: now,
        })),
      )
      .onConflict((oc) => oc.column('hash').doNothing())
      .returning('hash')
      .execute()
    const ours = new Set(noted.map((row) => row.hash))
    left = left.filter((hash) => !ours.has(hash))
  }
}

/** Holds each text, storing one that is not there. A hash with no text here or there is left. */
async function hold(tx: Db, hashes: readonly string[], texts: ReadonlyMap<string, string>) {
  const older = tx.dialect.name === 'postgres' && (await besideOlder(tx))
  let left = hashes
  // One found going is waited for and stored again; twice is already rare.
  for (let go = 0; left.length > 0; go++) {
    if (go === 20) throw new Error('A text could not be kept: it was removed each time.')
    const there = older ? await storedAnew(tx, left) : await locked(tx, left)
    // One with no text here may be a public file's.
    const other = left.filter((hash) => !there.has(hash) && !texts.has(hash))
    if (go === 0 && other.length > 0) await lockedLines(tx, other)
    left = left.filter((hash) => !there.has(hash) && texts.has(hash))
    if (left.length === 0) return
    const stored = await store(
      tx,
      left.map((hash) => [hash, texts.get(hash) as string]),
    )
    left = left.filter((hash) => !stored.has(hash))
  }
}

async function store(tx: Db, texts: ReadonlyArray<readonly [string, string]>) {
  const rows = await tx.q
    .insertInto('file_blob')
    .values(texts.map(([hash, text]) => ({ hash, text, size: Buffer.byteLength(text) })))
    .onConflict((oc) => oc.column('hash').doNothing())
    .returning('hash')
    .execute()
  return new Set(rows.map((row) => String(row.hash)))
}

const lockedIn =
  (table: 'file_blob' | 'public_blob') => async (tx: Db, hashes: readonly string[]) => {
    const rows = await tx.q
      .selectFrom(table)
      .select('hash')
      .where('hash', 'in', hashes)
      .orderBy('hash')
      .$call(rowLock(tx, 'key share'))
      .execute()
    return new Set(rows.map((row) => String(row.hash)))
  }

const locked = lockedIn('file_blob')
const lockedLines = lockedIn('public_blob')

/**
 * Beside a server of an earlier release on Postgres: its delete, waiting for this transaction,
 * would still take a row it saw unnamed, whoever names it. A row stored anew is not one it saw.
 */
async function storedAnew(tx: Db, hashes: readonly string[]) {
  const safe = new Set<string>()
  for (const [table, column] of HISTORY)
    for (const row of await tx.q
      .selectFrom(table)
      .select(sql<string>`${sql.ref(column)}`.as('hash'))
      .distinct()
      .where(sql.ref<string>(column), 'in', hashes)
      .execute())
      safe.add(String(row.hash))
  const rows = await tx.q
    .selectFrom('file_blob')
    .select(['hash', 'text'])
    .where('hash', 'in', hashes)
    .orderBy('hash')
    .$call(rowLock(tx, 'update'))
    .execute()
  const again = rows.filter((row) => !safe.has(String(row.hash)))
  if (again.length > 0) {
    await tx.q
      .deleteFrom('file_blob')
      .where(
        'hash',
        'in',
        again.map((row) => row.hash),
      )
      .execute()
    await store(
      tx,
      again.map((row) => [String(row.hash), String(row.text)]),
    )
  }
  return new Set(rows.map((row) => String(row.hash)))
}

/** The texts kept under these hashes, by hash; one that is gone is left out. */
export async function textsOf(
  db: Db,
  hashes: Iterable<string | null>,
): Promise<Map<string, string>> {
  const wanted = new Set([...hashes].filter((hash): hash is string => hash !== null))
  const out = new Map<string, string>()
  for (const some of inChunks(wanted))
    for (const row of await db.q
      .selectFrom('file_blob')
      .select(['hash', 'text'])
      .where('hash', 'in', some)
      .execute())
      out.set(String(row.hash), String(row.text))
  for (const some of inChunks([...wanted].filter((hash) => !out.has(hash))))
    for (const row of await db.q
      .selectFrom('public_blob')
      .select(['hash', 'sha256', 'size'])
      .where('hash', 'in', some)
      .execute())
      out.set(row.hash, publicLine({ sha256: row.sha256, size: Number(row.size) }))
  return out
}

/**
 * Removes every text that nothing names, once the transaction this is in has committed. One
 * another transaction holds is left, and so is every one while a server of a release before
 * 0.116.0 runs, which may have stored one it has yet to name: a later discard takes them.
 */
export const collectTexts = (db: Db): Promise<void> => afterCommit(db, collect)

async function collect(site: Db): Promise<void> {
  if (await besideOlder(site)) return
  await site.transaction(async (tx) => {
    const found = await tx.q
      .selectFrom('file_blob')
      .select('hash')
      .where(namedByNothing(tx))
      .orderBy('hash')
      .$call(rowLock(tx, 'update skip locked'))
      .execute()
    // Asked again now each is held: one named while this looked is kept.
    for (const some of inChunks(found.map((row) => String(row.hash))))
      await tx.q
        .deleteFrom('file_blob')
        .where('hash', 'in', some)
        .where(namedByNothing(tx))
        .execute()
  })
}

/** A file whose text is gone, though something still names it. */
export class LostTextError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message)
    this.name = 'LostTextError'
  }
}

/**
 * `row` with the text of each side. A side whose text is lost is an error naming the file as it
 * is read, so nobody takes it for an empty or a removed one; `lost` says which are.
 */
export function withTexts<Row extends object, Side extends string>(
  row: Row,
  sides: Readonly<Record<Side, string | null>>,
  texts: ReadonlyMap<string, string>,
  error: (side: Side) => LostTextError,
): Row & Record<Side, string | null> & { lost?: readonly Side[] } {
  const out = { ...row } as Record<string, unknown>
  const lost: Side[] = []
  for (const side of Object.keys(sides) as Side[]) {
    const hash = sides[side]
    const text = hash === null ? null : texts.get(hash)
    if (text !== undefined) out[side] = text
    else {
      lost.push(side)
      Object.defineProperty(out, side, {
        enumerable: true,
        get: () => {
          throw error(side)
        },
      })
    }
  }
  if (lost.length > 0) out.lost = lost
  return out as Row & Record<Side, string | null> & { lost?: readonly Side[] }
}

/** One side's text, or undefined where it is lost, for a list that names the file whatever it holds. */
export const textIfKept = <Side extends string>(
  row: Readonly<Record<Side, string | null>> & { lost?: readonly Side[] },
  side: Side,
): string | null | undefined => (row.lost?.includes(side) ? undefined : row[side])

/** Whether the row has a file on that side: one whose text is lost is still there. */
export const hasSide = <Side extends string>(
  row: Readonly<Record<Side, string | null>> & { lost?: readonly Side[] },
  side: Side,
): boolean => textIfKept(row, side) !== null

/** What a fingerprint takes of a side: its text, null for none, or that it is lost. */
export const sideSaid = <Side extends string>(
  row: Readonly<Record<Side, string | null>> & { lost?: readonly Side[] },
  side: Side,
): string | null | { lost: true } => {
  const text = textIfKept(row, side)
  return text === undefined ? { lost: true } : text
}

/** A file whose text is lost: in an open workspace, in Main's own list, or in a recorded change. */
export interface LostText {
  in: 'workspace' | 'main' | 'change'
  /** The workspace's or the change's name; null for Main. */
  name: string | null
  path: string
}

/** The hash of every text and every public file's line that is kept. */
const kept = (db: Db) =>
  db.q
    .selectFrom('file_blob')
    .select('hash')
    .unionAll(db.q.selectFrom('public_blob').select('hash'))

/** Every file whose text is lost, once for each place that names it. */
export async function lostTexts(db: Db): Promise<LostText[]> {
  const out: LostText[] = []
  for (const row of await db.q
    .selectFrom('workspace_file as f')
    .innerJoin('workspace as w', 'w.id', 'f.workspace_id')
    .leftJoin(kept(db).as('now'), 'now.hash', 'f.hash')
    .leftJoin(kept(db).as('base'), 'base.hash', 'f.base_hash')
    .select(['w.name', 'f.path'])
    .where('w.state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb.and([eb('f.hash', 'is not', null), eb('now.hash', 'is', null)]),
        eb.and([eb('f.base_hash', 'is not', null), eb('base.hash', 'is', null)]),
      ]),
    )
    .orderBy('w.name')
    .orderBy('f.path')
    .execute())
    out.push({ in: 'workspace', name: String(row.name), path: String(row.path) })
  for (const row of await db.q
    .selectFrom('site_file as f')
    .leftJoin('file_blob as b', 'b.hash', 'f.hash')
    .select('f.path')
    .where('b.hash', 'is', null)
    .orderBy('f.path')
    .execute())
    out.push({ in: 'main', name: null, path: String(row.path) })
  for (const row of await db.q
    .selectFrom('change_item as i')
    .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
    .leftJoin(kept(db).as('before'), 'before.hash', 'i.before_hash')
    .leftJoin(kept(db).as('after'), 'after.hash', 'i.after_hash')
    .select(['r.name', 'r.bundle_label', 'i.path'])
    .where((eb) =>
      eb.or([
        eb.and([eb('i.before_hash', 'is not', null), eb('before.hash', 'is', null)]),
        eb.and([eb('i.after_hash', 'is not', null), eb('after.hash', 'is', null)]),
      ]),
    )
    .orderBy('i.id')
    .execute())
    out.push({
      in: 'change',
      name: (row.name as string | null) ?? (row.bundle_label as string | null),
      path: String(row.path),
    })
  return out
}
