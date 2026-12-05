/**
 * TOML → model. Strict: an unknown key is an error, because a misspelt key is
 * the most common mistake a non-developer makes and silently ignoring it would
 * hide the thing they were trying to do.
 */
import {
  SEO_MAPPING_FIELDS,
  type SeoMapping,
  SITE_SEARCH_LEVELS,
  type SiteSearchLevel,
} from '@crombolo/core'
import {
  type SchemaBlock,
  type SchemaBlockAllowance,
  type SchemaContentType,
  type SchemaDataType,
  type SchemaGroup,
  type SchemaLanguage,
  type SchemaProperty,
  type SchemaTab,
  type SchemaTypeKind,
  type SchemaUrls,
  TYPE_KIND_FILES,
} from './model.ts'
import { type ParseResult, Reader, type Toml, toml } from './reader.ts'

export type { ParseResult }

export const PROPERTY_KEYS = [
  'member-can-view',
  'member-can-edit',
  'sensitive',
  'searchable',
  'site-search',
  'key',
  'alias',
  'name',
  'description',
  'notes',
  'type',
  'mandatory',
  'mandatory-message',
  'regex',
  'regex-message',
  'varies-by-culture',
  'varies-by-segment',
  'varies-by-environment',
  'label-on-top',
  'default',
  'since',
] as const
export const GROUP_KEYS = ['name', 'alias', 'property'] as const
export const TAB_KEYS = ['name', 'alias', 'property', 'group'] as const
export const TYPE_KEYS = [
  'key',
  'alias',
  'name',
  'description',
  'notes',
  'icon',
  'allow-at-root',
  'is-element',
  'allow-in-library',
  'varies-by-culture',
  'varies-by-segment',
  'compositions',
  'allow-children',
  'collection',
  'folder',
  'cleanup',
  'since',
  'site-search',
  'site-settings',
] as const
export const CLEANUP_KEYS = [
  'prevent',
  'keep-all-newer-than-days',
  'keep-latest-per-day-for-days',
] as const
export const DATA_TYPE_KEYS = [
  'key',
  'alias',
  'name',
  'notes',
  'editor',
  'editor-ui',
  'folder',
  'config',
  'block',
  'since',
] as const

export const BLOCK_KEYS = [
  'element',
  'settings',
  'label',
  'size',
  'background',
  'icon-color',
  'thumbnail',
  'group',
  'allow-at-root',
  'allow-in-areas',
  'column-spans',
  'row-span',
  'area-columns',
  'area',
] as const

export const AREA_KEYS = [
  'alias',
  'column-span',
  'row-span',
  'create-label',
  'min',
  'max',
  'allow',
] as const

