/**
 * Model → a definition in TypeScript. A new file is written canonically. A file
 * that is there is compared with what it should say and changed only where the
 * two differ, so its comments, its order and its layout stay. See
 * docs/schema-as-code.md, "What a save keeps".
 */
import { dirname, join, relative, resolve, sep } from 'node:path'
import { isPathPart, type NamedExtensionField, SEO_MAPPING_FIELDS } from '@crombolo/core'
import {
  DEFINITION_HELPERS,
  DEFINITIONS_MODULE,
  type DefinedKind,
  type DefinitionFile,
  mayName,
  readDefinition,
} from './definition.ts'
import type {
  ArrayNode,
  ImportNode,
  ObjectEntry,
  ObjectNode,
  Span,
  ValueNode,
} from './definition-parse.ts'
import { DEFINITION_EXTENSION, EXTENSION_FIELD_HELPER } from './definition-parse.ts'
import { notForField, notForForms } from './form-types.ts'
import {
  areaKeyFor,
  dataTypeKeyFor,
  isDerived,
  propertyKeyFor,
  shippedPropertyKeys,
  typeKeyFor,
} from './keys.ts'
import type {
  SchemaBlock,
  SchemaContentType,
  SchemaDataType,
  SchemaGroup,
  SchemaProperty,
  SchemaTab,
  SchemaTypeKind,
} from './model.ts'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
} from './type-kind.ts'

/** A write that cannot be made; nothing was written. */
export class DefinitionWriteError extends Error {}

/** Where a site's definitions are, and what a reference may be imported from. */
export interface DefinitionPlaces {
  schemaDir: string
  componentsDir: string
  /** The TypeScript file that defines an alias of a kind, when there is one. */
  fileOf(kind: DefinedKind, alias: string): string | undefined
  /** What ships and is imported from the package. */
  builtIns: ReadonlyMap<string, DefinedKind>
  /** The file of a form of before, by its alias: a site converted from 0.92 writes its Library forms so. */
  formFileOf?(alias: string): string | undefined
}

const WIDTH = 100

export type Desired =
  | { kind: 'value'; value: string | number | boolean | null }
  /** `takes` is the kind of definition the name must be; a set-up file's names say none. */
  | { kind: 'name'; name: string; takes?: DefinedKind }
  | {
      kind: 'list'
      items: Desired[]
      /** How an item is told from the others; none replaces the list whole when it differs. */
      match?: (item: Desired) => string[]
    }
  | { kind: 'object'; entries: DesiredEntry[]; ordered?: true }
  /** `extensionField('acme-forms/postcode', { … })` (story 750). */
  | { kind: 'extensionField'; name: Desired; settings?: Desired & { kind: 'object' } }
  /** Written as it is: a content file's `` html`…` `` or backtick text (story 504). */
  | { kind: 'text'; text: string }

export interface DesiredEntry {
  key: string
  value: Desired
  /** The value a missing line means: kept where it is written, never added. */
  implied?: true
  getter?: true
  /** A property's key, by which a renamed one is found. */
  matchKey?: string
}

const value = (v: string | number | boolean | null): Desired => ({ kind: 'value', value: v })
const name = (alias: string, takes: DefinedKind): Desired => ({ kind: 'name', name: alias, takes })

/** Plain data, as a data type's config holds. */
function plain(v: unknown): Desired {
  if (Array.isArray(v)) return { kind: 'list', items: v.map(plain) }
  if (v !== null && typeof v === 'object')
    return {
      kind: 'object',
      entries: Object.entries(v as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => ({ key, value: plain(item) })),
    }
  return value((v ?? null) as string | number | boolean | null)
}

export class Entries {
  readonly entries: DesiredEntry[] = []

  /** A line that is there when it has a value. */
  set(key: string, v: unknown): this {
    if (v !== undefined) this.entries.push({ key, value: plain(v) })
    return this
  }

  /** A line that says `fallback` when it is missing. */
  flag(key: string, v: string | boolean | undefined, fallback: string | boolean): this {
    const said = v ?? fallback
    this.entries.push({ key, value: value(said), ...(said === fallback ? { implied: true } : {}) })
    return this
  }

  add(key: string, v: Desired | undefined, options: Partial<DesiredEntry> = {}): this {
    if (v) this.entries.push({ key, value: v, ...options })
    return this
  }

  /** A list or an object that may be left out when it is empty. */
  some(key: string, v: Desired & { kind: 'list' | 'object' }, options: Partial<DesiredEntry> = {}) {
    const empty = v.kind === 'list' ? v.items.length === 0 : v.entries.every((e) => e.implied)
    return this.add(key, v, { ...options, ...(empty ? { implied: true } : {}) })
  }

  object(ordered?: true): Desired & { kind: 'object' } {
    return { kind: 'object', entries: this.entries, ...(ordered ? { ordered } : {}) }
  }
}

const names = (aliases: readonly string[], takes: DefinedKind): Desired & { kind: 'list' } => ({
  kind: 'list',
  items: aliases.map((alias) => name(alias, takes)),
})

interface Owner {
  typeKey: string
  shipped: ReadonlyMap<string, string>
}

const extensionField = ({ name, settings }: NamedExtensionField): Desired => ({
  kind: 'extensionField',
  name: value(name),
  ...(settings && Object.keys(settings).length > 0
    ? { settings: plain(settings) as Desired & { kind: 'object' } }
    : {}),
})

