/**
 * A publish's files written beside their places, under other names, until it has committed (story
 * 1098): one that can't be written refuses it while nothing has changed. docs/workspaces.md,
 * "Stopped halfway".
 */
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, sep } from 'node:path'
import { heldAsBytes, isPublicFileKey } from '@crombolo/core'
import {
  type Db,
  fileHash,
  isListedSiteFile,
  Locks,
  SiteFileRepository,
  UnfinishedWorkRepository,
} from '@crombolo/data'
import { isNeverCode, isPlainFilePath } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'
import {
  type FileChange,
  type FilesDirs,
  fileAt,
  filesHands,
  finishEarlierFiles,
  MAIN_FILES,
  type MainFiles,
  publishedRoots,
  saidOnDisk,
} from './main-files.ts'
import {
  hashStart,
  nextForPrepared,
  type PreparedName,
  preparedName,
  readPreparedName,
} from './prepared-names.ts'
import { publicBytesFor } from './public-bytes.ts'
import { type ReadyPublicFiles, sweepPublicReady } from './public-ready.ts'
import { databaseId, recoverPublishes } from './publish-journal.ts'

const log = logger('publish')

/** A file of a publish that can't be written, or taken away. */
export class NotPrepared extends Error {
  constructor(
    readonly file: string,
    override readonly cause: unknown,
  ) {
    super(`${file} can't be written: ${String(cause)}`)
  }
}

const hashOf = (text: string | null) => (text === null ? undefined : fileHash(text))

/** Takes a prepared file away, with the folders made to hold it that hold nothing else. */
function removePrepared(file: string, made: number): void {
  rmSync(file, { force: true })
  let folder = dirname(file)
  for (let left = made; left > 0; left--) {
    if (!existsSync(folder) || readdirSync(folder).length > 0) return
    rmdirSync(folder)
    folder = dirname(folder)
  }
}

/**
 * Writes each file that changes beside its place, and tries that one that goes may be taken away.
 * Answers them with the name each is under, and what takes all of them away again.
 */
export function prepareFiles(
  dirs: FilesDirs,
  files: readonly FileChange[],
  id: string,
  ready?: ReadyPublicFiles,
): { files: FileChange[]; remove(): void } {
  const written: Array<{ file: string; made: number }> = []
  const remove = () => {
    for (const { file, made } of written.splice(0).reverse())
      try {
        removePrepared(file, made)
      } catch (error) {
        log.warning('{file} is left, and goes as a server next starts: {error}', {
          file,
          error: String(error),
        })
      }
  }
  const prepare = (change: FileChange): FileChange => {
    if (change.before === change.after) return change
    const file = fileAt(dirs, change.key)
    try {
      const there = existsSync(file) ? statSync(file) : undefined
      if (there) {
        if (!there.isFile()) throw new Error('A folder is in its place.')
        accessSync(file, constants.W_OK)
      }
      const folder = dirname(file)
      const first = mkdirSync(folder, { recursive: true })
      const made = first ? relative(dirname(first), folder).split(sep).length : 0
      const prepared = preparedName({
        name: file.slice(folder.length + 1),
        id,
        made,
        before: hashStart(hashOf(change.before)),
        as: change.after === null ? 'gone' : 'new',
      })
      written.push({ file: join(folder, prepared), made })
      const beside = join(folder, prepared)
      if (change.after !== null && heldAsBytes(change.key, change.after)) {
        if (!ready?.putAt(change.key, change.after, beside))
          throw new Error('It was not made ready.')
        if (there && !isPublicFileKey(change.key)) chmodSync(beside, there.mode & 0o777)
      } else
        writeFileSync(beside, change.after ?? '', {
          flag: 'wx',
          ...(there ? { mode: there.mode & 0o777 } : {}),
        })
      return { ...change, prepared }
    } catch (error) {
      throw new NotPrepared(file, error)
    }
  }
  try {
    noteFolders(dirs, files)
    return { files: files.map(prepare), remove }
  } catch (error) {
    remove()
    throw error
  }
}

const WELL_KNOWN = 'public/.well-known/'

interface Found extends PreparedName {
  key: string
  file: string
  /** The file it is to be. */
  target: string
}

/** Folders every site's code is in; what else one holds may be large, so none of it is looked through. */
const CODE_FOLDERS = ['routes', 'jobs', 'middleware', 'handlers']

const foldersFile = (site: string) => join(site, '.crombolo', 'prepared-in.json')

/** The folders a note names that are looked in: in the site, where a change may hold code. Pure. */
export const foldersNoted = (said: unknown): string[] =>
  Array.isArray(said)
    ? [...new Set(said.filter(isPlainFilePath))]
        .filter((one) => !isNeverCode(one) && !CODE_FOLDERS.includes(one.split('/')[0] ?? ''))
        .sort()
    : []

/** The other folders of the site's code a publish has prepared files in, by path in the site. */
export function foldersPrepared(site: string): string[] {
  try {
    return foldersNoted(JSON.parse(readFileSync(foldersFile(site), 'utf8')))
  } catch {
    return []
  }
}

/** Whether a folder is there and in the site's, wherever a link in its path leads. */
const isWithin = (site: string, at: string): boolean =>
  existsSync(at) && realpathSync(at).startsWith(`${realpathSync(site)}${sep}`)