/** `[[data-type.block]]` tables (story 161); undefined when there are none. */
function parseBlocks(r: Reader, t: Toml, path: string): SchemaBlock[] | undefined {
  if (t.block === undefined) return undefined
  return r.tables(t.block, `${path}.block`).map((b, index) => {
    const at = `${path}.block[${index}]`
    r.unknown(b, BLOCK_KEYS, at)
    const rowSpan =
      b['row-span'] === undefined ? undefined : r.table(b['row-span'], `${at}.row-span`)
    const spans = b['column-spans']
    const block: SchemaBlock = {
      element: r.str(b, 'element', at, true) ?? '',
      settings: r.str(b, 'settings', at),
      label: r.str(b, 'label', at),
      size: r.str(b, 'size', at),
      background: r.str(b, 'background', at),
      iconColor: r.str(b, 'icon-color', at),
      thumbnail: r.str(b, 'thumbnail', at),
      group: r.str(b, 'group', at),
      allowAtRoot:
        b['allow-at-root'] === undefined ? undefined : r.bool(b, 'allow-at-root', at, true),
      allowInAreas:
        b['allow-in-areas'] === undefined ? undefined : r.bool(b, 'allow-in-areas', at, true),
      columnSpans:
        Array.isArray(spans) && spans.every((n) => typeof n === 'number')
          ? (spans as number[])
          : undefined,
      rowSpan: rowSpan
        ? {
            min: r.num(rowSpan, 'min', `${at}.row-span`),
            max: r.num(rowSpan, 'max', `${at}.row-span`),
          }
        : undefined,
      areaColumns: r.num(b, 'area-columns', at),
      areas:
        b.area === undefined
          ? undefined
          : r.tables(b.area, `${at}.area`).map((a, i) => {
              const where = `${at}.area[${i}]`
              r.unknown(a, AREA_KEYS, where)
              const allow = Array.isArray(a.allow)
                ? a.allow.map((entry): SchemaBlockAllowance => {
                    if (typeof entry === 'string') return { element: entry }
                    const e = r.table(entry, `${where}.allow`) ?? {}
                    return {
                      element: r.str(e, 'element', `${where}.allow`),
                      group: r.str(e, 'group', `${where}.allow`),
                      min: r.num(e, 'min', `${where}.allow`),
                      max: r.num(e, 'max', `${where}.allow`),
                    }
                  })
                : undefined
              return {
                alias: r.str(a, 'alias', where, true) ?? '',
                columnSpan: r.num(a, 'column-span', where),
                rowSpan: r.num(a, 'row-span', where),
                createLabel: r.str(a, 'create-label', where),
                min: r.num(a, 'min', where),
                max: r.num(a, 'max', where),
                allow,
              }
            }),
    }
    if (spans !== undefined && block.columnSpans === undefined)
      r.problem(`${at}.column-spans`, 'column-spans is a list of numbers')
    return block
  })
}
const LANGUAGE_KEYS = ['iso', 'name', 'default', 'mandatory', 'fallback'] as const

function property(r: Reader, t: Toml, path: string): SchemaProperty {
  r.unknown(t, PROPERTY_KEYS, path)
  return {
    key: r.str(t, 'key', path),
    alias: r.str(t, 'alias', path, true) ?? '',
    name: r.str(t, 'name', path, true) ?? '',
    description: r.str(t, 'description', path),
    notes: r.str(t, 'notes', path),
    type: r.str(t, 'type', path, true) ?? '',
    mandatory: r.bool(t, 'mandatory', path, false),
    mandatoryMessage: r.str(t, 'mandatory-message', path),
    regex: r.str(t, 'regex', path),
    regexMessage: r.str(t, 'regex-message', path),
    variesByCulture: r.bool(t, 'varies-by-culture', path, false),
    variesBySegment: r.bool(t, 'varies-by-segment', path, false),
    ...(r.bool(t, 'varies-by-environment', path, false) ? { variesByEnvironment: true } : {}),
    labelOnTop: r.bool(t, 'label-on-top', path, false),
    ...(t['member-can-view'] !== undefined
      ? { memberCanView: r.bool(t, 'member-can-view', path, false) }
      : {}),
    ...(t['member-can-edit'] !== undefined
      ? { memberCanEdit: r.bool(t, 'member-can-edit', path, false) }
      : {}),
    ...(t.sensitive !== undefined ? { sensitive: r.bool(t, 'sensitive', path, false) } : {}),
    ...(t.searchable !== undefined ? { searchable: r.bool(t, 'searchable', path, true) } : {}),
    ...(t['site-search'] !== undefined ? { siteSearch: siteSearchLevel(r, t, path) } : {}),
    default: t.default,
    since: r.str(t, 'since', path),
  }
}

/** `site-search` on a property: a level, or false to leave it out. */
function siteSearchLevel(r: Reader, t: Toml, path: string): SiteSearchLevel | false {
  const value = t['site-search']
  if (value === false) return false
  if (typeof value === 'string' && (SITE_SEARCH_LEVELS as readonly string[]).includes(value))
    return value as SiteSearchLevel
  r.problem(`${path}.site-search`, `expected false or one of ${SITE_SEARCH_LEVELS.join(', ')}`)
  return 'normal'
}

