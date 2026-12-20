/**
 * A site's set-up in TypeScript (story 502): `schema/schema.ts`, `schema/languages.ts`,
 * `schema/user-groups/<alias>.ts`, `schema/webhooks/<alias>.ts` and `domains.ts`. Each is
 * read, never run, into tables, so one parser builds the model
 * from either. See docs/schema-as-code.md, "Set-up in TypeScript".
 */
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { DEFINITIONS_MODULE, TableShaper } from './definition.ts'
import {
  DEFINITION_EXTENSION,
  type DefinitionModule,
  type DefinitionStatement,
  DefinitionSyntaxError,
  type ObjectNode,
  parseDefinition,
  parseDefinitionModule,
  positionAt,
  type ValueNode,
} from './definition-parse.ts'
import type { SchemaProblem } from './model.ts'
import { type ParseResult, Reader, type Table } from './reader.ts'
import { FORM_EXTENSION } from './type-kind.ts'
import { BUILT_IN_HANDLER_SETTINGS } from './validate-forms.ts'

export type SetupKind =
  | 'site'
  | 'languages'
  | 'userGroup'
  | 'webhook'
  | 'domains'
  | 'workflow'
  | 'form'

/** The function each set-up file calls. */
export const SETUP_HELPERS: Record<SetupKind, string> = {
  site: 'siteSettings',
  languages: 'language',
  userGroup: 'userGroup',
  webhook: 'webhook',
  domains: 'siteDomains',
  workflow: 'workflow',
  form: 'form',
}

/** The groups every site has, imported from the package. */
export const BUILT_IN_GROUPS: readonly string[] = [
  'admin',
  'editor',
  'writer',
  'translator',
  'sensitiveData',
]

/** The extension of a set-up file; a type's definition is `.type.ts`. */
export const SETUP_EXTENSION = '.ts'

/** Whether a file in a set-up folder is one to read: `.ts`, not a declaration or a type's. */
export const isSetupFile = (name: string): boolean =>
  name.endsWith(SETUP_EXTENSION) && !name.endsWith('.d.ts') && !name.endsWith(DEFINITION_EXTENSION)

const NOUN: Record<SetupKind, string> = {
  site: "the site's settings",
  languages: 'a language',
  userGroup: 'a user group',
  webhook: 'a webhook',
  domains: "the site's domains",
  workflow: 'an approval workflow',
  form: 'a form',
}

/** The kinds whose file holds one call, named for the file. */
const NAMED_BY_FILE: readonly SetupKind[] = ['userGroup', 'webhook', 'workflow', 'form']
const ONE_CALL: readonly SetupKind[] = [
  'site',
  'userGroup',
  'webhook',
  'domains',
  'workflow',
  'form',
]

const TYPE_HELPERS = ['pageType', 'blockType', 'composition']

/** Files read while following imports, so each is read once a load. */
export type ModuleCache = Map<string, DefinitionModule | null>

export interface SetupRead {
  /** The file's tables; absent when the file cannot be read. */
  root?: Table
  problems: SchemaProblem[]
  /** A problem the model's builder found, said where the file says it. */
  located: (problem: SchemaProblem) => SchemaProblem
  module?: DefinitionModule
}

export interface SetupOptions {
  cache?: ModuleCache
  /** The site's built-in page, block and composition types, which the package exports. */
  builtInTypes?: ReadonlySet<string>
  /** `handlers/`, where a form's code is (story 503). */
  handlersDir?: string
  /** A file's text where it is not yet on disk, as for a site being written (story 508). */
  fileText?: (file: string) => string | undefined
}

const textOf = (file: string, options: SetupOptions): string | undefined =>
  options.fileText?.(file) ?? (existsSync(file) ? readFileSync(file, 'utf8') : undefined)

/** The helpers a form's code is made with, and what each is called. */
const CODE_HELPERS = { formHandler: 'a handler', formValidator: 'a validator' } as const

function readModule(
  file: string,
  options: SetupOptions & { cache: ModuleCache },
): DefinitionModule | null {
  const cache = options.cache
  if (cache.has(file)) return cache.get(file) ?? null
  let read: DefinitionModule | null = null
  try {
    const text = textOf(file, options)
    if (text !== undefined) read = parseDefinitionModule(text)
  } catch (error) {
    if (!(error instanceof DefinitionSyntaxError)) throw error
  }
  cache.set(file, read)
  return read
}

const stringEntry = (node: ObjectNode | undefined, key: string): string | undefined => {
  const value = node?.entries.find((e) => e.key === key)?.value
  return value?.kind === 'string' ? value.value : undefined
}

