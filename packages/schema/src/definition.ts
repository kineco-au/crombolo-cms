/**
 * A definition file's syntax → the tables the model is built from. A reference
 * is an imported name, followed to the file it names and checked by kind.
 */
import { existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import {
  DEFINITION_EXTENSION,
  type DefinitionSyntax,
  DefinitionSyntaxError,
  EXTENSION_FIELD_HELPER,
  type ExtensionFieldNode,
  type ImportNode,
  type ObjectNode,
  parseDefinition,
  positionAt,
  type Span,
  type ValueNode,
} from './definition-parse.ts'
import { EXTENSION_FIELD_TYPE, NOT_FOR_FIELDS } from './form-types.ts'
import type { SchemaContentType, SchemaDataType, SchemaProblem, SchemaTypeKind } from './model.ts'
import { TYPE_KIND_FILES } from './model.ts'
import {
  AREA_KEYS,
  BLOCK_KEYS,
  CLEANUP_KEYS,
  contentTypeFromTable,
  DATA_TYPE_KEYS,
  dataTypeFromTable,
  GROUP_KEYS,
  MEDIA_TYPE_KEYS,
  MEMBER_TYPE_KEYS,
  type ParseResult,
  PROPERTY_KEYS,
  TAB_KEYS,
  TYPE_KEYS,
} from './parse.ts'
import { FORM_FIELD_KEYS } from './parse-form-types.ts'
import { Reader, type Table } from './reader.ts'

export type DefinedKind = 'page' | 'block' | 'composition' | 'form' | 'data' | 'media' | 'member'

/** Where the helpers and the built-in data types are imported from. */
export const DEFINITIONS_MODULE = '@crombolo/crombolo/schema'

/** The function a definition calls, by what it defines. */
export const DEFINITION_HELPERS: Record<DefinedKind, string> = {
  page: 'pageType',
  block: 'blockType',
  composition: 'composition',
  form: 'formType',
  data: 'dataType',
  media: 'mediaType',
  member: 'memberType',
}

const NOUN: Record<DefinedKind, { one: string; many: string }> = {
  page: { one: 'a page type', many: 'page types' },
  block: { one: 'a block type', many: 'block types' },
  composition: { one: 'a composition', many: 'compositions' },
  form: { one: "a form's type", many: "forms' types" },
  data: { one: 'a data type', many: 'data types' },
  media: { one: 'a media type', many: 'media types' },
  member: { one: 'a member type', many: 'member types' },
}

/** One definition file, read and not yet turned into the model. */
export interface DefinitionFile {
  /** Where it is on disk. */
  file: string
  /** How it is named in a problem: `components/content-types/blog/blogPost.type.ts`. */
  shown: string
  source: string
  syntax: DefinitionSyntax
  kind: DefinedKind
  alias: string
  /** The folders between the kind's folder and the file, `A/B`. */
  folder?: string
}

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const camel = (key: string) => key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

/** A file's `properties`, `tabs`, `blocks` are the tables' `property`, `tab`, `block`. */
const PLURAL: Record<string, string> = {
  property: 'properties',
  group: 'groups',
  tab: 'tabs',
  block: 'blocks',
  area: 'areas',
  page: 'pages',
  field: 'fields',
  rule: 'rules',
  handler: 'handlers',
  stage: 'stages',
}
const written = (keys: readonly string[], without: readonly string[] = []) =>
  keys.filter((k) => !without.includes(k)).map((k) => PLURAL[k] ?? camel(k))

/** What the file's name and its folder already say. */
const SAID_ELSEWHERE: Record<string, string> = {
  alias: 'the name the definition is exported as is its alias',
  isElement: 'the call says it: a block type is made with `blockType`',
  components: "a type's template is the file of its name beside it",
  defaultComponent: "a type's template is the file of its name beside it",
}
const FOLDER_SAID = 'the folder the file is in is its folder'

const PAGE_ONLY = [
  'allowAtRoot',
  'allowChildren',
  'collection',
  'cleanup',
  'siteSearch',
  'siteSettings',
  'seo',
]
const SHAPE = ['properties', 'groups', 'tabs']
const DROPPED = ['alias', 'is-element']
const COMMON = written(TYPE_KEYS, [...DROPPED, 'folder', 'allow-in-library']).filter(
  (k) => !PAGE_ONLY.includes(k),
)

const TYPE_KEYS_FOR: Record<Exclude<DefinedKind, 'data'>, string[]> = {
  page: [...COMMON, ...PAGE_ONLY, ...SHAPE],
  block: [...COMMON, 'allowInLibrary', ...SHAPE],
  composition: [...COMMON, ...SHAPE],
  form: [
    ...COMMON.filter((k) => !k.startsWith('variesBy')),
    'minimumSubmitSeconds',
    'maxEntries',
    'requiresApproval',
    'properties',
  ],
  media: [...written(MEDIA_TYPE_KEYS, [...DROPPED, 'folder']), ...SHAPE],
  member: [...written(MEMBER_TYPE_KEYS, [...DROPPED, 'folder']), ...SHAPE],
}
const PROPERTY = written(PROPERTY_KEYS, ['alias'])
/** `extension` is said by the field's `type`. */
const FORM_FIELD = written(FORM_FIELD_KEYS, ['extension'])
/** What a property may say, and why each thing it may not is refused. */
const PROPERTY_FOR = {
  form: {
    allowed: [
      ...PROPERTY.filter((k) => !(NOT_FOR_FIELDS as readonly string[]).includes(k)),
      ...FORM_FIELD,
    ],
    said: Object.fromEntries(NOT_FOR_FIELDS.map((k) => [k, `\`${k}\` is not for a form's type`])),
  },
  other: {
    allowed: PROPERTY,
    said: Object.fromEntries(
      FORM_FIELD.map((k) => [k, `\`${k}\` is for a form's type, made with \`formType\``]),
    ),
  },
} as const
const GROUP = written(GROUP_KEYS)
const TAB = written(TAB_KEYS)
const CLEANUP = written(CLEANUP_KEYS)
const DATA_TYPE = written(DATA_TYPE_KEYS, ['alias', 'folder'])
// A block's `group` is the name of the group it is listed under, one text, not a list.
const BLOCK = written(BLOCK_KEYS).map((k) => (k === 'groups' ? 'group' : k))
const AREA = written(AREA_KEYS)
/** Written as a getter, always: the one place a definition may name itself. */
const GETTERS = ['allowChildren']
const ALLOWANCE = ['element', 'group', 'min', 'max']

/** The kind of type each kind of definition makes. */
export const SCHEMA_KIND: Record<Exclude<DefinedKind, 'data'>, SchemaTypeKind> = {
  page: 'document',
  block: 'document',
  composition: 'document',
  form: 'document',
  media: 'media',
  member: 'member',
}

/** What a type's `compositions` and `allowChildren` take, by its kind. */
const COMPOSES: Record<Exclude<DefinedKind, 'data'>, DefinedKind> = {
  page: 'composition',
  block: 'composition',
  composition: 'composition',
  form: 'composition',
  media: 'media',
  member: 'member',
}

/**
 * Whether a definition made with `by` may name one of `kind` where it takes `takes`. A page or
 * block type may be composed, as Umbraco allows (stories 507, 904), though not by a form's type.
 */
export const mayName = (
  by: DefinedKind | undefined,
  takes: DefinedKind,
  kind: DefinedKind | undefined,
): boolean =>
  kind === takes ||
  (takes === 'composition' && by !== 'form' && (kind === 'page' || kind === 'block'))

export interface ReadDefinition {
  definition?: DefinitionFile
  problems: SchemaProblem[]
}

/** The kinds `components/content-types/` holds, told apart by their call (story 520). */
export const CONTENT_KINDS: readonly DefinedKind[] = ['page', 'block', 'composition', 'form']

const listed = (kinds: readonly DefinedKind[], say: (kind: DefinedKind) => string) =>
  kinds.length === 1
    ? say(kinds[0] as DefinedKind)
    : `${kinds.slice(0, -1).map(say).join(', ')} or ${say(kinds.at(-1) as DefinedKind)}`

/**
 * Reads one file as a definition of a kind its folder holds: the kind its call makes,
 * where the folder holds several. `hint` is said after a file that is not one at all.
 */
export function readDefinition(
  file: string,
  shown: string,
  source: string,
  holds: DefinedKind | readonly DefinedKind[],
  options: { folder?: string; hint?: string } = {},
): ReadDefinition {
  const kinds: readonly DefinedKind[] = typeof holds === 'string' ? [holds] : holds
  let syntax: DefinitionSyntax
  try {
    syntax = parseDefinition(source)
  } catch (error) {
    if (!(error instanceof DefinitionSyntaxError)) throw error
    return {
      problems: [
        {
          file: shown,
          path: '',
          message: `not a definition: ${error.message}${options.hint ? `. ${options.hint}` : ''}`,
          line: error.line,
        },
      ],
    }
  }
  const problems: SchemaProblem[] = []
  const at = (span: Span, message: string) =>
    problems.push({ file: shown, path: '', message, line: positionAt(source, span.start).line })
  const kind = (Object.keys(DEFINITION_HELPERS) as DefinedKind[]).find(
    (k) => DEFINITION_HELPERS[k] === syntax.helper,
  )
  const made =
    kinds.length === 1
      ? `${NOUN[kinds[0] as DefinedKind].one} is made with \`${DEFINITION_HELPERS[kinds[0] as DefinedKind]}\``
      : `a definition here is made with ${listed(kinds, (k) => `\`${DEFINITION_HELPERS[k]}\``)}`
  if (!kind) at(syntax.helperSpan, `\`${syntax.helper}\` does not make a definition: ${made}`)
  else if (!kinds.includes(kind))
    at(
      syntax.helperSpan,
      `\`${syntax.helper}\` makes ${NOUN[kind].one}, and this folder holds ${listed(kinds, (k) => NOUN[k].many)}: ${kinds.length === 1 ? `${made}, or move the file` : 'move the file'}`,
    )
  const from = syntax.imports.find((i) => i.names.some((n) => n.name === syntax.helper))
  if (kind && from?.from !== DEFINITIONS_MODULE)
    at(syntax.helperSpan, `\`${syntax.helper}\` is imported from '${DEFINITIONS_MODULE}'`)
  const named = basename(file).slice(0, -DEFINITION_EXTENSION.length)
  if (syntax.name !== named)
    at(
      syntax.nameSpan,
      `exports \`${syntax.name}\` from a file named ${basename(file)}: a definition's file is named for it`,
    )
  if (problems.length > 0) return { problems }
  return {
    definition: {
      file,
      shown,
      source,
      syntax,
      kind: kind as DefinedKind,
      alias: syntax.name,
      ...(options.folder ? { folder: options.folder } : {}),
    },
    problems,
  }
}

