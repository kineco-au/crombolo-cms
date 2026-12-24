/**
 * Story 521: a site in the layout before 0.94 moved into the one this release reads. Each
 * content type and its template goes from `components/pages/`, `blocks/` and `compositions/`
 * to `components/content-types/`, and each data, media and member type, form and workflow
 * from `schema/` to `components/` (stories 520, 527). Every relative import follows, as a
 * move in the back office does, in the site's files and in each workspace's copies of them.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import {
  isMemberTypeBefore,
  MEMBER_TYPES_BEFORE,
  MEMBER_TYPES_NOW,
  OLD_LAYOUT_FOLDERS,
} from '@crombolo/core'
import { connect, type Db, fileHash, WorkspaceFileRepository } from '@crombolo/data'
import { type CromboloConfig, followMoves } from '@crombolo/server'
import { ConversionError } from './upgrade-definitions.ts'

export interface LayoutDirs {
  siteDir: string
  schemaDir: string
  componentsDir: string
}

export interface LayoutPlan {
  /** Each file moved, from and to, as absolute paths. */
  moves: Map<string, string>
  /** Each file's text where it ends up, for every one moved or whose imports changed. */
  texts: Map<string, string>
  /** The old folders, emptied by the moves. */
  folders: string[]
  report: { moved: Array<{ from: string; to: string }>; edited: string[] }
}

/**
 * Each folder whose files move, and where to. Story 540: member types go back to `schema/`,
 * from `components/` where 0.94 put them; those 0.93 left in `schema/` with a `folder` line
 * move into that folder, and the rest stay.
 */
const LAYOUT_FOLDERS: Readonly<Record<string, string>> = {
  ...OLD_LAYOUT_FOLDERS,
  [MEMBER_TYPES_NOW]: MEMBER_TYPES_NOW,
  [MEMBER_TYPES_BEFORE]: MEMBER_TYPES_NOW,
}
const layoutFolder = (path: string) =>
  Object.keys(LAYOUT_FOLDERS).find((folder) => path.startsWith(`${folder}/`))