function group(r: Reader, t: Toml, path: string): SchemaGroup {
  r.unknown(t, GROUP_KEYS, path)
  return {
    name: r.str(t, 'name', path, true) ?? '',
    alias: r.str(t, 'alias', path),
    properties: r
      .tables(t.property, `${path}.property`)
      .map((p, i) => property(r, p, `${path}.property[${i}]`)),
  }
}

function tab(r: Reader, t: Toml, path: string): SchemaTab {
  r.unknown(t, TAB_KEYS, path)
  return {
    name: r.str(t, 'name', path, true) ?? '',
    alias: r.str(t, 'alias', path),
    properties: r
      .tables(t.property, `${path}.property`)
      .map((p, i) => property(r, p, `${path}.property[${i}]`)),
    groups: r.tables(t.group, `${path}.group`).map((g, i) => group(r, g, `${path}.group[${i}]`)),
  }
}

/** Media types have no templates, no version cleanup policy, and are not pages to search. */
export const MEDIA_TYPE_KEYS = TYPE_KEYS.filter((k) => k !== 'cleanup' && k !== 'site-search')
/** Member types, besides, allow no children: members are not a tree. */
export const MEMBER_TYPE_KEYS = MEDIA_TYPE_KEYS.filter((k) => k !== 'allow-children')

export function parseContentType(
  file: string,
  source: string,
  kind: SchemaTypeKind = 'document',
): ParseResult<SchemaContentType> {
  const r = new Reader(file)
  const root = toml(source, r)
  if (!root) return { value: undefined, problems: r.problems }
  return contentTypeFromTable(r, root, kind)
}

/** A content type from the tables of its file, however the file was written. */
export function contentTypeFromTable(
  r: Reader,
  root: Toml,
  kind: SchemaTypeKind = 'document',
): ParseResult<SchemaContentType> {
  const header = TYPE_KIND_FILES[kind].header
  r.unknown(root, [header, 'tab', 'group', 'property', ...(kind === 'document' ? ['seo'] : [])], '')
  const t = r.table(root[header], header)
  if (!t) {
    r.problem(header, `a [${header}] table is required`)
    return { value: undefined, problems: r.problems }
  }
  const path = header
  // Story 498: a type no longer names its template.
  for (const gone of ['components', 'default-component'])
    if (kind === 'document' && gone in t) {
      r.problem(`${path}.${gone}`, "a type's template is the file of its name; take this line out")
      delete t[gone]
    }
  r.unknown(
    t,
    kind === 'media' ? MEDIA_TYPE_KEYS : kind === 'member' ? MEMBER_TYPE_KEYS : TYPE_KEYS,
    path,
  )
  const cleanupTable = t.cleanup === undefined ? undefined : r.table(t.cleanup, `${path}.cleanup`)
  if (cleanupTable) r.unknown(cleanupTable, CLEANUP_KEYS, `${path}.cleanup`)
  const value: SchemaContentType = {
    key: r.str(t, 'key', path),
    alias: r.str(t, 'alias', path, true) ?? '',
    name: r.str(t, 'name', path, true) ?? '',
    description: r.str(t, 'description', path),
    notes: r.str(t, 'notes', path),
    icon: r.str(t, 'icon', path) ?? 'icon-document',
    allowAtRoot: r.bool(t, 'allow-at-root', path, false),
    isElement: r.bool(t, 'is-element', path, false),
    allowInLibrary: r.bool(t, 'allow-in-library', path, false),
    variesByCulture: r.bool(t, 'varies-by-culture', path, false),
    variesBySegment: r.bool(t, 'varies-by-segment', path, false),
    compositions: r.strs(t, 'compositions', path),
    allowChildren: r.strs(t, 'allow-children', path),
    collection: r.str(t, 'collection', path),
    folder: r.str(t, 'folder', path),
    cleanup: {
      prevent: cleanupTable ? r.bool(cleanupTable, 'prevent', `${path}.cleanup`, false) : false,
      keepAllNewerThanDays: cleanupTable
        ? r.num(cleanupTable, 'keep-all-newer-than-days', `${path}.cleanup`)
        : undefined,
      keepLatestPerDayForDays: cleanupTable
        ? r.num(cleanupTable, 'keep-latest-per-day-for-days', `${path}.cleanup`)
        : undefined,
    },
    since: r.str(t, 'since', path),
    ...(t['site-search'] !== undefined && typeSiteSearch(r, t, path) === false
      ? { siteSearch: false as const }
      : {}),
    ...(r.bool(t, 'site-settings', path, false) ? { siteSettings: true as const } : {}),
    ...seoMapping(r, root.seo),
    properties: r.tables(root.property, 'property').map((p, i) => property(r, p, `property[${i}]`)),
    tabs: r.tables(root.tab, 'tab').map((x, i) => tab(r, x, `tab[${i}]`)),
    groups: r.tables(root.group, 'group').map((g, i) => group(r, g, `group[${i}]`)),
  }
  if (value.siteSettings && value.isElement)
    r.problem(
      `${path}.site-settings`,
      "an element type is never a page, so it cannot be a site's settings",
    )
  return { value: r.problems.length === 0 ? value : undefined, problems: r.problems }
}