/** What a reference is looked up in. */
export interface DefinitionIndex {
  /** Every definition that was read, by its path on disk. */
  byFile: ReadonlyMap<string, DefinitionFile>
  /** Files that are there and could not be read, which have their own problem. */
  unread: ReadonlySet<string>
  /** What needs no file and is imported from the package, with the kind of each. */
  builtIns: ReadonlyMap<string, DefinedKind>
}

/** What a shaper needs of the file it reads: where it is, its text and its imports. */
export interface ShapedFile {
  file: string
  shown: string
  source: string
  /** The name the file exports, which may name itself. */
  alias: string
  syntax: { imports: readonly ImportNode[] }
}

/** Turns a file's objects into the model's tables, keeping where each line was written. */
export class TableShaper {
  readonly problems: SchemaProblem[] = []
  /** Each table path given to the model's builder, with where it was written. */
  private readonly places = new Map<string, { span: Span; shown: string }>()
  /** Each imported name, with the path it is imported from. */
  protected readonly imports = new Map<string, string>()

  constructor(
    protected readonly def: ShapedFile,
    /** The keys written as getters, so that a definition may name itself. */
    private readonly getters: readonly string[] = GETTERS,
  ) {
    for (const statement of def.syntax.imports)
      for (const name of statement.names) this.imports.set(name.name, statement.from)
  }

