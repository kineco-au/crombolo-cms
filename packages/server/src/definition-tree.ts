/**
 * A site's definitions as files by key (story 505): `schema/…`, and the `.type.ts`
 * files under `components/pages`, `blocks` and `compositions`. A check, a merge or a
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
import {
  builtInDefinitions,
  COMPONENT_DEFINITION_DIRS,
  DEFINITION_EXTENSION,
  type DefinedKind,
  type DefinitionFile,
  DefinitionSyntaxError,
  DefinitionWriteError,
  definitionModel,
  definitionPlaces,
  fileNameFor,
  isSetupFile,
  type LoadedSchema,
  loadSchemaDirectory,
  parseDefinition,
  parseDefinitionModule,
  patchDefinition,
  readDefinition,
  type SchemaContentType,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
  typeFileKey,
  writeContentType,
  writeDataType,
  writeForm,
  writeLanguages,
  writeSchemaVersion,
  writeUserGroup,
  writeWorkflow,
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

/** The kind a type's file under `components/` holds, by its key; undefined for any other. */
export function componentDefinitionKind(key: string): DefinedKind | undefined {
  if (!key.startsWith(COMPONENTS_PREFIX) || !key.endsWith(DEFINITION_EXTENSION)) return undefined
  const [folder] = key.slice(COMPONENTS_PREFIX.length).split('/')
  return COMPONENT_DEFINITION_DIRS[folder ?? '']
}

/** Whether a key names a definition: anything under `schema/`, or a type's file under `components/`. */
export const isDefinitionKey = (key: string): boolean =>
  key.startsWith(SCHEMA_PREFIX) || componentDefinitionKind(key) !== undefined

/** Why a definition written in TypeScript does not read, or undefined: TOML is read by its sync. */
export function unreadable(key: string, text: string): string | undefined {
  const name = key.split('/').at(-1) ?? ''
  try {
    if (name.endsWith(DEFINITION_EXTENSION)) parseDefinition(text)
    else if (key.startsWith(SCHEMA_PREFIX) && isSetupFile(name)) parseDefinitionModule(text)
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
      else if (entry.name.endsWith(DEFINITION_EXTENSION) && statSync(path).isFile()) {
        const key = `${COMPONENTS_PREFIX}${posix(relative(componentsDir, path))}`
        if (componentDefinitionKind(key)) out.set(key, readFileSync(path, 'utf8'))
      }
    }
  }
  for (const dir of Object.keys(COMPONENT_DEFINITION_DIRS)) walk(join(componentsDir, dir))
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

/** Problems of a loaded tree, each said with the site's own paths rather than the tree's. */
export function shownProblems(tree: DefinitionTree, lines: readonly string[]): string[] {
  return lines.map((line) => line.replaceAll(`${tree.root}${sep}`, '').replaceAll(tree.root, ''))
}

/** The types kept in `schema/` that may be written in TypeScript, by folder. */
const SCHEMA_TYPE_KINDS: Readonly<Record<string, DefinedKind>> = {
  [TYPE_KIND_FILES.media.dir]: 'media',
  [TYPE_KIND_FILES.member.dir]: 'member',
  'data-types': 'data',
}

/** The kind a key's `.type.ts` file holds, wherever it is; undefined for any other file. */
export function definedKindOfKey(key: string): DefinedKind | undefined {
  if (!key.endsWith(DEFINITION_EXTENSION)) return undefined
  if (key.startsWith(COMPONENTS_PREFIX)) return componentDefinitionKind(key)
  const [folder, name, more] = key.slice(SCHEMA_PREFIX.length).split('/')
  return key.startsWith(SCHEMA_PREFIX) && name && !more
    ? SCHEMA_TYPE_KINDS[folder ?? '']
    : undefined
}

/**
 * A definition as its TOML would say it, by the path that TOML would have in `schema/`:
 * how a change to it is described, whichever form it is in. Undefined where the tree
 * did not read it.
 */
export function canonicalOf(
  tree: DefinitionTree,
  key: string,
): { path: string; text: string } | undefined {
  if (!key.startsWith(SCHEMA_PREFIX) && !componentDefinitionKind(key)) return undefined
  const rel = key.startsWith(SCHEMA_PREFIX) ? key.slice(SCHEMA_PREFIX.length) : ''
  const { set, files } = tree.loaded
  if (rel === 'schema.ts')
    return {
      path: 'schema.toml',
      text: writeSchemaVersion(set.version, set.urls, set.environments),
    }
  if (rel === 'languages.ts') return { path: 'languages.toml', text: writeLanguages(set.languages) }
  const file = tree.fileOf(key)
  if (rel && !rel.endsWith('.ts'))
    return existsSync(file) ? { path: rel, text: readFileSync(file, 'utf8') } : undefined
  const said = [...files].find(([, f]) => f === file)?.[0]
  if (!said) return undefined
  const kinds: Array<[SchemaTypeKind, readonly SchemaContentType[]]> = [
    ['document', set.contentTypes],
    ['media', set.mediaTypes ?? []],
    ['member', set.memberTypes ?? []],
  ]
  for (const [kind, list] of kinds) {
    const type = list.find((t) => typeFileKey(kind, t.alias) === said)
    if (type)
      return {
        path: `${TYPE_KIND_FILES[kind].dir}/${fileNameFor(type.alias)}`,
        text: writeContentType(type, kind),
      }
  }
  const [what, alias] = [said.slice(0, said.indexOf(':')), said.slice(said.indexOf(':') + 1)]
  const toml = (folder: string, text: string | undefined) =>
    text === undefined ? undefined : { path: `${folder}/${fileNameFor(alias)}`, text }
  if (what === 'data-type') {
    const d = set.dataTypes.find((x) => x.alias === alias)
    return toml('data-types', d && writeDataType(d))
  }
  if (what === 'form') {
    const f = set.forms?.find((x) => x.alias === alias)
    return toml('forms', f && writeForm(f))
  }
  if (what === 'workflow') {
    const w = set.workflows?.find((x) => x.alias === alias)
    return toml('workflows', w && writeWorkflow(w))
  }
  if (what === 'user-group') {
    const g = set.userGroups?.find((x) => x.alias === alias)
    return toml('user-groups', g && writeUserGroup(g))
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
 * against `tree`, Shared's definitions now, merged as a TOML type is (story 474), and
 * the result written into Shared's file in place, so its comments stay. Undefined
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
