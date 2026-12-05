/**
 * Writes a site's set-up in TypeScript (story 502): a file that is there is changed
 * where it differs, so its comments and layout stay; one that is not is written new.
 * A name another file exports is imported from it. See docs/schema-as-code.md,
 * "Set-up in TypeScript".
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DEFINITIONS_MODULE } from './definition.ts'
import {
  DEFINITION_EXTENSION,
  type DefinitionModule,
  type DefinitionStatement,
  DefinitionSyntaxError,
  type ObjectNode,
  parseDefinitionModule,
  type ValueNode,
} from './definition-parse.ts'
import {
  DefinitionWriteError,
  type Desired,
  type Edit,
  Entries,
  definitionWriting as W,
} from './definition-write.ts'
import { builtInDefinitions, type LoadedSchema } from './load.ts'
import type { SchemaLanguage, SchemaUrls } from './model.ts'
import {
  BUILT_IN_GROUPS,
  isSetupFile,
  readSetupDefinition,
  SETUP_HELPERS,
  type SetupKind,
} from './setup-definitions.ts'
import type { SchemaUserGroup } from './user-groups.ts'

/** A webhook as its file says it: its types by alias, its key only where it is not derived. */
export interface SetupWebhook {
  alias: string
  key?: string
  name: string | null
  description: string | null
  url: string
  enabled: boolean
  events: readonly string[]
  contentTypes: readonly string[]
  workflows?: readonly string[]
  headers: Readonly<Record<string, string>>
  payload?: 'minimal' | 'crombolo'
}

export interface SetupDomain {
  node: string
  host: string
  culture?: string
  defaultCulture?: string
}

export type SetupValue =
  | {
      kind: 'site'
      settings: { version: string; urls?: SchemaUrls; environments?: readonly string[] }
    }
  | { kind: 'languages'; languages: readonly SchemaLanguage[] }
  | { kind: 'userGroup'; group: SchemaUserGroup }
  | { kind: 'webhook'; webhook: SetupWebhook }
  | { kind: 'domains'; domains: readonly SetupDomain[] }

export interface SetupPlaces {
  schemaDir: string
  /** The TypeScript file that defines a page type, block type or composition, when there is one. */
  typeFile?: (alias: string) => string | undefined
}

/** Where each set-up file is: its TOML name and its TypeScript one. */
export function setupPaths(
  kind: SetupKind,
  dirs: { schemaDir: string; siteDir: string },
  alias = '',
): { toml: string; ts: string } {
  const at = (dir: string, name: string) => ({
    toml: join(dir, `${name}.toml`),
    ts: join(dir, `${name}.ts`),
  })
  switch (kind) {
    case 'site':
      return at(dirs.schemaDir, 'schema')
    case 'languages':
      return at(dirs.schemaDir, 'languages')
    case 'userGroup':
      return at(join(dirs.schemaDir, 'user-groups'), alias)
    case 'webhook':
      return at(join(dirs.schemaDir, 'webhooks'), alias)
    case 'domains':
      return at(dirs.siteDir, 'domains')
  }
}

/**
 * The file a set-up change is written to: the TypeScript one where it is there, the
 * TOML one where that is there, and otherwise the form the site's types are in.
 */
export function setupTarget(
  paths: { toml: string; ts: string },
  typesInTypeScript: boolean,
): { file: string; typescript: boolean } {
  if (existsSync(paths.ts)) return { file: paths.ts, typescript: true }
  if (existsSync(paths.toml) || !typesInTypeScript) return { file: paths.toml, typescript: false }
  return { file: paths.ts, typescript: true }
}

const RESERVED = new Set(['do', 'if', 'in', 'for', 'let', 'new', 'try', 'var', 'case', 'enum'])

/** The name a language is exported as: `en-GB` → `enGB`. */
export function languageExportName(iso: string, taken: ReadonlySet<string> = new Set()): string {
  const [first = '', ...rest] = iso.split(/[^A-Za-z0-9]+/).filter(Boolean)
  let name = first.toLowerCase() + rest.join('')
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) || RESERVED.has(name)) name = `${name}Language`
  let n = 2
  const base = name
  while (taken.has(name)) name = `${base}${n++}`
  return name
}

const setupName = (name: string): Desired => ({ kind: 'name', name })
const names = (list: readonly string[]): Desired => ({ kind: 'list', items: list.map(setupName) })
const values = (list: readonly string[]): Desired => W.plain([...list])

function readModule(file: string): DefinitionModule | undefined {
  if (!existsSync(file)) return undefined
  try {
    return parseDefinitionModule(readFileSync(file, 'utf8'))
  } catch (error) {
    if (error instanceof DefinitionSyntaxError) return undefined
    throw error
  }
}

