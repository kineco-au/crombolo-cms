/**
 * Adapters binding the data repositories to the Management API ports.
 *
 * Tree shaping lives here because "is this a folder", "does it have children" and
 * "which icon" are presentation concerns rather than storage ones.
 */
import type {
  ContentTypePort,
  DataTypePort,
  FolderPort,
  NewTypePlace,
  PortFailure,
  Principal,
  SkipTake,
  TreePage,
} from '@crombolo/api-management/domain'
import { CONTENT_FILES_READ_ONLY, FolderRefused } from '@crombolo/api-management/domain'
import {
  type ContentTypeAggregate,
  type DataTypeModel,
  folderName,
  folderNameProblem,
  isRecast,
  normaliseUuid,
  ObjectTypes,
  type Page,
  SystemNodes,
  sameFolderName,
  type TreeItem,
  typeTemplateKey,
} from '@crombolo/core'
import {
  CONTENT_TYPE_OBJECT_TYPES,
  type ContentTypeKind,
  ContentTypeRepository,
  type ContentTypeRepositoryOptions,
  DataTypeRepository,
  type Db,
  FieldsNotKept,
  FolderRepository,
  fieldForms,
  holdingItems,
  InvalidParentError,
  Locks,
  leavingIn,
  type NodeRepository,
  type NodeRow,
  PropertyOnAnotherType,
  recastFields,
  recastInWorkspace,
  WorkspaceRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import {
  aliasFromName,
  convertValue,
  definitionAliasProblem,
  exportSchemaSet,
  type SchemaTypeKind,
} from '@crombolo/schema'
import { readContentTypeUdt, writeContentTypeUdt } from '../content-type-udt.ts'
import { folderPath, foldersOnDisk, nameFolder } from '../definition-folders.ts'
import { changedInAWorkspace, filesInTheWay } from '../scheduled-in-main.ts'
import { classifyTypeChange } from '../schema-classify.ts'
import { typeUses, usesTold } from '../type-uses.ts'
import { contentTypeJsonSchema, schemaForStorage, valueTypeName } from '../value-schemas.ts'
import { recordEdit } from './change-recording.ts'
import {
  createSchemaFileWriter,
  createWorkspaceSchemaFileWriter,
  definitionsRoot,
  definitionsSaved,
  refusedCompositions,
  type SchemaFiles,
  type SchemaFileWriter,
  savedWhole,
  schemaProblems,
  workspaceSchemaProblems,
} from './schema-files.ts'
import type { TypeTemplateFiles } from './type-templates.ts'

async function toTreeItems(
  nodes: NodeRepository,
  rows: readonly NodeRow[],
  objectType: string,
  icon: (row: NodeRow) => string | null,
): Promise<TreeItem[]> {
  // One grouped query rather than one per row.
  const counts = await nodes.childCounts(
    rows.map((row) => row.id),
    objectType,
  )
  const items: TreeItem[] = []
  for (const row of rows) {
    const parent = row.parentId > 0 ? await nodes.byId(row.parentId) : undefined
    items.push({
      key: row.key,
      name: row.text ?? '',
      hasChildren: (counts.get(row.id) ?? 0) > 0,
      parentKey: parent?.key ?? null,
      icon: icon(row),
      isFolder: false,
    })
  }
  return items
}

/**
 * A settings tree mixes folders and items. Folders come first; an item's
 * decoration (icon, element flag, editor) is filled in by the caller.
 */
export function createSettingsTree(
  nodes: NodeRepository,
  containerType: string,
  itemType: string,
  decorate: (item: TreeItem) => Promise<void>,
  /** Story 392: a workspace's items too, without those it deleted. */
  workspace?: () => Promise<{ id: number; hidden: readonly string[] } | undefined>,
) {
  const types = (foldersOnly: boolean | undefined) =>
    foldersOnly ? [containerType] : [containerType, itemType]

  const shape = async (rows: readonly NodeRow[]): Promise<TreeItem[]> => {
    const items: TreeItem[] = []
    for (const row of rows) {
      const parent = row.parentId > 0 ? await nodes.byId(row.parentId) : undefined
      const inside = await nodes.childrenOf(
        row.id,
        [containerType, itemType],
        0,
        1,
        await workspace?.(),
      )
      const item: TreeItem = {
        key: row.key,
        name: row.text ?? '',
        hasChildren: inside.total > 0,
        parentKey: parent && parent.objectType === containerType ? parent.key : null,
        icon: row.objectType === containerType ? 'icon-folder' : null,
        isFolder: row.objectType === containerType,
      }
      if (!item.isFolder) await decorate(item)
      items.push(item)
    }
    return items
  }

  const page = async (parentKey: string | null, paging: TreePage): Promise<Page<TreeItem>> => {
    const parentId = parentKey ? (await nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return { total: 0, items: [] }
    const result = await nodes.childrenOf(
      parentId,
      types(paging.foldersOnly),
      paging.skip,
      paging.take,
      await workspace?.(),
    )
    return { total: result.total, items: await shape(result.items) }
  }

  return {
    shape,
    nodes,
    containerType,
    itemType,
    treeRoot: (paging: TreePage) => page(null, paging),
    treeChildren: (parentKey: string, paging: TreePage) => page(parentKey, paging),
    ancestors: async (descendantKey: string) => shape(await nodes.ancestors(descendantKey)),
    items: async (keys: readonly string[]) => shape(await nodes.byKeys(keys)),
    async siblings(target: string, before: number, after: number, foldersOnly?: boolean) {
      const hidden = (await workspace?.())?.hidden
      const window = await nodes.siblings(target, types(foldersOnly), before, after, hidden)
      if (!window) return undefined
      return { ...window, items: await shape(window.items) }
    },
  }
}

/**
 * Runs a port's schema-changing methods under the schema lock, so a change and
 * the files it rewrites land together before the schema watcher reads them.
 */
export function underSchemaLock<P extends object>(
  db: Db,
  port: P,
  methods: readonly (keyof P)[],
): P {
  const locked = { ...port }
  for (const name of methods) {
    const method = port[name] as (...args: unknown[]) => Promise<unknown>
    locked[name] = ((...args: unknown[]) =>
      db.locks.withLock(Locks.Schema, () => method(...args))) as P[typeof name]
  }
  return locked
}

class InvalidSchemaSave extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('; '))
  }
}

