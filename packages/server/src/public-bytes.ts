/**
 * The bytes of the public files that workspaces and changes hold (story 1221): kept in the media
 * store from the moment they are taken, streamed both ways, and never at an address. Which are let
 * go is `bytesToLetGo`'s to say. docs/workspaces.md, "Public files".
 */
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { open as openFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type PublicBytes, publicLine, readPublicLine } from '@crombolo/core'
import { type Db, PublicBlobRepository } from '@crombolo/data'
import { hashFile } from '@crombolo/transfer'
import { logger } from './logging.ts'
import { mediaStoreFor } from './media-files.ts'
import { type MediaStore, type StoredFile, streamOf } from './media-store.ts'
import { publicFilesIn } from './site-public.ts'

const log = logger('publish')

const FOLDER = '.public'
/** Bytes stored for a row that was never written, a server having stopped between the two. */
const ORPHAN_MS = 24 * 60 * 60_000

/** A place of its own each time, which nothing tells anyone: a sha alone never finds the file. */
const placeFor = (sha256: string) =>
  `${FOLDER}/${sha256}/${Date.now().toString(36)}-${crypto.randomUUID()}`

const storedSince = (key: string): number =>
  Number.parseInt(key.split('/').at(-1)?.split('-')[0] ?? '', 36)

interface Hashed {
  size: number
  modified: number
  line: string
}
const hashed = new Map<string, Hashed>()
const HASHES_KEPT = 5_000

const remembered = (file: string): { line?: string; size: number; modified: number } => {
  const { size, mtimeMs: modified } = statSync(file)
  const known = hashed.get(file)
  return known?.size === size && known.modified === modified
    ? { line: known.line, size, modified }
    : { size, modified }
}

const remember = (file: string, sha256: string, { size, modified }: Omit<Hashed, 'line'>) => {
  if (hashed.size >= HASHES_KEPT) hashed.clear()
  const line = publicLine({ sha256, size })
  hashed.set(file, { size, modified, line })
  return line
}

/** What is known of a file's bytes follows it to where it is put. */
export function moveHash(from: string, to: string): void {
  const known = hashed.get(from)
  if (known) hashed.set(to, known)
}

/** The line that stands for a file on disk, or null where there is none. */
export function publicLineAt(file: string): string | null {
  if (!existsSync(file) || !statSync(file).isFile()) return null
  const { line, size, modified } = remembered(file)
  return line ?? remember(file, hashFile(file), { size, modified })
}

/** Hashes files ahead of `publicLineAt`, a piece at a time, so that a large one stops nobody else. */
export async function hashAhead(files: Iterable<string>): Promise<void> {
  for (const file of files) {
    if (!existsSync(file) || !statSync(file).isFile()) continue
    const { line, size, modified } = remembered(file)
    if (line !== undefined) continue
    const hasher = new Bun.CryptoHasher('sha256')
    for await (const piece of Bun.file(file).stream()) hasher.update(piece)
    remember(file, hasher.digest('hex'), { size, modified })
  }
}

/** The bytes of a public file can't be had, or aren't what its line says. */
export class PublicBytesLost extends Error {
  constructor(readonly bytes: PublicBytes) {
    super(`The bytes of a public file (sha256 ${bytes.sha256}) can’t be found in the media store.`)
    this.name = 'PublicBytesLost'
  }
}

export interface PublicBytesKept {
  /** Keeps a file on disk, whose SHA-256 the caller has worked out or `publicLineAt` does. */
  keep(file: string, known?: PublicBytes): Promise<PublicBytes>
  /** Keeps those of `files` that a folder has, whatever they are called there. */
  keepFrom(folder: string, files: readonly PublicBytes[]): Promise<void>
  /** Of these, the ones that aren't kept. */
  lacking(files: readonly PublicBytes[]): Promise<PublicBytes[]>
  open(bytes: PublicBytes): Promise<StoredFile | undefined>
  /** Writes them to a path that isn't there yet; nothing is left where it can't be done. */
  place(bytes: PublicBytes, target: string): Promise<void>
  /** Lets go what nothing names any more. */
  letGo(now?: Date): Promise<void>
}

