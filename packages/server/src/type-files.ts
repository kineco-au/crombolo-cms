/**
 * A type's two files as the type's editor opens them (story 501): its template,
 * and the file it is defined in. Read and saved by the type's
 * key. A template is written where the components are, so a workspace keeps its
 * own; a definition is Main's, and the database follows what is saved.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, sep } from 'node:path'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  DocumentRepository,
  NodeRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import {
  isDefinitionFile,
  kindByUse,
  type LoadedSchema,
  loadSchemaDirectory,
  type SchemaProblem,
  type TypeKind,
  typeFileKey,
  typeKindOf,
} from '@crombolo/schema'
import { recordEdit } from './adapters/change-recording.ts'
import type { TypeTemplateFiles } from './adapters/type-templates.ts'
import { compileFailure } from './adapters/workspace-file-port.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import { sensitiveFieldsAsked } from './sensitive-in-files.ts'
import { type DefinitionDirs, inCopy, NotTaken } from './synced-save.ts'

export interface TypeFilesOptions {
  db: Db
  schemaDir: string
  componentsDir: string
  templates: TypeTemplateFiles
  /** Who may change what, worked out by the route from the site and the person. */
  may: { template: boolean; type: boolean; source: boolean }
  /** Why its type cannot be changed here (story 747); null where it can. */
  readOnlyBecause?: 'locked' | 'site' | 'code' | null
  /** In a workspace a file's source is read-only; its type is changed in Design (story 505). */
  inWorkspace: boolean
  /** The workspace whose types these are, with the folders above its own copy of the files. */
  workspace?: WorkspaceScope | undefined
  /** Story 906: whether Main takes changes only from a workspace, so a source is read-only here too. */
  workspaceOnly?: boolean
  /** Changes the files in a copy, which the database takes or refuses; `kept` runs as it does. */
  apply: (change: {
    edit(copy: DefinitionDirs): Promise<void>
    kept(tx: Db): Promise<unknown>
  }) => Promise<{ applied: boolean; reason?: string; problems: SchemaProblem[] }>
  by?: string
}

/** A refusal, with the line it is about when there is one. */
export interface FileRefusal {
  ok: false
  status: 400 | 403 | 404 | 409
  message: string
  line?: number
}

export type FileAnswer<T> = ({ ok: true } & T) | FileRefusal

const refused = (status: FileRefusal['status'], message: string, line?: number): FileRefusal => ({
  ok: false,
  status,
  message,
  ...(line ? { line } : {}),
})

const posix = (path: string) => path.split(sep).join('/')

function loaded(options: DefinitionDirs): LoadedSchema {
  return loadSchemaDirectory(options.schemaDir, { componentsDir: options.componentsDir })
}

