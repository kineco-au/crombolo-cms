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
import { holdsModules, isPathPart, sameFolderName } from '@crombolo/core'
import { type Db, isPlainKey, WorkspaceFileRepository } from '@crombolo/data/store'
import type { DefinitionSaid, SyncReport } from '@crombolo/schema'
import {
  COMPONENT_DEFINITION_DIRS,
  DEFINITION_DIRS,
  DEFINITION_EXTENSION,
  type DefinedKind,
  DefinitionSyntaxError,
  FORM_EXTENSION,
  FORMS_DIR,
  isSetupFile,
  type LoadedSchema,
  loadSchemaDirectory,
  MEMBER_TYPES_DIR,
  parseDefinition,
  parseDefinitionModule,
  type SchemaContentType,
  type SchemaSet,
  type SchemaTypeKind,
  typeFileKey,
  WORKFLOWS_DIR,
} from '@crombolo/schema/reading'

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

/** The folders definitions and templates are in, with what each folder is called to a person. */
const definitionRoots = (layout: Pick<DefinitionLayout, 'schemaDir' | 'componentsDir'>) => [
  { dir: join(layout.schemaDir, MEMBER_TYPES_DIR), shown: `${SCHEMA_PREFIX}${MEMBER_TYPES_DIR}` },
  ...DEFINITION_DIRS.map((dir) => ({
    dir: join(layout.componentsDir, dir),
    shown: `${COMPONENTS_PREFIX}${dir}`,
  })),
]

/**
 * What the names of folders do to a site's definitions and templates (story 1004): each file that is
 * passed over, as its path can't be written as one place or its code can't be loaded from there, and
 * each two folders side by side that are one on a computer that takes case, or how an accent is
 * written, for nothing.
 */
export function folderNameFindings(layout: Pick<DefinitionLayout, 'schemaDir' | 'componentsDir'>): {
  passedOver: string[]
  alike: Array<[string, string]>
} {
  const passedOver: string[] = []
  const alike: Array<[string, string]> = []
  const walk = (at: string, shown: string, plain: boolean, loads: boolean) => {
    if (!existsSync(at)) return
    const folders: string[] = []
    const entries = readdirSync(at, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const named = plain && isPathPart(entry.name)
      const path = `${shown}/${entry.name}`
      if (entry.isDirectory()) {
        const like = folders.find((one) => sameFolderName(one, entry.name))
        if (like) alike.push([`${shown}/${like}`, path])
        folders.push(entry.name)
        walk(join(at, entry.name), path, named, loads && holdsModules(entry.name))
      } else if ((!named && /\.tsx?$/.test(entry.name)) || (!loads && entry.name.endsWith('.tsx')))
        passedOver.push(path)
    }
  }
  for (const { dir, shown } of definitionRoots(layout)) walk(dir, shown, true, true)
  return { passedOver: passedOver.sort(), alike }
}

/** What is said of a file that is passed over. */
export const PASSED_OVER =
  'is passed over: it, or a folder it is in, has \\ or ? in its name. Rename it'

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
 * loads them.
 */
export function openDefinitionTree(
  files: ReadonlyMap<string, string>,
  layout: DefinitionLayout,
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
    const loaded = loadSchemaDirectory(schemaDir, { componentsDir })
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
  use: (tree: DefinitionTree) => T,
): T {
  const tree = openDefinitionTree(files, layout)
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
    /** Story 677: a type the definitions remove that items still use. */
    readonly inUse?: SyncReport['inUse'],
  ) {
    super(
      `The workspace's definitions cannot be used: ${problems
        .map((p) => `${p.file ? `${p.file}: ` : ''}${p.path ? `${p.path}: ` : ''}${p.message}`)
        .join('; ')}`,
    )
    this.name = 'DefinitionsRefused'
  }
}

/** Story 901: Main's types and a workspace's own do not go together, so it is not changed yet. */
export class MainMovedOn extends Error {
  constructor() {
    super('Main has changed. Update the workspace from Main, then try again.')
    this.name = 'MainMovedOn'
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
): Promise<SchemaSet> {
  const own = await new WorkspaceFileRepository(db).files(workspace.id, isDefinitionKey)
  return withDefinitionTree(
    withMainOnly(own, layout.schemaDir, layout.componentsDir),
    layout,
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
    if (type) return { what: 'type', kind, value: type }
  }
  const [what, alias] = [said.slice(0, said.indexOf(':')), said.slice(said.indexOf(':') + 1)]
  if (what === 'data-type') {
    const value = set.dataTypes.find((x) => x.alias === alias)
    return value && { what: 'data-type', value }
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
