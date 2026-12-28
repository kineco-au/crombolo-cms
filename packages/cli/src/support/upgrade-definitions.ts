/**
 * `crombolo upgrade definitions` (story 507): a site's TOML definitions, content and
 * templates converted to TypeScript in one step, checked before anything is written.
 * See docs/schema-as-code.md, "Converting a site".
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { MEMBER_TYPES_MESSAGE, OLD_LAYOUT_MESSAGE, quotedPath } from '@crombolo/core'
import { type CoreTables, connect, queryFor } from '@crombolo/data'
import {
  builtInDefinitions,
  CONTENT_HELPERS,
  type ContentFileKind,
  type ContentPlaces,
  type DefinedKind,
  definitionEdits,
  hashSchemaSet,
  hashSchemaSet092,
  loadSchemaDirectory,
  printContentFile,
  type SchemaContentType,
  type SchemaUpgradedFrom,
  type SetupWebhook,
  SiteFilesError,
  setupText,
  siteFiles,
} from '@crombolo/schema'
import { type CromboloConfig, setupWebhookOf } from '@crombolo/server'
import {
  type LegacySchema,
  readLegacyDomains,
  readLegacySchema,
  readLegacyWebhook,
} from './legacy-definitions.ts'
import { canonicalForm } from './upgrade-forms/canonical-form.ts'
import { loadWithFormsBefore } from './upgrade-forms/read-form-file.ts'
import { formFileText } from './upgrade-forms/write-form-file.ts'

export interface ConversionDirs {
  siteDir: string
  schemaDir: string
  componentsDir: string
}

/** A type file's 0.92 template lines: `components` and `default-component`. */
export interface TemplateLines {
  components: string[]
  defaultComponent?: string
}

/** A page whose stored template is not its type's default, as the database holds it. */
export interface PageOnTemplate {
  name: string
  type: string
  template: string
}

export interface ConversionReport {
  /** Types that allowed more than one template: the one kept, and the others moved aside. */
  severalTemplates: Array<{ type: string; kept: string; others: string[] }>
  /** Templates that drew more than one type, now shared, with the types they draw. */
  sharedTemplates: Array<{ file: string; types: string[] }>
  /** Pages that used a template other than their type's default. */
  pages: PageOnTemplate[]
  /** Whether `pages` came from the database; false when it could not be read. */
  pagesRead: boolean
  /** Templates the type could not be written into: no `PageProps` or `BlockProps` to type. */
  untyped: string[]
  /** Files whose comments, some or all, had no place in the new file. */
  commentsLeft: string[]
  /** Files already there, left as they are. */
  kept: string[]
  /** The hash 0.92 stored for the definitions and theirs now, when the two differ (story 539). */
  upgradedFrom?: SchemaUpgradedFrom
  /** How many data types were written with Umbraco 19's settings (story 630). */
  settings: number
  writes: string[]
  removes: string[]
}

const emptyReport = (pagesRead: boolean): ConversionReport => ({
  severalTemplates: [],
  sharedTemplates: [],
  pages: [],
  pagesRead,
  untyped: [],
  commentsLeft: [],
  kept: [],
  settings: 0,
  writes: [],
  removes: [],
})

export interface ConversionPlan {
  writes: Map<string, string>
  removes: string[]
  report: ConversionReport
  hash: { before: string; after: string }
}

export class ConversionError extends Error {}

/** What `siteFiles` writes, a set it refuses said as the conversion refused. */
function refusedAs<T>(write: () => T): T {
  try {
    return write()
  } catch (error) {
    if (error instanceof SiteFilesError)
      throw new ConversionError(`The definitions cannot be written in TypeScript: ${error.message}`)
    throw error
  }
}

const TEMPLATE_LINE = /^\s*(components|default-component)\s*=/

/** A type file without its template lines, and what they said. */
export function takeTemplateLines(text: string): { text: string; lines?: TemplateLines } {
  const kept: string[] = []
  let open = false
  let found = false
  for (const line of text.split('\n')) {
    if (open) {
      if (line.includes(']')) open = false
      continue
    }
    if (TEMPLATE_LINE.test(line)) {
      found = true
      const value = line.slice(line.indexOf('=') + 1)
      if (value.includes('[') && !value.includes(']')) open = true
      continue
    }
    kept.push(line)
  }
  if (!found) return { text }
  const root = Bun.TOML.parse(text) as Record<string, Record<string, unknown>>
  const table = root['content-type'] ?? {}
  const components = Array.isArray(table.components) ? (table.components as string[]) : []
  const defaultComponent =
    typeof table['default-component'] === 'string' ? table['default-component'] : undefined
  return {
    text: kept.join('\n'),
    lines: { components, ...(defaultComponent ? { defaultComponent } : {}) },
  }
}