class SetupShaper extends TableShaper {
  constructor(
    file: string,
    shown: string,
    source: string,
    private readonly module: DefinitionModule,
    private readonly self: string,
    private readonly options: {
      cache: ModuleCache
      builtInTypes: ReadonlySet<string>
      handlersDir?: string
      fileText?: (file: string) => string | undefined
    },
    getters: readonly string[] = [],
  ) {
    super({ file, shown, source, alias: self, syntax: module }, getters)
  }

  private name(node: ValueNode, shown: string, what: string): string | undefined {
    if (node.kind === 'name') return node.name
    this.problem(node, shown, `expected ${what} by name, imported at the top of the file`)
    return undefined
  }

  private target(from: string): string {
    return resolve(dirname(this.def.file), from)
  }

  protected override absent(file: string): boolean {
    return textOf(file, this.options) === undefined
  }

  /**
   * A form's handler or validator: imported from a file under `handlers/`, which
   * exports it made with `helper`. Named as its file there and its export,
   * `crm.ts#tellCrm`. The file is read, never run.
   */
  siteCode = (
    node: ValueNode,
    shown: string,
    helper: keyof typeof CODE_HELPERS,
  ): string | undefined => {
    const what = CODE_HELPERS[helper]
    const name = this.name(node, shown, what)
    if (name === undefined) return undefined
    const from = this.imports.get(name)
    if (from === undefined) {
      this.problem(node, shown, `\`${name}\` is not imported`)
      return undefined
    }
    const dir = this.options.handlersDir
    const file = from.startsWith('.') ? this.target(from) : undefined
    const within = file && dir ? relative(dir, file) : undefined
    if (!file || !within || within.startsWith('..') || isAbsolute(within)) {
      this.problem(
        node,
        shown,
        `\`${name}\` is imported from ${from}: a form's code is imported from handlers/`,
      )
      return undefined
    }
    const source = textOf(file, this.options) ?? ''
    const made = new RegExp(`export\\s+const\\s+${name}\\b[^=]*=\\s*${helper}\\s*[<(]`).test(source)
    if (!made) {
      this.problem(
        node,
        shown,
        `\`${name}\` is not ${what} ${from} exports made with \`${helper}\``,
      )
      return undefined
    }
    return `${within.replaceAll('\\', '/')}#${name}`
  }

  /** A language's ISO code: from this file's own exports, or imported from `languages.ts`. */
  language = (node: ValueNode, shown: string): string | undefined => {
    const name = this.name(node, shown, 'a language')
    if (name === undefined) return undefined
    const from = this.imports.get(name)
    let statement: DefinitionStatement | undefined
    if (from === undefined) {
      statement = this.module.definitions.find((d) => d.name === name)
      if (!statement || statement.helper !== SETUP_HELPERS.languages) {
        this.problem(node, shown, `\`${name}\` is not imported`)
        return undefined
      }
    } else {
      if (!from.startsWith('.')) {
        this.problem(
          node,
          shown,
          `\`${name}\` comes from '${from}': a language is imported from languages.ts`,
        )
        return undefined
      }
      if (this.absent(this.target(from))) {
        this.missing(node, shown, from)
        return undefined
      }
      const module = readModule(this.target(from), this.options)
      statement = module?.definitions.find((d) => d.name === name)
      if (!statement || statement.helper !== SETUP_HELPERS.languages) {
        this.problem(node, shown, `\`${name}\` is not a language ${from} exports`)
        return undefined
      }
    }
    const iso = stringEntry(
      statement.argument.kind === 'object' ? statement.argument : undefined,
      'iso',
    )
    if (iso === undefined) this.problem(node, shown, `\`${name}\` has no \`iso\``)
    return iso
  }

  /** A group's alias: itself, one built in, or another group's file. */
  group = (node: ValueNode, shown: string): string | undefined => {
    const name = this.name(node, shown, 'a user group')
    if (name === undefined) return undefined
    const from = this.imports.get(name)
    if (from === undefined && name === this.self) return name
    if (from === undefined) {
      this.problem(node, shown, `\`${name}\` is not imported`)
      return undefined
    }
    if (from === DEFINITIONS_MODULE) {
      if (BUILT_IN_GROUPS.includes(name)) return name
      this.problem(node, shown, `\`${name}\` is not a user group`)
      return undefined
    }
    if (from.startsWith('.') && this.absent(this.target(from))) {
      this.missing(node, shown, from)
      return undefined
    }
    const module = from.startsWith('.') ? readModule(this.target(from), this.options) : null
    const statement = module?.definitions[0]
    if (statement?.helper !== SETUP_HELPERS.userGroup || statement.name !== name) {
      this.problem(node, shown, `\`${name}\` is not a user group ${from} exports`)
      return undefined
    }
    return name
  }

