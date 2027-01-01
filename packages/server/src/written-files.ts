/**
 * What a run wrote of the site's files, as it found and left each one, and which of them its undo
 * puts back (story 1139). docs/content-transfer.md, "Files changed since".
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Finding } from '@crombolo/data'
import type { RevertResolution } from '@crombolo/transfer'
import { writeFileAtomic } from './atomic-write.ts'
import type { RevertProgress } from './revert-progress.ts'

/** A file by its bytes; null where there is none. */
export type FileHash = string | null

export interface WrittenFile {
  before: FileHash
  after: FileHash
}

/** The site's folders and what a bundle calls code are put back apart, each when its turn comes. */
export type FilesPart = 'files' | 'code'

const WRITTEN_FILE = 'written.json'
type Noted = Partial<Record<FilesPart, Record<string, WrittenFile>>>

const hashed = (held: string | Uint8Array) =>
  new Bun.CryptoHasher('sha256').update(held).digest('hex')
export const textHash = (text: string | null): FileHash => (text === null ? null : hashed(text))
export const fileHash = (file: string): FileHash =>
  existsSync(file) ? hashed(readFileSync(file)) : null

function noted(dir: string): Noted {
  const file = join(dir, WRITTEN_FILE)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Noted) : {}
}

/** What the last to change a part left, by path in the site; undefined for a run before 0.118.0. */
export const writtenBy = (dir: string, part: FilesPart): Record<string, WrittenFile> | undefined =>
  noted(dir)[part]

export function noteWritten(
  dir: string,
  part: FilesPart,
  files: Readonly<Record<string, WrittenFile>>,
): void {
  mkdirSync(dir, { recursive: true })
  writeFileAtomic(join(dir, WRITTEN_FILE), JSON.stringify({ ...noted(dir), [part]: files }))
}

/** A file an undo could put back. */
export interface FileBack {
  /** In the site: `components/blog/template.tsx`. */
  path: string
  before: FileHash
  /** As the run left it; undefined where nothing says. */
  left: FileHash | undefined
  now: FileHash
}

/** What an answer says of files, by path, of all of them, or of those nothing else answers for. */
export interface FilesAnswer {
  resolutions?: Readonly<Record<string, RevertResolution>> | undefined
  resolveAll?: RevertResolution | undefined
  changedFiles?: RevertResolution | undefined
}

export interface FilesDecided {
  put: FileBack[]
  kept: string[]
  asks: FileBack[]
}

/** What packages are installed from is one question: a lockfile alone fits no other package.json. */
const askedAs = (path: string) => path.replace(/(^|\/)bun\.lock$/, '$1package.json')

type Fate = 'put' | 'kept' | 'asked'

function fateOf(file: FileBack, answer: FilesAnswer): Fate {
  const said = answer.resolutions?.[file.path] ?? answer.resolutions?.[askedAs(file.path)]
  if (said === 'skip') return 'kept'
  if (said === 'discard' || file.now === file.left) return 'put'
  // One that nothing says how the run left goes back unless somebody can be asked.
  const others = file.left === undefined ? answer.changedFiles && 'discard' : answer.changedFiles
  const told = answer.resolveAll ?? others
  return told === undefined ? 'asked' : told === 'skip' ? 'kept' : 'put'
}

/** Which files an undo puts back, which stay, and which it has to ask about. */
export function filesDecided(files: readonly FileBack[], answer: FilesAnswer = {}): FilesDecided {
  const decided: FilesDecided = { put: [], kept: [], asks: [] }
  const differing = files.filter(({ before, now }) => before !== now)
  for (const group of Map.groupBy(differing, ({ path }) => askedAs(path)).values()) {
    const fates = group.map((file) => fateOf(file, answer))
    const fate = (['kept', 'asked'] as const).find((one) => fates.includes(one)) ?? 'put'
    if (fate === 'put') decided.put.push(...group)
    else if (fate === 'kept') decided.kept.push(...group.map(({ path }) => path))
    else decided.asks.push(...group)
  }
  return decided
}

