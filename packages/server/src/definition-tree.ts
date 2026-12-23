/**
 * A site's definitions as files by key (story 505): `schema/…`, and the definitions under
 * `components/` (stories 520, 527): types, forms and workflows. A check, a merge or a
 * workspace lays them out in a folder of their own, the two folders placed as the
 * site has them so that each file's imports find what they name.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { FormTypes } from '@crombolo/core'
import { type Db, isPlainKey, WorkspaceFileRepository } from '@crombolo/data'
import {
  builtInDefinitions,
  COMPONENT_DEFINITION_DIRS,
  DEFINITION_DIRS,
  DEFINITION_EXTENSION,
  type DefinedKind,
  type DefinitionFile,
  type DefinitionSaid,
  DefinitionSyntaxError,
  DefinitionWriteError,
  definitionModel,
  definitionPlaces,
  FORM_EXTENSION,
  FORMS_DIR,
  isSetupFile,
  type LoadedSchema,
  loadSchemaDirectory,
  MEMBER_TYPES_DIR,
  parseDefinition,
  parseDefinitionModule,
  patchDefinition,
  readDefinition,
  type SchemaContentType,
  type SchemaSet,
  type SchemaTypeKind,
  typeFileKey,
  WORKFLOWS_DIR,
} from '@crombolo/schema'
import { mergeTypeModels, type TypeFileMerge } from './type-file-merge.ts'

export const SCHEMA_PREFIX = 'schema/'
export const COMPONENTS_PREFIX = 'components/'

/** Where a site keeps its schema and components, and the folder both are under. */
export interface DefinitionLayout {
  siteDir: string
  schemaDir: string
  componentsDir: string
}

const posix = (path: string) => path.split(sep).join('/')

/** The kinds a type's file under `components/` may hold, by its key; undefined for any other. */
export function componentDefinitionKind(key: string): readonly DefinedKind[] | undefined {
  if (!key.startsWith(COMPONENTS_PREFIX) || !key.endsWith(DEFINITION_EXTENSION)) return undefined
  const [folder] = key.slice(COMPONENTS_PREFIX.length).split('/')
  return COMPONENT_DEFINITION_DIRS[folder ?? '']
}

/** Whether a key names a form's or a workflow's file under `components/` (story 527). */
export function isComponentSetupKey(key: string): boolean {
  if (!key.startsWith(COMPONENTS_PREFIX)) return false
  const [folder, ...rest] = key.slice(COMPONENTS_PREFIX.length).split('/')
  if (rest.length === 0) return false
  if (folder === FORMS_DIR) return key.endsWith(FORM_EXTENSION)
  return folder === WORKFLOWS_DIR && isSetupFile(rest.at(-1) as string)
}

/** Whether a key names a definition: anything under `schema/`, or one under `components/`. */
export const isDefinitionKey = (key: string): boolean =>
  key.startsWith(SCHEMA_PREFIX) ||
  componentDefinitionKind(key) !== undefined ||
  isComponentSetupKey(key)

/** Why a definition does not read, or undefined. */
export function unreadable(key: string, text: string): string | undefined {
  const name = key.split('/').at(-1) ?? ''
  try {
    if (name.endsWith(DEFINITION_EXTENSION)) parseDefinition(text)
    else if ((key.startsWith(SCHEMA_PREFIX) && isSetupFile(name)) || isComponentSetupKey(key))
      parseDefinitionModule(text)
    return undefined
  } catch (error) {
    if (error instanceof DefinitionSyntaxError) return `line ${error.line}: ${error.message}`
    throw error
  }
}

/** Where a folder of the site is within it, or `fallback` when it is somewhere else. */
const within = (layout: DefinitionLayout, dir: string, fallback: string) => {
  const rel = relative(layout.siteDir, dir)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : fallback
}

/** The type files of a site's components, by key, read from disk. */
export function componentDefinitionFiles(componentsDir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (statSync(path).isFile()) {
        const key = `${COMPONENTS_PREFIX}${posix(relative(componentsDir, path))}`
        if (isDefinitionKey(key)) out.set(key, readFileSync(path, 'utf8'))
      }
    }
  }
  for (const dir of DEFINITION_DIRS) walk(join(componentsDir, dir))
  return out
}

/** Definitions laid out in a folder of their own, loaded; `close` removes the folder. */
export interface DefinitionTree {
  loaded: LoadedSchema
  /** The folder the tree is in. */
  root: string
  dirs: { schemaDir: string; componentsDir: string }
  /** A file's key, `schema/…` or `components/…`, from its path in the tree. */
  keyOf(file: string): string | undefined
  /** A key's path in the tree. */
  fileOf(key: string): string
  /** Each file now in the tree, by key, as written by whatever ran against it. */
  files(): Map<string, string>
  close(): void
}

/**
 * Lays `files` (by key; others are ignored) out as the site has its folders, and
 * loads them. `formTypes` are the form field types the site's bundles add.
 */