  /** A page type, block type or composition's alias, imported from its definition. */
  contentType = (node: ValueNode, shown: string): string | undefined => {
    const name = this.name(node, shown, 'a type')
    if (name === undefined) return undefined
    const from = this.imports.get(name)
    if (from === undefined) {
      this.problem(node, shown, `\`${name}\` is not imported`)
      return undefined
    }
    if (from === DEFINITIONS_MODULE) {
      if (this.options.builtInTypes.has(name)) return name
      this.problem(node, shown, `\`${name}\` is not a page type, block type or composition`)
      return undefined
    }
    const file = from.startsWith('.') ? this.target(from) : undefined
    let helper: string | undefined
    let exported: string | undefined
    const text = file ? textOf(file, this.options) : undefined
    if (file && text === undefined) {
      this.missing(node, shown, from)
      return undefined
    }
    if (text !== undefined)
      try {
        const syntax = parseDefinition(text)
        helper = syntax.helper
        exported = syntax.name
      } catch (error) {
        if (!(error instanceof DefinitionSyntaxError)) throw error
      }
    if (!helper || !TYPE_HELPERS.includes(helper) || exported !== name) {
      this.problem(
        node,
        shown,
        `\`${name}\` is not a page type, block type or composition ${from} exports`,
      )
      return undefined
    }
    return name
  }

  refs(node: ValueNode, shown: string, each: (item: ValueNode, at: string) => string | undefined) {
    return this.list(node, shown).flatMap((item, i) => {
      const found = each(item, `${shown}[${i}]`)
      return found === undefined ? [] : [found]
    })
  }
}

const FORM_KEYS = [
  'key',
  'name',
  'notes',
  'storeEntries',
  'requiresApproval',
  'stepPages',
  'submitLabel',
  'nextLabel',
  'previousLabel',
  'messageOnSubmit',
  'redirectTo',
  'theme',
  'honeypot',
  'minimumSubmitSeconds',
  'maxEntries',
  'since',
  'validator',
  'pages',
  'handlers',
]
const FIELD_KEYS = [
  'key',
  'alias',
  'type',
  'caption',
  'helpText',
  'mandatory',
  'mandatoryMessage',
  'pattern',
  'patternMessage',
  'sensitive',
  'cssClass',
  'autocomplete',
  'values',
  'source',
  'placeholder',
  'defaultValue',
  'content',
  'maxlength',
  'rows',
  'min',
  'max',
  'step',
  'accept',
  'maxSizeKb',
  'multiple',
  'settings',
  'condition',
]
const camelCase = (key: string) => key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

/**
 * A form's tables: its pages, groups and fields. A built-in
 * handler's settings are camelCase, and its content type imported; a bundle's are
 * as the bundle declares them.
 */
function formTables(shaper: SetupShaper, node: ObjectNode, root: Table): Table {
  const condition = (value: ValueNode, at: string, to: string) => {
    const c = shaper.object(value, at)
    return c && shaper.table(c, ['action', 'match', 'rules'], to, at)
  }
  const field = (item: ObjectNode, path: string, at: string) =>
    shaper.table(item, FIELD_KEYS, path, at, { condition })
  const group = (item: ObjectNode, path: string, at: string) =>
    shaper.table(item, ['caption', 'columns', 'fields', 'condition'], path, at, {
      fields: (value, where, to) => shaper.tables(value, to, where, field),
      condition,
    })
  const page = (item: ObjectNode, path: string, at: string) =>
    shaper.table(item, ['caption', 'groups', 'condition'], path, at, {
      groups: (value, where, to) => shaper.tables(value, to, where, group),
      condition,
    })
  const handler = (item: ObjectNode, path: string, at: string) => {
    const said = item.entries.find((e) => e.key === 'type')?.value
    const builtIn =
      said?.kind === 'string' && Object.hasOwn(BUILT_IN_HANDLER_SETTINGS, said.value)
        ? BUILT_IN_HANDLER_SETTINGS[said.value]
        : undefined
    return shaper.table(item, ['key', 'run', 'type', 'name', 'on', 'settings'], path, at, {
      // One refused is still a site handler, not one missing its type.
      run: (value, where) => shaper.siteCode(value, where, 'formHandler') ?? '',
      settings: (value, where, to) => {
        if (!builtIn) return shaper.plain(value, where)
        const settings = shaper.object(value, where)
        if (!settings) return undefined
        return shaper.table(
          settings,
          [...builtIn.required, ...builtIn.optional].map(camelCase),
          to,
          where,
          { contentType: (type, here) => shaper.contentType(type, here) },
        )
      },
    })
  }
  return shaper.table(node, FORM_KEYS, 'form', '', {
    validator: (value, where) => shaper.siteCode(value, where, 'formValidator'),
    pages: (value, where) => {
      root.page = shaper.tables(value, 'page', where, page)
      return undefined
    },
    handlers: (value, where) => {
      root.handler = shaper.tables(value, 'handler', where, handler)
      return undefined
    },
  })
}

