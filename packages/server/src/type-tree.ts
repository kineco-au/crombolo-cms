/**
 * Page types, block types and compositions as the tree lists them (story 500):
 * each kind with the folders of `components/content-types/`, which every kind shares
 * (story 520), read from disk, and its types. A folder made, renamed or deleted is that one folder; a type
 * moved takes its definition and its template, and the imports follow.
 */
import { existsSync, readdirSync, rmdirSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { ObjectTypes } from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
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
  hashSchemaSet,
  isDefinitionFile,
  kindByUse,
  type LoadedSchema,
  loadSchemaDirectory,
  TYPE_KINDS,
  type TypeKind,
  typeKindOf,
} from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import type { SchemaFiles } from './adapters/schema-files.ts'
import {
  createFolder,
  deleteFolder,
  type FolderResult,
  folderPath,
  foldersIn,
} from './definition-folders.ts'
import { COMPONENTS_PREFIX, openDefinitionTree, SCHEMA_PREFIX } from './definition-tree.ts'
import { type MovedFile, moveFiles, movesUnder } from './file-moves.ts'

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
    formTypes: files.formTypes,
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
}

export async function typeTree(
  db: Db,
  files: SchemaFiles,
  /** A workspace's tree: its own rows, with `files` its own copy (story 505). */
  workspace?: WorkspaceScope,
): Promise<TypeTree> {
  const componentsDir = componentsDirOf(files)
  const loaded = existsSync(files.schemaDir) ? load(files) : undefined
  const types = (await new ContentTypeRepository(db, workspace ? { workspace } : {}).all()).filter(
    (type) => !type.formKey,
  )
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

/** The database follows the files: each type sits in the folder its file is in, and the hash is the files'. */
async function settle(change: TypeTreeChange, moved: readonly MovedFile[]): Promise<void> {
  if (change.inWorkspace) return
  const { db, files } = change
  const componentsDir = componentsDirOf(files)
  const loaded = load(files)
  const repo = new ContentTypeRepository(db)
  const folders = new FolderRepository(
    db,
    ObjectTypes.DocumentTypeContainer,
    ObjectTypes.DocumentType,
  )
  const landed = new Set(moved.filter((file) => file.after !== null).map((file) => file.path))
  for (const type of loaded.set.contentTypes) {
    const file = loaded.files.get(type.alias)
    if (!file || !landed.has(file)) continue
    const found = await repo.byAlias(type.alias)
    const place = placeOf(loaded, componentsDir, file)
    if (!found || !place) continue
    await repo.move(found.key, await folders.ensurePath(place.folder.split('/').filter(Boolean)))
  }
  const state = await currentSchemaState(db)
  await updateSchemaStateHash(db, state.id, hashSchemaSet(loaded.set))
  const keyOf = (path: string) =>
    path.startsWith(`${componentsDir}${sep}`)
      ? `components/${relative(componentsDir, path).split(sep).join('/')}`
      : `schema/${relative(files.schemaDir, path).split(sep).join('/')}`
  for (const file of moved)
    await recordEdit(db, change.by, keyOf(file.path), file.before, file.after)
  await files.onChanged?.()
}

const roots = (files: SchemaFiles) => [componentsDirOf(files), files.schemaDir]

/** A type's definition and its template go to a folder, which is made if it is not there. */
export function moveType(change: TypeTreeChange, alias: unknown, rawFolder: unknown) {
  return change.db.locks.withLock(Locks.Schema, async (): Promise<FolderResult> => {
    const componentsDir = componentsDirOf(change.files)
    const loaded = load(change.files)
    const file = loaded.files.get(String(alias))
    const place = file && isDefinitionFile(file) ? placeOf(loaded, componentsDir, file) : undefined
    if (!file || !place) return refused('notFound', 'There is nothing to move.')
    const folder = folderPath(rawFolder)
    if (folder === undefined) return refused('invalid', 'That is not a name for a folder.')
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
    await settle(change, moveFiles(roots(change.files), moves))
    return { ok: true, path: folder }
  })
}

/** A folder renamed, or moved, with everything in it. */
export function renameTypeFolder(
  change: TypeTreeChange,
  kind: TypeKind,
  rawFrom: unknown,
  rawTo: unknown,
) {
  return change.db.locks.withLock(Locks.Schema, async (): Promise<FolderResult> => {
    const from = folderPath(rawFrom)
    const to = folderPath(rawTo)
    if (!from || !to) return refused('invalid', 'That is not a name for a folder.')
    const root = join(componentsDirOf(change.files), CONTENT_TYPES_DIR)
    if (!existsSync(join(root, from))) return refused('notFound', `There is no folder ${from}.`)
    if (to === from || to.startsWith(`${from}/`))
      return refused('invalid', 'A folder cannot go inside itself.')
    if (existsSync(join(root, to))) return refused('conflict', `There is already a folder ${to}.`)
    const moves = movesUnder(join(root, from), join(root, to))
    const moved = moveFiles(roots(change.files), moves)
    const emptied = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true }))
        if (entry.isDirectory()) emptied(join(dir, entry.name))
      if (readdirSync(dir).length === 0) rmdirSync(dir)
    }
    emptied(join(root, from))
    if (moves.size === 0)
      await createFolder(kind, to, { componentsDir: dirname(root), writable: true })
    await settle(change, moved)
    return { ok: true, path: to }
  })
}

