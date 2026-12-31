/**
 * The bytes of the public files a change names, moved beside it (story 1221): which of them a site
 * lacks, one taken by its SHA-256, one given from a change or a workspace the person may take, and
 * a change packed with them for somebody to carry. docs/remote-protocol.md, "A change's public files".
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type PublicBytes, readPublicLine } from '@crombolo/core'
import {
  CHANGE_PUBLIC_DIR,
  type ChangeBundle,
  type ChangePublicFile,
  publicFilesOf,
  writeChangeBundle,
} from '@crombolo/transfer'
import { streamOf } from './media-store.ts'
import { type PublicBytesFor, type PublicBytesKept, PublicBytesLost } from './public-bytes.ts'
import { TarballWriter } from './tar.ts'

const PUBLIC_UPLOADS = /^(workspaces\/[0-9a-f-]{36}\/public-files|changes\/files\/[0-9a-f]{64})$/i

/** Whether a request carries a public file's bytes, so is held to the size of one. Pure. */
export const takesPublicFile = (method: string, pathname: string, root: string): boolean =>
  method === 'PUT' &&
  pathname.startsWith(`${root}/`) &&
  PUBLIC_UPLOADS.test(pathname.slice(root.length + 1))

export const SHA256 = /^[0-9a-f]{64}$/

/** How many files one question may name. */
const MOST_ASKED = 20_000

/** The files a request asks about, or undefined where it doesn't say. Pure. */
export function filesAsked(body: unknown): ChangePublicFile[] | undefined {
  const files = (body as { files?: unknown } | null)?.files
  if (!Array.isArray(files) || files.length > MOST_ASKED) return undefined
  const read = files.flatMap((one: Partial<ChangePublicFile> | null) =>
    one &&
    typeof one.sha256 === 'string' &&
    SHA256.test(one.sha256) &&
    typeof one.size === 'number' &&
    Number.isSafeInteger(one.size) &&
    one.size >= 0
      ? [
          {
            path: typeof one.path === 'string' ? one.path : one.sha256,
            sha256: one.sha256,
            size: one.size,
          },
        ]
      : [],
  )
  return read.length === files.length ? read : undefined
}

/** The file of that SHA-256 among the lines a change or a workspace leaves. Pure. */
export function namedAmong(
  sha256: string,
  lines: Iterable<string | null>,
): PublicBytes | undefined {
  for (const line of lines) {
    const bytes = line === null ? undefined : readPublicLine(line)
    if (bytes?.sha256 === sha256) return bytes
  }
  return undefined
}

/**
 * Those of `files` this site doesn't have. One it serves already counts as had, its bytes kept
 * there and then, so that it may be replaced before they are needed.
 */
export async function lackingHere(
  kept: PublicBytesKept,
  publicDir: string,
  files: readonly PublicBytes[],
): Promise<PublicBytes[]> {
  const lacking = await kept.lacking(files)
  if (lacking.length === 0) return []
  await kept.keepFrom(publicDir, lacking)
  return kept.lacking(lacking)
}

/** Bytes given as they are read. */
export async function givenBytes(
  kept: PublicBytesKept,
  bytes: PublicBytes,
  method: string,
): Promise<Response | undefined> {
  const file = await kept.open(bytes)
  if (!file) return undefined
  return new Response(method === 'HEAD' || bytes.size === 0 ? '' : webStream(streamOf(file)), {
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': String(bytes.size),
      'crombolo-sha256': bytes.sha256,
      'cache-control': 'private, no-store',
    },
  })
}

function webStream(chunks: AsyncIterable<Uint8Array>): ReadableStream<Uint8Array> {
  const from = chunks[Symbol.asyncIterator]()
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await from.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    async cancel() {
      await from.return?.()
    },
  })
}

/** A change packed with its public files' bytes, for somebody to carry; no file of it is left here. */
export async function packedWhole(
  change: ChangeBundle,
  media: ReadonlyMap<string, Uint8Array>,
  publicBytes: PublicBytesFor | undefined,
): Promise<{ body: ReadableStream<Uint8Array>; size: number; sha256: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'crombolo-change-out-'))
  const at = join(dir, 'change.tgz')
  try {
    const out = TarballWriter.create(at)
    try {
      const encoder = new TextEncoder()
      for (const file of writeChangeBundle(change, media))
        await out.add(file.path, file.bytes ?? encoder.encode(file.text ?? ''))
      const wanted = new Map(publicFilesOf(change).map((one) => [one.sha256, one]))
      const kept = wanted.size > 0 ? await publicBytes?.() : undefined
      for (const one of wanted.values()) {
        const file = await kept?.open(one)
        if (!file) throw new PublicBytesLost(one)
        await out.addStream(`${CHANGE_PUBLIC_DIR}/${one.sha256}`, one.size, streamOf(file))
      }
      await out.close()
    } catch (error) {
      await out.abort()
      throw error
    }
    const hasher = new Bun.CryptoHasher('sha256')
    for await (const piece of Bun.file(at).stream()) hasher.update(piece)
    const { size } = statSync(at)
    // Held open, it is read to its end though its name is gone.
    const held = await open(at, 'r')
    return {
      body: webStream(held.createReadStream()),
      size,
      sha256: hasher.digest('hex'),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