/**
 * A save of a type or data type, in a transaction kept only when it leaves the
 * definitions the schema files are written from no worse than it found them.
 * Otherwise nothing is kept, and the save is refused saying why, so a file is
 * never left behind its row. Problems that were there before are not its own.
 */
export async function savedIfValid<T>(
  db: Db,
  files: SchemaFiles | undefined,
  work: (tx: Db) => Promise<T>,
  /** What is wrong as `db` sees it, when not the site's files: a workspace's own (story 376). */
  problemsOf?: (db: Db) => Promise<string[]>,
  workspace?: WorkspaceScope,
): Promise<{ ok: true; value: T } | PortFailure> {
  /** Story 975: with what items hold of a field given another editor. */
  const converting = async (tx: Db): Promise<T> => {
    const before = await fieldForms(tx, workspace?.id)
    const value = await work(tx)
    if (workspace) await recastInWorkspace(tx, workspace.id, before, convertValue)
    else await recastFields(tx, before, { convert: convertValue })
    return value
  }
  const problems = problemsOf ?? (files ? (handle: Db) => schemaProblems(handle, files) : undefined)
  const refused = (error: unknown): PortFailure => {
    if (error instanceof PropertyOnAnotherType)
      return { ok: false, status: 400, reason: error.message }
    if (error instanceof FieldsNotKept) return { ok: false, status: 409, reason: error.message }
    throw error
  }
  if (!problems)
    return db.transaction(converting).then((value) => ({ ok: true as const, value }), refused)
  const before = new Set(await problems(db))
  // Story 789: Main's, held to what is scheduled before anything is kept.
  const saving = (tx: Db) => (problemsOf ? converting(tx) : definitionsSaved(tx, files, converting))
  try {
    const value = await db.transaction(async (tx) => {
      const value = await saving(tx)
      const added = (await problems(tx)).filter((p) => !before.has(p))
      if (added.length > 0) throw new InvalidSchemaSave(added)
      return value
    })
    return { ok: true, value }
  } catch (error) {
    if (!(error instanceof InvalidSchemaSave)) return refused(error)
    return {
      ok: false,
      status: 400,
      reason: `This wasn't saved, because the site's definitions would no longer be valid: ${error.problems.join('; ')}`,
    }
  }
}

/** Runs a change of a folder; `changed` says of its result whether anything did. */
type FolderChange = <T>(
  key: string,
  work: (folders: FolderRepository) => Promise<T>,
  changed: (result: T) => boolean,
  by?: string,
) => Promise<T>

export function createFolderPort(
  folders: FolderRepository,
  tree: ReturnType<typeof createSettingsTree>,
  afterChange: () => Promise<void>,
  /**
   * For folders that are on disk too, and so are named as one can be (story 1004): runs a change
   * of the folder `key`, and of the files that go with it, whole or not at all (story 1008).
   */
  onDisk?: FolderChange,
): FolderPort {
  /** The name as it is kept, one a folder on disk can have and no other beside it has. */
  const named = async (name: string, parentKey: string | null, own?: string) => {
    if (!onDisk) return name
    const kept = folderName(name)
    const problem = folderNameProblem(kept)
    if (problem) throw new FolderRefused(problem)
    await alone(kept, parentKey, own)
    return kept
  }
  const alone = async (name: string, parentKey: string | null, own?: string) => {
    const { items } = await folders.children(parentKey, 0, 100_000)
    const like = items.find((one) => one.key !== own && sameFolderName(one.text ?? '', name))
    if (like) throw new FolderRefused(`There is already a folder ${like.text}.`)
  }
  const change: FolderChange =
    onDisk ??
    (async (_key, work, changed) => {
      const result = await work(folders)
      if (changed(result)) await afterChange()
      return result
    })
  return {
    folder: (key) => folders.byKey(key),
    async createFolder(input) {
      try {
        const name = await named(input.name, input.parentKey)
        return { ok: true, key: (await folders.create({ ...input, name })).key }
      } catch (error) {
        if (error instanceof FolderRefused) return { ok: false, status: 400, reason: error.message }
        if (!(error instanceof InvalidParentError)) throw error
        return { ok: false, status: 400, reason: error.message }
      }
    },
    async renameFolder(key, name, by) {
      const folder = await folders.byKey(key)
      if (!folder) return false
      const kept = name === folder.name ? name : await named(name, folder.parentKey, folder.key)
      return change(
        key,
        (own) => own.rename(key, kept),
        (renamed) => renamed,
        by,
      )
    },
    deleteFolder: (key) =>
      change(
        key,
        (own) => own.delete(key),
        (result) => result === 'deleted',
      ),
    async moveFolder(key, targetKey, by) {
      const folder = onDisk ? await folders.byKey(key) : undefined
      if (folder) await alone(folder.name, targetKey, folder.key)
      const result = await change(
        key,
        (own) => own.move(key, targetKey),
        (moved) => moved === 'moved',
        by,
      )
      return result === 'target-in-bin' ? 'target-not-found' : result
    },
    siblings: tree.siblings,
    async search(query, kind, paging) {
      const types = [
        ...(kind !== 'Item' ? [tree.containerType] : []),
        ...(kind !== 'Folder' ? [tree.itemType] : []),
      ]
      const hits: NodeRow[] = []
      for (const type of types)
        hits.push(...(await tree.nodes.search(type, query, { skip: 0, take: 10_000 })).items)
      hits.sort(
        (a, b) =>
          Number(b.objectType === tree.containerType) -
            Number(a.objectType === tree.containerType) ||
          (a.text ?? '').localeCompare(b.text ?? ''),
      )
      return {
        total: hits.length,
        items: await tree.shape(hits.slice(paging.skip, paging.skip + paging.take)),
      }
    },
  }
}

/**
 * How a type, a data type or a folder of them is moved or deleted: its row and its files in one
 * transaction, whole or not at all (story 1008).
 */