/** Reads one set-up file into its tables. */
export function readSetupDefinition(
  file: string,
  shown: string,
  source: string,
  kind: SetupKind,
  options: SetupOptions = {},
): SetupRead {
  const as = (problem: SchemaProblem) => ({ ...problem, file: shown })
  let module: DefinitionModule
  try {
    module = parseDefinitionModule(source)
  } catch (error) {
    if (!(error instanceof DefinitionSyntaxError)) throw error
    return {
      problems: [
        { file: shown, path: '', message: `not ${NOUN[kind]}: ${error.message}`, line: error.line },
      ],
      located: as,
    }
  }
  const problems: SchemaProblem[] = []
  const at = (offset: number, message: string) =>
    problems.push({ file: shown, path: '', message, line: positionAt(source, offset).line })
  const helper = SETUP_HELPERS[kind]
  for (const statement of module.definitions) {
    if (statement.helper !== helper)
      at(
        statement.helperSpan.start,
        `\`${statement.helper}\` is not how ${NOUN[kind]} is written here: use \`${helper}\``,
      )
    const from = module.imports.find((i) => i.names.some((n) => n.name === statement.helper))
    if (from?.from !== DEFINITIONS_MODULE)
      at(
        statement.helperSpan.start,
        `\`${statement.helper}\` is imported from '${DEFINITIONS_MODULE}'`,
      )
  }
  const first = module.definitions[0] as DefinitionStatement
  if (ONE_CALL.includes(kind) && module.definitions.length > 1)
    at(
      (module.definitions[1] as DefinitionStatement).statement.start,
      `this file holds ${NOUN[kind]} and nothing else`,
    )
  const named = basename(file).slice(
    0,
    -(file.endsWith(FORM_EXTENSION) ? FORM_EXTENSION : SETUP_EXTENSION).length,
  )
  if (NAMED_BY_FILE.includes(kind) && first.name !== named)
    at(
      first.nameSpan.start,
      `exports \`${first.name}\` from a file named ${basename(file)}: the file is named for it`,
    )
  for (const statement of module.definitions)
    if ((kind === 'domains') !== (statement.argument.kind === 'array'))
      at(
        statement.argument.start,
        kind === 'domains' ? 'expected a list, `[ … ]`' : 'expected an object, `{ … }`',
      )
  if (problems.length > 0) return { problems, located: as, module }

  const shaper = new SetupShaper(
    file,
    shown,
    source,
    module,
    first.name,
    {
      cache: options.cache ?? new Map(),
      builtInTypes: options.builtInTypes ?? new Set(),
      handlersDir: options.handlersDir,
      fileText: options.fileText,
    },
    kind === 'userGroup' ? ['owners'] : kind === 'form' ? ['handlers', 'validator'] : [],
  )
  const object = (statement: DefinitionStatement) => statement.argument as ObjectNode
  const root: Table = {}
  switch (kind) {
    case 'site':
      root.schema = shaper.table(
        object(first),
        ['version', 'urls', 'environments', 'upgradedFrom'],
        'schema',
        '',
        {
          urls: (value, where) => {
            const urls = shaper.object(value, where)
            if (urls) root.urls = shaper.table(urls, ['hideTopLevel'], 'urls', where)
            return undefined
          },
          environments: (value, where) => {
            shaper.place('environments', value, where)
            shaper.place('environments.names', value, where)
            root.environments = { names: shaper.plain(value, where) }
            return undefined
          },
          upgradedFrom: (value, where) => {
            const from = shaper.object(value, where)
            if (from)
              root['upgraded-from'] = shaper.table(from, ['hash', 'to'], 'upgradedFrom', where)
            return undefined
          },
        },
      )
      break
    case 'languages':
      root.language = module.definitions.map((statement, i) =>
        shaper.table(
          object(statement),
          ['iso', 'name', 'default', 'mandatory', 'fallback'],
          `language[${i}]`,
          statement.name,
          { fallback: (value, where) => shaper.language(value, where) },
        ),
      )
      break
    case 'userGroup':
      root['user-group'] = {
        alias: first.name,
        ...shaper.table(
          object(first),
          [
            'name',
            'description',
            'icon',
            'sections',
            'permissions',
            'languages',
            'sharedFields',
            'blueprints',
            'owners',
          ],
          'user-group',
          '',
          {
            languages: (value, where) =>
              value.kind === 'string' && value.value === 'all'
                ? 'all'
                : shaper.refs(value, where, shaper.language),
            owners: (value, where) => shaper.refs(value, where, shaper.group),
          },
        ),
      }
      break
    case 'webhook':
      root.webhook = {
        alias: first.name,
        ...shaper.table(
          object(first),
          [
            'key',
            'name',
            'description',
            'url',
            'enabled',
            'events',
            'contentTypes',
            'workflows',
            'headers',
            'payload',
          ],
          'webhook',
          '',
          { contentTypes: (value, where) => shaper.refs(value, where, shaper.contentType) },
        ),
      }
      break
    case 'workflow':
      root.workflow = {
        alias: first.name,
        ...shaper.table(
          object(first),
          [
            'key',
            'name',
            'appliesTo',
            'publishersMaySkip',
            'onEdit',
            'selfApproval',
            'comments',
            'unpublish',
            'onChange',
            'scheduling',
            'enabled',
            'stages',
          ],
          'workflow',
          '',
          {
            appliesTo: (value, where, to) => {
              const applies = shaper.object(value, where)
              if (!applies) return undefined
              return shaper.table(applies, ['branches', 'contentTypes', 'kinds'], to, where, {
                contentTypes: (types, here) => shaper.refs(types, here, shaper.contentType),
              })
            },
            stages: (value, where) => {
              root.stage = shaper.tables(value, 'stage', where, (item, path, here) =>
                shaper.table(
                  item,
                  ['alias', 'name', 'approvers', 'required', 'next', 'sendBack', 'position'],
                  path,
                  here,
                  {
                    approvers: (groups, at) =>
                      approversByAlias(
                        shaper,
                        groups,
                        at,
                        stringEntry(object(first), 'name') ?? first.name,
                      ),
                  },
                ),
              )
              return undefined
            },
          },
        ),
      }
      break
    case 'form':
      root.form = { alias: first.name, ...formTables(shaper, object(first), root) }
      break
    case 'domains':
      root.domain = shaper.tables(first.argument, 'domain', '', (item, path, where) =>
        shaper.table(item, ['node', 'host', 'culture', 'defaultCulture'], path, where, {
          culture: (value, here) => shaper.language(value, here),
          defaultCulture: (value, here) => shaper.language(value, here),
        }),
      )
      break
  }
  return {
    root,
    problems: shaper.problems,
    located: (problem) => shaper.located(problem),
    module,
  }
}

