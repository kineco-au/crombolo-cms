/**
 * What one file's change is, item by item (story 382): each kind from
 * `@crombolo/core`'s table, with its class, the thing it is about, and an id a
 * person accepts it by (`<kind>:<subject>`). A definition is compared as its
 * type or data type; any other file by whether it was added, changed, moved or
 * removed. Pure.
 */

import type { SchemaWorkflow } from '@crombolo/core'
import {
  CHANGE_CLASSES,
  type ChangeClass,
  type ChangeKind,
  currentDataType,
  needsAcceptance,
} from '@crombolo/core'
import {
  CONTENT_KINDS,
  type DefinedKind,
  definitionModel,
  readDefinition,
  SCHEMA_KIND,
} from './definition.ts'
import { DEFINITION_EXTENSION } from './definition-parse.ts'
import { fieldsPaired } from './fields-paired.ts'
import { builtInDefinitions } from './load.ts'
import {
  allProperties,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaLanguage,
  type SchemaTypeKind,
} from './model.ts'
import { languagesFromTable } from './parse.ts'
import { readSetupDefinition, setupModel } from './setup-definitions.ts'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
  WORKFLOWS_DIR,
} from './type-kind.ts'
import { workflowFromTable } from './workflows.ts'

/** One item of a change. */
export interface ChangeItem {
  id: string
  kind: ChangeKind
  class: ChangeClass
  /** What it is about: `type`, `type.property`, a data type's alias, or a file's path. */
  subject: string
  /** The type and property it touches, when it is a property's. */
  type?: string
  property?: string
  /** Whether a person must accept it by name or kind before it merges or applies. */
  accept: boolean
  says: string
  /** Story 842: the change in a few words, by the names people know: "Subtitle removed from Article". */
  title?: string
  /** What goes, by its name: "Subtitle", "Italian". */
  lost?: string
  /** Whether a type removed is of pages, media or members, not of blocks. */
  pageType?: true
}

const item = (
  kind: ChangeKind,
  subject: string,
  says: string,
  at: { type?: string; property?: string; title?: string; lost?: string; pageType?: true } = {},
): ChangeItem => ({
  id: `${kind}:${subject}`,
  kind,
  class: CHANGE_CLASSES[kind],
  subject,
  ...at,
  accept: needsAcceptance(kind),
  says,
})

/** What a definition says, which the items of its change are told from. */
export type DefinitionSaid =
  | { what: 'type'; kind: SchemaTypeKind; value: SchemaContentType }
  | { what: 'data-type'; value: SchemaDataType }
  | { what: 'languages'; value: readonly SchemaLanguage[] }
  | { what: 'workflow'; value: SchemaWorkflow }
  | { what: 'settings'; value: unknown }

/** The folders of a site whose `.type.ts` files are definitions, and what each holds. */
const DEFINED_FOLDERS: Record<string, DefinedKind | readonly DefinedKind[]> = {
  [`components/${CONTENT_TYPES_DIR}`]: CONTENT_KINDS,
  [`components/${DATA_TYPES_DIR}`]: 'data',
  [`components/${MEDIA_TYPES_DIR}`]: 'media',
  [`schema/${MEMBER_TYPES_DIR}`]: 'member',
}

const definedKindOf = (path: string): DefinedKind | readonly DefinedKind[] | undefined =>
  path.endsWith(DEFINITION_EXTENSION)
    ? DEFINED_FOLDERS[path.split('/').slice(0, 2).join('/')]
    : undefined

/** Every file an import names counts as read, so one file is read without the rest. */
const EVERY_FILE = { has: () => true } as unknown as ReadonlySet<string>

/** What one definition's text says, read on its own, by its path in the site; undefined where unread. */
export function saidOfText(path: string, text: string): DefinitionSaid | undefined {
  const kind = definedKindOf(path)
  if (kind) {
    const read = readDefinition(path, path, text, kind).definition
    if (!read) return undefined
    const index = { byFile: new Map(), unread: EVERY_FILE, builtIns: builtInDefinitions() }
    const built = definitionModel(read, index).value
    if (!built) return undefined
    return read.kind === 'data'
      ? { what: 'data-type', value: currentDataType(built as SchemaDataType) }
      : { what: 'type', kind: SCHEMA_KIND[read.kind], value: built as SchemaContentType }
  }
  if (!path.endsWith('.ts')) return undefined
  if (path === 'schema/languages.ts') {
    const value = setupModel(
      readSetupDefinition(path, path, text, 'languages'),
      path,
      languagesFromTable,
    ).value
    return value && { what: 'languages', value }
  }
  if (path.startsWith(`components/${WORKFLOWS_DIR}/`)) {
    const value = setupModel(
      readSetupDefinition(path, path, text, 'workflow'),
      path,
      workflowFromTable,
    ).value
    return value && { what: 'workflow', value }
  }
  return undefined
}