function arranging(
  db: Db,
  files: SchemaFiles | undefined,
  writerOn: (handle: Db, on: SchemaFiles | undefined) => SchemaFileWriter | undefined,
  folder: { of: SchemaTypeKind | 'data'; container: string; item: string },
  options: { workspace?: WorkspaceScope; onMoved?: () => void | Promise<void> },
) {
  const whole = <T>(
    work: (tx: Db) => Promise<T>,
    changed: (result: T) => boolean,
    write: (writer: SchemaFileWriter | undefined, tx: Db) => Promise<void> | undefined,
  ) =>
    savedWhole(
      db,
      files,
      async (tx, on) => {
        const value = await work(tx)
        if (changed(value)) await write(writerOn(tx, on), tx)
        return { ok: true as const, value }
      },
      { inRows: options.workspace !== undefined },
    )
  const inMain = <T>(tx: Db, work: (handle: Db) => Promise<T>) =>
    definitionsSaved(tx, options.workspace ? undefined : files, work)
  const foldersOn = (handle: Db) => new FolderRepository(handle, folder.container, folder.item)
  const pathOf = async (handle: Db, key: string) => {
    const own = foldersOn(handle)
    const found = await own.byKey(key)
    return found && [...(await own.pathOf(key)), found.name].join('/')
  }
  const change: FolderChange = async (key, work, changed, by) => {
    const from = await pathOf(db, key)
    const done = await whole(
      (tx) => inMain(tx, (handle) => work(foldersOn(handle))),
      changed,
      async (writer, tx) => {
        const to = await pathOf(tx, key)
        await writer?.rewriteAll(by, from && to ? { of: folder.of, from, to } : undefined)
      },
    )
    if (!done.ok) throw new FolderRefused(done.reason, done.status)
    if (changed(done.value)) await options.onMoved?.()
    return done.value
  }
  return {
    folders: change,
    async remove(
      work: (tx: Db) => Promise<boolean>,
      write: (writer: SchemaFileWriter) => Promise<void> | undefined,
    ): Promise<boolean | PortFailure> {
      const done = await whole(work, Boolean, (writer) => writer && write(writer))
      return done.ok ? done.value : done
    },
    async move(
      work: (tx: Db) => Promise<boolean>,
      by: string | undefined,
    ): Promise<boolean | PortFailure> {
      const done = await whole(
        (tx) => inMain(tx, work),
        Boolean,
        (writer) => writer?.rewriteAll(by),
      )
      if (!done.ok) return done
      if (done.value) await options.onMoved?.()
      return done.value
    },
  }
}

/** The folder a key names, as a new type's place says it; undefined for the top. */
async function placeIn(
  folders: FolderRepository,
  key: string | null,
): Promise<NewTypePlace | undefined> {
  const folder = key ? await folders.byKey(key) : undefined
  return folder && { folder: [...(await folders.pathOf(folder.key)), folder.name].join('/') }
}

/**
 * Where a new type was asked for: a folder there already, in the database or under `root` on disk,
 * as it is, and a new one by a name a folder can have (story 1004).
 */
async function placeNamed(
  folders: FolderRepository,
  root: string | undefined,
  place: NewTypePlace | undefined,
): Promise<{ ok: true; place: NewTypePlace | undefined } | PortFailure> {
  const asked = place?.folder
  if (!asked) return { ok: true, place }
  const there = folderPath(asked)
  if (there && (await folders.hasPath(there.split('/')))) return { ok: true, place }
  const named = nameFolder(asked, root ? foldersOnDisk(root) : () => [])
  return named.ok
    ? { ok: true, place: { ...place, folder: named.path } }
    : { ok: false, status: 400, reason: named.message }
}

export interface ContentTypePortOptions extends ContentTypeRepositoryOptions {
  /** Content types by default; media types share the port. */
  kind?: ContentTypeKind
  /**
   * Lets "Create template" write the type's template file (story 498): `use` run on the site's
   * files, or on a workspace's own.
   */
  templates?: <T>(use: (files: TypeTemplateFiles) => Promise<T>) => Promise<T>
  /** Whether a page type has a template. */
  hasTemplate?: (typeAlias: string) => boolean
  /** Called before a type is written in a workspace: its own types are built first (story 376). */
  beforeWrite?: () => Promise<void>
  /** Told after a type of Main's is saved, as its pages may hold their text differently now. */
  onSaved?: () => void
  /** Told after a type or a folder of them is moved in Main, its template with it. */
  onMoved?: () => void | Promise<void>
}

/**
 * What a form's type says of itself and its fields, kept as it was where a save does not
 * say (story 740), a property by its key. No other type is made one by a save.
 */
function keepingFormSettings(
  aggregate: ContentTypeAggregate,
  before: ContentTypeAggregate | undefined,
): ContentTypeAggregate {
  if (before && !before.formType) {
    const { formType: _, ...rest } = aggregate
    return rest
  }
  if (!before) return aggregate
  const was = new Map(before.properties.map((p) => [p.key.toLowerCase(), p.formField]))
  return {
    ...aggregate,
    formType: aggregate.formType === undefined ? before.formType : aggregate.formType,
    properties: aggregate.properties.map((p) =>
      p.formField === undefined ? { ...p, formField: was.get(p.key.toLowerCase()) } : p,
    ),
  }
}

/** Story 540: a member type saved or deleted with a workspace's header. */
const MEMBER_TYPE_IN_WORKSPACE: PortFailure = {
  ok: false,
  status: 409,
  reason: "Member types are the site's settings, so they're changed in Main, not in a workspace.",
}

