/**
 * Reads a `schema/` directory into a SchemaSet, and hashes it.
 *
 * The hash is over canonical serialisations, sorted — so it does not change
 * with file order, whitespace or comments, only with meaning.
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import {
  currentDataType,
  type FormTypes,
  MEMBER_TYPES_BEFORE,
  MEMBER_TYPES_MESSAGE,
  OLD_LAYOUT_FOLDERS,
  OLD_LAYOUT_MESSAGE,
  type SchemaWorkflow,
} from '@crombolo/core'
import { SYSTEM_CONTENT_TYPES, SYSTEM_MEDIA_TYPES } from '@crombolo/data'
import { BUILTIN_DATA_TYPES } from './builtin.ts'
import {
  canonicalContentType,
  canonicalDataType,
  canonicalLanguages,
  canonicalMediaType,
  canonicalMemberType,
  type Templates092,
} from './canonical.ts'
import { canonicalForm } from './canonical-form.ts'
import {
  CONTENT_KINDS,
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
  SchemaUpgradedFrom,
  SchemaUrls,
} from './model.ts'
import { typeFileKey } from './model.ts'
import { languagesFromTable, schemaSettingsFromTable } from './parse.ts'
import { formFromTable } from './parse-forms.ts'
import {
  isSetupFile,
  type ModuleCache,
  readSetupDefinition,
  type SetupKind,
  setupModel,
} from './setup-definitions.ts'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  FORM_EXTENSION,
  FORMS_DIR,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
  WORKFLOWS_DIR,
} from './type-kind.ts'
import {
  canonicalUserGroup,
  type SchemaUserGroup,
  userGroupAsBefore,
  userGroupFromTable,
} from './user-groups.ts'
import { canonicalWorkflow, workflowFromTable } from './workflows.ts'

export interface LoadedSchema {
  set: SchemaSet
  problems: SchemaProblem[]
  /** Which file each type or data type came from, by alias. */
  files: Map<string, string>
  /** Each definition written in TypeScript, as it was read, by its file. */
  definitions: Map<string, DefinitionFile>
  /** Where it was read from. */
  dirs: { schemaDir: string; componentsDir: string }
  /**
   * The hash of the definitions as their files say them, where a data type is in the format
   * before Umbraco 19's and was converted as it was read (story 630).
   */
  hashAsWritten?: string
  /**
   * The hash an earlier release took of these definitions, where a group names an area or a
   * verb story 663 renamed: by the names from before, whichever its file gives.
   */
  hashByNamesBefore?: string
  /**
   * Story 671: the hash an earlier release took of these definitions, where a workflow's file
   * does not say `publishersMaySkip`, which was `true` then.
   */
  hashBySkipBefore?: string
}

/** A set-up folder's TypeScript files (story 502). */
function setupFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(isSetupFile)
    .sort()
    .map((name) => join(dir, name))
}

/** Files under `dir` that `takes` takes, at any depth, as forms and workflows sit in folders (story 289). */
function filesDeep(dir: string, takes: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return filesDeep(path, takes)
      return takes(entry.name) ? [path] : []
    })
}

/** The extension of a definition in the format earlier releases read. */
export const OLD_FORMAT_EXTENSION = '.toml'

/** Every file a site holds in the old format, under its schema and components folders. */
export function oldFormatFiles(schemaDir: string, componentsDir: string): string[] {
  const old = (name: string) => name.endsWith(OLD_FORMAT_EXTENSION)
  return [...filesDeep(schemaDir, old), ...filesDeep(componentsDir, old)]
}

/**
 * The folders of the layout before 0.94 that still hold a file (story 521), as
 * `components/pages` or `schema/forms`: nothing reads them now.
 */
export function oldLayoutFolders(schemaDir: string, componentsDir: string): string[] {
  const roots: Record<string, string> = { components: componentsDir, schema: schemaDir }
  return Object.keys(OLD_LAYOUT_FOLDERS).filter((folder) => {
    const [top, name] = folder.split('/') as [string, string]
    return filesDeep(join(roots[top] as string, name), () => true).length > 0
  })
}

/** What a site holding files in the old format is told. */
export const OLD_FORMAT_MESSAGE =
  'is in the format earlier releases read, which is no longer read: run `crombolo upgrade definitions` to convert the site'

export interface LoadSchemaOptions {
  /** The field and workflow types forms may use: the built-ins, and the wired bundles'. */
  formTypes?: FormTypes
  /** Where the site's components are; `components` beside the schema folder when not said. */
  componentsDir?: string
}

/** The folders under `components/` whose `.type.ts` files are definitions, and what each holds. */
export const COMPONENT_DEFINITION_DIRS: Record<string, readonly DefinedKind[]> = {
  [CONTENT_TYPES_DIR]: CONTENT_KINDS,
  [DATA_TYPES_DIR]: ['data'],
  [MEDIA_TYPES_DIR]: ['media'],
}

