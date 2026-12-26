/**
 * What `media export` reads (story 845): this site's media library, or, with --profile, a
 * hosted site's through the remote protocol; and the folder it writes into, which takes
 * nothing outside itself whatever a site calls its files.
 */
import { once } from 'node:events'
import { createWriteStream } from 'node:fs'
import { lstat, mkdir, rename, rm } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import {
  bootstrapDatabase,
  type ExportEntry,
  type ExportPage,
  exportedFile,
  exportPage,
  FILE_SIZE_HEADER,
  hashOfStored,
  languageFileName,
  MediaFileStore,
  MediaLibraryError,
  mediaStoreFor,
  safeFileName,
  streamOf,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { type HostedSite, hostedOrHere, type ProfileFlagValues } from '../profiles/choose.ts'
import { problemOf, sha256File } from '../remote/client.ts'
import { commandActor } from './acting.ts'
import { refusal } from './media-library.ts'
import { transferClient } from './media-transfer.ts'
import { siteConfig } from './site.ts'

const PAGE = 100

interface Asked {
  item?: string
  under?: string
  culture?: string
}

/** A file as the site has it, `same` where the one here holds the same bytes. */
type Fetched = 'same' | 'missing' | { size: number; bytes: AsyncIterable<Uint8Array> }

export interface ExportSite {
  page(asked: Asked & { skip: number }): Promise<ExportPage>
  /** An item's file in a language; `have` is the file here already. */
  file(key: string, culture: string | null, have?: { size: number; path: string }): Promise<Fetched>
}

/** Runs `work` on the site chosen: this one, a folder profile's, or a hosted one. */
export async function withMediaExport<T>(
  flags: ProfileFlagValues,
  work: (site: ExportSite) => Promise<T>,
): Promise<T> {
  const hosted = hostedOrHere(flags)
  try {
    if (hosted) return await work(await hostedExport(hosted))
    const config = await siteConfig()
    const { db } = await bootstrapDatabase(config)
    try {
      const files = new MediaFileStore(await mediaStoreFor(config))
      return await work({
        page: (asked) => exportPage(db, commandActor(), { ...asked, take: PAGE }),
        async file(key, culture, have) {
          const stored = await exportedFile(db, files, commandActor(), key, culture)
          if (!stored) return 'missing'
          if (
            have?.size === stored.size &&
            (await sha256File(have.path)) === (await hashOfStored(stored))
          )
            return 'same'
          return { size: stored.size, bytes: streamOf(stored) }
        },
      })
    } finally {
      await db.close()
    }
  } catch (error) {
    throw error instanceof MediaLibraryError ? refusal(error) : error
  }
}

async function hostedExport(site: HostedSite): Promise<ExportSite> {
  const { ask, json } = await transferClient(site, 'give the files of its media')
  return {
    page: ({ skip, ...asked }) =>
      json(`media-files?${new URLSearchParams({ ...asked, skip: String(skip), take: `${PAGE}` })}`),
    async file(key, culture, have) {
      const query = new URLSearchParams({
        ...(culture === null ? {} : { culture }),
        ...(have ? { size: String(have.size), sha256: await sha256File(have.path) } : {}),
      })
      const response = await ask(`media-files/${encodeURIComponent(key)}?${query}`)
      if (response.status === 204) return 'same'
      if (!response.ok) {
        const problem = await problemOf(response)
        if (problem.problem.code === 'file-missing') return 'missing'
        throw problem
      }
      const said = response.headers.get(FILE_SIZE_HEADER)
      return {
        size: said === null ? Number.NaN : Number(said),
        bytes: (response.body ?? new Blob([]).stream()) as unknown as AsyncIterable<Uint8Array>,
      }
    },
  }
}

/** Names Windows keeps for its devices, whatever follows a dot. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/

/** One part of a path under --out: a plain name on every system, whatever the site calls it. Pure. */
export function outName(name: string): string {
  const plain = safeFileName(name).replace(/\.+$/, '')
  const extension = extname(plain).slice(0, 20)
  const short = `${plain.slice(0, plain.length - extname(plain).length).slice(0, 180)}${extension}`
  return RESERVED.test(short) ? `_${short}` : short
}

const numbered = (name: string, n: number) => {
  if (n < 2) return name
  const extension = extname(name)
  return `${name.slice(0, name.length - extension.length)}-${n}${extension}`
}

/** An item's files as they are named: its own, and beside it one for each other language. Pure. */
export function namesOf(
  entry: ExportEntry,
  culture: string | null,
): Array<{ culture: string | null; name: string; own: boolean }> {
  const files = entry.files.filter((f) => !culture || f.culture === null || f.culture === culture)
  const plain = entry.files.some((f) => f.culture === entry.main) ? entry.main : undefined
  return files.map((f) => {
    const extension = /^\.[A-Za-z0-9]{1,16}$/.test(f.extension) ? f.extension : ''
    const whole =
      extname(entry.name).toLowerCase() === extension.toLowerCase()
        ? entry.name
        : `${entry.name}${extension}`
    const own = f.culture !== null && f.culture !== plain && !culture
    const base = outName(own && extname(entry.name) ? entry.name : whole)
    const tag = (f.culture ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 35)
    return {
      culture: f.culture,
      own,
      name: own ? languageFileName(base, tag, extension) : base,
    }
  })
}

/** A folder being written into: which names are taken, told apart as a disk that ignores case does. */
class Folder {
  readonly #taken = new Set<string>()
  readonly path: string

  constructor(path: string) {
    this.path = path
  }

  /** These names, or the first numbering of them nothing here has, kept together. */
  claim(names: (n: number) => string[]): string[] {
    for (let n = 1; ; n++) {
      const wanted = names(n)
      if (wanted.some((name) => this.#taken.has(name.toLowerCase()))) continue
      for (const name of wanted) this.#taken.add(name.toLowerCase())
      return wanted
    }
  }
}

const isThere = (path: string) =>
  lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })

/** Makes a folder under --out; a link or a file in its place is refused, not followed. */
async function makeFolder(path: string): Promise<void> {
  const there = await isThere(path)
  if (!there) await mkdir(path)
  else if (!there.isDirectory())
    throw new CliError('refused', `${path} is not a folder, so nothing is written into it.`)
}

/** Writes a file under a name of its own first, so one cut short is never taken for a whole one. */
async function writeWhole(
  path: string,
  part: string,
  { size, bytes }: Exclude<Fetched, string>,
  shown: string,
): Promise<number> {
  const cutShort = (why?: string) =>
    new CliError('unavailable', `${shown} did not arrive whole${why ? `: ${why}` : ''}.`, {
      hint: 'Run it again: what was written is not fetched again.',
    })
  await rm(part, { force: true })
  // `wx`: made here, never through a link put in its place.
  const sink = createWriteStream(part, { flags: 'wx' })
  let failed: Error | undefined
  sink.on('error', (error) => {
    failed = error
  })
  let got = 0
  try {
    const reading = bytes[Symbol.asyncIterator]()
    for (;;) {
      let next: IteratorResult<Uint8Array>
      try {
        next = await reading.next()
      } catch (error) {
        throw cutShort(error instanceof Error ? error.message : String(error))
      }
      if (next.done) break
      got += next.value.byteLength
      if (!(got <= size)) throw cutShort()
      if (failed) throw failed
      if (!sink.write(next.value)) await once(sink, 'drain')
    }
    if (got !== size) throw cutShort()
    await new Promise<void>((done, stop) => {
      if (failed) stop(failed)
      sink.once('error', stop)
      sink.end(() => done())
    })
    await rename(part, path)
    return got
  } catch (error) {
    sink.destroy()
    // Until it is closed it may still be being made, and would be there after its removal.
    if (!sink.closed) await new Promise<void>((done) => sink.once('close', () => done()))
    await rm(part, { force: true })
    throw error
  }
}

export interface Exported {
  files: number
  bytes: number
  skipped: number
  missing: string[]
}

/** Writes what `asked` names, or the whole library, into a folder as files in folders. */
export async function exportInto(
  site: ExportSite,
  out: string,
  asked: { folder?: string; culture?: string },
): Promise<Exported> {
  const done: Exported = { files: 0, bytes: 0, skipped: 0, missing: [] }
  const root = resolve(out)
  const seen = new Set<string>()
  let culture: string | null = null

  const each = async (query: Asked, visit: (entry: ExportEntry) => Promise<void>) => {
    for (let skip = 0; ; ) {
      const page = await site.page({ ...query, skip })
      if (query.culture) culture = page.culture
      for (const entry of page.items) await visit(entry)
      skip += page.items.length
      if (page.items.length === 0 || skip >= page.total) return
    }
  }

  const writeItem = async (entry: ExportEntry, into: Folder, ready: () => Promise<void>) => {
    const files = namesOf(entry, culture)
    if (files.length === 0) return
    const names = into.claim((n) =>
      namesOf({ ...entry, name: numbered(outName(entry.name), n) }, culture).map((f) => f.name),
    )
    for (const [at, file] of files.entries()) {
      const name = names[at] as string
      const path = join(into.path, name)
      const there = await isThere(path)
      if (there?.isDirectory())
        throw new CliError('refused', `${path} is a folder, so no file is written there.`)
      const fetched = await site.file(
        entry.key,
        file.culture,
        there?.isFile() ? { size: there.size, path } : undefined,
      )
      if (fetched === 'same') done.skipped += 1
      else if (fetched === 'missing')
        done.missing.push(file.own ? `${entry.name} (${file.culture})` : entry.name)
      else {
        await ready()
        done.bytes += await writeWhole(path, join(into.path, `.${name}.part`), fetched, name)
        done.files += 1
      }
    }
  }

  const write = async (entry: ExportEntry, into: Folder, ready: () => Promise<void>) => {
    if (seen.has(entry.key)) return
    seen.add(entry.key)
    if (entry.files.length > 0) return writeItem(entry, into, ready)
    // A folder, or an item with nothing uploaded: made once there is something to go in it.
    let folder: Folder | undefined
    let made = false
    const makeIt = async () => {
      if (made) return
      await ready()
      await makeFolder((folder as Folder).path)
      made = true
    }
    await each({ under: entry.key }, async (child) => {
      if (!folder) {
        const [name] = into.claim((n) => [numbered(outName(entry.name), n)])
        folder = new Folder(join(into.path, name as string))
        const there = await isThere(folder.path)
        if (there) await makeIt()
      }
      await write(child, folder, makeIt)
    })
  }

  const top = new Folder(root)
  const first = {
    ...(asked.folder ? { item: asked.folder } : {}),
    ...(asked.culture ? { culture: asked.culture } : {}),
  }
  await each(first, (entry) => write(entry, top, () => mkdir(root, { recursive: true }).then()))
  await mkdir(root, { recursive: true })
  return done
}
