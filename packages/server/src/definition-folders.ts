/**
 * Folders for forms and workflows (story 289): real subfolders of `components/forms/`
 * and `components/workflows/` (story 527), so a folder travels with the code and shows in a diff.
 * Nothing finds a definition by its path. `docs/forms.md`, "Folders".
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { folderName, folderNameProblem, isPathPart, sameFolderName } from '@crombolo/core'
import { CONTENT_TYPES_DIR, TYPE_KINDS, type TypeKind } from '@crombolo/schema'

/** A folder of `components/`: every kind of page, block or composition shares `content-types/` (story 520). */
export type DefinitionKind =
  | 'forms'
  | 'workflows'
  /** Story 713: the folders of action modules. */
  | 'actions'
  /** Story 767: the folders of route modules. */
  | 'routes'
  /** Story 770: the folders of middleware modules. */
  | 'middleware'
  | TypeKind
  /** Story 525: the folders of media types, member types and data types. */
  | 'media-types'
  | 'member-types'
  | 'data-types'

/** Told of what is about to change on disk, so that it can be put back (story 1008). */
export interface DiskWatch {
  changing?(file: string): void
  undoing?(undo: () => void): void
}

export interface FolderOptions {
  /** The directory the kind's folder is in. */
  componentsDir: string
  writable: boolean
  /** Publishes the directory to a shared store, when there is one. */
  onChanged?: () => Promise<void>
  undoing?: DiskWatch['undoing']
}

export type FolderResult =
  | { ok: true; path?: string }
  | {
      ok: false
      /** `failed` where the files could not be changed (story 1008). */
      status: 'readOnly' | 'invalid' | 'notFound' | 'conflict' | 'failed'
      message: string
    }

const READ_ONLY: FolderResult = {
  ok: false,
  status: 'readOnly',
  message: 'Folders cannot be changed on this site.',
}

/** A folder already there as `a/b`, or undefined when it is no safe path. `''` is the top. Pure. */
export function folderPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  if (raw.trim() === '') return ''
  const safe = raw.split('/').every((part) => isPathPart(part) && !part.startsWith('.'))
  return safe ? raw : undefined
}

const refused = (status: 'invalid' | 'conflict', message: string) =>
  ({ ok: false, status, message }) as const

/**
 * Where a folder is asked for (story 1004): one there as it is, and anything new in its path held to
 * what a folder may be called, and to not being another by case or accents alone. `beside` lists the
 * folders in one; `except` is the one being renamed. `''` is the top. Pure.
 */
export function nameFolder(
  raw: unknown,
  beside: (folder: string) => readonly string[],
  except?: string,
): { ok: true; path: string } | (FolderResult & { ok: false }) {
  if (typeof raw !== 'string') return refused('invalid', 'Give the folder a name.')
  if (raw === '') return { ok: true, path: '' }
  const path: string[] = []
  for (const given of raw.split('/')) {
    const there = beside(path.join('/'))
    const name = there.includes(given) ? given : folderName(given)
    if (!there.includes(name)) {
      const problem = folderNameProblem(name)
      if (problem) return refused('invalid', problem)
      const like = there.find(
        (one) => sameFolderName(one, name) && [...path, one].join('/') !== except,
      )
      if (like) return refused('conflict', alreadyThere([...path, like].join('/')))
    }
    path.push(name)
  }
  return { ok: true, path: path.join('/') }
}

const alreadyThere = (path: string) => `There is already a folder ${path}.`

