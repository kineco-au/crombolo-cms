/**
 * The schema state a database is at, and the rule that only a node at the
 * current state may write.
 *
 * `(version, revision)` is a deployment's identity: `version` is the human
 * value in `schema/schema.ts`, `revision` a monotonic number supplied at
 * deploy time. See docs/packaging-and-upgrades.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import manifest from '../package.json' with { type: 'json' }
import { ambient } from './ambient.ts'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { putKeyValue } from './key-value.ts'
import { parseWritesPaused, WRITES_PAUSED_KEY, type WritesPaused } from './maintenance.ts'
import { rowLock } from './query.ts'

export interface SchemaStateRow {
  id: number
  version: string
  revision: string
  hash: string | null
  status: 'prepared' | 'current'
}

export interface NodeSchemaState {
  version: string
  revision: string
  /** Moved on to where the database is as each write begins: `followingState`. */
  readonly follows?: true
  /** A command's, whose files are older where it is behind: there is no server to restart. */
  readonly ofCommand?: true
}

/** The state a node runs at until schema-as-code supplies one: the install baseline. */
export const BASELINE_NODE_STATE: NodeSchemaState = { version: '0', revision: '0' }

function segments(value: string): number[] {
  return value.split(/[.+-]/).map((part) => {
    const n = Number(part)
    return Number.isFinite(n) ? n : 0
  })
}

/** Numeric per-segment comparison of dotted versions; -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const sa = segments(a)
  const sb = segments(b)
  const length = Math.max(sa.length, sb.length)
  for (let i = 0; i < length; i++) {
    const da = sa[i] ?? 0
    const db = sb[i] ?? 0
    if (da !== db) return da < db ? -1 : 1
  }
  return 0
}

const compared = (a: NodeSchemaState, b: NodeSchemaState): number =>
  compareVersions(a.version, b.version) || compareVersions(a.revision, b.revision)

/** What a server moves on to once a transaction has committed (story 1260). */
interface Coming {
  to: NodeSchemaState
  /** That transaction, where it was open already. */
  on: { tx: unknown } | undefined
}
const comings = new WeakMap<NodeSchemaState, Coming>()

/**
 * Says what `node` moves on to with the transaction this chain is in, or the one it is about to
 * begin. Until `made`, only that transaction finds the server there.
 */
export function movesOn(
  node: NodeSchemaState,
  to: { version: string; revision: string },
): { made(): void; back(): void } {
  const before = comings.get(node)
  const coming: Coming = { to, on: ambient.getStore() }
  comings.set(node, coming)
  return {
    made() {
      Object.assign(node, to)
      if (comings.get(node) === coming) comings.delete(node)
    },
    back() {
      if (before) comings.set(node, before)
      else comings.delete(node)
    },
  }
}

/** The state `node` is at for this chain: in the transaction that moves it on, the one it moves to. */
export function stateHere(node: NodeSchemaState): NodeSchemaState {
  const coming = comings.get(node)
  return coming?.on?.tx && ambient.getStore() === coming.on ? coming.to : node
}

/** `state` too where the database shows what it moves on to, which it does once that has committed. */
function stateBeside(state: NodeSchemaState, other: NodeSchemaState): NodeSchemaState {
  const to = comings.get(state)?.to
  return to && compared(state, other) < 0 && compared(to, other) >= 0 ? to : stateHere(state)
}

export const compareStates = (a: NodeSchemaState, b: NodeSchemaState): number =>
  compared(stateBeside(a, b), stateBeside(b, a))

/** The state `node` is at for whoever reads on `db`: on, where what it moves on to is there. */
export const stateIn = async (db: Db, node: NodeSchemaState): Promise<NodeSchemaState> =>
  stateBeside(node, await currentSchemaState(db))

/** Another of the same state, to be moved on by itself. */
export function copyOfState(node: NodeSchemaState): NodeSchemaState {
  const copy = { ...node }
  const coming = comings.get(node)
  if (coming) comings.set(copy, coming)
  return copy
}

/** Whether a server behind its database takes the newer types up by itself, or only once restarted. */
export type WhyBehind = 'catching-up' | 'restart'

/** Said where this server's files are behind the database's, and will be up with it shortly. */
export const SERVER_BEHIND =
  'This site is being updated, so nothing was changed. Try again shortly.'

/** How a server that only a restart brings up to its database is spoken of (story 1109). */
export const RESTART_TO_TAKE = 'has to be restarted to take the types that were published'

/** Said where this server has to be restarted, as trying again wouldn't help. */
export const SERVER_RESTART = `This server ${RESTART_TO_TAKE}, so nothing was changed.`

export const behindSays = (why: WhyBehind | undefined): string =>
  why === 'restart' ? SERVER_RESTART : SERVER_BEHIND

export class WriteRejectedError extends Error {
  constructor(
    readonly node: NodeSchemaState,
    readonly database: NodeSchemaState,
    /** Unsaid of a command, and where nothing asked (story 1109). */
    readonly why?: WhyBehind,
  ) {
    super(
      why
        ? behindSays(why)
        : `This server is at schema ${node.version}+${node.revision} but the database is at ` +
            `${database.version}+${database.revision}; writes are refused until it is upgraded.`,
    )
  }
}

