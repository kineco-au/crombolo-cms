/**
 * Story 659: the media a staged change carries, held under its workspace's own key
 * until the merge puts it live (docs/changes.md, "A change's media").
 */
import { mayChangeAt, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, reached } from '@crombolo/core'
import { type Db, MediaAccessRepository, WorkspaceRepository } from '@crombolo/data'
import type { MediaStore } from './media-store.ts'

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

/** Files held as one staging goes, so that what it held can be put back as it was. */
export interface FilesHeld {
  hold(workspaceKey: string, key: string, bytes: Uint8Array): Promise<void>
  /** Each file held is gone again, or as it was before. */
  letGo(): Promise<void>
}

export function filesHeld(store: MediaStore): FilesHeld {
  const held: Array<{ workspaceKey: string; key: string; was: Uint8Array | undefined }> = []
  return {
    async hold(workspaceKey, key, bytes) {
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

/** After a merge: the workspace's staged files go live and their holding place is cleared. */
export async function promoteStaged(store: MediaStore, workspaceKey: string): Promise<void> {
  for (const key of await stagedKeys(store, workspaceKey)) {
    const file = await store.get(stagedKey(workspaceKey, key))
    if (file) await store.put(key, new Uint8Array(await file.bytes()))
    await store.delete(stagedKey(workspaceKey, key))
    await reached('publish:media-file-live')
  }
}

/** Clears what a refused, discarded or merged workspace still holds staged. */
export async function sweepStaged(db: Db, store: MediaStore): Promise<void> {
  const held = new Set<string>()
  for (const key of await store.list(`${STAGED}/`)) {
    const workspace = key.split('/')[1]
    if (workspace) held.add(workspace)
  }
  const workspaces = new WorkspaceRepository(db)
  for (const workspaceKey of held) {
    if ((await workspaces.byKey(workspaceKey))?.state === 'open') continue
    for (const key of await store.list(prefixOf(workspaceKey))) await store.delete(key)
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