export function openDefinitionTree(
  files: ReadonlyMap<string, string>,
  layout: DefinitionLayout,
  options: { formTypes?: FormTypes } = {},
): DefinitionTree {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-definitions-'))
  const schemaDir = join(root, within(layout, layout.schemaDir, 'schema'))
  const componentsDir = join(root, within(layout, layout.componentsDir, 'components'))
  const fileOf = (key: string) =>
    key.startsWith(SCHEMA_PREFIX)
      ? join(schemaDir, ...key.slice(SCHEMA_PREFIX.length).split('/'))
      : join(componentsDir, ...key.slice(COMPONENTS_PREFIX.length).split('/'))
  const keyOf = (file: string) => {
    for (const [dir, prefix] of [
      [schemaDir, SCHEMA_PREFIX],
      [componentsDir, COMPONENTS_PREFIX],
    ] as const) {
      const rel = relative(dir, file)
      if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return `${prefix}${posix(rel)}`
    }
    return undefined
  }
  try {
    mkdirSync(schemaDir, { recursive: true })
    mkdirSync(componentsDir, { recursive: true })
    for (const [key, text] of files) {
      if (!key.startsWith(SCHEMA_PREFIX) && !key.startsWith(COMPONENTS_PREFIX)) continue
      // Story 654: a key that names no one place inside the tree is never written.
      if (!isPlainKey(key)) continue
      const file = fileOf(key)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
    const loaded = loadSchemaDirectory(schemaDir, { formTypes: options.formTypes, componentsDir })
    const written = () => {
      const out = new Map<string, string>()
      const walk = (at: string) => {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
          const path = join(at, entry.name)
          if (entry.isDirectory()) walk(path)
          else {
            const key = keyOf(path)
            if (key) out.set(key, readFileSync(path, 'utf8'))
          }
        }
      }
      walk(schemaDir)
      walk(componentsDir)
      return out
    }
    return {
      loaded,
      root,
      dirs: { schemaDir, componentsDir },
      keyOf,
      fileOf,
      files: written,
      close: () => rmSync(root, { recursive: true, force: true }),
    }
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}

/** Runs `use` against a tree of `files`, removing it after. */
export function withDefinitionTree<T>(
  files: ReadonlyMap<string, string>,
  layout: DefinitionLayout,
  options: { formTypes?: FormTypes },
  use: (tree: DefinitionTree) => T,
): T {
  const tree = openDefinitionTree(files, layout, options)
  try {
    return use(tree)
  } finally {
    tree.close()
  }
}

/** One reason a set of definitions does not hold together: the file, the path in it, and what is wrong. */
export interface DefinitionProblem {
  file: string
  path: string
  message: string
}

/** A workspace's definitions the sync refuses, with each problem it found (story 550). */
export class DefinitionsRefused extends Error {
  constructor(
    readonly problems: readonly DefinitionProblem[],
    /** Story 677: a type the definitions remove that items still use, by name. */
    readonly inUse?: { alias: string; name: string; items: string[] },
  ) {
    super(
      `The workspace's definitions cannot be used: ${problems
        .map((p) => `${p.file ? `${p.file}: ` : ''}${p.path ? `${p.path}: ` : ''}${p.message}`)
        .join('; ')}`,
    )
    this.name = 'DefinitionsRefused'
  }
}

/** Problems of a loaded tree, each said with the site's own paths rather than the tree's. */
export function shownProblems(tree: DefinitionTree, lines: readonly string[]): string[] {
  return lines.map((line) => line.replaceAll(`${tree.root}${sep}`, '').replaceAll(tree.root, ''))
}

/** Story 540: a member type's file, in `schema/member-types/`. */
export const isMemberTypeKey = (key: string): boolean =>
  key.startsWith(`${SCHEMA_PREFIX}${MEMBER_TYPES_DIR}/`) && key.endsWith(DEFINITION_EXTENSION)

/** Story 674: anything in `components/workflows/`: workflows are set in Main, never a workspace. */
export const isWorkflowKey = (key: string): boolean =>
  key.startsWith(`${COMPONENTS_PREFIX}${WORKFLOWS_DIR}/`)

/** What no workspace holds or changes: member types (story 540) and workflows (story 674). */
export const isMainOnlyKey = (key: string): boolean => isMemberTypeKey(key) || isWorkflowKey(key)

/**
 * A workspace's definitions with Main's member types (story 540) and, given `componentsDir`,
 * its workflows (story 674), read from the site's files now, in place of any copy of its own:
 * neither is a workspace's to hold or change.
 */
export function withMainOnly(
  files: ReadonlyMap<string, string>,
  schemaDir: string,
  componentsDir?: string,
): Map<string, string> {
  const out = new Map(
    [...files].filter(([key]) => !isMemberTypeKey(key) && !(componentsDir && isWorkflowKey(key))),
  )
  const walk = (at: string, root: string, prefix: string, keep: (name: string) => boolean) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path, root, prefix, keep)
      else if (keep(entry.name))
        out.set(`${prefix}${posix(relative(root, path))}`, readFileSync(path, 'utf8'))
    }
  }
  walk(join(schemaDir, MEMBER_TYPES_DIR), schemaDir, SCHEMA_PREFIX, (name) =>
    name.endsWith(DEFINITION_EXTENSION),
  )
  if (componentsDir)
    walk(join(componentsDir, WORKFLOWS_DIR), componentsDir, COMPONENTS_PREFIX, isSetupFile)
  return out
}

