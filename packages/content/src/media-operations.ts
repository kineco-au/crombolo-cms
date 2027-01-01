/**
 * Every media write, once (story 165), as `operations.ts` is for pages: the
 * backoffice and the command line call these, so a write follows the same rules
 * whoever starts it — the actor's permissions, where an item's type may go, and
 * one transaction holding the change, its audit entry, its webhook event and the
 * cache instruction. Files go after the rows they belong to have.
 */

import {
  type DocumentAggregate,
  type DocumentValue,
  IdInUse,
  isNamed,
  type MediaSaved,
  maySharedFields,
  mediaFiles,
  memberMay,
  normaliseUuid,
  ObjectTypes,
  planMediaSave,
  type RollbackPlan,
  reached,
  SYSTEM_MEDIA_TYPE_KEYS,
  SystemNodes,
  valuesAfter,
} from '@crombolo/core'
import {
  appendCacheInstruction,
  askAhead,
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  changeThatBinned,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  type FilesToDelete,
  filesAnswered,
  filesDeleted,
  filesNotNeeded,
  filesOfNodes,
  filesToDelete,
  forgetFiles,
  InvalidParentError,
  isOfType,
  keepBelowInBin,
  MediaAccessRepository,
  MOVED_OUT_OF_BIN,
  movedFrom,
  NodeRepository,
  type NodeRow,
  nodePlaces,
  noteFilesToDelete,
  ofTypes,
  type PageMarkers,
  type RollbackScope,
  ruleOf,
  UnknownLanguageError,
  UnknownPropertyError,
  WorkspaceRefusedError,
  WriteRejectedError,
  withBeforehand,
} from '@crombolo/data'
import { closedInBin, openInBin } from './access-pages.ts'
import { actorName, actorUserKey, type MediaActor } from './actor.ts'
import { branchKeys } from './bin-keys.ts'
import { type InBinAct, InBinError, inBinRefusal } from './in-bin.ts'
import { guardedByKind, type KindGate, type KindWriteTable } from './kind-gate.ts'
import type { Refusal, Result, SelectionResult } from './operations.ts'
import {
  deniedSharedWrite,
  mayChangeMedia,
  mayUseCultures,
  rollbackRefusal,
  SHARED_REFUSAL,
  withoutUntouched,
} from './policy.ts'
import { type MadeChange, NO_PLACE, type RestoreAsChange } from './restore-change.ts'
import { typesAsPlaced } from './types-as-placed.ts'

/** A media item as a save sends it. */
export interface MediaInput {
  key: string
  contentTypeKey: string
  parentKey: string | null
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  /** The member who created it, recorded as its creator (story 196); a member actor is. */
  creatorMemberKey?: string | null
  /**
   * False leaves it following the rule above rather than stamping the defaults
   * that rule sets for new files: for a folder made to hold them (story 198).
   */
  stamp?: boolean
  /** Not asked whether its type may go there: the command line's own import, as it always was. */
  anyPlace?: boolean
}

export type MediaEvent =
  | { type: 'created'; key: string }
  | { type: 'saved'; key: string }
  | { type: 'trashed'; key: string }
  /** `name` is read before it went, since it cannot be read after. */
  | { type: 'deleted'; key: string; name: string | null; fromBin?: boolean }
  /** `binnedFrom`: what it had been in before the bin. */
  | { type: 'restored'; key: string; binnedFrom?: string | null | undefined }
  /** Story 440: every item the emptying deleted, by key. */
  | { type: 'binEmptied'; keys: string[] }
  /** `parentKey`: what it was in before. */
  | { type: 'moved'; key: string; fromBin?: boolean; parentKey?: string | null }
  /** `stood`: where it stood before, for its change to keep. */
  | { type: 'rolledBack'; key: string; versionId: string; stood?: PageMarkers }
  | { type: 'versionDeleted'; key: string }
  /** `parentKey` null: the top level. */
  | { type: 'sorted'; parentKey: string | null }

/** Where a media operation records what it did, inside the change's transaction. */
export interface MediaEventSink {
  record(tx: Db, event: MediaEvent, actor: MediaActor): Promise<void>
  afterCommit?(event: MediaEvent, actor: MediaActor): void
  /**
   * Story 943: puts what is about to be deleted for good, with all below it, in a change of the
   * actor's; false where it records none. `more`: the same act deletes others too, after these.
   */
  removed?(
    tx: Db,
    nodes: readonly NodeRow[],
    actor: MediaActor,
    options: { more: boolean },
  ): Promise<boolean>
}

/** The audit entry a media event writes: the entries the backoffice has always written. Pure. */
export function mediaAuditFor(event: MediaEvent): {
  category: 'media'
  action: string
  entityType: 'Media'
  entityKey: string | null
} {
  const entry = (action: string, key: string | null) => ({
    category: 'media' as const,
    action,
    entityType: 'Media' as const,
    entityKey: key,
  })
  switch (event.type) {
    case 'created':
      return entry('Create', event.key)
    case 'saved':
      return entry('Save', event.key)
    case 'trashed':
      return entry('Trash', event.key)
    case 'deleted':
      return entry('Delete', event.key)
    case 'restored':
      return entry('Restore', event.key)
    case 'binEmptied':
      return entry('EmptyRecycleBin', null)
    case 'moved':
      return entry('Move', event.key)
    case 'rolledBack':
      return entry('Rollback', event.key)
    case 'versionDeleted':
      return entry('DeleteVersion', event.key)
    case 'sorted':
      return entry('Sort', event.parentKey)
  }
}

/** The webhook a media event raises, by Umbraco's alias. Pure. */
export function mediaWebhookFor(
  event: MediaEvent,
): { alias: string; key: string; keys?: string[] } | undefined {
  switch (event.type) {
    case 'created':
    case 'saved':
    case 'rolledBack':
      return { alias: 'Crombolo.MediaSave', key: event.key }
    case 'versionDeleted':
      return undefined
    case 'deleted':
      // Emptying the bin says so once, for every item it took (story 440).
      return event.fromBin ? undefined : { alias: 'Crombolo.MediaDelete', key: event.key }
    // Story 440: as a page's. Out of the bin is a move, as Umbraco raises it.
    case 'trashed':
      return { alias: 'Crombolo.MediaMovedToRecycleBin', key: event.key }
    case 'moved':
    case 'restored':
      return { alias: 'Crombolo.MediaMoved', key: event.key }
    case 'sorted':
      return event.parentKey ? { alias: 'Crombolo.MediaSorted', key: event.parentKey } : undefined
    case 'binEmptied':
      return event.keys.length > 0
        ? { alias: 'Crombolo.MediaEmptiedRecycleBin', key: '', keys: event.keys }
        : undefined
  }
}

/** The whole audit entry a media event writes, with who acted and from where. Pure. */
export function mediaAuditEntryFor(event: MediaEvent, actor: MediaActor) {
  return {
    ...mediaAuditFor(event),
    source: actor.origin.source,
    userKey: actorUserKey(actor),
    userName: actorName(actor),
    ipAddress: actor.origin.ipAddress ?? null,
    forwardedFor: actor.origin.forwardedFor ?? null,
    detail:
      actor.kind === 'member'
        ? `A member${actor.via ? `, through ${actor.via}` : ''} (${actor.member.key})`
        : event.type === 'moved' && event.fromBin
          ? MOVED_OUT_OF_BIN
          : actor.kind === 'system'
            ? (actor.note ?? null)
            : null,
    ...(event.type === 'moved' ? { movedFrom: movedFrom(event) } : {}),
  }
}

/** The cache instruction a media change appends: `{ media: [keys], moved?: [paths] }`. Pure. */
export function mediaChangePayload(change: MediaChange): Record<string, unknown> {
  const keys = [...new Set(change.keys.map(normaliseUuid))]
  const moved = [...new Set(change.moved)]
  return moved.length > 0 ? { media: keys, moved } : { media: keys }
}

