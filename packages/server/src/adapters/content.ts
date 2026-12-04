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
  PortFailure,
  Principal,
  SkipTake,
  TemplatePort,
  TreePage,
} from '@crombolo/api-management/domain'
import { CONTENT_FILES_READ_ONLY } from '@crombolo/api-management/domain'
import {
  type ComponentModel,
  type ContentTypeAggregate,
  type DataTypeModel,
  ObjectTypes,
  type Page,
  SystemNodes,
  type TreeItem,
  templateKeyFor,
} from '@crombolo/core'
import {
  CONTENT_TYPE_OBJECT_TYPES,
  type ComponentFileStore,
  ComponentRepository,
  type ContentTypeKind,
  ContentTypeRepository,
  type ContentTypeRepositoryOptions,
  DataTypeRepository,
  type Db,
  FORM_LIBRARY_FOLDER,
  FolderRepository,
  Locks,
  type NodeRepository,
  type NodeRow,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import { aliasFromName, fileNameFor, TYPE_KIND_FILES } from '@crombolo/schema'
import { readContentTypeUdt, writeContentTypeUdt } from '../content-type-udt.ts'
import { classifyTypeChange } from '../schema-classify.ts'
import { contentTypeJsonSchema, schemaForStorage, valueTypeName } from '../value-schemas.ts'
import { dataTypeFile, recordEdit, typeFile } from './change-recording.ts'
import {
  createSchemaFileWriter,
  createWorkspaceSchemaFileWriter,
  type SchemaFiles,
  schemaProblems,
  workspaceSchemaProblems,
} from './schema-files.ts'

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
      const window = await nodes.siblings(target, types(foldersOnly), before, after)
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
): Promise<{ ok: true; value: T } | PortFailure> {
  const problems = problemsOf ?? (files ? (handle: Db) => schemaProblems(handle, files) : undefined)
  if (!problems) return { ok: true, value: await work(db) }
  const before = new Set(await problems(db))
  try {
    const value = await db.transaction(async (tx) => {
      const value = await work(tx)
      const added = (await problems(tx)).filter((p) => !before.has(p))
      if (added.length > 0) throw new InvalidSchemaSave(added)
      return value
    })
    return { ok: true, value }
  } catch (error) {
    if (!(error instanceof InvalidSchemaSave)) throw error
    return {
      ok: false,
      status: 400,
      reason: `This wasn't saved, because the site's definitions would no longer be valid: ${error.problems.join('; ')}`,
    }
  }
}