/** The tree's folder changes, by the request's method, and a move. Undefined when it is neither. */
export async function typeTreeAction(
  action: string,
  request: Request,
  change: TypeTreeChange,
): Promise<FolderResult | undefined> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (action === 'tree-move' && request.method === 'POST')
    return moveType(change, body.alias, body.folder)
  if (action !== 'tree-folders') return undefined
  if (!isTypeKind(body.kind)) return refused('invalid', 'That is not a kind of type.')
  const place = {
    componentsDir: componentsDirOf(change.files),
    writable: true,
    onChanged: change.files.onChanged?.bind(change.files),
  }
  if (request.method === 'POST')
    return change.inWorkspace
      ? refused('invalid', 'In a workspace, a folder is made by moving a type into it.')
      : createFolder(body.kind, body.path, place)
  if (request.method === 'PUT') return renameTypeFolder(change, body.kind, body.from, body.to)
  if (request.method === 'DELETE') return deleteFolder(body.kind, body.path, place)
  return undefined
}

/**
 * Story 505: runs `use` against a workspace's own copy of its definitions and components,
 * laid out as the site has them; each file it changes there becomes the workspace's, and
 * `changed` is called once when any did.
 */
export async function inWorkspaceTypes<T>(
  db: Db,
  workspace: WorkspaceScope,
  files: SchemaFiles,
  siteDir: string,
  use: (own: SchemaFiles) => Promise<T>,
  changed: () => Promise<void>,
): Promise<T> {
  const store = new WorkspaceFileRepository(db)
  const own = new Map(
    [...(await store.files(workspace.id))].filter(
      ([key]) => key.startsWith(SCHEMA_PREFIX) || key.startsWith(COMPONENTS_PREFIX),
    ),
  )
  const tree = openDefinitionTree(
    own,
    { siteDir, schemaDir: files.schemaDir, componentsDir: componentsDirOf(files) },
    { formTypes: files.formTypes },
  )
  try {
    const result = await use({
      ...files,
      schemaDir: tree.dirs.schemaDir,
      componentsDir: tree.dirs.componentsDir,
      writable: true,
      codeLocked: false,
      onChanged: undefined,
    })
    const after = tree.files()
    let any = false
    for (const key of new Set([...own.keys(), ...after.keys()])) {
      const text = after.get(key) ?? null
      if ((own.get(key) ?? null) === text) continue
      await store.write(workspace.id, key, text, 'none')
      any = true
    }
    if (any) await changed()
    return result
  } finally {
    tree.close()
  }
}