export interface MediaOperationsOptions {
  db: Db
  repository?: Omit<DocumentRepositoryOptions, 'kind'>
  events: MediaEventSink
  /** Where a file goes once nothing holds it: an item, a version of one, or a workspace. */
  files?: {
    remove(path: string): Promise<void>
    /** Moves those nothing holds out of reach, for an undo that may want them (story 943). */
    hold?(paths: readonly string[]): Promise<void>
    /** How many it keeps of media deleted before, and deletes them all, answering how many (story 943). */
    kept?(): Promise<number>
    clear?(now: null): Promise<number>
    /** Whether the store has it. */
    holds?(path: string): Promise<boolean>
    /** Runs a transaction; where it fails, takes back the files it placed that `unneeded` answers. */
    whole?<T>(
      write: () => Promise<T>,
      unneeded: (placed: readonly string[]) => Promise<readonly string[]>,
    ): Promise<T>
  }
  /**
   * Told after every committed change, with the items it touched and the old
   * paths of any that moved, for the media cache held in this process.
   */
  onChange?(change: MediaChange): void | Promise<void>
  /** Errors a value's intake throws that are the sender's to fix, as the reason to give. */
  refusalReason?(error: unknown): string | undefined
  /**
   * Where a branch of more than `largeBranch` items is handed, so the request
   * answers at once (story 246): the core job queue, recording who asked.
   */
  background?: (queuedBy: string) => { enqueue(name: string, payload: unknown): Promise<string> }
  /** How many items a branch holds before its trash, restore, move, delete or emptying is queued. */
  largeBranch?: number
  /** How many items emptying the bin deletes in one transaction: `EMPTY_BIN_CHUNK`. */
  emptyBinChunk?: number
  /** Story 684: in Main, the gate a workflow covering media holds every write to. */
  coveredKind?: KindGate
  /** Story 1151: in Main, restoring makes a change of its own; absent, it is written at once. */
  restoring?: RestoreAsChange
}

/** The background jobs that write a large branch (story 246), run by `mediaJobHandlers`. */
export const MEDIA_JOBS = {
  trash: 'media.trash',
  restore: 'media.restore',
  move: 'media.move',
  delete: 'media.delete',
  emptyBin: 'media.emptyBin',
} as const

/** A branch past this many items is written by a background job, not the request. */
export const DEFAULT_LARGE_BRANCH = 5_000

/** How many items emptying the bin deletes in one transaction. */
export const EMPTY_BIN_CHUNK = 5_000

/** Who queued a job, as the job's actor names them in the audit. */
interface QueuedBy {
  name: string
  userKey: string | null
}

/** The actor a queued job writes as: the site, for the person whose request was checked. */
const jobActor = (by: QueuedBy): MediaActor => ({
  kind: 'system',
  name: by.name,
  origin: { source: 'job' },
  ...(by.userKey ? { user: { id: by.userKey, name: by.name } } : {}),
})

/** The handlers for `MEDIA_JOBS`, for the core job owner; each runs the write itself. */
export function mediaJobHandlers(
  media: MediaOperations,
): Map<string, (payload: never, context: { job: JobProgressReporter }) => Promise<void>> {
  const settled = (result: { ok: boolean; reason?: string }) => {
    if (!result.ok) throw new Error(result.reason ?? 'The media change could not be made.')
  }
  /** No longer where it was taken from: a server stopped once it had done it (stories 961, 952). */
  const doneOrGone = (result: { ok: boolean; kind?: string; reason?: string }) => {
    if (result.ok || result.kind !== 'notFound') settled(result)
  }
  return new Map<string, (payload: never, context: { job: JobProgressReporter }) => Promise<void>>([
    [
      MEDIA_JOBS.trash,
      async (p: { keys: string[]; by: QueuedBy }) =>
        settled(await media.trashMany(jobActor(p.by), p.keys, { inline: true })),
    ],
    [
      MEDIA_JOBS.restore,
      async (p: {
        key: string
        targetKey: string | null | undefined
        orTop?: boolean
        by: QueuedBy
      }) =>
        doneOrGone(
          await media.restore(jobActor(p.by), p.key, p.targetKey, {
            inline: true,
            orTop: p.orTop === true,
          }),
        ),
    ],
    [
      MEDIA_JOBS.move,
      async (p: { keys: string[]; targetKey: string | null; by: QueuedBy }) =>
        settled(await media.moveMany(jobActor(p.by), p.keys, p.targetKey, { inline: true })),
    ],
    [
      MEDIA_JOBS.delete,
      async (p: { key: string; fromBin: boolean; permanently?: boolean; by: QueuedBy }) =>
        doneOrGone(
          await media.delete(jobActor(p.by), p.key, {
            fromBin: p.fromBin,
            permanently: p.permanently === true,
            inline: true,
          }),
        ),
    ],
    [
      MEDIA_JOBS.emptyBin,
      async (p: { permanently?: boolean; by: QueuedBy }, { job }) =>
        settled(
          await media.emptyBin(jobActor(p.by), {
            inline: true,
            permanently: p.permanently === true,
            progress: (done, total) => job.progress(done, total),
          }),
        ),
    ],
  ])
}

/** What a job reports while it runs. */
export interface JobProgressReporter {
  progress(done: number, total?: number, note?: string): Promise<void>
}

/** What a media change touched: the items, and the old paths of any whose branch moved with them. */
export interface MediaChange {
  keys: string[]
  moved: string[]
}

const NOT_FOUND = 'The media item could not be found.'
const NOT_IN_BIN = 'The media item is not in the recycle bin'
const NONE_IN_BIN = `${NOT_IN_BIN}.`
interface MediaGone {
  paths: string[]
  kept: string[]
  gone?: NodeRow
  inBin?: false
}
const NO_FILES: MediaGone = { paths: [], kept: [] }

const refuse = (kind: Refusal['kind'], status: number, reason: string): Refusal => ({
  ok: false,
  kind,
  status,
  reason,
})

/** A save the item's languages refuse, thrown so that nothing of it is kept. */
class MediaRefusedError extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.reason)
  }
}

function refusalFrom(error: unknown, extra?: (error: unknown) => string | undefined): Refusal {
  if (error instanceof MediaRefusedError) return error.refusal
  if (
    error instanceof WriteRejectedError ||
    error instanceof WorkspaceRefusedError ||
    error instanceof InBinError
  )
    return refuse('conflict', 409, error.message)
  if (error instanceof InvalidParentError || error instanceof IdInUse)
    return refuse('invalid', 400, error.message)
  if (error instanceof UnknownPropertyError || error instanceof UnknownLanguageError)
    return refuse('invalid', 400, error.message)
  const reason = extra?.(error)
  if (reason) return refuse('invalid', 400, reason)
  throw error
}

type RemovesFiles = Pick<NonNullable<MediaOperationsOptions['files']>, 'remove' | 'hold'>

/** Removes those nothing holds any more: a copy, a workspace or another language may (story 581). */
async function removeUnheldFiles(
  db: Db,
  files: RemovesFiles,
  paths: readonly string[],
  nodeIds: readonly number[] = [],
): Promise<string[]> {
  if (paths.length === 0) return []
  const gone = await filesNotNeeded(db, paths, nodeIds)
  for (const path of gone) await files.remove(path)
  await forgetFiles(db, gone)
  return gone
}

async function deleteNotedFiles(db: Db, files: RemovesFiles, left: FilesToDelete): Promise<void> {
  await reached('media:files-to-delete')
  if (left.keep && files.hold) await files.hold(left.paths)
  else await removeUnheldFiles(db, files, left.paths)
  await filesDeleted(db, left)
}

/** Deletes the files of a deletion a server stopped after (story 961); one that can't be stays noted. */
export async function finishDeletingFiles(
  db: Db,
  files: RemovesFiles & Required<Pick<RemovesFiles, 'hold'>>,
): Promise<void> {
  for (const left of await filesToDelete(db))
    await deleteNotedFiles(db, files, left).catch(() => {})
}

export type MediaOperations = ReturnType<typeof createMediaOperations>

/**
 * Story 684: each media write as a workflow covering media reads it. The recycle bin's own
 * (restoring, deleting from it, emptying it) is Main's alone, as a page's is (story 669).
 */
const MEDIA_WRITES: KindWriteTable = {
  create: (input: MediaInput) => ({
    key: input.key,
    name: input.variants[0]?.name,
    does: 'make',
  }),
  save: (key: string, input: Omit<MediaInput, 'key'>) => ({
    key,
    name: input.variants[0]?.name,
    does: 'change',
  }),
  checkCreate: (input: Pick<MediaInput, 'variants'>) => ({
    key: null,
    name: input.variants[0]?.name,
    does: 'make',
    checkOnly: true,
  }),
  checkSave: (key: string, input: Omit<MediaInput, 'key'>) => ({
    key,
    name: input.variants[0]?.name,
    does: 'change',
    checkOnly: true,
  }),
  trash: (key: string) => ({ key, does: 'delete' }),
  trashMany: (keys: readonly string[]) => ({ key: keys[0] ?? null, does: 'delete' }),
  delete: (key: string, deleting?: { fromBin?: boolean }) =>
    deleting?.fromBin ? undefined : { key, does: 'delete' },
  move: (key: string) => ({ key, does: 'move' }),
  moveMany: (keys: readonly string[]) => ({ key: keys[0] ?? null, does: 'move' }),
  rollback: (key: string) => ({ key, does: 'change' }),
  deleteVersion: (key: string) => ({ key, does: 'delete', mainOnly: true }),
  sort: (parentKey: string | null) => ({ key: parentKey, does: 'move' }),
  sortChildrenBy: (parentKey: string | null) => ({ key: parentKey, does: 'move' }),
}

