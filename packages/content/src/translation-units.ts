/**
 * The texts of a page a translator works on (story 585): each with a stable id, and the way
 * back, a language's values rebuilt from the source's structure and the translated texts.
 * Pure; docs/translation.md.
 */
import { createHash } from 'node:crypto'
import { BLOCK_VALUE_EDITORS, type DocumentValue, RICH_TEXT_EDITOR_ALIAS } from '@crombolo/core'

export interface TranslatableProperty {
  alias: string
  name: string
  editorAlias: string
  variesByCulture: boolean
}

/** A type's properties, compositions included, by the type's key. */
export type TypeProperties = (contentTypeKey: string) => readonly TranslatableProperty[]

export interface TranslationUnit {
  /** The property's alias, then for a block its key and the property in it, to any depth. */
  id: string
  /** Where it is, in the editor's words. */
  label: string
  kind: 'text' | 'html'
  text: string
}

export interface TranslatablePage {
  contentTypeKey: string
  values: readonly DocumentValue[]
  variants: ReadonlyArray<{ culture: string | null; segment: string | null; name: string }>
}

/** The page's own name, a text as its properties' are. */
export const NAME_UNIT = '@name'

const TEXT_EDITORS: ReadonlySet<string> = new Set([
  'Umbraco.TextBox',
  'Umbraco.TextArea',
  'Umbraco.MarkdownEditor',
])
const LINES_EDITOR = 'Umbraco.MultipleTextstring'
const LINKS_EDITORS = new Set(['Umbraco.MultiUrlPicker', 'Umbraco.UrlPicker.Single'])

interface InnerValue {
  alias: string
  culture?: string | null
  segment?: string | null
  value?: unknown
  [k: string]: unknown
}
interface Data {
  key: string
  contentTypeKey: string
  values?: InnerValue[]
  [k: string]: unknown
}
interface Blocks {
  layout?: Record<string, unknown>
  contentData?: Data[]
  settingsData?: Data[]
  expose?: Array<{ contentKey: string; culture?: string | null; segment?: string | null }>
  [k: string]: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

const blocksOf = (value: unknown): Blocks | undefined => {
  const found = parsed(value)
  return isRecord(found) && Array.isArray(found.contentData) ? (found as Blocks) : undefined
}

const richText = (value: unknown): { markup: string; blocks: unknown } => {
  const found = parsed(value)
  if (isRecord(found))
    return {
      markup: typeof found.markup === 'string' ? found.markup : '',
      blocks: found.blocks ?? null,
    }
  return { markup: typeof found === 'string' ? found : '', blocks: null }
}

const linesOf = (value: unknown): string | undefined => {
  const found = parsed(value)
  return Array.isArray(found) && found.every((line) => typeof line === 'string')
    ? found.join('\n')
    : undefined
}

const linksOf = (value: unknown): Array<Record<string, unknown>> => {
  const found = parsed(value)
  return Array.isArray(found) ? found.filter(isRecord) : []
}

const hasWords = (markup: string) => /[^\s<]/.test(markup.replace(/<[^>]*>/g, ''))

/** What is kept of a source text, to see later that it changed. */
export const sourceHash = (text: string): string =>
  createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 32)

/** Every content type named inside values, so their properties can be read first. */
export function blockTypesIn(value: unknown, found = new Set<string>()): Set<string> {
  const read = parsed(value)
  if (Array.isArray(read)) for (const item of read) blockTypesIn(item, found)
  else if (isRecord(read))
    for (const [key, item] of Object.entries(read)) {
      if (key === 'contentTypeKey' && typeof item === 'string') found.add(item.toLowerCase())
      else blockTypesIn(item, found)
    }
  return found
}

/** The language a walk is in: `shared` while the value around it is every language's. */
interface Scope {
  culture: string
  shared: boolean
}

const entryIn = (values: readonly InnerValue[] | undefined, alias: string, scope: Scope) => {
  const mine = (values ?? []).filter((v) => v.alias === alias && !v.segment && !v.environment)
  const named = mine.find((v) => v.culture != null && same(v.culture, scope.culture))
  return named ?? (scope.shared ? undefined : mine.find((v) => v.culture == null))
}

const sharedEntry = (values: readonly InnerValue[] | undefined, alias: string) =>
  (values ?? []).find((v) => v.alias === alias && v.culture == null && !v.segment && !v.environment)

