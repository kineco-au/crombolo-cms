/**
 * A content file written in TypeScript (story 504), from the data it holds:
 * the type and a block's type imported from their files, long text as a template
 * literal. Read back by `readContentDefinition`. See docs/bundles.md, "Content files".
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { CONTENT_MODULE, type ContentFileKind } from './content-definitions.ts'
import { DEFINITIONS_MODULE, type DefinedKind } from './definition.ts'
import {
  type ContentModule,
  DefinitionSyntaxError,
  type ObjectNode,
  parseContentModule,
  type ValueNode,
} from './definition-parse.ts'
import {
  type DefinitionPlaces,
  type Desired,
  type DesiredEntry,
  definitionWriting as W,
} from './definition-write.ts'

const HELPER: Readonly<Record<ContentFileKind, string>> = {
  page: 'page',
  element: 'element',
  media: 'media',
  folder: 'folder',
  dictionary: 'dictionary',
}

const TYPE_KIND: Partial<Record<ContentFileKind, DefinedKind>> = {
  page: 'page',
  element: 'block',
  media: 'media',
}

/** Text longer than this, or on several lines, is written between backticks. */
const LONG = 80

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const backticked = (text: string) =>
  `\`${text.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${')}\``

/** Where a content file's types and forms are kept. */
export type ContentPlaces = Pick<DefinitionPlaces, 'fileOf' | 'builtIns' | 'formFileOf'>

/**
 * A content file's text. `data` is what it holds; its `type` names the type, which
 * `places` finds the file of. A Library form element imports its form in place of
 * the type made from it (story 239).
 */
export function printContentFile(
  file: string,
  kind: ContentFileKind,
  data: Readonly<Record<string, unknown>>,
  places: ContentPlaces,
): string {
  const imports = new Map<string, string>([[HELPER[kind], CONTENT_MODULE]])
  /** A type by name, imported from its file or the package; undefined where it has none. */
  const typeName = (alias: string, takes: DefinedKind): Desired | undefined => {
    const own = places.fileOf(takes, alias)
    if (own) imports.set(alias, own)
    else if (places.builtIns.get(alias) === takes) imports.set(alias, DEFINITIONS_MODULE)
    else return undefined
    return { kind: 'name', name: alias }
  }
  const desired = (value: unknown, inValues: boolean): Desired => {
    if (Array.isArray(value))
      return { kind: 'list', items: value.map((item) => desired(item, inValues)) }
    if (isRecord(value)) {
      const keys = Object.keys(value)
      if (inValues && keys.length === 1 && typeof value.html === 'string') {
        imports.set('html', CONTENT_MODULE)
        return { kind: 'text', text: `html${backticked(value.html)}` }
      }
      const entries: DesiredEntry[] = keys.map((key) => {
        const v = value[key]
        // A block names its element type; a link stored as the editor keeps it does not.
        const block = inValues && key === 'type' && typeof v === 'string' && !('unique' in value)
        return {
          key,
          value: (block ? typeName(v, 'block') : undefined) ?? desired(v, inValues),
        }
      })
      return { kind: 'object', entries }
    }
    if (typeof value === 'string' && (value.length > LONG || value.includes('\n')))
      return { kind: 'text', text: backticked(value) }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    )
      return W.value(value)
    return W.value(String(value))
  }

  const { type, ...rest } = data
  let subject: string | undefined
  const takes = TYPE_KIND[kind]
  if (takes && typeof type === 'string') {
    const formFile = kind === 'element' ? places.formFileOf?.(type) : undefined
    if (typeName(type, takes)) subject = type
    else if (formFile) {
      imports.set(type, formFile)
      subject = type
    } else
      throw new Error(`"${type}" is not kept as a TypeScript file, so ${file} cannot import it`)
  }
  const item = desired(kind === 'dictionary' ? data : rest, false)
  // Only `values` holds blocks and rich text.
  if (item.kind === 'object')
    item.entries = item.entries.map((e) =>
      e.key === 'values' ? { ...e, value: desired(rest.values, true) } : e,
    )
  const helper = HELPER[kind]
  const call = subject
    ? `${helper}(${subject}, ${W.print(item, '', helper.length + subject.length + 17)})`
    : `${helper}(${W.print(item, '', helper.length + 16)})`
  return `${importLines(file, imports).join('\n')}\n\nexport default ${call}\n`
}

