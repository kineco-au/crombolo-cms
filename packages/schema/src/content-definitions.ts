/**
 * A content file in TypeScript (story 504): a page, a Library element, a media
 * sidecar, a Library folder or the dictionary, read into the data its builders take
 * and never run. See docs/bundles.md, "Content files".
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { LIBRARY_FORM_PROPERTIES, libraryFormTypeAlias } from '@crombolo/core'
import { DEFINITIONS_MODULE } from './definition.ts'
import {
  type ContentModule,
  DefinitionSyntaxError,
  parseContentModule,
  parseDefinition,
  positionAt,
  type Span,
  type ValueNode,
} from './definition-parse.ts'
import { builtInDefinitions } from './load.ts'

/** Where the helpers a content file calls come from. */
export const CONTENT_MODULE = '@crombolo/crombolo/content'

export type ContentFileKind = 'page' | 'element' | 'media' | 'folder' | 'dictionary'

/** The helper each kind of file calls, and the kind of type it is written against. */
const HELPERS: Readonly<
  Record<ContentFileKind, { helper: string; type?: 'page' | 'block' | 'media'; keys: string[] }>
> = {
  page: {
    helper: 'page',
    type: 'page',
    keys: ['name', 'key', 'order', 'published', 'values'],
  },
  element: {
    helper: 'element',
    type: 'block',
    keys: ['name', 'key', 'order', 'published', 'values'],
  },
  media: { helper: 'media', type: 'media', keys: ['name', 'key', 'order', 'focalPoint', 'values'] },
  folder: { helper: 'folder', keys: ['name', 'key'] },
  dictionary: { helper: 'dictionary', keys: [] },
}

const TYPE_HELPERS: Readonly<Record<string, 'page' | 'block' | 'composition' | 'media'>> = {
  pageType: 'page',
  blockType: 'block',
  composition: 'composition',
  mediaType: 'media',
}

const LIBRARY_FORM_FIELDS = LIBRARY_FORM_PROPERTIES.map((p) => p.alias)

/** Each type file read once, for every content file that imports it. */
export type ContentTypeCache = Map<string, { helper: string; name: string } | null>

export interface ContentRead {
  data: Record<string, unknown>
  problems: { line: number; message: string }[]
  /** The line a key path (`['values', 'en-US', 'title']`) is written on. */
  locate(path: readonly string[]): number
}

const PATH = '\0'

