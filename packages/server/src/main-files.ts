/**
 * What is done to the site's files, and after them, once Main's rows have changed (story 1097): the
 * kind of work every change of a definition in Main and every publish of files is noted as.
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
} from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { heldAsBytes, isPublicFileKey, PUBLIC_FILES, reached, readPublicLine } from '@crombolo/core'
import {
  afterCommit,
  appendCacheInstruction,
  type Db,
  Locks,
  UnfinishedWorkRepository,
} from '@crombolo/data'
import { writeFileAtomic } from './atomic-write.ts'
import { afterDatabaseFile } from './database-files.ts'
import { removeEmptied } from './file-moves.ts'
import { noteFiles } from './folder-note.ts'
import { saidOfCode } from './held-code.ts'
import { finishWork, noteWork, type WorkHands, type WorkKind } from './journal.ts'
import { nextForFile } from './journal-decisions.ts'
import { logger } from './logging.ts'
import { markPackagesWait } from './packages-wait.ts'
import { hashAhead, moveHash, type PublicBytesFor, publicLineAt } from './public-bytes.ts'
import { besidePublic } from './public-ready.ts'
import { restartReason } from './published-code.ts'
import type { SchemaStore } from './schema-store.ts'
import type { ConflictWatch } from './workspace-conflicts.ts'

const log = logger('unfinished')

/** A file by its key, `schema/…`, `components/…` or its path in the site, as it was and is to be. */
export interface FileChange {
  key: string
  before: string | null
  after: string | null
  /** The name it is ready under beside its place, in the folder of the server that published it (story 1098). */
  prepared?: string
}

export interface MainFiles {
  files: FileChange[]
  made?: string[]
  gone?: string[]
  /** Folders taken away where nothing is left in them. */
  emptied?: string[]
  /** Settings kept in the database, whose caches are told. */
  settings?: string[]
  /** Extensions the site's code imports, whose settings are read only as it starts. */
  restart?: string[]
  /** The site's own code, by path in the site, which is read only as it starts. */
  code?: string[]
  /** Folders whose packages its files change, by path in the site. */
  packages?: string[]
  /** Templates or definitions changed, so each server looks at them again. */
  views?: true
  /** Files the open workspaces are told of. */
  told?: string[]
  /** Media files that nothing names any more, by address. */
  media?: string[]
}

/** Why the site waits for a restart after this work, if it does. */
export const restartReasonsOf = ({ restart = [], code = [] }: Partial<MainFiles>): string[] => [
  ...(restart.length > 0 ? [`Settings of ${restart.join(', ')} changed`] : []),
  ...(code.length > 0 ? [restartReason(code)] : []),
]

export const MAIN_FILES: WorkKind<MainFiles> = {
  kind: 'main-files',
  lock: Locks.Schema,
  steps: (work) => [
    ...(work.files.length + (work.made?.length ?? 0) + (work.gone?.length ?? 0) > 0
      ? ['files']
      : []),
    ...(work.emptied?.length ? ['emptied'] : []),
    ...(work.settings?.length ? ['settings'] : []),
    ...(restartReasonsOf(work).length > 0 ? ['restart'] : []),
    ...(work.files.some(({ key }) => isPublicFileKey(key)) ? ['public'] : []),
    ...(work.files.some(({ key }) => key.startsWith('schema/')) ? ['store'] : []),
    ...(work.views ? ['views'] : []),
    ...(work.told?.length ? ['told'] : []),
    ...(work.media?.length ? ['media'] : []),
  ],
  words(work) {
    const names = [...work.files.map(({ key }) => key), ...(work.settings ?? [])]
    const [first = 'a definition', ...more] = names
    const what = more.length > 0 ? `${first} and ${more.length} more` : first
    return `A change of Main was saved, and what follows it isn’t finished: ${what}.`
  },
}

export interface FilesDirs {
  schemaDir: string
  componentsDir: string
  /** Where any other file is; beside `schemaDir` when not said. */
  siteDir?: string
  stylesheetsDir?: string
  scriptsDir?: string
  publicDir?: string
}

/** The folders a definition's change may write in, by how a key in each begins. */
export const keyedRoots = ({ schemaDir, componentsDir }: FilesDirs) =>
  [
    ['schema/', schemaDir],
    ['components/', componentsDir],
    ['content/', join(dirname(schemaDir), 'content')],
  ] as const