const holdsBlocks = (editorAlias: string) =>
  BLOCK_VALUE_EDITORS.has(editorAlias) || editorAlias === RICH_TEXT_EDITOR_ALIAS

/** A page's texts in one language, in the order its type has them. */
export function translationUnits(
  page: TranslatablePage,
  culture: string,
  types: TypeProperties,
): TranslationUnit[] {
  const out: TranslationUnit[] = []
  const add = (id: string, label: string, kind: 'text' | 'html', text: unknown) => {
    if (typeof text !== 'string' || !text.trim()) return
    if (kind === 'html' && !hasWords(text)) return
    out.push({ id, label, kind, text })
  }

  const blocks = (value: unknown, id: string, label: string, scope: Scope) => {
    for (const data of blocksOf(value)?.contentData ?? [])
      properties(
        types(data.contentTypeKey),
        data.values,
        `${id}/${data.key.toLowerCase()}/`,
        `${label} › `,
        scope,
      )
  }

  const one = (
    property: TranslatableProperty,
    value: unknown,
    at: string,
    said: string,
    scope: Scope,
  ) => {
    const id = `${at}${property.alias}`
    const label = `${said}${property.name || property.alias}`
    const { editorAlias } = property
    if (editorAlias === RICH_TEXT_EDITOR_ALIAS) {
      const rich = richText(value)
      if (!scope.shared) add(id, label, 'html', rich.markup)
      blocks(rich.blocks, id, label, scope)
    } else if (BLOCK_VALUE_EDITORS.has(editorAlias)) blocks(value, id, label, scope)
    else if (scope.shared) return
    else if (TEXT_EDITORS.has(editorAlias)) add(id, label, 'text', value)
    else if (editorAlias === LINES_EDITOR) add(id, label, 'text', linesOf(value))
    else if (LINKS_EDITORS.has(editorAlias))
      for (const [i, link] of linksOf(value).entries())
        add(`${id}/link-${i + 1}`, label, 'text', link.name)
  }

  const properties = (
    list: readonly TranslatableProperty[],
    values: readonly InnerValue[] | undefined,
    at: string,
    said: string,
    scope: Scope,
  ) => {
    for (const property of list) {
      const own = entryIn(values, property.alias, scope)
      if (own) one(property, own.value, at, said, { culture: scope.culture, shared: false })
      else if (scope.shared && holdsBlocks(property.editorAlias)) {
        const value = sharedEntry(values, property.alias)
        if (value) one(property, value.value, at, said, scope)
      }
    }
  }

  const variant = page.variants.find((v) => same(v.culture, culture) && !v.segment)
  if (variant) add(NAME_UNIT, 'Name', 'text', variant.name)
  properties(types(page.contentTypeKey), page.values as readonly InnerValue[], '', '', {
    culture,
    shared: true,
  })
  return out
}

export interface AppliedTranslation {
  /** Every value of the page, the translated language's changed. */
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  /** The units that had a place. */
  placed: Set<string>
  /** The texts the source has and this language still lacks. */
  missing: TranslationUnit[]
}

/**
 * The page with translated texts put into `target`. Its blocks are the source's, in the
 * source's order; a text not given stays as the language has it, and so does what is not text,
 * which a language or block new to it takes from the source.
 */