function property(p: SchemaProperty, owner: Owner): Desired {
  const field = p.formField ?? {}
  const derived = propertyKeyFor(owner.typeKey, p.alias, owner.shipped)
  return new Entries()
    .set('key', isDerived(p.key, derived) ? undefined : p.key)
    .add('type', field.extension ? extensionField(field.extension) : name(p.type, 'data'))
    .set('name', p.name)
    .set('description', p.description)
    .set('notes', p.notes)
    .flag('mandatory', p.mandatory, false)
    .set('mandatoryMessage', p.mandatoryMessage)
    .set('regex', p.regex)
    .set('regexMessage', p.regexMessage)
    .flag('variesByCulture', p.variesByCulture, false)
    .flag('variesBySegment', p.variesBySegment, false)
    .flag('variesByEnvironment', p.variesByEnvironment, false)
    .flag('labelOnTop', p.labelOnTop, false)
    .flag('memberCanView', p.memberCanView, false)
    .flag('memberCanEdit', p.memberCanEdit, false)
    .flag('sensitive', p.sensitive, false)
    .flag('searchable', p.searchable, true)
    .flag('siteSearch', p.siteSearch, 'normal')
    .set('autocomplete', field.autocomplete)
    .set('choices', field.choices)
    .set('source', field.source)
    .set('min', field.min)
    .set('max', field.max)
    .set('step', field.step)
    .set('maxlength', field.maxlength)
    .set('accept', field.accept)
    .set('maxSizeKb', field.maxSizeKb)
    .flag('multiple', field.multiple, false)
    .set('showWhen', field.showWhen)
    .set('hideWhen', field.hideWhen)
    .set('default', p.default)
    .set('since', p.since)
    .object()
}

function properties(list: readonly SchemaProperty[], owner: Owner): Desired & { kind: 'object' } {
  return {
    kind: 'object',
    ordered: true,
    entries: list.map((p) => ({
      key: p.alias,
      value: property(p, owner),
      matchKey: p.key ?? propertyKeyFor(owner.typeKey, p.alias, owner.shipped),
    })),
  }
}

/** What a tab or a group is known by: its alias, its name, then the properties it holds. */
export const held = (item: Desired): string[] => {
  if (item.kind !== 'object') return []
  const said = (key: string) => {
    const entry = item.entries.find((e) => e.key === key)?.value
    return entry?.kind === 'value' && typeof entry.value === 'string' ? [entry.value] : []
  }
  const inside = item.entries.flatMap((e) =>
    e.key === 'properties' && e.value.kind === 'object'
      ? e.value.entries.map((p) => `property:${p.key}`)
      : [],
  )
  const fields = item.entries.flatMap((e) =>
    (e.key === 'fields' || e.key === 'groups') && e.value.kind === 'list'
      ? e.value.items.flatMap((inner) =>
          held(inner).flatMap((t) =>
            t.startsWith('alias:') && e.key === 'fields'
              ? [`field:${t.slice('alias:'.length)}`]
              : t.startsWith('field:')
                ? [t]
                : [],
          ),
        )
      : [],
  )
  return [
    ...said('alias').map((a) => `alias:${a}`),
    ...said('key').map((k) => `key:${k}`),
    ...said('name').map((n) => `name:${n}`),
    ...said('caption').map((c) => `caption:${c}`),
    ...inside,
    ...fields,
  ]
}

const group = (g: SchemaGroup, owner: Owner): Desired =>
  new Entries()
    .set('name', g.name)
    .set('alias', g.alias)
    .some('properties', properties(g.properties, owner))
    .object()

const groups = (list: readonly SchemaGroup[], owner: Owner): Desired & { kind: 'list' } => ({
  kind: 'list',
  items: list.map((g) => group(g, owner)),
  match: held,
})

const tab = (t: SchemaTab, owner: Owner): Desired =>
  new Entries()
    .set('name', t.name)
    .set('alias', t.alias)
    .some('properties', properties(t.properties, owner))
    .some('groups', groups(t.groups, owner))
    .object()

type TypeKind = Exclude<DefinedKind, 'data'>

const SCHEMA_KIND: Record<TypeKind, SchemaTypeKind> = {
  page: 'document',
  block: 'document',
  composition: 'document',
  form: 'document',
  media: 'media',
  member: 'member',
}
const COMPOSES: Record<TypeKind, DefinedKind> = {
  page: 'composition',
  block: 'composition',
  composition: 'composition',
  form: 'composition',
  media: 'media',
  member: 'member',
}

/** A setting a kind cannot hold, which a save would otherwise lose without a word. */
function unsayable(kind: TypeKind, t: SchemaContentType): string | undefined {
  if (kind === 'form') {
    const property = t.properties.find((p) => notForField(p))
    return (
      notForForms(t) ??
      (property && `\`${notForField(property)}\` on "${property.alias}" is not for a form's type`)
    )
  }
  if (t.formType) return "a form's type is made with `formType`"
  const page = kind === 'page'
  const placed = page || kind === 'block' || kind === 'composition'
  if (placed && t.isElement !== (kind === 'block'))
    return t.isElement
      ? 'an element type is a block type, made with `blockType`'
      : 'a block type is an element type'
  const tree = page || kind === 'media'
  if (!tree && kind !== 'member' && t.allowAtRoot) return `a ${kind} is never at the root`
  if (!tree && t.allowChildren.length > 0) return `a ${kind} has no children`
  if (placed && !page && t.collection) return `a ${kind} has no list of children`
  if ((kind === 'page' || kind === 'composition') && t.allowInLibrary)
    return 'only a block type is offered in the Library'
  if (!page && t.siteSettings) return "only a page type is a site's settings"
  return undefined
}