const siteOf = (dirs: FilesDirs) => dirs.siteDir ?? dirname(dirs.schemaDir)

/** Every folder a publish may write in, by how a key in each begins. */
export const publishedRoots = (dirs: FilesDirs) => [
  ...keyedRoots(dirs).map(([prefix, dir]) => ({ prefix: prefix as string, dir })),
  ...(dirs.stylesheetsDir ? [{ prefix: 'stylesheets/', dir: dirs.stylesheetsDir }] : []),
  ...(dirs.scriptsDir ? [{ prefix: 'scripts/', dir: dirs.scriptsDir }] : []),
  ...(dirs.publicDir ? [{ prefix: PUBLIC_FILES as string, dir: dirs.publicDir }] : []),
  { prefix: 'site/', dir: siteOf(dirs) },
]

export function fileAt(dirs: FilesDirs, key: string): string {
  const parts = key.split('/')
  if (parts.some((part) => part === '..' || part === '.'))
    throw new Error(`${JSON.stringify(key)} is no place in the site.`)
  const root = publishedRoots(dirs).find(({ prefix }) => key.startsWith(prefix))
  return root ? join(root.dir, key.slice(root.prefix.length)) : join(siteOf(dirs), key)
}

const NOT_TEXT = '\u0000base64:'

/** A file as a note holds it: its text, or its bytes where they are none. */
export function saidOfFile(bytes: Buffer | undefined): string | null {
  if (bytes === undefined) return null
  const text = bytes.toString('utf8')
  return Buffer.from(text).equals(bytes) ? text : `${NOT_TEXT}${bytes.toString('base64')}`
}
const bytesOf = (said: string): string | Buffer =>
  said.startsWith(NOT_TEXT) ? Buffer.from(said.slice(NOT_TEXT.length), 'base64') : said

/** A file as it is on disk by this very name: null where a computer finds it by another case. */
export function saidOnDisk(dirs: FilesDirs, key: string): string | null {
  const file = fileAt(dirs, key)
  if (!existsSync(file) || !statSync(file).isFile()) return null
  const named = (path: string) => path.split(sep).slice(-Math.max(1, key.split('/').length - 1))
  const [asked, real] = [named(file).join('/'), named(realpathSync.native(file)).join('/')]
  const alike = asked.normalize().toLowerCase() === real.normalize().toLowerCase()
  if (alike && asked.normalize() !== real.normalize()) return null
  if (isPublicFileKey(key)) return publicLineAt(file)
  return key.startsWith('site/') ? saidOfCode(file) : saidOfFile(readFileSync(file))
}

/** The folder on the same disk as a file held as bytes that its copy is written in first. */
const besideBytes = (dirs: FilesDirs, key: string): string =>
  isPublicFileKey(key) ? fileAt(dirs, PUBLIC_FILES) : join(siteOf(dirs), '.crombolo')

/** Fails where a file could not be written, before the change is kept. */
export function mayWrite(dirs: FilesDirs, files: readonly FileChange[]): void {
  for (const { key } of files) {
    const file = fileAt(dirs, key)
    if (existsSync(file)) accessSync(file, constants.W_OK)
    let folder = dirname(file)
    while (!existsSync(folder)) folder = dirname(folder)
    readdirSync(folder)
    accessSync(folder, constants.W_OK | constants.X_OK)
  }
}

/** Puts a file held as bytes in place: the one made ready, or its bytes from where they are kept. */
async function putPublic(
  file: string,
  line: string,
  from: string | undefined,
  { dir, bytes, mode }: { dir: string; bytes: PublicBytesFor | undefined; mode?: number },
): Promise<void> {
  const put = (ready: string) => {
    mkdirSync(dirname(file), { recursive: true })
    if (mode !== undefined) chmodSync(ready, mode)
    renameSync(ready, file)
    moveHash(ready, file)
  }
  await hashAhead(from ? [from] : [])
  if (from && publicLineAt(from) === line) return put(from)
  const wanted = readPublicLine(line)
  if (!wanted || !bytes) throw new Error(`The bytes of ${file} are not here.`)
  await besidePublic(dir, async (folder) => {
    const ready = join(folder, '0')
    await (await bytes()).place(wanted, ready)
    put(ready)
  })
}

