/**
 * Story 659: the media a staged change carries, held under its workspace's own key
 * until the merge puts it live (docs/changes.md, "A change's media").
 */
import { mayChangeAt, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, reached } from '@crombolo/core'
import {
  asServer,
  assertLocksStand,
  type Db,
  deleteKeyValue,
  Locks,
  MediaAccessRepository,
  readKeyValue,
  WorkspaceRepository,
  writeKeyValue,
} from '@crombolo/data'
import { logger } from './logging.ts'
import type { MediaStore } from './media-store.ts'

const log = logger('media')

const STAGED = '.staged'

/** Where a staged change's file waits: a reserved folder no URL reaches. Pure. */
export const stagedKey = (workspaceKey: string, key: string) =>
  `${STAGED}/${workspaceKey.toLowerCase()}/${key}`

const prefixOf = (workspaceKey: string) => `${STAGED}/${workspaceKey.toLowerCase()}/`

/** Holds a file a change carries for its workspace; nothing live changes. */
export async function holdStaged(
  store: MediaStore,
  workspaceKey: string,
  key: string,
  bytes: Uint8Array,
): Promise<void> {
  await store.put(stagedKey(workspaceKey, key), bytes)
}

/** A file that came with a change, or what reads it once it is known to be needed. */
export type FileCame = Uint8Array | (() => Promise<Uint8Array>)
const bytesOf = async (file: FileCame) => (typeof file === 'function' ? file() : file)

/** Files held as one staging goes, so that what it held can be put back as it was. */
export interface FilesHeld {
  hold(workspaceKey: string, key: string, file: FileCame): Promise<void>
  /** Each file held is gone again, or as it was before. */
  letGo(): Promise<void>
  /** The key of a workspace that the staging opens, which its files are held under before it is. */
  readonly opens?: string
}

export function filesHeld(store: MediaStore): FilesHeld {
  const held: Array<{ workspaceKey: string; key: string; was: Uint8Array | undefined }> = []
  return {
    async hold(workspaceKey, key, file) {
      const bytes = await bytesOf(file)
      const was = await openStaged(store, workspaceKey, key)
      held.push({ workspaceKey, key, was: was && new Uint8Array(await was.bytes()) })
      await holdStaged(store, workspaceKey, key, bytes)
    },
    async letGo() {
      for (const { workspaceKey, key, was } of held.splice(0).reverse())
        if (was) await holdStaged(store, workspaceKey, key, was)
        else await store.delete(stagedKey(workspaceKey, key))
    },
  }
}

export interface FileToHold {
  workspaceKey: string
  key: string
  file: FileCame
  /** Taken only in place of one the workspace holds. */
  onlyInPlace?: boolean
}

/** What becomes of a file that came: held as new, put in place of one unless it is the same, or left. Pure. */
export function holdingOf(
  file: { onlyInPlace?: boolean },
  held: boolean,
): 'new' | 'replaces' | 'left' {
  if (held) return 'replaces'
  return file.onlyInPlace ? 'left' : 'new'
}

/**
 * The files of a staging whose work is one transaction (story 1314): held before it begins, under
 * its locks, so that it waits for no store. `replaced` says whether one that takes another's place
 * does so then, to be put back where the staging fails, or only once it has committed.
 */
export class StagingFiles implements FilesHeld {
  readonly opens = crypto.randomUUID()
  readonly #store: MediaStore
  readonly #replaced: 'before' | 'after'
  readonly #done = new Map<string, { undo: () => Promise<void>; last?: () => Promise<void> }>()
  readonly #inPlaces = new Set<string>()
  #used = new Set<string>()

  constructor(store: MediaStore, replaced: 'before' | 'after') {
    this.#store = store
    this.#replaced = replaced
  }