  /** Whether a file an import names is not on the site at all (story 550). */
  protected absent(file: string): boolean {
    return !existsSync(file)
  }

  /** The problem for an import of a file the site does not have. */
  protected missing(node: ValueNode, shown: string, from: string): void {
    this.problem(node, shown, `imports ${from}, which this site does not have`)
  }

  problem(span: Span, shown: string, message: string): void {
    this.problems.push({
      file: this.def.shown,
      path: shown,
      message,
      line: positionAt(this.def.source, span.start).line,
    })
  }

  place(path: string, span: Span, shown: string): void {
    this.places.set(path, { span, shown })
  }

  /** A problem the model's builder found, said where the file says it. */
  located(problem: SchemaProblem): SchemaProblem {
    let path = problem.path
    for (;;) {
      const found = this.places.get(path)
      if (found) {
        const rest = problem.path
          .slice(path.length)
          .replace(/^\./, '')
          .split('.')
          .map((part) => PLURAL[part] ?? camel(part))
          .join('.')
        return {
          file: this.def.shown,
          path: rest.startsWith('[')
            ? `${found.shown}${rest}`
            : [found.shown, rest].filter(Boolean).join('.'),
          message: problem.message,
          line: positionAt(this.def.source, found.span.start).line,
        }
      }
      const cut = Math.max(path.lastIndexOf('.'), path.lastIndexOf('['))
      if (cut <= 0) return { ...problem, file: this.def.shown }
      path = path.slice(0, cut)
    }
  }