/** Story 743: the definitions a workspace has, read from its own copy of them. */
export async function workspaceDefinitions(
  db: Db,
  workspace: { id: number },
  layout: DefinitionLayout,
  formTypes?: FormTypes,
): Promise<SchemaSet> {
  const held = [...(await new WorkspaceFileRepository(db).files(workspace.id))]
  const own = new Map(held.filter(([key]) => isDefinitionKey(key)))
  return withDefinitionTree(
    withMainOnly(own, layout.schemaDir, layout.componentsDir),
    layout,
    { formTypes },
    (tree) => tree.loaded.set,
  )
}

/** The kind a key's `.type.ts` file holds, or may; undefined for any other file. */
export function definedKindOfKey(key: string): DefinedKind | readonly DefinedKind[] | undefined {
  if (!key.endsWith(DEFINITION_EXTENSION)) return undefined
  if (isMemberTypeKey(key)) return 'member'
  const kinds = componentDefinitionKind(key)
  return kinds?.length === 1 ? kinds[0] : kinds
}

/** What a definition says, by its key, as the tree read it: how a change to it is described. Undefined where unread. */
export function saidOf(tree: DefinitionTree, key: string): DefinitionSaid | undefined {
  if (!isDefinitionKey(key)) return undefined
  const rel = key.startsWith(SCHEMA_PREFIX) ? key.slice(SCHEMA_PREFIX.length) : ''
  const { set, files } = tree.loaded
  if (rel === 'schema.ts')
    return {
      what: 'settings',
      value: { version: set.version, urls: set.urls, environments: set.environments },
    }
  if (rel === 'languages.ts') return { what: 'languages', value: set.languages }
  const file = tree.fileOf(key)
  const said = [...files].find(([, f]) => f === file)?.[0]
  if (!said) return undefined
  const kinds: Array<[SchemaTypeKind, readonly SchemaContentType[]]> = [
    ['document', set.contentTypes],
    ['media', set.mediaTypes ?? []],
    ['member', set.memberTypes ?? []],
  ]
  for (const [kind, list] of kinds) {
    const type = list.find((t) => typeFileKey(kind, t.alias) === said)
    if (type) return { what: 'type', value: type }
  }
  const [what, alias] = [said.slice(0, said.indexOf(':')), said.slice(said.indexOf(':') + 1)]
  if (what === 'data-type') {
    const value = set.dataTypes.find((x) => x.alias === alias)
    return value && { what: 'data-type', value }
  }
  if (what === 'form') {
    const value = set.forms?.find((x) => x.alias === alias)
    return value && { what: 'form', value }
  }
  if (what === 'workflow') {
    const value = set.workflows?.find((x) => x.alias === alias)
    return value && { what: 'workflow', value }
  }
  if (what === 'user-group') {
    const value = set.userGroups?.find((x) => x.alias === alias)
    return value && { what: 'settings', value }
  }
  return undefined
}

/** A type's file in TypeScript read as the tree's other definitions resolve it. */
function readType(
  tree: DefinitionTree,
  key: string,
  text: string,
): { def: DefinitionFile; model: SchemaContentType } | undefined {
  const kind = definedKindOfKey(key)
  if (!kind || kind === 'data') return undefined
  const file = tree.fileOf(key)
  const folder = key.startsWith(COMPONENTS_PREFIX) ? key.split('/').slice(2, -1).join('/') : ''
  const read = readDefinition(file, key, text, kind, folder ? { folder } : {})
  if (!read.definition) return undefined
  const built = definitionModel(read.definition, {
    byFile: tree.loaded.definitions,
    unread: new Set(),
    builtIns: builtInDefinitions(),
  })
  return built.value ? { def: read.definition, model: built.value as SchemaContentType } : undefined
}

/**
 * A type written in TypeScript merged as a type (story 505): the three sides read
 * against `tree`, Main's definitions now, merged as a type's model is (story 474), and
 * the result written into Main's file in place, so its comments stay. Undefined
 * where a side does not read here, which is left to the line merge.
 */
export function mergeTypeDefinition(
  tree: DefinitionTree,
  key: string,
  base: string | null,
  mine: string,
  theirs: string,
  options: { otherType: boolean },
): TypeFileMerge | undefined {
  const b = base === null ? undefined : readType(tree, key, base)
  const m = readType(tree, key, mine)
  const t = readType(tree, key, theirs)
  if (!m || !t || (base !== null && !b)) return undefined
  const merged = mergeTypeModels(b?.model, m.model, t.model, options)
  if (!('model' in merged)) return merged
  try {
    const text = patchDefinition(t.def, merged.model, definitionPlaces(tree.loaded, tree.dirs))
    return readType(tree, key, text) ? { text } : { conflict: 'contradiction' }
  } catch (error) {
    if (error instanceof DefinitionWriteError) return { conflict: 'contradiction' }
    throw error
  }
}