/** Puts each file as it is to be, but for one somebody changed since. */
export async function putFiles(
  dirs: FilesDirs,
  work: MainFiles,
  bytes?: PublicBytesFor,
): Promise<void> {
  await hashAhead(
    work.files
      .filter(({ key, before, after }) => [before, after].some((text) => heldAsBytes(key, text)))
      .map(({ key }) => fileAt(dirs, key)),
  )
  const next = work.files.map((file) => ({
    ...file,
    next: nextForFile(saidOnDisk(dirs, file.key), file.before, file.after),
  }))
  // A folder at another version of the definitions is not brought to this one by some of its files.
  const other = next.some(({ key, next }) => key === 'schema/schema.ts' && next === 'leave')
  const left = next.filter((file) => (other ? file.next !== 'there' : file.next === 'leave'))
  if (left.length > 0)
    log.error('These files were changed since, so they are left as they are: {files}', {
      files: left.map(({ key }) => key).join(', '),
    })
  const ready = ({ key, prepared }: FileChange) =>
    prepared === undefined ? undefined : join(dirname(fileAt(dirs, key)), prepared)
  /** Those of files that were left, or that were written from the note. */
  const tidy = () => {
    for (const file of work.files) {
      const at = ready(file)
      if (at && existsSync(at)) rmSync(at)
    }
  }
  if (other) return tidy()
  // What others name comes last: the languages, then the version all of them make.
  const last = ['schema/languages.ts', 'schema/schema.ts']
  const put = next
    .filter((file) => file.next === 'put')
    .sort((a, b) => last.indexOf(a.key) - last.indexOf(b.key))
  const done = ({ prepared }: FileChange) =>
    reached(prepared === undefined ? 'definitions:file' : 'publish:file-renamed')
  for (const file of put)
    if (file.after === null) {
      rmSync(fileAt(dirs, file.key), { force: true })
      await done(file)
    }
  for (const key of [...(work.gone ?? [])].sort((a, b) => b.length - a.length)) {
    const folder = fileAt(dirs, key)
    if (existsSync(folder) && readdirSync(folder).length === 0) rmdirSync(folder)
  }
  for (const key of work.made ?? []) mkdirSync(fileAt(dirs, key), { recursive: true })
  for (const each of put)
    if (each.after !== null) {
      const file = fileAt(dirs, each.key)
      const from = ready(each)
      const mode = existsSync(file) ? statSync(file).mode & 0o777 : undefined
      if (heldAsBytes(each.key, each.after)) {
        await putPublic(file, each.after, from, {
          dir: besideBytes(dirs, each.key),
          bytes,
          ...(mode !== undefined && !isPublicFileKey(each.key) ? { mode } : {}),
        })
      } else if (from && existsSync(from) && saidOfFile(readFileSync(from)) === each.after)
        renameSync(from, file)
      else writeFileAtomic(file, bytesOf(each.after), mode)
      await done(each)
    }
  tidy()
  const { siteDir = siteOf(dirs) } = dirs
  noteFiles(
    { ...dirs, siteDir },
    next.filter((file) => file.next !== 'leave').map(({ key, after }) => [key, after]),
  )
}

/** The schema store given each definition that changed, where it still has the one from before. */
async function putInStore(store: SchemaStore, files: readonly FileChange[]): Promise<void> {
  for (const { key: path, before, after } of files) {
    if (!path.startsWith('schema/') || !path.endsWith('.ts')) continue
    const key = path.slice('schema/'.length)
    if (nextForFile((await store.read(key)) ?? null, before, after) !== 'put') continue
    if (after === null) await store.remove(key)
    else await store.write(key, after)
  }
}

export interface MainFilesHost {
  dirs: () => FilesDirs
  store?: SchemaStore | undefined
  /** Where the bytes of public files are kept: without it, one not in place waits for a server. */
  bytes?: PublicBytesFor
  /** Sends the whole folder to the store, as the server that made the change does. */
  sendAll?(): Promise<void>
}