export function createContentTypePort(
  db: Db,
  schemaFiles?: SchemaFiles,
  options: ContentTypePortOptions = {},
): ContentTypePort {
  const kind = options.kind ?? 'document'
  // Story 540: member types are the site's settings: a workspace reads Main's, and saves none.
  const sharedOnly = kind === 'member' && options.workspace !== undefined
  const workspace = kind === 'member' ? undefined : options.workspace
  const scope = workspace ? { workspace } : {}
  const repo = new ContentTypeRepository(db, { nodeState: options.nodeState, kind, ...scope })
  /** The same repository over a transaction's handle, for a checked save. */
  const repoOn = (handle: Db) =>
    new ContentTypeRepository(handle, { nodeState: options.nodeState, kind, ...scope })
  const nodes = repo.nodes
  const objectType = repo.objectType
  const containerType = CONTENT_TYPE_OBJECT_TYPES[kind].container
  const folders = new FolderRepository(db, containerType, objectType)
  const writerOn = (handle: Db, on: SchemaFiles | undefined) =>
    on &&
    (workspace
      ? createWorkspaceSchemaFileWriter(handle, on, kind, workspace)
      : createSchemaFileWriter(handle, on, kind))
  const files = writerOn(db, schemaFiles)
  /** Why a save or delete is refused here, before anything is written. */
  const refusal = (aggregate: { alias: string }): PortFailure | undefined =>
    sharedOnly ? MEMBER_TYPE_IN_WORKSPACE : files?.refuse(aggregate)
  /** A save kept only if it leaves the definitions no worse: the site's, or the workspace's. */
  const checked = <T>(handle: Db, work: (tx: Db) => Promise<T>) =>
    savedIfValid(
      handle,
      schemaFiles,
      work,
      workspace && schemaFiles
        ? (handle) => workspaceSchemaProblems(handle, schemaFiles, workspace)
        : undefined,
      workspace,
    )
  const arrange = arranging(
    db,
    schemaFiles,
    writerOn,
    { of: kind, container: containerType, item: objectType },
    { workspace, onMoved: options.onMoved },
  )

  const decorate = async (item: TreeItem) => {
    const aggregate = await repo.byKey(item.key)
    item.icon = aggregate?.icon ?? (kind === 'document' ? 'icon-document' : 'icon-picture')
    item.isElement = aggregate?.isElement ?? false
  }
  const tree = createSettingsTree(nodes, containerType, objectType, decorate)
  const shape = async (rows: readonly NodeRow[]): Promise<TreeItem[]> => {
    const items = await toTreeItems(nodes, rows, objectType, () => null)
    for (const item of items) await decorate(item)
    return items
  }

  /** Story 912: refuses a type newly named beneath this one that is not there, by its key. */
  const unknownBeneath = async (
    aggregate: ContentTypeAggregate,
    before?: ContentTypeAggregate,
  ): Promise<PortFailure | undefined> => {
    const known = new Set(
      [aggregate.key, ...(before?.allowedContentTypes ?? []).map((c) => c.contentTypeKey)].map(
        normaliseUuid,
      ),
    )
    for (const { contentTypeKey } of aggregate.allowedContentTypes)
      if (
        !known.has(normaliseUuid(contentTypeKey)) &&
        (!(await repo.byKey(contentTypeKey)) || (await repo.deletedRefusal(contentTypeKey)))
      )
        return {
          ok: false,
          reason: `There is no type "${contentTypeKey}" to allow under this one.`,
        }
    return undefined
  }

  /** Whether an alias is another's: a deleted type with nothing made of it lets its own go. */
  const aliasTaken = async (alias: string, exceptKey?: string) => {
    const exists = await repo.aliasExists(alias, exceptKey)
    if (!exists && !workspace) return false
    const held = exists && workspace ? undefined : await repo.retiredByAlias(alias)
    if (!held) return exists
    return held.used && held.key !== normaliseUuid(exceptKey ?? '')
  }
  /** Story 903: one made again by a deleted type's alias is that type, its items with it. */
  const madeAgain = async (aggregate: ContentTypeAggregate): Promise<ContentTypeAggregate> => {
    const held = await repo.retiredByAlias(aggregate.alias)
    if (!held || held.kind !== kind) return aggregate
    if (held.used && held.isElement !== aggregate.isElement) return aggregate
    if (workspace && (await repo.aliasExists(aggregate.alias))) return aggregate
    const was = normaliseUuid(aggregate.key)
    const named = <T extends { contentTypeKey: string }>(one: T): T =>
      normaliseUuid(one.contentTypeKey) === was ? { ...one, contentTypeKey: held.key } : one
    return {
      ...aggregate,
      key: held.key,
      allowedContentTypes: aggregate.allowedContentTypes.map(named),
    }
  }
  const notDeleted = async (keys: readonly string[]) => {
    const deleted = await repo.deletedAmong(keys)
    return keys.filter((key) => !deleted.has(normaliseUuid(key)))
  }

  const badAlias = (alias: string): PortFailure | undefined => {
    const reason = definitionAliasProblem(kind, alias)
    return reason ? { ok: false, status: 400, reason } : undefined
  }

  const create = async (
    given: ContentTypeAggregate,
    principal: Principal,
    asked?: NewTypePlace,
  ): Promise<{ ok: true; key: string } | PortFailure> => {
    const unusable = badAlias(given.alias)
    if (unusable) return unusable
    const named = await placeNamed(
      folders,
      schemaFiles && definitionsRoot(schemaFiles, kind),
      asked,
    )
    if (!named.ok) return named
    const place = named.place?.folder
      ? named.place
      : { ...named.place, ...(await placeIn(folders, given.parentKey)) }
    const aggregate = await madeAgain(given)
    if (await aliasTaken(aggregate.alias, aggregate.key)) {
      return { ok: false as const, reason: `The alias '${aggregate.alias}' is already in use.` }
    }
    const refused = refusal(aggregate)
    if (refused) return refused
    await options.beforeWrite?.()
    // Story 523: made from a folder, it is in that folder, which is made where it is
    // only on disk; a workspace has no folders of its own, only its file's.
    const folder = place?.folder === undefined ? undefined : folderPath(place.folder)
    const saved = await savedWhole(
      db,
      schemaFiles,
      async (tx, on) => {
        const kept = await checked(tx, (own) => repoOn(own).save(aggregate, { isNew: true }))
        if (!kept.ok) return kept
        const writer = writerOn(tx, on)
        // A new type can only be additive, and the version moves before the file is
        // written so the file that lands carries the version it belongs to.
        await writer?.bumpVersion('additive')
        if (folder && !workspace) {
          const within = new FolderRepository(tx, containerType, objectType)
          await repoOn(tx).move(aggregate.key, await within.ensurePath(folder.split('/')))
        }
        await writer?.write(aggregate, undefined, place)
        return kept
      },
      { inRows: workspace !== undefined },
    )
    if (!saved.ok) return saved
    // Story 381: a direct edit of Main is a change, by its author.
    if (!workspace) {
      const after = files?.fileOf(kind, aggregate.alias)
      if (after) await recordEdit(db, principal.id, after.path, null, after.text)
    }
    return { ok: true as const, key: aggregate.key }
  }

  const update = async (
    key: string,
    aggregate: ContentTypeAggregate,
    principal: Principal,
  ): Promise<{ ok: true; key: string } | PortFailure> => {
    if (await aliasTaken(aggregate.alias, key)) {
      return { ok: false as const, reason: `The alias '${aggregate.alias}' is already in use.` }
    }
    const refused = refusal(aggregate)
    if (refused) return refused
    await options.beforeWrite?.()
    const before = await repo.byKey(key)
    // One it has already is its file's to refuse, on a site that keeps none it stays.
    const unusable = before?.alias === aggregate.alias ? undefined : badAlias(aggregate.alias)
    if (unusable) return unusable
    const fileBefore = workspace || !before ? undefined : files?.fileOf(kind, before.alias)
    // Classified here, while the database still holds the old type: once it is
    // saved there is nothing left to compare it with.
    const change = files ? await classifyTypeChange(db, before, { ...aggregate, key }) : 'none'
    // The editor does not send tree placement; keep what the type has.
    const saved = await holdingItems(
      db,
      workspace ? [] : [{ type: { ...aggregate, key }, properties: aggregate.properties }],
      () =>
        savedWhole(
          db,
          schemaFiles,
          async (tx, on) => {
            const kept = await checked(tx, (own) =>
              repoOn(own).save({
                ...keepingFormSettings(aggregate, before),
                key,
                parentKey: before?.parentKey ?? aggregate.parentKey,
              }),
            )
            if (!kept.ok) return kept
            const writer = writerOn(tx, on)
            await writer?.bumpVersion(change)
            await writer?.write({ ...aggregate, key }, before?.alias)
            return kept
          },
          { inRows: workspace !== undefined },
        ),
      aggregate.properties.some((p) => {
        const was = before?.properties.find((b) => b.key.toLowerCase() === p.key.toLowerCase())
        return was?.dataTypeKey !== p.dataTypeKey
      }),
    )
    if (!saved.ok) return saved
    if (!workspace) options.onSaved?.()
    if (!workspace) {
      const after = files?.fileOf(kind, aggregate.alias)
      // A rename moves the file: the old one goes, the new one comes.
      if (fileBefore && after && fileBefore.path !== after.path) {
        await recordEdit(db, principal.id, fileBefore.path, fileBefore.text, null)
        await recordEdit(db, principal.id, after.path, null, after.text)
      } else if (after)
        await recordEdit(db, principal.id, after.path, fileBefore?.text ?? null, after.text)
    }
    return { ok: true as const, key }
  }

  return underSchemaLock(
    db,
    {
      byKey: async (key) => ((await notDeleted([key])).length > 0 ? repo.byKey(key) : undefined),
      byKeys: async (keys) => repo.byKeys(await notDeleted(keys)),

      async create(aggregate, principal, place) {
        return (await unknownBeneath(aggregate)) ?? create(aggregate, principal, place)
      },
      async update(key, aggregate, principal) {
        const unknown = await unknownBeneath({ ...aggregate, key }, await repo.byKey(key))
        return unknown ?? update(key, aggregate, principal)
      },

      async remove(key, how) {
        await options.beforeWrite?.()
        const before = await repo.byKey(key)
        const refused = sharedOnly
          ? MEMBER_TYPE_IN_WORKSPACE
          : before
            ? files?.refuse({ alias: before.alias })
            : undefined
        if (refused) return refused
        const fileBefore = workspace || !before ? undefined : files?.fileOf(kind, before.alias)
        if (fileBefore && !how.force && (await changedInAWorkspace(db, fileBefore.path)))
          return 'in-workspace' as const
        if (before) {
          await repo.refuseSensitiveLoss(key)
          // There, what it deletes too does not keep it (story 604).
          const leaving = workspace
            ? await leavingIn(
                db,
                workspace.id,
                await new WorkspaceRepository(db).pending(workspace.id),
              )
            : new Set<string>()
          const set = await exportSchemaSet(db, '1.0.0', scope)
          const uses = await typeUses(db, { key, alias: before.alias, kind }, set, {
            ...scope,
            leaving,
          })
          const inUse = await usesTold(db, how.person, uses, workspace?.id)
          if (inUse) return { inUse }
        }
        if (fileBefore)
          await filesInTheWay(db, [{ path: fileBefore.path, before: fileBefore.text, after: null }])
        const removed = await arrange.remove(
          (tx) => repoOn(tx).delete(key),
          (writer) => (before ? writer.remove(before.alias) : undefined),
        )
        if (removed === true && fileBefore)
          await recordEdit(db, how.person.id, fileBefore.path, fileBefore.text, null)
        return removed
      },

      allowedAtRoot: (paging) => repo.allowedAtRoot(paging.skip, paging.take),
      allowedInLibrary: (paging) => repo.allowedInLibrary(paging.skip, paging.take),
      allowedChildren: (key, paging) => repo.allowedChildren(key, paging.skip, paging.take),
      search: (query, options) => repo.search(query, options),
      compositionReferences: (key) => repo.compositionReferences(key),
      allowedParents: (key) => repo.allowedParents(key),

      async availableCompositions(request) {
        const self = request.key ? await repo.byKey(request.key) : undefined
        const refused = await refusedCompositions(db, schemaFiles, workspace, kind, {
          isForm: request.isForm ?? Boolean(self?.formType),
          varies: request.variesByCulture ?? self?.variesByCulture ?? true,
        })
        // Story 904: what it is already composed of stays listed, to be taken off.
        const chosen = new Set(request.currentCompositeKeys.map(normaliseUuid))
        const available = (await repo.availableCompositions(request)).filter(
          ({ type }) => chosen.has(type.key) || !refused(type.alias),
        )
        const out: Array<{
          type: ContentTypeAggregate
          folderPath: string[]
          isCompatible: boolean
        }> = []
        for (const a of available) out.push({ ...a, folderPath: await folders.pathOf(a.type.key) })
        return out
      },

      move: (key, parentKey, by) => arrange.move((tx) => repoOn(tx).move(key, parentKey), by),

      async copy(key, parentKey, principal: Principal) {
        await options.beforeWrite?.()
        const copy = await repo.copyOf(key, parentKey)
        if (!copy) return undefined
        const made = await create(copy, principal, await placeIn(folders, parentKey))
        return made.ok ? { ...copy, key: made.key } : made
      },

      hasTemplate: options.hasTemplate,

      async createTemplate(key, _template, principal: Principal) {
        const aggregate = await repo.byKey(key)
        if (!aggregate) {
          const failure: PortFailure = {
            ok: false,
            reason: 'The content type could not be found.',
            status: 404,
          }
          return failure
        }
        const refused = refusal(aggregate)
        if (refused) return refused
        if (aggregate.isElement || !options.templates) {
          const failure: PortFailure = {
            ok: false,
            reason: 'Only a page type has a template.',
            status: 400,
          }
          return failure
        }
        const written = await options.templates(async (files): Promise<PortFailure | undefined> => {
          // Story 337: a site that keeps its templates read-only adds them in its code.
          if (files.readOnly)
            return {
              ok: false,
              reason: `${CONTENT_FILES_READ_ONLY} Add the template to the site's code.`,
              status: 403,
            }
          if ((await files.read(aggregate)) !== undefined) return undefined
          const done = await files.write(aggregate, files.scaffold(aggregate), principal.id)
          return done.ok
            ? undefined
            : {
                ok: false,
                reason: done.detail ?? 'The template could not be written.',
                status: 400,
              }
        })
        if (written) return written
        return { ok: true as const, key: typeTemplateKey(aggregate.key) }
      },

      async exportUdt(key) {
        const aggregate = await repo.byKey(key)
        if (!aggregate) return undefined
        const aliases = new Map<string, string>()
        for (const reference of [
          ...aggregate.compositions.map((c) => c.contentTypeKey),
          ...aggregate.allowedContentTypes.map((a) => a.contentTypeKey),
        ]) {
          const other = await repo.byKey(reference)
          if (other) aliases.set(reference, other.alias)
        }
        return writeContentTypeUdt(aggregate, kind, {
          aliasOf: (k: string) => aliases.get(k),
        })
      },

      async importUdt(xml, principal: Principal, targetKey) {
        await options.beforeWrite?.()
        const parsed = readContentTypeUdt(xml)
        if (!parsed) return { status: 'invalid', reason: 'The file is not a content type export.' }
        if (parsed.kind !== kind)
          return { status: 'mismatch', reason: `The file describes a ${parsed.kind} type.` }

        const existing = targetKey ? await repo.byKey(targetKey) : undefined
        if (targetKey && !existing) return { status: 'not-found' }
        if (existing && parsed.alias !== existing.alias)
          return {
            status: 'mismatch',
            reason: `The file describes '${parsed.alias}', not '${existing.alias}'.`,
          }

        const dataTypes = new DataTypeRepository(db, scope)
        // Creating from a file exported elsewhere: its container and property keys
        // still belong to that type, so a new type mints its own. An update keeps
        // them, because the alias guard above proved the file describes this type.
        const reuseKeys = existing !== undefined
        const containers = parsed.containers.map(
          (container: (typeof parsed.containers)[number]) => ({
            key: (reuseKeys && container.key) || crypto.randomUUID(),
            name: container.name,
            alias: container.alias,
            type: container.type,
            sortOrder: container.sortOrder,
            parentKey: null,
          }),
        )
        const byAlias = new Map(
          containers.map((container: { alias: string; key: string }) => [
            container.alias,
            container.key,
          ]),
        )

        const properties = []
        for (const property of parsed.properties) {
          if (!property.dataTypeKey)
            return { status: 'invalid', reason: `'${property.alias}' names no data type.` }
          if (!(await dataTypes.byKey(property.dataTypeKey)))
            return {
              status: 'invalid',
              reason: `The data type for '${property.alias}' is not on this site.`,
            }
          properties.push({
            key: (reuseKeys && property.key) || crypto.randomUUID(),
            alias: property.alias,
            name: property.name,
            description: property.description,
            dataTypeKey: property.dataTypeKey,
            containerKey: property.tabAlias ? (byAlias.get(property.tabAlias) ?? null) : null,
            sortOrder: property.sortOrder,
            variesByCulture: property.variesByCulture,
            variesBySegment: property.variesBySegment,
            mandatory: property.mandatory,
            mandatoryMessage: property.mandatoryMessage,
            regEx: property.regEx,
            regExMessage: property.regExMessage,
            labelOnTop: property.labelOnTop,
          })
        }

        const key = existing?.key ?? crypto.randomUUID()
        const keyFor = async (alias: string) => (await repo.byAlias(alias))?.key
        const compositions = []
        const missing: string[] = []
        for (const alias of parsed.compositionAliases) {
          const found = await keyFor(alias)
          if (found)
            compositions.push({ contentTypeKey: found, compositionType: 'Composition' as const })
          else missing.push(`"${alias}"`)
        }
        if (missing.length > 0)
          return {
            status: 'invalid',
            reason: `It is composed of ${missing.join(' and ')}, which ${missing.length > 1 ? 'are' : 'is'} not on this site.`,
          }
        const allowed = []
        // Left out, as Umbraco leaves one: two types may each allow the other beneath them.
        const leftOut: string[] = []
        for (const [index, alias] of parsed.allowedAliases.entries()) {
          const found = alias === parsed.alias ? key : await keyFor(alias)
          if (found) allowed.push({ contentTypeKey: found, sortOrder: index })
          else leftOut.push(alias)
        }
        const aggregate: ContentTypeAggregate = {
          ...(existing ?? {
            collectionKey: null,
            cleanup: {
              preventCleanup: false,
              keepAllVersionsNewerThanDays: null,
              keepLatestVersionPerDayForDays: null,
            },
            parentKey: null,
          }),
          key,
          alias: parsed.alias,
          name: parsed.name,
          description: parsed.description,
          icon: parsed.icon ?? 'icon-document',
          allowedAsRoot: parsed.allowedAsRoot,
          isElement: parsed.isElement,
          allowedInLibrary: parsed.allowedInLibrary,
          variesByCulture: parsed.variesByCulture,
          variesBySegment: parsed.variesBySegment,
          properties,
          containers,
          compositions,
          allowedContentTypes: allowed,
        } as ContentTypeAggregate

        const saved = existing
          ? await update(existing.key, aggregate, principal)
          : await create(aggregate, principal)
        if (!saved.ok)
          return {
            status: (saved.status ?? 400) === 400 ? 'invalid' : 'refused',
            reason: saved.reason,
            ...(saved.status ? { code: saved.status } : {}),
          }
        return { status: 'ok', key: saved.key, leftOut }
      },

      async jsonSchema(key) {
        const aggregate = await repo.byKey(key)
        if (!aggregate) return undefined
        const dataTypes = new DataTypeRepository(db)
        const properties = []
        for (const property of aggregate.properties) {
          const dataType = await dataTypes.byKey(property.dataTypeKey)
          properties.push({
            alias: property.alias,
            name: property.name,
            description: property.description,
            mandatory: property.mandatory,
            storage: dataType?.dbType ?? 'Ntext',
          })
        }
        return contentTypeJsonSchema(aggregate, properties)
      },

      folders: underSchemaLock(
        db,
        createFolderPort(folders, tree, async () => {}, arrange.folders),
        ['createFolder', 'renameFolder', 'deleteFolder', 'moveFolder'],
      ),
      async treeRoot(paging: TreePage): Promise<Page<TreeItem>> {
        return tree.treeRoot(paging)
      },
      treeChildren: tree.treeChildren,

      async root(paging: SkipTake): Promise<Page<TreeItem>> {
        const page = await nodes.roots(objectType, paging.skip, paging.take)
        return { total: page.total, items: await shape(page.items) }
      },

      async children(parentKey: string, paging: SkipTake): Promise<Page<TreeItem>> {
        const parent = await nodes.byKey(parentKey)
        if (!parent) return { total: 0, items: [] }
        const page = await nodes.children(parent.id, objectType, paging.skip, paging.take)
        return { total: page.total, items: await shape(page.items) }
      },

      ancestors: tree.ancestors,
      items: async (keys: readonly string[]) => tree.items(await notDeleted(keys)),
    },
    ['create', 'update', 'remove', 'move', 'copy', 'createTemplate', 'importUdt'],
  )
}

