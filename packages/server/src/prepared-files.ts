/**
 * A publish's files written beside their places, under other names, until it has committed (story
 * 1098): one that can't be written refuses it while nothing has changed. docs/workspaces.md,
 * "Stopped halfway".
 */
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import {
  type Db,
  fileHash,
  isListedSiteFile,
  Locks,
  SiteFileRepository,
  UnfinishedWorkRepository,
} from '@crombolo/data'
import { isNeverCode } from '@crombolo/transfer'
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
      writeFileSync(join(folder, prepared), change.after ?? '', {
        flag: 'wx',
        ...(there ? { mode: there.mode & 0o777 } : {}),
      })
      return { ...change, prepared }
    } catch (error) {
      throw new NotPrepared(file, error)
    }
  }
  try {
    return { files: files.map(prepare), remove }
  } catch (error) {
    remove()
    throw error
  }
}

interface Found extends PreparedName {
  key: string
  file: string
  /** The file it is to be. */
  target: string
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
  const walk = (at: string, prefix: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const folder = join(at, entry.name)
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
        if (!(prefix.startsWith('site/') && passed(folder))) walk(folder, `${prefix}${entry.name}/`)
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
  for (const { prefix, dir } of roots) walk(dir, prefix)
  return out
}

/**
 * Ends what a stopped publish left in this folder that no note names: put in place where the site
 * lists it and the file is as it was before, since another server finished that publish in a folder of its
 * own, and removed otherwise. Under the schema lock, which a publish still running holds.
 */
export async function endPrepared(db: Db, dirs: FilesDirs): Promise<void> {
  if (preparedIn(dirs).length === 0) return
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
      const next = nextForPrepared(
        { ...each, hash: fileHash(readFileSync(each.file, 'utf8')) },
        {
          database,
          noted: noted.has(each.file.slice(dirname(each.file).length + 1)),
          now: hashOf(saidOnDisk(dirs, each.key)),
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
  await finishEarlierFiles(db, filesHands({ dirs: () => config, store: config.schemaStore }))
  await endPrepared(db, config)
}
