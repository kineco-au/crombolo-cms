/**
 * Reads a `schema/` directory into a SchemaSet, and hashes it.
 *
 * The hash is over canonical serialisations, sorted — so it does not change
 * with file order, whitespace or comments, only with meaning.
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { FormTypes, SchemaWorkflow } from '@crombolo/core'
import { SYSTEM_CONTENT_TYPES, SYSTEM_MEDIA_TYPES } from '@crombolo/data'
import { BUILTIN_DATA_TYPES } from './builtin.ts'
import {
  type DefinedKind,
  type DefinitionFile,
  definitionModel,
  readDefinition,
} from './definition.ts'
import { DEFINITION_EXTENSION } from './definition-parse.ts'
import type { SchemaForm } from './forms.ts'
import type {
  SchemaContentType,
  SchemaDataType,
  SchemaLanguage,
  SchemaProblem,
  SchemaSet,
  SchemaUrls,
} from './model.ts'
import { TYPE_KIND_FILES, typeFileKey } from './model.ts'
import {
  languagesFromTable,
  parseContentType,
  parseDataType,
  parseLanguages,
  parseMediaType,
  parseMemberType,
  parseSchemaSettings,
  schemaSettingsFromTable,
} from './parse.ts'
import { formFromTable, parseForm } from './parse-forms.ts'
import {
  isSetupFile,
  type ModuleCache,
  readSetupDefinition,
  type SetupKind,
  setupModel,
} from './setup-definitions.ts'
import {
  parseUserGroup,
  type SchemaUserGroup,
  userGroupFromTable,
  writeUserGroup,
} from './user-groups.ts'
import { parseWorkflow, workflowFromTable, writeWorkflow } from './workflows.ts'
import {
  writeContentType,
  writeDataType,
  writeLanguages,
  writeMediaType,
  writeMemberType,
} from './write.ts'
import { writeForm } from './write-forms.ts'

export interface LoadedSchema {
  set: SchemaSet
  problems: SchemaProblem[]
  /** Which file each type or data type came from, by alias. */
  files: Map<string, string>
  /** Each definition written in TypeScript, as it was read, by its file. */
  definitions: Map<string, DefinitionFile>
  /** Where it was read from. */
  dirs: { schemaDir: string; componentsDir: string }
}

/** A set-up folder's TypeScript files (story 502). */
function setupFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(isSetupFile)
    .sort()
    .map((name) => join(dir, name))
}

function tomlFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.toml'))
    .sort()
    .map((name) => join(dir, name))
}

/** Forms and workflows may sit in folders (story 289), at any depth. */
function tomlFilesDeep(dir: string, takes = (name: string) => name.endsWith('.toml')): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return tomlFilesDeep(path, takes)
      return takes(entry.name) ? [path] : []
    })
}

/** A folder's files in either form, at any depth (stories 289, 503). */
const definitionFilesDeep = (dir: string) =>
  tomlFilesDeep(dir, (name) => name.endsWith('.toml') || isSetupFile(name))

export interface LoadSchemaOptions {
  /** The field and workflow types forms may use: the built-ins, and the wired bundles'. */
  formTypes?: FormTypes
  /** Where the site's components are; `components` beside the schema folder when not said. */
  componentsDir?: string
}

/** The folders under `components/` whose `.type.ts` files are definitions, and what each holds. */
export const COMPONENT_DEFINITION_DIRS: Record<string, DefinedKind> = {
  pages: 'page',
  blocks: 'block',
  compositions: 'composition',
}

/** The folders under `schema/` that may hold definitions in TypeScript. */
const SCHEMA_DEFINITION_DIRS: Record<string, DefinedKind> = {
  'data-types': 'data',
  'media-types': 'media',
  'member-types': 'member',
}

/** True for a type's file written in TypeScript, which nothing writes yet (story 497). */
export const isDefinitionFile = (file: string | undefined): boolean =>
  !!file?.endsWith(DEFINITION_EXTENSION)