/** Editing is paused cluster-wide by an operator; a 409 like any other refused write. */
export class WritesPausedError extends WriteRejectedError {
  constructor(
    node: NodeSchemaState,
    database: NodeSchemaState,
    readonly paused: WritesPaused,
  ) {
    super(node, database)
    this.message = paused.reason
      ? `Editing is paused: ${paused.reason}. Changes are refused until it resumes.`
      : 'Editing is paused. Changes are refused until it resumes.'
  }
}

/** The latest current state. Takes a shared lock where the engine has one, so an upgrade cannot slip between the check and the write. */
export async function currentSchemaState(db: Db, lock = false): Promise<SchemaStateRow> {
  const row = await db.q
    .selectFrom('schema_state')
    .select(['id', 'version', 'revision', 'hash', 'status'])
    .where('status', '=', 'current')
    .orderBy('id', 'desc')
    .limit(1)
    .$if(lock, (q) => q.$call(rowLock(db, 'share')))
    .executeTakeFirst()
  if (!row) throw new Error('schema_state has no current row; the database is not installed.')
  return {
    id: Number(row.id),
    version: String(row.version),
    revision: String(row.revision),
    hash: (row.hash as string | null) ?? null,
    status: String(row.status) as 'prepared' | 'current',
  }
}

/**
 * The state of what has no definitions of its own, such as a command: the database's, wherever a
 * type saved meanwhile takes it (story 1074). A server's own is where its files are.
 */
export async function followingState(db: Db): Promise<NodeSchemaState> {
  const { version, revision } = await currentSchemaState(db)
  return { version, revision, follows: true }
}

function follow(node: NodeSchemaState, current: NodeSchemaState | undefined): void {
  if (!node.follows || !current) return
  node.version = current.version
  node.revision = current.revision
}

/**
 * The current state, held as it is until the transaction ends (story 1046). Read again once it is
 * locked, as the lock may have waited for a later one.
 */
export async function heldSchemaState(tx: Db): Promise<SchemaStateRow> {
  for (;;) {
    const held = await currentSchemaState(tx, true)
    const now = await currentSchemaState(tx)
    if (now.id === held.id) return now
  }
}

interface Noted {
  met: boolean
  within?: Noted
}
const refusals = new AsyncLocalStorage<Noted>()

/** Runs `work`, noting whether a write of its was refused as this server may not write now. */
export async function notingRefusedWrites<T>(
  work: (noted: { readonly met: boolean }) => Promise<T>,
): Promise<T> {
  const noted: Noted = { met: false, within: refusals.getStore() }
  return refusals.run(noted, () => work(noted))
}

const refused = <E extends WriteRejectedError>(error: E): E => {
  for (let noted = refusals.getStore(); noted; noted = noted.within) noted.met = true
  return error
}

/**
 * Called inside every write transaction. Returns the state to stamp on what is written, or throws
 * when the node is behind the database or editing is paused. `lock: false` where the schema's
 * lock is held, or the state may be moved on by the same work.
 */
export async function assertNodeMayWrite(
  db: Db,
  node: NodeSchemaState,
  { lock = true }: { lock?: boolean } = {},
): Promise<SchemaStateRow> {
  const current = await currentSchemaState(db, lock)
  follow(node, current)
  if (compareStates(node, current) < 0) throw refused(await behindError(db, node, current))
  const pausedRow = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', WRITES_PAUSED_KEY)
    .executeTakeFirst()
  const paused = parseWritesPaused(pausedRow?.value)
  if (paused) throw refused(new WritesPausedError(node, current, paused))
  return current
}

/** The refusal of a write by a server that is behind, saying why it is. */
export const behindError = async (
  db: Db,
  node: NodeSchemaState,
  current: NodeSchemaState,
): Promise<WriteRejectedError> =>
  new WriteRejectedError(
    node,
    current,
    node.ofCommand ? undefined : await whyBehind(db, node, manifest.version),
  )

export interface AdvanceOptions {
  version: string
  revision: string
  hash?: string
  status: 'prepared' | 'current'
  by?: string
  /** The release of the server that raised it as it ran; none where a deployment did (story 1066). */
  raisedIn?: string
}

/** Beside a state, by its id: the release of the server that raised it as it ran. */
const RAISED = 'Crombolo.SchemaRaised:'

/** Appends a schema state row. Under `FOR UPDATE` on the previous current row, so it serialises against writers. */
export async function appendSchemaState(db: Db, options: AdvanceOptions): Promise<SchemaStateRow> {
  await lockCurrentState(db)
  await db.q
    .insertInto('schema_state')
    .values({
      version: options.version,
      revision: options.revision,
      hash: options.hash ?? null,
      status: options.status,
      synced_at: DbDate.toDb(new Date()),
      synced_by: options.by ?? null,
    })
    .execute()
  const row = await db.q
    .selectFrom('schema_state')
    .select(['id', 'version', 'revision', 'hash', 'status'])
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow()
  if (options.raisedIn) await putKeyValue(db, `${RAISED}${row.id}`, options.raisedIn)
  return {
    id: Number(row.id),
    version: String(row.version),
    revision: String(row.revision),
    hash: (row.hash as string | null) ?? null,
    status: String(row.status) as 'prepared' | 'current',
  }
}