const isoOf = (statement: DefinitionStatement): string | undefined => {
  const entry = (statement.argument as ObjectNode).entries?.find((e) => e.key === 'iso')
  return entry?.value.kind === 'string' ? entry.value.value : undefined
}

/** The site's languages by ISO code, with the name each is exported as from `languages.ts`. */
function languageNames(schemaDir: string): { file: string; byIso: Map<string, string> } {
  const file = join(schemaDir, 'languages.ts')
  const module = readModule(file)
  if (!module)
    throw new DefinitionWriteError(
      "The site's languages are not in schema/languages.ts, and a file in TypeScript names a language by importing it from there.",
    )
  const byIso = new Map<string, string>()
  for (const statement of module.definitions) {
    const iso = isoOf(statement)
    if (iso) byIso.set(iso.toLowerCase(), statement.name)
  }
  return { file, byIso }
}

class Imports {
  readonly wanted = new Map<string, string>()

  constructor(helper: string) {
    this.wanted.set(helper, DEFINITIONS_MODULE)
  }

  add(name: string, from: string): string {
    this.wanted.set(name, from)
    return name
  }
}

function language(
  iso: string,
  places: SetupPlaces,
  imports: Imports,
  cache: { names?: ReturnType<typeof languageNames> },
) {
  cache.names ??= languageNames(places.schemaDir)
  const name = cache.names.byIso.get(iso.toLowerCase())
  if (!name) throw new DefinitionWriteError(`schema/languages.ts has no language ${iso} to import.`)
  return imports.add(name, cache.names.file)
}

function desiredGroup(group: SchemaUserGroup, places: SetupPlaces, imports: Imports): Desired {
  const cache = {}
  const owner = (alias: string) => {
    if (alias === group.alias) return alias
    if (BUILT_IN_GROUPS.includes(alias)) return imports.add(alias, DEFINITIONS_MODULE)
    const file = join(places.schemaDir, 'user-groups', `${alias}.ts`)
    if (!existsSync(file))
      throw new DefinitionWriteError(
        `"${group.alias}" cannot name "${alias}" as an owner: it is not kept as a TypeScript file, and a group names another by importing its file.`,
      )
    return imports.add(alias, file)
  }
  return new Entries()
    .set('name', group.name)
    .set('description', group.description)
    .set('icon', group.icon)
    .add('sections', values(group.sections))
    .add('permissions', values(group.permissions))
    .add(
      'languages',
      group.languages === 'all'
        ? W.value('all')
        : names(group.languages.map((iso) => language(iso, places, imports, cache))),
    )
    .add('owners', group.owners ? names(group.owners.map(owner)) : undefined, { getter: true })
    .object()
}

function desiredWebhook(webhook: SetupWebhook, places: SetupPlaces, imports: Imports): Desired {
  const shipped = builtInDefinitions()
  const type = (alias: string) => {
    const file = places.typeFile?.(alias)
    if (file) return imports.add(alias, file)
    const kind = shipped.get(alias)
    if (kind === 'page' || kind === 'block' || kind === 'composition')
      return imports.add(alias, DEFINITIONS_MODULE)
    throw new DefinitionWriteError(
      `"${webhook.alias}" cannot name "${alias}": it is not kept as a TypeScript file, and a webhook names a type by importing its file.`,
    )
  }
  const headers = Object.keys(webhook.headers).sort()
  return new Entries()
    .set('key', webhook.key)
    .set('name', webhook.name ?? undefined)
    .set('description', webhook.description ?? undefined)
    .set('url', webhook.url)
    .flag('enabled', webhook.enabled, true)
    .add('events', values(webhook.events))
    .some('contentTypes', names(webhook.contentTypes.map(type)) as Desired & { kind: 'list' })
    .some('workflows', values(webhook.workflows ?? []) as Desired & { kind: 'list' })
    .set('payload', webhook.payload === 'crombolo' ? 'crombolo' : undefined)
    .some(
      'headers',
      W.plain(Object.fromEntries(headers.map((h) => [h, webhook.headers[h]]))) as Desired & {
        kind: 'object'
      },
    )
    .object()
}

const domainTokens = (item: Desired): string[] =>
  item.kind === 'object'
    ? item.entries.flatMap((e) =>
        (e.key === 'host' || e.key === 'node') && e.value.kind === 'value'
          ? [`${e.key}:${String(e.value.value)}`]
          : [],
      )
    : []

function desiredDomains(
  domains: readonly SetupDomain[],
  places: SetupPlaces,
  imports: Imports,
): Desired {
  const cache = {}
  const lang = (iso: string | undefined) =>
    iso ? setupName(language(iso, places, imports, cache)) : undefined
  return {
    kind: 'list',
    match: domainTokens,
    items: domains.map((d) =>
      new Entries()
        .set('node', d.node)
        .set('host', d.host || undefined)
        .add('culture', lang(d.culture))
        .add('defaultCulture', lang(d.defaultCulture))
        .object(),
    ),
  }
}