/** The other definitions with a Source tab (story 501): media, member and data types. */
export const SOURCE_KINDS = ['media', 'member', 'data'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/** A definition by its key: its alias, its name, and the key the schema files it under. */
async function definedAs(
  options: TypeFilesOptions,
  of: SourceKind | 'document',
  key: string,
): Promise<{ alias: string; name: string; fileKey: string } | undefined> {
  const { db, workspace } = options
  if (of === 'data') {
    const dataType = await new DataTypeRepository(db, { workspace }).byKey(key)
    return dataType?.alias
      ? { alias: dataType.alias, name: dataType.name, fileKey: `data-type:${dataType.alias}` }
      : undefined
  }
  const type =
    of === 'document'
      ? await typeOf(options, key)
      : await new ContentTypeRepository(db, { kind: of, workspace }).byKey(key)
  return type
    ? { alias: type.alias, name: type.name, fileKey: typeFileKey(of, type.alias) }
    : undefined
}

/** Whether a definition's file may be written here; a member type's is Main's whatever Main asks. */
const sourceEditable = (options: TypeFilesOptions, file?: string, of?: SourceKind): boolean =>
  options.may.source &&
  !options.inWorkspace &&
  (options.workspaceOnly !== true || of === 'member') &&
  Boolean(file)

function sourceOf(options: TypeFilesOptions, file: string | undefined) {
  return file && existsSync(file)
    ? {
        source: {
          path: shownPath(options, file),
          language: 'typescript' as const,
          content: readFileSync(file, 'utf8'),
        },
      }
    : {}
}

/** A media, member or data type's file, for its Source tab. */
export async function readSource(
  options: TypeFilesOptions,
  of: SourceKind,
  key: string,
): Promise<
  FileAnswer<{
    alias: string
    name: string
    source?: TypeFilesRead['source']
    editable: { template: false; type: boolean; source: boolean }
  }>
> {
  const defined = await definedAs(options, of, key)
  if (!defined) return refused(404, 'There is no such type.')
  const file = existsSync(options.schemaDir)
    ? loaded(options).files.get(defined.fileKey)
    : undefined
  return {
    ok: true,
    alias: defined.alias,
    name: defined.name,
    ...sourceOf(options, file),
    editable: {
      template: false,
      type: options.may.type,
      source: sourceEditable(options, file, of),
    },
  }
}

/** Where a type is defined, as the site's files show it: `components/…` or `schema/…`. */
function shownPath(options: TypeFilesOptions, file: string): string {
  return file.startsWith(options.componentsDir)
    ? `components/${posix(relative(options.componentsDir, file))}`
    : `schema/${posix(relative(options.schemaDir, file))}`
}

async function typeOf(options: TypeFilesOptions, key: string) {
  return new ContentTypeRepository(options.db, { workspace: options.workspace }).byKey(key)
}

/** The kind a type is listed under: its definition's call's, else its use's. */
function kindOf(
  site: LoadedSchema,
  alias: string,
  all: { alias: string; isElement: boolean; compositions: string[] }[],
  hasTemplate: boolean,
): TypeKind {
  const file = site.files.get(alias)
  const defined = file && isDefinitionFile(file) ? site.definitions.get(file) : undefined
  const listed = defined ? typeKindOf(defined.kind) : undefined
  if (listed) return listed
  const type = all.find((candidate) => candidate.alias === alias)
  const composed = new Set(all.flatMap((candidate) => candidate.compositions))
  return kindByUse(type ?? { alias, isElement: false }, composed, () => hasTemplate)
}

export interface TypeFilesRead {
  alias: string
  name: string
  kind: TypeKind
  /** Its template's text, or null where it has none yet; absent for a composition or a form's type. */
  template?: string | null
  /** Where its template is, or goes: `components/…`; absent for a composition or a form's type. */
  templatePath?: string
  source?: { path: string; language: 'typescript'; content: string }
  /** Its properties, its compositions' included, each with the name of its data type. */
  properties: TypeProperty[]
  /** A page type's pages, the most recently edited first; absent for any other kind. */
  pages?: Array<{ key: string; name: string }>
  editable: { template: boolean; type: boolean; source: boolean }
  readOnlyBecause: 'locked' | 'site' | 'code' | null
}

export interface TypeProperty {
  alias: string
  name: string
  kind: string
}

/** How many of a page type's pages the editor offers to preview. */
const RECENT_PAGES = 5

async function propertiesOf(
  { db, workspace }: TypeFilesOptions,
  type: {
    properties: { alias: string; name: string; dataTypeKey: string }[]
    compositions: { contentTypeKey: string }[]
  },
): Promise<TypeProperty[]> {
  const types = new ContentTypeRepository(db, { workspace })
  const seen = new Set<string>()
  const found: { alias: string; name: string; dataTypeKey: string }[] = []
  const visit = async (from: typeof type) => {
    for (const property of from.properties)
      if (!seen.has(property.alias)) {
        seen.add(property.alias)
        found.push(property)
      }
    for (const composition of from.compositions) {
      const composed = await types.byKey(composition.contentTypeKey)
      if (composed) await visit(composed)
    }
  }
  await visit(type)
  const used = [...new Set(found.map((p) => p.dataTypeKey))]
  const dataTypes = new Map(
    (await new DataTypeRepository(db, { workspace }).byKeys(used)).map((dataType) => [
      dataType.key,
      dataType.name,
    ]),
  )
  return found.map((property) => ({
    alias: property.alias,
    name: property.name,
    kind: dataTypes.get(property.dataTypeKey) ?? '',
  }))
}

/** A page type's most recently edited pages, by its Main node. */
async function recentPages(db: Db, key: string) {
  const node = await new NodeRepository(db).byKey(key)
  return node ? new DocumentRepository(db).recentDocumentsOfType(node.id, RECENT_PAGES) : []
}

export async function readTypeFiles(
  options: TypeFilesOptions,
  key: string,
): Promise<FileAnswer<TypeFilesRead>> {
  const type = await typeOf(options, key)
  if (!type) return refused(404, 'There is no such type.')
  const site = existsSync(options.schemaDir) ? loaded(options) : undefined
  const all = (site?.set.contentTypes ?? []).map((t) => ({
    alias: t.alias,
    isElement: t.isElement,
    compositions: t.compositions,
  }))
  const written = await options.templates.read(type)
  const kind = site
    ? kindOf(site, type.alias, all, written !== undefined)
    : type.isElement
      ? 'blocks'
      : 'pages'
  const file = site?.files.get(type.alias)
  const drawn = kind === 'pages' || kind === 'blocks'
  const template = drawn ? (written ?? null) : undefined
  return {
    ok: true,
    alias: type.alias,
    name: type.name,
    kind,
    ...(template === undefined
      ? {}
      : { template, templatePath: `components${options.templates.pathOf(type)}` }),
    ...sourceOf(options, file),
    properties: await propertiesOf(options, type),
    ...(kind === 'pages' ? { pages: await recentPages(options.db, key) } : {}),
    editable: {
      template: options.may.template && drawn,
      type: options.may.type,
      source: sourceEditable(options, file),
    },
    readOnlyBecause: options.readOnlyBecause ?? null,
  }
}

/** A new template, as `crombolo components new` writes it. */
export async function newTypeTemplate(
  options: TypeFilesOptions,
  key: string,
): Promise<FileAnswer<{ content: string }>> {
  if (!options.may.template) return refused(403, 'Templates cannot be changed here.')
  const type = await typeOf(options, key)
  if (!type) return refused(404, 'There is no such type.')
  if ((await options.templates.read(type)) !== undefined)
    return refused(409, 'This type has a template already.')
  const content = options.templates.scaffold(type)
  const written = await options.templates.write(type, content, options.by)
  return written.ok
    ? { ok: true, content }
    : refused(400, written.detail ?? 'The template could not be written.')
}

/** Saves a template; one that does not compile is refused with its line. `check` writes nothing. */
export async function saveTypeTemplate(
  options: TypeFilesOptions,
  key: string,
  content: unknown,
  check = false,
): Promise<FileAnswer<object>> {
  if (typeof content !== 'string') return refused(400, 'Send the template as text.')
  const failure = compileFailure(content)
  if (failure) return refused(400, failure.message, failure.line)
  if (check) return { ok: true }
  if (!options.may.template) return refused(403, 'Templates cannot be changed here.')
  const type = await typeOf(options, key)
  if (!type) return refused(404, 'There is no such type.')
  const written = await options.templates.write(type, content, options.by)
  return written.ok
    ? { ok: true }
    : refused(400, written.detail ?? 'The template could not be written.', undefined)
}

/**
 * Saves the file a type is defined in. It must still read, still define this type,
 * and the database must take it; otherwise nothing is changed and the
 * save is refused, with the line where there is one.
 */
export async function saveTypeSource(
  options: TypeFilesOptions,
  key: string,
  content: unknown,
  of: SourceKind | 'document' = 'document',
): Promise<FileAnswer<object>> {
  if (typeof content !== 'string') return refused(400, 'Send the file as text.')
  if (!options.may.source || options.inWorkspace)
    return refused(403, 'This type cannot be changed here.')
  const type = await definedAs(options, of, key)
  if (!type) return refused(404, 'There is no such type.')
  const file = loaded(options).files.get(type.fileKey)
  if (!file || !existsSync(file)) return refused(404, 'This type is not kept in a file.')
  if (readFileSync(file, 'utf8') === content) return { ok: true }
  const shown = shownPath(options, file)
  const said = (p: SchemaProblem) => `${p.file}|${p.path}|${p.message}`
  let before = ''
  const edit = async (copy: DefinitionDirs) => {
    const at = inCopy(options, copy, file)
    if (!existsSync(at)) throw new NotTaken(refused(404, 'This type is not kept in a file.'))
    before = readFileSync(at, 'utf8')
    const already = new Set(loaded(copy).problems.map(said))
    const writes = [{ path: shown, before, after: content }]
    await sensitiveFieldsAsked(
      options.db,
      { siteDir: dirname(options.schemaDir), ...options },
      writes,
    )
    await filesInTheWay(options.db, writes)
    writeFileSync(at, content)
    const after = loaded(copy)
    const fresh = after.problems.filter((p) => !already.has(said(p)))
    const problem =
      fresh.find((p) => p.file === shown || shown.startsWith(`${p.file}.`)) ?? fresh[0]
    if (problem) throw new NotTaken(refused(400, problem.message, problem.line))
    if (after.files.get(type.fileKey) !== at)
      throw new NotTaken(
        refused(400, `This file no longer defines "${type.alias}": an alias is changed in Design.`),
      )
  }
  try {
    const applied = await options.apply({
      edit,
      kept: (tx) => recordEdit(tx, options.by, shown, before, content),
    })
    if (applied.applied) return { ok: true }
    const first = applied.problems[0]
    return refused(
      409,
      first?.message ?? applied.reason ?? 'The site did not take this change.',
      first?.line,
    )
  } catch (error) {
    if (error instanceof NotTaken) return error.refusal as FileRefusal
    throw error
  }
}