function contentType(kind: TypeKind, t: SchemaContentType): Desired & { kind: 'object' } {
  const schemaKind = SCHEMA_KIND[kind]
  const problem = unsayable(kind, t)
  if (problem) throw new DefinitionWriteError(`"${t.alias}" cannot be saved: ${problem}.`)
  const derived = typeKeyFor(schemaKind, t.alias)
  const owner: Owner = {
    typeKey: t.key ?? derived,
    shipped: shippedPropertyKeys(schemaKind, t.alias),
  }
  const page = kind === 'page'
  const tree = page || kind === 'media'
  const placed = page || kind === 'block' || kind === 'composition'
  const out = new Entries()
    .set('key', isDerived(t.key, derived) ? undefined : t.key)
    .set('name', t.name)
    .set('description', t.description)
    .set('notes', t.notes)
    .flag('icon', t.icon, 'icon-document')
  if (kind === 'form')
    return out
      .set('minimumSubmitSeconds', t.formType?.minimumSubmitSeconds)
      .set('maxEntries', t.formType?.maxEntries)
      .set('requiresApproval', t.formType?.requiresApproval)
      .some('compositions', names(t.compositions, COMPOSES[kind]))
      .set('since', t.since)
      .some('properties', properties(t.properties, owner))
      .object()
  if (tree || kind === 'member') out.flag('allowAtRoot', t.allowAtRoot, false)
  if (!page && kind !== 'composition') out.flag('allowInLibrary', t.allowInLibrary, false)
  out
    .flag('variesByCulture', t.variesByCulture, false)
    .flag('variesBySegment', t.variesBySegment, false)
    .flag('leaveOutWhereMissing', t.leaveOutWhereMissing, false)
    .some('compositions', names(t.compositions, COMPOSES[kind]))
  if (tree)
    out.some('allowChildren', names(t.allowChildren, page ? 'page' : 'media'), { getter: true })
  if (!placed || page) out.add('collection', t.collection ? name(t.collection, 'data') : undefined)
  out.set('since', t.since)
  if (page) {
    out.set('siteSearch', t.siteSearch === false ? false : undefined)
    out.flag('siteSettings', t.siteSettings, false)
    out.some(
      'cleanup',
      new Entries()
        .flag('prevent', t.cleanup.prevent, false)
        .set('keepAllNewerThanDays', t.cleanup.keepAllNewerThanDays)
        .set('keepLatestPerDayForDays', t.cleanup.keepLatestPerDayForDays)
        .object(),
    )
    const seo = new Entries()
    for (const field of SEO_MAPPING_FIELDS) seo.set(field, t.seo?.[field])
    if (seo.entries.length > 0) out.add('seo', seo.object())
  }
  return out
    .some('properties', properties(t.properties, owner))
    .some('groups', groups(t.groups ?? [], owner))
    .some('tabs', { kind: 'list', items: t.tabs.map((x) => tab(x, owner)), match: held })
    .object()
}

const blockNamed = (item: Desired): string[] => {
  const element = item.kind === 'object' ? item.entries.find((e) => e.key === 'element') : undefined
  return element?.value.kind === 'name' ? [`element:${element.value.name}`] : []
}

function block(b: SchemaBlock, dataTypeKey: string): Desired {
  return new Entries()
    .add('element', name(b.element, 'block'))
    .add('settings', b.settings ? name(b.settings, 'block') : undefined)
    .set('label', b.label)
    .set('size', b.size)
    .set('background', b.background)
    .set('iconColor', b.iconColor)
    .set('thumbnail', b.thumbnail)
    .set('group', b.group)
    .set('allowAtRoot', b.allowAtRoot)
    .set('allowInAreas', b.allowInAreas)
    .set('columnSpans', b.columnSpans)
    .set('rowSpan', b.rowSpan)
    .set('areaColumns', b.areaColumns)
    .add(
      'areas',
      b.areas
        ? {
            kind: 'list',
            match: held,
            items: b.areas.map((a) =>
              new Entries()
                .set(
                  'key',
                  isDerived(a.key, areaKeyFor(dataTypeKey, b.element, a.alias)) ? undefined : a.key,
                )
                .set('alias', a.alias)
                .set('columnSpan', a.columnSpan)
                .set('rowSpan', a.rowSpan)
                .set('createLabel', a.createLabel)
                .set('min', a.min)
                .set('max', a.max)
                .add(
                  'allow',
                  a.allow
                    ? {
                        kind: 'list',
                        items: a.allow.map((entry) =>
                          entry.element && entry.min === undefined && entry.max === undefined
                            ? name(entry.element, 'block')
                            : new Entries()
                                .add(
                                  'element',
                                  entry.element ? name(entry.element, 'block') : undefined,
                                )
                                .set('group', entry.group)
                                .set('min', entry.min)
                                .set('max', entry.max)
                                .object(),
                        ),
                      }
                    : undefined,
                )
                .object(),
            ),
          }
        : undefined,
    )
    .object()
}

function dataType(d: SchemaDataType): Desired & { kind: 'object' } {
  const config = Object.fromEntries(
    Object.keys(d.config)
      .sort()
      .map((key) => [key, d.config[key]]),
  )
  return new Entries()
    .set('key', isDerived(d.key, dataTypeKeyFor(d.alias)) ? undefined : d.key)
    .set('name', d.name)
    .set('notes', d.notes)
    .set('editor', d.editor)
    .set('editorUi', d.editorUi)
    .set('since', d.since)
    .some('config', plain(config) as Desired & { kind: 'object' })
    .add(
      'blocks',
      d.blocks
        ? {
            kind: 'list',
            items: d.blocks.map((b) => block(b, d.key ?? dataTypeKeyFor(d.alias))),
            match: blockNamed,
          }
        : undefined,
    )
    .object()
}

const desiredFor = (kind: DefinedKind, model: SchemaContentType | SchemaDataType) =>
  kind === 'data'
    ? dataType(model as SchemaDataType)
    : contentType(kind, model as SchemaContentType)

// ── Printing ────────────────────────────────────────────────────────────────

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** The words a TypeScript module can't export a definition as. */
const RESERVED_WORDS: ReadonlySet<string> = new Set(
  (
    'arguments await break case catch class const continue debugger default delete do else enum eval ' +
    'export extends false finally for function if implements import in instanceof interface let new null ' +
    'package private protected public return static super switch this throw true try typeof var void ' +
    'while with yield'
  ).split(' '),
)

/** What a definition's own file may import to make it, which it can't also be called. */
const helpersOf = (kind: SchemaTypeKind | 'data'): readonly string[] =>
  kind === 'document'
    ? (['page', 'block', 'composition', 'form'] as const).map((k) => DEFINITION_HELPERS[k])
    : [DEFINITION_HELPERS[kind]]