/** What a definition imports from the package instead of a file: the types that ship. */
export function builtInDefinitions(): Map<string, DefinedKind> {
  const kinds = new Map<string, DefinedKind>()
  for (const d of BUILTIN_DATA_TYPES) kinds.set(d.alias, 'data')
  for (const t of SYSTEM_CONTENT_TYPES)
    kinds.set(
      t.alias,
      t.isElement ? 'block' : t.tab && t.alias.endsWith('Fields') ? 'composition' : 'page',
    )
  for (const t of SYSTEM_MEDIA_TYPES) kinds.set(t.alias, 'media')
  return kinds
}

interface FoundDefinition {
  file: string
  shown: string
  kind: DefinedKind
  folder?: string
  hint?: string
}

function definitionFiles(dir: string, deep: boolean): { file: string; folder?: string }[] {
  if (!existsSync(dir)) return []
  const walk = (at: string, folder: string[]): { file: string; folder?: string }[] =>
    readdirSync(at, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((entry) => {
        const path = join(at, entry.name)
        if (entry.isDirectory()) return deep ? walk(path, [...folder, entry.name]) : []
        if (!entry.name.endsWith(DEFINITION_EXTENSION)) return []
        return [{ file: path, ...(folder.length > 0 ? { folder: folder.join('/') } : {}) }]
      })
  return walk(dir, [])
}

/** Every definition file of a site, with the kind its folder holds. */
function findDefinitions(schemaDir: string, componentsDir: string): FoundDefinition[] {
  const found: FoundDefinition[] = []
  for (const [dir, kind] of Object.entries(COMPONENT_DEFINITION_DIRS))
    for (const { file, folder } of definitionFiles(join(componentsDir, dir), true))
      found.push({
        file,
        shown: `components/${relative(componentsDir, file).split(sep).join('/')}`,
        kind,
        ...(folder ? { folder } : {}),
        hint: `In components/${dir}/ a .type.ts file is a type's definition`,
      })
  for (const [dir, kind] of Object.entries(SCHEMA_DEFINITION_DIRS))
    for (const { file } of definitionFiles(join(schemaDir, dir), false))
      found.push({
        file,
        shown: `schema/${dir}/${file.slice(join(schemaDir, dir).length + 1)}`,
        kind,
      })
  return found
}

export function loadSchemaDirectory(
  schemaDir: string,
  options: LoadSchemaOptions = {},
): LoadedSchema {
  const problems: SchemaProblem[] = []
  const files = new Map<string, string>()
  const contentTypes: SchemaContentType[] = []
  const dataTypes: SchemaDataType[] = []
  let languages: SchemaLanguage[] = []
  let version = '0'
  let urls: SchemaUrls | undefined
  let environments: string[] | undefined

  const componentsDir = resolve(options.componentsDir ?? join(schemaDir, '..', 'components'))
  const shownAs = new Map<string, string>()
  const rel = (file: string) =>
    shownAs.get(file) ??
    (file.startsWith(schemaDir) ? `schema${file.slice(schemaDir.length)}` : file)

  const cache: ModuleCache = new Map()
  const builtInTypes = new Set(
    [...builtInDefinitions()]
      .filter(([, k]) => k === 'page' || k === 'block' || k === 'composition')
      .map(([alias]) => alias),
  )
  /** A set-up file in TypeScript, read into the model its TOML form's parser builds. */
  const setup = <T>(file: string, kind: SetupKind, build: Parameters<typeof setupModel<T>>[2]) => {
    const shown = rel(file)
    return setupModel(
      readSetupDefinition(file, shown, readFileSync(file, 'utf8'), kind, {
        cache,
        builtInTypes,
        handlersDir: join(schemaDir, '..', 'handlers'),
      }),
      shown,
      build,
    )
  }
  /** One of a pair of files that say the same thing, and the TypeScript one is read. */
  const both = (toml: string, ts: string) => {
    const there = existsSync(toml) && existsSync(ts)
    if (there)
      problems.push({
        file: rel(ts),
        path: '',
        message: `${rel(toml)} says the same: keep one of the two`,
      })
    return there
  }

  const versionFile = join(schemaDir, 'schema.toml')
  const versionTs = join(schemaDir, 'schema.ts')
  if (existsSync(versionFile) || existsSync(versionTs)) {
    both(versionFile, versionTs)
    const parsed = existsSync(versionTs)
      ? setup(versionTs, 'site', schemaSettingsFromTable)
      : parseSchemaSettings(rel(versionFile), readFileSync(versionFile, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) {
      version = parsed.value.version
      urls = parsed.value.urls
      environments = parsed.value.environments
    }
  }
  for (const file of tomlFiles(join(schemaDir, TYPE_KIND_FILES.document.dir))) {
    const parsed = parseContentType(rel(file), readFileSync(file, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) {
      contentTypes.push(parsed.value)
      files.set(parsed.value.alias, file)
    }
  }
  const mediaTypes: SchemaContentType[] = []
  for (const file of tomlFiles(join(schemaDir, 'media-types'))) {
    const parsed = parseMediaType(rel(file), readFileSync(file, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) {
      mediaTypes.push(parsed.value)
      files.set(typeFileKey('media', parsed.value.alias), file)
    }
  }
  const memberTypes: SchemaContentType[] = []
  for (const file of tomlFiles(join(schemaDir, 'member-types'))) {
    const parsed = parseMemberType(rel(file), readFileSync(file, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) {
      memberTypes.push(parsed.value)
      files.set(typeFileKey('member', parsed.value.alias), file)
    }
  }
  for (const file of tomlFiles(join(schemaDir, 'data-types'))) {
    const parsed = parseDataType(rel(file), readFileSync(file, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) {
      dataTypes.push(parsed.value)
      files.set(`data-type:${parsed.value.alias}`, file)
    }
  }
  const definitions: DefinitionFile[] = []
  const unread = new Set<string>()
  for (const found of findDefinitions(schemaDir, componentsDir)) {
    shownAs.set(found.file, found.shown)
    const read = readDefinition(
      found.file,
      found.shown,
      readFileSync(found.file, 'utf8'),
      found.kind,
      { folder: found.folder, hint: found.hint },
    )
    problems.push(...read.problems)
    if (read.definition) definitions.push(read.definition)
    else unread.add(found.file)
  }
  const index = {
    byFile: new Map(definitions.map((d) => [d.file, d])),
    unread,
    builtIns: builtInDefinitions(),
  }
  for (const def of definitions) {
    const key =
      def.kind === 'data'
        ? `data-type:${def.alias}`
        : typeFileKey(
            def.kind === 'media' || def.kind === 'member' ? def.kind : 'document',
            def.alias,
          )
    const other = files.get(key)
    if (other) {
      problems.push({
        file: def.shown,
        path: '',
        message: `"${def.alias}" is also the alias in ${rel(other)}: an alias is one type's, wherever its file is`,
      })
      continue
    }
    files.set(key, def.file)
    const built = definitionModel(def, index)
    problems.push(...built.problems)
    if (!built.value) continue
    if (def.kind === 'data') dataTypes.push(built.value as SchemaDataType)
    else if (def.kind === 'media') mediaTypes.push(built.value as SchemaContentType)
    else if (def.kind === 'member') memberTypes.push(built.value as SchemaContentType)
    else contentTypes.push(built.value as SchemaContentType)
  }
  const forms: SchemaForm[] = []
  /** Two files in different folders can claim one alias, which only their paths can show. */
  const claim = (key: string, alias: string, file: string) => {
    const other = files.get(key)
    if (other)
      problems.push({
        file: rel(file),
        path: '',
        message: `"${alias}" is also the alias in ${rel(other)}`,
      })
    else files.set(key, file)
  }
  for (const file of definitionFilesDeep(join(schemaDir, 'forms'))) {
    const parsed = file.endsWith('.toml')
      ? parseForm(rel(file), readFileSync(file, 'utf8'), options.formTypes)
      : setup(file, 'form', (r, root) => formFromTable(r, root, options.formTypes))
    problems.push(...parsed.problems)
    if (parsed.value) {
      forms.push(parsed.value)
      claim(`form:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const workflows: SchemaWorkflow[] = []
  for (const file of definitionFilesDeep(join(schemaDir, 'workflows'))) {
    const parsed = file.endsWith('.toml')
      ? parseWorkflow(rel(file), readFileSync(file, 'utf8'))
      : setup(file, 'workflow', workflowFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) {
      workflows.push(parsed.value)
      claim(`workflow:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const userGroups: SchemaUserGroup[] = []
  const groupsDir = join(schemaDir, 'user-groups')
  for (const file of [...tomlFiles(groupsDir), ...setupFiles(groupsDir)]) {
    const parsed = file.endsWith('.toml')
      ? parseUserGroup(rel(file), readFileSync(file, 'utf8'))
      : setup(file, 'userGroup', userGroupFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) {
      userGroups.push(parsed.value)
      claim(`user-group:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const languagesFile = join(schemaDir, 'languages.toml')
  const languagesTs = join(schemaDir, 'languages.ts')
  if (existsSync(languagesFile) || existsSync(languagesTs)) {
    both(languagesFile, languagesTs)
    const parsed = existsSync(languagesTs)
      ? setup(languagesTs, 'languages', languagesFromTable)
      : parseLanguages(rel(languagesFile), readFileSync(languagesFile, 'utf8'))
    problems.push(...parsed.problems)
    if (parsed.value) languages = parsed.value
  }
  return {
    set: {
      version,
      contentTypes,
      mediaTypes,
      memberTypes,
      dataTypes,
      languages,
      forms,
      ...(workflows.length > 0 ? { workflows } : {}),
      ...(userGroups.length > 0 ? { userGroups } : {}),
      ...(urls ? { urls } : {}),
      ...(environments ? { environments } : {}),
    },
    problems,
    files,
    definitions: index.byFile,
    dirs: { schemaDir, componentsDir },
  }
}

/** Order-independent content hash of a schema set. */
export function hashSchemaSet(set: SchemaSet): string {
  const parts = [
    `version:${set.version}`,
    // Only when not the default, so every site hashed before this kept its hash.
    ...(set.urls?.hideTopLevel === false ? ['urls:top-level-shown'] : []),
    ...set.contentTypes.map((t) => writeContentType(t)).sort(),
    ...(set.mediaTypes ?? []).map((t) => writeMediaType(t)).sort(),
    ...(set.memberTypes ?? []).map((t) => writeMemberType(t)).sort(),
    ...set.dataTypes.map((d) => writeDataType(d)).sort(),
    writeLanguages([...set.languages].sort((a, b) => a.iso.localeCompare(b.iso))),
    ...(set.forms ?? []).map((f) => writeForm(f)).sort(),
    // Absent from a set with none, so every hash taken before workflows stands.
    ...(set.workflows ?? []).map((w) => writeWorkflow(w)).sort(),
    // Likewise for user groups (story 228).
    ...(set.userGroups ?? []).map((g) => writeUserGroup(g)).sort(),
  ]
  return createHash('sha256').update(parts.join('\n---\n')).digest('hex')
}

/** A site's settings file by its name in `schema/`: `schema.toml`, or `schema.ts` (story 502). */
export function parseSettingsFile(
  name: string,
  text: string,
): ReturnType<typeof parseSchemaSettings> {
  if (!name.endsWith('.ts')) return parseSchemaSettings(name, text)
  return setupModel(readSetupDefinition(name, name, text, 'site'), name, schemaSettingsFromTable)
}