/** `[seo]`: where the type's pages take their search and sharing values from (story 317). */
function seoMapping(r: Reader, raw: unknown): { seo?: SeoMapping } {
  if (raw === undefined) return {}
  const t = r.table(raw, 'seo')
  if (!t) return {}
  r.unknown(t, SEO_MAPPING_FIELDS, 'seo')
  const seo: SeoMapping = {}
  for (const field of SEO_MAPPING_FIELDS) {
    const value = r.str(t, field, 'seo')
    if (value) seo[field] = value
  }
  return Object.keys(seo).length > 0 ? { seo } : {}
}

/** `site-search` on a content type: only false, which leaves its pages out. */
function typeSiteSearch(r: Reader, t: Toml, path: string): false | undefined {
  if (t['site-search'] === false) return false
  r.problem(`${path}.site-search`, 'expected false; a page type is searchable unless it says so')
  return undefined
}

export function parseMediaType(file: string, source: string): ParseResult<SchemaContentType> {
  return parseContentType(file, source, 'media')
}

export function parseMemberType(file: string, source: string): ParseResult<SchemaContentType> {
  return parseContentType(file, source, 'member')
}

export function parseDataType(file: string, source: string): ParseResult<SchemaDataType> {
  const r = new Reader(file)
  const root = toml(source, r)
  if (!root) return { value: undefined, problems: r.problems }
  return dataTypeFromTable(r, root)
}

/** A data type from the tables of its file, however the file was written. */
export function dataTypeFromTable(r: Reader, root: Toml): ParseResult<SchemaDataType> {
  r.unknown(root, ['data-type'], '')
  const t = r.table(root['data-type'], 'data-type')
  if (!t) {
    r.problem('data-type', 'a [data-type] table is required')
    return { value: undefined, problems: r.problems }
  }
  const path = 'data-type'
  r.unknown(t, DATA_TYPE_KEYS, path)
  const config = t.config === undefined ? {} : r.table(t.config, `${path}.config`)
  const value: SchemaDataType = {
    key: r.str(t, 'key', path),
    alias: r.str(t, 'alias', path, true) ?? '',
    name: r.str(t, 'name', path, true) ?? '',
    notes: r.str(t, 'notes', path),
    editor: r.str(t, 'editor', path, true) ?? '',
    editorUi: r.str(t, 'editor-ui', path),
    folder: r.str(t, 'folder', path),
    config: (config ?? {}) as Record<string, unknown>,
    since: r.str(t, 'since', path),
  }
  const blocks = parseBlocks(r, t, path)
  if (blocks) {
    value.blocks = blocks
    if (value.config.blocks !== undefined)
      r.problem(
        `${path}.block`,
        'give blocks as [[data-type.block]] tables or as config.blocks, not both',
      )
  }
  return { value: r.problems.length === 0 ? value : undefined, problems: r.problems }
}

