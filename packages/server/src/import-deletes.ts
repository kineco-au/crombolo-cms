/**
 * Story 837: the files an import into a workspace is asked to delete, weighed one by one: deleted,
 * kept because someone here changed it or pages use it, passed over because it has gone, or refused.
 * The caller names them; nothing here works out a list. docs/content-transfer.md, "Files an import
 * deletes".
 */
import { posix } from 'node:path'
import { isPublicFileKey, PUBLIC_FILES, readPublicLine } from '@crombolo/core'
import type { AffectedItems } from '@crombolo/data'
import { templateTypeOf } from '@crombolo/render'
import { withoutComments } from './action-modules.ts'
import { stylesheetModules } from './change-code.ts'
import { isDefinitionKey } from './definition-tree.ts'
import { changeFileProblem } from './workspace-schema.ts'

/** A file an import deletes, with what the caller last sent of it: its text, or that text's SHA-256. */
export interface FileToDelete {
  path: string
  text?: string
  hash?: string
}

/** A file named to be deleted that stays. */
export interface FileKept {
  path: string
  /** `changed` here since it was sent; `unknown`, nothing says whether it was; `pages` use it. */
  why: 'changed' | 'unknown' | 'pages'
  says: string
  pages?: number
  livePages?: number
}

/** What became of the files an import named. */
export interface FilesDeleted {
  deleted: string[]
  kept: FileKept[]
  /** Those this site does not have, passed over. */
  gone: string[]
}

/** Files named from outside, read; a string says what is wrong. */
export function filesToDelete(raw: unknown): FileToDelete[] | string {
  if (!Array.isArray(raw)) return 'The files to delete are a list.'
  const out: FileToDelete[] = []
  for (const one of raw as Array<Record<string, unknown> | null>) {
    if (typeof one?.path !== 'string' || one.path === '')
      return 'Each file to delete is named by its path.'
    if (one.text !== undefined && typeof one.text !== 'string')
      return `The text of ${JSON.stringify(one.path)} is not text.`
    if (one.hash !== undefined && !(typeof one.hash === 'string' && SHA256.test(one.hash)))
      return `The hash of ${JSON.stringify(one.path)} is not a SHA-256.`
    out.push({
      path: one.path,
      ...(one.text === undefined ? {} : { text: one.text }),
      ...(one.hash === undefined ? {} : { hash: one.hash as string }),
    })
  }
  return out
}

/** The site, as deleting a file from it is weighed. */
export interface DeletesFrom {
  /** Main's files as they are named here, by key. */
  main: ReadonlyMap<string, string>
  /** What the workspace it goes into changed already, and its own copy of the rest. */
  workspace?: {
    files: ReadonlyMap<string, string>
    changes: ReadonlyMap<string, { base: string | null; now: string | null }>
    /** Story 877: the files people changed there, each kept, where their edits are to be. */
    edited?: ReadonlySet<string>
  }
  /** The files the import brings, by key. */
  brings: ReadonlyMap<string, string>
  /** The site's own code, read as it starts, by its path in the site. */
  siteCode: ReadonlyMap<string, string>
  /** Whether a path reaches a file on this site's disk, whatever it is called there. */
  reaches(path: string): Promise<boolean>
  throughLink(path: string): boolean
  /** Whether Main's text of a file is as an import left it, with nobody's change since. */
  asImported(path: string, text: string): Promise<boolean>
  /** What each type draws: Main's items, the workspace's and the import's own. */
  drawing(types: readonly string[]): Promise<ReadonlyMap<string, AffectedItems>>
}

export type WeighedDeletes = { refused: string[] } | WeighedToDelete

interface WeighedToDelete extends FilesDeleted {
  refused?: undefined
  /** Each file to delete, with the text it has here. */
  files: Map<string, string>
}