/** The package's modules first, then each file, its names sorted. */
function importLines(file: string, from: ReadonlyMap<string, string>): string[] {
  const byModule = new Map<string, string[]>()
  for (const [name, source] of from) {
    const module = source.startsWith('@') ? source : W.importPath(file, source)
    byModule.set(module, [...(byModule.get(module) ?? []), name])
  }
  const order = [...byModule.keys()].sort((a, b) =>
    a.startsWith('@') === b.startsWith('@') ? a.localeCompare(b) : a.startsWith('@') ? -1 : 1,
  )
  return order.map((module) => {
    const names = [...(byModule.get(module) as string[])].sort((a, b) =>
      a.localeCompare(b, 'en', { sensitivity: 'base' }),
    )
    const flat = `import { ${names.join(', ')} } from ${W.quoted(module)}`
    return flat.length <= 100
      ? flat
      : `import {\n${names.map((n) => `  ${n},\n`).join('')}} from ${W.quoted(module)}`
  })
}

/** A site's content files written in TypeScript, under `content/`. */
export function contentFilesIn(contentDir: string): string[] {
  if (!existsSync(contentDir)) return []
  return (readdirSync(contentDir, { recursive: true, encoding: 'utf8' }) as string[])
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
    .map((name) => join(contentDir, name))
    .sort()
}

type Edit = { start: number; end: number; text: string }

const parsed = (source: string): ContentModule | undefined => {
  try {
    return parseContentModule(source)
  } catch (error) {
    if (error instanceof DefinitionSyntaxError) return undefined
    throw error
  }
}

/** Each place a value names `alias`: a block's type. */
function nameSpans(node: ValueNode, alias: string, edits: Edit[], text: string): void {
  if (node.kind === 'name' && node.name === alias)
    edits.push({ start: node.start, end: node.end, text })
  else if (node.kind === 'array') for (const item of node.items) nameSpans(item, alias, edits, text)
  else if (node.kind === 'object')
    for (const e of node.entries) nameSpans(e.value, alias, edits, text)
}

/** Content files that import a type which moved or was renamed, following it (story 504). */
export function followingContent(
  contentDir: string,
  was: { file: string; alias: string },
  now: { file: string; alias: string },
): { file: string; next: string }[] {
  const out: { file: string; next: string }[] = []
  for (const file of contentFilesIn(contentDir)) {
    const source = readFileSync(file, 'utf8')
    const module = parsed(source)
    if (!module) continue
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
      if (module.subject?.name === was.alias)
        edits.push({ start: module.subject.start, end: module.subject.end, text: now.alias })
      nameSpans(module.argument, was.alias, edits, now.alias)
    }
    if (edits.length > 0) out.push({ file, next: W.applied(source, 0, source.length, edits) })
  }
  return out
}

const LANGUAGE = /^[a-z]{2}(-[a-z]{2,4})?$/i

/**
 * A content file with a property of `type` renamed: its own values, and a language's, a
 * segment's and an environment's, where the item is of that type, and a block's where the block is.
 * Undefined when it names none.
 */
export function renamedContentProperty(
  source: string,
  rename: { type: string; from: string; to: string },
): string | undefined {
  const module = parsed(source)
  if (!module) return undefined
  const edits: Edit[] = []
  const renameKeys = (node: ValueNode | undefined, cultures: boolean) => {
    if (node?.kind !== 'object') return
    for (const entry of node.entries) {
      const [alias = ''] = entry.key.split(/[#@]/)
      if (alias === rename.from)
        edits.push({
          start: entry.keySpan.start,
          end: entry.keySpan.end,
          text: W.keyText(`${rename.to}${entry.key.slice(alias.length)}`),
        })
      else if (cultures && LANGUAGE.test(entry.key)) renameKeys(entry.value, false)
    }
  }
  const valuesOf = (node: ObjectNode) => node.entries.find((e) => e.key === 'values')?.value
  const blocks = (node: ValueNode) => {
    if (node.kind === 'array') for (const item of node.items) blocks(item)
    else if (node.kind === 'object') {
      const type = node.entries.find((e) => e.key === 'type')?.value
      if (type?.kind === 'name' && type.name === rename.type) {
        renameKeys(valuesOf(node), false)
        const languages = node.entries.find((e) => e.key === 'languages')?.value
        if (languages?.kind === 'object')
          for (const each of languages.entries) renameKeys(each.value, false)
      }
      for (const entry of node.entries) blocks(entry.value)
    }
  }
  if (module.subject?.name === rename.type) renameKeys(valuesOf(module.argument), true)
  const values = valuesOf(module.argument)
  if (values) blocks(values)
  return edits.length > 0 ? W.applied(source, 0, source.length, edits) : undefined
}
