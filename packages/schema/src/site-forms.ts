/**
 * What each form's component says (story 741), read from `components/forms/` and never run:
 * its name, its type, what it asks and its action. `docs/forms.md`, "A form as a component".
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import {
  ACCOUNT_FIELDS,
  type AskedField,
  definesForm,
  type FormOverKind,
  formNameTaken,
  formNameTakenSays,
  type SiteForm,
  type SiteFormProblem,
  type SiteForms,
} from '@crombolo/core'
import { composedProperties, placedProperties } from './compositions.ts'
import {
  DEFINITION_EXTENSION,
  DefinitionSyntaxError,
  type ObjectEntry,
  type ObjectNode,
  parseCallObject,
  positionAt,
  type ValueNode,
} from './definition-parse.ts'
import { askedField, askedFields } from './form-types.ts'
import type { SchemaContentType, SchemaSet } from './model.ts'
import { FORMS_DIR } from './type-kind.ts'

/** What draws every form without markup of its own, and is no form itself. */
const DEFAULT_MARKUP = 'default'
const ACTIONS = 'actions/'

/** Where a generation of the views keeps the forms it rewrites as they were written. */
export const FORM_SOURCES_DIR = '.forms'

const WRITTEN = /^export[ \t]+const[ \t]+([\w$]+)[ \t]*=[ \t]*defineForm[ \t]*(?=\()/gm
const IMPORT = /^[ \t]*import\s+(?!type\b)([^'"]*?)\s*from\s*(['"])((?:(?!\2)[^\n])+)\2[ \t]*;?/gm
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export { definesForm }

/** What a name in a file is: `name` of the module `from`, or `*` for all of it. */
interface Imported {
  from: string
  name: string
}

function importsOf(source: string): Map<string, Imported> {
  const found = new Map<string, Imported>()
  for (const [, clause, , from] of source.matchAll(IMPORT) as Iterable<string[]>) {
    if (clause === undefined || from === undefined) continue
    const all = /\*\s+as\s+([\w$]+)/.exec(clause)
    if (all) found.set(all[1] as string, { from, name: '*' })
    for (const part of (/\{([^}]*)\}/.exec(clause)?.[1] ?? '').split(',')) {
      const named = /^\s*(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
      if (named) found.set(named[2] ?? (named[1] as string), { from, name: named[1] as string })
    }
    const whole = /^\s*([\w$]+)/.exec(clause)
    if (whole) found.set(whole[1] as string, { from, name: 'default' })
  }
  return found
}

const isTypeFile = (from: string) =>
  from.endsWith(DEFINITION_EXTENSION) || from.endsWith(DEFINITION_EXTENSION.replace(/\.ts$/, ''))

/**
 * A form's source with the types it imports taken out, its lines kept: what it says of its
 * type is read, so nothing of the type is needed to draw it, and a member type's file is not
 * beside the views a page is drawn from. Undefined for a file that needs no change.
 */
export function withoutFormTypes(source: string): string | undefined {
  if (!definesForm(source)) return undefined
  const out = source.replace(IMPORT, (statement, clause: string, _quote, from: string) => {
    if (!isTypeFile(from)) return statement
    const names = [...importsOf(`import ${clause} from '${from}'`).keys()]
    const lines = '\n'.repeat(statement.split('\n').length - 1)
    return names.length === 0
      ? lines
      : `const ${names.map((n) => `${n} = undefined`).join(', ')};${lines}`
  })
  return out === source ? undefined : out
}

/** A problem at a place in the file. */
class FormProblem extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message)
  }
}

const fail = (message: string, at: { start: number }): never => {
  throw new FormProblem(message, at.start)
}

/** What a file's form is exported as, where nothing says: its name, as a tag is written. */
export const tagOf = (alias: string) =>
  alias
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
    .replace(/^(?=\d)/, 'Form')