function desiredSite(settings: Extract<SetupValue, { kind: 'site' }>['settings']): Desired {
  const hidden = settings.urls?.hideTopLevel !== false
  return new Entries()
    .set('version', settings.version)
    .add('urls', new Entries().set('hideTopLevel', settings.urls?.hideTopLevel ?? true).object(), {
      ...(hidden ? { implied: true } : {}),
    })
    .some('environments', values(settings.environments ?? []) as Desired & { kind: 'list' })
    .object()
}

function desiredLanguage(l: SchemaLanguage, fallback: string | undefined): Desired {
  return new Entries()
    .set('iso', l.iso)
    .set('name', l.name)
    .flag('default', l.default, false)
    .flag('mandatory', l.mandatory, false)
    .add('fallback', fallback ? setupName(fallback) : undefined)
    .object()
}

const exportNameOf = (value: SetupValue, previous: DefinitionStatement | undefined): string => {
  switch (value.kind) {
    case 'userGroup':
      return value.group.alias
    case 'webhook':
      return value.webhook.alias
    case 'site':
      return previous?.name ?? 'settings'
    case 'domains':
      return previous?.name ?? 'domains'
    case 'languages':
      return ''
  }
}

function lineStart(source: string, offset: number) {
  return source.lastIndexOf('\n', offset - 1) + 1
}
function lineEnd(source: string, offset: number) {
  const at = source.indexOf('\n', offset)
  return at === -1 ? source.length : at + 1
}

/** `languages.ts`: one export a language, each matched by its ISO code. */
function languagesText(
  file: string,
  previous: string | undefined,
  languages: readonly SchemaLanguage[],
) {
  const module = previous ? parseDefinitionModule(previous) : undefined
  const source = previous ?? ''
  const existing = new Map<string, DefinitionStatement>()
  for (const statement of module?.definitions ?? []) {
    const iso = isoOf(statement)
    if (iso) existing.set(iso.toLowerCase(), statement)
  }
  const taken = new Set(module?.definitions.map((d) => d.name))
  const nameOf = new Map<string, string>()
  for (const l of languages) {
    const name = existing.get(l.iso.toLowerCase())?.name ?? languageExportName(l.iso, taken)
    taken.add(name)
    nameOf.set(l.iso.toLowerCase(), name)
  }
  const desired = (l: SchemaLanguage) =>
    desiredLanguage(l, l.fallback ? nameOf.get(l.fallback.toLowerCase()) : undefined)
  const added = languages
    .filter((l) => !existing.has(l.iso.toLowerCase()))
    .map(
      (l) =>
        `export const ${nameOf.get(l.iso.toLowerCase())} = language(${W.print(desired(l), '', 22)})\n`,
    )
  const imports = new Imports(SETUP_HELPERS.languages)
  if (!module) return `${W.importLines(file, imports.wanted).join('\n')}\n\n${added.join('\n')}`
  const edits: Edit[] = []
  const kept = new Set(languages.map((l) => l.iso.toLowerCase()))
  for (const [iso, statement] of existing) {
    if (kept.has(iso)) {
      const l = languages.find((x) => x.iso.toLowerCase() === iso) as SchemaLanguage
      edits.push(...W.patcher(source, statement.argument).value(statement.argument, desired(l)))
      continue
    }
    const from = lineStart(source, statement.leading[0]?.start ?? statement.statement.start)
    let to = lineEnd(source, statement.statement.end)
    if (source.slice(to, lineEnd(source, to)).trim() === '') to = lineEnd(source, to)
    edits.push({ start: from, end: to, text: '' })
  }
  if (added.length > 0) {
    const end = source.length
    const gap = source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n'
    edits.push({ start: end, end, text: `${gap}${added.join('\n')}` })
  }
  edits.push(...W.importEdits(source, module.imports, file, file, imports.wanted))
  return W.applied(source, 0, source.length, edits)
}

/**
 * A set-up file's text in TypeScript, saying `value`: `previous` changed where it
 * differs, or a new file. Refused, with nothing written, when it would not read back.
 */