export function createFolderPort(
  folders: FolderRepository,
  tree: ReturnType<typeof createSettingsTree>,
  afterChange: () => Promise<void>,
): FolderPort {
  return {
    folder: (key) => folders.byKey(key),
    async createFolder(input) {
      const created = await folders.create(input)
      return { key: created.key }
    },
    async renameFolder(key, name) {
      const ok = await folders.rename(key, name)
      if (ok) await afterChange()
      return ok
    },
    async deleteFolder(key) {
      const result = await folders.delete(key)
      if (result === 'deleted') await afterChange()
      return result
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

export interface ContentTypePortOptions extends ContentTypeRepositoryOptions {
  /** Content types by default; media types share the port. */
  kind?: ContentTypeKind
  /** Lets "Create template" write the view file. */
  componentFiles?: ComponentFileStore
  /** Called before a type is written in a workspace: its own types are built first (story 376). */
  beforeWrite?: () => Promise<void>
}

/** Whether a tree item is the folder holding the types made from forms, and nothing else. */
async function madeFromForms(db: Db, item: TreeItem): Promise<boolean> {
  if (!item.isFolder || item.name !== FORM_LIBRARY_FOLDER) return false
  const rows = await db.q
    .selectFrom('node as folder')
    .innerJoin('node as child', 'child.parent_id', 'folder.id')
    .leftJoin('content_type as type', 'type.node_id', 'child.id')
    .select('type.form_key')
    .where('folder.unique_id', '=', item.key)
    .execute()
  return rows.length > 0 && rows.every((row) => row.form_key)
}

export function createContentTypePort(
  db: Db,
  schemaFiles?: SchemaFiles,
  options: ContentTypePortOptions = {},
): ContentTypePort {
  const kind = options.kind ?? 'document'
  const workspace = options.workspace
  const scope = workspace ? { workspace } : {}
  const repo = new ContentTypeRepository(db, { nodeState: options.nodeState, kind, ...scope })
  /** The same repository over a transaction's handle, for a checked save. */
  const repoOn = (handle: Db) =>
    new ContentTypeRepository(handle, { nodeState: options.nodeState, kind, ...scope })
  const nodes = repo.nodes
  const objectType = repo.objectType
  const containerType = CONTENT_TYPE_OBJECT_TYPES[kind].container
  const folders = new FolderRepository(db, containerType, objectType)
  const files = schemaFiles
    ? workspace
      ? createWorkspaceSchemaFileWriter(db, schemaFiles, kind, workspace)
      : createSchemaFileWriter(db, schemaFiles, kind)
    : undefined
  /** A save kept only if it leaves the definitions no worse: the site's, or the workspace's. */
  const checked = <T>(work: (tx: Db) => Promise<T>) =>
    savedIfValid(
      db,
      schemaFiles,
      work,
      workspace && schemaFiles
        ? (handle) => workspaceSchemaProblems(handle, schemaFiles, workspace)
        : undefined,
    )
  const templates = new ComponentRepository(db, options.componentFiles)
  const rewrite = () => files?.rewriteAll() ?? Promise.resolve()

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

  return underSchemaLock(
    db,
    {
      byKey: (key) => repo.byKey(key),
      byKeys: (keys) => repo.byKeys(keys),

      async create(aggregate, principal: Principal) {
        if (await repo.aliasExists(aggregate.alias)) {
          return { ok: false as const, reason: `The alias '${aggregate.alias}' is already in use.` }
        }
        const refused = files?.refuse(aggregate)
        if (refused) return refused
        await options.beforeWrite?.()
        const saved = await checked((tx) => repoOn(tx).save(aggregate))
        if (!saved.ok) return saved
        // A new type can only be additive, and the version moves before the file is
        // written so the file that lands carries the version it belongs to.
        await files?.bumpVersion('additive')
        await files?.write(aggregate)
        // Story 381: a direct edit of Shared is a change, by its author.
        if (!workspace) {
          const after = await typeFile(db, kind, aggregate.key)
          if (after) await recordEdit(db, principal.id, after.path, null, after.text)
        }
        return { ok: true as const }
      },

      async update(key, aggregate, principal: Principal) {
        if (await repo.aliasExists(aggregate.alias, key)) {
          return { ok: false as const, reason: `The alias '${aggregate.alias}' is already in use.` }
        }
        const refused = files?.refuse(aggregate)
        if (refused) return refused
        await options.beforeWrite?.()
        const before = await repo.byKey(key)
        const fileBefore = workspace ? undefined : await typeFile(db, kind, key)
        // Classified here, while the database still holds the old type: once it is
        // saved there is nothing left to compare it with.
        const change = files ? await classifyTypeChange(db, before, { ...aggregate, key }) : 'none'
        // The editor does not send tree placement; keep what the type has.
        const saved = await checked((tx) =>
          repoOn(tx).save({
            ...aggregate,
            key,
            parentKey: before?.parentKey ?? aggregate.parentKey,
          }),
        )
        if (!saved.ok) return saved
        await files?.bumpVersion(change)
        await files?.write({ ...aggregate, key }, before?.alias)
        if (!workspace) {
          const after = await typeFile(db, kind, key)
          // A rename moves the file: the old one goes, the new one comes.
          if (fileBefore && after && fileBefore.path !== after.path) {
            await recordEdit(db, principal.id, fileBefore.path, fileBefore.text, null)
            await recordEdit(db, principal.id, after.path, null, after.text)
          } else if (after)
            await recordEdit(db, principal.id, after.path, fileBefore?.text ?? null, after.text)
        }
        return { ok: true as const }
      },

      async remove(key, how = {}) {
        await options.beforeWrite?.()
        const before = await repo.byKey(key)
        if (
          !workspace &&
          before &&
          !how.force &&
          (await new WorkspaceFileRepository(db).changedInOpenWorkspace(
            `schema/${TYPE_KIND_FILES[kind].dir}/${fileNameFor(before.alias)}`,
          ))
        )
          return 'in-workspace' as const
        // Items made of it, anywhere, keep it: a delete never takes them with it.
        if (!workspace && before && (await repo.contentCount(key)) > 0) return 'in-use' as const
        const fileBefore = workspace ? undefined : await typeFile(db, kind, key)
        const removed = await repo.delete(key)
        if (removed && before) await files?.remove(before.alias)
        if (removed && fileBefore)
          await recordEdit(db, how.by, fileBefore.path, fileBefore.text, null)
        return removed
      },

      allowedAtRoot: (paging) => repo.allowedAtRoot(paging.skip, paging.take),
      allowedInLibrary: (paging) => repo.allowedInLibrary(paging.skip, paging.take),
      allowedChildren: (key, paging) => repo.allowedChildren(key, paging.skip, paging.take),
      search: (query, options) => repo.search(query, options),
      compositionReferences: (key) => repo.compositionReferences(key),
      allowedParents: (key) => repo.allowedParents(key),

      async availableCompositions(request) {
        const available = await repo.availableCompositions(request)
        const out: Array<{
          type: ContentTypeAggregate
          folderPath: string[]
          isCompatible: boolean
        }> = []
        for (const a of available) out.push({ ...a, folderPath: await folders.pathOf(a.type.key) })
        return out
      },

      async move(key, parentKey) {
        const moved = await repo.move(key, parentKey)
        if (moved) await rewrite()
        return moved
      },

      async copy(key, parentKey) {
        const copy = await repo.copy(key, parentKey)
        if (copy) await files?.write(copy)
        return copy
      },

      async createTemplate(key, template, principal: Principal) {
        const aggregate = await repo.byKey(key)
        if (!aggregate) {
          const failure: PortFailure = {
            ok: false,
            reason: 'The content type could not be found.',
            status: 404,
          }
          return failure
        }
        const refused = files?.refuse(aggregate)
        if (refused) return refused
        const alias = template.alias || aggregate.alias
        const name = template.name || aggregate.name
        const existing = await templates.byAlias(alias)
        // Story 337: a site that keeps its templates read-only adds them in its code.
        if (!existing && options.componentFiles?.readOnly) {
          const failure: PortFailure = {
            ok: false,
            reason: `${CONTENT_FILES_READ_ONLY} Add the template to the site's code.`,
            status: 403,
          }
          return failure
        }
        const saved =
          existing ??
          (await templates.save({
            key: templateKeyFor(alias),
            name,
            alias,
            content: scaffoldTemplate(name, alias),
          }))
        const allowed = aggregate.allowedComponentKeys.includes(saved.key)
          ? aggregate.allowedComponentKeys
          : [...aggregate.allowedComponentKeys, saved.key]
        const updated: ContentTypeAggregate = {
          ...aggregate,
          allowedComponentKeys: allowed,
          defaultComponentKey:
            template.isDefault || !aggregate.defaultComponentKey
              ? saved.key
              : aggregate.defaultComponentKey,
        }
        const kept = await savedIfValid(db, schemaFiles, (tx) => repoOn(tx).save(updated))
        if (!kept.ok) return kept
        await files?.write(updated)
        void principal
        return { ok: true as const, key: saved.key }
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
        const componentAliases = new Map<string, string>()
        for (const componentKey of [
          ...aggregate.allowedComponentKeys,
          ...(aggregate.defaultComponentKey ? [aggregate.defaultComponentKey] : []),
        ]) {
          const template = await templates.byKey(componentKey)
          if (template) componentAliases.set(componentKey, template.alias)
        }
        return writeContentTypeUdt(aggregate, kind, {
          aliasOf: (k: string) => aliases.get(k),
          templateAliasOf: (k: string) => componentAliases.get(k),
        })
      },

      async importUdt(xml, targetKey) {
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

        const dataTypes = new DataTypeRepository(db)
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

        const keyFor = async (alias: string) => (await repo.byAlias(alias))?.key
        const compositions = []
        for (const alias of parsed.compositionAliases) {
          const found = await keyFor(alias)
          if (found)
            compositions.push({ contentTypeKey: found, compositionType: 'Composition' as const })
        }
        const allowed = []
        for (const [index, alias] of parsed.allowedAliases.entries()) {
          const found = await keyFor(alias)
          if (found) allowed.push({ contentTypeKey: found, sortOrder: index })
        }
        const componentKeys = []
        for (const alias of parsed.componentAliases) {
          const template = await templates.byAlias(alias)
          if (template) componentKeys.push(template.key)
        }
        const defaultComponent = parsed.defaultTemplateAlias
          ? ((await templates.byAlias(parsed.defaultTemplateAlias))?.key ?? null)
          : null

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
          key: existing?.key ?? crypto.randomUUID(),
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
          allowedComponentKeys: componentKeys,
          defaultComponentKey: defaultComponent,
        } as ContentTypeAggregate

        if (!existing && (await repo.aliasExists(aggregate.alias)))
          return { status: 'invalid', reason: `The alias '${aggregate.alias}' is already in use.` }
        const saved = await savedIfValid(db, schemaFiles, (tx) => repoOn(tx).save(aggregate))
        if (!saved.ok) return { status: 'invalid', reason: saved.reason }
        await files?.write(aggregate)
        return { status: 'ok', key: aggregate.key }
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

      folders: underSchemaLock(db, createFolderPort(folders, tree, rewrite), [
        'createFolder',
        'renameFolder',
        'deleteFolder',
      ]),
      async treeRoot(paging: TreePage): Promise<Page<TreeItem>> {
        const page = await tree.treeRoot(paging)
        if (kind !== 'document') return page
        // Forms sit beside content types in Structure, so the types made from them
        // aren't shown twice. Library and the pickers read them directly.
        const shown: TreeItem[] = []
        for (const item of page.items) if (!(await madeFromForms(db, item))) shown.push(item)
        return { total: page.total - (page.items.length - shown.length), items: shown }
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
      items: tree.items,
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
  const files = schemaFiles
    ? workspace
      ? createWorkspaceSchemaFileWriter(db, schemaFiles, 'document', workspace)
      : createSchemaFileWriter(db, schemaFiles)
    : undefined
  const rewrite = () => files?.rewriteAll() ?? Promise.resolve()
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
    const existing = await repo.byKey(model.key)
    if (existing?.alias) return { ...model, alias: existing.alias }
    if (model.alias) return model
    const base = aliasFromName(model.name)
    let alias = base
    for (let i = 2; await repo.byAlias(alias); i++) alias = `${base}${i}`
    return { ...model, alias }
  }

  return underSchemaLock(
    db,
    {
      byKey: (key) => repo.byKey(key),
      byKeys: (keys) => repo.byKeys(keys),
      async valueSchema(key) {
        const model = await repo.byKey(key)
        if (!model) return undefined
        return {
          valueTypeName: valueTypeName(model.dbType),
          jsonSchema: schemaForStorage(model.dbType),
        }
      },
      async save(model: DataTypeModel, principal: Principal) {
        const fileBefore = workspace ? undefined : await dataTypeFile(db, model.key)
        const written = model.alias ? files?.refuseDataType(model.alias) : undefined
        if (written) return written
        if (workspace && schemaFiles) {
          const refused = files?.refuse({ alias: model.alias ?? model.name })
          if (refused) return refused
        }
        await options.beforeWrite?.()
        const aliased = await withAlias(model)
        const saved = await savedIfValid(
          db,
          schemaFiles,
          (tx) => new DataTypeRepository(tx, workspace ? { workspace } : {}).save(aliased),
          workspace && schemaFiles
            ? (handle) => workspaceSchemaProblems(handle, schemaFiles, workspace)
            : undefined,
        )
        if (!saved.ok) return saved
        await files?.writeDataType(saved.value)
        if (!workspace) {
          const after = await dataTypeFile(db, saved.value.key)
          await recordEdit(
            db,
            principal?.id,
            after?.path ?? fileBefore?.path ?? '',
            fileBefore?.text ?? null,
            after?.text ?? null,
          )
        }
        return undefined
      },
      async remove(key, how = {}) {
        await options.beforeWrite?.()
        const before = await repo.byKey(key)
        if (!before) return false
        if ((await repo.referencedBy(key)).length > 0) return 'in-use'
        if (
          !workspace &&
          before.alias &&
          !how.force &&
          (await new WorkspaceFileRepository(db).changedInOpenWorkspace(
            `schema/data-types/${fileNameFor(before.alias)}`,
          ))
        )
          return 'in-workspace' as const
        const fileBefore = workspace ? undefined : await dataTypeFile(db, key)
        const removed = await repo.delete(key)
        if (removed && before.alias) await files?.removeDataType(before.alias)
        if (removed && fileBefore)
          await recordEdit(db, how.by, fileBefore.path, fileBefore.text, null)
        return removed
      },
      filter: (criteria, paging) => repo.filter(criteria, paging),
      search: (query, paging) => repo.filter({ name: query }, paging),
      referencedBy: (key) => repo.referencedBy(key),
      isUsed: (key) => repo.isUsed(key),
      propertyIsUsed: (contentTypeKey, alias) => repo.isPropertyUsed(contentTypeKey, alias),
      async move(key, parentKey) {
        const moved = await repo.move(key, parentKey)
        if (moved) await rewrite()
        return moved
      },
      async copy(key, parentKey) {
        const copy = await repo.copy(key, parentKey)
        if (!copy) return undefined
        const aliased = await repo.save(await withAlias(copy))
        await files?.writeDataType(aliased)
        return aliased
      },
      folders: underSchemaLock(db, createFolderPort(folders, tree, rewrite), [
        'createFolder',
        'renameFolder',
        'deleteFolder',
      ]),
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
      items: tree.items,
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

export function createTemplatePort(db: Db, files: ComponentFileStore): TemplatePort {
  const repo = new ComponentRepository(db, files)

  /** Every template with its master resolved from the view, one pass. */
  const withMasters = async (): Promise<ComponentModel[]> => {
    const all = await repo.all()
    const byAlias = new Map(all.map((t) => [t.alias, t]))
    return all.map((t) => {
      const layout = layoutAliasOf(t.content)
      return { ...t, masterKey: layout ? (byAlias.get(layout)?.key ?? null) : null }
    })
  }
  const toItem = (t: ComponentModel, all: readonly ComponentModel[]): TreeItem => ({
    key: t.key,
    name: t.name,
    hasChildren: all.some((o) => o.masterKey === t.key),
    parentKey: t.masterKey ?? null,
    icon: 'icon-layout',
    isFolder: false,
  })
  const pageOf = (items: TreeItem[], paging: SkipTake): Page<TreeItem> => ({
    total: items.length,
    items: items.slice(paging.skip, paging.skip + paging.take),
  })

  return {
    readOnly: files.readOnly === true,
    async byKey(key) {
      const model = await repo.byKey(key)
      if (!model) return undefined
      const layout = layoutAliasOf(model.content)
      const master = layout ? await repo.byAlias(layout) : undefined
      return { ...model, masterKey: master?.key ?? null }
    },
    async save(model: ComponentModel) {
      return repo.save({
        ...model,
        content:
          model.content === null
            ? model.content
            : fromBackofficeTemplate(model.content, model.name, model.alias),
      })
    },
    async remove(key) {
      const usedBy = await repo.usedBy(key)
      return usedBy.length > 0 ? { usedBy } : repo.delete(key)
    },
    scaffold: scaffoldTemplate,

    async root(paging) {
      const all = await withMasters()
      return pageOf(
        all.filter((t) => !t.masterKey).map((t) => toItem(t, all)),
        paging,
      )
    },
    async children(parentKey, paging) {
      const all = await withMasters()
      return pageOf(
        all.filter((t) => t.masterKey === parentKey).map((t) => toItem(t, all)),
        paging,
      )
    },
    async ancestors(descendantKey) {
      const all = await withMasters()
      const chain: TreeItem[] = []
      let current = all.find((t) => t.key === descendantKey)
      while (current?.masterKey) {
        const master = all.find((t) => t.key === current?.masterKey)
        if (!master) break
        chain.unshift(toItem(master, all))
        current = master
      }
      return chain
    },
    async siblings(target, before, after) {
      const all = await withMasters()
      const self = all.find((t) => t.key === target)
      if (!self) return undefined
      const group = all.filter((t) => (t.masterKey ?? null) === (self.masterKey ?? null))
      const index = group.findIndex((t) => t.key === target)
      const start = Math.max(0, index - before)
      const end = Math.min(group.length, index + after + 1)
      return {
        items: group.slice(start, end).map((t) => toItem(t, all)),
        totalBefore: start,
        totalAfter: group.length - end,
      }
    },
    async search(query, paging) {
      const q = query.toLowerCase()
      const all = (await withMasters()).filter(
        (t) => t.name.toLowerCase().includes(q) || t.alias.toLowerCase().includes(q),
      )
      return { total: all.length, items: all.slice(paging.skip, paging.skip + paging.take) }
    },
    async items(keys) {
      const all = await withMasters()
      return all.filter((t) => keys.includes(t.key)).map((t) => toItem(t, all))
    },
  }
}