function typeItems(
  kind: SchemaTypeKind,
  before: SchemaContentType | undefined,
  after: SchemaContentType | undefined,
): ChangeItem[] {
  if (!before && !after) return []
  if (!before) {
    const type = after as SchemaContentType
    return [
      item('type-added', type.alias, `The type "${type.name}" is added.`, { type: type.alias }),
    ]
  }
  if (!after)
    return [
      item(
        'type-retired',
        before.alias,
        before.formType
          ? `The form's type "${before.name}" is removed; the entries sent with it are kept, and it can be brought back.`
          : `The type "${before.name}" is removed; its pages keep their values, and it can be brought back.`,
        {
          type: before.alias,
          title: `The type ${before.name} removed`,
          lost: before.name,
          ...(before.isElement || before.formType ? {} : { pageType: true }),
        },
      ),
    ]
  const out: ChangeItem[] = []
  const type = after.alias
  if (before.alias !== after.alias)
    out.push(
      item(
        'type-renamed',
        before.alias,
        `The type "${before.alias}" is renamed "${after.alias}".`,
        { type, title: `The type ${before.alias} renamed ${after.alias}` },
      ),
    )
  if (
    before.name !== after.name ||
    (before.description ?? '') !== (after.description ?? '') ||
    before.icon !== after.icon ||
    JSON.stringify(before.formType) !== JSON.stringify(after.formType) ||
    JSON.stringify(before.compositions) !== JSON.stringify(after.compositions)
  )
    out.push(
      item('type-described', type, `The type "${after.name}" is described differently.`, { type }),
    )
  const pairs = fieldsPaired(kind, before, after)
  for (const p of allProperties(after)) {
    const old = pairs.get(p)
    const subject = `${type}.${p.alias}`
    const at = { type, property: p.alias }
    if (!old) {
      out.push(item('property-added', subject, `"${p.name}" is added to "${after.name}".`, at))
      continue
    }
    if (old.alias !== p.alias)
      out.push(
        item(
          'property-renamed',
          `${type}.${old.alias}`,
          `"${old.alias}" on "${after.name}" is renamed "${p.alias}".`,
          { ...at, title: `${old.alias} on ${after.name} renamed ${p.alias}` },
        ),
      )
    if (old.type !== p.type)
      out.push(
        item(
          'property-editor-changed',
          subject,
          `"${p.name}" on "${after.name}" changes from ${old.type} to ${p.type}; values that cannot convert are lost.`,
          {
            ...at,
            title: `${p.name} on ${after.name} changed from ${old.type} to ${p.type}`,
            lost: p.name,
          },
        ),
      )
    if (!old.mandatory && p.mandatory)
      out.push(item('property-made-mandatory', subject, `"${p.name}" becomes required.`, at))
    if ((old.mandatory && !p.mandatory) || (old.regex && !p.regex))
      out.push(item('property-loosened', subject, `"${p.name}" accepts more than it did.`, at))
    if (p.regex && p.regex !== old.regex)
      out.push(
        item('property-tightened', subject, `"${p.name}" has a rule its values must meet.`, at),
      )
    if (old.variesByCulture && !p.variesByCulture)
      out.push(
        item(
          'property-made-invariant',
          subject,
          `"${p.name}" no longer varies by language; only one language's value is kept.`,
          {
            ...at,
            title: `${p.name} on ${after.name} no longer varies by language`,
            lost: p.name,
          },
        ),
      )
    if (!old.variesByCulture && p.variesByCulture)
      out.push(item('property-made-varying', subject, `"${p.name}" varies by language.`, at))
    if (old.variesByEnvironment && !p.variesByEnvironment)
      out.push(
        item(
          'property-environments-dropped',
          subject,
          `"${p.name}" no longer varies by environment; its shared value is kept and each environment's own value is dropped.`,
          {
            ...at,
            title: `${p.name} on ${after.name} no longer varies by environment`,
            lost: p.name,
          },
        ),
      )
    if (!old.variesByEnvironment && p.variesByEnvironment)
      out.push(
        item(
          'property-varies-by-environment',
          subject,
          `"${p.name}" varies by environment, its values kept as the shared value.`,
          at,
        ),
      )
    if (JSON.stringify(old.formField) !== JSON.stringify(p.formField))
      out.push(item('form-field-changed', subject, `"${p.name}" is asked differently.`, at))
    if (old.name !== p.name || (old.description ?? '') !== (p.description ?? ''))
      out.push(item('property-described', subject, `"${p.name}" is described differently.`, at))
  }
  const kept = new Set(pairs.values())
  for (const old of allProperties(before))
    if (!kept.has(old))
      out.push(
        item(
          'property-retired',
          `${type}.${old.alias}`,
          `"${old.name}" is removed from "${after.name}"; its values are kept, and it can be brought back.`,
          {
            type,
            property: old.alias,
            title: `${old.name} removed from ${after.name}`,
            lost: old.name,
          },
        ),
      )
  return out
}

/**
 * The items of one file's change, by its path in the site: a definition by what it says,
 * any other file as a file. `shown` is how the items name it.
 */