const says = ({ before, left, now }: FileBack): string => {
  const back =
    before === null ? 'reverting removes it' : 'reverting puts back the one from before it'
  if (left === undefined && now !== null)
    return `may have been changed since the import, which doesn’t say how it left it; ${back}`
  if (now === null) return 'was deleted since the import; reverting puts it back'
  return before === null
    ? `came with the import and was changed since; ${back}`
    : `was changed since the import; ${back}`
}

/** A question for each file to ask about, a lockfile's under its package.json. */
export function fileFindings(asks: readonly FileBack[]): Finding[] {
  return [...Map.groupBy(asks, ({ path }) => askedAs(path))].map(([path, group]) => {
    const file = group.find((one) => one.path === path) ?? (group[0] as FileBack)
    return {
      ...{ kind: 'person', code: 'file-changed-since', subjectType: 'file' },
      ...{ subjectKey: path, subjectName: path, propertyAlias: null, culture: null, link: null },
      message: `"${path}" ${says(file)}`,
    }
  })
}

/** What an undo knew of the files as it asked: what differs once it gets there came since, and stays. */
export interface FilesAsked {
  put: Record<string, FileHash>
  kept: string[]
}

export const filesAsked = ({ put, asks, kept }: FilesDecided): FilesAsked => ({
  put: Object.fromEntries([...put, ...asks].map(({ path, now }) => [path, now])),
  kept,
})

/** What an undo does to the files, told once: a file put back differs from what was there too. */
export interface FilesTold {
  put: FileBack[]
  kept: string[]
}

export function filesTold(
  files: readonly FileBack[],
  asked: FilesAsked | undefined,
  answer: FilesAnswer = {},
): FilesTold {
  if (!asked) {
    const { put, kept, asks } = filesDecided(files, { changedFiles: 'skip', ...answer })
    return { put, kept: [...kept, ...asks.map(({ path }) => path)] }
  }
  const going = files.filter(({ path, before, now }) => path in asked.put && before !== now)
  const [put, since] = [
    going.filter(({ path, now }) => asked.put[path] === now),
    going.filter(({ path, now }) => asked.put[path] !== now),
  ]
  return { put, kept: [...new Set([...asked.kept, ...since.map(({ path }) => path)])].sort() }
}

/** Where a file is, where what goes back is kept, and where what is there now goes. */
export interface FilePlace {
  target: string
  from: string
  to: string
  /** The folder it is never the last to leave. */
  root: string
}

export function copyInto(source: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(source, target)
}

/** Takes a file away, and the folders that leaves empty. */
export function takeAway(file: string, root: string): void {
  rmSync(file, { force: true })
  for (let dir = dirname(file); dir.length > root.length; dir = dirname(dir)) {
    if (!existsSync(dir) || readdirSync(dir).length > 0) return
    rmSync(dir, { recursive: true })
  }
}

/** Puts files back, keeping each as it is now first. */
export async function putFilesBack(
  part: FilesPart,
  files: readonly FileBack[],
  placeOf: (path: string) => FilePlace,
  progress: RevertProgress,
): Promise<{ restored: string[]; removed: string[] }> {
  await progress.step(`taken ${part}`, () => {
    for (const { path, now } of files) {
      const { target, to } = placeOf(path)
      if (now !== null && existsSync(target)) copyInto(target, to)
    }
  })
  await progress.step(`put ${part}`, () => {
    for (const { path, before } of files) {
      const { target, from, root } = placeOf(path)
      if (before === null) takeAway(target, root)
      else copyInto(from, target)
    }
  })
  const targets = (gone: boolean) =>
    files.filter(({ before }) => (before === null) === gone).map(({ path }) => placeOf(path).target)
  return { restored: targets(false), removed: targets(true) }
}

/** Notes what an undo put back, for the undo of that. */
export const notePutBack = (
  dir: string,
  part: FilesPart,
  files: readonly FileBack[],
  placeOf: (path: string) => FilePlace,
): void =>
  noteWritten(
    dir,
    part,
    Object.fromEntries(
      files.map(({ path, now }) => [path, { before: now, after: fileHash(placeOf(path).target) }]),
    ),
  )