  object(node: ValueNode, shown: string): ObjectNode | undefined {
    if (node.kind === 'object') return node
    this.problem(node, shown, 'expected an object, `{ … }`')
    return undefined
  }

  list(node: ValueNode, shown: string): ValueNode[] {
    if (node.kind === 'array') return node.items
    this.problem(node, shown, 'expected a list, `[ … ]`')
    return []
  }

  /** A value with no reference in it, as plain data. */
  plain(node: ValueNode, shown: string): unknown {
    switch (node.kind) {
      case 'string':
      case 'number':
      case 'boolean':
        return node.value
      case 'null':
        return null
      case 'name':
        this.problem(
          node,
          shown,
          `\`${node.name}\` is a name, and this takes a value: a name stands only where a type is referred to`,
        )
        return undefined
      case 'extensionField':
        this.problem(node, shown, `\`${EXTENSION_FIELD_HELPER}\` is a form's field's \`type\``)
        return undefined
      case 'array':
        return node.items.map((item, i) => this.plain(item, `${shown}[${i}]`))
      case 'object':
        return Object.fromEntries(
          node.entries.map((e) => [e.key, this.plain(e.value, `${shown}.${e.key}`)]),
        )
    }
  }

  /**
   * An object's lines into a table, key by key. `special` handles the keys
   * that are not plain values; the rest are copied under the tables' names.
   */
  table(
    node: ObjectNode,
    allowed: readonly string[],
    path: string,
    shown: string,
    special: Record<string, (value: ValueNode, at: string, to: string) => unknown> = {},
    said: Record<string, string> = {},
  ): Table {
    const out: Table = {}
    this.place(path, node, shown)
    for (const entry of node.entries) {
      const at = shown ? `${shown}.${entry.key}` : entry.key
      if (!allowed.includes(entry.key)) {
        this.problem(
          entry.keySpan,
          at,
          said[entry.key] ?? `unknown key; expected one of ${allowed.join(', ')}`,
        )
        continue
      }
      if (!!entry.getter !== this.getters.includes(entry.key)) {
        this.problem(
          entry.keySpan,
          at,
          entry.getter
            ? `only ${this.getters.map((k) => `\`${k}\``).join(' and ')} is written as a getter: write \`${entry.key}: …\``
            : `\`${entry.key}\` is written as a getter, so that a definition may name itself: \`get ${entry.key}() { return [ … ] }\``,
        )
        continue
      }
      const name = Object.entries(PLURAL).find(([, many]) => many === entry.key)?.[0]
      const key = name ?? kebab(entry.key)
      const to = path ? `${path}.${key}` : key
      this.place(to, entry.value, at)
      const handler = special[entry.key]
      const value = handler ? handler(entry.value, at, to) : this.plain(entry.value, at)
      if (value !== undefined) out[key] = value
    }
    return out
  }

  tables(
    node: ValueNode,
    path: string,
    shown: string,
    each: (item: ObjectNode, path: string, shown: string) => Table,
  ): Table[] {
    return this.list(node, shown).flatMap((item, i) => {
      const object = this.object(item, `${shown}[${i}]`)
      return object ? [each(object, `${path}[${i}]`, `${shown}[${i}]`)] : []
    })
  }
}

class Shaper extends TableShaper {
  constructor(
    private readonly type: DefinitionFile,
    private readonly index: DefinitionIndex,
  ) {
    super(type)
  }