/** The folders in one under `root`, for `nameFolder`. */
export const foldersOnDisk =
  (root: string) =>
  (folder: string): string[] => {
    const at = join(root, folder)
    if (!existsSync(at)) return []
    return readdirSync(at, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  }

/** A folder under `root` as it is asked for, whatever it is called, else as `folderPath` reads it. */
export function standingFolder(root: string, raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const beside = foldersOnDisk(root)
  const parts = raw.split('/')
  const there = parts.every((part, at) => beside(parts.slice(0, at).join('/')).includes(part))
  return there ? raw : folderPath(raw)
}

/**
 * Gives a folder on disk the name `folder` has, where the disk takes the case of a name, or how an
 * accent is written, for nothing and holds it by another (story 1007).
 */
export function nameAsAsked(root: string, folder: string, undoing?: DiskWatch['undoing']): void {
  let at = root
  for (const part of folder.split('/').filter(Boolean)) {
    const names = foldersOnDisk(at)('')
    const was = names.includes(part)
      ? undefined
      : names.find((one) => isSameFolder(join(at, one), join(at, part)))
    if (was) {
      const [before, after] = [join(at, was), join(at, part)]
      undoing?.(() => renameOnDisk(after, before))
      renameOnDisk(before, after)
    }
    at = join(at, part)
  }
}

/** Renames a folder. By its case alone some disks do nothing when asked once, so it goes by another name. */
export function renameOnDisk(from: string, to: string): void {
  if (!isSameFolder(from, to)) {
    renameSync(from, to)
    return
  }
  const between = join(dirname(from), `.${crypto.randomUUID()}`)
  renameSync(from, between)
  try {
    renameSync(between, to)
  } catch (error) {
    renameSync(between, from)
    throw error
  }
}

/** Whether two paths are one folder, as names apart only by case are on some computers. */
export function isSameFolder(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return false
  const [one, other] = [statSync(a), statSync(b)]
  return one.ino === other.ino && one.dev === other.dev
}

const rootOf = (componentsDir: string, kind: DefinitionKind) =>
  join(componentsDir, (TYPE_KINDS as readonly string[]).includes(kind) ? CONTENT_TYPES_DIR : kind)

/** Every folder under the kind's directory, parents first, empty ones included. */
export function foldersIn(componentsDir: string, kind: DefinitionKind): string[] {
  const root = rootOf(componentsDir, kind)
  if (!existsSync(root)) return []
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      out.push(relative(root, path).split(sep).join('/'))
      walk(path)
    }
  }
  walk(root)
  return out.sort((a, b) => a.localeCompare(b))
}

/** Whether a folder has a file in it or below it (story 906): what its name is part of. */
export function folderHoldsFiles(
  componentsDir: string,
  kind: DefinitionKind,
  raw: unknown,
): boolean {
  const path = folderPath(raw)
  const at = path ? join(rootOf(componentsDir, kind), path) : undefined
  return (
    at !== undefined &&
    existsSync(at) &&
    readdirSync(at, { withFileTypes: true, recursive: true }).some(
      (entry) => entry.isFile() && !entry.name.startsWith('.'),
    )
  )
}

/**
 * Story 1167: the folders of a workspace with Main's empty ones, which no file of its own makes:
 * not one in a folder the workspace no longer has.
 */
export function withEmptyFolders(
  folders: readonly string[],
  mainDir: string,
  kind: DefinitionKind,
): string[] {
  const here = new Set(folders)
  for (const path of foldersIn(mainDir, kind)) {
    const above = path.split('/').slice(0, -1).join('/')
    if (!folderHoldsFiles(mainDir, kind, path) && (!above || here.has(above))) here.add(path)
  }
  return [...here].sort((a, b) => a.localeCompare(b))
}

const LAID: ReadonlyArray<readonly ['schemaDir' | 'componentsDir', DefinitionKind]> = [
  ['componentsDir', 'pages'],
  ['componentsDir', 'media-types'],
  ['componentsDir', 'data-types'],
  ['componentsDir', 'forms'],
  ['schemaDir', 'member-types'],
]

type Dirs = { schemaDir: string; componentsDir: string }

/** Lays Main's empty folders in a workspace's copy of its definitions. */
export function layEmptyFolders(main: Dirs, own: Dirs): void {
  for (const [base, kind] of LAID)
    for (const path of withEmptyFolders(foldersIn(own[base], kind), main[base], kind))
      mkdirSync(join(rootOf(own[base], kind), path), { recursive: true })
}

/** Why a workspace doesn't rename or delete a folder, or undefined. An empty one is Main's alone. */
export function emptyIsMains(
  componentsDir: string,
  kind: DefinitionKind,
  raw: unknown,
): FolderResult | undefined {
  const root = rootOf(componentsDir, kind)
  const path = standingFolder(root, raw)
  return path && existsSync(join(root, path)) && !folderHoldsFiles(componentsDir, kind, path)
    ? refused('conflict', `${path} is empty, so it is renamed or deleted in Main.`)
    : undefined
}

/** The folder a definition's file sits in, `''` at the top. */
export const folderOf = (componentsDir: string, kind: DefinitionKind, file: string): string => {
  const folder = relative(rootOf(componentsDir, kind), dirname(file))
  return folder === '' ? '' : folder.split(sep).join('/')
}

async function changed(options: FolderOptions, path?: string): Promise<FolderResult> {
  await options.onChanged?.()
  return path === undefined ? { ok: true } : { ok: true, path }
}