/** What any server, or a command, can do: the files, the folders and the store. */
export const filesHands = ({
  dirs,
  store,
  bytes,
  sendAll,
}: MainFilesHost): WorkHands<MainFiles> => ({
  steps: {
    async files(work) {
      if (work.packages?.length) markPackagesWait(siteOf(dirs()), work.packages)
      await putFiles(dirs(), work, bytes)
    },
    async emptied(work) {
      for (const key of work.emptied ?? []) {
        const folder = fileAt(dirs(), key)
        if (existsSync(folder)) removeEmptied(folder)
      }
    },
    async store(work, { recovered }) {
      if (sendAll && !recovered) await sendAll()
      else if (store) await putInStore(store, work.files)
    },
  },
})

export interface AfterFilesHost {
  db: Db
  nodeId: string
  settingsPublished?(): void
  /** Lists this server's public files again. */
  publicChanged?(): void
  /** Brings this server to the templates as they are now, answering what they are at. */
  takeViews?(): Promise<string | undefined>
  restartPending(reason: string): void
}

/** What a server that is up does besides. */
export const afterFilesHands = (host: AfterFilesHost): WorkHands<MainFiles> => ({
  steps: {
    async settings(work) {
      for (const key of work.settings ?? []) await afterDatabaseFile(host.db, key)
      host.settingsPublished?.()
    },
    async restart(work) {
      for (const reason of restartReasonsOf(work)) host.restartPending(reason)
    },
    // Every server lists its public files again, this one before it answers.
    async public(_work, { recovered }) {
      host.publicChanged?.()
      await appendCacheInstruction(host.db, {
        kind: 'public-files',
        by: `${host.nodeId}:${recovered ? 'recovered' : 'merge'}`,
      })
    },
    // This server's views before it answers, then every other's. It hears of it too, for what else
    // it keeps of the site's files.
    async views(_work, { recovered }) {
      const hash = await host.takeViews?.().catch(() => undefined)
      await appendCacheInstruction(host.db, {
        kind: 'components',
        payload: { from: 'workspace-merge', ...(hash ? { hash } : {}) },
        by: `${host.nodeId}:${recovered ? 'recovered' : 'merge'}`,
      })
    },
  },
})

/** Takes away the media files that went with a language. */
export const mediaHands = (
  media: { remove(src: string): Promise<void> } | undefined,
): WorkHands<MainFiles> => ({
  steps: media
    ? {
        async media(work) {
          for (const src of work.media ?? []) await media.remove(src)
        },
      }
    : {},
})

/** Tells the open workspaces of the files, and takes away what a language had. */
export const publishHands = (
  db: Db,
  conflicts: Pick<ConflictWatch, 'fileWritten'>,
  media: { remove(src: string): Promise<void> },
): WorkHands<MainFiles> => ({
  steps: {
    async told(work) {
      for (const key of work.told ?? []) await conflicts.fileWritten(db, key)
    },
    ...mediaHands(media).steps,
  },
})

/** Whether a change made earlier hasn't all its files in place, so that none is made upon it. */
export async function filesWaiting(db: Db): Promise<boolean> {
  const works = await new UnfinishedWorkRepository(db).all([MAIN_FILES.kind])
  return works.some(
    (work) =>
      MAIN_FILES.steps(work.payload as MainFiles).includes('files') &&
      !work.stepsDone.includes('files'),
  )
}

/** Finishes what was made earlier, as far as `hands` can. */
export async function finishEarlierFiles(db: Db, hands: WorkHands<MainFiles>): Promise<void> {
  for (const { id } of await new UnfinishedWorkRepository(db).all([MAIN_FILES.kind]))
    await finishWork(db, MAIN_FILES, hands, id, { recovered: true })
}

/**
 * Saves files of Main with what `record` writes of them: both, or neither. The caller holds
 * `Schema`, and has read what each says now under it.
 */
export async function savedFiles(
  db: Db,
  dirs: FilesDirs,
  files: readonly FileChange[],
  record: (tx: Db) => Promise<unknown>,
): Promise<void> {
  const hands = filesHands({ dirs: () => dirs })
  await finishEarlierFiles(db, hands)
  if (await filesWaiting(db))
    throw new Error(
      'An earlier change to the site’s files is still being finished. Try again in a minute.',
    )
  mayWrite(dirs, files)
  const id = await db.transaction(async (tx) => {
    await record(tx)
    const noted = await noteWork(tx, MAIN_FILES, { files: [...files] })
    await reached('definitions:written')
    return noted
  })
  await reached('definitions:committed')
  await afterCommit(db, async (on) => {
    await finishWork(on, MAIN_FILES, hands, id)
  })
}