export function createDataTypePort(
  db: Db,
  schemaFiles?: SchemaFiles,
  /** A workspace's data types (story 376), built before its first write. */
  options: { workspace?: WorkspaceScope; beforeWrite?: () => Promise<void> } = {},
): DataTypePort {
  const workspace = options.workspace
  const repo = new DataTypeRepository(db, workspace ? { workspace } : {})
  const nodes = repo.nodes
  const objectType = ObjectTypes.DataType
  const folders = new FolderRepository(db, ObjectTypes.DataTypeContainer, objectType)
  const writerOn = (handle: Db, on: SchemaFiles | undefined) =>
    on &&
    (workspace
      ? createWorkspaceSchemaFileWriter(handle, on, 'document', workspace)
      : createSchemaFileWriter(handle, on))
  const files = writerOn(db, schemaFiles)
  const repoOn = (handle: Db) => new DataTypeRepository(handle, workspace ? { workspace } : {})
  const arrange = arranging(
    db,
    schemaFiles,
    writerOn,
    { of: 'data', container: ObjectTypes.DataTypeContainer, item: objectType },
    { workspace },
  )
  const tree = createSettingsTree(
    nodes,
    ObjectTypes.DataTypeContainer,
    objectType,
    async (item) => {
      const model = await repo.byKey(item.key)
      item.icon = 'icon-autofill'
      item.editorUiAlias = model?.editorUiAlias ?? null
    },
  )
  const shape = (rows: readonly NodeRow[]) =>
    toTreeItems(nodes, rows, objectType, () => 'icon-autofill')

  /** A data type saved in the backoffice gets a file alias from its name, once. */
  const withAlias = async (model: DataTypeModel): Promise<DataTypeModel> => {
    const existing = await repo.byKey(model.key, { includeRetired: true })
    if (existing?.alias) return { ...model, alias: existing.alias }
    if (model.alias) return model
    const base = aliasFromName(model.name)
    let alias = base
    for (let i = 2; await repo.byAlias(alias, { includeRetired: true }); i++) alias = `${base}${i}`
    return { ...model, alias }
  }
  /** Story 903: one made again by a deleted one's name is that one, where kept values need it. */
  const keyFor = async (key: string, name: string) => {
    if (await repo.byKey(key, { includeRetired: true })) return key
    const alias = aliasFromName(name)
    if (await repo.byAlias(alias)) return key
    return (await repo.byAlias(alias, { includeRetired: true }))?.key ?? key
  }

  const save = async (
    model: DataTypeModel,
    principal: Principal,
    asked?: NewTypePlace,
    how: { isNew?: boolean } = {},
  ): Promise<PortFailure | undefined> => {
    const named = await placeNamed(
      folders,
      schemaFiles && definitionsRoot(schemaFiles, 'data'),
      asked,
    )
    if (!named.ok) return named
    const place =
      how.isNew && !named.place?.folder
        ? { ...named.place, ...(await placeIn(folders, model.parentKey)) }
        : named.place
    const was = workspace || !model.key ? undefined : (await repo.byKey(model.key))?.alias
    const fileBefore = was ? files?.fileOf('data', was) : undefined
    const written = files?.refuseDataType(model.alias ?? model.name)
    if (written) return written
    if (workspace && schemaFiles) {
      const refused = files?.refuse({ alias: model.alias ?? model.name })
      if (refused) return refused
    }
    await options.beforeWrite?.()
    const aliased = await withAlias(model)
    // Story 525: made from a folder, it is in that folder, made where it is only on disk.
    const folder = place?.folder === undefined ? undefined : folderPath(place.folder)
    const saving = () =>
      savedWhole(
        db,
        schemaFiles,
        async (tx, on) => {
          const kept = await savedIfValid(
            tx,
            schemaFiles,
            (own) =>
              new DataTypeRepository(own, workspace ? { workspace } : {}).save(
                aliased,
                undefined,
                how,
              ),
            workspace && schemaFiles
              ? (handle) => workspaceSchemaProblems(handle, schemaFiles, workspace)
              : undefined,
            workspace,
          )
          if (!kept.ok) return kept
          if (folder && !workspace) {
            const within = new FolderRepository(tx, ObjectTypes.DataTypeContainer, objectType)
            await new DataTypeRepository(tx).move(
              kept.value.key,
              await within.ensurePath(folder.split('/')),
            )
          }
          await writerOn(tx, on)?.writeDataType(kept.value, place)
          return kept
        },
        { inRows: workspace !== undefined },
      )
    const now = await repo.byKey(model.key, { includeRetired: true })
    const converts =
      now !== undefined &&
      (now.dbType !== model.dbType || isRecast(now.editorAlias, model.editorAlias))
    const saved = await holdingItems(db, [], saving, converts)
    if (!saved.ok) return saved
    if (!workspace) {
      const after = saved.value.alias ? files?.fileOf('data', saved.value.alias) : undefined
      await recordEdit(
        db,
        principal?.id,
        after?.path ?? fileBefore?.path ?? '',
        fileBefore?.text ?? null,
        after?.text ?? null,
      )
    }
    return undefined
  }

  return underSchemaLock(
    db,
    {
      byKey: (key) => repo.byKey(key),
      keyFor,
      byKeys: (keys) => repo.byKeys(keys),
      async valueSchema(key) {
        const model = await repo.byKey(key)
        if (!model) return undefined
        return {
          valueTypeName: valueTypeName(model.dbType),
          jsonSchema: schemaForStorage(model.dbType),
        }
      },
      save,
      async remove(key, how = {}) {
        await options.beforeWrite?.()
        const before = await repo.byKey(key)
        if (!before) return false
        const refused = files?.refuseDataType(before.alias ?? before.name)
        if (refused) return refused
        if ((await repo.typesUsing(key)).length > 0) return 'in-use'
        if (!workspace && (await repo.usedInWorkspace(key))) return 'in-use'
        const fileBefore =
          workspace || !before.alias ? undefined : files?.fileOf('data', before.alias)
        if (fileBefore && !how.force && (await changedInAWorkspace(db, fileBefore.path)))
          return 'in-workspace' as const
        if (fileBefore)
          await filesInTheWay(db, [{ path: fileBefore.path, before: fileBefore.text, after: null }])
        const { alias } = before
        const removed = await arrange.remove(
          (tx) => repoOn(tx).delete(key),
          (writer) => (alias ? writer.removeDataType(alias) : undefined),
        )
        if (removed === true && fileBefore)
          await recordEdit(db, how.by, fileBefore.path, fileBefore.text, null)
        return removed
      },
      filter: (criteria, paging) => repo.filter(criteria, paging),
      search: (query, paging) => repo.filter({ name: query }, paging),
      referencedBy: (key) => repo.referencedBy(key),
      typesUsing: (key) => repo.typesUsing(key),
      isUsed: (key) => repo.isUsed(key),
      propertyIsUsed: (contentTypeKey, alias) => repo.isPropertyUsed(contentTypeKey, alias),
      move: (key, parentKey, by) => arrange.move((tx) => repoOn(tx).move(key, parentKey), by),
      async copy(key, parentKey, principal: Principal) {
        await options.beforeWrite?.()
        const source = await repo.byKey(key)
        if (!source) return undefined
        const copy = await withAlias({
          ...source,
          key: crypto.randomUUID(),
          alias: null,
          name: `${source.name} (copy)`,
          parentKey,
        })
        return (await save(copy, principal, await placeIn(folders, parentKey))) ?? copy
      },
      folders: underSchemaLock(
        db,
        createFolderPort(folders, tree, async () => {}, arrange.folders),
        ['createFolder', 'renameFolder', 'deleteFolder', 'moveFolder'],
      ),
      treeRoot: tree.treeRoot,
      treeChildren: tree.treeChildren,

      async root(paging) {
        const page = await nodes.roots(objectType, paging.skip, paging.take)
        return { total: page.total, items: await shape(page.items) }
      },
      async children(parentKey, paging) {
        const parent = await nodes.byKey(parentKey)
        if (!parent) return { total: 0, items: [] }
        const page = await nodes.children(parent.id, objectType, paging.skip, paging.take)
        return { total: page.total, items: await shape(page.items) }
      },
      ancestors: tree.ancestors,
      async items(keys: readonly string[]) {
        const kept: string[] = []
        for (const key of keys)
          if ((await repo.byKey(key)) || !(await repo.byKey(key, { includeRetired: true })))
            kept.push(key)
        return tree.items(kept)
      },
    },
    ['save', 'remove', 'move', 'copy'],
  )
}

