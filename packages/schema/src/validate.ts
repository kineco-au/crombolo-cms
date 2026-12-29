/**
 * Whole-set validation. Every problem is reported, not just the first, because
 * a person fixing a schema wants the full list.
 */

import {
  BUILT_IN_MEDIA_TYPES,
  SYSTEM_CONTENT_TYPES,
  SYSTEM_MEDIA_TYPES,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import { compileBlocks } from './blocks.ts'
import {
  BUILTIN_DATA_TYPE_ALIASES,
  checkSystemContentTypeFile,
  declaredProperties,
  SYSTEM_CONTENT_TYPE_ALIASES,
  SYSTEM_MEDIA_TYPE_ALIASES,
} from './builtin.ts'
import { composedProperties } from './compositions.ts'
import { type ReferenceKind, resolveConfig } from './config-references.ts'
import { formTypeProblems } from './form-types.ts'
import { propertyKeyFor, shippedPropertyKeys, typeKeyFor } from './keys.ts'
import {
  allProperties,
  type SchemaContentType,
  type SchemaProblem,
  type SchemaProperty,
  type SchemaSet,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
} from './model.ts'
import { seoMappingProblems } from './seo-mapping.ts'
import { validateWorkflows } from './workflows.ts'

export interface ValidateOptions {
  /** Content type aliases an approval workflow may name; the set's own where not given. */
  contentTypeAliases?: ReadonlySet<string>
}

const VERSION = /^\d+(\.\d+)*$/

/** What a content file imports from the package, which no page, block or media type may be called (story 507). */
export const CONTENT_HELPERS: ReadonlySet<string> = new Set([
  'page',
  'element',
  'media',
  'folder',
  'dictionary',
  'html',
])

/**
 * A field that varies by language in a composition, or in one of its own however far down, which a
 * type that doesn't vary cannot take on, and the compositions it comes through.
 */
export function varyingField(
  alias: string,
  types: ReadonlyMap<string, SchemaContentType>,
): { field: SchemaProperty; through: string[] } | undefined {
  const seen = new Set<string>()
  const walk = (at: string, above: string[]): ReturnType<typeof varyingField> => {
    const type = types.get(at)
    if (!type || seen.has(at)) return undefined
    seen.add(at)
    const through = [...above, at]
    const field = declaredProperties(type).find((p) => p.variesByCulture)
    if (field) return { field, through }
    for (const next of type.compositions) {
      const found = walk(next, through)
      if (found) return found
    }
    return undefined
  }
  return walk(alias, [])
}

export function validateSchemaSet(set: SchemaSet, options: ValidateOptions = {}): SchemaProblem[] {
  const problems: SchemaProblem[] = []
  const add = (file: string, path: string, message: string) =>
    problems.push({ file, path, message })

  if (!VERSION.test(set.version))
    add('schema/schema.ts', 'schema.version', `"${set.version}" is not a dotted number`)

  const dataTypeAliases = new Set(BUILTIN_DATA_TYPE_ALIASES)
  const seenDataTypes = new Set<string>()
  for (const d of set.dataTypes) {
    const file = `components/data-types/${d.alias}`
    if (seenDataTypes.has(d.alias))
      add(file, 'data-type.alias', `duplicate data type alias "${d.alias}"`)
    seenDataTypes.add(d.alias)
    dataTypeAliases.add(d.alias)
    if (d.since && !VERSION.test(d.since))
      add(file, 'data-type.since', `"${d.since}" is not a dotted number`)
  }

  // Both kinds share one alias space (Umbraco's content_type.alias is unique);
  // compositions and allowed children stay within a kind.
  const typeAliases = new Set<string>()
  const keys = new Map<string, string>()
  const kinds: Array<{
    kind: SchemaTypeKind
    types: readonly SchemaContentType[]
    header: string
    dir: string
  }> = [
    { kind: 'document', types: set.contentTypes, ...TYPE_KIND_FILES.document },
    { kind: 'media', types: set.mediaTypes ?? [], ...TYPE_KIND_FILES.media },
    { kind: 'member', types: set.memberTypes ?? [], ...TYPE_KIND_FILES.member },
  ]
  // Those of the types the framework ships, which no file has to define.
  for (const [kind, shipped] of [
    ['document', SYSTEM_CONTENT_TYPES],
    ['media', SYSTEM_MEDIA_TYPES],
  ] as const)
    for (const { alias } of shipped)
      if (!kinds.some((k) => k.kind === kind && k.types.some((t) => t.alias === alias)))
        for (const [property, key] of shippedPropertyKeys(kind, alias))
          keys.set(key.toLowerCase(), `${alias}.${property}`)
  for (const { kind, types, header, dir } of kinds) {
    for (const t of types) {
      const file = `schema/${dir}/${t.alias}`
      if (dir !== 'member-types' && CONTENT_HELPERS.has(t.alias))
        add(
          file,
          `${header}.alias`,
          `"${t.alias}" is a name content files use, so it cannot be a type's: choose another alias`,
        )
      // A system type's alias belongs to it; a file may override it only by its key.
      const system = SYSTEM_MEDIA_TYPES.find((s) => s.alias.toLowerCase() === t.alias.toLowerCase())
      if (system && (dir !== 'media-types' || (t.key && t.key.toLowerCase() !== system.key)))
        add(
          file,
          `${header}.alias`,
          `"${t.alias}" is the system media type ${system.alias}; choose another alias, or override ${system.alias} with key "${system.key}"`,
        )
      const isSystemMember = t.alias.toLowerCase() === SYSTEM_MEMBER_TYPE.alias.toLowerCase()
      if (
        isSystemMember &&
        (dir !== 'member-types' || (t.key && t.key.toLowerCase() !== SYSTEM_MEMBER_TYPE.key))
      )
        add(
          file,
          `${header}.alias`,
          `"${t.alias}" is the built-in member type; choose another alias, or override it with key "${SYSTEM_MEMBER_TYPE.key}"`,
        )
      if (typeAliases.has(t.alias))
        add(file, `${header}.alias`, `duplicate type alias "${t.alias}"`)
      typeAliases.add(t.alias)
      if (t.key) {
        const owner = keys.get(t.key.toLowerCase())
        if (owner) add(file, `${header}.key`, `key already used by "${owner}"`)
        keys.set(t.key.toLowerCase(), t.alias)
      }
      if (t.since && !VERSION.test(t.since))
        add(file, `${header}.since`, `"${t.since}" is not a dotted number`)
      if (dir === 'media-types' && t.variesBySegment)
        add(file, `${header}.varies-by-segment`, 'media varies by language alone, not by segment')
      if (dir === 'member-types' && (t.variesByCulture || t.variesBySegment))
        add(
          file,
          `${header}.varies-by-${t.variesByCulture ? 'culture' : 'segment'}`,
          'a member is one person in every language, so a member type does not vary',
        )
      if (t.leaveOutWhereMissing && !t.variesByCulture)
        add(
          file,
          `${header}.leave-out-where-missing`,
          'the type does not vary by culture, so no item of it is missing from a language',
        )
      const propertyAliases = new Set<string>()
      const typeKey = t.key ?? typeKeyFor(kind, t.alias)
      const shipped = shippedPropertyKeys(kind, t.alias)
      for (const p of allProperties(t)) {
        const path = `property "${p.alias}"`
        if (dir !== 'member-types' && !t.formType && (p.memberCanView || p.memberCanEdit))
          add(file, path, 'member-can-view and member-can-edit belong to member types')
        if (dir !== 'member-types' && !t.formType && p.sensitive)
          add(file, path, "sensitive belongs to member types and forms' types")
        if (!t.formType)
          for (const setting of Object.keys(p.formField ?? {}))
            add(file, path, `${setting} belongs to a form's type`)
        if (propertyAliases.has(p.alias)) add(file, path, 'duplicate property alias')
        propertyAliases.add(p.alias)
        if (!dataTypeAliases.has(p.type)) add(file, `${path}.type`, `unknown data type "${p.type}"`)
        // With no key line too: the key it is given may be one moved to another type (story 928).
        const key = (p.key ?? propertyKeyFor(typeKey, p.alias, shipped)).toLowerCase()
        const owner = keys.get(key)
        if (owner && owner !== `${t.alias}.${p.alias}`)
          add(file, `${path}.key`, `key already used by "${owner}"`)
        keys.set(key, `${t.alias}.${p.alias}`)
        if (p.since && !VERSION.test(p.since))
          add(file, `${path}.since`, `"${p.since}" is not a dotted number`)
        if (dir === 'media-types' && p.variesBySegment)
          add(file, `${path}.varies-by-segment`, 'media varies by language alone, not by segment')
        if (dir === 'member-types' && p.variesBySegment)
          add(
            file,
            `${path}.varies-by-segment`,
            'a member is one person in every language, so its properties do not vary',
          )
        if (p.variesByCulture && !t.variesByCulture)
          add(
            file,
            `${path}.varies-by-culture`,
            'the type does not vary by culture, so the property cannot',
          )
      }
      // An element type is a property bag with no URL, so the things a route needs
      // do not apply to it. A media-type file rejects these outright because they
      // are not in its vocabulary at all; here they are valid keys made invalid by
      // `is-element`, so the rule lives at this level rather than in the parser.
      // Silently ignoring them is worse: the file says one thing and the editor
      // another.
      if (t.isElement) {
        if (t.allowAtRoot)
          add(
            file,
            `${header}.allow-at-root`,
            'an element type is not created in the content tree; use allow-in-library',
          )
        if (t.allowChildren.length > 0)
          add(
            file,
            `${header}.allow-children`,
            'an element type has no children: it is not in the content tree',
          )
      }
    }

    // References between types, once every alias is known. First occurrence wins,
    // so a duplicate alias (already reported) cannot shadow the real definition.
    const byAlias = new Map<string, SchemaContentType>()
    for (const t of types) if (!byAlias.has(t.alias)) byAlias.set(t.alias, t)
    // System types exist whether or not a file defines them.
    const known = (alias: string) =>
      byAlias.has(alias) ||
      (dir === TYPE_KIND_FILES.media.dir && SYSTEM_MEDIA_TYPE_ALIASES.has(alias)) ||
      (dir === TYPE_KIND_FILES.document.dir && SYSTEM_CONTENT_TYPE_ALIASES.has(alias))
    for (const t of types) {
      const file = `schema/${dir}/${t.alias}`
      if (dir === TYPE_KIND_FILES.document.dir)
        for (const message of checkSystemContentTypeFile(t)) add(file, header, message)
      for (const c of t.compositions) {
        if (!known(c)) add(file, `${header}.compositions`, `unknown type "${c}"`)
        // Values are stored by the property's own variance, so a culture-varying
        // field on a type that does not vary would split one page's value by language.
        const varying = t.variesByCulture ? undefined : varyingField(c, byAlias)
        if (varying) {
          const { field, through } = varying
          const way = through.length > 1 ? ` (${through.join(' -> ')})` : ''
          add(
            file,
            `${header}.compositions`,
            `"${through.at(-1)}" has a field that varies by language, "${field.name}"${way}, so this type must vary by language too`,
          )
        }
      }
      for (const message of compositionClashes(set, t, header))
        add(file, message.path, message.text)
      if (t.formType)
        for (const problem of formTypeProblems(set, t))
          add(
            file,
            problem.path.startsWith('property ')
              ? problem.path
              : [header, problem.path].filter(Boolean).join('.'),
            problem.message,
          )
      for (const [setting, aliases] of [
        ['compositions', t.compositions],
        ['allow-children', t.allowChildren],
      ] as const)
        for (const alias of aliases)
          if (byAlias.get(alias)?.formType)
            add(file, `${header}.${setting}`, `"${alias}" is a form's type`)
      for (const c of t.allowChildren)
        if (!known(c)) add(file, `${header}.allow-children`, `unknown type "${c}"`)
      if (t.collection && !dataTypeAliases.has(t.collection))
        add(file, `${header}.collection`, `unknown data type "${t.collection}"`)
      for (const problem of seoMappingProblems(set, t)) add(file, problem.path, problem.message)
    }
    for (const t of types) {
      const cycle = findCompositionCycle(t.alias, byAlias)
      if (cycle)
        add(
          `schema/${dir}/${t.alias}`,
          `${header}.compositions`,
          `composition cycle: ${cycle.join(' -> ')}`,
        )
    }
  }

  // ---- types a data type names, by alias, in its config or its block tables
  // (story 161): each must exist, be of the kind the field takes, and be an
  // element type where the editor places elements.
  const contentType = (alias: string) =>
    set.contentTypes.find((t) => t.alias === alias) ??
    SYSTEM_CONTENT_TYPES.find((t) => t.alias === alias)
  const exists = (alias: string, kind: ReferenceKind): boolean =>
    kind === 'element'
      ? contentType(alias)?.isElement === true
      : kind === 'document'
        ? contentType(alias) !== undefined
        : kind === 'media'
          ? (set.mediaTypes ?? []).some((t) => t.alias === alias) ||
            SYSTEM_MEDIA_TYPES.some((t) => t.alias === alias) ||
            BUILT_IN_MEDIA_TYPES.some((t) => t.alias === alias)
          : (set.memberTypes ?? []).some((t) => t.alias === alias) ||
            SYSTEM_MEMBER_TYPE.alias === alias
  const referenceMessage = (alias: string, kind: ReferenceKind) =>
    kind === 'element' && contentType(alias)
      ? `"${alias}" is not an element type`
      : `unknown ${kind === 'element' ? 'element' : kind} type "${alias}"`
  for (const d of set.dataTypes) {
    const file = `components/data-types/${d.alias}`
    const { problems: found } = resolveConfig(d.editor, d.config, (alias, kind) =>
      exists(alias, kind) ? alias : undefined,
    )
    for (const p of found)
      add(file, `data-type.config.${p.path}`, referenceMessage(p.alias, p.kind))
    if (d.blocks) {
      const compiled = compileBlocks('', d.blocks, (alias) =>
        exists(alias, 'element') ? alias : undefined,
      )
      for (const p of compiled.problems)
        add(file, `data-type.${p.path}`, referenceMessage(p.alias, p.kind))
      const groups = new Set(d.blocks.flatMap((b) => (b.group ? [b.group] : [])))
      for (const [index, b] of d.blocks.entries()) {
        const said = new Set<string>()
        for (const [i, area] of (b.areas ?? []).entries()) {
          const key = area.key?.toLowerCase()
          if (key && said.has(key))
            add(
              file,
              `data-type.block[${index}].area[${i}].key`,
              'another of its areas has this key',
            )
          if (key) said.add(key)
          for (const entry of area.allow ?? [])
            if (entry.group && !groups.has(entry.group))
              add(
                file,
                `data-type.block[${index}].area[${i}].allow`,
                `no block is in the group "${entry.group}"`,
              )
        }
      }
    }
  }

  const defaults = set.languages.filter((l) => l.default)
  if (set.languages.length > 0 && defaults.length !== 1)
    add(
      'schema/languages.ts',
      'language',
      `exactly one language must be default; found ${defaults.length}`,
    )
  const isos = new Set<string>()
  for (const l of set.languages) {
    if (isos.has(l.iso.toLowerCase()))
      add('schema/languages.ts', `language "${l.iso}"`, 'duplicate language')
    isos.add(l.iso.toLowerCase())
  }
  for (const l of set.languages) {
    if (l.fallback && !isos.has(l.fallback.toLowerCase()))
      add('schema/languages.ts', `language "${l.iso}".fallback`, `unknown language "${l.fallback}"`)
  }
  problems.push(
    ...validateWorkflows(
      set.workflows ?? [],
      options.contentTypeAliases ?? new Set(set.contentTypes.map((t) => t.alias)),
    ),
  )
  return problems
}

function findCompositionCycle(
  start: string,
  byAlias: Map<string, { compositions: string[] }>,
): string[] | undefined {
  const walk = (alias: string, trail: string[]): string[] | undefined => {
    if (trail.includes(alias)) return [...trail.slice(trail.indexOf(alias)), alias]
    const type = byAlias.get(alias)
    if (!type) return undefined
    for (const next of type.compositions) {
      const found = walk(next, [...trail, alias])
      if (found) return found
    }
    return undefined
  }
  const found = walk(start, [])
  return found && found[0] === start ? found : undefined
}

/**
 * A property whose alias one of the type's compositions already has, and two
 * compositions bringing the same alias (story 255): a page would carry two
 * values under one alias, and a view could not tell which it reads.
 */
function compositionClashes(
  set: SchemaSet,
  type: SchemaContentType,
  header: string,
): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = []
  const composed = new Map<string, string>()
  for (const p of composedProperties(set, type)) {
    const alias = p.property.alias.toLowerCase()
    const from = composed.get(alias)
    if (from === undefined) composed.set(alias, p.from)
    else if (from !== p.from)
      out.push({
        path: `${header}.compositions`,
        text: `"${from}" and "${p.from}" both have a property "${p.property.alias}"`,
      })
  }
  for (const own of allProperties(type)) {
    const from = composed.get(own.alias.toLowerCase())
    if (from)
      out.push({
        path: `property "${own.alias}"`,
        text: `"${from}" has a property "${own.alias}" already; \`crombolo types property remove ${type.alias} ${own.alias}\` takes this one away`,
      })
  }
  return out
}
