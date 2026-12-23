/**
 * A whole site's definitions written as files in TypeScript (story 508), for a tool
 * that writes a site from outside this repository. Every place is worked out first,
 * since a definition names another by importing its file.
 */
import { join, relative, sep } from 'node:path'
import { BUILT_IN_MEDIA_TYPES } from '@crombolo/data'
import { builtInMediaTypeSchema } from './builtin.ts'
import type { DefinedKind } from './definition.ts'
import { DEFINITION_EXTENSION } from './definition-parse.ts'
import {
  type DefinitionPlaces,
  DefinitionWriteError,
  definitionPath,
  printDefinition,
} from './definition-write.ts'
import { DEFINED_KIND } from './kind-change.ts'
import { builtInDefinitions } from './load.ts'
import type { SchemaContentType, SchemaSet } from './model.ts'
import { blockScaffold, viewScaffold } from './scaffold.ts'
import {
  type SetupDomain,
  type SetupPlaces,
  type SetupValue,
  type SetupWebhook,
  setupPaths,
  setupText,
} from './setup-write.ts'
import { kindByUse } from './type-kind.ts'
import { type ValidateOptions, validateSchemaSet } from './validate.ts'

export interface SiteFilesOptions {
  /** A page or block type's template, by its alias; one not given is scaffolded, typed from its type. */
  templates?: Readonly<Record<string, string>>
  /** False writes no template a caller does not give, as for a type with no page of its own. */
  scaffold?: boolean
  /** The folder a form or workflow is kept in, under its kind's, by alias. */
  folders?: {
    forms?: Readonly<Record<string, string>>
    workflows?: Readonly<Record<string, string>>
  }
  /** Document types written as compositions; otherwise one another composes and with no template given is. */
  compositions?: readonly string[]
  /** The site's domains, `domains.ts` beside `schema/`. */
  domains?: readonly SetupDomain[]
  webhooks?: readonly SetupWebhook[]
  /** What `validateSchemaSet` is given. */
  validate?: ValidateOptions
  /** False writes a set without validating it first, as one exported from a database is. */
  check?: boolean
}

/** A file of the site, by its `/`-separated path from the site's folder. */
export interface SiteFile {
  path: string
  text: string
}

export class SiteFilesError extends Error {
  constructor(
    message: string,
    readonly problems: readonly { file: string; path: string; message: string }[] = [],
  ) {
    super(message)
    this.name = 'SiteFilesError'
  }
}

const ROOT = join(sep, 'site')
const SCHEMA = join(ROOT, 'schema')
const COMPONENTS = join(ROOT, 'components')
const KEYED: Record<DefinedKind, string> = {
  page: 'document',
  block: 'document',
  composition: 'document',
  form: 'document',
  data: 'data',
  media: 'media',
  member: 'member',
}

/**
 * Every file of `set`: page types, block types and compositions under `components/`,
 * each page and block type with its template; data, media and member types, the
 * settings, languages, user groups, webhooks, forms and workflows under `schema/`;
 * the domains beside it. Refused, with nothing written, where `validateSchemaSet`
 * finds a problem or a file would not read back.
 */