/** Makes a folder, and those it is in. */
export function makeFolder(dir: string, watch: DiskWatch = {}): void {
  const made: string[] = []
  for (let at = dir; !existsSync(at); at = dirname(at)) made.push(at)
  watch.undoing?.(() => {
    for (const at of made) if (existsSync(at) && readdirSync(at).length === 0) rmdirSync(at)
  })
  mkdirSync(dir, { recursive: true })
}

export async function createFolder(
  kind: DefinitionKind,
  raw: unknown,
  options: FolderOptions,
): Promise<FolderResult> {
  if (!options.writable) return READ_ONLY
  const root = rootOf(options.componentsDir, kind)
  const named = nameFolder(raw, foldersOnDisk(root))
  if (!named.ok) return named
  const { path } = named
  if (!path) return refused('invalid', 'Give the folder a name.')
  const target = join(root, path)
  if (existsSync(target)) return refused('conflict', alreadyThere(path))
  makeFolder(target, options)
  return changed(options, path)
}

export async function renameFolder(
  kind: DefinitionKind,
  rawFrom: unknown,
  rawTo: unknown,
  options: FolderOptions,
): Promise<FolderResult> {
  if (!options.writable) return READ_ONLY
  const root = rootOf(options.componentsDir, kind)
  const from = standingFolder(root, rawFrom)
  if (!from) return refused('invalid', 'That is not a name for a folder.')
  const named = nameFolder(rawTo, foldersOnDisk(root), from)
  if (!named.ok) return named
  const to = named.path
  if (!to) return refused('invalid', 'Give the folder a name.')
  if (!existsSync(join(root, from)))
    return { ok: false, status: 'notFound', message: `There is no folder ${from}.` }
  if (to === from || to.startsWith(`${from}/`))
    return { ok: false, status: 'invalid', message: 'A folder cannot go inside itself.' }
  if (existsSync(join(root, to)) && !isSameFolder(join(root, from), join(root, to)))
    return refused('conflict', alreadyThere(to))
  mkdirSync(dirname(join(root, to)), { recursive: true })
  renameOnDisk(join(root, from), join(root, to))
  return changed(options, to)
}

/** Only an empty folder goes: what is in one is someone's work. */
export async function deleteFolder(
  kind: DefinitionKind,
  raw: unknown,
  options: FolderOptions,
): Promise<FolderResult> {
  if (!options.writable) return READ_ONLY
  const root = rootOf(options.componentsDir, kind)
  const path = standingFolder(root, raw)
  if (!path) return { ok: false, status: 'invalid', message: 'That is not a name for a folder.' }
  const target = join(root, path)
  if (!existsSync(target))
    return { ok: false, status: 'notFound', message: `There is no folder ${path}.` }
  if (readdirSync(target).some((name) => !name.startsWith('.')))
    return { ok: false, status: 'conflict', message: `${path} is not empty.` }
  options.undoing?.(() => mkdirSync(target, { recursive: true }))
  rmdirSync(target)
  return changed(options)
}

const STATUS = { readOnly: 403, invalid: 400, notFound: 404, conflict: 409, failed: 500 } as const

/** A folder change as an answer. */
export const folderResponse = (result: FolderResult): Response =>
  result.ok
    ? Response.json(result)
    : Response.json({ ok: false, message: result.message }, { status: STATUS[result.status] })

/**
 * The forms tree's folder route, `tree-folders`: hyphenated, so no alias can be mistaken for it.
 * Undefined when the request is another.
 */
export async function folderAction(
  kind: DefinitionKind,
  path: string,
  request: Request,
  options: FolderOptions & { inWorkspace?: boolean },
): Promise<Response | undefined> {
  if (path !== 'tree-folders') return undefined
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  // It has no file for the workspace to hold (story 1167).
  if (request.method === 'POST' && options.inWorkspace)
    return folderResponse(refused('invalid', 'An empty folder is made in Main.'))
  if (request.method === 'POST') return folderResponse(await createFolder(kind, body.path, options))
  const mains = options.inWorkspace
    ? emptyIsMains(options.componentsDir, kind, request.method === 'PUT' ? body.from : body.path)
    : undefined
  if (mains) return folderResponse(mains)
  if (request.method === 'PUT')
    return folderResponse(await renameFolder(kind, body.from, body.to, options))
  if (request.method === 'DELETE')
    return folderResponse(await deleteFolder(kind, body.path, options))
  return undefined
}
