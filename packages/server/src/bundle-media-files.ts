/**
 * Story 490: a bundle's media files against the ones this site holds. A file here with
 * other bytes is replaced only when the same item names it here already; what is
 * replaced is kept in the run's folder first, so a refused import or a revert puts it back.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileAddress, normaliseUuid, sameValue } from '@crombolo/core'
import {
  type ContentKind,
  currentSchemaState,
  type Db,
  DocumentRepository,
  TransferRunRepository,
} from '@crombolo/data'
import {
  type BundleKind,
  type BundleNode,
  type BundleValue,
  blobKeysNamed,
  type ContentSet,
  isFromContentFiles,
  type LoadedBundle,
} from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import { contentTypeFor, type MediaStore } from './media-store.ts'
import { hashOfStored } from './media-transfer.ts'
import type { AskedOfRevert } from './revert-asked.ts'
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
  /** Of each replaced, the item it is of and the hash of what is put there. */
  put: Record<string, PutFile>
}

/** A media file as a run left it: whose it is, and its hash. */
export interface PutFile {
  item: string | null
  hash: string
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && Buffer.compare(a, b) === 0

/** What a media item says of its file, which the file itself gives. */
const OF_THE_FILE = new Set(['umbracoWidth', 'umbracoHeight', 'umbracoBytes', 'umbracoExtension'])
const FILE = 'umbracoFile'

const hashOf = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex')

const PUT_FILE = 'media.json'

/** Notes in the run's folder what it put, or what its undo did, beside what is noted already. */
export function notePut(dir: string, put: Readonly<Record<string, PutFile>>): void {
  if (Object.keys(put).length === 0) return
  mkdirSync(dir, { recursive: true })
  writeFileAtomic(join(dir, PUT_FILE), JSON.stringify({ ...putOf(dir), ...put }))
}

/** None for a run of a release before 0.118.0. */
export function putOf(dir: string): Record<string, PutFile> {
  const file = join(dir, PUT_FILE)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file as it is here, with the focal point the content files give it. */
function fileHere(here: unknown, given: unknown): unknown {
  if (!isRecord(here) || !isRecord(given)) return here
  const focalPoint = given.focalPoint ?? null
  return sameValue(here.focalPoint, focalPoint) ? here : { ...here, focalPoint }
}

interface CarriedMedia {
  set: ContentSet
  blobs: ReadonlyMap<string, string>
  openBlob: (key: string, bytes: Uint8Array) => Uint8Array
  loaded: LoadedBundle
}

/** A bundle's nodes as given, its media files by their new addresses. Pure. */
function addressed<T extends CarriedMedia>(
  bundle: T,
  nodes: ReadonlyMap<string, BundleNode>,
  to: ReadonlyMap<string, string>,
): T {
  const { set, loaded } = bundle
  const from = new Map([...to].map(([given, key]) => [key, given]))
  const named = <V>(held: ReadonlyMap<string, V>) =>
    new Map([...held].map(([key, value]) => [to.get(key) ?? key, value]))
  return {
    ...bundle,
    set: {
      ...set,
      nodes: set.nodes.map((node) => nodes.get(node.key) as BundleNode),
      manifest: {
        ...set.manifest,
        blobs: set.manifest.blobs.map((blob) => ({ ...blob, key: to.get(blob.key) ?? blob.key })),
      },
    },
    blobs: named(bundle.blobs),
    openBlob: (key, bytes) => bundle.openBlob(from.get(key) ?? key, bytes),
    loaded: { ...loaded, blobs: named(loaded.blobs), blobHashes: named(loaded.blobHashes) },
  }
}

/**
 * Story 1120: to be staged, a file whose address holds other bytes here takes one made from its
 * own. Its item then changes with it, and what is live stays as it is until that is published.
 */
export async function mediaApart<T extends CarriedMedia>(
  storeOf: () => Promise<MediaStore>,
  bundle: T,
): Promise<T> {
  const { set } = bundle
  if (set.sealed || bundle.blobs.size === 0) return bundle
  const store = await storeOf()
  const nodes = new Map(set.nodes.map((node) => [node.key, node]))
  const apart = new Map<string, string>()
  for (const blob of set.manifest.blobs) {
    const node = nodes.get(blob.node)
    const path = bundle.blobs.get(blob.key)
    const here = node?.kind === 'media' && path ? await store.get(blob.key) : undefined
    if (!node || !path || !here) continue
    const carried = bundle.openBlob(blob.key, new Uint8Array(readFileSync(path)))
    if (sameBytes(carried, await here.bytes())) continue
    const own = `${hashOf(carried).slice(0, 8)}/${blob.key.split('/').at(-1)}`
    apart.set(blob.key, own)
    nodes.set(node.key, {
      ...node,
      values: node.values.map((value) =>
        value.property === FILE && fileAddress(value.value)?.endsWith(blob.key)
          ? { ...value, value: withAddress(value.value, blob.key, own) }
          : value,
      ),
    })
  }
  return apart.size === 0 ? bundle : addressed(bundle, nodes, apart)
}

const withAddress = (value: unknown, key: string, own: string): unknown =>
  isRecord(value)
    ? { ...value, src: String(value.src).replace(key, () => own) }
    : String(value).replace(key, () => own)

/**
 * Story 1108: content files give a media file an address of their own. One whose bytes this site's
 * item has already is named as it is here, and isn't placed again; any other is left to the check.
 */
export async function mediaAsHere<T extends CarriedMedia>(
  db: Db,
  storeOf: () => Promise<MediaStore>,
  bundle: T,
): Promise<T> {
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
  return {
    ...addressed(bundle, nodes, here),
    blobs: new Map([...bundle.blobs].filter(([key]) => !here.has(key))),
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
  const plan: MediaPlan = { fresh: [], replaced: [], refused: [], put: {} }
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
    if (!named.includes(key)) {
      plan.refused.push(key)
      continue
    }
    plan.replaced.push(key)
    plan.put[key] = { item: owner ? normaliseUuid(owner) : null, hash: hashOf(carried) }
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

/** Puts back every file a run kept, returning their keys. */
export async function restoreMedia(store: MediaStore, dir: string): Promise<string[]> {
  const root = join(dir, KEPT_MEDIA_DIR)
  const keys = keysUnder(root).sort()
  for (const key of keys) await putFrom(store, root, key)
  return keys
}

async function putFrom(store: MediaStore, root: string, key: string): Promise<string> {
  const bytes = keptIn(root, key)
  await store.put(key, bytes, { contentType: contentTypeFor(key) })
  return hashOf(bytes)
}

const keptIn = (root: string, key: string) =>
  new Uint8Array(readFileSync(join(root, ...key.split('/'))))

/** A media file an undo puts back, as things are now. */
export interface MediaBack {
  key: string
  /** The item it is of; undefined where neither the run nor an item here says. */
  item: string | undefined
  /** The hash of what is there now; undefined where nothing is. */
  hash: string | undefined
  /** Whether what is there now came since. A run of a release before 0.118.0 doesn't say. */
  changed: boolean
}

const rootOf = (dir: string, again: boolean) =>
  join(dir, again ? REVERTED_MEDIA_DIR : KEPT_MEDIA_DIR)

/** The files undoing a run puts back or, `again`, undoing that. Reads only. */
export async function mediaBack(
  db: Db,
  store: MediaStore,
  runId: string,
  dir: string,
  again: boolean,
): Promise<MediaBack[]> {
  const root = rootOf(dir, again)
  const keys = keysUnder(root).sort()
  const put = putOf(dir)
  const items = keys.some((key) => !put[key]?.item) ? await itemsNaming(db, runId) : new Map()
  const out: MediaBack[] = []
  for (const key of keys) {
    const stored = await store.get(key)
    const hash = stored && (await hashOfStored(stored))
    const left = put[key]?.hash
    out.push({
      key,
      item: put[key]?.item ?? items.get(key),
      hash,
      changed:
        hash !== undefined &&
        left !== undefined &&
        hash !== left &&
        hash !== hashOf(keptIn(root, key)),
    })
  }
  return out
}

/** The files the media items a run touched name now, with the item of each. */
async function itemsNaming(db: Db, runId: string): Promise<Map<string, string>> {
  const { version, revision } = await currentSchemaState(db)
  const media = new DocumentRepository(db, { kind: 'media', nodeState: { version, revision } })
  const out = new Map<string, string>()
  for (const { nodeKey, kind } of await new TransferRunRepository(db).changes(runId)) {
    const item = kind === 'media' ? await media.byKey(nodeKey) : undefined
    const values = (item?.values ?? []).map((v) => ({ editor: v.editorAlias, value: v.value }))
    for (const key of blobKeysNamed(values)) out.set(key, normaliseUuid(nodeKey))
  }
  return out
}

/**
 * Puts back what a run replaced or, `again`, what that took out, keeping what is there now. One
 * told to stay does, and so does one that isn't as it was when the undo asked (story 1140).
 */
export async function revertMedia(
  store: MediaStore,
  dir: string,
  again: boolean,
  progress: RevertProgress,
  asked: AskedOfRevert | undefined,
): Promise<{ put: string[]; kept: string[] }> {
  const root = rootOf(dir, again)
  const stays = async (key: string) => {
    const was = asked?.media[key]
    if (!was) return false
    if (was.stays) return true
    const stored = await store.get(key)
    const hash = stored && (await hashOfStored(stored))
    return hash !== undefined && hash !== was.hash && hash !== hashOf(keptIn(root, key))
  }
  // Told once: a file already put back differs from what was there too.
  const files = (await progress.once('media', async () => {
    const found = { put: [] as string[], kept: [] as string[] }
    for (const key of keysUnder(root).sort()) found[(await stays(key)) ? 'kept' : 'put'].push(key)
    return found
  })) as { put: string[]; kept: string[] }
  if (!again)
    await progress.step('taken media', async () => {
      // Undoing this has nothing to do to what it leaves.
      for (const key of files.kept)
        rmSync(join(dir, REVERTED_MEDIA_DIR, ...key.split('/')), { force: true })
      await keepMedia(store, dir, files.put, REVERTED_MEDIA_DIR)
    })
  await progress.step('put media', async () => {
    const before = putOf(dir)
    const put: Record<string, PutFile> = {}
    for (const key of files.put)
      put[key] = { item: before[key]?.item ?? null, hash: await putFrom(store, root, key) }
    notePut(dir, put)
  })
  return files
}

const keysUnder = (root: string): string[] =>
  existsSync(root)
    ? readdirSync(root, { recursive: true, withFileTypes: true }).flatMap((entry) =>
        entry.isFile()
          ? [relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')]
          : [],
      )
    : []
