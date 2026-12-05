/**
 * The backoffice writes schema files. A document-type save lands in the
 * database as before and, when the directory is writable, in
 * `schema/content-types/<alias>.toml` — the file the next boot will sync.
 * docs/schema-as-code.md, "The backoffice writes files".
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { PortFailure } from '@crombolo/api-management/domain'
import type { ContentTypeAggregate, DataTypeModel, FormTypes } from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  updateSchemaStateHash,
  WorkspaceFileRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import {
  type ChangeClass,
  type DefinitionChange,
  type DefinitionFileEdit,
  DefinitionWriteError,
  definitionEdits,
  definitionFileOf,
  exportSchemaSet,
  fileNameFor,
  hashSchemaSet,
  isDefinitionFile,
  loadSchemaDirectory,
  newDefinitionEdit,
  nextSchemaVersion,
  type SchemaSet,
  type SchemaTypeKind,
  type SchemaUrls,
  setupPaths,
  setupPlacesOf,
  TYPE_KIND_FILES,
  typeFileKey,
  validateSchemaSet,
  writeContentType,
  writeDataType,
  writeLanguages,
  writeSchemaFiles,
  writeSchemaVersion,
  writeSetup,
  writesDefinitions,
} from '@crombolo/schema'
import { type CromboloConfig, contentFilesLocked } from '../config.ts'
import { COMPONENTS_PREFIX, type DefinitionTree, withDefinitionTree } from '../definition-tree.ts'
import { formTypesFor } from '../form-types.ts'
import { logger } from '../logging.ts'
import { componentAliasesIn } from '../schema.ts'
import { publishSchema } from '../schema-store.ts'
import { templateRenameEdits } from '../type-template-rename.ts'

export interface SchemaFiles {
  schemaDir: string
  /** Where the definitions kept beside their templates are; `components` beside `schemaDir` when not said. */
  componentsDir?: string
  writable: boolean
  componentAliases(): ReadonlySet<string>
  /** The form types the site's wired bundles add. */
  formTypes?: FormTypes
  /** Whether the site's code is locked: a type kept in `components/` is code (story 505). */
  codeLocked?: boolean
  /**
   * Called after any write, so a shared schema store outlives this container.
   * Absent when the schema is a directory on disk, which needs no publishing.
   */
  onChanged?(): Promise<void>
}

export interface SchemaFileWriter {
  /** A read-only directory refuses the save before the database changes. */
  refuse(aggregate: { alias: string }): PortFailure | undefined
  /** Why a data type cannot be changed here; nothing refuses one today. */
  refuseDataType(alias: string): PortFailure | undefined
  /**
   * Moves the site's schema version on by what the change costs the content,
   * before the database is written and while the two can still be compared.
   * `breaking` is a major: getting there converted data.
   */
  bumpVersion(classification: ChangeClass): Promise<void>
  /** Writes the saved type canonically; an alias change removes the old file. */
  write(aggregate: ContentTypeAggregate, previousAlias?: string): Promise<void>
  remove(alias: string): Promise<void>
  writeDataType(model: DataTypeModel): Promise<void>
  removeDataType(alias: string): Promise<void>
  writeLanguages(): Promise<void>
  /** `[urls]` in `schema.toml`, the version left as it is. */
  writeUrlOptions(urls: SchemaUrls): Promise<void>
  /** After a move or a folder change: every file, from the database, canonically. */
  rewriteAll(): Promise<void>
}

/**
 * A writer for one kind of content type: content types (the default) write
 * `schema/content-types/`, media types `schema/media-types/`. Data types,
 * languages and the rewrite are the same whichever kind asks.
 */
/**
 * What is wrong with the definitions as the files would be written from the
 * database `db` sees. A save compares it before and after, inside its
 * transaction, and refuses what it adds, so a file is never left behind its row.
 */
