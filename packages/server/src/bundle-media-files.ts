/**
 * Story 490: a bundle's media files against the ones this site holds. A file here with
 * other bytes is replaced only when the same item names it here already; what is
 * replaced is kept in the run's folder first, so a refused import or a revert puts it back.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileAddress, sameValue } from '@crombolo/core'
import { type ContentKind, currentSchemaState, type Db, DocumentRepository } from '@crombolo/data'
import {
  type BundleKind,
  type BundleNode,
  type BundleValue,
  blobKeysNamed,
  type ContentSet,
  isFromContentFiles,
  type LoadedBundle,
} from '@crombolo/transfer'
import { contentTypeFor, type MediaStore } from './media-store.ts'
import { hashOfStored } from './media-transfer.ts'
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

/** What a media item says of its file, which the file itself gives. */
const OF_THE_FILE = new Set(['umbracoWidth', 'umbracoHeight', 'umbracoBytes', 'umbracoExtension'])
const FILE = 'umbracoFile'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file as it is here, with the focal point the content files give it. */
function fileHere(here: unknown, given: unknown): unknown {
  if (!isRecord(here) || !isRecord(given)) return here
  const focalPoint = given.focalPoint ?? null
  return sameValue(here.focalPoint, focalPoint) ? here : { ...here, focalPoint }
}

/**
 * Story 1108: content files give a media file an address of their own. One whose bytes this site's
 * item has already is named as it is here, and isn't placed again; any other is left to the check.
 */
export async function mediaAsHere<
  T extends {
    set: ContentSet
    blobs: ReadonlyMap<string, string>
    openBlob: (key: string, bytes: Uint8Array) => Uint8Array
    loaded: LoadedBundle
  },
>(db: Db, storeOf: () => Promise<MediaStore>, bundle: T): Promise<T> {
  const { set, loaded } = bundle
  if (set.sealed || !isFromContentFiles(set.manifest) || bundle.blobs.size === 0) return bundle
  const store = await storeOf()
  const { version, revision } = await currentSchemaState(db)
  const media = new DocumentRepository(db, { kind: 'media', nodeState: { version, revision } })
  const nodes = new Map(set.nodes.map((node) => [node.key, node]))
  /** The addresses here, by the content files' own. */
  const here = new Map<string, string>()
  for (const blob of set.manifest.blobs) {
    const node = nodes.get(blob.node)
    const hash = loaded.blobHashes.get(blob.key)
    if (node?.kind !== 'media' || !hash) continue
    const culture = blob.culture ?? null
    const values = (await media.byKey(node.key))?.values.filter((v) => v.culture === culture) ?? []
    const mine = values.find((v) => v.alias === FILE)?.value
    const key = fileAddress(mine)?.replace(/^\/?media\//, '')
    if (!key || key === blob.key) continue
    const stored = await store.get(key)
    if (!stored || stored.size !== blob.size || (await hashOfStored(stored)) !== hash) continue
    here.set(blob.key, key)
    const has = (alias: string) => !sameValue(values.find((v) => v.alias === alias)?.value, null)
    nodes.set(node.key, {
      ...node,
      values: node.values.flatMap((value): BundleValue[] => {
        if (value.culture !== culture) return [value]
        if (value.property === FILE) return [{ ...value, value: fileHere(mine, value.value) }]
        return OF_THE_FILE.has(value.property) && !has(value.property) ? [] : [value]
      }),
    })
  }
  if (here.size === 0) return bundle
  const from = new Map([...here].map(([given, key]) => [key, given]))
  const named = <V>(held: ReadonlyMap<string, V>) =>
    new Map([...held].map(([key, value]) => [here.get(key) ?? key, value]))
  return {
    ...bundle,
    set: {
      ...set,
      nodes: set.nodes.map((node) => nodes.get(node.key) as BundleNode),
      manifest: {
        ...set.manifest,
        blobs: set.manifest.blobs.map((blob) => ({ ...blob, key: here.get(blob.key) ?? blob.key })),
      },
    },
    blobs: new Map([...bundle.blobs].filter(([key]) => !here.has(key))),
    openBlob: (key, bytes) => bundle.openBlob(from.get(key) ?? key, bytes),
    loaded: { ...loaded, blobs: named(loaded.blobs), blobHashes: named(loaded.blobHashes) },
  }
}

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