/**
 * Why `alias` can't be a definition's, which its file is called and exports; undefined where it
 * can. A save asks it before anything is kept, and the file's writer asks it again.
 */
export function definitionAliasProblem(
  kind: SchemaTypeKind | 'data',
  alias: string,
): string | undefined {
  const rule = 'letters, digits and _, starting with a letter'
  if (alias === '') return `A type needs an alias: ${rule}.`
  if (!IDENTIFIER.test(alias)) return `"${alias}" can't be an alias. Use ${rule}.`
  if (RESERVED_WORDS.has(alias) || helpersOf(kind).includes(alias))
    return `"${alias}" can't be an alias, because it already means something in code. Choose another.`
  return undefined
}
const keyText = (key: string) => (IDENTIFIER.test(key) ? key : quoted(key))

/** A string as the formatter writes it: in double quotes when that saves escaping an apostrophe. */
function quoted(text: string): string {
  const mark = text.includes("'") && !text.includes('"') ? '"' : "'"
  let body = ''
  for (const c of text) {
    const code = c.charCodeAt(0)
    if (c === '\\') body += '\\\\'
    else if (c === mark) body += `\\${mark}`
    else if (c === '\n') body += '\\n'
    else if (c === '\r') body += '\\r'
    else if (c === '\t') body += '\\t'
    // Line separators end a line in JavaScript, and control characters are not for reading.
    else if (code < 0x20 || code === 0x2028 || code === 0x2029)
      body += `\\u${code.toString(16).padStart(4, '0')}`
    else body += c
  }
  return `${mark}${body}${mark}`
}

const said = (entries: readonly DesiredEntry[]) => entries.filter((e) => !e.implied)

const called = (d: Desired & { kind: 'extensionField' }, settings: string | undefined) =>
  `${EXTENSION_FIELD_HELPER}(${[inline(d.name), ...(settings ? [settings] : [])].join(', ')})`

/** On one line, or undefined where it cannot be. */
function inline(d: Desired): string | undefined {
  switch (d.kind) {
    case 'value':
      return typeof d.value === 'string' ? quoted(d.value) : String(d.value)
    case 'name':
      return d.name
    case 'text':
      return d.text.includes('\n') ? undefined : d.text
    case 'extensionField': {
      const settings = d.settings && inline(d.settings)
      return d.settings && settings === undefined ? undefined : called(d, settings)
    }
    case 'list': {
      // The formatter gives each of several objects a line of its own.
      const objects = d.items.every((i) => i.kind === 'object' && said(i.entries).length > 1)
      if (objects && d.items.length > 1) return undefined
      const items = d.items.map(inline)
      return items.some((i) => i === undefined) ? undefined : `[${items.join(', ')}]`
    }
    case 'object': {
      const entries = said(d.entries)
      if (entries.length === 0) return '{}'
      if (entries.some((e) => e.getter)) return undefined
      const parts = entries.map((e) => {
        const v = inline(e.value)
        return v === undefined ? undefined : `${keyText(e.key)}: ${v}`
      })
      return parts.some((p) => p === undefined) ? undefined : `{ ${parts.join(', ')} }`
    }
  }
}

/** One entry, its first line not indented: `key: value` or the getter. */
function printEntry(entry: DesiredEntry, indent: string): string {
  if (entry.getter)
    return `get ${keyText(entry.key)}() {\n${indent}  return ${print(entry.value, `${indent}  `, 9)}\n${indent}}`
  const key = keyText(entry.key)
  return `${key}: ${print(entry.value, indent, key.length + 2)}`
}

/**
 * A value, its first line not indented and the rest at `indent`. `before` is
 * what stands on the first line ahead of it. `expand` puts every entry on a
 * line of its own whatever its length.
 */
function print(d: Desired, indent: string, before = 0, expand = false): string {
  const flat = inline(d)
  if (flat !== undefined && !expand && indent.length + before + flat.length + 1 <= WIDTH)
    return flat
  const inner = `${indent}  `
  if (d.kind === 'list')
    return `[\n${d.items.map((i) => `${inner}${print(i, inner)},\n`).join('')}${indent}]`
  if (d.kind === 'object')
    return `{\n${said(d.entries)
      .map((e) => `${inner}${printEntry(e, inner)},\n`)
      .join('')}${indent}}`
  if (d.kind === 'text') return d.text
  if (d.kind === 'extensionField')
    return called(d, d.settings && print(d.settings, indent, before, true))
  return flat as string
}

// ── Imports ─────────────────────────────────────────────────────────────────

const posix = (path: string) => path.split(sep).join('/')

function importPath(from: string, to: string): string {
  const path = posix(relative(dirname(from), to))
  return path.startsWith('.') ? path : `./${path}`
}

function references(d: Desired, into: Map<string, DefinedKind | 'helper'>): void {
  if (d.kind === 'name') {
    if (d.takes) into.set(d.name, d.takes)
  } else if (d.kind === 'extensionField') into.set(EXTENSION_FIELD_HELPER, 'helper')
  else if (d.kind === 'list') for (const item of d.items) references(item, into)
  else if (d.kind === 'object') for (const e of said(d.entries)) references(e.value, into)
}