export async function schemaProblems(db: Db, files: SchemaFiles): Promise<string[]> {
  if (!existsSync(files.schemaDir) || !files.writable) return []
  const set = await exportSchemaSet(db, loadSite(files).set.version)
  return [
    ...validateSchemaSet(set, {
      componentAliases: files.componentAliases(),
      types: files.formTypes,
    }).map((p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`),
    ...definitionWriteProblems(files, set),
  ]
}

/** The site's definitions as its files give them, from both folders. */
const loadSite = (files: SchemaFiles) =>
  loadSchemaDirectory(files.schemaDir, {
    formTypes: files.formTypes,
    componentsDir: files.componentsDir,
  })

/** Every type and data type of a set, as the change that would write it. */
function definitionChanges(set: SchemaSet): DefinitionChange[] {
  return [
    ...set.contentTypes.map((model) => ({ kind: 'document' as const, model })),
    ...(set.mediaTypes ?? []).map((model) => ({ kind: 'media' as const, model })),
    ...(set.memberTypes ?? []).map((model) => ({ kind: 'member' as const, model })),
    ...set.dataTypes.map((model) => ({ kind: 'data' as const, model })),
  ]
}

const componentsDirOf = (files: SchemaFiles) =>
  files.componentsDir ?? join(dirname(files.schemaDir), 'components')

/**
 * Where the site's code is locked, a type kept beside its template in `components/` is
 * code and is not changed, nor is a new one written there (story 505).
 */
function codeLockedRefusal(
  files: SchemaFiles,
  kind: SchemaTypeKind,
  alias: string,
): PortFailure | undefined {
  if (!files.codeLocked || !existsSync(files.schemaDir)) return undefined
  const loaded = loadSite(files)
  const file = loaded.files.get(typeFileKey(kind, alias))
  const inCode = file
    ? file.startsWith(componentsDirOf(files))
    : kind === 'document' && writesDefinitions(loaded)
  if (!inCode) return undefined
  return {
    ok: false,
    status: 409,
    reason: "This type is kept with the site's code, which can't be changed on this site.",
  }
}

/**
 * What would stop a definition in TypeScript being written as the database has
 * it: a reference to something still in TOML, a setting its kind cannot hold.
 */
function definitionWriteProblems(files: SchemaFiles, set: SchemaSet): string[] {
  const loaded = loadSite(files)
  if (loaded.definitions.size === 0) return []
  const problems: string[] = []
  for (const change of definitionChanges(set)) {
    try {
      definitionEdits(loaded, loaded.dirs, change)
    } catch (error) {
      if (!(error instanceof DefinitionWriteError)) throw error
      problems.push(error.message)
    }
  }
  return problems
}

export function createSchemaFileWriter(
  db: Db,
  files: SchemaFiles,
  kind: SchemaTypeKind = 'document',
): SchemaFileWriter {
  const dir = join(files.schemaDir, TYPE_KIND_FILES[kind].dir)
  const fileFor = (alias: string) => join(dir, fileNameFor(alias))
  const plural = { document: 'Content types', media: 'Media types', member: 'Member types' }[kind]
  const managed = () => existsSync(files.schemaDir)

  /**
   * The database already matches the files; record their hash so the next sync is
   * a no-op, then hand the files to wherever they durably live.
   */
  const settle = async () => {
    const state = await currentSchemaState(db)
    await updateSchemaStateHash(db, state.id, hashSchemaSet(loadSite(files).set))
    await files.onChanged?.()
  }

  const load = () => loadSite(files)
  const write = (edits: readonly DefinitionFileEdit[]) => {
    for (const edit of edits) {
      if (edit.next === null) rmSync(edit.file, { force: true })
      else {
        mkdirSync(dirname(edit.file), { recursive: true })
        writeFileSync(edit.file, edit.next)
      }
    }
  }

  return {
    refuseDataType: () => undefined,

    refuse(aggregate) {
      if (!managed()) return undefined
      if (files.writable) return codeLockedRefusal(files, kind, aggregate.alias)
      const shown = relative(process.cwd(), fileFor(aggregate.alias))
      return {
        ok: false,
        status: 409,
        reason: `${plural} are kept with this site's files, so they can't be changed here. To change this one, edit ${shown} in the site's code and deploy it.`,
      }
    },

    async bumpVersion(classification) {
      if (!managed() || !files.writable || classification === 'none') return
      const loaded = loadSite(files)
      const next = nextSchemaVersion(loaded.set.version, classification)
      if (next === loaded.set.version) return
      writeSetup(
        setupPaths('site', { schemaDir: files.schemaDir, siteDir: dirname(files.schemaDir) }),
        setupPlacesOf(loaded),
        {
          kind: 'site',
          settings: {
            version: next,
            ...(loaded.set.urls ? { urls: loaded.set.urls } : {}),
            ...(loaded.set.environments ? { environments: loaded.set.environments } : {}),
          },
        },
        () => writeSchemaVersion(next, loaded.set.urls, loaded.set.environments),
      )
      logger('schema').info('Schema version {from} → {to} ({classification})', {
        from: loaded.set.version,
        to: next,
        classification,
      })
    },

    async write(aggregate, previousAlias) {
      if (!managed() || !files.writable) return
      const set = await exportSchemaSet(db, loadSite(files).set.version)
      const list =
        kind === 'document'
          ? set.contentTypes
          : kind === 'media'
            ? (set.mediaTypes ?? [])
            : (set.memberTypes ?? [])
      const type = list.find((t) => t.key === aggregate.key)
      if (!type) return
      // Checked before the save, which `schemaProblems` refuses, so the file always
      // follows the database.
      const loaded = load()
      const change = { kind, model: type, previousAlias }
      // Story 498: a renamed type's template is renamed with it.
      if (kind === 'document' && previousAlias && files.componentsDir)
        write(templateRenameEdits(files.componentsDir, type, previousAlias, type.alias))
      // A definition in TypeScript is changed where it differs; a new type is one too
      // on a site that keeps them so, unless it names something still in TOML.
      const edits =
        definitionEdits(loaded, loaded.dirs, change) ??
        (writesDefinitions(loaded) &&
        !loaded.files.has(typeFileKey(kind, previousAlias ?? type.alias))
          ? [newDefinitionEdit(loaded, loaded.dirs, change)].flatMap((e) => (e ? [e] : []))
          : [])
      if (edits.length > 0 || definitionFileOf(loaded, kind, previousAlias ?? type.alias)) {
        write(edits)
        await settle()
        return
      }
      mkdirSync(dir, { recursive: true })
      if (previousAlias && previousAlias !== aggregate.alias)
        rmSync(fileFor(previousAlias), { force: true })
      writeFileSync(fileFor(aggregate.alias), writeContentType(type, kind))
      await settle()
    },

    async remove(alias) {
      if (!managed() || !files.writable) return
      rmSync(definitionFileOf(load(), kind, alias) ?? fileFor(alias), { force: true })
      await settle()
    },

    async writeDataType(model) {
      if (!managed() || !files.writable || !model.alias) return
      const set = await exportSchemaSet(db, loadSite(files).set.version)
      const dataType = set.dataTypes.find((d) => d.key === model.key)
      const loaded = load()
      const written = definitionFileOf(loaded, 'data', model.alias)
      // An unchanged built-in has no file; a changed one does.
      if (!dataType) {
        rmSync(written ?? join(files.schemaDir, 'data-types', fileNameFor(model.alias)), {
          force: true,
        })
        await settle()
        return
      }
      const change = { kind: 'data' as const, model: dataType }
      const edits =
        definitionEdits(loaded, loaded.dirs, change) ??
        (writesDefinitions(loaded) && !loaded.files.has(`data-type:${dataType.alias}`)
          ? [newDefinitionEdit(loaded, loaded.dirs, change)].flatMap((e) => (e ? [e] : []))
          : [])
      if (edits.length > 0 || written) {
        write(edits)
        await settle()
        return
      }
      mkdirSync(join(files.schemaDir, 'data-types'), { recursive: true })
      writeFileSync(
        join(files.schemaDir, 'data-types', fileNameFor(model.alias)),
        writeDataType(dataType),
      )
      await settle()
    },

    async removeDataType(alias) {
      if (!managed() || !files.writable) return
      rmSync(
        definitionFileOf(load(), 'data', alias) ??
          join(files.schemaDir, 'data-types', fileNameFor(alias)),
        { force: true },
      )
      await settle()
    },

    async writeLanguages() {
      if (!managed() || !files.writable) return
      const loaded = loadSite(files)
      const set = await exportSchemaSet(db, loaded.set.version)
      writeSetup(
        setupPaths('languages', { schemaDir: files.schemaDir, siteDir: dirname(files.schemaDir) }),
        setupPlacesOf(loaded),
        { kind: 'languages', languages: set.languages },
        () => writeLanguages(set.languages),
      )
      await settle()
    },

    async writeUrlOptions(urls) {
      if (!managed() || !files.writable) return
      const loaded = loadSite(files)
      const { version, environments } = loaded.set
      writeSetup(
        setupPaths('site', { schemaDir: files.schemaDir, siteDir: dirname(files.schemaDir) }),
        setupPlacesOf(loaded),
        { kind: 'site', settings: { version, urls, ...(environments ? { environments } : {}) } },
        () => writeSchemaVersion(version, urls, environments),
      )
      await settle()
    },

    async rewriteAll() {
      if (!managed() || !files.writable) return
      const loaded = loadSite(files)
      const set = await exportSchemaSet(db, loaded.set.version)
      const problems = validateSchemaSet(set, {
        componentAliases: files.componentAliases(),
        types: files.formTypes,
      })
      if (problems.length > 0) {
        const detail = problems.map((p) => `${p.file}: ${p.message}`).join('; ')
        logger('schema').error('Not rewriting the schema files: {detail}', { detail })
        return
      }
      // What is written in TypeScript is changed where it differs, and is not written as TOML.
      for (const change of definitionChanges(set)) {
        const edits = definitionEdits(load(), loaded.dirs, change)
        if (edits) write(edits)
      }
      const kept = (key: string) => !isDefinitionFile(loaded.files.get(key))
      writeSchemaFiles(files.schemaDir, {
        ...set,
        contentTypes: set.contentTypes.filter((t) => kept(t.alias)),
        mediaTypes: set.mediaTypes?.filter((t) => kept(typeFileKey('media', t.alias))),
        memberTypes: set.memberTypes?.filter((t) => kept(typeFileKey('member', t.alias))),
        dataTypes: set.dataTypes.filter((d) => kept(`data-type:${d.alias}`)),
      })
      await settle()
    },
  }
}