  async before(files: readonly FileToHold[]): Promise<void> {
    const keys = new Map<string, Set<string>>()
    for (const { workspaceKey } of files)
      if (!keys.has(workspaceKey))
        keys.set(workspaceKey, new Set(await stagedKeys(this.#store, workspaceKey)))
    for (const each of files) {
      const { workspaceKey, key } = each
      const as = holdingOf(each, keys.get(workspaceKey)?.has(key) === true)
      if (as === 'left') continue
      const bytes = await bytesOf(each.file)
      await assertLocksStand()
      if (as === 'new') {
        this.#done.set(stagedKey(workspaceKey, key), {
          undo: () => this.#store.delete(stagedKey(workspaceKey, key)),
        })
        await holdStaged(this.#store, workspaceKey, key, bytes)
      } else await this.#inPlace(workspaceKey, key, bytes)
    }
  }

  async #inPlace(workspaceKey: string, key: string, bytes: Uint8Array): Promise<void> {
    const at = stagedKey(workspaceKey, key)
    this.#inPlaces.add(at)
    // The last of several that come for one key is the one it is left with.
    const earlier = this.#done.get(at)
    const now = await openStaged(this.#store, workspaceKey, key)
    const was = now && new Uint8Array(await now.bytes())
    const put = () => holdStaged(this.#store, workspaceKey, key, bytes)
    if (was && Buffer.from(was).equals(Buffer.from(bytes))) {
      if (!earlier) this.#done.set(at, { undo: async () => {} })
    } else if (this.#replaced === 'after') this.#done.set(at, { undo: async () => {}, last: put })
    else {
      const back = () =>
        was ? holdStaged(this.#store, workspaceKey, key, was) : this.#store.delete(at)
      this.#done.set(at, { undo: earlier?.undo ?? back })
      await put()
    }
  }

  /** The staging's transaction begins, or begins again: which files it needs is said anew. */
  begun(): void {
    this.#used = new Set()
  }

  /** Whether one that came is for the place of one that the workspace holds. */
  inPlace(workspaceKey: string, key: string): boolean {
    return this.#inPlaces.has(stagedKey(workspaceKey, key))
  }

  /** The staging needs this one. One nobody foresaw is held now. */
  async hold(workspaceKey: string, key: string, file: FileCame): Promise<void> {
    const at = stagedKey(workspaceKey, key)
    this.#used.add(at)
    if (!this.#done.has(at)) await this.before([{ workspaceKey, key, file }])
  }

  /** The staging stands: what it came not to need goes, and what takes another's place last does so. */
  async stands(): Promise<void> {
    const done = [...this.#done]
    this.#done.clear()
    for (const [at, { undo, last }] of done)
      if (!this.#used.has(at)) await undo()
      else await last?.()
  }

  async letGo(): Promise<void> {
    const done = [...this.#done.values()].reverse()
    this.#done.clear()
    for (const { undo } of done) await undo()
  }
}

/** The keys a workspace holds staged files for, as they will be live. */
export async function stagedKeys(store: MediaStore, workspaceKey: string): Promise<string[]> {
  const prefix = prefixOf(workspaceKey)
  return (await store.list(prefix)).map((k) => k.slice(prefix.length)).filter(Boolean)
}

/** The staged file a workspace's own site serves in place of Main's, if it holds one. */
export const openStaged = (store: MediaStore, workspaceKey: string, key: string) =>
  store.get(stagedKey(workspaceKey, key))

/**
 * Why the person merging may not replace the live files a workspace's staged files would:
 * each replacement is a change to its media item, checked as one (`media:update` at its place).
 */
export async function stagedMediaRefusals(
  db: Db,
  store: MediaStore,
  workspaceKey: string,
  principal: Principal,
): Promise<string[]> {
  const out: string[] = []
  const owners = new MediaAccessRepository(db)
  for (const key of await stagedKeys(store, workspaceKey)) {
    if (!(await store.get(key))) continue
    const owner = await owners.byUrl([`/media/${key}`])
    const chain = owner ? await chainOf(db, owner.path) : []
    if (!mayChangeAt(principal, 'media', chain, ['update'], owner?.trashed ?? false))
      out.push(`It replaces the file of a media item you may not change: media/${key}.`)
  }
  return out
}

const TO_PUT_LIVE = 'Crombolo.MediaToPutLive:'

interface FileToPutLive {
  key: string
  live?: true
  /** It couldn't be found: what is live there since, by its etag, or null for nothing. */
  lost?: string | null
}

/** The files a published workspace held, noted as it was published until each is live. */
interface ToPutLive {
  workspace: string
  name: string
  at: string
  files: FileToPutLive[]
}

/** Notes, in the transaction that publishes a workspace, the files to put live once it commits. */
export async function noteToPutLive(
  tx: Db,
  workspace: { key: string; name: string },
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return
  const note: ToPutLive = {
    workspace: workspace.key,
    name: workspace.name,
    at: new Date().toISOString(),
    files: keys.map((key) => ({ key })),
  }
  await writeKeyValue(tx, TO_PUT_LIVE + workspace.key, JSON.stringify(note))
}

const noteOf = async (db: Db, workspaceKey: string): Promise<ToPutLive | undefined> => {
  const held = await readKeyValue(db, TO_PUT_LIVE + workspaceKey)
  return held ? (JSON.parse(held) as ToPutLive) : undefined
}

async function notes(db: Db): Promise<ToPutLive[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${TO_PUT_LIVE}%`)
    .execute()
  return rows
    .map((row) => JSON.parse(String(row.value)) as ToPutLive)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

/** Changes a note as it stands now, dropping it once it names no file. */
const changeNote = (
  db: Db,
  workspaceKey: string,
  change: (files: FileToPutLive[]) => FileToPutLive[],
): Promise<void> =>
  db.transaction(async (tx) => {
    const note = await noteOf(tx, workspaceKey)
    if (!note) return
    const files = change(note.files)
    if (files.length > 0)
      await writeKeyValue(tx, TO_PUT_LIVE + workspaceKey, JSON.stringify({ ...note, files }))
    else await deleteKeyValue(tx, TO_PUT_LIVE + workspaceKey)
  })

/** Puts one file live, under the lock every media write takes, unless another server has. */
async function putFileLive(
  db: Db,
  store: MediaStore,
  workspaceKey: string,
  key: string,
): Promise<void> {
  const all = await notes(db)
  const note = all.find((n) => n.workspace === workspaceKey)
  const file = note?.files.find((f) => f.key === key)
  if (!note || !file || file.live) return
  const marked = (as: Partial<FileToPutLive>) => (files: FileToPutLive[]) =>
    files.map((f) => (f.key === key ? { ...f, ...as } : f))
  const held = await store.get(stagedKey(workspaceKey, key))
  if (held) {
    const bytes = new Uint8Array(await held.bytes())
    await assertLocksStand()
    await store.put(key, bytes)
    // One published before this that still waits to put its own there comes too late.
    for (const { workspace, at, files } of all)
      if (at < note.at && files.some((f) => f.key === key))
        await changeNote(db, workspace, marked({ live: true }))
    await changeNote(db, workspaceKey, marked({ live: true }))
    return
  }
  if (file.lost !== undefined) return
  const now = await noteOf(db, workspaceKey)
  if (!now?.files.some((f) => f.key === key && !f.live)) return
  log.error('"{name}" was published, and its file media/{file} can’t be found to put live', {
    name: note.name,
    file: key,
  })
  await changeNote(db, workspaceKey, marked({ lost: (await store.get(key))?.etag ?? null }))
}

/** Whether a lost file is still missed: nothing was put there since, and something names it. */
async function stillLost(db: Db, store: MediaStore, file: FileToPutLive): Promise<boolean> {
  if (file.lost !== undefined && ((await store.get(file.key))?.etag ?? null) !== file.lost)
    return false
  const urls = [`/media/${file.key}`]
  const owners = new MediaAccessRepository(db)
  return (await owners.byUrl(urls))?.current === true || (await owners.ownedElsewhere(urls))
}

/**
 * After a publish: the workspace's held files go live and their holding place is cleared. Begun
 * again, by this server or another, it goes on from where it was.
 */
export async function putHeldFilesLive(
  db: Db,
  store: MediaStore,
  workspaceKey: string,
): Promise<void> {
  for (const { key, live } of (await noteOf(db, workspaceKey))?.files ?? []) {
    if (live) continue
    await asServer(() =>
      db.locks.withLock(Locks.MediaTree, () => putFileLive(db, store, workspaceKey, key)),
    )
    await reached('publish:media-file-live')
  }
  const note = await noteOf(db, workspaceKey)
  if (!note) return
  const over = new Set<string>()
  for (const file of note.files)
    if (file.live) {
      await store.delete(stagedKey(workspaceKey, file.key))
      over.add(file.key)
    } else if (file.lost !== undefined && !(await stillLost(db, store, file))) over.add(file.key)
  if (over.size > 0)
    await changeNote(db, workspaceKey, (files) => files.filter((f) => !over.has(f.key)))
}

/** Puts live what the publishes before left waiting, a server having stopped or failed there. */
export async function finishPuttingLive(db: Db, store: MediaStore): Promise<void> {
  for (const { workspace, name } of await notes(db))
    await putHeldFilesLive(db, store, workspace).catch((error: unknown) =>
      log.error('The media files of "{name}" could not all be put live, and are tried again', {
        name,
        error,
      }),
    )
}

/** The files published workspaces brought that can't be found, for the health check. */
export async function filesLost(
  db: Db,
  store: MediaStore,
): Promise<Array<{ workspace: string; file: string }>> {
  const out: Array<{ workspace: string; file: string }> = []
  for (const { workspace, name, files } of await notes(db))
    for (const file of files) {
      if (file.live || (await store.get(stagedKey(workspace, file.key)))) continue
      if (await stillLost(db, store, file)) out.push({ workspace: name, file: file.key })
    }
  return out
}

/**
 * Clears what a refused or discarded workspace still holds staged. One published has its files put
 * live instead. One that isn't there may be of a staging under way, which another server can't see
 * until it commits: it is looked for again under the lock that staging holds.
 */
export async function sweepStaged(db: Db, store: MediaStore): Promise<void> {
  try {
    const held = new Set<string>()
    for (const key of await store.list(`${STAGED}/`)) {
      const workspace = key.split('/')[1]
      if (workspace) held.add(workspace)
    }
    const workspaces = new WorkspaceRepository(db)
    for (const workspaceKey of held) {
      const found = await workspaces.byKey(workspaceKey)
      if (found?.state === 'open') continue
      if (found) {
        // Published before 0.117.0, whose publishes noted nothing.
        if (await noteOf(db, workspaceKey)) continue
        await noteToPutLive(db, found, await stagedKeys(store, workspaceKey))
        await putHeldFilesLive(db, store, workspaceKey)
        continue
      }
      await asServer(() =>
        db.locks.withLock(Locks.MediaTree, () =>
          db.transaction(async (tx) => {
            if (await new WorkspaceRepository(tx).byKey(workspaceKey)) return
            for (const key of await store.list(prefixOf(workspaceKey))) {
              await assertLocksStand()
              await store.delete(key)
            }
          }),
        ),
      )
    }
  } catch (error) {
    log.warning('Files held for workspaces that are gone were left for later: {error}', {
      error: String(error),
    })
  }
}

async function chainOf(db: Db, path: string): Promise<string[]> {
  const ids = path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)
  if (ids.length === 0) return []
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'unique_id'])
    .where('id', 'in', ids)
    .execute()
  const keys = new Map(rows.map((r) => [Number(r.id), normaliseUuid(String(r.unique_id))]))
  return ids.flatMap((id) => keys.get(id) ?? [])
}