export function applyTranslation(
  page: TranslatablePage,
  languages: { source: string; target: string },
  translated: ReadonlyMap<string, { kind: 'text' | 'html'; text: string }>,
  types: TypeProperties,
): AppliedTranslation {
  const { source, target } = languages
  const placed = new Set<string>()
  /** Texts left in the source's words, as a link or a page cannot go without a name. */
  const borrowed = new Set<string>()
  const given = (id: string, kind: 'text' | 'html'): string | undefined => {
    const found = translated.get(id)
    if (!found || found.kind !== kind) return undefined
    placed.add(id)
    return found.text
  }

  /** A value of the language's own: `from` is the source's, `to` what the language has. */
  const own = (
    property: TranslatableProperty,
    from: unknown,
    to: unknown,
    id: string,
    fresh: boolean,
  ): unknown => {
    const { editorAlias } = property
    if (TEXT_EDITORS.has(editorAlias)) return given(id, 'text') ?? to
    if (editorAlias === LINES_EDITOR) return given(id, 'text')?.split('\n') ?? to
    if (LINKS_EDITORS.has(editorAlias)) {
      const links = linksOf(from)
      const names = links.map((_, i) => given(`${id}/link-${i + 1}`, 'text'))
      const had = linksOf(to)
      const untouched = names.every((name) => name === undefined)
      if (untouched && !(fresh && from != null)) return to
      const base = !untouched && had.length === links.length ? had : links
      if (base === links)
        for (const [i, name] of names.entries())
          if (name === undefined) borrowed.add(`${id}/link-${i + 1}`)
      if (untouched) return from
      return base.map((link, i) => (names[i] === undefined ? link : { ...link, name: names[i] }))
    }
    if (editorAlias === RICH_TEXT_EDITOR_ALIAS) {
      if (from == null) return to
      const was = richText(from)
      const has = richText(to)
      const markup = given(id, 'html')
      // Markup names its blocks, so they change together: the source's with new markup only.
      const takes = markup !== undefined || (fresh && !hasWords(was.markup))
      const inner = takes
        ? ownBlocks(was.blocks, has.blocks, id)
        : ownBlocks(has.blocks, has.blocks, id)
      if (markup === undefined && !takes && to == null) return to
      return { markup: markup ?? (takes ? was.markup : has.markup), blocks: inner ?? null }
    }
    if (BLOCK_VALUE_EDITORS.has(editorAlias)) return ownBlocks(from, to, id) ?? to
    return fresh ? (to ?? from) : to
  }

  /** A block value a language has to itself, as the source arranges it. */
  const ownBlocks = (from: unknown, to: unknown, id: string): Blocks | undefined => {
    const was = blocksOf(from)
    if (!was) return undefined
    const has = blocksOf(to)
    const held = new Map((has?.contentData ?? []).map((d) => [d.key.toLowerCase(), d]))
    const heldSettings = new Map((has?.settingsData ?? []).map((d) => [d.key.toLowerCase(), d]))
    const into = (culture: string | null | undefined) =>
      culture != null && same(culture, source) ? target : culture
    return {
      ...was,
      contentData: (was.contentData ?? []).map((data) => {
        const mine = held.get(data.key.toLowerCase())
        const fresh = !mine || !same(mine.contentTypeKey, data.contentTypeKey)
        const at = `${id}/${data.key.toLowerCase()}/`
        const values: InnerValue[] = []
        for (const property of types(data.contentTypeKey)) {
          const from = entryIn(data.values, property.alias, { culture: source, shared: false })
          const to = fresh
            ? undefined
            : entryIn(mine.values, property.alias, { culture: target, shared: false })
          const value = own(property, from?.value, to?.value, `${at}${property.alias}`, fresh)
          const shape = to ?? from
          if (shape && value !== undefined)
            values.push({
              ...shape,
              ...(to ? {} : { culture: into(from?.culture) ?? null }),
              value,
            })
        }
        return { ...data, values }
      }),
      ...(was.settingsData
        ? {
            settingsData: was.settingsData.map(
              (data) =>
                heldSettings.get(data.key.toLowerCase()) ?? {
                  ...data,
                  values: (data.values ?? []).map((v) => ({
                    ...v,
                    culture: into(v.culture) ?? null,
                  })),
                },
            ),
          }
        : {}),
      ...(was.expose
        ? { expose: was.expose.map((e) => ({ ...e, culture: into(e.culture) ?? null })) }
        : {}),
    }
  }

  /** A block value every language shares, with this language's own texts in it. */
  const sharedBlocks = (value: unknown, id: string): Blocks | undefined => {
    const was = blocksOf(value)
    if (!was) return undefined
    const shows = (key: string, culture: string) =>
      (was.expose ?? []).some((e) => same(e.contentKey, key) && same(e.culture, culture))
    const filled = (data: Data, settings: boolean): Data => {
      const at = `${id}/${data.key.toLowerCase()}/`
      const fresh = !(data.values ?? []).some((v) => v.culture != null && same(v.culture, target))
      const values = [...(data.values ?? [])]
      const put = (entry: InnerValue, next: InnerValue) => {
        const index = values.indexOf(entry)
        if (index >= 0) values[index] = next
        else values.push(next)
      }
      for (const property of types(data.contentTypeKey)) {
        const from = entryIn(values, property.alias, { culture: source, shared: true })
        const to = entryIn(values, property.alias, { culture: target, shared: true })
        if (from || to) {
          const next = settings
            ? (to?.value ?? (fresh ? from?.value : undefined))
            : own(property, from?.value, to?.value, `${at}${property.alias}`, fresh)
          const shape = to ?? from
          if (shape && next !== undefined)
            put(to ?? ({ alias: '' } as InnerValue), { ...shape, culture: target, value: next })
        } else if (!settings && holdsBlocks(property.editorAlias)) {
          const entry = sharedEntry(values, property.alias)
          const next = entry && sharedValue(property, entry.value, `${at}${property.alias}`)
          if (entry && next !== undefined) put(entry, { ...entry, value: next })
        }
      }
      return { ...data, values }
    }
    return {
      ...was,
      contentData: (was.contentData ?? []).map((data) => filled(data, false)),
      ...(was.settingsData
        ? { settingsData: was.settingsData.map((data) => filled(data, true)) }
        : {}),
      ...(was.expose
        ? {
            expose: [
              ...was.expose,
              ...was.expose
                .filter(
                  (e) =>
                    e.culture != null && same(e.culture, source) && !shows(e.contentKey, target),
                )
                .map((e) => ({ ...e, culture: target })),
            ],
          }
        : {}),
    }
  }

  const sharedValue = (property: TranslatableProperty, value: unknown, id: string): unknown => {
    if (property.editorAlias !== RICH_TEXT_EDITOR_ALIAS) return sharedBlocks(value, id)
    const rich = richText(value)
    const blocks = sharedBlocks(rich.blocks, id)
    return blocks ? { ...rich, blocks } : undefined
  }

  const was = page.variants.find((v) => same(v.culture, target) && !v.segment)
  const named = page.variants.find((v) => same(v.culture, source) && !v.segment)
  const name =
    given(NAME_UNIT, 'text')?.replace(/\s+/g, ' ').trim() || was?.name || named?.name || ''
  if (!placed.has(NAME_UNIT) && !was?.name) borrowed.add(NAME_UNIT)
  const values = [...page.values]
  for (const property of types(page.contentTypeKey)) {
    if (!property.variesByCulture) {
      const index = values.findIndex(
        (v) => v.alias === property.alias && v.culture == null && !v.segment && !v.environment,
      )
      const value = values[index]
      if (!value || !holdsBlocks(property.editorAlias)) continue
      const next = sharedValue(property, value.value, property.alias)
      if (next !== undefined) values[index] = { ...value, value: next }
      continue
    }
    const at = (culture: string) =>
      values.findIndex(
        (v) =>
          v.alias === property.alias &&
          v.culture != null &&
          same(v.culture, culture) &&
          !v.segment &&
          !v.environment,
      )
    const from = values[at(source)]
    const index = at(target)
    const to = values[index]
    const next = own(property, from?.value, to?.value, property.alias, !was)
    if (next === undefined) continue
    if (to) values[index] = { ...to, value: next }
    else if (from) values.push({ ...from, culture: target, value: next })
  }
  const variants = was
    ? page.variants.map((v) => (v === was ? { ...v, name } : v))
    : [...page.variants, { culture: target, segment: null, name }]
  const result = { ...page, values, variants }
  const has = new Set(translationUnits(result, target, types).map((u) => u.id))
  return {
    values,
    variants: variants.map(({ culture, segment, name }) => ({ culture, segment, name })),
    placed,
    missing: translationUnits(page, source, types).filter(
      (u) => !has.has(u.id) || borrowed.has(u.id),
    ),
  }
}

/** What each text of a language was translated from: its source's hash, by unit. */
export type TranslatedFrom = Readonly<Record<string, string>>

/** The source's texts this language has not had translated as they now are. */
export function unitsBehind(
  units: readonly TranslationUnit[],
  from: TranslatedFrom | undefined,
): Array<TranslationUnit & { change: 'new' | 'changed' }> {
  return units.flatMap((unit) => {
    const was = from?.[unit.id]
    if (was === sourceHash(unit.text)) return []
    return [{ ...unit, change: was === undefined ? ('new' as const) : ('changed' as const) }]
  })
}