export function createMediaOperations(options: MediaOperationsOptions) {
  const { db, events } = options
  const repo = new DocumentRepository(db, { ...options.repository, kind: 'media' })
  // Story 436: a key the workspace holds its own of answers its own.
  const nodes = new NodeRepository(db, { workspace: options.repository?.workspace })
  const types = typesAsPlaced(db, 'media', options.repository?.workspace)
  const nodeId = options.repository?.nodeId

  const mayWrite = (at: Db) =>
    assertNodeMayWrite(at, options.repository?.nodeState ?? BASELINE_NODE_STATE)

  const whole = <T>(write: () => Promise<T>): Promise<T> =>
    options.files?.whole ? options.files.whole(write, unsaved) : write()
  /** The placed files nothing saved names: a write may be in though its connection was lost. */
  const unsaved = async (placed: readonly string[]): Promise<string[]> => {
    const access = new MediaAccessRepository(db)
    const out: string[] = []
    for (const src of await filesNotNeeded(db, placed))
      if (!(await access.inAnyValue(src))) out.push(src)
    return out
  }

  /**
   * The change, its events and the cache instruction in one transaction
   * (stories 171, 174). The instruction names the items touched, and the old
   * paths of any that moved, so each server drops only those (story 197).
   */
  const commit = async <T>(
    actor: MediaActor,
    write: (tx: DocumentRepository, txDb: Db) => Promise<T>,
    announce: (result: T) => readonly MediaEvent[],
    touched: (result: T, events: readonly MediaEvent[]) => MediaChange = (_, said) => ({
      keys: said.flatMap((e) => ('key' in e ? [e.key] : [])),
      moved: [],
    }),
    /** Those that must not be in the recycle bin by now. */
    out: readonly string[] = [],
  ): Promise<T> => {
    const recorded: MediaEvent[] = []
    let change: MediaChange | undefined
    // Only the transaction: what is told of it after runs once the files are an item's.
    const result = await whole(() =>
      repo.atomically(async (tx, txDb) => {
        await mayWrite(txDb)
        await assertOut(tx, txDb, actor, out)
        const written = await write(tx, txDb)
        const said = announce(written)
        if (said.length > 0) {
          change = touched(written, said)
          await appendCacheInstruction(txDb, {
            kind: 'content',
            payload: mediaChangePayload(change),
            by: nodeId,
          })
        }
        for (const event of said) {
          await events.record(txDb, event, actor)
          recorded.push(event)
        }
        return written
      }),
    )
    for (const event of recorded) events.afterCommit?.(event, actor)
    if (change) await options.onChange?.(change)
    return result
  }
  /** The keys, and the old paths of branches that moved: what a move, trash or delete touched. */
  const largeBranch = options.largeBranch ?? DEFAULT_LARGE_BRANCH

  /** How many items these branches hold, roots included; `own` leaves out a workspace's in Main's. */
  const branchSize = async (rows: readonly NodeRow[], own = false): Promise<number> => {
    let total = 0
    for (const row of rows) {
      const counted = await db.q
        .selectFrom('node')
        .select((eb) => eb.fn.countAll().as('n'))
        .where((eb) => eb.or([eb('id', '=', row.id), eb('path', 'like', `${row.path},%`)]))
        .$if(own && row.workspaceId === null, (q) => q.where('workspace_id', 'is', null))
        .execute()
      total += Number(counted[0]?.n ?? 0)
    }
    return total
  }

  /** Queues a large branch's write, or undefined when it is small enough to make now. */
  const queueWhenLarge = async (
    actor: MediaActor,
    rows: readonly NodeRow[],
    inline: boolean | undefined,
    job: string,
    payload: Record<string, unknown>,
  ): Promise<string | undefined> => {
    if (inline || !options.background || rows.length === 0) return undefined
    if ((await branchSize(rows)) <= largeBranch) return undefined
    await mayWrite(db)
    await askAhead(db, rows, job === MEDIA_JOBS.move)
    const by: QueuedBy = { name: actorName(actor), userKey: actorUserKey(actor) }
    return options.background(by.name).enqueue(job, { ...payload, by })
  }

  const branches = (rows: readonly NodeRow[]): MediaChange => ({
    keys: rows.map((row) => row.key),
    moved: rows.map((row) => row.path),
  })

  const userIdOf = async (actor: MediaActor): Promise<number | undefined> => {
    if (actor.kind !== 'user') return undefined
    const rows = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', actor.principal.id)
      .execute()
    return rows[0] ? Number(rows[0].id) : undefined
  }

  /** Media of Main's, or made in the workspace these write to. */
  const isMedia = (node: NodeRow) =>
    isOfType(node, ObjectTypes.Media, options.repository?.workspace)

  /** A media item and its media ancestors' keys, root first. */
  const placeOf = async (key: string) => {
    const node = await nodes.byKey(key)
    if (!node || !isMedia(node)) return undefined
    const ids = node.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0)
    const byId = new Map((await nodes.byIds(ids)).map((row) => [row.id, row]))
    const chain = ids.flatMap((id) => {
      const row = byId.get(id)
      return row && isMedia(row) ? [row.key] : []
    })
    return { node, chain }
  }

  /** A parent's media children, by key: what sorting them all touched. */
  const childKeys = async (parentKey: string | null): Promise<string[]> => {
    const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return []
    const rows = await db.q
      .selectFrom('node')
      .select('unique_id')
      .where('parent_id', '=', parentId)
      .where(ofTypes([ObjectTypes.Media], options.repository?.workspace))
      .execute()
    return rows.map((row) => normaliseUuid(String(row.unique_id)))
  }

  /**
   * Whether a member may change `key` under the media permissions (story 196):
   * its own write policy, else the nearest rule's write groups. Never the root
   * or the bin. With `branch`, every item below it must pass too, so trashing
   * or moving a folder cannot take another member's files with it.
   */
  const memberPermits = async (
    actor: MediaActor & { kind: 'member' },
    key: string | 'root' | 'bin',
    branch: boolean,
  ): Promise<boolean> => {
    if (key === 'root' || key === 'bin') return false
    const node = await nodes.byKey(key)
    if (!node || node.objectType !== ObjectTypes.Media || node.trashed) return false
    const access = new MediaAccessRepository(db)
    const writable = async (itemKey: string) => {
      const item = await access.itemAccess(itemKey)
      const rule = await access.ruleFor(itemKey)
      return item ? memberMay('write', item, rule ? ruleOf(rule) : undefined, actor.member) : false
    }
    if (!(await writable(key))) return false
    if (!branch) return true
    for (const below of await nodes.descendants(node, [ObjectTypes.Media]))
      if (!(await writable(below.key))) return false
    return true
  }

  /**
   * Whether the actor may change media at `key`, the root or the bin; a user or
   * a member is checked. `branch` when the change carries everything below `key`.
   */
  const permits = async (
    actor: MediaActor,
    key: string | 'root' | 'bin',
    { branch = false }: { branch?: boolean } = {},
  ): Promise<boolean> => {
    if (actor.kind === 'member') return memberPermits(actor, key, branch)
    if (actor.kind !== 'user') return true
    if (key === 'root' || key === 'bin') return mayChangeMedia(actor.principal, key)
    const place = await placeOf(key)
    if (!place) return mayChangeMedia(actor.principal, [])
    if (!mayChangeMedia(actor.principal, place.chain, place.node.trashed)) return false
    // Story 890: in a workspace, where the workspace has it too.
    const workspace = options.repository?.workspace
    if (workspace === undefined) return true
    const there = (await nodePlaces(db, [place.node], workspace)).get(place.node.id)
    return there !== undefined && mayChangeMedia(actor.principal, there.chain, there.trashed)
  }
  const forbidden = () => refuse('forbidden', 403, 'You may not do that to this media item.')

  /** Why the first of these in the recycle bin is left as it is (story 1150). */
  const inBinWords = async (
    actor: MediaActor,
    keys: readonly string[],
    act?: InBinAct,
    on: DocumentRepository = repo,
    onDb: Db = db,
  ): Promise<string | undefined> => {
    if (keys.length === 0) return undefined
    const workspace = options.repository?.workspace
    const byKey = new Map((await on.nodes.byKeys(keys)).map((node) => [node.key, node]))
    const found = keys.flatMap((key) => byKey.get(normaliseUuid(key)) ?? [])
    const mayName = async (key: string) => {
      if (actor.kind !== 'user') return actor.kind !== 'member'
      const node = await on.nodes.byKey(key)
      const place = node && (await nodePlaces(onDb, [node], workspace)).get(node.id)
      return place !== undefined && mayChangeMedia(actor.principal, place.chain, place.trashed)
    }
    return inBinRefusal(on, found, mayName, act)
  }
  const binRefusal = async (actor: MediaActor, keys: readonly string[], act?: InBinAct) => {
    const why = await inBinWords(actor, keys, act)
    return why ? refuse('conflict', 409, why) : undefined
  }
  /** The same, asked again under the lock. */
  const assertOut = async (
    tx: DocumentRepository,
    txDb: Db,
    actor: MediaActor,
    keys: readonly string[],
    act?: InBinAct,
  ): Promise<void> => {
    const why = await inBinWords(actor, keys, act, tx, txDb)
    if (why) throw new InBinError(why)
  }
  /** What a deletion for good may take: a workspace nothing that is in a bin. */
  const removing: InBinAct = options.repository?.workspace === undefined ? 'remove' : 'change'

  /** Where an item of this type may go; the system acts on what was already decided. */
  const placement = async (actor: MediaActor, typeKey: string, parentKey: string | null) =>
    // What is no media item is left to be told of as not there, and not named (story 1292).
    actor.kind === 'system' || (parentKey && !(await placeOf(parentKey)))
      ? undefined
      : (await types()).placementRefusal(typeKey, parentKey)
  const typeOf = async (key: string): Promise<string | undefined> => {
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('node as t', 't.id', 'c.content_type_id')
      .select('t.unique_id')
      .where('n.unique_id', '=', normaliseUuid(key))
      .execute()
    return rows[0] ? normaliseUuid(String(rows[0].unique_id)) : undefined
  }

  /** The files a branch's items are served from, in every language, read before its rows go (story 246). */
  const filesIn = (root: NodeRow): Promise<string[]> => filesOfNodes(db, { branch: root })
  const removeFiles = async (
    paths: readonly string[],
    nodeIds: readonly number[] = [],
  ): Promise<string[]> =>
    options.files ? removeUnheldFiles(db, options.files, paths, nodeIds) : []
  const deleteFiles = async (left: FilesToDelete) => {
    if (options.files) await deleteNotedFiles(db, options.files, left)
  }
  const finishDeleting = async () => {
    if (options.files)
      for (const left of await filesToDelete(db)) await deleteFiles(left).catch(() => {})
  }
  /** A deletion with its files, which are noted in its transaction and go once it has committed. */
  const commitDeleting = async <T extends { paths: readonly string[]; kept: readonly string[] }>(
    actor: MediaActor,
    write: (tx: DocumentRepository, txDb: Db) => Promise<T>,
    announce: (result: T) => readonly MediaEvent[],
    touched: (result: T) => MediaChange,
  ): Promise<T> => {
    let left: FilesToDelete[] = []
    const result = await commit(
      actor,
      async (tx, txDb) => {
        const done = await write(tx, txDb)
        left = []
        if (options.files)
          for (const [paths, keep] of [
            [done.paths, false],
            [done.kept, true],
          ] as const)
            if (paths.length > 0) left.push(await noteFilesToDelete(txDb, paths, { keep }))
        return done
      },
      announce,
      touched,
    )
    for (const each of left) await deleteFiles(each)
    return result
  }
  /**
   * Those of these, about to be deleted for good, that an undo may bring back: in the change that
   * moved them to the recycle bin, or in one of their own.
   */
  const undoable = async (
    actor: MediaActor,
    tx: DocumentRepository,
    txDb: Db,
    roots: readonly NodeRow[],
    more = false,
  ): Promise<ReadonlySet<number>> => {
    const own: NodeRow[] = []
    const out = new Set<number>()
    if (options.repository?.workspace !== undefined) return out
    for (const node of roots) {
      if (node.objectType !== ObjectTypes.Media) continue
      if (node.trashed && (await changeThatBinned(txDb, tx.nodes, node))) out.add(node.id)
      else own.push(node)
    }
    if (own.length > 0 && (await events.removed?.(txDb, own, actor, { more })))
      for (const { id } of own) out.add(id)
    return out
  }
  /** Their files, by whether an undo may want them. */
  const filesOf = async (
    txDb: Db,
    roots: readonly NodeRow[],
    kept: ReadonlySet<number>,
  ): Promise<{ paths: string[]; kept: string[] }> => {
    const out = { paths: [] as string[], kept: [] as string[] }
    for (const node of roots)
      out[kept.has(node.id) ? 'kept' : 'paths'].push(
        ...(await filesOfNodes(txDb, { branch: node })),
      )
    return out
  }
  /** A workspace keeps the current file alone; in Main a replaced one is its versions' (story 846). */
  const dropReplaced = async (was: readonly DocumentValue[], now: DocumentAggregate) => {
    if (options.repository?.workspace === undefined) return
    const kept = new Set(mediaFiles(now.values).map((file) => file.src))
    const node = await nodes.byKey(now.key)
    await removeFiles(
      mediaFiles(was).flatMap((file) => (kept.has(file.src) ? [] : [file.src])),
      node ? [node.id] : [],
    )
  }

  /** Those of these files the site has no more: replaced before its versions kept them (story 846). */
  const goneFiles = async (paths: readonly string[]): Promise<string[]> => {
    const answered = await filesAnswered(db, paths, options.repository?.workspace)
    const out: string[] = []
    for (const src of new Set(paths))
      if (!answered.has(src) || (await options.files?.holds?.(src)) === false) out.push(src)
    return out
  }

  /** An earlier version of an item, and what bringing it back writes; or why it is refused. */
  const restoring = async (
    actor: MediaActor,
    key: string,
    versionId: string,
    asked: Pick<RollbackScope, 'cultures'>,
  ): Promise<Result<{ plan: RollbackPlan; scope: RollbackScope }>> => {
    const before = await repo.byKey(key)
    if (!before) return refuse('notFound', 404, NOT_FOUND)
    if (!(await permits(actor, key))) return forbidden()
    const binned = await binRefusal(actor, [key])
    if (binned) return binned
    const version = await repo.atVersion(versionId)
    if (!version || version.document.key !== before.key)
      return refuse('notFound', 404, 'The version could not be found.')
    const { cultures } = asked
    const type = await repo.mediaTypeLanguages({ key })
    // Story 921: one from before the type varied leaves each language's name as it is.
    const kept = !type || Object.keys(await repo.namesAt(versionId)).length > 0
    const then = new Map(
      (kept ? version.document : before).variants.map((v) => [
        v.culture?.toLowerCase() ?? null,
        v.name,
      ]),
    )
    const absent = cultures?.filter((iso) => !type || !isNamed(then.get(iso.toLowerCase())))
    if (absent?.length) return refuse('invalid', 400, `It was not in ${absent.join(', ')} then.`)
    if (type && !cultures && ![...then.keys()].includes(null)) {
      const names = before.variants.map((v) => ({
        ...v,
        name: then.get(v.culture?.toLowerCase() ?? null) ?? '',
      }))
      const planned = planMediaSave(type, { variants: names, values: [] }, before)
      if ('refused' in planned) return refuse('invalid', 400, planned.refused)
    }
    const scope: RollbackScope = {
      ...(cultures ? { cultures } : {}),
      gone: await goneFiles(mediaFiles(version.document.values).map((file) => file.src)),
    }
    const plan = await repo.rollbackPlan(versionId, scope)
    if (!plan) return refuse('notFound', 404, 'The version could not be found.')
    if (actor.kind === 'user') {
      const barred = plan.cultures.filter((iso) => !mayUseCultures(actor.principal, [iso]))
      if (barred.length > 0) return refuse('forbidden', 403, rollbackRefusal(barred, asked))
      if (plan.shared && type && !maySharedFields(actor.principal.groups))
        return refuse('forbidden', 403, SHARED_REFUSAL)
    }
    return { ok: true, plan, scope }
  }

  /** A save as an item's languages take it, or thrown as a refusal; undefined where it does not vary. */
  const inLanguages = async (
    tx: DocumentRepository,
    actor: MediaActor,
    of: { key: string } | { typeKey: string },
    input: Pick<MediaInput, 'values' | 'variants'>,
    before?: DocumentAggregate,
  ): Promise<MediaSaved | undefined> => {
    const type = await tx.mediaTypeLanguages(of)
    if (!type) return undefined
    const lacking = await tx.unknownLanguage(of, input)
    if (lacking) throw new MediaRefusedError(refuse('invalid', 400, lacking.message))
    const sent =
      before && actor.kind === 'user' ? withoutUntouched(actor.principal, input, before) : input
    const plan = () => {
      const saved = planMediaSave(type, sent, before)
      if ('refused' in saved) throw new MediaRefusedError(refuse('invalid', 400, saved.refused))
      return saved
    }
    if (actor.kind !== 'user') return plan()
    const barred = (cultures: ReadonlyArray<string | null>) => {
      const refused = [...new Set(cultures)].filter(
        (iso) => iso !== null && !mayUseCultures(actor.principal, [iso]),
      )
      if (refused.length > 0)
        throw new MediaRefusedError(
          refuse('forbidden', 403, `You may not edit ${refused.join(', ')}, so nothing was saved.`),
        )
    }
    barred([...sent.variants, ...sent.values].map((each) => each.culture))
    const saved = plan()
    barred(saved.touched)
    const denied = before && deniedSharedWrite(actor.principal, before, valuesAfter(saved, before))
    if (denied)
      throw new MediaRefusedError(
        refuse('forbidden', 403, `You may not change "${denied}": every language shares it.`),
      )
    return saved
  }

  /**
   * Empties the bin a chunk at a time, deepest first, each chunk a transaction of
   * its own and its files removed once it has committed: a background job's way,
   * so no transaction holds a hundred thousand rows (story 246). Each chunk asks again
   * whether its root is still in the bin, and leaves one restored since (story 961).
   * What a workspace made there is in no chunk, so it is kept as what it is in goes (story 1132).
   */
  const emptyInChunks = async (
    actor: MediaActor,
    roots: readonly NodeRow[],
    progress: (done: number, total: number) => Promise<void>,
    {
      permanently = false,
      whole = true,
      deleted = [],
      first: before,
      each = false,
    }: {
      permanently?: boolean
      whole?: boolean
      deleted?: string[]
      first?: (tx: Db, key: string) => Promise<void>
      each?: boolean
    } = {},
  ): Promise<string[]> => {
    const total = await branchSize(roots, true)
    const keys: string[] = []
    let done = 0
    let recorded = false
    for (const root of roots) {
      let keeps = false
      for (let first = true; ; first = false) {
        const chunk = await commitDeleting(
          actor,
          async (tx, txDb) => {
            const now = await tx.nodes.byId(root.id)
            if (!now?.trashed) return { root, rows: [], last: false, paths: [], kept: [] }
            if (first) {
              await before?.(txDb, now.key)
              const binned = await changeThatBinned(txDb, tx.nodes, now)
              if (binned) await keepBelowInBin(txDb, tx, now)
              const undone = (await undoable(actor, tx, txDb, [now], true)).has(now.id)
              keeps = undone && !permanently
              recorded ||= undone && !binned
            }
            const rows = await txDb.q
              .selectFrom('node as n')
              .select(['n.id', 'n.unique_id'])
              .where((eb) =>
                eb.or([eb('n.id', '=', now.id), eb('n.path', 'like', `${now.path},%`)]),
              )
              .$if(now.workspaceId === null, (q) => q.where('n.workspace_id', 'is', null))
              .orderBy('n.level', 'desc')
              .orderBy('n.id')
              .limit(options.emptyBinChunk ?? EMPTY_BIN_CHUNK)
              .execute()
            const ids = rows.map((row) => Number(row.id))
            const files = await filesOfNodes(txDb, { ids })
            await tx.deleteNodes(ids)
            return {
              root: now,
              rows,
              last: ids.includes(now.id),
              paths: keeps ? [] : files,
              kept: keeps ? files : [],
            }
          },
          ({ root, last }): MediaEvent[] =>
            last
              ? [{ type: 'deleted', key: root.key, name: root.text ?? null, fromBin: !each }]
              : [],
          ({ root }) => branches([root]),
        )
        if (chunk.rows.length === 0) break
        keys.push(...chunk.rows.map((row) => normaliseUuid(String(row.unique_id))))
        done += chunk.rows.length
        await progress(done, total)
        if (chunk.last) {
          deleted.push(root.key)
          break
        }
      }
    }
    if (whole || recorded)
      await commit(
        actor,
        async (_, txDb) => recorded && (await events.removed?.(txDb, [], actor, { more: false })),
        (): MediaEvent[] =>
          whole ? [{ type: 'binEmptied', keys: deleted.length > 0 ? keys : [] }] : [],
      )
    return deleted
  }

  /** Every item checked before any is written: the reasons each one cannot be moved there. */
  const moveBlockers = async (
    actor: MediaActor,
    targets: readonly NodeRow[],
    target: NodeRow | undefined,
  ) => {
    const blocked: Array<{ key: string; reasons: string[] }> = []
    for (const node of targets) {
      const reasons: string[] = []
      if (target && (await repo.whyNotInto(target, node)) === 'below-itself')
        reasons.push('A media item cannot move below itself.')
      const type = await typeOf(node.key)
      const misplaced = type ? await placement(actor, type, target?.key ?? null) : undefined
      if (misplaced) reasons.push(misplaced)
      if (reasons.length > 0) blocked.push({ key: node.key, reasons })
    }
    return blocked
  }

  /** The items the actor may not change, as one refusal naming each. */
  const deniedOf = async (
    actor: MediaActor,
    found: readonly NodeRow[],
    reason: string,
  ): Promise<(Refusal & { blocked: Array<{ key: string; reasons: string[] }> }) | undefined> => {
    const blocked: Array<{ key: string; reasons: string[] }> = []
    for (const node of found)
      if (!(await permits(actor, node.key, { branch: true })))
        blocked.push({ key: node.key, reasons: [reason] })
    if (blocked.length === 0) return undefined
    return {
      ...refuse(
        'forbidden',
        403,
        `You may not change ${blocked.length} of ${found.length} item(s), so nothing was changed.`,
      ),
      blocked,
    }
  }

  const nodesFor = async (keys: readonly string[]): Promise<NodeRow[] | Refusal> => {
    const out: NodeRow[] = []
    for (const key of keys) {
      const node = await nodes.byKey(key)
      if (!node || !isMedia(node)) return refuse('notFound', 404, NOT_FOUND)
      if (!out.some((seen) => seen.id === node.id)) out.push(node)
    }
    return out
  }

  type NewMedia = Pick<MediaInput, 'contentTypeKey' | 'parentKey' | 'values' | 'anyPlace'>
  /** Why an item may not be made, before anything is written. */
  const createRefusal = async (
    actor: MediaActor,
    input: NewMedia,
  ): Promise<Refusal | undefined> => {
    if (!(await permits(actor, input.parentKey ?? 'root'))) return forbidden()
    const deleted =
      actor.kind === 'system'
        ? undefined
        : await (await types()).deletedRefusal(input.contentTypeKey, options.repository?.workspace)
    if (deleted) return refuse('invalid', 400, deleted)
    const misplaced = input.anyPlace
      ? undefined
      : await placement(actor, input.contentTypeKey, input.parentKey)
    if (misplaced) return refuse('invalid', 400, misplaced)
    const unknown = await repo.unknownProperty(
      { typeKey: input.contentTypeKey },
      input.values.map((v) => v.alias),
    )
    return unknown && refuse('invalid', 400, unknown.message)
  }
  /** Why an item may not be saved, before anything is written. */
  const saveRefusal = async (
    actor: MediaActor,
    key: string,
    values: MediaInput['values'],
  ): Promise<Refusal | undefined> => {
    if (!(await permits(actor, key))) return forbidden()
    const binned = await binRefusal(actor, [key])
    if (binned) return binned
    const unknown = await repo.unknownProperty(
      { key },
      values.map((v) => v.alias),
    )
    return unknown && refuse('invalid', 400, unknown.message)
  }

  const operations = {
    /** Whether `create` would take this, writing nothing (story 845). */
    async checkCreate(
      actor: MediaActor,
      input: NewMedia & Pick<MediaInput, 'variants'>,
    ): Promise<Result> {
      const refused = await createRefusal(actor, input)
      if (refused) return refused
      try {
        await inLanguages(repo, actor, { typeKey: input.contentTypeKey }, input)
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** Whether `save` would take this, writing nothing (story 845). */
    async checkSave(
      actor: MediaActor,
      key: string,
      input: Omit<MediaInput, 'key'>,
    ): Promise<Result> {
      const before = await repo.byKey(key)
      if (!before) return refuse('notFound', 404, NOT_FOUND)
      const refused = await saveRefusal(actor, key, input.values)
      if (refused) return refused
      try {
        await inLanguages(repo, actor, { key }, input, before)
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async create(actor: MediaActor, input: MediaInput): Promise<Result<{ key: string }>> {
      const refused = await createRefusal(actor, input)
      if (refused) return refused
      try {
        const userId = await userIdOf(actor)
        const { creatorMemberKey, stamp, anyPlace: _, ...fields } = input
        const creator = actor.kind === 'member' ? actor.member.key : (creatorMemberKey ?? null)
        const write = async (tx: DocumentRepository, txDb: Db) => {
          const saved = await inLanguages(tx, actor, { typeKey: input.contentTypeKey }, fields)
          const doc = await tx.create({ ...fields, ...saved, componentKey: null, userId })
          // What the folder above says files created in it get: in a workspace, as it is published.
          const workspace = options.repository?.workspace
          const access = new MediaAccessRepository(txDb, { workspace })
          if (workspace !== undefined) {
            if (stamp === false)
              await access.setItemAccess(doc.key, { readPolicy: 'inherit', writePolicy: 'inherit' })
            await access.setCreator(doc.key, creator)
          } else if (
            stamp === false ||
            input.contentTypeKey.toLowerCase() === SYSTEM_MEDIA_TYPE_KEYS.Folder
          )
            await access.setCreator(doc.key, creator)
          else await access.stampNew(doc.key, creator)
          return doc
        }
        const created = await commit(actor, write, (doc) => [{ type: 'created', key: doc.key }])
        return { ok: true, key: created.key }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** Saves an item's values and names; its type and place stay as they are. */
    async save(actor: MediaActor, key: string, input: Omit<MediaInput, 'key'>): Promise<Result> {
      const before = await repo.byKey(key)
      if (!before) return refuse('notFound', 404, NOT_FOUND)
      const refused = await saveRefusal(actor, key, input.values)
      if (refused) return refused
      try {
        const userId = await userIdOf(actor)
        let was: readonly DocumentValue[] = []
        const updated = await commit(
          actor,
          async (tx) => {
            const now = await tx.byKey(key)
            if (!now) return undefined
            was = now.values
            const saved = await inLanguages(tx, actor, { key }, input, now)
            return tx.update({
              ...input,
              ...saved,
              key,
              contentTypeKey: before.contentTypeKey,
              parentKey: before.parentKey,
              componentKey: null,
              userId,
            })
          },
          (doc) => (doc ? [{ type: 'saved', key }] : []),
          undefined,
          [key],
        )
        if (!updated) return refuse('notFound', 404, NOT_FOUND)
        await dropReplaced(was, updated)
        return { ok: true }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** What bringing an earlier version back would do, writing nothing (story 846). */
    async rollbackPlan(
      actor: MediaActor,
      key: string,
      versionId: string,
      scope: Pick<RollbackScope, 'cultures'> = {},
    ): Promise<Result<{ plan: RollbackPlan }>> {
      const planned = await restoring(actor, key, versionId, scope)
      return planned.ok ? { ok: true, plan: planned.plan } : planned
    },

    /**
     * An earlier version of an item brought back, whole or in some languages (story 846): its
     * file with its crops and focal point, its names and its words. A file no longer held
     * leaves the one the item has.
     */
    async rollback(
      actor: MediaActor,
      key: string,
      versionId: string,
      scope: Pick<RollbackScope, 'cultures'> = {},
    ): Promise<Result<{ plan: RollbackPlan }>> {
      const planned = await restoring(actor, key, versionId, scope)
      if (!planned.ok) return planned
      try {
        const userId = await userIdOf(actor)
        let was: readonly DocumentValue[] = []
        let stood: PageMarkers | undefined
        const done = await commit(
          actor,
          async (tx) => {
            was = (await tx.byKey(key))?.values ?? []
            stood = await tx.eventMarkers(key)
            return tx.rollback(versionId, { scope: planned.scope, userId })
          },
          (doc) => (doc ? [{ type: 'rolledBack', key, versionId, stood }] : []),
          undefined,
          [key],
        )
        if (!done) return refuse('notFound', 404, 'The version could not be found.')
        await dropReplaced(was, done)
        return { ok: true, plan: planned.plan }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    /** What someone may do with an item's versions. */
    async may(actor: MediaActor, key: string): Promise<{ restore: boolean; delete: boolean }> {
      if ((await nodes.byKey(key))?.trashed) return { restore: false, delete: false }
      return {
        restore: await permits(actor, key),
        delete:
          options.repository?.workspace === undefined &&
          (await permits(actor, key, { branch: true })),
      }
    },

    /**
     * The files an earlier version shows that the site still has, and whether each goes with it;
     * undefined when it is no version of the item.
     */
    async versionFiles(
      key: string,
      versionId: string,
    ): Promise<Array<{ src: string; goes: boolean }> | undefined> {
      const version = await repo.atVersion(versionId)
      if (version?.document.key !== normaliseUuid(key)) return undefined
      const files = [...new Set(mediaFiles(version.document.values).map((file) => file.src))]
      const gone = await goneFiles(files)
      const held = files.filter((src) => !gone.includes(src))
      const node = await nodes.byKey(version.document.key)
      const going = await filesNotNeeded(
        db,
        held,
        node ? [node.id] : [],
        await repo.valuesOnlyIn(versionId),
      )
      return held.map((src) => ({ src, goes: going.includes(src) }))
    },

    /** One earlier version deleted for good, with each file only it held (story 846). */
    async deleteVersion(
      actor: MediaActor,
      key: string,
      versionId: string,
    ): Promise<Result<{ removed: string[] }>> {
      const node = await nodes.byKey(key)
      if (!node || node.objectType !== ObjectTypes.Media) return refuse('notFound', 404, NOT_FOUND)
      if (!(await permits(actor, key, { branch: true }))) return forbidden()
      if (options.repository?.workspace !== undefined)
        return refuse('invalid', 400, 'An earlier version is deleted in Main.')
      const binned = await binRefusal(actor, [key])
      if (binned) return binned
      const version = await repo.atVersion(versionId)
      if (version?.document.key !== node.key)
        return refuse('notFound', 404, 'The version could not be found.')
      const files = mediaFiles(version.document.values).map((file) => file.src)
      const done = await commit(
        actor,
        (tx) => tx.deleteVersion(versionId),
        (result) => (result.status === 'deleted' ? [{ type: 'versionDeleted', key }] : []),
        undefined,
        [key],
      ).catch((error: unknown) => refusalFrom(error, options.refusalReason))
      if ('ok' in done) return done
      if (done.status === 'current')
        return refuse('conflict', 409, 'This is the current version, so it stays.')
      if (done.status === 'held')
        return refuse(
          'conflict',
          409,
          `${done.workspaces.join(', ')} started from this version. Publish or discard it first.`,
        )
      if (done.status !== 'deleted')
        return refuse('notFound', 404, 'The version could not be found.')
      return { ok: true, removed: await removeFiles(files, [node.id]) }
    },

    async trash(actor: MediaActor, key: string): Promise<Result<{ queued?: string }>> {
      const result = await operations.trashMany(actor, [key])
      if (!result.ok) return result
      return result.queued ? { ok: true, queued: result.queued } : { ok: true }
    },

    /**
     * Moves several items to the recycle bin in one transaction, every one
     * checked first. One already there is unchanged; one below another in the
     * selection goes with it.
     */
    async trashMany(
      actor: MediaActor,
      keys: readonly string[],
      many: { dryRun?: boolean; inline?: boolean } = {},
    ): Promise<SelectionResult> {
      const found = await nodesFor(keys)
      if (!Array.isArray(found)) return found
      const denied = await deniedOf(actor, found, 'You may not delete this media item.')
      if (denied) return denied
      const places = await repo.placesOf(found)
      const there = (node: NodeRow) => places.get(node.id)?.binned === true
      // What Main binned is not a workspace's to bin; what is there already is unchanged.
      const mains = found.filter((node) => there(node) && !places.get(node.id)?.binnedHere)
      const binned =
        options.repository?.workspace === undefined
          ? undefined
          : await binRefusal(
              actor,
              mains.map((node) => node.key),
            )
      if (binned) return binned
      const covered = (node: NodeRow) =>
        found.some((other) => other.id !== node.id && places.get(node.id)?.ids.includes(other.id))
      const writes = found.filter((node) => !there(node) && !covered(node))
      const unchanged = found.filter(there).map((node) => node.key)
      const changedKeys = found.filter((node) => !there(node)).map((node) => node.key)
      if (many.dryRun || writes.length === 0) return { ok: true, changed: changedKeys, unchanged }
      const queued = await queueWhenLarge(actor, writes, many.inline, MEDIA_JOBS.trash, {
        keys: writes.map((node) => node.key),
      })
      if (queued) return { ok: true, changed: changedKeys, unchanged, queued }
      // One made in a workspace has no bin to go to: it is deleted, and its file with it.
      const made = writes.filter((node) => node.objectType !== ObjectTypes.Media)
      const paths = (await Promise.all(made.map(filesIn))).flat()
      try {
        await commit(
          actor,
          async (tx) => {
            const out: string[] = []
            const now = await tx.nodes.byKeys(writes.map((node) => node.key))
            const at = await tx.placesOf(now)
            const since = new Set(now.filter((node) => at.get(node.id)?.binned).map((n) => n.key))
            for (const { key } of writes)
              if (!since.has(key) && (await tx.moveToRecycleBin(key))) out.push(key)
            return out
          },
          (done) => done.map((key): MediaEvent => ({ type: 'trashed', key })),
          () => branches(writes),
        )
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
      await removeFiles(paths)
      return { ok: true, changed: changedKeys, unchanged }
    },

    /** Deletes an item and its branch for good, with their files; `fromBin` only one in the bin. */
    async delete(
      actor: MediaActor,
      key: string,
      deleting: { fromBin?: boolean; inline?: boolean; permanently?: boolean } = {},
    ): Promise<Result<{ queued?: string }>> {
      await finishDeleting()
      const node = await nodes.byKey(key)
      if (!node || !isMedia(node)) return refuse('notFound', 404, NOT_FOUND)
      if (deleting.fromBin && !node.trashed) return refuse('invalid', 400, NOT_IN_BIN)
      if (!(await permits(actor, deleting.fromBin ? 'bin' : key, { branch: true })))
        return forbidden()
      if (deleting.fromBin && (await closedInBin(db, actor, key)))
        return refuse('notFound', 404, NOT_FOUND)
      const binned = await binRefusal(actor, [key], removing)
      if (binned) return binned
      const queued = await queueWhenLarge(actor, [node], deleting.inline, MEDIA_JOBS.delete, {
        key,
        fromBin: deleting.fromBin === true,
        permanently: deleting.permanently === true,
      })
      if (queued) return { ok: true, queued }
      const done = await commitDeleting(
        actor,
        async (tx, txDb): Promise<MediaGone> => {
          const now = await tx.nodes.byKey(key)
          if (!now) return NO_FILES
          if (deleting.fromBin && !now.trashed) return { ...NO_FILES, inBin: false }
          await assertOut(tx, txDb, actor, [key], removing)
          const undone = await undoable(actor, tx, txDb, [now])
          const files = await filesOf(txDb, [now], deleting.permanently ? new Set() : undone)
          return (await tx.delete(key)) ? { ...files, gone: now } : NO_FILES
        },
        ({ gone }) => (gone ? [{ type: 'deleted', key, name: gone.text ?? null }] : []),
        ({ gone }) => branches([gone ?? node]),
      ).catch((error: unknown) => refusalFrom(error, options.refusalReason))
      if ('ok' in done) return done
      const { gone, inBin } = done
      if (inBin === false) return refuse('invalid', 400, NOT_IN_BIN)
      if (!gone) return refuse('notFound', 404, NOT_FOUND)
      return { ok: true }
    },

    /** Deletes what is in the bin and the actor may open; `stays` is how many more there are. */
    async emptyBin(
      actor: MediaActor,
      run: {
        inline?: boolean
        permanently?: boolean
        /** A background job's: deleted a chunk at a time, saying how far it has got. */
        progress?: (done: number, total: number) => Promise<void>
      } = {},
    ): Promise<Result<{ deleted: number; stays: number; queued?: string }>> {
      if (!(await permits(actor, 'bin'))) return forbidden()
      await finishDeleting()
      const all = await repo.trashedRoots()
      const listed = await openInBin(db, actor, all)
      const stays = all.length - listed.length
      // Whoever may empty it and open one item in it may open them all, so a job needs no list.
      const queued = await queueWhenLarge(actor, listed, run.inline, MEDIA_JOBS.emptyBin, {
        permanently: run.permanently === true,
      })
      if (queued) return { ok: true, deleted: 0, stays, queued }
      if (run.progress) {
        const deleted = await emptyInChunks(actor, listed, run.progress, run)
        return { ok: true, deleted: deleted.length, stays }
      }
      const { gone } = await commitDeleting(
        actor,
        async (tx, txDb) => {
          const roots = await openInBin(txDb, actor, await tx.trashedRoots())
          const undone = await undoable(actor, tx, txDb, roots)
          const files = await filesOf(txDb, roots, run.permanently ? new Set() : undone)
          const keys = await branchKeys(txDb, roots)
          const gone: NodeRow[] = []
          for (const node of roots) if (await tx.delete(node.key)) gone.push(node)
          return { gone, keys, ...files }
        },
        ({ gone, keys }): MediaEvent[] => [
          ...gone.map(
            ({ key, text }): MediaEvent => ({
              type: 'deleted',
              key,
              name: text ?? null,
              fromBin: true,
            }),
          ),
          { type: 'binEmptied', keys: gone.length > 0 ? keys : [] },
        ],
        ({ gone }) => branches(gone),
      )
      return { ok: true, deleted: gone.length, stays }
    },

    /**
     * Deletes some of what is in the recycle bin for good, as one change; those restored since, or
     * gone already, are passed over. Answers the keys of what went.
     */
    async deleteFromBin(
      actor: MediaActor,
      keys: readonly string[],
      {
        permanently = false,
        first,
        each = false,
      }: {
        permanently?: boolean
        /** Asked of each under the lock, before anything of it goes: what it throws leaves it. */
        first?: (tx: Db, key: string) => Promise<void>
        /** Webhooks are told of each, as of one deleted by itself. */
        each?: boolean
      } = {},
    ): Promise<Result<{ deleted: string[] }> | (Refusal & { deleted: string[] })> {
      if (!(await permits(actor, 'bin'))) return forbidden()
      await finishDeleting()
      const found = (await nodes.byKeys([...new Set(keys.map(normaliseUuid))])).filter(
        (node) => isMedia(node) && node.trashed,
      )
      const nested = await binRefusal(
        actor,
        found.map((node) => node.key),
        'remove',
      )
      if (nested) return { ...nested, deleted: [] }
      // Each is deleted for good as it goes: one refused says which went before it.
      const deleted: string[] = []
      try {
        await emptyInChunks(actor, found, async () => {}, {
          permanently,
          whole: false,
          deleted,
          each,
          ...(first ? { first } : {}),
        })
        return { ok: true, deleted }
      } catch (error) {
        const refusal: Refusal & { deleted: string[] } = {
          ...refusalFrom(error, options.refusalReason),
          deleted,
        }
        return refusal
      }
    },

    /** How many files are kept of media deleted before, which an undo of it would bring back. */
    filesKept: async (): Promise<number> => (await options.files?.kept?.()) ?? 0,

    /** Deletes those at once; nothing brings that media back then. Answers how many. */
    async deleteFilesKept(actor: MediaActor): Promise<Result<{ files: number }>> {
      if (!(await permits(actor, 'bin'))) return forbidden()
      return { ok: true, files: (await options.files?.clear?.(null)) ?? 0 }
    },

    /** Deals with the files of what was deleted by a server that stopped there, or by a publish. */
    finishDeleting,

    async restore(
      actor: MediaActor,
      key: string,
      targetKey: string | null | undefined,
      run: { inline?: boolean; orTop?: boolean } = {},
    ): Promise<Result<{ queued?: string; change?: MadeChange }>> {
      if (!(await permits(actor, 'bin'))) return forbidden()
      if (await closedInBin(db, actor, key)) return refuse('notFound', 404, NONE_IN_BIN)
      const before = await nodes.byKey(key)
      const nested = await binRefusal(actor, [key], 'remove')
      if (nested) return nested
      const waits = before && (await repo.whyStaysInBin([before]))
      if (waits) return refuse('conflict', 409, waits)
      // Something of another kind is as nothing there, and not named (story 1292).
      if (targetKey && !(await placeOf(targetKey))) return refuse('invalid', 400, NO_PLACE)
      if (targetKey !== undefined) {
        const type = await typeOf(key)
        const misplaced = type ? await placement(actor, type, targetKey) : undefined
        if (misplaced) return refuse('invalid', 400, misplaced)
      }
      const queued = before
        ? await queueWhenLarge(actor, [before], run.inline, MEDIA_JOBS.restore, {
            key,
            targetKey,
            orTop: run.orTop,
          })
        : undefined
      if (queued) return { ok: true, queued }
      if (options.restoring) {
        const moved = before ? await branches([before]) : { keys: [key], moved: [] }
        const done = await options
          .restoring(actor, { kind: 'media', key, target: targetKey, orTop: run.orTop === true })
          .catch((error: unknown) => refusalFrom(error, options.refusalReason))
        if (done.ok) await options.onChange?.(moved)
        return done
      }
      const binnedFrom = await repo.binnedFrom(key)
      const result = await commit(
        actor,
        async (tx, txDb) => {
          await assertOut(tx, txDb, actor, [key], 'remove')
          return tx.restore(key, targetKey)
        },
        (done) => (done === 'restored' ? [{ type: 'restored', key, binnedFrom }] : []),
        () => (before ? branches([before]) : { keys: [key], moved: [] }),
      ).catch((error: unknown) => refusalFrom(error, options.refusalReason))
      if (typeof result !== 'string') return result
      if (result === 'notFound') return refuse('notFound', 404, NONE_IN_BIN)
      if (result === 'invalid') return refuse('invalid', 400, NO_PLACE)
      return { ok: true }
    },

    async move(
      actor: MediaActor,
      key: string,
      targetKey: string | null,
    ): Promise<Result<{ queued?: string }>> {
      const result = await operations.moveMany(actor, [key], targetKey)
      if (result.ok) return result.queued ? { ok: true, queued: result.queued } : { ok: true }
      const first = 'blocked' in result ? result.blocked?.[0]?.reasons[0] : undefined
      return first ? { ...result, reason: first } : result
    },

    /**
     * Moves several items under `targetKey` (null: the top level) in one
     * transaction, every one checked first. One already there is unchanged.
     */
    async moveMany(
      actor: MediaActor,
      keys: readonly string[],
      targetKey: string | null,
      many: { dryRun?: boolean; inline?: boolean } = {},
    ): Promise<SelectionResult> {
      const found = await nodesFor(keys)
      if (!Array.isArray(found)) return found
      const target = targetKey ? await nodes.byKey(targetKey) : undefined
      if (targetKey && (!target || !isMedia(target)))
        return refuse('notFound', 404, 'The media item or target could not be found.')
      if (target && (await repo.whyNotInto(target)) === 'in-bin')
        return refuse('invalid', 400, "Media can't move into the recycle bin.")
      if (!(await permits(actor, target?.key ?? 'root'))) return forbidden()
      const denied = await deniedOf(actor, found, 'You may not move this media item.')
      if (denied) return denied
      const binned = await binRefusal(
        actor,
        found.map((node) => node.key),
      )
      if (binned) return binned
      const blocked = await moveBlockers(actor, found, target)
      if (blocked.length > 0)
        return {
          ...refuse(
            'invalid',
            400,
            `${blocked.length} of ${found.length} item(s) cannot be moved there, so nothing was moved.`,
          ),
          blocked,
        }
      const parentId = target?.id ?? SystemNodes.Root
      const waiting = await repo.waitingToMove(found.map((node) => node.id))
      const stays = (node: NodeRow) => node.parentId === parentId && !waiting.has(node.id)
      const writes = found.filter((node) => !stays(node))
      const unchanged = found.filter(stays).map((node) => node.key)
      if (many.dryRun || writes.length === 0)
        return { ok: true, changed: writes.map((node) => node.key), unchanged }
      const queued = await queueWhenLarge(actor, writes, many.inline, MEDIA_JOBS.move, {
        keys: writes.map((node) => node.key),
        targetKey,
      })
      if (queued) return { ok: true, changed: writes.map((node) => node.key), unchanged, queued }
      const trashed = new Set(writes.flatMap((node) => (node.trashed ? [node.key] : [])))
      const from = new Map<string, string | null | undefined>()
      try {
        const done = await commit(
          actor,
          async (tx) => {
            const out: string[] = []
            for (const node of writes) {
              const was = await tx.nodes.parentKeyOf(node.key)
              if ((await tx.move(node.key, targetKey)) !== 'moved') continue
              out.push(node.key)
              from.set(node.key, was)
            }
            return out
          },
          (moved) =>
            moved.map((key): MediaEvent => {
              const parentKey = from.get(key)
              return {
                type: 'moved',
                key,
                fromBin: trashed.has(key),
                ...(parentKey === undefined ? {} : { parentKey }),
              }
            }),
          (moved) => branches(writes.filter((node) => moved.includes(node.key))),
          writes.map((node) => node.key),
        )
        return { ok: true, changed: done, unchanged }
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
    },

    async sort(
      actor: MediaActor,
      parentKey: string | null,
      sorting: ReadonlyArray<{ key: string; sortOrder: number }>,
      sortOptions: { dryRun?: boolean } = {},
    ): Promise<Result> {
      if (!(await permits(actor, parentKey ?? 'root'))) return forbidden()
      for (const item of sorting) if (!(await permits(actor, item.key))) return forbidden()
      const ordered = [...(parentKey ? [parentKey] : []), ...sorting.map((item) => item.key)]
      const binned = await binRefusal(actor, ordered)
      if (binned) return binned
      if (sortOptions.dryRun)
        return (await repo.maySort(parentKey, sorting))
          ? { ok: true }
          : refuse('notFound', 404, 'The parent, or one of the items, could not be found under it.')
      let result: 'sorted' | 'notFound'
      try {
        result = await commit(
          actor,
          (tx) => tx.sort(parentKey, sorting),
          (done) => (done === 'sorted' ? [{ type: 'sorted', parentKey }] : []),
          () => ({ keys: sorting.map((item) => item.key), moved: [] }),
          ordered,
        )
      } catch (error) {
        return refusalFrom(error, options.refusalReason)
      }
      return result === 'sorted'
        ? { ok: true }
        : refuse('notFound', 404, 'The parent, or one of the items, could not be found under it.')
    },

    async sortChildrenBy(
      actor: MediaActor,
      parentKey: string | null,
      field: 'Name' | 'CreateDate' | 'UpdateDate',
      direction: 'Ascending' | 'Descending',
      culture: string | null = null,
    ): Promise<Result> {
      if (!(await permits(actor, parentKey ?? 'root'))) return forbidden()
      const lacking = await repo.cultureLacking([culture])
      if (lacking) return refuse('invalid', 400, lacking.message)
      const parents = parentKey ? [parentKey] : []
      const binned = await binRefusal(actor, parents)
      if (binned) return binned
      const keys = await childKeys(parentKey)
      const result = await commit(
        actor,
        (tx) => tx.sortChildrenBy(parentKey, field, direction, culture),
        (done) => (done === 'sorted' ? [{ type: 'sorted', parentKey }] : []),
        () => ({ keys, moved: [] }),
        parents,
      ).catch((error: unknown) => refusalFrom(error, options.refusalReason))
      if (typeof result !== 'string') return result
      return result === 'sorted' ? { ok: true } : refuse('notFound', 404, NOT_FOUND)
    },

    /** The repository these operations write through, for reads that go with them. */
    repository: repo,
  }
  /** A write refused as this server may not write now is an answer, whichever it is. */
  const answered =
    <A extends unknown[], T>(write: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T | Refusal> =>
      write(...args).catch((error: unknown) => {
        if (error instanceof WriteRejectedError) return refusalFrom(error)
        throw error
      })
  /** Story 1314: run again once its uploads are copied, its rights and rules asked anew. */
  const withUploads =
    <A extends unknown[], T extends object>(write: (...args: A) => Promise<Result<T>>) =>
    (...args: A) =>
      withBeforehand(
        () => write(...args),
        (done) => done.ok,
      )
  const answering = {
    ...operations,
    create: withUploads(operations.create),
    save: withUploads(operations.save),
    trash: answered(operations.trash),
    trashMany: answered(operations.trashMany),
    delete: answered(operations.delete),
    deleteVersion: answered(operations.deleteVersion),
    emptyBin: answered(operations.emptyBin),
    restore: answered(operations.restore),
    move: answered(operations.move),
    moveMany: answered(operations.moveMany),
    sort: answered(operations.sort),
    sortChildrenBy: answered(operations.sortChildrenBy),
  }
  return guardedByKind(answering, MEDIA_WRITES, options.coveredKind)
}