/** Each name a definition uses, with the module or the file it comes from. */
function sources(
  alias: string,
  kind: DefinedKind,
  desired: Desired,
  places: DefinitionPlaces,
): Map<string, string> {
  const used = new Map<string, DefinedKind | 'helper'>()
  references(desired, used)
  const out = new Map<string, string>([[DEFINITION_HELPERS[kind], DEFINITIONS_MODULE]])
  for (const [reference, takes] of used) {
    if (reference === alias) continue
    if (takes === 'helper') {
      out.set(reference, DEFINITIONS_MODULE)
      continue
    }
    const file = places.fileOf(takes, reference)
    if (file) out.set(reference, file)
    else if (mayName(kind, takes, places.builtIns.get(reference)))
      out.set(reference, DEFINITIONS_MODULE)
    else
      throw new DefinitionWriteError(
        `"${alias}" cannot name "${reference}": it is not kept as a TypeScript file, and a definition names another by importing its file.`,
      )
  }
  return out
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' })

function importLine(list: readonly string[], from: string, typeOnly = false): string {
  const start = typeOnly ? 'import type' : 'import'
  const sorted = [...list].sort(byName)
  const flat = `${start} { ${sorted.join(', ')} } from ${quoted(from)}`
  if (flat.length <= WIDTH) return flat
  return `${start} {\n${sorted.map((n) => `  ${n},\n`).join('')}} from ${quoted(from)}`
}

function importLines(file: string, from: ReadonlyMap<string, string>): string[] {
  const byModule = new Map<string, string[]>()
  for (const [reference, source] of from) {
    const module = source === DEFINITIONS_MODULE ? source : importPath(file, source)
    byModule.set(module, [...(byModule.get(module) ?? []), reference])
  }
  const order = [...byModule.keys()].sort((a, b) =>
    a === DEFINITIONS_MODULE ? -1 : b === DEFINITIONS_MODULE ? 1 : byName(a, b),
  )
  return order.map((module) => importLine(byModule.get(module) as string[], module))
}

// ── A new file ──────────────────────────────────────────────────────────────

/** A definition written from nothing, as every new one is. */
export function printDefinition(
  kind: DefinedKind,
  model: SchemaContentType | SchemaDataType,
  file: string,
  places: DefinitionPlaces,
): string {
  const desired = desiredFor(kind, model)
  const helper = DEFINITION_HELPERS[kind]
  const imports = importLines(file, sources(model.alias, kind, desired, places))
  return `${imports.join('\n')}\n\nexport const ${model.alias} = ${helper}(${print(desired, '', 0, true)})\n`
}

// ── Changing a file that is there ───────────────────────────────────────────

export interface Edit {
  start: number
  end: number
  text: string
}

function applied(source: string, start: number, end: number, edits: readonly Edit[]): string {
  let out = ''
  let at = start
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < at) throw new DefinitionWriteError('Two changes to one place in a definition.')
    out += source.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return out + source.slice(at, end)
}

type Item = ObjectEntry | ValueNode

class Patcher {
  /** Every property written in the file, by alias, for one that moves to another tab. */
  private readonly written = new Map<string, { entry: ObjectEntry; region: Span }>()

  constructor(
    private readonly source: string,
    /** The key a property written in the file has, said or derived. */
    private readonly keyOf: (alias: string, entry: ObjectEntry) => string,
    root: ObjectNode | ArrayNode,
  ) {
    this.index(root, false)
  }

  private index(node: ValueNode, inProperties: boolean): void {
    if (node.kind === 'array') for (const item of node.items) this.index(item, false)
    if (node.kind !== 'object') return
    const lined = this.lined(node, node.entries)
    for (const [i, entry] of node.entries.entries()) {
      if (inProperties && lined)
        this.written.set(entry.key, { entry, region: this.spaced(entry, node.entries[i - 1]) })
      this.index(entry.value, entry.key === 'properties' && !inProperties)
    }
  }

  private lineStart(offset: number): number {
    return this.source.lastIndexOf('\n', offset - 1) + 1
  }

  private indentAt(offset: number): string {
    const start = this.lineStart(offset)
    return /^[ \t]*/.exec(this.source.slice(start, offset))?.[0] ?? ''
  }

  private top(item: Item): number {
    return item.leading[0]?.start ?? item.start
  }

  /** Where an item's text ends: after its comma and a comment on its line. */
  private tail(item: Item): { comma: boolean; end: number } {
    const s = this.source
    let at = item.end
    while (s[at] === ' ' || s[at] === '\t') at++
    const comma = s[at] === ','
    if (comma) at++
    if (item.trailing) at = item.trailing.end
    while (s[at] === ' ' || s[at] === '\t' || s[at] === '\r') at++
    return { comma, end: s[at] === '\n' ? at + 1 : at }
  }

  /** An item's lines, whole: its comments above, its comma, the comment after it. */
  private region(item: Item): Span {
    return { start: this.lineStart(this.top(item)), end: this.tail(item).end }
  }

  /** The same with the blank lines above it, which go where it goes. */
  private spaced(item: Item, before: Item | undefined): Span {
    const region = this.region(item)
    return before ? { start: this.region(before).end, end: region.end } : region
  }

  /** True where every item has lines of its own, so one can be added or taken out alone. */
  private lined(container: ObjectNode | ArrayNode, items: readonly Item[]): boolean {
    const s = this.source
    const alone = (offset: number) => s.slice(this.lineStart(offset), offset).trim() === ''
    if (items.length === 0 || !alone(container.end - 1)) return false
    let before = container.start
    for (const item of items) {
      const region = this.region(item)
      if (!alone(this.top(item)) || region.start <= before || s[region.end - 1] !== '\n')
        return false
      before = region.end - 1
    }
    return true
  }

  private same(node: ValueNode, d: Desired): boolean {
    switch (d.kind) {
      case 'value':
        return d.value === null
          ? node.kind === 'null'
          : (node.kind === 'string' || node.kind === 'number' || node.kind === 'boolean') &&
              node.value === d.value
      case 'name':
        return node.kind === 'name' && node.name === d.name
      case 'text':
        return false
      case 'extensionField':
        return (
          node.kind === 'extensionField' &&
          this.same(node.name, d.name) &&
          (node.settings && d.settings
            ? this.same(node.settings, d.settings)
            : (node.settings?.entries.length ?? 0) === 0 && !d.settings)
        )
      case 'list':
        return (
          node.kind === 'array' &&
          node.items.length === d.items.length &&
          node.items.every((item, i) => this.same(item, d.items[i] as Desired))
        )
      case 'object': {
        if (node.kind !== 'object') return false
        const wanted = said(d.entries)
        return (
          node.entries.length === wanted.length &&
          node.entries.every((e, i) => {
            const w = wanted[i] as DesiredEntry
            return e.key === w.key && !!e.getter === !!w.getter && this.same(e.value, w.value)
          })
        )
      }
    }
  }