export function describeFileChange(
  path: string,
  before: string | null,
  after: string | null,
  shown = path,
): ChangeItem[] {
  if (before === after) return []
  const was = before === null ? null : saidOfText(path, before)
  const now = after === null ? null : saidOfText(path, after)
  if (was !== undefined && now !== undefined && (was ?? now))
    return describeDefinitionChange(shown, was, now)
  if (path === DICTIONARY_FILE && before !== null && after !== null)
    return dictionaryItems(shown, before, after)
  return fileItems(shown, before, after)
}

const fileItems = (path: string, before: unknown, after: unknown): ChangeItem[] => {
  if (before === null) return [item('file-added', path, `${path} is added.`)]
  if (after === null)
    return [item('file-removed', path, `${path} is removed.`, { title: `${path} removed` })]
  return [item('file-changed', path, `${path} changes.`)]
}

/** The items of a definition's change, from what it said before and says after; null where absent. */
export function describeDefinitionChange(
  path: string,
  before: DefinitionSaid | null,
  after: DefinitionSaid | null,
): ChangeItem[] {
  const what = (after ?? before)?.what
  if (!what) return []
  if (before && after && before.what !== after.what) return fileItems(path, before, after)
  if (JSON.stringify(before?.value) === JSON.stringify(after?.value)) return []
  const value = <T>(said: DefinitionSaid | null) => said?.value as T | undefined
  switch (what) {
    case 'type': {
      const said = after ?? before
      if (said?.what !== 'type') return []
      return typeItems(said.kind, value<SchemaContentType>(before), value<SchemaContentType>(after))
    }
    case 'data-type': {
      const was = value<SchemaDataType>(before)
      const now = value<SchemaDataType>(after)
      if (!was && now)
        return [item('data-type-added', now.alias, `The data type "${now.name}" is added.`)]
      if (was && !now)
        return [
          item('data-type-removed', was.alias, `The data type "${was.name}" is removed.`, {
            title: `The data type ${was.name} removed`,
            lost: was.name,
          }),
        ]
      return now
        ? [item('data-type-changed', now.alias, `The data type "${now.name}" changes.`)]
        : []
    }
    case 'languages':
      return languageItems(
        value<readonly SchemaLanguage[]>(before) ?? [],
        value<readonly SchemaLanguage[]>(after) ?? [],
      )
    case 'workflow': {
      const was = value<SchemaWorkflow>(before)
      if (was && !after)
        return [
          item('workflow-removed', was.alias, `The workflow "${was.name}" is removed.`, {
            title: `The workflow ${was.name} removed`,
          }),
        ]
      return fileItems(path, before, after)
    }
    default:
      return fileItems(path, before, after)
  }
}

/** Where a workspace keeps the dictionary (story 392): an item a line. */
const DICTIONARY_FILE = 'content/dictionary.jsonl'

/** Story 402: the dictionary's change, with each item it removes accepted by name. */
function dictionaryItems(path: string, before: string, after: string): ChangeItem[] {
  const read = (text: string) => {
    const out = new Map<string, string>()
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        const parsed = JSON.parse(line) as { key?: string; name?: string }
        if (parsed.key) out.set(parsed.key.toLowerCase(), parsed.name ?? parsed.key)
      } catch {}
    }
    return out
  }
  const now = read(after)
  const removed = [...read(before)].filter(([key]) => !now.has(key))
  return [
    item('file-changed', path, `${path} changes.`),
    ...removed.map(([, name]) =>
      item('dictionary-item-removed', name, `The dictionary item "${name}" is removed.`, {
        title: `The dictionary item ${name} removed`,
      }),
    ),
  ]
}

/** Story 392: each language added, changed or removed. */
function languageItems(
  before: readonly SchemaLanguage[],
  after: readonly SchemaLanguage[],
): ChangeItem[] {
  const read = (languages: readonly SchemaLanguage[]) =>
    new Map(languages.map((l) => [l.iso.toLowerCase(), l]))
  const was = read(before)
  const now = read(after)
  const out: ChangeItem[] = []
  for (const [iso, l] of now)
    if (!was.has(iso)) out.push(item('language-added', l.iso, `The language "${l.name}" is added.`))
    else if (JSON.stringify(was.get(iso)) !== JSON.stringify(l))
      out.push(item('language-changed', l.iso, `The language "${l.name}" changes.`))
  for (const [iso, l] of was)
    if (!now.has(iso))
      out.push(
        item('language-removed', l.iso, `The language "${l.name}" is removed.`, {
          title: `The language ${l.name} removed`,
          lost: l.name,
        }),
      )
  return out
}

/** Whether every item needing acceptance is accepted, by its id or by its kind. */
export const unaccepted = (
  items: readonly ChangeItem[],
  accepted: readonly string[],
): ChangeItem[] =>
  items.filter((i) => i.accept && !accepted.includes(i.id) && !accepted.includes(i.kind))
