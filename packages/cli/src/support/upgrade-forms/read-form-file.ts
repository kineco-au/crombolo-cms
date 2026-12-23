/**
 * A site's forms as their files, each an `<alias>.form.ts` under `components/forms/`, wrote them
 * until 0.109.0: read, never run. `crombolo upgrade check` alone reads one. docs/packaging-and-upgrades.md,
 * "Forms as they were before".
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import {
  builtInDefinitions,
  FORM_EXTENSION,
  FORMS_DIR,
  hashSchemaSet,
  type LoadedSchema,
  loadSchemaDirectory,
  type ObjectNode,
  openDefinitionFile,
  type ParseResult,
  type SchemaSet,
  type SetupRead,
  type SetupShaper,
  setupModel,
  type Table,
  type ValueNode,
} from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { canonicalForm } from './canonical-form.ts'
import { HANDLER_SETTINGS, type SchemaForm } from './form-file.ts'
import { formFromTable } from './parse-form-file.ts'

/** The helpers a form's code was made with, and what each is called. */
const CODE_HELPERS = { formHandler: 'a handler', formValidator: 'a validator' } as const

/**
 * A form's handler or validator: imported from a file under `handlers/`, which exports it made
 * with `helper`. Named as its file there and its export, `crm.ts#tellCrm`.
 */
function siteCode(
  shaper: SetupShaper,
  node: ValueNode,
  shown: string,
  helper: keyof typeof CODE_HELPERS,
  dir: string,
): string | undefined {
  const what = CODE_HELPERS[helper]
  const name = shaper.name(node, shown, what)
  if (name === undefined) return undefined
  const refuse = (why: string) => {
    shaper.problem(node, shown, why)
    return undefined
  }
  const from = shaper.importedFrom(name)
  if (from === undefined) return refuse(`\`${name}\` is not imported`)
  const file = from.startsWith('.') ? shaper.target(from) : undefined
  const within = file && relative(dir, file)
  if (!file || !within || within.startsWith('..') || isAbsolute(within))
    return refuse(`\`${name}\` is imported from ${from}: a form's code is imported from handlers/`)
  const made = new RegExp(`export\\s+const\\s+${name}\\b[^=]*=\\s*${helper}\\s*[<(]`)
  if (!made.test(shaper.textAt(file) ?? ''))
    return refuse(`\`${name}\` is not ${what} ${from} exports made with \`${helper}\``)
  return `${within.replaceAll('\\', '/')}#${name}`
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
function formTables(
  shaper: SetupShaper,
  node: ObjectNode,
  root: Table,
  handlersDir: string,
): Table {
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
      said?.kind === 'string' && Object.hasOwn(HANDLER_SETTINGS, said.value)
        ? HANDLER_SETTINGS[said.value]
        : undefined
    return shaper.table(item, ['key', 'run', 'type', 'name', 'on', 'settings'], path, at, {
      // One refused is still a site handler, not one missing its type.
      run: (value, where) => siteCode(shaper, value, where, 'formHandler', handlersDir) ?? '',
      settings: (value, where, to) => {
        if (!builtIn) return shaper.plain(value, where)
        const settings = shaper.object(value, where)
        if (!settings) return undefined
        return shaper.table(settings, builtIn.map(camelCase), to, where, {
          contentType: (type, here) => shaper.contentType(type, here),
        })
      },
    })
  }
  return shaper.table(node, FORM_KEYS, 'form', '', {
    validator: (value, where) => siteCode(shaper, value, where, 'formValidator', handlersDir),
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

/** A form's file read into its tables. */
function readFormFile(
  file: string,
  shown: string,
  source: string,
  handlersDir: string,
  fileText?: (file: string) => string | undefined,
): SetupRead {
  const opened = openDefinitionFile(
    file,
    shown,
    source,
    {
      helper: 'form',
      noun: 'a form',
      extension: FORM_EXTENSION,
      alone: true,
      named: true,
      getters: ['handlers', 'validator'],
    },
    { builtInTypes: BUILT_IN_TYPES(), fileText },
  )
  if (!('shaper' in opened)) return opened
  const { shaper, module, first } = opened
  const root: Table = {}
  const tables = formTables(shaper, first.argument as ObjectNode, root, handlersDir)
  root.form = { alias: first.name, ...tables }
  return {
    root,
    problems: shaper.problems,
    located: (problem) => shaper.located(problem),
    module,
  }
}

const BUILT_IN_TYPES = () =>
  new Set(
    [...builtInDefinitions()]
      .filter(([, kind]) => kind === 'page' || kind === 'block' || kind === 'composition')
      .map(([alias]) => alias),
  )

/** A form from its file's text. */
export const formOfFile = (
  file: string,
  shown: string,
  source: string,
  handlersDir: string,
  fileText?: (file: string) => string | undefined,
): ParseResult<SchemaForm> =>
  setupModel(readFormFile(file, shown, source, handlersDir, fileText), shown, formFromTable)

/** A site's definitions with its forms of before among them. */
export type SetWithForms = SchemaSet & { forms: SchemaForm[] }
export type LoadedWithForms = Omit<LoadedSchema, 'set'> & { set: SetWithForms }

function formFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return formFilesIn(path)
      return entry.name.endsWith(FORM_EXTENSION) ? [path] : []
    })
}

/**
 * A site's definitions as the upgrade reads them: its forms of before with them, each file by
 * `form:<alias>`, and the hash the release before took of both.
 */
export function loadWithFormsBefore(
  config: Pick<CromboloConfig, 'schemaDir' | 'componentsDir'>,
): LoadedWithForms {
  const { schemaDir, componentsDir } = config
  const loaded = loadSchemaDirectory(schemaDir, { componentsDir })
  const forms: SchemaForm[] = []
  const problems = [...loaded.problems]
  const files = new Map(loaded.files)
  for (const file of formFilesIn(join(componentsDir, FORMS_DIR))) {
    const shown = `components/${relative(componentsDir, file).split(sep).join('/')}`
    const read = formOfFile(
      file,
      shown,
      readFileSync(file, 'utf8'),
      join(schemaDir, '..', 'handlers'),
    )
    problems.push(...read.problems)
    if (!read.value) continue
    const { alias } = read.value
    const other = files.get(`form:${alias}`)
    if (other) {
      const at = `components/${relative(componentsDir, other).split(sep).join('/')}`
      problems.push({ file: shown, path: '', message: `"${alias}" is also the alias in ${at}` })
    } else files.set(`form:${alias}`, file)
    forms.push(read.value)
  }
  const canonical = forms.map((form) => canonicalForm(form))
  return {
    ...loaded,
    set: { ...loaded.set, forms },
    problems,
    files,
    ...(forms.length > 0 ? { hashWithForms: hashSchemaSet(loaded.set, canonical) } : {}),
  }
}