  /** The changes that make `node` say `d`. */
  value(node: ValueNode, d: Desired): Edit[] {
    if (d.kind === 'object' && node.kind === 'object') return this.object(node, d)
    if (d.kind === 'list' && d.match && node.kind === 'array') return this.list(node, d)
    if (this.same(node, d)) return []
    const column = node.start - this.lineStart(node.start)
    const indent = this.indentAt(node.start)
    return [{ start: node.start, end: node.end, text: print(d, indent, column - indent.length) }]
  }

  private entry(existing: ObjectEntry, given: DesiredEntry): Edit[] {
    const wanted = this.withItsKey(existing, given)
    if (!!existing.getter !== !!wanted.getter) {
      const indent = this.indentAt(existing.start)
      return [{ start: existing.start, end: existing.end, text: printEntry(wanted, indent) }]
    }
    const renamed: Edit[] =
      existing.key === wanted.key
        ? []
        : [{ start: existing.keySpan.start, end: existing.keySpan.end, text: keyText(wanted.key) }]
    return [...renamed, ...this.value(existing.value, wanted.value)]
  }

  /** A property whose line has another's key is written with its own, derived or not (story 928). */
  private withItsKey(existing: ObjectEntry, wanted: DesiredEntry): DesiredEntry {
    const { matchKey, value: said } = wanted
    if (!matchKey || said.kind !== 'object' || said.entries.some((e) => e.key === 'key'))
      return wanted
    if (this.keyOf(existing.key, existing).toLowerCase() === matchKey.toLowerCase()) return wanted
    if (existing.value.kind !== 'object' || !existing.value.entries.some((e) => e.key === 'key'))
      return wanted
    return {
      ...wanted,
      value: { ...said, entries: [{ key: 'key', value: value(matchKey) }, ...said.entries] },
    }
  }

  private object(node: ObjectNode, d: Desired & { kind: 'object' }): Edit[] {
    const left = new Set(node.entries)
    const pairs = new Map<DesiredEntry, ObjectEntry>()
    for (const wanted of d.entries) {
      const found = node.entries.find((e) => left.has(e) && e.key === wanted.key)
      if (!found) continue
      pairs.set(wanted, found)
      left.delete(found)
    }
    // A property under another name with the key it had is the same property, renamed.
    for (const wanted of d.entries) {
      if (pairs.has(wanted) || !wanted.matchKey) continue
      const found = [...left].find((e) => this.keyOf(e.key, e) === wanted.matchKey)
      if (!found) continue
      pairs.set(wanted, found)
      left.delete(found)
    }
    // A key written by hand stays, whatever the model derives.
    const kept = new Set([...left].filter((e) => !d.ordered && e.key === 'key'))
    const order: Array<
      { wanted: DesiredEntry; existing?: ObjectEntry } | { existing: ObjectEntry }
    > = d.ordered
      ? d.entries
          .filter((w) => pairs.has(w) || !w.implied)
          .map((wanted) => ({ wanted, existing: pairs.get(wanted) }))
      : this.placed(node, d, pairs, kept)
    return this.rebuild(node, node.entries, order, (existing, wanted) =>
      this.entry(existing, wanted),
    )
  }

  /** The lines there, in the order they are in, with each new one after the line it follows. */
  private placed(
    node: ObjectNode,
    d: Desired & { kind: 'object' },
    pairs: ReadonlyMap<DesiredEntry, ObjectEntry>,
    kept: ReadonlySet<ObjectEntry>,
  ) {
    const wantedOf = new Map([...pairs].map(([wanted, existing]) => [existing, wanted]))
    const order: Array<
      { wanted: DesiredEntry; existing?: ObjectEntry } | { existing: ObjectEntry }
    > = node.entries.flatMap((existing) => {
      const wanted = wantedOf.get(existing)
      return wanted ? [{ wanted, existing }] : kept.has(existing) ? [{ existing }] : []
    })
    d.entries.forEach((wanted, i) => {
      if (pairs.has(wanted) || wanted.implied) return
      const before = d.entries.slice(0, i).reverse()
      let at = 0
      for (const earlier of before) {
        const found = order.findIndex((o) => 'wanted' in o && o.wanted === earlier)
        if (found !== -1) {
          at = found + 1
          break
        }
      }
      order.splice(at, 0, { wanted })
    })
    return order
  }

  private list(node: ArrayNode, d: Desired & { kind: 'list' }): Edit[] {
    const match = d.match as (item: Desired) => string[]
    const left = new Set(node.items)
    const tokens = new Map(node.items.map((item) => [item, this.tokensOf(item)]))
    const pairs = new Map<Desired, ValueNode>()
    const wantedTokens = d.items.map((item) => match(item))
    // By alias, then by name, then by what it holds: the first that tells one apart.
    for (const prefix of [
      'alias:',
      'element:',
      'key:',
      'name:',
      'host:',
      'node:',
      'field:',
      'caption:',
      '',
    ]) {
      d.items.forEach((wanted, i) => {
        if (pairs.has(wanted)) return
        const mine = (wantedTokens[i] as string[]).filter((t) =>
          prefix ? t.startsWith(prefix) : t.startsWith('property:'),
        )
        if (mine.length === 0) return
        let best: ValueNode | undefined
        let most = 0
        for (const item of left) {
          const theirs = tokens.get(item) as string[]
          const shared = mine.filter((t) => theirs.includes(t)).length
          if (shared > most) {
            most = shared
            best = item
          }
        }
        if (!best) return
        pairs.set(wanted, best)
        left.delete(best)
      })
    }
    const order = d.items.map((wanted) => ({ wanted, existing: pairs.get(wanted) }))
    return this.rebuild(node, node.items, order, (existing, wanted) => this.value(existing, wanted))
  }