export function setupText(
  file: string,
  previous: string | undefined,
  value: SetupValue,
  places: SetupPlaces,
  shown = file,
): string {
  let text: string
  if (value.kind === 'languages') text = languagesText(file, previous, value.languages)
  else {
    const imports = new Imports(SETUP_HELPERS[value.kind])
    const desired =
      value.kind === 'site'
        ? desiredSite(value.settings)
        : value.kind === 'userGroup'
          ? desiredGroup(value.group, places, imports)
          : value.kind === 'webhook'
            ? desiredWebhook(value.webhook, places, imports)
            : desiredDomains(value.domains, places, imports)
    const module = previous ? parseDefinitionModule(previous) : undefined
    const statement = module?.definitions[0]
    const name = exportNameOf(value, statement)
    const helper = SETUP_HELPERS[value.kind]
    if (!module || !statement || !previous)
      text = `${W.importLines(file, imports.wanted).join('\n')}\n\nexport const ${name} = ${helper}(${W.print(desired, '', 0, true)})\n`
    else {
      const edits = W.patcher(previous, statement.argument).value(statement.argument, desired)
      if (statement.name !== name)
        edits.push({ start: statement.nameSpan.start, end: statement.nameSpan.end, text: name })
      edits.push(...W.importEdits(previous, module.imports, file, file, imports.wanted))
      text = W.applied(previous, 0, previous.length, edits)
    }
  }
  const builtInTypes = new Set(
    [...builtInDefinitions()]
      .filter(([, k]) => k === 'page' || k === 'block' || k === 'composition')
      .map(([alias]) => alias),
  )
  const read = readSetupDefinition(file, shown, text, value.kind, { builtInTypes })
  if (read.problems.length > 0)
    throw new DefinitionWriteError(
      `Nothing was written: ${shown} would not read back. ${read.problems.map((p) => p.message).join('; ')}`,
    )
  return text
}

/** Where a loaded site's set-up names its types, and whether its types are in TypeScript. */
export function setupPlacesOf(loaded: LoadedSchema): SetupPlaces & { typesInTypeScript: boolean } {
  return {
    schemaDir: loaded.dirs.schemaDir,
    typeFile: (alias) => {
      const file = loaded.files.get(alias)
      return file?.endsWith(DEFINITION_EXTENSION) ? file : undefined
    },
    typesInTypeScript: loaded.definitions.size > 0,
  }
}

/**
 * A set-up change as the file it goes to, with its text before and after: in
 * TypeScript where the file is, else the TOML the caller gives.
 */
export function setupEdit(
  paths: { toml: string; ts: string },
  places: SetupPlaces & { typesInTypeScript: boolean },
  value: SetupValue,
  toml: { current: string; next: string },
): { file: string; current: string; next: string; typescript: boolean } {
  const target = setupTarget(paths, places.typesInTypeScript)
  if (!target.typescript) return { file: target.file, ...toml, typescript: false }
  const current = existsSync(target.file) ? readFileSync(target.file, 'utf8') : ''
  return {
    file: target.file,
    current,
    next: setupText(target.file, current || undefined, value, places),
    typescript: true,
  }
}

/** Writes a set-up change to its file, in the form the file is in; answers the file. */
export function writeSetup(
  paths: { toml: string; ts: string },
  places: SetupPlaces & { typesInTypeScript: boolean },
  value: SetupValue,
  toml: () => string,
): string {
  const edit = setupEdit(paths, places, value, { current: '', next: '' })
  mkdirSync(dirname(edit.file), { recursive: true })
  writeFileSync(edit.file, edit.typescript ? edit.next : toml())
  return edit.file
}

function nameSpans(node: ValueNode, alias: string, into: Edit[], text: string): void {
  if (node.kind === 'name' && node.name === alias)
    into.push({ start: node.start, end: node.end, text })
  else if (node.kind === 'array') for (const item of node.items) nameSpans(item, alias, into, text)
  else if (node.kind === 'object')
    for (const e of node.entries) nameSpans(e.value, alias, into, text)
}

/**
 * The webhooks in TypeScript that import a type which moved or was renamed, following
 * it: each import's path and the name where it is used.
 */
export function followingSetup(
  schemaDir: string,
  was: { file: string; alias: string },
  now: { file: string; alias: string },
): { file: string; next: string }[] {
  const dir = join(schemaDir, 'webhooks')
  if (!existsSync(dir)) return []
  const out: { file: string; next: string }[] = []
  for (const name of readdirSync(dir).filter(isSetupFile).sort()) {
    const file = join(dir, name)
    const source = readFileSync(file, 'utf8')
    let module: DefinitionModule
    try {
      module = parseDefinitionModule(source)
    } catch (error) {
      if (error instanceof DefinitionSyntaxError) continue
      throw error
    }
    const edits: Edit[] = []
    for (const statement of module.imports) {
      if (!statement.from.startsWith('.')) continue
      if (resolve(dirname(file), statement.from) !== was.file) continue
      edits.push({
        start: statement.fromSpan.start,
        end: statement.fromSpan.end,
        text: W.quoted(W.importPath(file, now.file)),
      })
      if (was.alias === now.alias) continue
      for (const imported of statement.names)
        if (imported.name === was.alias)
          edits.push({ start: imported.span.start, end: imported.span.end, text: now.alias })
      for (const definition of module.definitions)
        nameSpans(definition.argument, was.alias, edits, now.alias)
    }
    if (edits.length > 0) out.push({ file, next: W.applied(source, 0, source.length, edits) })
  }
  return out
}
