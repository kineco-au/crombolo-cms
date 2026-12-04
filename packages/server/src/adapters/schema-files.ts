/**
 * The backoffice writes schema files. A document-type save lands in the
 * database as before and, when the directory is writable, in
 * `schema/content-types/<alias>.toml` — the file the next boot will sync.
 * docs/schema-as-code.md, "The backoffice writes files".
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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
  exportSchemaSet,
  fileNameFor,
  hashSchemaSet,
  isDefinitionFile,
  loadSchemaDirectory,
  nextSchemaVersion,
  type SchemaTypeKind,
  type SchemaUrls,
  TYPE_KIND_FILES,
  typeFileKey,
  validateSchemaSet,
  writeContentType,
  writeDataType,
  writeLanguages,
  writeSchemaFiles,
  writeSchemaVersion,
} from '@crombolo/schema'
import type { CromboloConfig } from '../config.ts'
import { formTypesFor } from '../form-types.ts'
import { logger } from '../logging.ts'
import { componentAliasesIn } from '../schema.ts'
import { publishSchema } from '../schema-store.ts'

export interface SchemaFiles {
  schemaDir: string
  writable: boolean
  componentAliases(): ReadonlySet<string>
  /** The form types the site's wired bundles add. */
  formTypes?: FormTypes
  /**
   * Called after any write, so a shared schema store outlives this container.
   * Absent when the schema is a directory on disk, which needs no publishing.
   */
  onChanged?(): Promise<void>
}

export interface SchemaFileWriter {
  /** A read-only directory refuses the save before the database changes. */
  refuse(aggregate: { alias: string }): PortFailure | undefined
  /** A data type written in TypeScript is not changed here until its file can be written (497). */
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
  const set = await exportSchemaSet(
    db,
    loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set.version,
  )
  return validateSchemaSet(set, {
    componentAliases: files.componentAliases(),
    types: files.formTypes,
  }).map((p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`)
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
    await updateSchemaStateHash(
      db,
      state.id,
      hashSchemaSet(loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set),
    )
    await files.onChanged?.()
  }

  /** Nothing writes a definition in TypeScript yet (story 497), so a save of one is refused. */
  const inCode = (key: string): PortFailure | undefined => {
    if (!managed()) return undefined
    const file = loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).files.get(key)
    if (!isDefinitionFile(file)) return undefined
    return {
      ok: false,
      status: 409,
      reason: `This is kept in ${relative(process.cwd(), file as string)} and can't be changed here yet. Edit that file instead.`,
    }
  }

  return {
    refuseDataType: (alias) => inCode(`data-type:${alias}`),

    refuse(aggregate) {
      const written = inCode(typeFileKey(kind, aggregate.alias))
      if (written) return written
      if (!managed() || files.writable) return undefined
      const shown = relative(process.cwd(), fileFor(aggregate.alias))
      return {
        ok: false,
        status: 409,
        reason: `${plural} are kept with this site's files, so they can't be changed here. To change this one, edit ${shown} in the site's code and deploy it.`,
      }
    },

    async bumpVersion(classification) {
      if (!managed() || !files.writable || classification === 'none') return
      const loaded = loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes })
      const next = nextSchemaVersion(loaded.set.version, classification)
      if (next === loaded.set.version) return
      writeFileSync(join(files.schemaDir, 'schema.toml'), writeSchemaVersion(next, loaded.set.urls))
      logger('schema').info('Schema version {from} → {to} ({classification})', {
        from: loaded.set.version,
        to: next,
        classification,
      })
    },

    async write(aggregate, previousAlias) {
      if (!managed() || !files.writable) return
      const set = await exportSchemaSet(
        db,
        loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set.version,
      )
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
      mkdirSync(dir, { recursive: true })
      if (previousAlias && previousAlias !== aggregate.alias)
        rmSync(fileFor(previousAlias), { force: true })
      writeFileSync(fileFor(aggregate.alias), writeContentType(type, kind))
      await settle()
    },

    async remove(alias) {
      if (!managed() || !files.writable) return
      rmSync(fileFor(alias), { force: true })
      await settle()
    },

    async writeDataType(model) {
      if (!managed() || !files.writable || !model.alias) return
      const set = await exportSchemaSet(
        db,
        loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set.version,
      )
      const dataType = set.dataTypes.find((d) => d.key === model.key)
      // An unchanged built-in has no file; a changed one does.
      if (!dataType) {
        rmSync(join(files.schemaDir, 'data-types', fileNameFor(model.alias)), { force: true })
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
      rmSync(join(files.schemaDir, 'data-types', fileNameFor(alias)), { force: true })
      await settle()
    },

    async writeLanguages() {
      if (!managed() || !files.writable) return
      const set = await exportSchemaSet(
        db,
        loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set.version,
      )
      writeFileSync(join(files.schemaDir, 'languages.toml'), writeLanguages(set.languages))
      await settle()
    },

    async writeUrlOptions(urls) {
      if (!managed() || !files.writable) return
      const { version } = loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes }).set
      writeFileSync(join(files.schemaDir, 'schema.toml'), writeSchemaVersion(version, urls))
      await settle()
    },

    async rewriteAll() {
      if (!managed() || !files.writable) return
      const loaded = loadSchemaDirectory(files.schemaDir, { formTypes: files.formTypes })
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
      // What is written in TypeScript stays as it is: nothing writes those files yet (497).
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
  return {
    refuse: (aggregate) => shared.refuse(aggregate),
    refuseDataType: (alias) => shared.refuseDataType(alias),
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
      await store.write(workspace.id, typePath(alias), null, 'breaking')
    },
    async writeDataType(model) {
      if (!model.alias) return
      const dataType = (await exported()).dataTypes.find((d) => d.key === model.key)
      await store.write(
        workspace.id,
        pathFor('data-types', model.alias),
        dataType ? writeDataType(dataType) : null,
        'additive',
      )
    },
    async removeDataType(alias) {
      await store.write(workspace.id, pathFor('data-types', alias), null, 'breaking')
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
    writable: config.schemaWritable,
    componentAliases: () => componentAliasesIn(config.componentsDir),
    formTypes: formTypesFor(config),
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