export function parseLanguages(file: string, source: string): ParseResult<SchemaLanguage[]> {
  const r = new Reader(file)
  const root = toml(source, r)
  if (!root) return { value: undefined, problems: r.problems }
  return languagesFromTable(r, root)
}

/** The languages from `languages.toml`'s tables, or the same read from `languages.ts`. */
export function languagesFromTable(r: Reader, root: Toml): ParseResult<SchemaLanguage[]> {
  r.unknown(root, ['language'], '')
  const value = r.tables(root.language, 'language').map((t, i) => {
    const path = `language[${i}]`
    r.unknown(t, LANGUAGE_KEYS, path)
    return {
      iso: r.str(t, 'iso', path, true) ?? '',
      name: r.str(t, 'name', path, true) ?? '',
      default: r.bool(t, 'default', path, false),
      mandatory: r.bool(t, 'mandatory', path, false),
      fallback: r.str(t, 'fallback', path),
    } satisfies SchemaLanguage
  })
  return { value: r.problems.length === 0 ? value : undefined, problems: r.problems }
}

/** An environment's name: `production`, `staging`, `local`. */
export const ENVIRONMENT_NAME = /^[a-z][a-z0-9-]{0,63}$/

export function parseSchemaVersion(file: string, source: string): ParseResult<string> {
  const parsed = parseSchemaSettings(file, source)
  return { value: parsed.value?.version, problems: parsed.problems }
}

/** `schema/schema.toml`: the schema version, and how the site's URLs are built. */
export function parseSchemaSettings(
  file: string,
  source: string,
): ParseResult<{ version: string; urls?: SchemaUrls; environments?: string[] }> {
  const r = new Reader(file)
  const root = toml(source, r)
  if (!root) return { value: undefined, problems: r.problems }
  return schemaSettingsFromTable(r, root)
}

/** The site's settings from `schema.toml`'s tables, or the same read from `schema.ts`. */
export function schemaSettingsFromTable(
  r: Reader,
  root: Toml,
): ParseResult<{ version: string; urls?: SchemaUrls; environments?: string[] }> {
  const file = r.file
  r.unknown(root, ['schema', 'urls', 'environments'], '')
  const t = r.table(root.schema, 'schema')
  const version = t ? r.str(t, 'version', 'schema', true) : undefined
  if (t) r.unknown(t, ['version'], 'schema')
  let urls: SchemaUrls | undefined
  if (root.urls !== undefined) {
    const u = r.table(root.urls, 'urls')
    if (u) {
      r.unknown(u, ['hide-top-level'], 'urls')
      urls = { hideTopLevel: r.bool(u, 'hide-top-level', 'urls', true) }
    }
  }
  let environments: string[] | undefined
  if (root.environments !== undefined) {
    const e = r.table(root.environments, 'environments')
    if (e) {
      r.unknown(e, ['names'], 'environments')
      environments = r.strs(e, 'names', 'environments')
      for (const name of environments)
        if (!ENVIRONMENT_NAME.test(name))
          r.problems.push({
            file,
            path: 'environments.names',
            message: `"${name}" is not an environment's name: lower-case letters, digits and hyphens.`,
          })
    }
  }
  return {
    value:
      r.problems.length === 0 && version !== undefined
        ? {
            version,
            ...(urls ? { urls } : {}),
            ...(environments && environments.length > 0 ? { environments } : {}),
          }
        : undefined,
    problems: r.problems,
  }
}