/** Reads one content file into the data its builders take. */
export function readContentDefinition(
  file: string,
  source: string,
  kind: ContentFileKind,
  cache: ContentTypeCache = new Map(),
): ContentRead {
  const places = new Map<string, number>()
  const problems: ContentRead['problems'] = []
  const lineAt = (offset: number) => positionAt(source, offset).line
  const locate = (path: readonly string[]) => {
    for (let n = path.length; n >= 0; n--) {
      const found = places.get(path.slice(0, n).join(PATH))
      if (found !== undefined) return lineAt(found)
    }
    return 1
  }
  const problem = (span: Span, message: string) =>
    problems.push({ line: lineAt(span.start), message })
  let module: ContentModule
  try {
    module = parseContentModule(source)
  } catch (error) {
    if (!(error instanceof DefinitionSyntaxError)) throw error
    return { data: {}, problems: [{ line: error.line, message: error.message }], locate }
  }
  places.set('', module.statement.start)
  const imports = new Map<string, string>()
  for (const statement of module.imports)
    for (const name of statement.names) imports.set(name.name, statement.from)

  const wanted = HELPERS[kind]
  if (module.helper !== wanted.helper)
    problem(
      module.helperSpan,
      `this file is written with \`${wanted.helper}\`, not \`${module.helper}\``,
    )
  else if (imports.get(module.helper) !== CONTENT_MODULE)
    problem(module.helperSpan, `\`${module.helper}\` is imported from '${CONTENT_MODULE}'`)

  /**
   * The alias of an imported type, checked to be of the kind this place takes. Where
   * `form` allows, a form stands for the element type made from it (story 239).
   */
  const typeOf = (
    node: ValueNode,
    takes: 'page' | 'block' | 'media',
    form = false,
  ): string | undefined => {
    if (node.kind !== 'name') {
      problem(node, 'expected a type by name, imported at the top of the file')
      return undefined
    }
    const from = imports.get(node.name)
    if (from === undefined) {
      problem(node, `\`${node.name}\` is not imported`)
      return undefined
    }
    const noun =
      takes === 'block' ? (form ? 'a block type or a form' : 'a block type') : `a ${takes} type`
    if (from === DEFINITIONS_MODULE) {
      if (builtIns().get(node.name) === takes) return node.name
      problem(node, `\`${node.name}\` is not ${noun}`)
      return undefined
    }
    const target = from.startsWith('.') ? resolve(dirname(file), from) : undefined
    let found = target === undefined ? null : cache.get(target)
    if (target !== undefined && found === undefined) {
      found = null
      if (existsSync(target))
        try {
          const syntax = parseDefinition(readFileSync(target, 'utf8'))
          found = { helper: syntax.helper, name: syntax.name }
        } catch (error) {
          if (!(error instanceof DefinitionSyntaxError)) throw error
        }
      cache.set(target, found)
    }
    if (form && found?.helper === 'form' && found.name === node.name)
      return libraryFormTypeAlias({ alias: node.name })
    if (!found || found.name !== node.name || TYPE_HELPERS[found.helper] !== takes) {
      problem(node, `\`${node.name}\` is not ${noun} ${from} exports`)
      return undefined
    }
    return node.name
  }

  /** A value as the data holds it: an `html` text as `{ html }`, a block's type as its alias. */
  const plain = (node: ValueNode, path: string[], inValues: boolean): unknown => {
    places.set(path.join(PATH), node.start)
    switch (node.kind) {
      case 'string':
        return node.tag === 'html' ? { html: node.value } : node.value
      case 'number':
      case 'boolean':
        return node.value
      case 'null':
        return null
      case 'name':
        if (inValues && path.at(-1) === 'type') return typeOf(node, 'block')
        problem(
          node,
          `\`${node.name}\` is a name: in a content file only a block's \`type\` is imported`,
        )
        return undefined
      case 'array':
        return node.items.map((item, i) => plain(item, [...path, String(i)], inValues))
      case 'object': {
        const out: Record<string, unknown> = {}
        for (const entry of node.entries) {
          if (entry.getter) {
            problem(entry.keySpan, 'a content file holds no getters: write `key: value`')
            continue
          }
          places.set([...path, entry.key].join(PATH), entry.keySpan.start)
          const value = plain(entry.value, [...path, entry.key], inValues)
          if (value !== undefined) out[entry.key] = value
        }
        return out
      }
    }
  }

  const data: Record<string, unknown> = {}
  /** A Library form's values are the properties of the type made from its form. */
  let formValues = false
  if (module.subject) {
    places.set('type', module.subject.start)
    if (!wanted.type)
      problem(module.subject, `\`${wanted.helper}\` takes no type: \`${wanted.helper}({ … })\``)
    else {
      const alias = typeOf(module.subject, wanted.type, kind === 'element')
      if (alias !== undefined) data.type = alias
      if (alias !== undefined && alias !== module.subject.name) formValues = true
    }
  } else if (kind === 'page' || kind === 'element')
    problem(module.helperSpan, `an item names its type first: \`${wanted.helper}(type, { … })\``)

  if (kind === 'dictionary') {
    Object.assign(data, plain(module.argument, [], false))
    return { data, problems, locate }
  }
  for (const entry of module.argument.entries) {
    if (!wanted.keys.includes(entry.key)) {
      problem(
        entry.keySpan,
        entry.key === 'type' && wanted.type
          ? `the type is \`${wanted.helper}\`'s first argument: \`${wanted.helper}(type, { … })\``
          : `unknown key \`${entry.key}\`; expected one of ${wanted.keys.join(', ')}`,
      )
      continue
    }
    if (entry.getter) {
      problem(entry.keySpan, 'a content file holds no getters: write `key: value`')
      continue
    }
    places.set(entry.key, entry.keySpan.start)
    if (formValues && entry.key === 'values' && entry.value.kind === 'object')
      for (const field of entry.value.entries) {
        const alias = field.key.split('@')[0] as string
        if (!LIBRARY_FORM_FIELDS.includes(alias))
          problem(
            field.keySpan,
            `a Library form has no \`${alias}\`; expected one of ${LIBRARY_FORM_FIELDS.join(', ')}`,
          )
      }
    const value = plain(entry.value, [entry.key], entry.key === 'values')
    if (value !== undefined) data[entry.key] = value
  }
  return { data, problems, locate }
}

let builtInCache: Map<string, string> | undefined
const builtIns = () => {
  builtInCache ??= builtInDefinitions()
  return builtInCache
}