/** The form a file exports by name, `export const TableBookings = defineForm(`, and where its call opens. */
function callIn(source: string, alias: string): { component: string; opens: number } {
  const all = [...source.matchAll(WRITTEN)]
  const inComment = (index: number) => {
    const before = source.slice(0, index)
    return before.lastIndexOf('/*') > before.lastIndexOf('*/')
  }
  const found = all.length === 1 ? all : all.filter(({ index }) => !inComment(index))
  const [written, second] = found
  if (!written)
    throw new FormProblem(
      `A form is exported by name, as \`export const ${tagOf(alias)} = defineForm({ … })\`, so that what it says can be read.`,
      Math.max(0, source.search(/\bdefineForm\s*\(/)),
    )
  if (second)
    throw new FormProblem(
      'A file holds one form: move this one to a file of its own.',
      second.index,
    )
  const component = written[1] as string
  if (!/^[A-Z]/.test(component))
    throw new FormProblem(
      `A form is drawn as a tag, so its name starts with a capital: \`export const ${tagOf(component)} = defineForm({ … })\`.`,
      written.index,
    )
  return { component, opens: written.index + written[0].length }
}

function textIn(entry: ObjectEntry | undefined, what: string): string | undefined {
  if (!entry) return undefined
  const { value } = entry
  if (value.kind !== 'string') return fail(`${what} is text, written out.`, value)
  return value.value
}

const entriesOf = (node: ObjectNode, takes: readonly string[], what: string) => {
  for (const entry of node.entries)
    if (!takes.includes(entry.key))
      fail(`${what} has no \`${entry.key}\`: it takes ${takes.join(', ')}.`, entry)
  return new Map(node.entries.map((entry) => [entry.key, entry]))
}

const FORM_SAYS = ['name', 'key', 'type', 'fields', 'action', 'values'] as const
const WORDS = ['caption', 'help', 'mandatoryMessage', 'regexMessage'] as const

type Words = Partial<Record<(typeof WORDS)[number], string>>

/** One of `fields`: a property's alias, or the property with a visitor's words. */
function named(node: ValueNode): { alias: string; words: Words } {
  if (node.kind === 'string') return { alias: node.value, words: {} }
  if (node.kind !== 'object')
    return fail(
      "One of a form's `fields` is a property's name, or `{ property: 'name', caption: '…' }`.",
      node,
    )
  const says = entriesOf(node, ['property', ...WORDS], "One of a form's `fields`")
  const alias = textIn(says.get('property'), '`property`')
  if (!alias) return fail("One of a form's `fields` names no `property`.", node)
  const words: Words = {}
  for (const word of WORDS) {
    const text = textIn(says.get(word), `\`${word}\``)
    if (text !== undefined) words[word] = text
  }
  return { alias, words }
}

const KINDS: Record<Exclude<FormOverKind, 'form'>, string> = {
  page: 'a page type',
  block: 'a block type',
  member: 'a member type',
}

/** What a form over a type editors also use asks: the properties it names, in its words. */
function namedFields(
  set: SchemaSet,
  type: SchemaContentType,
  kind: Exclude<FormOverKind, 'form'>,
  list: ObjectEntry | undefined,
  at: { start: number },
): AskedField[] {
  if (!list)
    return fail(
      `A form over ${KINDS[kind]} names the properties a visitor may fill: write \`fields: ['…']\`.`,
      at,
    )
  if (list.value.kind !== 'array') return fail('`fields` is a list, written out.', list.value)
  if (list.value.items.length === 0) return fail('`fields` names no property.', list.value)
  const properties = [
    ...composedProperties(set, type).map(({ property }) => property),
    ...placedProperties(type).map(({ property }) => property),
  ]
  const seen = new Set<string>()
  return list.value.items.map((node): AskedField => {
    const { alias, words } = named(node)
    if (seen.has(alias)) fail(`\`fields\` names "${alias}" twice.`, node)
    seen.add(alias)
    const account = ACCOUNT_FIELDS.find((field) => field.alias === alias)
    if (kind !== 'member' && alias === 'password')
      return fail('Only a form over a member type may ask for a password.', node)
    const property = properties.find((one) => one.alias === alias)
    const asked = kind === 'member' && account ? account : property && askedField(set, property)
    if (!asked)
      return fail(
        property
          ? `A visitor cannot fill in "${alias}" of "${type.alias}".`
          : `"${type.alias}" has no property "${alias}".`,
        node,
      )
    return { ...asked, ...words }
  })
}

function typeOf(
  set: SchemaSet,
  imports: ReadonlyMap<string, Imported>,
  entry: ObjectEntry | undefined,
  at: { start: number },
): { type: SchemaContentType; kind: FormOverKind } {
  if (!entry) return fail('A form names its `type`.', at)
  const { value } = entry
  if (value.kind !== 'name') return fail("A form's `type` is imported from the type's file.", value)
  const imported = imports.get(value.name)
  if (!imported || !isTypeFile(imported.from) || imported.name === '*')
    return fail(`\`${value.name}\` is not imported from a type's file.`, value)
  const member = set.memberTypes?.find((one) => one.alias === imported.name)
  if (member) return { type: member, kind: 'member' }
  const type = set.contentTypes.find((one) => one.alias === imported.name)
  if (!type) return fail(`There is no content or member type "${imported.name}".`, value)
  return { type, kind: type.formType ? 'form' : type.isElement ? 'block' : 'page' }
}

/** The id an action answers at, from what the form names and where it imports it from. */
function actionOf(
  file: string,
  imports: ReadonlyMap<string, Imported>,
  entry: ObjectEntry | undefined,
): string | undefined {
  if (!entry) return undefined
  const { value } = entry
  if (value.kind !== 'name')
    return fail("A form's `action` is imported from a module under components/actions/.", value)
  const [local, member] = value.name.split('.') as [string, string?]
  const imported = imports.get(local)
  const name = imported?.name === '*' ? member : member === undefined ? imported?.name : undefined
  const path = imported?.from.startsWith('.')
    ? posix.normalize(posix.join(posix.dirname(file), imported.from))
    : undefined
  if (!name || !path?.startsWith(ACTIONS))
    return fail(
      `\`${value.name}\` is not one of the site's actions: import it from a module under components/actions/.`,
      value,
    )
  return `${path.slice(ACTIONS.length).replace(/\.[jt]sx?$/, '')}.${name}`
}

/** The names of the values a page may hand a form, from its `values` (story 749). */
function valueNamesOf(entry: ObjectEntry | undefined): string[] {
  if (!entry) return []
  if (entry.value.kind !== 'array')
    return fail("A form's `values` is a list of names.", entry.value)
  const names: string[] = []
  for (const node of entry.value.items) {
    if (node.kind !== 'string' || !/^[A-Za-z]\w*$/.test(node.value))
      return fail("One of a form's `values` is a name, as `'button'`.", node)
    if (names.includes(node.value)) fail(`\`values\` names "${node.value}" twice.`, node)
    names.push(node.value)
  }
  return names
}

/** One form's file, by its path under `components/`; throws a `FormProblem` naming its place. */
function readForm(set: SchemaSet, file: string, source: string): SiteForm {
  const alias = posix.basename(file, '.tsx')
  if (alias === DEFAULT_MARKUP)
    throw new FormProblem(
      'default.tsx draws every form without markup of its own: a form goes in a file of its own name.',
      Math.max(0, source.search(/\bdefineForm\s*\(/)),
    )
  if (formNameTaken(alias))
    throw new FormProblem(
      `${formNameTakenSays(alias)} Name its file another way.`,
      Math.max(0, source.search(/\bdefineForm\s*\(/)),
    )
  const { component, opens } = callIn(source, alias)
  const { argument, more } = parseCallObject(source, opens)
  const says = entriesOf(argument, FORM_SAYS, 'A form')
  const name = textIn(says.get('name'), "A form's `name`")
  if (!name?.trim()) return fail('A form has a `name`.', says.get('name')?.value ?? argument)
  const key = textIn(says.get('key'), "A form's `key`")
  // One of those names is a form's from before 0.110.0, whose entries are kept under it.
  if (key !== undefined && !UUID.test(key) && !formNameTaken(key))
    fail("A form's `key` is a UUID.", (says.get('key') as ObjectEntry).value)
  const imports = importsOf(source)
  const { type, kind } = typeOf(set, imports, says.get('type'), argument)
  const list = says.get('fields')
  if (kind === 'form' && list)
    fail(
      `"${type.alias}" is a form's type and says what is asked itself: leave \`fields\` out.`,
      list,
    )
  const action = actionOf(file, imports, says.get('action'))
  const values = valueNamesOf(says.get('values'))
  return {
    alias,
    component,
    ...(key ? { key } : {}),
    name,
    type: {
      alias: type.alias,
      name: type.name,
      kind,
      said: {
        ...(type.key ? { key: type.key } : {}),
        properties: placedProperties(type)
          .map(({ property }) => property.alias)
          .sort(),
      },
      ...type.formType,
    },
    fields:
      kind === 'form'
        ? askedFields(set, type)
        : namedFields(set, type, kind, list, says.get('type')?.value ?? argument),
    ...(action ? { action } : {}),
    ...(values.length > 0 ? { values } : {}),
    markup: more,
    file,
    line: positionAt(source, argument.start).line,
  }
}

/** A form's file with a key where it has none; undefined where what it says cannot be read. */
export function withFormKey(source: string, alias: string, key: string): string | undefined {
  let argument: ObjectNode
  try {
    argument = parseCallObject(source, callIn(source, alias).opens).argument
  } catch {
    return undefined
  }
  if (argument.entries.some((entry) => entry.key === 'key')) return source
  const at = source.indexOf('{', argument.start) + 1
  const margin = /^[ \t]*\n([ \t]*)/.exec(source.slice(at))?.[1]
  const says = `key: '${key}',`
  const line = margin === undefined ? ` ${says}` : `\n${margin}${says}`
  return source.slice(0, at) + line + source.slice(at)
}

const NAME = /^[A-Za-z0-9_-]+$/

/** The files under `components/forms/` that make a form, by path under `components/`. */
export function formComponentFiles(componentsDir: string): Map<string, string> {
  const found = new Map<string, string>()
  const walk = (dir: string, path: string) => {
    if (!existsSync(dir)) return
    const entries = readdirSync(dir, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (NAME.test(entry.name)) walk(at, `${path}/${entry.name}`)
      } else if (entry.name.endsWith('.tsx') && NAME.test(entry.name.slice(0, -4))) {
        const file = `${path}/${entry.name}`
        const source = readFileSync(at, 'utf8')
        const written = join(componentsDir, FORM_SOURCES_DIR, file)
        if (definesForm(source))
          found.set(file, existsSync(written) ? readFileSync(written, 'utf8') : source)
      }
    }
  }
  walk(join(componentsDir, FORMS_DIR), FORMS_DIR)
  return found
}

/**
 * Every form of a site that `defineForm` makes, and what is wrong with the rest. `set` is
 * asked only where there is one: the site's types, or a function that reads them.
 */
export function siteFormsIn(componentsDir: string, set: SchemaSet | (() => SchemaSet)): SiteForms {
  return siteFormsAmong(formComponentFiles(componentsDir), set)
}

/** The files among `files`, by path under `components/`, that make a form. */
export const formFilesAmong = (files: ReadonlyMap<string, string>): Map<string, string> =>
  new Map(
    [...files]
      .filter(
        ([path, source]) =>
          path.startsWith(`${FORMS_DIR}/`) &&
          path.endsWith('.tsx') &&
          path
            .slice(0, -4)
            .split('/')
            .every((part) => NAME.test(part)) &&
          definesForm(source),
      )
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )

/** `siteFormsIn` for forms already read, by path under `components/`: a workspace's, or one as it is typed. */
export function siteFormsAmong(
  files: ReadonlyMap<string, string>,
  set: SchemaSet | (() => SchemaSet),
): SiteForms {
  const forms: SiteForm[] = []
  const problems: SiteFormProblem[] = []
  if (files.size === 0) return { forms, problems }
  let types: SchemaSet
  try {
    types = typeof set === 'function' ? set() : set
  } catch (error) {
    const message = `The site's types could not be read: ${(error as Error).message}`
    for (const file of files.keys()) problems.push({ file, line: 1, message })
    return { forms, problems }
  }
  const read: SiteForm[] = []
  for (const [file, source] of files) {
    try {
      read.push(readForm(types, file, source))
    } catch (error) {
      if (error instanceof DefinitionSyntaxError)
        problems.push({
          file,
          line: error.line,
          message: `What a form says is read without running it: ${error.message}.`,
        })
      else if (error instanceof FormProblem)
        problems.push({
          file,
          line: positionAt(source, error.offset).line,
          message: error.message,
        })
      else throw error
    }
  }
  for (const form of read) {
    const shown = (path: string) => `components/${path}`
    const twin = read.find((one) => one !== form && one.alias === form.alias)
    const keyed = form.key && read.find((one) => one !== form && one.key === form.key)
    const message = twin
      ? `"${form.alias}" is two forms: ${shown(twin.file)} has the same name.`
      : keyed
        ? `The form "${form.alias}" has the key of ${shown(keyed.file)}.`
        : undefined
    if (message) problems.push({ file: form.file, line: form.line, message })
    else forms.push(form)
  }
  return { forms, problems }
}

// ------------------------------------------------------------------ what is not placed

const COMMENTS = /\/\*[\s\S]*?\*\/|(?<![:\w])\/\/[^\n]*/g
const STRINGS = /(?<!\w)(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g
const BY_NAME = /(?:\?\.)?\[\s*(['"])([\w$-]+)\1\s*\]/g
/** Words a name may stand beside in code; beside any other it is prose. */
const BESIDE = /^(?:return|typeof|await|case|in|of|as|satisfies|instanceof|void|new|yield|else|do)$/

/** A destructured parameter's entries, split at each comma outside any bracket. */
function entriesIn(pattern: string): string[] {
  const out = ['']
  let depth = 0
  for (const char of pattern) {
    if (char === ',' && depth === 0) {
      out.push('')
      continue
    }
    if ('{[('.includes(char)) depth++
    if ('}])'.includes(char)) depth--
    out[out.length - 1] += char
  }
  return out.map((entry) => entry.trim()).filter(Boolean)
}

/** The pattern a `{` at `at` opens, without its braces, and where it ends. */
function braced(code: string, at: number): { inside: string; end: number } {
  let depth = 0
  for (let n = at; n < code.length; n++) {
    if (code[n] === '{') depth++
    else if (code[n] === '}' && --depth === 0) return { inside: code.slice(at + 1, n), end: n + 1 }
  }
  return { inside: code.slice(at + 1), end: code.length }
}

/** The fields a pattern names, `{ name, email: address }`; undefined where it takes the rest too. */
function namesIn(pattern: string): string[] | undefined {
  const entries = entriesIn(pattern)
  return entries.some((entry) => entry.startsWith('...'))
    ? undefined
    : entries.map(
        (entry) =>
          entry
            .split(/[:=]/)[0]
            ?.trim()
            .replace(/^['"]|['"]$/g, '') ?? '',
      )
}

/**
 * The fields a form's markup leaves out, read from its file and never run. Where the markup
 * hands its fields on whole, or is not written in the call, none is said to be.
 */
export function fieldsLeftOut(source: string, form: Pick<SiteForm, 'alias' | 'fields'>): string[] {
  let after: number
  try {
    const { argument, more } = parseCallObject(source, callIn(source, form.alias).opens)
    if (!more) return []
    after = argument.end
  } catch {
    return []
  }
  const code = source
    .slice(after)
    .replace(COMMENTS, (text) => text.replace(/[^\n]/g, ' '))
    .replace(BY_NAME, '.$2')
    .replace(STRINGS, "''")
  const given = /^\s*,\s*(?:async\s*)?(?:function\s*[\w$]*\s*)?(?:\(\s*)?(\{|[\w$]+)/.exec(code)
  if (!given) return []
  const opens = given[0].length - (given[1] as string).length
  let body: string
  /** How the markup says its fields: a name of its own, or a property of what it is given. */
  let said: string | undefined
  if (given[1] === '{') {
    const { inside, end } = braced(code, opens)
    body = code.slice(end)
    const entries = entriesIn(inside)
    const own = entries.find((entry) => /^fields\s*(?:[:=]|$)/.test(entry))
    const rest = entries
      .find((entry) => entry.startsWith('...'))
      ?.slice(3)
      .trim()
    if (own) {
      const as = /^fields\s*:\s*([\s\S]+)$/.exec(own)?.[1]
      if (as?.startsWith('{')) {
        const names = namesIn(braced(as, 0).inside)
        return names ? missing(form, new Set(names)) : []
      }
      said = as?.split('=')[0]?.trim() ?? 'fields'
    } else said = rest && `${rest}.fields`
  } else {
    body = code.slice(given[0].length)
    // Markup named here and written elsewhere is not followed.
    if (!/^\s*(?::[^=)]*)?\)?\s*(?::[^=]*)?(?:=>|\{)/.test(body)) return []
    said = `${given[1]}.fields`
  }
  if (!said) return missing(form, new Set())
  const placed = new Set<string>()
  const uses = new RegExp(
    `(?<![\\w$-])(?<!(?<!\\.\\.)\\.)${said.replaceAll('$', '\\$').replace('.', '\\s*\\??\\.\\s*')}(?![\\w$-])`,
    'g',
  )
  for (const use of body.matchAll(uses)) {
    const before = /([\w$]+)\s*$/.exec(body.slice(0, use.index))?.[1]
    const next = body.slice(use.index + use[0].length)
    const following = /^\s*([A-Za-z_$][\w$]*)/.exec(next)?.[1]
    if (!said.includes('.')) {
      if (before && !BESIDE.test(before)) continue
      if (following && !BESIDE.test(following)) continue
    }
    const named = /^\s*\??\.\s*([\w$-]+)/.exec(next)?.[1]
    if (!named) return []
    placed.add(named)
  }
  return missing(form, placed)
}

const missing = (form: Pick<SiteForm, 'fields'>, placed: ReadonlySet<string>) =>
  form.fields.map((field) => field.alias).filter((alias) => !placed.has(alias))