  /** What an item written in the file is known by, as `held` says of a wanted one. */
  private tokensOf(item: ValueNode): string[] {
    if (item.kind !== 'object') return []
    const out: string[] = []
    for (const entry of item.entries) {
      const v = entry.value
      if (
        (entry.key === 'alias' ||
          entry.key === 'name' ||
          entry.key === 'key' ||
          entry.key === 'caption') &&
        v.kind === 'string'
      )
        out.push(`${entry.key}:${v.value}`)
      if ((entry.key === 'fields' || entry.key === 'groups') && v.kind === 'array')
        for (const inner of v.items)
          out.push(
            ...this.tokensOf(inner).flatMap((t) =>
              t.startsWith('alias:') && entry.key === 'fields'
                ? [`field:${t.slice('alias:'.length)}`]
                : t.startsWith('field:')
                  ? [t]
                  : [],
            ),
          )
      if (entry.key === 'element' && v.kind === 'name') out.push(`element:${v.name}`)
      // A domain is known by its host, then by its page.
      if ((entry.key === 'host' || entry.key === 'node') && v.kind === 'string')
        out.push(`${entry.key}:${v.value}`)
      if (entry.key === 'properties' && v.kind === 'object')
        out.push(...v.entries.map((p) => `property:${p.key}`))
    }
    return out
  }

  /**
   * A container's items as they should be. Nothing added, taken out or moved:
   * each item's own changes. Otherwise the items are laid out again in their
   * order, each one's text carried as it was written.
   */
  private rebuild<E extends Item, W extends Desired | DesiredEntry>(
    node: ObjectNode | ArrayNode,
    items: readonly E[],
    order: ReadonlyArray<{ wanted?: W; existing?: E }>,
    change: (existing: E, wanted: W) => Edit[],
  ): Edit[] {
    const unchangedShape =
      order.length === items.length && order.every((o, i) => o.existing === items[i])
    const within = (o: { wanted?: W; existing?: E }) =>
      o.existing && o.wanted ? change(o.existing, o.wanted) : []
    if (unchangedShape) return order.flatMap(within)

    const printed = (wanted: W, indent: string) =>
      'key' in wanted ? printEntry(wanted, indent) : print(wanted, indent)
    if (order.every((o) => !o.wanted && !o.existing) || order.length === 0)
      return [{ start: node.start, end: node.end, text: node.kind === 'object' ? '{}' : '[]' }]
    if (!this.lined(node, items)) {
      // Not one item to a line: the container is written again, on one line where it fits.
      const indent = this.indentAt(node.start)
      const wanted = order.flatMap((o) => (o.wanted ? [o.wanted] : []))
      const again: Desired =
        node.kind === 'object'
          ? {
              kind: 'object',
              entries: (wanted as DesiredEntry[]).map(({ implied: _, ...entry }) => entry),
            }
          : { kind: 'list', items: wanted as Desired[] }
      const column = node.start - this.lineStart(node.start)
      return [
        { start: node.start, end: node.end, text: print(again, indent, column - indent.length) },
      ]
    }

    const first = items[0] as E
    const indent = this.indentAt(this.top(first))
    const text = order
      .map((o, at) => {
        const wanted = o.wanted as W
        const lines = o.existing
          ? this.carried(
              o.existing,
              this.spaced(o.existing, items[items.indexOf(o.existing) - 1]),
              within(o),
              indent,
            )
          : (('key' in wanted ? this.moved(wanted as DesiredEntry, indent) : undefined) ??
            `${indent}${printed(wanted, indent)},\n`)
        // The first item has no blank line above it.
        return at === 0 ? lines.replace(/^(?:[ \t]*\n)+/, '') : lines
      })
      .join('')
    return [{ start: this.region(first).start, end: this.region(items.at(-1) as E).end, text }]
  }

  /** An item's lines as written, with its own changes and a comma after it. */
  private carried(item: Item, region: Span, edits: readonly Edit[], indent: string): string {
    const comma: Edit[] = this.tail(item).comma
      ? []
      : [{ start: item.end, end: item.end, text: ',' }]
    const text = applied(this.source, region.start, region.end, [...edits, ...comma])
    const was = this.indentAt(this.top(item))
    if (was === indent) return text
    return text
      .split('\n')
      .map((line) => (line.startsWith(was) ? indent + line.slice(was.length) : line))
      .join('\n')
  }

  /** A property that is new here and written elsewhere in the file: brought over as it was. */
  private moved(wanted: DesiredEntry, indent: string): string | undefined {
    if (!wanted.matchKey) return undefined
    const found =
      this.written.get(wanted.key) ??
      [...this.written.values()].find((w) => this.keyOf(w.entry.key, w.entry) === wanted.matchKey)
    if (!found) return undefined
    return this.carried(found.entry, found.region, this.entry(found.entry, wanted), indent)
  }
}

/** The imports of a file that is there, changed to what its definition now uses. */
function importEdits(
  source: string,
  imports: readonly ImportNode[],
  from: string,
  to: string,
  wanted: ReadonlyMap<string, string>,
): Edit[] {
  const edits: Edit[] = []
  const left = new Map(wanted)
  const lineEnd = (offset: number) => {
    const at = source.indexOf('\n', offset)
    return at === -1 ? source.length : at + 1
  }
  let packageImport: ImportNode | undefined
  for (const statement of imports) {
    if (statement.typeOnly) continue
    const isPackage = !statement.from.startsWith('.')
    const target = isPackage ? statement.from : resolve(dirname(from), statement.from)
    const kept = statement.names
      .map((n) => n.name)
      .filter((reference) => left.get(reference) === target)
    for (const reference of kept) left.delete(reference)
    if (statement.from === DEFINITIONS_MODULE && !packageImport) {
      packageImport = statement
      continue
    }
    const path = isPackage ? statement.from : importPath(to, target)
    if (kept.length === statement.names.length && path === statement.from) continue
    if (kept.length === 0) {
      const start = source.lastIndexOf('\n', statement.start - 1) + 1
      edits.push({ start, end: lineEnd(statement.end), text: '' })
    } else edits.push({ start: statement.start, end: statement.end, text: importLine(kept, path) })
  }
  const fromPackage = [...left].filter(([, s]) => s === DEFINITIONS_MODULE).map(([n]) => n)
  const added = [...left].filter(([, s]) => s !== DEFINITIONS_MODULE)
  if (packageImport) {
    const kept = packageImport.names
      .map((n) => n.name)
      .filter((n) => wanted.get(n) === DEFINITIONS_MODULE)
    const now = [...new Set([...kept, ...fromPackage])]
    if (now.length !== packageImport.names.length || fromPackage.length > 0)
      edits.push({
        start: packageImport.start,
        end: packageImport.end,
        text: importLine(now, DEFINITIONS_MODULE),
      })
  }
  const lines = [
    ...(packageImport || fromPackage.length === 0
      ? []
      : [importLine(fromPackage, DEFINITIONS_MODULE)]),
    ...importLines(to, new Map(added)),
  ]
  if (lines.length > 0) {
    const last = imports.at(-1)
    const at = last ? lineEnd(last.end) : 0
    edits.push({ start: at, end: at, text: `${lines.join('\n')}\n${last ? '' : '\n'}` })
  }
  return edits
}