/** Notes where these go before the first is written, so that a start looks there and nowhere else. */
function noteFolders(dirs: FilesDirs, files: readonly FileChange[]): void {
  const site = publishedRoots(dirs).find(({ prefix }) => prefix === 'site/')?.dir
  if (!site) return
  const known = foldersPrepared(site)
  const all = foldersNoted([
    ...known,
    ...files.flatMap(({ key, before, after }) =>
      key.startsWith('site/') && before !== after ? [posix.dirname(key.slice('site/'.length))] : [],
    ),
  ])
  if (all.length === known.length) return
  const file = foldersFile(site)
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileAtomic(file, JSON.stringify(all))
  } catch (error) {
    throw new NotPrepared(file, error)
  }
}

/** Every prepared file in the folders a publish writes in. */
function preparedIn(dirs: FilesDirs): Found[] {
  const out: Found[] = []
  const roots = publishedRoots(dirs)
  const site = roots.find(({ prefix }) => prefix === 'site/')?.dir
  // What has a place of its own is looked in there, and what a change never holds not at all.
  const passed = (at: string) =>
    roots.some(({ dir }) => dir === at) ||
    (site !== undefined && at.startsWith(site) && isNeverCode(relative(site, at)))
  const walk = (at: string, prefix: string, deep = true) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!deep) continue
        const folder = join(at, entry.name)
        const key = `${prefix}${entry.name}/`
        if ((entry.name.startsWith('.') && key !== WELL_KNOWN) || entry.name === 'node_modules')
          continue
        if (!(prefix.startsWith('site/') && passed(folder))) walk(folder, key)
        continue
      }
      const said = readPreparedName(entry.name)
      if (said)
        out.push({
          ...said,
          key: `${prefix}${said.name}`,
          file: join(at, entry.name),
          target: join(at, said.name),
        })
    }
  }
  for (const { prefix, dir } of roots) walk(dir, prefix, prefix !== 'site/')
  if (site) {
    for (const name of CODE_FOLDERS) walk(join(site, name), `site/${name}/`)
    for (const folder of foldersPrepared(site)) {
      const at = join(site, folder)
      if (!passed(at) && isWithin(site, at)) walk(at, `site/${folder}/`, false)
    }
  }
  return out
}

/**
 * Ends what a stopped publish left in this folder that no note names: put in place where the site
 * lists it and the file is as it was before, since another server finished that publish in a folder of its
 * own, and removed otherwise. Under the schema lock, which a publish still running holds.
 */
export async function endPrepared(db: Db, dirs: FilesDirs): Promise<void> {
  sweepPublicReady(dirs.publicDir)
  sweepPublicReady(fileAt(dirs, 'site/.crombolo'))
  const site = publishedRoots(dirs).find(({ prefix }) => prefix === 'site/')?.dir
  const note = site && foldersFile(site)
  if (preparedIn(dirs).length === 0 && !(note && existsSync(note))) return
  await db.locks.withLock(Locks.Schema, async () => {
    const database = await databaseId(db)
    const works = await new UnfinishedWorkRepository(db).all([MAIN_FILES.kind])
    const noted = new Set(
      works.flatMap((work) =>
        (work.payload as MainFiles).files.flatMap(({ prepared }) => prepared ?? []),
      ),
    )
    const list = new SiteFileRepository(db)
    const lists = (await list.currentTree()) !== undefined
    const listed = await list.list()
    const put: string[] = []
    // The folders made for several are counted by the first of them, so it goes last.
    for (const each of preparedIn(dirs).sort((a, b) => a.made - b.made)) {
      // The site keeps no list of its public files or its own code, and one may be large, so none is read.
      const unread = isPublicFileKey(each.key) || each.key.startsWith('site/')
      const next = nextForPrepared(
        { ...each, hash: unread ? '' : fileHash(readFileSync(each.file, 'utf8')) },
        {
          database,
          noted: noted.has(each.file.slice(dirname(each.file).length + 1)),
          now: unread ? undefined : hashOf(saidOnDisk(dirs, each.key)),
          listed: listed.get(each.key),
          lists: lists && isListedSiteFile(each.key, null),
        },
      )
      if (next === 'leave') continue
      if (next === 'put') {
        put.push(each.key)
        if (each.as === 'new') {
          renameSync(each.file, each.target)
          continue
        }
        rmSync(each.target, { force: true })
      }
      removePrepared(each.file, each.made)
    }
    if (note && preparedIn(dirs).length === 0) rmSync(note, { force: true })
    if (put.length > 0)
      log.warning(
        'Another server finished a publish this one stopped in. Its files are here now too: {files}',
        {
          files: put.join(', '),
        },
      )
  })
}

/** What a command does before it reads the site's definitions: ends each publish that was stopped in this folder. */
export async function finishPublishes(db: Db, config: CromboloConfig): Promise<void> {
  await recoverPublishes(db, config, config.nodeId)
  // Where a store has the definitions, a server finishes them: its copy of them isn't here.
  if (config.schemaStore && config.schemaDir !== config.schemaCacheDir) return
  await finishEarlierFiles(
    db,
    filesHands({
      dirs: () => config,
      store: config.schemaStore,
      bytes: publicBytesFor(db, config),
    }),
  )
  await endPrepared(db, config)
}