/** Where a workspace keeps its copy of `schema/` among its files (story 376). */
export const WORKSPACE_SCHEMA_PREFIX = 'schema/'

/** What is wrong with a workspace's definitions, as its own rows would write them. */
export async function workspaceSchemaProblems(
  db: Db,
  files: SchemaFiles,
  workspace: WorkspaceScope,
): Promise<string[]> {
  const set = await exportSchemaSet(db, '1.0.0', { workspace })
  return validateSchemaSet(set, {
    componentAliases: files.componentAliases(),
    types: files.formTypes,
  }).map((p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`)
}

/**
 * The writer for a workspace (story 376): a type or data type saved there is
 * written into the workspace's own copy of `schema/`, with the class of the
 * change. The version, languages and URL options are the site's and are left;
 * a site whose files are read-only refuses the save, as Shared's does.
 */
export function createWorkspaceSchemaFileWriter(
  db: Db,
  files: SchemaFiles,
  kind: SchemaTypeKind,
  workspace: WorkspaceScope,
): SchemaFileWriter {
  const shared = createSchemaFileWriter(db, files, kind)
  const store = new WorkspaceFileRepository(db)
  const pathFor = (dir: string, alias: string) =>
    `${WORKSPACE_SCHEMA_PREFIX}${dir}/${fileNameFor(alias)}`
  const typePath = (alias: string) => pathFor(TYPE_KIND_FILES[kind].dir, alias)
  let changeClass: ChangeClass = 'none'
  const exported = () => exportSchemaSet(db, '1.0.0', { workspace })
  const layout = {
    siteDir: dirname(files.schemaDir),
    schemaDir: files.schemaDir,
    componentsDir: componentsDirOf(files),
  }
  /**
   * Story 505: the workspace's definitions, laid out as the site has them, for `use` to
   * work out a change in TypeScript; what it returns is written into the workspace's files.
   */
  const inWorkspaceTree = async (
    use: (tree: DefinitionTree) => ReadonlyArray<{ file: string; next: string | null }> | undefined,
    changeClassOf: (next: string | null) => ChangeClass,
  ): Promise<boolean> => {
    const own = await store.files(workspace.id)
    const edits = withDefinitionTree(
      new Map(
        [...own].filter(
          ([key]) => key.startsWith(WORKSPACE_SCHEMA_PREFIX) || key.startsWith(COMPONENTS_PREFIX),
        ),
      ),
      layout,
      { formTypes: files.formTypes },
      (tree) =>
        use(tree)?.flatMap((edit) => {
          const key = tree.keyOf(edit.file)
          return key ? [{ key, next: edit.next }] : []
        }),
    )
    if (!edits) return false
    for (const edit of edits)
      await store.write(workspace.id, edit.key, edit.next, changeClassOf(edit.next))
    return true
  }
  /** A type's or data type's change in TypeScript: undefined where the workspace keeps it in TOML. */
  const typedEdits = (
    tree: DefinitionTree,
    change: DefinitionChange,
    fileKey: string,
  ): DefinitionFileEdit[] | undefined => {
    const { loaded } = tree
    const was = change.previousAlias ?? change.model.alias
    const typed = definitionFileOf(loaded, change.kind, was)
    if (!typed && (!writesDefinitions(loaded) || loaded.files.has(fileKey))) return undefined
    return (
      definitionEdits(loaded, loaded.dirs, change) ??
      [newDefinitionEdit(loaded, loaded.dirs, change)].flatMap((e) => (e ? [e] : []))
    )
  }
  return {
    refuse: (aggregate) => shared.refuse(aggregate),
    refuseDataType: () => undefined,
    async bumpVersion(classification) {
      changeClass = classification
    },
    async write(aggregate, previousAlias) {
      const set = await exported()
      const list =
        kind === 'document'
          ? set.contentTypes
          : kind === 'media'
            ? (set.mediaTypes ?? [])
            : (set.memberTypes ?? [])
      const type = list.find((t) => t.key === aggregate.key)
      if (!type) return
      const cls = changeClass
      const typed = await inWorkspaceTree(
        (tree) => {
          const edits = typedEdits(
            tree,
            { kind, model: type, previousAlias },
            typeFileKey(kind, previousAlias ?? type.alias),
          )
          // Story 498: a renamed type's template is renamed with it, in the workspace's copy.
          return edits && kind === 'document' && previousAlias
            ? [
                ...templateRenameEdits(tree.dirs.componentsDir, type, previousAlias, type.alias),
                ...edits,
              ]
            : edits
        },
        () => cls,
      )
      if (typed) {
        changeClass = 'none'
        return
      }
      if (previousAlias && previousAlias !== aggregate.alias)
        await store.write(workspace.id, typePath(previousAlias), null, changeClass)
      await store.write(
        workspace.id,
        typePath(aggregate.alias),
        writeContentType(type, kind),
        changeClass,
      )
      changeClass = 'none'
    },
    async remove(alias) {
      const typed = await inWorkspaceTree(
        (tree) => {
          const file = definitionFileOf(tree.loaded, kind, alias)
          return file ? [{ file, next: null }] : undefined
        },
        () => 'breaking',
      )
      if (!typed) await store.write(workspace.id, typePath(alias), null, 'breaking')
    },
    async writeDataType(model) {
      if (!model.alias) return
      const dataType = (await exported()).dataTypes.find((d) => d.key === model.key)
      const alias = model.alias
      const typed = await inWorkspaceTree(
        (tree) => {
          const file = definitionFileOf(tree.loaded, 'data', alias)
          if (!dataType) return file ? [{ file, next: null }] : undefined
          return typedEdits(tree, { kind: 'data', model: dataType }, `data-type:${alias}`)
        },
        () => 'additive',
      )
      if (typed) return
      await store.write(
        workspace.id,
        pathFor('data-types', model.alias),
        dataType ? writeDataType(dataType) : null,
        'additive',
      )
    },
    async removeDataType(alias) {
      const typed = await inWorkspaceTree(
        (tree) => {
          const file = definitionFileOf(tree.loaded, 'data', alias)
          return file ? [{ file, next: null }] : undefined
        },
        () => 'breaking',
      )
      if (!typed) await store.write(workspace.id, pathFor('data-types', alias), null, 'breaking')
    },
    async writeLanguages() {},
    async writeUrlOptions() {},
    async rewriteAll() {},
  }
}

/** Where the backoffice writes schema files, and whether it may. */
export function schemaFiles(config: CromboloConfig): SchemaFiles {
  const store = config.schemaStore
  return {
    schemaDir: config.schemaDir,
    componentsDir: config.componentsDir,
    writable: config.schemaWritable,
    componentAliases: () => componentAliasesIn(config.componentsDir),
    formTypes: formTypesFor(config),
    codeLocked: contentFilesLocked(config),
    // Only when a store is configured: a schema directory in a repository is
    // already where the files durably live.
    onChanged: store
      ? async () => {
          const report = await publishSchema(store, config.schemaDir)
          if (report.written.length > 0 || report.removed.length > 0) {
            logger('schema').info(
              'Published schema to {store}: {written} written, {removed} removed',
              {
                store: store.description,
                written: report.written.length,
                removed: report.removed.length,
              },
            )
          }
        }
      : undefined,
  }
}
