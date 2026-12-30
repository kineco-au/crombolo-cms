/**
 * The content files an export finds where it writes (story 1110), so that each item is left with
 * one: which item each names, and which go once it has written. docs/bundles.md, "Exported again".
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type Db,
  keysDeleted,
  LanguageRepository,
  looksLikeKey,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { seedKey } from './keys.ts'
import { groupMediaLanguages } from './media-files.ts'
import { mediaItemTypes } from './media-item-types.ts'
import {
  CONTENT_FILES_DIR,
  FOLDER_FILE,
  KIND_DIRS,
  kindDir,
  readSeed,
  type SeedItem,
  type SeedKind,
} from './read.ts'

const idOf = (path: string) => {
  const { dev, ino } = statSync(path, { bigint: true })
  return `${dev}:${ino}`
}

/**
 * What an export has written, told by what it is on disk: `a.jpg` written over `A.jpg` is one file
 * on a Mac or on Windows. Such a one is given its new name too.
 */
export class WrittenFiles {
  readonly #root: string
  readonly #ids = new Set<string>()
  readonly #names = new Map<string, Set<string>>()

  constructor(root: string) {
    this.#root = root
  }

  file(path: string, held: string | Uint8Array): void {
    this.#made(dirname(path))
    this.#asNamed(path)
    writeFileSync(path, held)
    this.#ids.add(idOf(path))
  }

  /** A folder that is an item of its own. */
  folder(path: string): void {
    this.#made(path)
    this.#ids.add(idOf(path))
  }

  has(path: string): boolean {
    return this.#ids.has(idOf(path))
  }

  #made(dir: string): void {
    this.#asNamed(dir)
    mkdirSync(dir, { recursive: true })
  }

  #asNamed(path: string): void {
    let dir = this.#root
    for (const name of relative(this.#root, path).split(sep)) {
      const at = join(dir, name)
      if (!existsSync(at)) return
      const names = this.#names.get(dir) ?? new Set(readdirSync(dir))
      this.#names.set(dir, names)
      if (!names.has(name)) {
        const id = idOf(at)
        const was = [...names].find(
          (each) =>
            each.toLowerCase() === name.toLowerCase() &&
            existsSync(join(dir, each)) &&
            idOf(join(dir, each)) === id,
        )
        if (was) {
          renameSync(join(dir, was), at)
          names.delete(was)
        }
        names.add(name)
      }
      dir = at
    }
  }
}

interface HeldFile {
  /** Relative to the site. */
  file: string
  /** None where the file can't be read as an item's. */
  item?: { kind: SeedKind; key: string }
  /** A folder that is an item, by its directory; `file` is its `.folder.ts`, there or not. */
  folder?: string
}

export interface HeldFiles {
  files: HeldFile[]
  /** Where each item's files are, as `<kind>/<path>`. */
  places: Map<string, string>
}

const asShown = (path: string) => path.split(sep).join('/')

/** Which item each content file names, by the key in it, else by the one its path gives. */
export async function heldFiles(db: Db, siteDir: string): Promise<HeldFiles> {
  const held: HeldFiles = { files: [], places: new Map() }
  if (!existsSync(join(siteDir, CONTENT_FILES_DIR))) return held
  const { items, findings } = readSeed(siteDir, { orphans: true })
  const { varies } = mediaItemTypes(db)
  const grouped = await groupMediaLanguages(items, {
    languages: new Map(
      (await new LanguageRepository(db).all()).map((l) => [l.isoCode.toLowerCase(), l.isoCode]),
    ),
    varies,
  })
  const unread = new Set(
    [...findings, ...grouped.findings].flatMap(({ file, code }) =>
      code === 'orphan-folder' ? [] : [asShown(file)],
    ),
  )
  const seen = new Set<string>()
  const add = (each: HeldFile) => {
    seen.add(each.file)
    held.files.push(each)
  }
  for (const item of grouped.items) {
    const at = `${kindDir(item.kind)}/${item.path}`
    const own = item.folder ? `${at}/${FOLDER_FILE}` : `${at}.ts`
    const files = item.folder ? [own] : filesOf(item, siteDir)
    const given = item.data.key
    const bad =
      (item.kind === 'media' || item.folder) && item.file === null && unread.has(own)
        ? true
        : given !== undefined && !(typeof given === 'string' && looksLikeKey(given))
    const key = given === undefined ? seedKey(`${item.kind}/${item.path}`) : String(given)
    const named = bad ? {} : { item: { kind: item.kind, key: normaliseUuid(key) } }
    if (named.item) held.places.set(named.item.key, `${item.kind}/${item.path}`)
    for (const file of files) add({ file, ...named, ...(item.folder ? { folder: at } : {}) })
  }
  for (const file of unread) if (!seen.has(file)) add({ file })
  return held
}