/** A template's relative imports, written from where it will be. */
export function movedImports(source: string, from: string, to: string): string {
  if (dirname(from) === dirname(to)) return source
  return source.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?\/(?:(?!\2)[^\n])+)\2/g,
    (_all, lead: string, quote: string, spec: string) => {
      let next = relative(dirname(to), resolve(dirname(from), spec))
        .split(sep)
        .join('/')
      if (!next.startsWith('.')) next = `./${next}`
      return `${lead}${quotedPath(next, quote)}`
    },
  )
}

const IMPORT_STATEMENT = /^import[\s\S]*?\bfrom\s+(?:'[^'\n]+'|"[^"\n]+");?[ \t]*$/gm

/**
 * A template typed from its type, beside it (story 499): the type imported, and
 * `PageProps` or `BlockProps` given `typeof` it. Undefined when it names neither.
 */
export function typedTemplate(
  source: string,
  alias: string,
  kind: 'page' | 'block',
): string | undefined {
  if (source.includes(`./${alias}.type.ts'`)) return source
  const props = kind === 'page' ? 'PageProps' : 'BlockProps'
  const taken = new RegExp(`\\b${alias}\\b`).test(source)
  const name = taken ? `${alias}Type` : alias
  const replaced: string[] = []
  let typed = false
  const lines = source.split('\n')
  let inImport = false
  for (const [index, line] of lines.entries()) {
    if (/^import\b/.test(line)) inImport = !/from\s+(?:'[^'\n]+'|"[^"\n]+");?\s*$/.test(line)
    else if (inImport) {
      if (/from\s+(?:'[^'\n]+'|"[^"\n]+");?\s*$/.test(line)) inImport = false
    } else {
      const next = line
        .replace(new RegExp(`\\b${props}<([^<>]*)>`, 'g'), (_all, inner: string) => {
          replaced.push(...inner.split(/[^\w$]+/).filter(Boolean))
          return `${props}<typeof ${name}>`
        })
        .replace(new RegExp(`\\b${props}\\b(?!<)`, 'g'), `${props}<typeof ${name}>`)
      if (next !== line) typed = true
      lines[index] = next
    }
  }
  if (!typed) return undefined
  let text = lines.join('\n')
  // A generated interface the props were typed by goes when nothing else names it.
  for (const gone of new Set(replaced)) {
    const uses = text.match(new RegExp(`\\b${gone}\\b`, 'g'))?.length ?? 0
    if (uses !== 1) continue
    text = text.replace(
      /^import type \{([^}]*)\} from ((?:'[^'\n]+'|"[^"\n]+"));?\n/gm,
      (all, names: string, from: string) => {
        const list = names
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
        if (!list.includes(gone)) return all
        const left = list.filter((n) => n !== gone)
        return left.length > 0 ? `import type { ${left.join(', ')} } from ${from}\n` : ''
      },
    )
  }
  const line = `import type { ${taken ? `${alias} as ${name}` : alias} } from './${alias}.type.ts'`
  const statements = [...text.matchAll(IMPORT_STATEMENT)]
  const last = statements.at(-1)
  if (!last || last.index === undefined) return `${line}\n\n${text}`
  const at = last.index + last[0].length
  return `${text.slice(0, at)}\n${line}${text.slice(at)}`
}

/** The comment lines at the top of a TOML file, before anything else. */
function headComment(toml: string): string[] {
  const out: string[] = []
  for (const line of toml.split('\n')) {
    if (/^\s*#/.test(line)) out.push(line.replace(/^\s*#\s?/, ''))
    else if (line.trim() === '' && out.length === 0) continue
    else break
  }
  return out
}

/**
 * A TOML file's comments carried into its TypeScript: its first comment above the
 * export, and one above a property's table above that property's entry. Answers
 * whether any comment had no place.
 */
export function carryComments(toml: string, ts: string): { text: string; left: boolean } {
  const lines = toml.split('\n')
  const head = headComment(toml)
  let total = 0
  let placed = head.length
  for (const line of lines) if (/^\s*#/.test(line)) total++
  const byProperty = new Map<string, string[]>()
  let pending: string[] = []
  let table: string[] | undefined
  for (const [index, line] of lines.entries()) {
    if (index < head.length) continue
    if (/^\s*#/.test(line)) {
      pending.push(line.replace(/^\s*#\s?/, ''))
      continue
    }
    const header = /^\s*\[\[([\w.-]*property)\]\]/.exec(line)
    if (header) {
      table = pending
      pending = []
      continue
    }
    const alias = /^\s*alias\s*=\s*"([^"]+)"/.exec(line)
    if (alias && table) {
      const comment = [...table, ...pending]
      if (comment.length > 0) byProperty.set(alias[1] as string, comment)
      table = undefined
      pending = []
      continue
    }
    if (/^\s*\[/.test(line)) table = undefined
    if (line.trim() !== '') pending = []
  }
  let text = ts
  for (const [alias, comment] of byProperty) {
    const inline = new RegExp(`^([ \\t]*)(\\w+): \\{ (${alias}: \\{.*\\}) \\},$`, 'm')
    text = text.replace(
      inline,
      (_all, indent: string, key: string, entry: string) =>
        `${indent}${key}: {\n${indent}  ${entry},\n${indent}},`,
    )
    const at = new RegExp(`^([ \\t]*)${alias}: \\{`, 'm').exec(text)
    if (!at || at.index === undefined) continue
    const indent = at[1] as string
    text = `${text.slice(0, at.index)}${comment.map((c) => `${indent}// ${c}`.trimEnd()).join('\n')}\n${text.slice(at.index)}`
    placed += comment.length
  }
  if (head.length > 0) {
    const at = /^export const /m.exec(text)
    if (at?.index !== undefined)
      text = `${text.slice(0, at.index)}${head.map((c) => `// ${c}`.trimEnd()).join('\n')}\n${text.slice(at.index)}`
    else placed -= head.length
  }
  return { text, left: placed < total }
}

const tomlFilesIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.toml'))
        .map((e) => join(e.parentPath, e.name))
    : []

/** A page or block type's template in a 0.92 site, by the name it is listed under. */
function componentFile(componentsDir: string, name: string): string | undefined {
  for (const file of [join(componentsDir, `${name}.tsx`), join(componentsDir, name, 'page.tsx')])
    if (existsSync(file)) return file
  return undefined
}

function findByName(dir: string, name: string): string | undefined {
  if (!existsSync(dir)) return undefined
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true }))
    if (entry.isFile() && entry.name === `${name}.tsx`) return join(entry.parentPath, entry.name)
  return undefined
}

/** A type's template where a site without template lines keeps it. */
function templateByName(
  componentsDir: string,
  alias: string,
  element: boolean,
): string | undefined {
  if (element) return findByName(join(componentsDir, 'blocks'), alias)
  return findByName(join(componentsDir, 'pages'), alias) ?? componentFile(componentsDir, alias)
}

const CONTENT_KINDS: Array<{ dir: string; kind: ContentFileKind }> = [
  { dir: 'pages', kind: 'page' },
  { dir: 'library', kind: 'element' },
  { dir: 'media', kind: 'media' },
]

/** Where a site's definitions are read from, with the TOML type files' template lines taken off. */
function readStripped(dirs: ConversionDirs) {
  // Both folders are copied, as a TypeScript type in schema/ may import one in components/.
  const copy = mkdtempSync(join(tmpdir(), 'crombolo-upgrade-'))
  const mirror = (file: string) => join(copy, relative(dirs.siteDir, file))
  for (const dir of [dirs.schemaDir, dirs.componentsDir])
    if (existsSync(dir)) cpSync(dir, mirror(dir), { recursive: true })
  const schemaCopy = mirror(dirs.schemaDir)
  const lines = new Map<string, TemplateLines>()
  const sources = new Map<string, string>()
  for (const file of tomlFilesIn(join(schemaCopy, 'content-types'))) {
    const text = readFileSync(file, 'utf8')
    const taken = takeTemplateLines(text)
    if (taken.lines) {
      writeFileSync(file, taken.text)
      const alias = (Bun.TOML.parse(taken.text) as Record<string, Record<string, unknown>>)[
        'content-type'
      ]?.alias
      if (typeof alias === 'string') lines.set(alias, taken.lines)
    }
  }
  try {
    const loaded = readLegacySchema(schemaCopy)
    const real = (file: string) =>
      file.startsWith(copy) ? join(dirs.siteDir, relative(copy, file)) : file
    for (const [key, file] of loaded.files) {
      loaded.files.set(key, real(file))
      sources.set(real(file), readFileSync(real(file), 'utf8'))
    }
    return { loaded, lines, sources }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

/** The definitions as they would load from the written files, and their problems. */
function loadWritten(dirs: ConversionDirs, writes: ReadonlyMap<string, string>, removes: string[]) {
  const copy = mkdtempSync(join(tmpdir(), 'crombolo-upgrade-check-'))
  const mirror = (file: string) => join(copy, relative(dirs.siteDir, file))
  try {
    for (const dir of [dirs.schemaDir, dirs.componentsDir])
      if (existsSync(dir)) cpSync(dir, mirror(dir), { recursive: true })
    for (const file of removes) rmSync(mirror(file), { force: true })
    for (const [file, text] of writes) {
      mkdirSync(dirname(mirror(file)), { recursive: true })
      writeFileSync(mirror(file), text)
    }
    return loadWithFormsBefore({
      schemaDir: mirror(dirs.schemaDir),
      componentsDir: mirror(dirs.componentsDir),
    })
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}

/**
 * The data types still in the format before Umbraco 19's, each file changed in place
 * (story 630). Nothing where there are none, or where the files are yet to be moved into
 * this release's layout. `record` as for `planConversion`.
 */
export function planSettings(dirs: ConversionDirs, record = true): ConversionPlan {
  const report = emptyReport(true)
  const loaded = loadSchemaDirectory(dirs.schemaDir, { componentsDir: dirs.componentsDir })
  const writes = new Map<string, string>()
  const hash = hashSchemaSet(loaded.set)
  const plan = { writes, removes: [], report, hash: { before: hash, after: hash } }
  const was = loaded.hashAsWritten
  const toMove = loaded.problems.some((p) =>
    [OLD_LAYOUT_MESSAGE, MEMBER_TYPES_MESSAGE].includes(p.message),
  )
  if (was === undefined || toMove) return plan
  for (const model of loaded.set.dataTypes)
    for (const edit of definitionEdits(loaded, loaded.dirs, { kind: 'data', model }) ?? [])
      if (edit.next !== null) writes.set(edit.file, edit.next)
  report.settings = writes.size
  if (record) {
    const { version, urls, environments } = loaded.set
    const upgradedFrom = { hash: was, to: hash }
    const file = join(dirs.schemaDir, 'schema.ts')
    const text = existsSync(file) ? readFileSync(file, 'utf8') : undefined
    const settings = {
      version,
      ...(urls ? { urls } : {}),
      ...(environments ? { environments } : {}),
      upgradedFrom,
    }
    writes.set(
      file,
      setupText(file, text, { kind: 'site', settings }, { schemaDir: dirs.schemaDir }),
    )
    report.upgradedFrom = upgradedFrom
  }
  const after = loadWritten(dirs, writes, [])
  plan.hash.after = hashSchemaSet(after.set)
  if (
    after.problems.length > loaded.problems.length ||
    after.hashAsWritten ||
    plan.hash.after !== hash
  )
    throw new ConversionError(
      "The data types' settings could not be converted to the same schema, so nothing was written.",
    )
  report.writes = [...writes.keys()].map((f) => relative(dirs.siteDir, f)).sort()
  return plan
}

/**
 * What converting the site would write and remove, checked: nothing is written by
 * this. Refused when the written files would not load as the same schema.
 */
export function planConversion(
  dirs: ConversionDirs,
  pages: { read: boolean; templates: ReadonlyArray<PageOnTemplate> } = {
    read: false,
    templates: [],
  },
  /** Whether schema.ts records the hash 0.92 took: the site's own database holds it, a workspace's copy does not. */
  record092 = true,
): ConversionPlan {
  const report = emptyReport(pages.read)
  const content = join(dirs.siteDir, 'content')
  if (
    tomlFilesIn(dirs.schemaDir).length === 0 &&
    tomlFilesIn(content).length === 0 &&
    !existsSync(join(dirs.siteDir, 'domains.toml'))
  )
    return planSettings(dirs, record092)
  const { loaded, lines, sources } = readStripped(dirs)
  if (loaded.problems.length > 0)
    throw new ConversionError(
      `The site's definitions have problems, so nothing was converted: ${loaded.problems
        .map((p) => `${p.file} ${p.path}: ${p.message}`)
        .join('; ')}`,
    )
  const set = loaded.set
  // 0.92 hashed the template lines and a form's [[workflow]], which the database
  // keeps until its next sync: schema.ts says both, so production takes them as one.
  const was = hashSchemaSet092(
    { ...set, dataTypes: loaded.dataTypesAsWritten },
    lines,
    set.forms.map((form) => canonicalForm(form, 'workflow')),
  )
  const now = hashSchemaSet(set)
  if (record092 && was !== now) {
    set.upgradedFrom = { hash: was, to: now }
    report.upgradedFrom = set.upgradedFrom
  }
  const clashing = [...set.contentTypes, ...(set.mediaTypes ?? [])].filter((t) =>
    CONTENT_HELPERS.has(t.alias),
  )
  if (clashing.length > 0) {
    const one = clashing.length === 1
    throw new ConversionError(
      `${clashing.map((t) => `"${t.alias}"`).join(', ')} ${one ? 'is a name' : 'are names'} content files use, so ${one ? 'it' : 'they'} cannot be a type's: rename ${one ? 'it' : 'them'} in the back office, then convert`,
    )
  }
  const at = (path: string) => {
    if (path.startsWith('schema/')) return join(dirs.schemaDir, path.slice('schema/'.length))
    if (path.startsWith('components/'))
      return join(dirs.componentsDir, path.slice('components/'.length))
    return join(dirs.siteDir, path)
  }

  // Each type's template now: the default of its lines, else the file of its name.
  const templateOf = new Map<string, string>()
  const others = new Set<string>()
  for (const type of set.contentTypes) {
    const listed = lines.get(type.alias)
    if (listed && listed.components.length > 0) {
      const kept = listed.defaultComponent ?? (listed.components[0] as string)
      const file = componentFile(dirs.componentsDir, kept)
      if (file) templateOf.set(type.alias, file)
      const rest = listed.components.filter((c) => c !== kept)
      if (rest.length > 0) {
        report.severalTemplates.push({ type: type.alias, kept, others: rest })
        for (const name of rest) {
          const other = componentFile(dirs.componentsDir, name)
          if (other) others.add(other)
        }
      }
      for (const page of pages.templates)
        if (page.type === type.alias && page.template !== kept) report.pages.push(page)
      continue
    }
    const file = templateByName(dirs.componentsDir, type.alias, type.isElement)
    if (file) templateOf.set(type.alias, file)
  }
  const drawn = new Map<string, string[]>()
  for (const [alias, file] of templateOf) drawn.set(file, [...(drawn.get(file) ?? []), alias])

  const folderOf = (key: string, kindDir: string) => {
    const file = loaded.files.get(key)
    if (!file) return undefined
    const rel = relative(join(dirs.schemaDir, kindDir), dirname(file))
    return rel && !rel.startsWith('..') ? rel.split(sep).join('/') : undefined
  }
  const folders = {
    workflows: Object.fromEntries(
      (set.workflows ?? []).flatMap((w) => {
        const folder = folderOf(`workflow:${w.alias}`, 'workflows')
        return folder ? [[w.alias, folder]] : []
      }),
    ),
  }
  const webhooks = webhooksOf(dirs, set.contentTypes)
  const domainsFile = join(dirs.siteDir, 'domains.toml')
  const domains = existsSync(domainsFile) ? readLegacyDomains(domainsFile).declarations : []
  const options = (templates: Record<string, string>) => ({
    templates,
    scaffold: false,
    folders,
    webhooks: webhooks.list,
    ...(domains.length > 0 ? { domains } : {}),
  })

  // The places first, with every template a placeholder, then the templates written for them.
  const placeholders = Object.fromEntries([...templateOf.keys()].map((alias) => [alias, '']))
  const placed = refusedAs(() => siteFiles(set, options(placeholders)))
  const templateAt = new Map<string, string>()
  for (const file of placed)
    if (file.path.endsWith('.tsx')) templateAt.set(basename(file.path, '.tsx'), at(file.path))

  const writes = new Map<string, string>()
  const removes = new Set<string>()
  const templates: Record<string, string> = {}
  const sharedDir = join(dirs.componentsDir, 'shared')
  const sharedPath = (file: string) => {
    let path = join(sharedDir, basename(file))
    for (let n = 2; existsSync(path) && path !== file; n++)
      path = join(sharedDir, `${basename(file, '.tsx')}${n}.tsx`)
    return path
  }
  for (const [file, aliases] of drawn) {
    const source = readFileSync(file, 'utf8')
    if (aliases.length === 1) {
      const alias = aliases[0] as string
      const to = templateAt.get(alias) as string
      const element = set.contentTypes.find((t) => t.alias === alias)?.isElement ?? false
      const moved = movedImports(source, file, to)
      const typed = typedTemplate(moved, alias, element ? 'block' : 'page')
      const reExport =
        /^\s*(\/\*[\s\S]*?\*\/\s*)?export \{ default \} from (?:'[^'\n]+'|"[^"\n]+")\s*$/.test(
          source,
        )
      if (typed === undefined && !reExport) report.untyped.push(relative(dirs.siteDir, to))
      templates[alias] = typed ?? moved
      if (to !== file) removes.add(file)
      continue
    }
    const shared = sharedPath(file)
    writes.set(shared, movedImports(source, file, shared))
    if (shared !== file) removes.add(file)
    report.sharedTemplates.push({ file: relative(dirs.siteDir, shared), types: aliases })
    for (const alias of aliases) {
      const to = templateAt.get(alias) as string
      let spec = relative(dirname(to), shared).split(sep).join('/')
      if (!spec.startsWith('.')) spec = `./${spec}`
      templates[alias] =
        `/** Shared with ${aliases.filter((a) => a !== alias).join(', ')}: see ${spec}. */\nexport { default } from ${quotedPath(spec, `'`)}\n`
    }
  }
  for (const file of others) {
    if (drawn.has(file)) continue
    const shared = sharedPath(file)
    writes.set(shared, movedImports(readFileSync(file, 'utf8'), file, shared))
    if (shared !== file) removes.add(file)
  }

  const written = refusedAs(() => siteFiles(set, options(templates)))
  // Its forms as they were until 0.109.0, which `upgrade check --fix` then converts (story 751).
  const typeAt = new Map(
    written
      .filter((file) => file.path.endsWith('.type.ts'))
      .map((file) => [basename(file.path, '.type.ts'), at(file.path)]),
  )
  for (const form of set.forms) {
    const folder = folderOf(`form:${form.alias}`, 'forms')
    const path = ['components/forms', ...(folder ? [folder] : []), `${form.alias}.form.ts`].join(
      '/',
    )
    const text = refusedAs(() =>
      formFileText(at(path), form, {
        schemaDir: dirs.schemaDir,
        typeFile: (alias) => typeAt.get(alias),
      }),
    )
    written.push({ path, text })
  }
  const sourceOf = sourcesByPath(dirs, loaded, webhooks.files)
  for (const file of written) {
    const path = at(file.path)
    const toml =
      file.path === 'domains.ts' && domains.length > 0
        ? join(dirs.siteDir, 'domains.toml')
        : sourceOf(file.path)
    const pair = file.path === 'schema/schema.ts' && set.upgradedFrom !== undefined
    if (!toml && !file.path.endsWith('.tsx') && !isSettingsOrLanguages(file.path, dirs) && !pair)
      continue
    let text = file.text
    if (toml) {
      const carried = carryComments(sources.get(toml) ?? readFileSync(toml, 'utf8'), text)
      text = carried.text
      if (carried.left) report.commentsLeft.push(relative(dirs.siteDir, toml))
      removes.add(toml)
    }
    writes.set(path, text)
  }
  for (const name of ['schema.toml', 'languages.toml']) {
    const file = join(dirs.schemaDir, name)
    if (existsSync(file)) removes.add(file)
  }
  if (domains.length > 0) removes.add(join(dirs.siteDir, 'domains.toml'))

  // Content, typed against the definitions where they will be.
  const definitionAt = new Map<string, string>()
  const formAt = new Map<string, string>()
  for (const file of written)
    if (file.path.endsWith('.type.ts'))
      definitionAt.set(basename(file.path, '.type.ts'), at(file.path))
    else if (file.path.startsWith('components/forms/') && file.path.endsWith('.form.ts'))
      formAt.set(basename(file.path, '.form.ts'), at(file.path))
  const places: ContentPlaces = {
    builtIns: builtInDefinitions(),
    fileOf: (_kind: DefinedKind, alias: string) => definitionAt.get(alias),
    formFileOf: (alias: string) => formAt.get(alias),
  }
  const contentDir = join(dirs.siteDir, 'content')
  const contentFiles: Array<{ file: string; kind: ContentFileKind }> = []
  for (const { dir, kind } of CONTENT_KINDS)
    for (const file of tomlFilesIn(join(contentDir, dir)))
      contentFiles.push({ file, kind: basename(file) === '.folder.toml' ? 'folder' : kind })
  const dictionary = join(contentDir, 'dictionary.toml')
  if (existsSync(dictionary)) contentFiles.push({ file: dictionary, kind: 'dictionary' })
  for (const { file, kind } of contentFiles) {
    const to = file.replace(/\.toml$/, '.ts')
    writes.set(to, contentText(readFileSync(file, 'utf8'), to, kind, places))
    removes.add(file)
  }

  for (const file of [...writes.keys()])
    if (existsSync(file) && !removes.has(file) && !drawn.has(file)) {
      if (readFileSync(file, 'utf8') === writes.get(file)) writes.delete(file)
      else if (!file.endsWith('.tsx')) {
        report.kept.push(relative(dirs.siteDir, file))
        writes.delete(file)
      }
    }
  for (const file of writes.keys()) removes.delete(file)

  const after = loadWritten(dirs, writes, [...removes])
  const hashOf = (of: LegacySchema['set']) =>
    hashSchemaSet(
      of,
      of.forms.map((form) => canonicalForm(form)),
    )
  const hash = { before: hashOf(set), after: hashOf(after.set) }
  if (after.problems.length > 0)
    throw new ConversionError(
      `The converted definitions would not load, so nothing was written: ${after.problems
        .map((p) => `${p.file} ${p.path}: ${p.message}`)
        .join('; ')}`,
    )
  if (hash.before !== hash.after)
    throw new ConversionError(
      'The converted definitions would not be the same schema, so nothing was written.',
    )
  report.writes = [...writes.keys()].map((f) => relative(dirs.siteDir, f)).sort()
  report.removes = [...removes].map((f) => relative(dirs.siteDir, f)).sort()
  return { writes, removes: [...removes], report, hash }
}

const isSettingsOrLanguages = (path: string, dirs: ConversionDirs) =>
  (path === 'schema/schema.ts' && existsSync(join(dirs.schemaDir, 'schema.toml'))) ||
  (path === 'schema/languages.ts' && existsSync(join(dirs.schemaDir, 'languages.toml')))

/** Each written file's TOML source, by the written file's site path. */
function sourcesByPath(
  dirs: ConversionDirs,
  loaded: LegacySchema,
  webhookFiles: ReadonlyMap<string, string>,
): (path: string) => string | undefined {
  const out = new Map<string, string>()
  const toml = (file: string | undefined) => (file?.endsWith('.toml') ? file : undefined)
  const set = loaded.set
  const put = (path: string | undefined, file: string | undefined) => {
    if (path && toml(file) && existsSync(file as string)) out.set(path, file as string)
  }
  const typePath = (dir: string, alias: string, folder?: string) =>
    `components/${dir}/${folder ? `${folder}/` : ''}${alias}.type.ts`
  for (const t of set.dataTypes)
    put(typePath('data-types', t.alias, t.folder), loaded.files.get(`data-type:${t.alias}`))
  for (const t of set.mediaTypes ?? [])
    put(typePath('media-types', t.alias, t.folder), loaded.files.get(`media-type:${t.alias}`))
  for (const t of set.memberTypes ?? [])
    put(
      `schema/member-types/${t.folder ? `${t.folder}/` : ''}${t.alias}.type.ts`,
      loaded.files.get(`member-type:${t.alias}`),
    )
  for (const g of set.userGroups ?? [])
    put(`schema/user-groups/${g.alias}.ts`, loaded.files.get(`user-group:${g.alias}`))
  for (const [alias, file] of webhookFiles) put(`schema/webhooks/${alias}.ts`, file)
  const under = (key: string, kindDir: string, name: string) => {
    const file = loaded.files.get(key)
    if (!file) return
    const folder = relative(join(dirs.schemaDir, kindDir), dirname(file)).split(sep).join('/')
    put(`components/${kindDir}/${folder ? `${folder}/` : ''}${name}`, file)
  }
  for (const f of set.forms) under(`form:${f.alias}`, 'forms', `${f.alias}.form.ts`)
  for (const w of set.workflows ?? []) under(`workflow:${w.alias}`, 'workflows', `${w.alias}.ts`)
  put('schema/schema.ts', join(dirs.schemaDir, 'schema.toml'))
  put('schema/languages.ts', join(dirs.schemaDir, 'languages.toml'))
  // Document types: their written path is found by alias, wherever their kind puts them.
  for (const t of set.contentTypes) {
    const file = toml(loaded.files.get(t.alias))
    if (file) out.set(`type:${t.alias}`, file)
  }
  return (path: string) => {
    const type = /^components\/.+\/([^/]+)\.type\.ts$/.exec(path)?.[1]
    return out.get(path) ?? (type ? out.get(`type:${type}`) : undefined)
  }
}

/** The site's webhooks in TOML, as their TypeScript files say them. */
function webhooksOf(dirs: ConversionDirs, types: readonly SchemaContentType[]) {
  const list: SetupWebhook[] = []
  const files = new Map<string, string>()
  const byKey = new Map(types.flatMap((t) => (t.key ? [[t.key.toLowerCase(), t.alias]] : [])))
  for (const file of tomlFilesIn(join(dirs.schemaDir, 'webhooks'))) {
    const parsed = readLegacyWebhook(basename(file), file)
    if (!parsed.webhook)
      throw new ConversionError(`${relative(dirs.siteDir, file)}: ${parsed.problems.join('; ')}`)
    const aliases = parsed.webhook.contentTypeKeys.map((k) => byKey.get(k.toLowerCase()) ?? k)
    const setup = setupWebhookOf(parsed.webhook, aliases)
    list.push(setup)
    files.set(setup.alias, file)
  }
  return { list, files }
}

/** Writes a checked plan: every file written, then every file it replaces removed. */
export function applyConversion(plan: ConversionPlan): void {
  for (const [file, text] of plan.writes) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  for (const file of plan.removes) rmSync(file, { force: true })
  // A folder the removals emptied goes too, the folders above it as far as they empty.
  const folders = [...new Set(plan.removes.map((file) => dirname(file)))].sort(
    (a, b) => b.length - a.length,
  )
  for (let dir of folders)
    while (existsSync(dir) && readdirSync(dir).length === 0) {
      rmSync(dir, { recursive: true })
      dir = dirname(dir)
    }
}

/** A 0.92 page version's stored template, which 0.93's migration drops. */
type StoredTemplates = CoreTables & {
  document_version: CoreTables['document_version'] & { template_id: number | null }
}

/**
 * Each page's stored template, from the site's database opened read-only: what 0.92
 * chose per page. Unread when the database cannot be opened or is already migrated.
 */
export async function pagesOnTemplates(
  config: Pick<CromboloConfig, 'dialect' | 'sqliteFile'>,
): Promise<{ read: boolean; templates: PageOnTemplate[] }> {
  if (config.dialect === 'sqlite' && !existsSync(config.sqliteFile))
    return { read: false, templates: [] }
  let db: Awaited<ReturnType<typeof connect>>
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile, readOnly: true })
  } catch {
    return { read: false, templates: [] }
  }
  try {
    const t = db.dialect.boolValue(true) as boolean
    const f = db.dialect.boolValue(false) as boolean
    const rows = await queryFor<StoredTemplates>(db)
      .selectFrom('content_version as cv')
      .innerJoin('document_version as dv', 'dv.id', 'cv.id')
      .innerJoin('template as tp', 'tp.node_id', 'dv.template_id')
      .innerJoin('content as c', 'c.node_id', 'cv.node_id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('node as n', 'n.id', 'cv.node_id')
      .select(['n.text as name', 'ct.alias as type', 'tp.alias as template'])
      .where('cv.current', '=', t)
      .where('cv.workspace_id', 'is', null)
      .where('n.trashed', '=', f)
      .execute()
    return {
      read: true,
      templates: rows.map((r) => ({ name: r.name ?? '', type: r.type, template: r.template })),
    }
  } catch {
    return { read: false, templates: [] }
  } finally {
    await db.close()
  }
}

const MEDIA_KEYS = new Set(['type', 'name', 'key', 'order', 'focalPoint', 'values'])

/**
 * A content file's TOML as its TypeScript holds it: a TOML date as its ISO 8601 text,
 * and a media file's top-level key, which the TOML reader passed over, as a value.
 */
export function contentData(
  kind: ContentFileKind,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const out = isoDates(data) as Record<string, unknown>
  if (kind !== 'media') return out
  const values = { ...((out.values as Record<string, unknown> | undefined) ?? {}) }
  for (const [key, value] of Object.entries(out))
    if (!MEDIA_KEYS.has(key)) {
      values[key] ??= value
      delete out[key]
    }
  return Object.keys(values).length > 0 ? { ...out, values } : out
}

function isoDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(isoDates)
  if (value instanceof Date) return value.toISOString()
  if (value === null || typeof value !== 'object') return value
  if (Object.getPrototypeOf(value) !== Object.prototype) return String(value)
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, isoDates(v)]))
}

const FORM_TYPE = /^(.+)(?:Form|Element)$/

/** A content file's TOML as TypeScript at `to`, its head comment above the export. */
export function contentText(
  toml: string,
  to: string,
  kind: ContentFileKind,
  places: ContentPlaces,
): string {
  const data = contentData(kind, Bun.TOML.parse(toml) as Record<string, unknown>)
  // A Library form names its form, whose type was `<form>Element`, and `<form>Form` until 0.93.
  const type = data.type
  const form = kind === 'element' && typeof type === 'string' && FORM_TYPE.exec(type)?.[1]
  if (form && !places.fileOf('block', type as string) && places.formFileOf?.(form)) data.type = form
  const head = headComment(toml)
  const text = printContentFile(to, kind, data, places)
  return head.length > 0
    ? text.replace(
        /^export default /m,
        `${head.map((c) => `// ${c}`.trimEnd()).join('\n')}\nexport default `,
      )
    : text
}
