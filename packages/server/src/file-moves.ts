/**
 * Files moved under a site, with every relative import that named one, or that
 * one of them wrote, following (story 500). Text is changed only inside the
 * import's quotes, so comments and layout stay as written.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { quotedPath } from '@crombolo/core'
import { type DiskWatch, isSameFolder, makeFolder, renameOnDisk } from './definition-folders.ts'

const SPECIFIER = /((?:\bfrom|\bimport)\s*\(?\s*)(['"])(\.{1,2}\/(?:(?!\2)[^\n])*)\2/g
const ENDINGS = ['', '.ts', '.tsx'] as const

const posix = (path: string) => path.split(sep).join('/')

function sourceFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFilesIn(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Every file under a folder, by where a rename of the folder puts it. */
export function movesUnder(from: string, to: string): Map<string, string> {
  const moves = new Map<string, string>()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else moves.set(path, join(to, relative(from, path)))
    }
  }
  walk(from)
  return moves
}

/**
 * A file's text with its relative imports written for where it and what it
 * names now are. Pure.
 */
export function followMoves(
  text: string,
  file: string,
  moves: ReadonlyMap<string, string>,
): string {
  const now = moves.get(file) ?? file
  return text.replace(SPECIFIER, (all, lead: string, quote: string, specifier: string) => {
    const named = resolve(dirname(file), specifier)
    const ending = ENDINGS.find((end) => moves.has(`${named}${end}`))
    if (ending === undefined && now === file) return all
    const target = ending === undefined ? named : (moves.get(`${named}${ending}`) as string)
    const written = ending ? target.slice(0, -ending.length) : target
    const next = posix(relative(dirname(now), written))
    return `${lead}${quotedPath(next.startsWith('.') ? next : `./${next}`, quote)}`
  })
}

/** The files a text's relative imports name, as written. */
export const importsIn = (text: string, file: string): string[] =>
  [...text.matchAll(SPECIFIER)].map((found) => resolve(dirname(file), found[3] as string))

/** One file a move changed, for whoever records it: null where there is none. */
export interface MovedFile {
  path: string
  before: string | null
  after: string | null
}

/** The folders whose files may import a definition or a template. */
export const importRoots = (dirs: { componentsDir: string; schemaDir: string }): string[] => [
  dirs.componentsDir,
  dirs.schemaDir,
  join(dirname(dirs.schemaDir), 'content'),
]

/** What moving the files would change, their imports followed; nothing is moved. */
export function movedFiles(
  roots: readonly string[],
  moves: ReadonlyMap<string, string>,
): MovedFile[] {
  const changed: MovedFile[] = []
  const rewritten = new Map<string, string>()
  for (const file of new Set(roots.flatMap(sourceFilesIn))) {
    const before = readFileSync(file, 'utf8')
    const after = followMoves(before, file, moves)
    if (after === before) continue
    rewritten.set(file, after)
    if (!moves.has(file)) changed.push({ path: file, before, after })
  }
  for (const [from, to] of moves) {
    if (!/\.tsx?$/.test(from)) continue
    const before = readFileSync(from, 'utf8')
    changed.push({ path: from, before, after: null })
    changed.push({ path: to, before: null, after: rewritten.get(from) ?? before })
  }
  return changed
}

/**
 * Moves the files and rewrites the imports of every source file under `roots`.
 * Returns what changed; the caller has checked that nothing is in the way.
 */
export function moveFiles(
  roots: readonly string[],
  moves: ReadonlyMap<string, string>,
  watch: DiskWatch = {},
): MovedFile[] {
  const changed = movedFiles(roots, moves)
  for (const file of [...moves.keys(), ...moves.values(), ...changed.map(({ path }) => path)])
    watch.changing?.(file)
  for (const [from, to] of moves) {
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
  }
  for (const { path, before, after } of changed)
    if (after !== null && (before === null || !moves.has(path))) writeFileSync(path, after)
  return changed
}

/** Takes away the folders under one that hold nothing, and it where it then holds nothing. */
export function removeEmptied(dir: string, watch: DiskWatch = {}): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }))
    if (entry.isDirectory()) removeEmptied(join(dir, entry.name), watch)
  if (readdirSync(dir).length > 0) return
  watch.undoing?.(() => mkdirSync(dir, { recursive: true }))
  rmdirSync(dir)
}

/** Moves a folder with everything in it, its imports following. The caller has checked the way is clear. */
export function moveFolderFiles(
  roots: readonly string[],
  from: string,
  to: string,
  watch: DiskWatch = {},
): MovedFile[] {
  // One folder by both names, where a computer takes case for nothing: its files stay, and it is renamed.
  const same = isSameFolder(from, to)
  const changed = moveFiles(roots, movesUnder(from, to), watch)
  if (same) {
    watch.undoing?.(() => renameOnDisk(to, from))
    renameOnDisk(from, to)
  } else {
    makeFolder(to, watch)
    removeEmptied(from, watch)
  }
  return changed
}