const filesOf = (item: SeedItem, siteDir: string): string[] => [
  ...(item.file ? [asShown(item.file)] : []),
  ...[item.source, ...(item.languages ?? []).map(({ source }) => source)].flatMap((source) =>
    source ? [asShown(relative(siteDir, source))] : [],
  ),
]

export interface LeftFile {
  file: string
  why: string
}

const TYPES: Readonly<Record<SeedKind, readonly string[]>> = {
  content: [ObjectTypes.Document],
  library: [ObjectTypes.Element, ObjectTypes.ElementContainer],
  media: [ObjectTypes.Media],
}

/** Takes away what an export's folder still has of items that are elsewhere now, or gone. */
export async function tidyHeld(
  db: Db,
  siteDir: string,
  held: HeldFiles,
  done: {
    written: WrittenFiles
    /** Where each item was written, or would have been, by key. */
    paths: ReadonlyMap<string, { kind: SeedKind; path: string }>
    /** Items whose own file couldn't be read. */
    unread: ReadonlySet<string>
    /** The pages left out as ones whoever asks may not open. */
    withheld: readonly NodeRow[]
    opens?: ((page: NodeRow) => Promise<boolean>) | undefined
    /** The kinds it wrote all of. */
    whole: ReadonlySet<SeedKind>
    /** The pages it was asked for. */
    roots: readonly NodeRow[]
  },
): Promise<{ removed: string[]; left: LeftFile[] }> {
  const removed: string[] = []
  const left: LeftFile[] = []
  const { written, paths, unread, whole } = done
  const on = (path: string) => resolve(siteDir, path)
  const rest = held.files.filter(({ file, folder }) =>
    existsSync(on(file))
      ? !written.has(on(file))
      : folder !== undefined && existsSync(on(folder)) && !written.has(on(folder)),
  )
  const keys = [...new Set(rest.flatMap(({ item }) => item?.key ?? []))]
  const nodes = new Map(
    (await new NodeRepository(db).byKeys(keys)).flatMap((node) =>
      node.workspaceId ? [] : [[node.key, node] as const],
    ),
  )
  const deleted = await keysDeleted(
    db,
    keys.filter((key) => !nodes.has(key)),
  )
  const folders = done.roots.flatMap(({ key }) => {
    const at = paths.get(normaliseUuid(key))
    return at ? [`${kindDir('content')}/${at.path}/`] : []
  })
  const lookedAt = (file: string) =>
    (Object.keys(KIND_DIRS) as SeedKind[]).some(
      (kind) => whole.has(kind) && file.startsWith(`${kindDir(kind)}/`),
    ) || folders.some((folder) => file.startsWith(folder))
  const below = (node: NodeRow, tops: readonly NodeRow[]) =>
    tops.some((top) => node.path.split(',').includes(String(top.id)))

  /** Whether it goes, or why it stays; undefined for what whoever asks isn't told of. */
  const fate = async ({ file, item }: HeldFile): Promise<'goes' | string | undefined> => {
    if (!item) return lookedAt(file) ? 'it can’t be read as a content file' : undefined
    const at = paths.get(item.key)
    if (at?.kind === item.kind) {
      if (unread.has(item.key)) return 'the file the site has for it couldn’t be read'
      return lookedAt(file) ? 'goes' : 'what it is of is in another file too'
    }
    if (!lookedAt(file)) return undefined
    const node = nodes.get(item.key)
    if (!node) return deleted.has(item.key) ? 'goes' : 'it names nothing on this site'
    if (!TYPES[item.kind].includes(node.objectType ?? '')) return 'it names nothing on this site'
    if (below(node, done.withheld) || (done.opens && !(await done.opens(node)))) return undefined
    if (node.trashed) return 'goes'
    return whole.has(item.kind) || below(node, done.roots) ? undefined : 'goes'
  }

  const emptied: string[] = []
  for (const each of rest) {
    const is = existsSync(on(each.file))
    const says = await fate(each)
    if (says === 'goes') {
      if (is) {
        rmSync(on(each.file))
        removed.push(each.file)
      }
      emptied.push(each.folder ?? dirname(each.file))
    } else if (says && is) left.push({ file: each.file, why: says })
  }
  for (const dir of emptied) prune(on(dir), siteDir, written)
  const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return { removed: removed.sort(inOrder), left: left.sort((a, b) => inOrder(a.file, b.file)) }
}

/** Takes away a folder that is left empty, and those above it that are for that. */
function prune(from: string, siteDir: string, written: WrittenFiles): void {
  const tops = new Set(
    Object.keys(KIND_DIRS).map((kind) => resolve(siteDir, kindDir(kind as SeedKind))),
  )
  for (let dir = from; !tops.has(dir) && existsSync(dir); dir = dirname(dir)) {
    if (written.has(dir)) return
    const names = readdirSync(dir)
    // The Finder's, which is nobody's file.
    if (names.some((name) => name !== '.DS_Store')) return
    for (const name of names) rmSync(join(dir, name))
    rmdirSync(dir)
  }
}
