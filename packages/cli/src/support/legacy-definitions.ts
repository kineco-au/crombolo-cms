/**
 * The definitions of a site from before 0.93, as `upgrade definitions` reads them
 * (story 509): `schema/` in TOML, read into the models the TypeScript files hold.
 * Nothing else reads the old form.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { currentDataType, type SchemaWorkflow } from '@crombolo/core'
import {
  contentTypeFromTable,
  dataTypeFromTable,
  languagesFromTable,
  type ParseResult,
  Reader,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaLanguage,
  type SchemaProblem,
  type SchemaUrls,
  type SchemaUserGroup,
  schemaSettingsFromTable,
  type Table,
  typeFileKey,
  userGroupFromTable,
  workflowFromTable,
} from '@crombolo/schema'
import {
  type DomainDeclaration,
  domainsFromTable,
  type WebhookDefinition,
  webhookFromTable,
} from '@crombolo/server'
import type { SchemaForm } from './upgrade-forms/form-file.ts'
import { formFromTable } from './upgrade-forms/parse-form-file.ts'
import type { SetWithForms } from './upgrade-forms/read-form-file.ts'

export interface LegacySchema {
  set: SetWithForms
  problems: SchemaProblem[]
  /** Each definition's file, keyed as `LoadedSchema.files` keys them. */
  files: Map<string, string>
  /** The data types before their settings were converted, as 0.92 hashed them. */
  dataTypesAsWritten: SchemaDataType[]
}

/** A file's tables, or its syntax error as a problem. */
export function legacyTables(source: string, r: Reader): Table | undefined {
  try {
    return Bun.TOML.parse(source) as Table
  } catch (error) {
    r.problems.push({
      file: r.file,
      path: '',
      message: `invalid TOML: ${(error as Error).message}`,
    })
    return undefined
  }
}

/** The `.toml` files of a folder, in name order; with `deep`, its folders' too. */
export function legacyFiles(dir: string, deep = false): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return deep ? legacyFiles(path, true) : []
      return entry.name.endsWith('.toml') ? [path] : []
    })
}

/** `schema/` as a 0.92 site keeps it: every definition in TOML. */
export function readLegacySchema(schemaDir: string): LegacySchema {
  const problems: SchemaProblem[] = []
  const files = new Map<string, string>()
  const rel = (file: string) => `schema${file.slice(schemaDir.length)}`
  const read = <T>(file: string, build: (r: Reader, root: Table) => ParseResult<T>) => {
    const r = new Reader(rel(file))
    const root = legacyTables(readFileSync(file, 'utf8'), r)
    const parsed = root ? build(r, root) : { value: undefined, problems: r.problems }
    problems.push(...parsed.problems)
    return parsed.value
  }
  /** Two files can claim one alias, which only their paths can show. */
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

  let version = '0'
  let urls: SchemaUrls | undefined
  let environments: string[] | undefined
  const settingsFile = join(schemaDir, 'schema.toml')
  if (existsSync(settingsFile)) {
    const settings = read(settingsFile, schemaSettingsFromTable)
    if (settings) ({ version, urls, environments } = settings)
  }
  const types = (dir: string, kind: 'document' | 'media' | 'member') => {
    const out: SchemaContentType[] = []
    for (const file of legacyFiles(join(schemaDir, dir))) {
      const type = read(file, (r, root) => contentTypeFromTable(r, root, kind))
      if (!type) continue
      out.push(type)
      claim(typeFileKey(kind, type.alias), type.alias, file)
    }
    return out
  }
  const contentTypes = types('content-types', 'document')
  const mediaTypes = types('media-types', 'media')
  const memberTypes = types('member-types', 'member')
  const dataTypes: SchemaDataType[] = []
  const dataTypesAsWritten: SchemaDataType[] = []
  for (const file of legacyFiles(join(schemaDir, 'data-types'))) {
    const dataType = read(file, dataTypeFromTable)
    if (!dataType) continue
    dataTypesAsWritten.push(dataType)
    dataTypes.push(currentDataType(dataType))
    claim(`data-type:${dataType.alias}`, dataType.alias, file)
  }
  const forms: SchemaForm[] = []
  for (const file of legacyFiles(join(schemaDir, 'forms'), true)) {
    const form = read(file, (r, root) => formFromTable(r, root, false))
    if (!form) continue
    forms.push(form)
    claim(`form:${form.alias}`, form.alias, file)
  }
  const workflows: SchemaWorkflow[] = []
  for (const file of legacyFiles(join(schemaDir, 'workflows'), true)) {
    const workflow = read(file, workflowFromTable)
    if (!workflow) continue
    workflows.push(workflow)
    claim(`workflow:${workflow.alias}`, workflow.alias, file)
  }
  const userGroups: SchemaUserGroup[] = []
  for (const file of legacyFiles(join(schemaDir, 'user-groups'))) {
    const group = read(file, userGroupFromTable)
    if (!group) continue
    userGroups.push(group)
    claim(`user-group:${group.alias}`, group.alias, file)
  }
  let languages: SchemaLanguage[] = []
  const languagesFile = join(schemaDir, 'languages.toml')
  if (existsSync(languagesFile)) languages = read(languagesFile, languagesFromTable) ?? []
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
    dataTypesAsWritten,
  }
}

/** A 0.92 site's `domains.toml`, or what is wrong with it. */
export function readLegacyDomains(file: string): {
  declarations: DomainDeclaration[]
  problems: string[]
} {
  try {
    return domainsFromTable(Bun.TOML.parse(readFileSync(file, 'utf8')) as Record<string, unknown>)
  } catch (error) {
    return { declarations: [], problems: [`invalid TOML: ${(error as Error).message}`] }
  }
}

/** A 0.92 site's webhook file, `schema/webhooks/<alias>.toml`. */
export function readLegacyWebhook(
  shown: string,
  file: string,
): { webhook?: WebhookDefinition; problems: string[] } {
  try {
    return webhookFromTable(shown, Bun.TOML.parse(readFileSync(file, 'utf8')) as Table)
  } catch (error) {
    return { problems: [`${shown}: invalid TOML: ${(error as Error).message}`] }
  }
}