/**
 * Moves `node` on, in place, over the states that servers of its release or an earlier one raised
 * as they ran, as far as the first that a deployment brought. Those bring no files that it hasn't
 * got (story 1066). Answers whether it moved. docs/schema-as-code.md, "Raised by a server".
 */
export async function followRaised(
  db: Db,
  node: NodeSchemaState,
  release: string,
): Promise<boolean> {
  if (compareStates(node, await currentSchemaState(db)) >= 0) return false
  const states = (await allSchemaStates(db)).filter((state) => state.status === 'current')
  const own = states.findLastIndex((state) => compareStates(state, node) <= 0)
  const rows = await db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where('key', 'like', `${RAISED}%`)
    .execute()
  const raised = new Map(rows.map((row) => [String(row.key), String(row.value)]))
  let to: SchemaStateRow | undefined
  for (const state of states.slice(own + 1)) {
    const by = raised.get(`${RAISED}${state.id}`)
    if (!by || compareVersions(by, release) > 0) break
    to = state
  }
  if (!to) return false
  node.version = to.version
  node.revision = to.revision
  return true
}

/**
 * Why a server at `node` on `release` is behind its database, or undefined where it isn't (story
 * 1109): what running servers raised it follows within seconds, and the rest waits for a restart.
 */
export async function whyBehind(
  db: Db,
  node: NodeSchemaState,
  release: string,
): Promise<WhyBehind | undefined> {
  const current = await currentSchemaState(db)
  if (compareStates(node, current) >= 0) return undefined
  const at = copyOfState(node)
  await followRaised(db, at, release)
  return compareStates(at, current) < 0 ? 'restart' : 'catching-up'
}

/** Key write-back changes the files after they were hashed; the state records the files as they now are. */
export async function updateSchemaStateHash(db: Db, id: number, hash: string): Promise<void> {
  await db.q.updateTable('schema_state').set({ hash }).where('id', '=', id).execute()
}

/** Every state row, oldest first. The table is small: one row per deployment. */
export async function allSchemaStates(db: Db): Promise<SchemaStateRow[]> {
  const rows = await db.q
    .selectFrom('schema_state')
    .select(['id', 'version', 'revision', 'hash', 'status'])
    .orderBy('id')
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    version: String(row.version),
    revision: String(row.revision),
    hash: (row.hash as string | null) ?? null,
    status: String(row.status) as 'prepared' | 'current',
  }))
}

/** The newest prepared state, if an early fix has created one. */
export async function latestPreparedState(db: Db): Promise<SchemaStateRow | undefined> {
  const states = await allSchemaStates(db)
  return states.filter((s) => s.status === 'prepared').at(-1)
}

/**
 * The highest state id a node may read as-of: the newest row at or below its
 * own `(version, revision)`. Undefined when every row is visible to it.
 */
export async function visibleStateIdFor(
  db: Db,
  node: NodeSchemaState,
): Promise<number | undefined> {
  const states = await allSchemaStates(db)
  follow(
    node,
    states.findLast((s) => s.status === 'current'),
  )
  if (states.every((s) => compareStates(s, node) <= 0)) return undefined
  const visible = states.filter((s) => compareStates(s, node) <= 0)
  return visible.at(-1)?.id ?? 0
}

/** Marks a prepared state current — the cut-over. */
export async function makeStateCurrent(db: Db, id: number): Promise<void> {
  await lockCurrentState(db)
  await db.q.updateTable('schema_state').set({ status: 'current' }).where('id', '=', id).execute()
}

/** Locks the current state row where the engine can, so state changes serialise against writers. */
async function lockCurrentState(db: Db): Promise<void> {
  await db.q
    .selectFrom('schema_state')
    .select('id')
    .where('status', '=', 'current')
    .orderBy('id', 'desc')
    .limit(1)
    .$call(rowLock(db, 'update'))
    .execute()
}

/** Where the files a site was last synced from are kept, once a workflow is changed on it. */
export const OLDER_FILES = 'Crombolo.SchemaOlderFiles'

/** Story 1224: the hash of those files, and the state and hash the change left. */
export interface OlderFiles {
  state: number
  from: string
  now: string
}

export async function readOlderFiles(db: Db): Promise<OlderFiles | undefined> {
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', OLDER_FILES)
    .executeTakeFirst()
  return row?.value ? (JSON.parse(String(row.value)) as OlderFiles) : undefined
}

/** Keeps them, or with none forgets them. */
export async function keepOlderFiles(db: Db, kept: OlderFiles | undefined): Promise<void> {
  if (kept) await putKeyValue(db, OLDER_FILES, JSON.stringify(kept))
  else await db.q.deleteFrom('key_value').where('key', '=', OLDER_FILES).execute()
}