/**
 * A definition's text changed to say `model`, and nothing else in it touched.
 * `to` is where the file will be, when it is being moved or renamed.
 */
export function patchDefinition(
  def: DefinitionFile,
  model: SchemaContentType | SchemaDataType,
  places: DefinitionPlaces,
  to: string = def.file,
): string {
  const desired = desiredFor(def.kind, model)
  const { syntax, source } = def
  const schemaKind = def.kind === 'data' ? undefined : SCHEMA_KIND[def.kind]
  const saidKey = syntax.argument.entries.find((e) => e.key === 'key')?.value
  const typeKey =
    saidKey?.kind === 'string'
      ? saidKey.value
      : schemaKind
        ? typeKeyFor(schemaKind, def.alias)
        : dataTypeKeyFor(def.alias)
  const shipped = schemaKind
    ? shippedPropertyKeys(schemaKind, def.alias)
    : new Map<string, string>()
  const patcher = new Patcher(
    source,
    (alias, entry) => {
      const key =
        entry.value.kind === 'object'
          ? entry.value.entries.find((e) => e.key === 'key')?.value
          : undefined
      return key?.kind === 'string' ? key.value : propertyKeyFor(typeKey, alias, shipped)
    },
    syntax.argument,
  )
  const edits = patcher.value(syntax.argument, desired)
  if (model.alias !== def.alias)
    edits.push({ start: syntax.nameSpan.start, end: syntax.nameSpan.end, text: model.alias })
  edits.push(
    ...importEdits(
      source,
      syntax.imports,
      def.file,
      to,
      sources(model.alias, def.kind, desired, places),
    ),
  )
  return applied(source, 0, source.length, edits)
}

/** Every bare name in a value, for a rename that reaches another file. */
function nameNodes(node: ValueNode, alias: string, into: Span[]): void {
  if (node.kind === 'name' && node.name === alias) into.push({ start: node.start, end: node.end })
  else if (node.kind === 'array') for (const item of node.items) nameNodes(item, alias, into)
  else if (node.kind === 'object') for (const e of node.entries) nameNodes(e.value, alias, into)
}

/** A file that imports a definition which moved or was renamed, following it. */
export function followDefinition(
  importer: DefinitionFile,
  was: { file: string; alias: string },
  now: { file: string; alias: string },
): string | undefined {
  const { syntax, source } = importer
  const edits: Edit[] = []
  for (const statement of syntax.imports) {
    if (!statement.from.startsWith('.')) continue
    if (resolve(dirname(importer.file), statement.from) !== was.file) continue
    edits.push({
      start: statement.fromSpan.start,
      end: statement.fromSpan.end,
      text: quoted(importPath(importer.file, now.file)),
    })
    if (was.alias === now.alias) continue
    for (const imported of statement.names)
      if (imported.name === was.alias)
        edits.push({ start: imported.span.start, end: imported.span.end, text: now.alias })
    const spans: Span[] = []
    nameNodes(syntax.argument, was.alias, spans)
    for (const span of spans) edits.push({ ...span, text: now.alias })
  }
  return edits.length > 0 ? applied(source, 0, source.length, edits) : undefined
}

/**
 * Where a definition of a kind is kept: under `components/`, its kind's folder, its own
 * folders, its alias (stories 520, 527); a member type in `schema/member-types/` (story 540).
 */
export function definitionPath(
  places: Pick<DefinitionPlaces, 'componentsDir' | 'schemaDir'>,
  kind: DefinedKind,
  alias: string,
  folder?: string,
): string {
  const dir =
    kind === 'data'
      ? DATA_TYPES_DIR
      : kind === 'media'
        ? MEDIA_TYPES_DIR
        : kind === 'member'
          ? MEMBER_TYPES_DIR
          : CONTENT_TYPES_DIR
  return join(
    kind === 'member' ? places.schemaDir : places.componentsDir,
    dir,
    ...(folder ?? '').split('/').filter(isPathPart),
    `${alias}${DEFINITION_EXTENSION}`,
  )
}

/** Refuses a text that the reader would not take back as the definition it is meant to be. */
export function assertReadable(file: string, shown: string, text: string, kind: DefinedKind): void {
  const read = readDefinition(file, shown, text, kind)
  if (read.problems.length > 0)
    throw new DefinitionWriteError(
      `Nothing was written: ${shown} would not read back. ${read.problems.map((p) => p.message).join('; ')}`,
    )
}

/** The patcher's parts, for the writer of a site's set-up in TypeScript (story 502). */
export const definitionWriting = {
  value,
  keyText,
  held,
  plain,
  print,
  quoted,
  importPath,
  importEdits,
  importLines,
  applied,
  /** A patcher for a file with no properties, which matches nothing by key. */
  patcher: (source: string, root: ObjectNode | ArrayNode) => new Patcher(source, () => '', root),
}