/** A form's file: `<alias>.form.ts`. */
const isFormFile = (name: string): boolean => name.endsWith(FORM_EXTENSION)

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
  kind: DefinedKind | readonly DefinedKind[]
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
  for (const { file, folder } of definitionFiles(join(schemaDir, MEMBER_TYPES_DIR), true))
    found.push({
      file,
      shown: `schema/${relative(schemaDir, file).split(sep).join('/')}`,
      kind: ['member'],
      ...(folder ? { folder } : {}),
      hint: `In schema/${MEMBER_TYPES_DIR}/ a .type.ts file is a member type's definition`,
    })
  for (const [dir, kind] of Object.entries(COMPONENT_DEFINITION_DIRS))
    for (const { file, folder } of definitionFiles(join(componentsDir, dir), true))
      found.push({
        file,
        shown: `components/${relative(componentsDir, file).split(sep).join('/')}`,
        kind,
        ...(folder ? { folder } : {}),
        hint: `In components/${dir}/ a .type.ts file is a type's definition`,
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
  const dataTypesAsWritten: SchemaDataType[] = []
  let languages: SchemaLanguage[] = []
  let version = '0'
  let urls: SchemaUrls | undefined
  let environments: string[] | undefined
  let upgradedFrom: SchemaUpgradedFrom | undefined

  const componentsDir = resolve(options.componentsDir ?? join(schemaDir, '..', 'components'))
  const shownAs = new Map<string, string>()
  const rel = (file: string) =>
    shownAs.get(file) ??
    (file.startsWith(schemaDir)
      ? `schema${file.slice(schemaDir.length)}`
      : file.startsWith(componentsDir)
        ? `components${file.slice(componentsDir.length)}`
        : file)

  const cache: ModuleCache = new Map()
  const builtInTypes = new Set(
    [...builtInDefinitions()]
      .filter(([, k]) => k === 'page' || k === 'block' || k === 'composition')
      .map(([alias]) => alias),
  )
  /** A set-up file, read into its model. */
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
  for (const folder of oldLayoutFolders(schemaDir, componentsDir))
    problems.push({ file: `${folder}/`, path: '', message: OLD_LAYOUT_MESSAGE })
  if (filesDeep(join(componentsDir, MEMBER_TYPES_DIR), () => true).length > 0)
    problems.push({ file: `${MEMBER_TYPES_BEFORE}/`, path: '', message: MEMBER_TYPES_MESSAGE })
  for (const file of oldFormatFiles(schemaDir, componentsDir))
    problems.push({
      file: file.startsWith(componentsDir)
        ? `components/${relative(componentsDir, file).split(sep).join('/')}`
        : rel(file),
      path: '',
      message: OLD_FORMAT_MESSAGE,
    })
  const versionTs = join(schemaDir, 'schema.ts')
  if (existsSync(versionTs)) {
    const parsed = setup(versionTs, 'site', schemaSettingsFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) {
      version = parsed.value.version
      urls = parsed.value.urls
      environments = parsed.value.environments
      upgradedFrom = parsed.value.upgradedFrom
    }
  }
  const mediaTypes: SchemaContentType[] = []
  const memberTypes: SchemaContentType[] = []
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
    if (def.kind === 'data') {
      const written = built.value as SchemaDataType
      dataTypesAsWritten.push(written)
      dataTypes.push(currentDataType(written))
    } else if (def.kind === 'media') mediaTypes.push(built.value as SchemaContentType)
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
  for (const file of filesDeep(join(componentsDir, FORMS_DIR), isFormFile)) {
    const parsed = setup(file, 'form', (r, root) => formFromTable(r, root, options.formTypes))
    problems.push(...parsed.problems)
    if (parsed.value) {
      forms.push(parsed.value)
      claim(`form:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const workflows: SchemaWorkflow[] = []
  /** Story 671: each workflow as an earlier release read it, `publishersMaySkip` true unless said. */
  const workflowsBefore: SchemaWorkflow[] = []
  for (const file of filesDeep(join(componentsDir, WORKFLOWS_DIR), isSetupFile)) {
    const parsed = setup(file, 'workflow', workflowFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) {
      workflows.push(parsed.value)
      workflowsBefore.push(
        /\bpublishersMaySkip\s*:/.test(readFileSync(file, 'utf8'))
          ? parsed.value
          : { ...parsed.value, publishersMaySkip: true },
      )
      claim(`workflow:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const userGroups: SchemaUserGroup[] = []
  const groupsDir = join(schemaDir, 'user-groups')
  for (const file of setupFiles(groupsDir)) {
    const parsed = setup(file, 'userGroup', userGroupFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) {
      userGroups.push(parsed.value)
      claim(`user-group:${parsed.value.alias}`, parsed.value.alias, file)
    }
  }
  const languagesTs = join(schemaDir, 'languages.ts')
  if (existsSync(languagesTs)) {
    const parsed = setup(languagesTs, 'languages', languagesFromTable)
    problems.push(...parsed.problems)
    if (parsed.value) languages = parsed.value
  }
  const set: SchemaSet = {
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
    ...(upgradedFrom ? { upgradedFrom } : {}),
  }
  const converted = dataTypes.some((dataType, index) => dataType !== dataTypesAsWritten[index])
  const groupsBefore = userGroups.map(userGroupAsBefore)
  const namesBefore = userGroups.some((group, index) => group !== groupsBefore[index])
    ? { userGroups: groupsBefore }
    : undefined
  const skipBefore = workflows.some((w, index) => w !== workflowsBefore[index])
    ? { workflows: workflowsBefore }
    : undefined
  return {
    set,
    ...(converted
      ? {
          hashAsWritten: hashSchemaSet({
            ...set,
            dataTypes: dataTypesAsWritten,
            ...namesBefore,
            ...skipBefore,
          }),
        }
      : {}),
    ...(namesBefore
      ? { hashByNamesBefore: hashSchemaSet({ ...set, ...namesBefore, ...skipBefore }) }
      : {}),
    ...(skipBefore ? { hashBySkipBefore: hashSchemaSet({ ...set, ...skipBefore }) } : {}),
    problems,
    files,
    definitions: index.byFile,
    dirs: { schemaDir, componentsDir },
  }
}

/** Order-independent content hash of a schema set. */
export function hashSchemaSet(set: SchemaSet): string {
  return hashOf(
    set,
    (t) => canonicalContentType(t),
    (f) => canonicalForm(f),
  )
}

/**
 * The hash 0.92 took of the same set: each type's template lines, by alias, and a
 * form's handlers as `[[workflow]]`. Only `upgrade definitions` takes it, from the
 * old files it converts (story 539).
 */
export function hashSchemaSet092(
  set: SchemaSet,
  templates: ReadonlyMap<string, Templates092>,
): string {
  return hashOf(
    set,
    (t) => canonicalContentType(t, 'document', templates.get(t.alias)),
    (f) => canonicalForm(f, 'workflow'),
  )
}

/**
 * Whether `stored` is the hash an earlier release took of these very definitions: of their
 * files before they were converted as they are read, by the names their groups had before
 * story 663, or the one `upgradedFrom` records.
 */
export function storedByEarlier(
  stored: string | null | undefined,
  loaded: LoadedSchema,
  hash = hashSchemaSet(loaded.set),
): boolean {
  if (!stored) return false
  const { hashAsWritten, hashByNamesBefore, hashBySkipBefore } = loaded
  if (stored === hashAsWritten || stored === hashByNamesBefore || stored === hashBySkipBefore)
    return true
  const from = loaded.set.upgradedFrom
  return (
    from !== undefined &&
    stored === from.hash &&
    [hash, hashAsWritten, hashByNamesBefore, hashBySkipBefore].includes(from.to)
  )
}

function hashOf(
  set: SchemaSet,
  contentType: (t: SchemaContentType) => string,
  form: (f: SchemaForm) => string,
): string {
  const parts = [
    `version:${set.version}`,
    // Only when not the default, so every site hashed before this kept its hash.
    ...(set.urls?.hideTopLevel === false ? ['urls:top-level-shown'] : []),
    ...set.contentTypes.map(contentType).sort(),
    ...(set.mediaTypes ?? []).map((t) => canonicalMediaType(t)).sort(),
    ...(set.memberTypes ?? []).map((t) => canonicalMemberType(t)).sort(),
    ...set.dataTypes.map((d) => canonicalDataType(d)).sort(),
    canonicalLanguages([...set.languages].sort((a, b) => a.iso.localeCompare(b.iso))),
    ...(set.forms ?? []).map(form).sort(),
    // Absent from a set with none, so every hash taken before workflows stands.
    ...(set.workflows ?? []).map((w) => canonicalWorkflow(w)).sort(),
    // Likewise for user groups (story 228).
    ...(set.userGroups ?? []).map((g) => canonicalUserGroup(g)).sort(),
  ]
  return createHash('sha256').update(parts.join('\n---\n')).digest('hex')
}

/** A site's settings file, `schema.ts` (story 502). */
export function parseSettingsFile(
  name: string,
  text: string,
): ReturnType<typeof schemaSettingsFromTable> {
  return setupModel(readSetupDefinition(name, name, text, 'site'), name, schemaSettingsFromTable)
}
