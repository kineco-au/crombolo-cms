/**
 * Model → the canonical text the schema's hash is taken over: a fixed key order and
 * one layout, so the hash changes only with meaning. It is the text earlier releases
 * wrote their definitions in, kept byte for byte, since a site's stored hash was taken
 * over it and a production site refuses definitions whose hash changed without a new
 * version. Nothing writes it to a file.
 */
import { SEO_MAPPING_FIELDS } from '@crombolo/core'
import {
  areaKeyFor,
  dataTypeKeyFor,
  isDerived,
  propertyKeyFor,
  shippedPropertyKeys,
  typeKeyFor,
} from './keys.ts'
import {
  type SchemaContentType,
  type SchemaDataType,
  type SchemaLanguage,
  type SchemaProperty,
  type SchemaTypeKind,
  TYPE_KIND_FILES,
} from './model.ts'

function str(value: string): string {
  return JSON.stringify(value)
}

/** A value: nested config as inline tables and arrays of them; a null inside a table left out. */
function scalar(value: unknown): string {
  if (typeof value === 'string') return str(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `[${value.map(scalar).join(', ')}]`
  if (value === null || value === undefined) return '""'
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== null && v !== undefined,
  )
  return `{ ${entries.map(([k, v]) => `${keyOf(k)} = ${scalar(v)}`).join(', ')} }`
}

/** A key: bare when plain, quoted and escaped when not, as a config key from the API may be. */
function keyOf(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : str(key)
}

function line(out: string[], key: string, value: unknown, when = true): void {
  if (!when || value === undefined) return
  out.push(`${keyOf(key)} = ${scalar(value)}`)
}

/** Where a property sits, for the key it would derive. */
interface PropertyOwner {
  typeKey: string
  shipped: ReadonlyMap<string, string>
}

function writeProperty(
  out: string[],
  header: string,
  p: SchemaProperty,
  owner: PropertyOwner,
): void {
  out.push('', `[[${header}]]`)
  // A key is written only when it is not the one the property would derive (story 161).
  line(out, 'key', p.key, !isDerived(p.key, propertyKeyFor(owner.typeKey, p.alias, owner.shipped)))
  line(out, 'alias', p.alias)
  line(out, 'name', p.name)
  line(out, 'description', p.description)
  line(out, 'notes', p.notes)
  line(out, 'type', p.type)
  line(out, 'mandatory', true, p.mandatory)
  line(out, 'mandatory-message', p.mandatoryMessage)
  line(out, 'regex', p.regex)
  line(out, 'regex-message', p.regexMessage)
  line(out, 'varies-by-culture', true, p.variesByCulture)
  line(out, 'varies-by-segment', true, p.variesBySegment)
  line(out, 'varies-by-environment', true, p.variesByEnvironment === true)
  line(out, 'label-on-top', true, p.labelOnTop)
  line(out, 'member-can-view', true, p.memberCanView === true)
  line(out, 'member-can-edit', true, p.memberCanEdit === true)
  line(out, 'sensitive', true, p.sensitive === true)
  line(out, 'searchable', false, p.searchable === false)
  line(out, 'site-search', p.siteSearch, p.siteSearch !== 'normal')
  const field = p.formField ?? {}
  line(out, 'autocomplete', field.autocomplete)
  line(out, 'choices', field.choices)
  line(out, 'source', field.source)
  line(out, 'min', field.min)
  line(out, 'max', field.max)
  line(out, 'step', field.step)
  line(out, 'maxlength', field.maxlength)
  line(out, 'accept', field.accept)
  line(out, 'max-size-kb', field.maxSizeKb)
  line(out, 'multiple', true, field.multiple === true)
  line(out, 'show-when', field.showWhen)
  line(out, 'hide-when', field.hideWhen)
  line(out, 'extension', field.extension)
  line(out, 'default', p.default)
  line(out, 'since', p.since)
}

/** A 0.92 type's template lines: its hash took them in, and the model no longer holds them. */
export interface Templates092 {
  components: readonly string[]
  defaultComponent?: string
}