  /** The alias an imported name stands for, checked to be of the kind this place takes. */
  reference(
    node: ValueNode,
    shown: string,
    takes: DefinedKind,
    options: { self?: boolean } = {},
  ): string | undefined {
    if (node.kind !== 'name') {
      this.problem(
        node,
        shown,
        `expected ${NOUN[takes].one} by name, imported at the top of the file`,
      )
      return undefined
    }
    const from = this.imports.get(node.name)
    if (from === undefined && options.self && node.name === this.def.alias) return this.def.alias
    if (from === undefined) {
      this.problem(node, shown, `\`${node.name}\` is not imported`)
      return undefined
    }
    if (from === DEFINITIONS_MODULE) {
      if (mayName(this.type.kind, takes, this.index.builtIns.get(node.name))) return node.name
      this.problem(node, shown, `\`${node.name}\` is not ${NOUN[takes].one}`)
      return undefined
    }
    if (!from.startsWith('.')) {
      this.problem(
        node,
        shown,
        `\`${node.name}\` comes from '${from}': a definition is imported by its file's path, and a built-in from '${DEFINITIONS_MODULE}'`,
      )
      return undefined
    }
    const target = resolve(dirname(this.def.file), from)
    if (this.index.unread.has(target)) return node.name
    const other = this.index.byFile.get(target)
    if (!other && this.absent(target)) {
      this.missing(node, shown, from)
      return undefined
    }
    if (!other) {
      this.problem(node, shown, `\`${node.name}\` comes from ${from}, which is not a definition`)
      return undefined
    }
    if (other.alias !== node.name) {
      this.problem(node, shown, `${from} exports \`${other.alias}\`, not \`${node.name}\``)
      return undefined
    }
    if (!mayName(this.type.kind, takes, other.kind)) {
      this.problem(
        node,
        shown,
        `\`${node.name}\` is ${NOUN[other.kind].one}, and this takes ${NOUN[takes].many}`,
      )
      return undefined
    }
    return other.alias
  }

  references(
    node: ValueNode,
    shown: string,
    takes: DefinedKind,
    options: { self?: boolean } = {},
  ): string[] {
    return this.list(node, shown).flatMap((item, i) => {
      const alias = this.reference(item, `${shown}[${i}]`, takes, options)
      return alias === undefined ? [] : [alias]
    })
  }

  /** `properties: { title: { … } }`: each key is a property's alias, in the order written. */
  properties(node: ValueNode, path: string, shown: string): Table[] {
    const object = this.object(node, shown)
    if (!object) return []
    const { allowed, said } = PROPERTY_FOR[this.type.kind === 'form' ? 'form' : 'other']
    return object.entries.flatMap((entry, i) => {
      const at = `${shown}.${entry.key}`
      const body = this.object(entry.value, at)
      if (!body) return []
      const to = `${path}[${i}]`
      let extension: Table | undefined
      const table = this.table(
        body,
        allowed,
        to,
        at,
        {
          type: (value, where) => {
            if (value.kind !== 'extensionField') return this.reference(value, where, 'data')
            extension = this.extensionField(value, `${to}.extension`, where)
            return extension && EXTENSION_FIELD_TYPE
          },
        },
        { alias: "a property's alias is the key it is written under", ...said },
      )
      this.place(`${to}.alias`, entry.keySpan, at)
      return [{ alias: entry.key, ...table, ...(extension ? { extension } : {}) }]
    })
  }

  /** A field an extension makes (story 750), which only a form's type has. */
  private extensionField(node: ExtensionFieldNode, path: string, shown: string): Table | undefined {
    const helper = `\`${EXTENSION_FIELD_HELPER}\``
    if (this.type.kind !== 'form') {
      this.problem(
        node,
        shown,
        `${helper} is for a form's type, made with \`formType\`: ${NOUN[this.type.kind].one}'s property is edited in the back office, which an extension brings no editor to`,
      )
      return undefined
    }
    if (this.imports.get(EXTENSION_FIELD_HELPER) !== DEFINITIONS_MODULE) {
      this.problem(node, shown, `${helper} is imported from '${DEFINITIONS_MODULE}'`)
      return undefined
    }
    this.place(path, node, shown)
    const { settings } = node
    return {
      name: node.name.value,
      ...(settings ? { settings: this.plain(settings, shown) as Table } : {}),
    }
  }

  group = (node: ObjectNode, path: string, shown: string): Table =>
    this.table(node, GROUP, path, shown, {
      properties: (value, at, to) => this.properties(value, to, at),
    })

  tab = (node: ObjectNode, path: string, shown: string): Table =>
    this.table(node, TAB, path, shown, {
      properties: (value, at, to) => this.properties(value, to, at),
      groups: (value, at, to) => this.tables(value, to, at, this.group),
    })