export function siteFiles(set: SchemaSet, options: SiteFilesOptions = {}): SiteFile[] {
  const problems = options.check === false ? [] : validateSchemaSet(set, options.validate)
  if (problems.length > 0)
    throw new SiteFilesError(
      `The set has ${problems.length} problem${problems.length === 1 ? '' : 's'}: ${problems
        .map((p) => `${p.file} ${p.path}: ${p.message}`)
        .join('; ')}`,
      problems,
    )
  const templates = options.templates ?? {}
  const told = new Set(options.compositions ?? [])
  const composed = new Set(set.contentTypes.flatMap((t) => t.compositions))
  const kindOf = (type: SchemaContentType): DefinedKind => {
    if (told.has(type.alias)) return 'composition'
    const kind = kindByUse(type, composed, (alias) => alias in templates)
    return DEFINED_KIND[kind]
  }
  const written: Array<{
    kind: DefinedKind
    model: SchemaContentType | SetDataType
    file: string
  }> = []
  const place = (kind: DefinedKind, model: SchemaContentType | SetDataType, folder?: string) =>
    written.push({
      kind,
      model,
      file: definitionPath(
        { componentsDir: COMPONENTS, schemaDir: SCHEMA },
        kind,
        model.alias,
        folder,
      ),
    })
  for (const type of set.contentTypes) {
    const kind = kindOf(type)
    place(kind, type, type.folder)
  }
  for (const type of set.dataTypes) place('data', type, type.folder)
  for (const type of set.mediaTypes ?? []) place('media', type, type.folder)
  for (const type of set.memberTypes ?? []) place('member', type)

  const files = new Map(written.map((w) => [`${KEYED[w.kind]}:${w.model.alias}`, w.file]))
  const places: DefinitionPlaces = {
    schemaDir: SCHEMA,
    componentsDir: COMPONENTS,
    builtIns: builtInDefinitions(),
    fileOf: (kind, alias) => files.get(`${KEYED[kind]}:${alias}`),
  }
  const out: SiteFile[] = []
  const add = (file: string, text: string) =>
    out.push({ path: relative(ROOT, file).split(sep).join('/'), text })
  for (const { kind, model, file } of written) {
    add(file, printDefinition(kind, model, file, places))
    if (kind !== 'page' && kind !== 'block') continue
    const type = model as SchemaContentType
    const template = `${file.slice(0, -DEFINITION_EXTENSION.length)}.tsx`
    const given = templates[type.alias]
    if (given === undefined && options.scaffold === false) continue
    add(
      template,
      given ??
        (kind === 'page'
          ? viewScaffold(type, { beside: true })
          : blockScaffold(type, { beside: true })),
    )
  }

  const setup: SetupPlaces = {
    schemaDir: SCHEMA,
    typeFile: (alias) => files.get(`document:${alias}`),
    fileText: (file) => out.find((f) => f.path === relative(ROOT, file).split(sep).join('/'))?.text,
  }
  const dirs = { schemaDir: SCHEMA, siteDir: ROOT, componentsDir: COMPONENTS }
  const write = (file: string, value: SetupValue) =>
    add(file, setupText(file, undefined, value, setup, relative(ROOT, file)))
  write(setupPaths('site', dirs).ts, {
    kind: 'site',
    settings: {
      version: set.version,
      ...(set.urls ? { urls: set.urls } : {}),
      ...(set.environments ? { environments: set.environments } : {}),
      ...(set.upgradedFrom ? { upgradedFrom: set.upgradedFrom } : {}),
    },
  })
  if (set.languages.length > 0)
    write(setupPaths('languages', dirs).ts, { kind: 'languages', languages: set.languages })
  for (const group of set.userGroups ?? [])
    write(setupPaths('userGroup', dirs, group.alias).ts, { kind: 'userGroup', group })
  for (const webhook of options.webhooks ?? [])
    write(setupPaths('webhook', dirs, webhook.alias).ts, { kind: 'webhook', webhook })
  for (const workflow of set.workflows ?? [])
    write(
      setupPaths('workflow', dirs, workflow.alias, options.folders?.workflows?.[workflow.alias]).ts,
      {
        kind: 'workflow',
        workflow,
      },
    )
  for (const form of set.forms ?? [])
    write(setupPaths('form', dirs, form.alias, options.folders?.forms?.[form.alias]).ts, {
      kind: 'form',
      form,
    })
  if (options.domains && options.domains.length > 0)
    write(setupPaths('domains', dirs).ts, { kind: 'domains', domains: options.domains })

  const seen = new Set<string>()
  for (const file of out) {
    if (seen.has(file.path))
      throw new DefinitionWriteError(`Two definitions would be written to ${file.path}.`)
    seen.add(file.path)
  }
  return out
}

type SetDataType = SchemaSet['dataTypes'][number]

/**
 * The media types a new site owns as files: Umbraco's Video, Audio, Article and
 * Vector Graphics, keyed as Umbraco keys them, each `components/media-types/<alias>.type.ts`.
 */
export function siteMediaTypeFiles(): Record<string, string> {
  const places: DefinitionPlaces = {
    schemaDir: SCHEMA,
    componentsDir: COMPONENTS,
    builtIns: builtInDefinitions(),
    fileOf: () => undefined,
  }
  const files: Record<string, string> = {}
  for (const def of BUILT_IN_MEDIA_TYPES.filter((t) => !t.system)) {
    const file = definitionPath(places, 'media', def.alias)
    files[relative(ROOT, file).split(sep).join('/')] = printDefinition(
      'media',
      builtInMediaTypeSchema(def),
      file,
      places,
    )
  }
  return files
}