/** The same, opened when it is first asked for. */
export type PublicBytesFor = () => Promise<PublicBytesKept>

export function publicBytesFor(
  db: Db,
  config: { mediaStore?: MediaStore | undefined; mediaDir: string },
): PublicBytesFor {
  let store: Promise<MediaStore> | undefined
  return async () => {
    store ??= mediaStoreFor(config)
    return keptPublicBytes(db, await store)
  }
}

export function keptPublicBytes(db: Db, store: MediaStore): PublicBytesKept {
  const rows = new PublicBlobRepository(db)
  const open = async (bytes: PublicBytes) => {
    const found = await rows.find(bytes)
    const file = found && (await store.get(found.storedAs))
    return file && file.size === bytes.size ? file : undefined
  }
  const kept: PublicBytesKept = {
    open,

    async keepFrom(folder, files) {
      const wanted = new Map(files.map((one) => [publicLine(one), one]))
      const sizes = new Set(files.map(({ size }) => size))
      for (const path of wanted.size > 0 ? publicFilesIn(folder) : []) {
        const file = join(folder, path)
        if (wanted.size === 0) return
        if (!existsSync(file) || !sizes.has(statSync(file).size)) continue
        await hashAhead([file])
        const line = publicLineAt(file) ?? ''
        const one = wanted.get(line)
        if (one) await kept.keep(file, one)
        wanted.delete(line)
      }
    },

    async lacking(files) {
      const held = await rows.held(files)
      const out: PublicBytes[] = []
      for (const one of new Map(files.map((f) => [f.sha256, f])).values()) {
        const kept = held.get(one.sha256)
        const there = kept && kept.size === one.size ? await store.get(kept.storedAs) : undefined
        if (there?.size !== one.size) out.push(one)
      }
      return out
    },

    async keep(file, known) {
      if (!known) await hashAhead([file])
      const bytes = known ?? readPublicLine(publicLineAt(file) ?? '')
      if (!bytes) throw new Error(`${file} is not there to be kept.`)
      if ((await rows.held([bytes])).size > 0 && (await open(bytes))) return bytes
      const key = placeFor(bytes.sha256)
      const before = statSync(file)
      await store.put(key, Bun.file(file), {
        contentType: 'application/octet-stream',
        private: true,
      })
      const after = statSync(file)
      // One changed as it was copied isn't what its line says.
      if (
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        (await store.get(key))?.size !== bytes.size
      ) {
        await store.delete(key)
        throw new Error(`${file} changed while it was being kept.`)
      }
      const under = await rows.keep(bytes, key)
      if (under === key) return bytes
      if (await open(bytes)) await store.delete(key)
      else await rows.storedAgain(bytes, key)
      return bytes
    },

    async place(bytes, target) {
      const file = await open(bytes)
      if (!file) throw new PublicBytesLost(bytes)
      mkdirSync(dirname(target), { recursive: true })
      const hasher = new Bun.CryptoHasher('sha256')
      let size = 0
      const out = await openFile(target, 'wx')
      try {
        try {
          for await (const piece of streamOf(file)) {
            hasher.update(piece)
            size += piece.length
            for (let at = 0; at < piece.length; )
              at += (await out.write(piece, at, piece.length - at)).bytesWritten
          }
        } finally {
          await out.close()
        }
        if (size !== bytes.size || hasher.digest('hex') !== bytes.sha256)
          throw new PublicBytesLost(bytes)
        const { size: written, mtimeMs: modified } = statSync(target)
        remember(target, bytes.sha256, { size: written, modified })
      } catch (error) {
        rmSync(target, { force: true })
        throw error
      }
    },

    async letGo(now = new Date()) {
      try {
        for (const key of await rows.letGo(now)) await store.delete(key)
        const kept = await rows.storedKeys()
        for (const key of await store.list(`${FOLDER}/`))
          if (!kept.has(key) && now.getTime() - storedSince(key) > ORPHAN_MS)
            await store.delete(key)
      } catch (error) {
        log.warning('The bytes of public files nothing holds were left for later: {error}', {
          error: String(error),
        })
      }
    },
  }
  return kept
}
