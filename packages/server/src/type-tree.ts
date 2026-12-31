/**
 * Page types, block types and compositions as the tree lists them (story 500):
 * each kind with the folders of `components/content-types/`, which every kind shares
 * (story 520), read from disk, and its types. A folder made, renamed or deleted is that one folder; a type
 * moved takes its definition and its template, and the imports follow.
 */
import { existsSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  DataTypeRepository,
  type Db,
  FolderRepository,
  Locks,
  updateSchemaStateHash,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import { templatesIn } from '@crombolo/render'
import {
  builtInDefinitions,
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  definitionFileKey,
  hashSchemaSet,
  isDefinitionFile,
  kindByUse,
  type LoadedSchema,
  loadSchemaDirectory,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
  TYPE_KINDS,
  type TypeKind,
  typeKindOf,
} from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import { recorded, type SchemaFiles, savedWhole, schemaFiles } from './adapters/schema-files.ts'
import type { CromboloConfig } from './config.ts'
import {
  createFolder,
  deleteFolder,
  emptyIsMains,
  type FolderResult,
  foldersIn,
  foldersOnDisk,
  isSameFolder,
  layEmptyFolders,
  nameFolder,
  standingFolder,
} from './definition-folders.ts'
import {
  COMPONENTS_PREFIX,
  isMainOnlyKey,
  openDefinitionTree,
  SCHEMA_PREFIX,
  withMainOnly,
} from './definition-tree.ts'
import {
  importRoots,
  type MovedFile,
  movedFiles,
  moveFiles,
  moveFolderFiles,
  movesUnder,
} from './file-moves.ts'
import { filesInTheWay } from './scheduled-in-main.ts'

export interface TypeTreeItem {
  alias: string
  name: string
  key: string
  icon: string
  folder: string
  /** Whether it can be moved to a folder: only a type written in TypeScript can. */
  movable: boolean
}

export type TypeTree = Record<TypeKind, { items: TypeTreeItem[]; folders: string[] }>

const componentsDirOf = (files: SchemaFiles) =>
  files.componentsDir ?? join(dirname(files.schemaDir), 'components')

const load = (files: SchemaFiles) =>
  loadSchemaDirectory(files.schemaDir, {
    componentsDir: files.componentsDir,
  })

const isTypeKind = (value: unknown): value is TypeKind => TYPE_KINDS.includes(value as TypeKind)

/**
 * The kind its call gives a definition, and the folder its file is in, or undefined for
 * a file outside `content-types/`.
 */
function placeOf(
  loaded: LoadedSchema,
  componentsDir: string,
  file: string,
): { kind: TypeKind; folder: string } | undefined {
  const [top, ...rest] = relative(componentsDir, dirname(file)).split(sep)
  const defined = loaded.definitions.get(file)
  const kind = defined ? typeKindOf(defined.kind) : undefined
  return top === CONTENT_TYPES_DIR && kind ? { kind, folder: rest.join('/') } : undefined
}

/** The kind of a type that ships and has no file on the site. */
const SHIPPED: Record<string, TypeKind | undefined> = {
  page: 'pages',
  block: 'blocks',
  composition: 'compositions',
  form: 'formTypes',
}

export async function typeTree(
  db: Db,
  files: SchemaFiles,
  /** A workspace's tree: its own rows, with `files` its own copy (story 505). */
  workspace?: WorkspaceScope,
): Promise<TypeTree> {
  const componentsDir = componentsDirOf(files)
  const loaded = existsSync(files.schemaDir) ? load(files) : undefined
  const types = await new ContentTypeRepository(db, workspace ? { workspace } : {}).all()
  const keys = new Set(types.map((type) => type.key))
  const composed = new Set(
    types.flatMap((type) =>
      type.compositions.map((c) => c.contentTypeKey).filter((key) => keys.has(key)),
    ),
  )
  const composedAliases = new Set(types.filter((t) => composed.has(t.key)).map((t) => t.alias))
  const templates = templatesIn(componentsDir, 'type')
  const shipped = builtInDefinitions()
  const tree = Object.fromEntries(
    TYPE_KINDS.map((kind) => [kind, { items: [], folders: foldersIn(componentsDir, kind) }]),
  ) as unknown as TypeTree
  for (const type of types) {
    const file = loaded?.files.get(type.alias)
    const place =
      file && loaded && isDefinitionFile(file) ? placeOf(loaded, componentsDir, file) : undefined
    const kind =
      place?.kind ??
      SHIPPED[shipped.get(type.alias) ?? ''] ??
      kindByUse(type, composedAliases, (alias) => templates.has(alias))
    tree[kind].items.push({
      alias: type.alias,
      name: type.name,
      key: type.key,
      icon: type.icon ?? 'icon-document',
      folder: place?.folder ?? '',
      movable: place !== undefined,
    })
  }
  return tree
}

/** Story 525: the rows of media types, member types and data types, each its own folder of `components/`. */
export const ROW_KINDS = ['media', 'member', 'data'] as const
export type RowKind = (typeof ROW_KINDS)[number]

export const ROW_DIRS = {
  media: MEDIA_TYPES_DIR,
  member: MEMBER_TYPES_DIR,
  data: DATA_TYPES_DIR,
} as const satisfies Record<RowKind, string>

/** The folder a row's folder is in: `schema/` for member types, the site's settings (story 540). */
const rowBase = (files: SchemaFiles, kind: RowKind) =>
  kind === 'member' ? files.schemaDir : componentsDirOf(files)

/** Story 540: a workspace holds no member type, nor a folder of them. */
const MEMBER_TYPES_SHARED = "Member types are the site's settings, so they're arranged in Main."

export interface DefinitionRow {
  /** The site's own, each in the folder its file is in. */
  items: TypeTreeItem[]
  folders: string[]
  /** What ships and has no file on the site. */
  builtIns: TypeTreeItem[]
}

export const isRowKind = (value: unknown): value is RowKind => ROW_KINDS.includes(value as RowKind)

/** Each row's types: a type with a file under its kind's folder is the site's, the rest ship. */
export async function definitionRows(
  db: Db,
  files: SchemaFiles,
  workspace?: WorkspaceScope,
): Promise<Record<RowKind, DefinitionRow>> {
  const loaded = existsSync(files.schemaDir) ? load(files) : undefined
  const scope = workspace ? { workspace } : {}
  const typesOf = async (kind: 'media' | 'member') =>
    (await new ContentTypeRepository(db, { kind, ...(kind === 'member' ? {} : scope) }).all()).map(
      (type) => ({
        alias: type.alias,
        name: type.name,
        key: type.key,
        icon: type.icon ?? (kind === 'media' ? 'icon-picture' : 'icon-user'),
      }),
    )
  const listed: Record<RowKind, { alias: string; name: string; key: string; icon: string }[]> = {
    media: await typesOf('media'),
    member: await typesOf('member'),
    data: (await new DataTypeRepository(db, scope).all()).map((dataType) => ({
      alias: dataType.alias ?? '',
      name: dataType.name,
      key: dataType.key,
      icon: 'icon-autofill',
    })),
  }
  const rows = {} as Record<RowKind, DefinitionRow>
  for (const kind of ROW_KINDS) {
    const root = join(rowBase(files, kind), ROW_DIRS[kind])
    const row: DefinitionRow = {
      items: [],
      folders: foldersIn(rowBase(files, kind), ROW_DIRS[kind]),
      builtIns: [],
    }
    for (const entry of listed[kind].sort((a, b) => a.name.localeCompare(b.name))) {
      const file = entry.alias ? loaded?.files.get(definitionFileKey(kind, entry.alias)) : undefined
      const folder = file ? relative(root, dirname(file)) : undefined
      if (file && folder !== undefined && !folder.startsWith('..'))
        row.items.push({ ...entry, folder: folder.split(sep).join('/'), movable: true })
      else row.builtIns.push({ ...entry, folder: '', movable: false })
    }
    rows[kind] = row
  }
  return rows
}

export interface TypeTreeChange {
  db: Db
  files: SchemaFiles
  /** Who asks, so that what moves is recorded as theirs. */
  by?: string
  /**
   * In a workspace `files` are its own copy, and what moves is kept there: its rows are
   * built again from them, so nothing here touches the database (story 505).
   */
  inWorkspace?: boolean
}

const refused = (status: 'invalid' | 'notFound' | 'conflict', message: string): FolderResult => ({
  ok: false,
  status,
  message,
})

/** The database's folders of a kind of type. */
function foldersOf(db: Db, of: TypeKind | RowKind): FolderRepository {
  if (of === 'data')
    return new FolderRepository(db, ObjectTypes.DataTypeContainer, ObjectTypes.DataType)
  if (of === 'media')
    return new FolderRepository(db, ObjectTypes.MediaTypeContainer, ObjectTypes.MediaType)
  if (of === 'member')
    return new FolderRepository(db, ObjectTypes.MemberTypeContainer, ObjectTypes.MemberType)
  return new FolderRepository(db, ObjectTypes.DocumentTypeContainer, ObjectTypes.DocumentType)
}

const FOLDERS_OF: Record<string, TypeKind | RowKind> = {
  [`${COMPONENTS_PREFIX}${CONTENT_TYPES_DIR}`]: 'pages',
  [`${COMPONENTS_PREFIX}${MEDIA_TYPES_DIR}`]: 'media',
  [`${COMPONENTS_PREFIX}${DATA_TYPES_DIR}`]: 'data',
  [`${SCHEMA_PREFIX}${MEMBER_TYPES_DIR}`]: 'member',
}

/** A folder of types that a publish or an undo renames or moves. */
export interface MovedFolder {
  of: TypeKind | RowKind
  /** The folder its kind's types are kept in, as a key begins. */
  dir: string
  from: string[]
  to: string[]
}

/**
 * The folders that went with the definitions moved, `moved` new path to old: each that holds none
 * of `left` now, where the one its types are in was not there before.
 */
export async function foldersGone(
  db: Db,
  moved: ReadonlyMap<string, string>,
  left: ReadonlySet<string>,
): Promise<MovedFolder[]> {
  const out = new Map<string, MovedFolder>()
  for (const [toKey, fromKey] of moved) {
    const dir = fromKey.split('/').slice(0, 2).join('/')
    const of = FOLDERS_OF[dir]
    if (!of || !toKey.startsWith(`${dir}/`)) continue
    const [from, to] = [fromKey, toKey].map((key) => key.split('/').slice(2, -1)) as [
      string[],
      string[],
    ]
    while (from.length > 1 && to.length > 1 && from.at(-1) === to.at(-1)) {
      from.pop()
      to.pop()
    }
    const at = `${dir}/${from.join('/')}`
    if (from.length === 0 || to.length === 0 || out.has(at)) continue
    if (from.join('/') === to.join('/') || to.join('/').startsWith(`${from.join('/')}/`)) continue
    if ([...left].some((key) => key.startsWith(`${at}/`))) continue
    const folders = foldersOf(db, of)
    if (!(await folders.hasPath(from)) || (await folders.hasPath(to))) continue
    out.set(at, { of, dir, from, to })
  }
  return [...out.values()]
}

export const moveFolders = async (db: Db, folders: readonly MovedFolder[]): Promise<void> => {
  for (const { of, from, to } of folders) await foldersOf(db, of).movePath(from, to)
}

/** Puts each type whose file is one of `landed` in the database's folder for the one its file is in. */
export async function placeByFiles(
  db: Db,
  files: SchemaFiles,
  loaded: LoadedSchema,
  landed: ReadonlySet<string>,
): Promise<void> {
  const componentsDir = componentsDirOf(files)
  const repo = new ContentTypeRepository(db)
  for (const type of loaded.set.contentTypes) {
    const file = loaded.files.get(type.alias)
    if (!file || !landed.has(file)) continue
    const found = await repo.byAlias(type.alias)
    const place = placeOf(loaded, componentsDir, file)
    if (!found || !place) continue
    const path = place.folder.split('/').filter(Boolean)
    await repo.move(found.key, await foldersOf(db, 'pages').ensurePath(path))
  }
  // Story 525: media types, member types and data types follow their files as well.
  const { dataTypes, mediaTypes, memberTypes } = loaded.set
  const rows = { data: dataTypes, media: mediaTypes ?? [], member: memberTypes ?? [] }
  for (const kind of ROW_KINDS) {
    const root = join(rowBase(files, kind), ROW_DIRS[kind])
    for (const { alias } of rows[kind]) {
      const file = loaded.files.get(definitionFileKey(kind, alias))
      if (!file || !landed.has(file)) continue
      await moveRowItem(db, kind, alias, relative(root, dirname(file)).split(sep).filter(Boolean))
    }
  }
}

/** The database follows the files: each type sits in the folder its file is in, and the hash is the files'. */
async function settle(
  change: TypeTreeChange,
  moved: readonly MovedFile[],
  folder?: { of: TypeKind | RowKind; from: string; to: string },
): Promise<void> {
  if (change.inWorkspace) return
  const { db, files } = change
  if (folder) await foldersOf(db, folder.of).movePath(folder.from.split('/'), folder.to.split('/'))
  const loaded = load(files)
  await placeByFiles(
    db,
    files,
    loaded,
    new Set(moved.filter((file) => file.after !== null).map((file) => file.path)),
  )
  const state = await currentSchemaState(db)
  await updateSchemaStateHash(db, state.id, hashSchemaSet(loaded.set))
  for (const file of recorded(files, moved))
    await recordEdit(db, change.by, file.path, file.before, file.after)
  await files.onChanged?.()
}

/** In Main, once nothing scheduled is in the way of the move, or told to go ahead. */
async function clear(change: TypeTreeChange, moves: ReadonlyMap<string, string>): Promise<void> {
  if (!change.inWorkspace)
    await filesInTheWay(change.db, recorded(change.files, movedFiles(roots(change.files), moves)))
}

async function moved(
  change: TypeTreeChange,
  moves: ReadonlyMap<string, string>,
): Promise<MovedFile[]> {
  await clear(change, moves)
  return moveFiles(roots(change.files), moves, change.files)
}

const roots = (files: SchemaFiles) =>
  importRoots({ componentsDir: componentsDirOf(files), schemaDir: files.schemaDir })

/** Runs a change of the tree in its turn, its files and its rows whole or not at all (story 1008). */
const inTurn = (
  change: TypeTreeChange,
  work: (change: TypeTreeChange) => Promise<FolderResult>,
): Promise<FolderResult> =>
  change.db.locks.withLock(Locks.Schema, async () => {
    let refusal: FolderResult | undefined
    const done = await savedWhole(change.db, change.files, async (tx, on) => {
      const result = await work({ ...change, db: tx, files: on ?? change.files })
      if (result.ok) return result
      refusal = result
      return { ok: false, reason: result.message }
    })
    if (done.ok) return done
    return (
      refusal ?? {
        ok: false,
        status: done.status === 500 ? 'failed' : 'invalid',
        message: done.reason,
      }
    )
  })

/** A media type, member type or data type put in the database folder at `path`. */
async function moveRowItem(db: Db, kind: RowKind, alias: string, path: string[]) {
  const repo =
    kind === 'data' ? new DataTypeRepository(db) : new ContentTypeRepository(db, { kind })
  const found = await repo.byAlias(alias)
  if (found) await repo.move(found.key, await foldersOf(db, kind).ensurePath(path))
}

/** Story 525: a media type, member type or data type's file to a folder of its row. */
export function moveRowType(
  asked: TypeTreeChange,
  kind: RowKind,
  alias: unknown,
  rawFolder: unknown,
) {
  return inTurn(asked, async (change) => {
    const root = join(rowBase(change.files, kind), ROW_DIRS[kind])
    const file = load(change.files).files.get(definitionFileKey(kind, String(alias)))
    if (!file || relative(root, file).startsWith('..'))
      return refused('notFound', 'There is nothing to move.')
    const named = nameFolder(rawFolder, foldersOnDisk(root))
    if (!named.ok) return named
    const folder = named.path
    const to = join(root, folder, file.slice(dirname(file).length + 1))
    if (to === file) return { ok: true, path: folder }
    if (existsSync(to))
      return refused('conflict', `${folder || 'The top'} already holds a file of that name.`)
    await settle(change, await moved(change, new Map([[file, to]])))
    return { ok: true, path: folder }
  })
}

/** A type's definition and its template go to a folder, which is made if it is not there. */
export function moveType(asked: TypeTreeChange, alias: unknown, rawFolder: unknown) {
  return inTurn(asked, async (change) => {
    const componentsDir = componentsDirOf(change.files)
    const loaded = load(change.files)
    const file = loaded.files.get(String(alias))
    const place = file && isDefinitionFile(file) ? placeOf(loaded, componentsDir, file) : undefined
    if (!file || !place) return refused('notFound', 'There is nothing to move.')
    const named = nameFolder(rawFolder, foldersOnDisk(join(componentsDir, CONTENT_TYPES_DIR)))
    if (!named.ok) return named
    const folder = named.path
    if (folder === place.folder) return { ok: true, path: folder }
    const target = join(componentsDir, CONTENT_TYPES_DIR, folder)
    const template = join(dirname(file), `${String(alias)}.tsx`)
    const moves = new Map(
      [file, ...(existsSync(template) ? [template] : [])].map((from) => [
        from,
        join(target, from.slice(dirname(from).length + 1)),
      ]),
    )
    if ([...moves.values()].some((to) => existsSync(to)))
      return refused('conflict', `${folder || 'The top'} already holds a file of that name.`)
    await settle(change, await moved(change, moves))
    return { ok: true, path: folder }
  })
}

/** A folder renamed, or moved, with everything in it. */
export function renameTypeFolder(
  asked: TypeTreeChange,
  kind: TypeKind | RowKind,
  rawFrom: unknown,
  rawTo: unknown,
) {
  const dir = isRowKind(kind) ? ROW_DIRS[kind] : CONTENT_TYPES_DIR
  return inTurn(asked, async (change) => {
    const root = join(
      isRowKind(kind) ? rowBase(change.files, kind) : componentsDirOf(change.files),
      dir,
    )
    const from = standingFolder(root, rawFrom)
    if (!from) return refused('invalid', 'That is not a name for a folder.')
    const named = nameFolder(rawTo, foldersOnDisk(root), from)
    if (!named.ok) return named
    const to = named.path
    if (!to) return refused('invalid', 'Give the folder a name.')
    if (!existsSync(join(root, from))) return refused('notFound', `There is no folder ${from}.`)
    if (to === from || to.startsWith(`${from}/`))
      return refused('invalid', 'A folder cannot go inside itself.')
    const same = isSameFolder(join(root, from), join(root, to))
    if (existsSync(join(root, to)) && !same)
      return refused('conflict', `There is already a folder ${to}.`)
    await clear(change, movesUnder(join(root, from), join(root, to)))
    const files = moveFolderFiles(
      roots(change.files),
      join(root, from),
      join(root, to),
      change.files,
    )
    await settle(change, files, { of: kind, from, to })
    return { ok: true, path: to }
  })
}

/** The tree's folder changes, by the request's method, and a move. Undefined when it is neither. */
export async function typeTreeAction(
  action: string,
  method: string,
  body: Record<string, unknown>,
  change: TypeTreeChange,
): Promise<FolderResult | undefined> {
  if (
    change.inWorkspace &&
    (action === 'tree-move' || action === 'tree-folders') &&
    (body.of === 'member' || body.kind === 'member')
  )
    return refused('invalid', MEMBER_TYPES_SHARED)
  if (action === 'tree-move' && method === 'POST')
    return isRowKind(body.of)
      ? moveRowType(change, body.of, body.alias, body.folder)
      : moveType(change, body.alias, body.folder)
  if (action !== 'tree-folders') return undefined
  if (!isTypeKind(body.kind) && !isRowKind(body.kind))
    return refused('invalid', 'That is not a kind of type.')
  const dir = isRowKind(body.kind) ? ROW_DIRS[body.kind] : body.kind
  const { kind } = body
  const place = ({ files }: TypeTreeChange) => ({
    componentsDir: isRowKind(kind) ? rowBase(files, kind) : componentsDirOf(files),
    writable: true,
    onChanged: files.onChanged?.bind(files),
    undoing: files.undoing?.bind(files),
  })
  if (method === 'POST')
    return change.inWorkspace
      ? refused('invalid', 'In a workspace, a folder is made by moving a type into it.')
      : inTurn(change, (own) => createFolder(dir, body.path, place(own)))
  if (change.inWorkspace) {
    const base = place(change).componentsDir
    const mains = emptyIsMains(base, dir, method === 'PUT' ? body.from : body.path)
    if (mains) return mains
  }
  if (method === 'PUT') return renameTypeFolder(change, kind, body.from, body.to)
  if (method === 'DELETE')
    return inTurn(change, async (own) => {
      const { componentsDir } = place(own)
      const path = standingFolder(join(componentsDir, dir), body.path)
      const done = await deleteFolder(dir, body.path, place(own))
      if (done.ok && !own.inWorkspace && path)
        await foldersOf(own.db, kind).deletePath(path.split('/'))
      return done
    })
  return undefined
}

/**
 * Story 505: runs `use` against a workspace's own copy of its definitions and components,
 * laid out as the site has them; each file it changes there becomes the workspace's, and
 * `write` is given them all, once, when any did.
 */
export async function inWorkspaceTypes<T>(
  db: Db,
  workspace: WorkspaceScope,
  files: SchemaFiles,
  siteDir: string,
  use: (own: SchemaFiles) => Promise<T>,
  write: (files: ReadonlyArray<[string, string | null]>) => Promise<void>,
): Promise<T> {
  const store = new WorkspaceFileRepository(db)
  const own = withMainOnly(
    new Map(
      [...(await store.files(workspace.id))].filter(
        ([key]) => key.startsWith(SCHEMA_PREFIX) || key.startsWith(COMPONENTS_PREFIX),
      ),
    ),
    files.schemaDir,
    componentsDirOf(files),
  )
  const tree = openDefinitionTree(own, {
    siteDir,
    schemaDir: files.schemaDir,
    componentsDir: componentsDirOf(files),
  })
  try {
    layEmptyFolders(
      { schemaDir: files.schemaDir, componentsDir: componentsDirOf(files) },
      tree.dirs,
    )
    const result = await use({
      ...files,
      schemaDir: tree.dirs.schemaDir,
      componentsDir: tree.dirs.componentsDir,
      writable: true,
      codeLocked: false,
      onChanged: undefined,
    })
    const after = tree.files()
    const changed: Array<[string, string | null]> = []
    for (const key of new Set([...own.keys(), ...after.keys()])) {
      const text = after.get(key) ?? null
      if ((own.get(key) ?? null) === text || isMainOnlyKey(key)) continue
      changed.push([key, text])
    }
    if (changed.length > 0) await write(changed)
    return result
  } finally {
    tree.close()
  }
}

/** Reads the site's definitions and components as a workspace has them: `use` is given their folders. */
export const readingWorkspaceFiles = <T>(
  db: Db,
  config: CromboloConfig,
  workspace: WorkspaceScope,
  use: (own: CromboloConfig) => Promise<T>,
): Promise<T> =>
  inWorkspaceTypes(
    db,
    workspace,
    schemaFiles(config),
    config.siteDir,
    ({ schemaDir, componentsDir = config.componentsDir }) =>
      use({ ...config, schemaDir, componentsDir }),
    async () => {},
  )