const TYPE_FOLDERS = new Set([
  'schema/data-types',
  'schema/media-types',
  MEMBER_TYPES_NOW,
  MEMBER_TYPES_BEFORE,
])
const FOLDER_LINE = /^[ \t]*folder:[ \t]*(['"])([^'"\n]*)\1,?[ \t]*\r?\n/m
const SOURCE = /\.tsx?$/

const posix = (path: string) => path.split(sep).join('/')

/** A site path, as `components/pages/x.type.ts`, as the file it names. */
function fileOf(dirs: LayoutDirs, key: string): string {
  if (key.startsWith('schema/')) return join(dirs.schemaDir, key.slice('schema/'.length))
  if (key.startsWith('components/'))
    return join(dirs.componentsDir, key.slice('components/'.length))
  return join(dirs.siteDir, key)
}

/** A file as its site path. */
function keyOf(dirs: LayoutDirs, file: string): string {
  const within = (dir: string) => {
    const rel = relative(dir, file)
    return rel.startsWith('..') ? undefined : posix(rel)
  }
  const inSchema = within(dirs.schemaDir)
  if (inSchema !== undefined) return `schema/${inSchema}`
  const inComponents = within(dirs.componentsDir)
  if (inComponents !== undefined) return `components/${inComponents}`
  return posix(relative(dirs.siteDir, file))
}

/** A type's `folder` line, which the folder its file is in replaces. */
function folderSaid(text: string | null): string | undefined {
  if (text === null) return undefined
  const said = FOLDER_LINE.exec(text)?.[2]
  if (said === undefined) return undefined
  const parts = said.split('/').filter(Boolean)
  if (parts.some((part) => part === '.' || part === '..' || part.includes('\\')))
    throw new ConversionError(`The folder "${said}" is not a folder a type can be put in.`)
  return parts.join('/')
}

/** A file's text in the new layout: a data, media or member type without its `folder` line. */
export function movedText(key: string, text: string): string {
  const folder = layoutFolder(key)
  return folder && TYPE_FOLDERS.has(folder) && key.endsWith('.type.ts')
    ? text.replace(FOLDER_LINE, '')
    : text
}

/** Where a file of the old layout goes, by its site path; undefined for one not in it. */
export function movedKey(key: string, text: string | null): string | undefined {
  const folder = layoutFolder(key)
  if (!folder) return undefined
  let rest = key.slice(folder.length + 1)
  if (TYPE_FOLDERS.has(folder) && rest.endsWith('.type.ts')) {
    const said = folderSaid(text)
    if (said !== undefined)
      rest = [said, rest.split('/').at(-1) as string].filter(Boolean).join('/')
  }
  if (folder === 'schema/forms' && rest.endsWith('.ts') && !/\.(form|d)\.ts$/.test(rest))
    rest = rest.replace(/\.ts$/, '.form.ts')
  const to = `${LAYOUT_FOLDERS[folder]}/${rest}`
  return to === key && !(TYPE_FOLDERS.has(folder) && FOLDER_LINE.test(text ?? '')) ? undefined : to
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return []
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

const readText = (file: string) => (SOURCE.test(file) ? readFileSync(file, 'utf8') : null)

/** What moving the site would do; refuses, naming both, where two files would meet. */
export function planLayout(dirs: LayoutDirs): LayoutPlan {
  const moves = new Map<string, string>()
  const folders: string[] = []
  const report: LayoutPlan['report'] = { moved: [], edited: [] }
  const arriving = new Map<string, string>()
  for (const folder of Object.keys(LAYOUT_FOLDERS)) {
    const dir = fileOf(dirs, folder)
    const files = filesUnder(dir)
    if (files.length === 0) continue
    if (LAYOUT_FOLDERS[folder] !== folder) folders.push(dir)
    for (const file of files) {
      const from = keyOf(dirs, file)
      const to = movedKey(from, readText(file))
      if (to === undefined) continue
      const there = arriving.get(to)
      if (there !== undefined)
        throw new ConversionError(`${there} and ${from} would both be ${to}, so nothing was moved.`)
      if (existsSync(fileOf(dirs, to)))
        throw new ConversionError(
          `${from} would be ${to}, which is already there, so nothing was moved.`,
        )
      arriving.set(to, from)
      moves.set(file, fileOf(dirs, to))
      report.moved.push({ from, to })
    }
  }
  const texts = new Map<string, string>()
  if (moves.size === 0) return { moves, texts, folders, report }
  const roots = [dirs.siteDir, dirs.schemaDir, dirs.componentsDir]
  const sources = new Set(roots.flatMap(filesUnder).filter((file) => SOURCE.test(file)))
  for (const file of sources) {
    const before = readFileSync(file, 'utf8')
    const moved = moves.get(file)
    const text = moved ? movedText(keyOf(dirs, file), before) : before
    const after = followMoves(text, file, moves)
    if (moved) texts.set(moved, after)
    else if (after !== before) {
      texts.set(file, after)
      report.edited.push(keyOf(dirs, file))
    }
  }
  report.edited.sort()
  return { moves, texts, folders, report }
}

/** Moves the files, writes their texts, and takes away the emptied folders. */
export function applyLayout(plan: LayoutPlan): void {
  for (const [from, to] of plan.moves) {
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
  }
  for (const [file, text] of plan.texts) writeFileSync(file, text)
  for (const folder of plan.folders)
    if (filesUnder(folder).length === 0) rmSync(folder, { recursive: true, force: true })
}

interface FileRow {
  workspace_id: number
  path: string
  base_hash: string | null
  hash: string | null
  class: string | null
}

/**
 * Each workspace's copies moved as the site's files are: their paths, and the imports in
 * the text they had at open and have now, so a merge after finds only the workspace's own
 * changes. Returns the workspaces changed, by name.
 */
export async function moveWorkspaceFiles(
  db: Db,
  dirs: LayoutDirs,
  siteMoves: ReadonlyMap<string, string>,
): Promise<string[]> {
  // A database from before workspaces has none to move.
  const tables = await db.query<{ name: string }>(db.dialect.tableNames)
  if (!tables.some((t) => t.name === 'workspace_file')) return []
  const rows = (await db.q
    .selectFrom('workspace_file')
    .select(['workspace_id', 'path', 'base_hash', 'hash', 'class'])
    .execute()) as FileRow[]
  if (rows.length === 0) return []
  const hashes = [
    ...new Set(rows.flatMap((r) => [r.base_hash, r.hash]).filter((h): h is string => !!h)),
  ]
  const texts = new Map<string, string>()
  for (let n = 0; n < hashes.length; n += 500)
    for (const row of await db.q
      .selectFrom('file_blob')
      .select(['hash', 'text'])
      .where('hash', 'in', hashes.slice(n, n + 500))
      .execute())
      texts.set(String(row.hash), String(row.text))
  const textOf = (hash: string | null) => (hash === null ? null : (texts.get(hash) ?? null))

  const byWorkspace = new Map<number, FileRow[]>()
  for (const row of rows)
    byWorkspace.set(Number(row.workspace_id), [
      ...(byWorkspace.get(Number(row.workspace_id)) ?? []),
      row,
    ])

  const put = async (text: string | null) => {
    if (text === null) return null
    const hash = fileHash(text)
    const found = await db.q
      .selectFrom('file_blob')
      .select('hash')
      .where('hash', '=', hash)
      .execute()
    if (found.length === 0)
      await db.q
        .insertInto('file_blob')
        .values({ hash, text, size: Buffer.byteLength(text) })
        .execute()
    return hash
  }

  const changed: number[] = []
  // Story 540: a workspace holds no member type; one that changed any stops the move.
  const isMemberType = (path: string) =>
    isMemberTypeBefore(path) || path.startsWith(`${MEMBER_TYPES_NOW}/`)
  const memberTypesChanged = [
    ...new Set(
      rows
        .filter((r) => isMemberType(r.path) && r.hash !== r.base_hash)
        .map((r) => Number(r.workspace_id)),
    ),
  ]
  if (memberTypesChanged.length > 0) {
    const names = (
      await db.q
        .selectFrom('workspace')
        .select('name')
        .where('id', 'in', memberTypesChanged)
        .where('state', '=', 'open')
        .execute()
    ).map((w) => `"${String(w.name)}"`)
    if (names.length > 0)
      throw new ConversionError(
        `${names.sort().join(', ')} changed member types, which are the site's settings now and kept in no workspace, so nothing was moved. Publish ${names.length === 1 ? 'it' : 'them'} first, or discard ${names.length === 1 ? 'it' : 'them'} with --discard-workspace.`,
      )
  }
  for (const [workspaceId, rowsOf] of byWorkspace) {
    const kept = rowsOf.filter((row) => !isMemberType(row.path))
    if (kept.length < rowsOf.length) {
      await db.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspaceId)
        .where(
          'path',
          'in',
          rowsOf.filter((row) => isMemberType(row.path)).map((r) => r.path),
        )
        .execute()
      changed.push(workspaceId)
    }
    byWorkspace.set(workspaceId, kept)
  }
  for (const [workspaceId, own] of byWorkspace) {
    // The site's moves, and those of files only this workspace has.
    const moves = new Map(siteMoves)
    for (const row of own) {
      const to = movedKey(row.path, textOf(row.hash) ?? textOf(row.base_hash))
      if (to !== undefined) moves.set(fileOf(dirs, row.path), fileOf(dirs, to))
    }
    const next = own.map((row) => {
      const file = fileOf(dirs, row.path)
      const moved = moves.get(file)
      const convert = (text: string | null) =>
        text === null || !SOURCE.test(row.path)
          ? text
          : followMoves(moved ? movedText(row.path, text) : text, file, moves)
      return {
        row,
        path: moved ? keyOf(dirs, moved) : row.path,
        base: convert(textOf(row.base_hash)),
        now: convert(textOf(row.hash)),
      }
    })
    const paths = new Map<string, string>()
    for (const { row, path } of next) {
      const there = paths.get(path)
      if (there !== undefined)
        throw new ConversionError(
          `A workspace holds ${there} and ${row.path}, which would both be ${path}, so nothing was moved.`,
        )
      paths.set(path, row.path)
    }
    let any = false
    for (const { row, path, base, now } of next) {
      if (path === row.path && base === textOf(row.base_hash) && now === textOf(row.hash)) continue
      any = true
      await db.q
        .deleteFrom('workspace_file')
        .where('workspace_id', '=', workspaceId)
        .where('path', '=', row.path)
        .execute()
      await db.q
        .insertInto('workspace_file')
        .values({
          workspace_id: workspaceId,
          path,
          base_hash: await put(base),
          hash: await put(now),
          class: row.class,
        })
        .execute()
    }
    if (any && !changed.includes(workspaceId)) changed.push(workspaceId)
  }
  await new WorkspaceFileRepository(db).collect()
  if (changed.length === 0) return []
  const named = await db.q
    .selectFrom('workspace')
    .select(['id', 'name'])
    .where('id', 'in', changed)
    .execute()
  return named.map((w) => String(w.name)).sort()
}

/**
 * Runs `work` on the site's database, or with none where the site has none yet, which
 * has no workspaces. One that is there and cannot be opened refuses: its workspaces
 * would be left behind.
 */
export async function withLayoutDb<T>(
  config: Pick<CromboloConfig, 'dialect' | 'sqliteFile'>,
  work: (db: Db | undefined) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> {
  if (config.dialect === 'sqlite' && !existsSync(config.sqliteFile)) return work(undefined)
  let db: Db
  try {
    db = await connect({
      dialect: config.dialect,
      file: config.sqliteFile,
      ...(options.readOnly ? { readOnly: true } : {}),
    })
  } catch (error) {
    throw new ConversionError(
      `The site's database could not be opened, so its workspaces could not be moved with it, and nothing was moved: ${(error as Error).message}`,
    )
  }
  try {
    return await work(db)
  } finally {
    await db.close()
  }
}