/**
 * Story 552: a stage's approvers, by alias. A group imported here, from its file or the
 * package, is refused, saying how to write it instead.
 */
function approversByAlias(
  shaper: TableShaper,
  node: ValueNode,
  shown: string,
  workflow: string,
): unknown {
  const items = shaper.list(node, shown)
  if (!items.some((item) => item.kind === 'name')) return shaper.plain(node, shown)
  const aliases = items.map((item) =>
    item.kind === 'name' ? `'${item.name}'` : item.kind === 'string' ? `'${item.value}'` : '…',
  )
  shaper.problem(
    node,
    shown,
    `"${workflow}" names its approvers by importing group files: name them by alias, approvers: [${aliases.join(', ')}]`,
  )
  return undefined
}

/** A set-up file's model, built from its tables. */
export function setupModel<T>(
  read: SetupRead,
  shown: string,
  build: (r: Reader, root: Table) => ParseResult<T>,
): ParseResult<T> {
  if (!read.root) return { value: undefined, problems: read.problems }
  const reader = new Reader(shown)
  const built = build(reader, read.root)
  // A line already refused is not then also said to be missing.
  const refused = new Set(read.problems.map((p) => p.path))
  const problems = [
    ...read.problems,
    ...built.problems.map(read.located).filter((p) => !refused.has(p.path)),
  ]
  return { value: problems.length === 0 ? built.value : undefined, problems }
}