function toIdentifier(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
    next ? next.toUpperCase() : '',
  )
  const identifier = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  return /^[A-Za-z]/.test(identifier) ? identifier : `Template${identifier}`
}

/** The starter view a new template gets, mirroring Umbraco's scaffold. */
export function scaffoldTemplate(
  name: string,
  alias: string,
  layout: string | null = null,
): string {
  const layoutLine = layout ? `export const layout = '${layout}'\n\n` : ''
  return `import type { PageProps } from '@crombolo/crombolo'

${layoutLine}export default function ${toIdentifier(name || alias)}({ model }: PageProps) {
  return (
    <div>
      <h1>{model.name}</h1>
    </div>
  )
}
`
}

const RAZOR_LAYOUT_BLOCK = /^\s*@\{\s*Layout\s*=\s*(null|"([^"]*)")\s*;\s*\}\s*/
const RAZOR_PREAMBLE = /^\s*(?:@(?:using|inherits)\b[^\n]*\n\s*)*/
const LAYOUT_EXPORT = /^export\s+const\s+layout\s*=\s*['"][^'"]*['"]\s*;?[ \t]*\n*/m

/**
 * The template editor is Umbraco's, and speaks Razor: a new template starts as
 * its Razor scaffold, and picking a master template prepends a
 * `@{ Layout = "x.cshtml"; }` block (`"undefined.cshtml"` when the master is
 * removed from a view that has no such block). Views here are TSX, so the
 * untouched scaffold becomes the TSX one, and a layout block becomes the view's
 * `export const layout`. Anything else is saved as written.
 */
export function fromBackofficeTemplate(content: string, name: string, alias: string): string {
  const afterPreamble = content.replace(RAZOR_PREAMBLE, '')
  const block = RAZOR_LAYOUT_BLOCK.exec(afterPreamble)
  if (!block) return content
  const target = block[2]?.replace(/\.cshtml$/i, '')
  const layout = target && target !== 'undefined' ? target : null
  const rest = afterPreamble.slice(block[0].length)
  if (rest.trim() === '') return scaffoldTemplate(name, alias, layout)
  const withoutLayout = rest.replace(LAYOUT_EXPORT, '')
  return layout ? `export const layout = '${layout}'\n\n${withoutLayout}` : withoutLayout
}

/** The layout a view names, which the template tree shows as its master. */
export function layoutAliasOf(content: string | null): string | null {
  const match = /export\s+const\s+layout\s*=\s*['"]([^'"]+)['"]/.exec(content ?? '')
  return match?.[1] ?? null
}