/** A content type's canonical text; with `templates`, the text 0.92 hashed (story 539). */
export function canonicalContentType(
  t: SchemaContentType,
  kind: SchemaTypeKind = 'document',
  templates?: Templates092,
): string {
  const out: string[] = [`[${TYPE_KIND_FILES[kind].header}]`]
  const expected = typeKeyFor(kind, t.alias)
  line(out, 'key', t.key, !isDerived(t.key, expected))
  const owner: PropertyOwner = {
    typeKey: t.key ?? expected,
    shipped: shippedPropertyKeys(kind, t.alias),
  }
  line(out, 'alias', t.alias)
  line(out, 'name', t.name)
  line(out, 'description', t.description)
  line(out, 'notes', t.notes)
  line(out, 'icon', t.icon, t.icon !== 'icon-document')
  line(out, 'allow-at-root', true, t.allowAtRoot)
  line(out, 'is-element', true, t.isElement)
  line(out, 'allow-in-library', true, t.allowInLibrary)
  line(out, 'varies-by-culture', true, t.variesByCulture)
  line(out, 'varies-by-segment', true, t.variesBySegment)
  line(out, 'compositions', t.compositions, t.compositions.length > 0)
  line(out, 'allow-children', t.allowChildren, t.allowChildren.length > 0)
  if (templates) {
    line(out, 'components', templates.components, templates.components.length > 0)
    line(out, 'default-component', templates.defaultComponent)
  }
  line(out, 'collection', t.collection)
  line(out, 'folder', t.folder)
  line(out, 'since', t.since)
  line(out, 'site-search', false, t.siteSearch === false)
  line(out, 'site-settings', true, t.siteSettings === true)
  line(out, 'leave-out-where-missing', true, t.leaveOutWhereMissing === true)
  line(out, 'is-form', true, t.formType !== undefined)
  line(out, 'minimum-submit-seconds', t.formType?.minimumSubmitSeconds)
  line(out, 'max-entries', t.formType?.maxEntries)
  line(out, 'requires-approval', t.formType?.requiresApproval)
  if (
    t.cleanup.prevent ||
    t.cleanup.keepAllNewerThanDays !== undefined ||
    t.cleanup.keepLatestPerDayForDays !== undefined
  ) {
    out.push('', `[${TYPE_KIND_FILES.document.header}.cleanup]`)
    line(out, 'prevent', true, t.cleanup.prevent)
    line(out, 'keep-all-newer-than-days', t.cleanup.keepAllNewerThanDays)
    line(out, 'keep-latest-per-day-for-days', t.cleanup.keepLatestPerDayForDays)
  }
  if (t.seo && Object.keys(t.seo).length > 0) {
    out.push('', '[seo]')
    for (const field of SEO_MAPPING_FIELDS) line(out, field, t.seo[field])
  }
  for (const p of t.properties) writeProperty(out, 'property', p, owner)
  for (const g of t.groups ?? []) {
    out.push('', '[[group]]')
    line(out, 'name', g.name)
    line(out, 'alias', g.alias)
    for (const p of g.properties) writeProperty(out, 'group.property', p, owner)
  }
  for (const tab of t.tabs) {
    out.push('', '[[tab]]')
    line(out, 'name', tab.name)
    line(out, 'alias', tab.alias)
    for (const p of tab.properties) writeProperty(out, 'tab.property', p, owner)
    for (const g of tab.groups) {
      out.push('', '[[tab.group]]')
      line(out, 'name', g.name)
      line(out, 'alias', g.alias)
      for (const p of g.properties) writeProperty(out, 'tab.group.property', p, owner)
    }
  }
  return `${out.join('\n')}\n`
}

/** A media type's canonical text. */
export function canonicalMediaType(t: SchemaContentType): string {
  return canonicalContentType(t, 'media')
}

/** A member type's canonical text. */
export function canonicalMemberType(t: SchemaContentType): string {
  return canonicalContentType(t, 'member')
}

/** A data type's canonical text. */
export function canonicalDataType(d: SchemaDataType): string {
  const out: string[] = ['[data-type]']
  line(out, 'key', d.key, !isDerived(d.key, dataTypeKeyFor(d.alias)))
  line(out, 'alias', d.alias)
  line(out, 'name', d.name)
  line(out, 'notes', d.notes)
  line(out, 'editor', d.editor)
  line(out, 'editor-ui', d.editorUi)
  line(out, 'folder', d.folder)
  line(out, 'since', d.since)
  const keys = Object.keys(d.config).sort()
  if (keys.length > 0) {
    out.push('', '[data-type.config]')
    for (const key of keys) line(out, key, d.config[key])
  }
  const typeKey = d.key ?? dataTypeKeyFor(d.alias)
  for (const b of d.blocks ?? []) {
    out.push('', '[[data-type.block]]')
    line(out, 'element', b.element)
    line(out, 'settings', b.settings)
    line(out, 'label', b.label)
    line(out, 'size', b.size)
    line(out, 'background', b.background)
    line(out, 'icon-color', b.iconColor)
    line(out, 'thumbnail', b.thumbnail)
    line(out, 'group', b.group)
    line(out, 'allow-at-root', b.allowAtRoot)
    line(out, 'allow-in-areas', b.allowInAreas)
    line(out, 'column-spans', b.columnSpans)
    line(out, 'row-span', b.rowSpan)
    line(out, 'area-columns', b.areaColumns)
    for (const a of b.areas ?? []) {
      out.push('', '[[data-type.block.area]]')
      line(out, 'key', a.key, !isDerived(a.key, areaKeyFor(typeKey, b.element, a.alias)))
      line(out, 'alias', a.alias)
      line(out, 'column-span', a.columnSpan)
      line(out, 'row-span', a.rowSpan)
      line(out, 'create-label', a.createLabel)
      line(out, 'min', a.min)
      line(out, 'max', a.max)
      line(
        out,
        'allow',
        a.allow?.map((entry) =>
          entry.element && entry.min === undefined && entry.max === undefined
            ? entry.element
            : entry,
        ),
      )
    }
  }
  return `${out.join('\n')}\n`
}

/** The languages' canonical text. */
export function canonicalLanguages(languages: readonly SchemaLanguage[]): string {
  const out: string[] = []
  for (const l of languages) {
    if (out.length > 0) out.push('')
    out.push('[[language]]')
    line(out, 'iso', l.iso)
    line(out, 'name', l.name)
    line(out, 'default', true, l.default)
    line(out, 'mandatory', true, l.mandatory)
    line(out, 'fallback', l.fallback)
  }
  return `${out.join('\n')}\n`
}
