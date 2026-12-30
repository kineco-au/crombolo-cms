/**
 * Story 490: a bundle's media files against the ones this site holds. A file here with
 * other bytes is replaced only when the same item names it here already; what is
 * replaced is kept in the run's folder first, so a refused import or a revert puts it back.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { type ContentKind, currentSchemaState, type Db, DocumentRepository } from '@crombolo/data'
import { type BundleKind, blobKeysNamed, type ContentSet } from '@crombolo/transfer'
import { contentTypeFor, type MediaStore } from './media-store.ts'
import type { RevertProgress } from './revert-progress.ts'

const KEPT_MEDIA_DIR = 'media'
const REVERTED_MEDIA_DIR = 'media-reverted'

export interface MediaPlan {
  /** Files this site has not got. */
  fresh: string[]
  /** Files here with other bytes, named here by the item that carries them. */
  replaced: string[]
  /** Files here with other bytes that belong to another item, or to none. */
  refused: string[]
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && Buffer.compare(a, b) === 0

const kindOf = (kind: BundleKind): ContentKind | undefined =>
  kind === 'media' || kind === 'document' ? kind : undefined

/** What placing a bundle's media files would do here. Reads only. */
export async function planMedia(
  db: Db,
  store: MediaStore,
  bundle: {
    set: ContentSet
    blobs: ReadonlyMap<string, string>
    openBlob: (key: string, bytes: Uint8Array) => Uint8Array
  },
): Promise<MediaPlan> {
  const plan: MediaPlan = { fresh: [], replaced: [], refused: [] }
  const owners = new Map(bundle.set.manifest.blobs.map((blob) => [blob.key, blob.node]))
  const kinds = new Map(bundle.set.nodes.map((node) => [node.key.toLowerCase(), node.kind]))
  // Read at the schema the database is at, or a property newer than the files is not seen.
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  for (const [key, path] of bundle.blobs) {
    const here = await store.get(key)
    if (!here) {
      plan.fresh.push(key)
      continue
    }
    const carried = bundle.openBlob(key, new Uint8Array(readFileSync(path)))
    if (sameBytes(carried, await here.bytes())) continue
    const owner = owners.get(key)
    const kind = owner ? kindOf(kinds.get(owner.toLowerCase()) as BundleKind) : undefined
    const item =
      owner && kind ? await new DocumentRepository(db, { kind, nodeState }).byKey(owner) : undefined
    const named = item
      ? blobKeysNamed(item.values.map((v) => ({ editor: v.editorAlias, value: v.value })))
      : []
    ;(named.includes(key) ? plan.replaced : plan.refused).push(key)
  }
  return plan
}

/** Keeps the files about to be replaced, under the run's folder. */
export async function keepMedia(
  store: MediaStore,
  dir: string,
  keys: readonly string[],
  into = KEPT_MEDIA_DIR,
): Promise<void> {
  for (const key of keys) {
    const here = await store.get(key)
    if (!here) continue
    const target = join(dir, into, ...key.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, await here.bytes())
  }
}

/**
 * Puts back every file a run kept, returning their keys; `again` those that took out (story 957),
 * which `revertMedia` keeps.
 */
export async function restoreMedia(
  store: MediaStore,
  dir: string,
  again = false,
): Promise<string[]> {
  const root = join(dir, again ? REVERTED_MEDIA_DIR : KEPT_MEDIA_DIR)
  if (!existsSync(root)) return []
  const restored: string[] = []
  for (const key of keysUnder(root)) {
    const bytes = new Uint8Array(readFileSync(join(root, ...key.split('/'))))
    await store.put(key, bytes, { contentType: contentTypeFor(key) })
    restored.push(key)
  }
  return restored.sort()
}

/** Puts back what a run replaced or, `again`, what that took out, keeping what is there now. */
export async function revertMedia(
  store: MediaStore,
  dir: string,
  again: boolean,
  progress: RevertProgress,
): Promise<string[]> {
  if (!again)
    await progress.step('taken media', () =>
      keepMedia(store, dir, keysUnder(join(dir, KEPT_MEDIA_DIR)), REVERTED_MEDIA_DIR),
    )
  let restored: string[] = []
  await progress.step('put media', async () => {
    restored = await restoreMedia(store, dir, again)
  })
  return restored
}

const keysUnder = (root: string): string[] =>
  existsSync(root)
    ? readdirSync(root, { recursive: true, withFileTypes: true }).flatMap((entry) =>
        entry.isFile()
          ? [relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')]
          : [],
      )
    : []