const COMPONENTS = 'components/'
const SHA256 = /^[0-9a-f]{64}$/i
const CODE = /\.[jt]sx?$/
const IMPORTED = /(?:\bfrom|\bimport)\s*\(?\s*(['"])(\.{1,2}\/(?:(?!\1)[^\n])+)\1/g
const ENDINGS = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts']

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex')
/** Two paths a disk may hold as one. */
const folded = (path: string) => path.normalize('NFC').toLowerCase()

/** The file among `files` a relative import names, by its folded path. Pure. */
function namedBy(from: string, spec: string, files: ReadonlyMap<string, string>) {
  const at = folded(posix.normalize(posix.join(posix.dirname(from), spec)))
  const written = [at, at.replace(/\.js(x?)$/, '.ts$1'), at.replace(/\.js$/, '.tsx')]
  for (const one of new Set(written))
    for (const ending of ENDINGS) {
      const found = files.get(`${one}${ending}`)
      if (found !== undefined) return found
    }
  return undefined
}

/** Each file that imports one of `gone`, with the one it imports. Pure. */
export function importersOf(
  files: ReadonlyMap<string, string>,
  gone: ReadonlySet<string>,
): Array<{ file: string; imports: string }> {
  // Found among the files with those deleted, so that one of the same name does not answer for it.
  const byPath = new Map([...files.keys(), ...gone].map((path) => [folded(path), path]))
  const out: Array<{ file: string; imports: string }> = []
  for (const [file, text] of files) {
    if (gone.has(file)) continue
    const specs = file.endsWith('.css')
      ? stylesheetModules(text).filter((spec) => spec.startsWith('.'))
      : CODE.test(file)
        ? [...withoutComments(text).matchAll(IMPORTED)].map((match) => match[2] as string)
        : []
    const named = new Set(specs.map((spec) => namedBy(file, spec, byPath)))
    for (const imports of named)
      if (imports !== undefined && gone.has(imports)) out.push({ file, imports })
  }
  return out.sort((a, b) => a.imports.localeCompare(b.imports) || a.file.localeCompare(b.file))
}

/** Why a path may not be named at all, or undefined. */
async function problemOf(path: string, site: DeletesFrom): Promise<string | undefined> {
  const said = JSON.stringify(path)
  const problem = changeFileProblem(path)
  if (problem) return `${said} ${problem}.`
  if (!path.startsWith(COMPONENTS) && !isPublicFileKey(path))
    return `${said} is outside ${COMPONENTS} and ${PUBLIC_FILES}, the only places an import deletes files from.`
  if (isDefinitionKey(path)) return `${said} is a definition, which an import does not delete.`
  if (site.brings.has(path)) return `${said} is in the import too.`
  const listed = [...site.main.keys(), ...(site.workspace?.files.keys() ?? [])]
  if (!listed.includes(path)) {
    const other = listed.find((one) => folded(one) === folded(path))
    if (other) return `${said} is ${JSON.stringify(other)} here.`
    if (await site.reaches(path)) return `${said} is not a file of this site's own.`
  }
  // On a disk that ignores case, deleting it would delete the one brought in its place.
  for (const brought of site.brings.keys())
    if (
      folded(brought) === folded(path) &&
      !site.main.has(brought) &&
      (await site.reaches(brought))
    )
      return `${said} is the same file here as ${JSON.stringify(brought)}, which the import brings.`
  if (site.throughLink(path)) return `${said} is a link, or is reached through one.`
  return undefined
}

/** Whether Main and the workspace have a file as it was last sent; and the text to delete. */
async function standing(
  { path, text, hash }: FileToDelete,
  site: DeletesFrom,
): Promise<{ gone: true } | { why: 'changed' | 'unknown' } | { text: string }> {
  const main = site.main.get(path) ?? null
  const change = site.workspace?.changes.get(path)
  const held = site.workspace?.files.get(path) ?? null
  if (change ? change.now === null : main === null) return { gone: true }
  if (site.workspace?.edited?.has(path)) return { why: 'changed' }
  const own = change ? (change.now as string) : (held ?? (main as string))
  const base = change ? change.base : own
  if (text === undefined && hash === undefined) {
    if (main !== base) return { why: 'changed' }
    if (main !== null && !(await site.asImported(path, main))) return { why: 'unknown' }
    return { text: main ?? own }
  }
  const sent = text === undefined ? hash?.toLowerCase() : sha256(text)
  // A public file is held as a line that says its bytes' SHA-256.
  const asSent = (one: string) =>
    (isPublicFileKey(path) ? readPublicLine(one)?.sha256 : sha256(one)) === sent
  if (!asSent(own) || (main !== base && (main === null || !asSent(main)))) return { why: 'changed' }
  return { text: main ?? own }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** What keeps a template: "12 pages use it, 9 live". */
function usedBy(n: AffectedItems): string {
  const said = [
    ...(n.pages > 0
      ? [`${plural(n.pages, 'page uses', 'pages use')} it, ${n.livePages || 'none'} live`]
      : []),
    ...(n.libraryItems > 0
      ? [`${plural(n.libraryItems, 'Library item uses', 'Library items use')} it`]
      : []),
  ]
  return said.join(', and ')
}

/** Weighs every file named. Any refused refuses the import whole. */
export async function weighDeletes(
  named: readonly FileToDelete[],
  site: DeletesFrom,
): Promise<WeighedDeletes> {
  const refused: string[] = []
  const seen = new Set<string>()
  for (const { path } of named) {
    const problem = seen.has(path)
      ? `${JSON.stringify(path)} is named twice.`
      : await problemOf(path, site)
    seen.add(path)
    if (problem) refused.push(problem)
  }
  if (refused.length > 0) return { refused }

  const kept: FileKept[] = []
  const gone: string[] = []
  const files = new Map<string, string>()
  for (const one of named) {
    const found = await standing(one, site)
    if ('gone' in found) gone.push(one.path)
    else if ('text' in found) files.set(one.path, found.text)
    else
      kept.push({
        path: one.path,
        why: found.why,
        says:
          found.why === 'changed'
            ? `${one.path} is kept: it was changed here since it was last sent.`
            : `${one.path} is kept: its last change here was not an import, and what was last sent was not given.`,
      })
  }

  // As the site would be: Main's, the workspace's over them, then the import's.
  const after = new Map(site.main)
  for (const [path, { now }] of site.workspace?.changes ?? [])
    if (now === null) after.delete(path)
    else after.set(path, now)
  for (const [path, text] of site.brings) after.set(path, text)
  const typeOf = (path: string) =>
    path.startsWith(COMPONENTS) ? templateTypeOf(path.slice(COMPONENTS.length)) : undefined
  const drawn = new Set(
    [...after.keys()].flatMap((path) => (files.has(path) ? [] : (typeOf(path) ?? []))),
  )
  const undrawn = [...files.keys()].flatMap((path) => {
    const type = typeOf(path)
    return type && !drawn.has(type) ? [{ path, type }] : []
  })
  if (undrawn.length > 0) {
    const counts = await site.drawing(undrawn.map(({ type }) => type))
    for (const { path, type } of undrawn) {
      const n = counts.get(type)
      if (!n || n.pages + n.libraryItems === 0) continue
      files.delete(path)
      kept.push({
        path,
        why: 'pages',
        says: `${path} is kept: ${usedBy(n)}.`,
        pages: n.pages,
        livePages: n.livePages,
      })
    }
  }

  const importing = new Map([...after, ...site.siteCode])
  const importers = importersOf(importing, new Set(files.keys()))
  if (importers.length > 0)
    return {
      refused: importers.map(({ file, imports }) => `${file} imports ${imports}.`),
    }
  return { deleted: [...files.keys()], kept, gone, files }
}