  contentType(kind: Exclude<DefinedKind, 'data'>): Table {
    const header = TYPE_KIND_FILES[SCHEMA_KIND[kind]].header
    const root: Table = {}
    const placed = SCHEMA_KIND[kind] === 'document'
    const allowed = TYPE_KEYS_FOR[kind]
    // Every definition's folder is the folder its file is in (stories 520, 527).
    const said: Record<string, string> = { ...SAID_ELSEWHERE, folder: FOLDER_SAID }
    for (const other of ['page', 'block'] as const)
      for (const key of TYPE_KEYS_FOR[other])
        if (placed && !allowed.includes(key)) said[key] ??= `\`${key}\` is for ${NOUN[other].one}`
    if (kind === 'form')
      for (const key of ['tabs', 'groups'])
        said[key] = "a form's type has no tabs or groups: the form's markup lays it out"
    else
      for (const key of ['minimumSubmitSeconds', 'maxEntries', 'requiresApproval'])
        said[key] = `\`${key}\` is for a form's type, made with \`formType\``
    const table = this.table(
      this.type.syntax.argument,
      allowed,
      header,
      '',
      {
        compositions: (value, at) => this.references(value, at, COMPOSES[kind]),
        allowChildren: (value, at) =>
          this.references(value, at, kind === 'media' ? 'media' : 'page', { self: true }),
        collection: (value, at) => this.reference(value, at, 'data'),
        cleanup: (value, at, to) => {
          const object = this.object(value, at)
          return object ? this.table(object, CLEANUP, to, at) : undefined
        },
        properties: (value, at) => {
          root.property = this.properties(value, 'property', at)
          return undefined
        },
        groups: (value, at) => {
          root.group = this.tables(value, 'group', at, this.group)
          return undefined
        },
        tabs: (value, at) => {
          root.tab = this.tables(value, 'tab', at, this.tab)
          return undefined
        },
        seo: (value, at) => {
          const object = this.object(value, at)
          if (object) {
            this.place('seo', object, at)
            root.seo = this.plain(object, at)
          }
          return undefined
        },
      },
      said,
    )
    root[header] = {
      alias: this.def.alias,
      ...(kind === 'block' ? { 'is-element': true } : {}),
      ...(kind === 'form' ? { 'is-form': true } : {}),
      ...(this.type.folder ? { folder: this.type.folder } : {}),
      ...table,
    }
    return root
  }

  private block = (node: ObjectNode, path: string, shown: string): Table =>
    this.table(node, BLOCK, path, shown, {
      element: (value, at) => this.reference(value, at, 'block'),
      settings: (value, at) => this.reference(value, at, 'block'),
      areas: (value, at, to) => this.tables(value, to, at, this.area),
    })

  private area = (node: ObjectNode, path: string, shown: string): Table =>
    this.table(node, AREA, path, shown, {
      allow: (value, at, to) =>
        this.list(value, at).flatMap((item, i): (string | Table)[] => {
          const where = `${at}[${i}]`
          if (item.kind === 'name') {
            const alias = this.reference(item, where, 'block')
            return alias === undefined ? [] : [alias]
          }
          const object = this.object(item, where)
          return object
            ? [
                this.table(object, ALLOWANCE, `${to}[${i}]`, where, {
                  element: (element, here) => this.reference(element, here, 'block'),
                }),
              ]
            : []
        }),
    })

  dataType(): Table {
    const table = this.table(
      this.type.syntax.argument,
      DATA_TYPE,
      'data-type',
      '',
      { blocks: (value, at, to) => this.tables(value, to, at, this.block) },
      { alias: SAID_ELSEWHERE.alias as string, folder: FOLDER_SAID },
    )
    return {
      'data-type': {
        alias: this.def.alias,
        ...(this.type.folder ? { folder: this.type.folder } : {}),
        ...table,
      },
    }
  }
}

/** A definition's model. */
export function definitionModel(
  def: DefinitionFile & { kind: 'data' },
  index: DefinitionIndex,
): ParseResult<SchemaDataType>
export function definitionModel(
  def: DefinitionFile,
  index: DefinitionIndex,
): ParseResult<SchemaContentType | SchemaDataType>
export function definitionModel(
  def: DefinitionFile,
  index: DefinitionIndex,
): ParseResult<SchemaContentType | SchemaDataType> {
  const shaper = new Shaper(def, index)
  const reader = new Reader(def.shown)
  const built =
    def.kind === 'data'
      ? dataTypeFromTable(reader, shaper.dataType())
      : contentTypeFromTable(reader, shaper.contentType(def.kind), SCHEMA_KIND[def.kind])
  // A line already refused is not then also said to be missing.
  const refused = new Set(shaper.problems.map((p) => p.path))
  const problems = [
    ...shaper.problems,
    ...reader.problems.map((p) => shaper.located(p)).filter((p) => !refused.has(p.path)),
  ]
  return { value: problems.length === 0 ? built.value : undefined, problems }
}
