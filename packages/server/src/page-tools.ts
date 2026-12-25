/**
 * Page tools for whoever edits a page (story 582): from what a developer render recorded, the fields
 * its parts came from, its values and its head, each by the names an editor knows. What they may not
 * open is left out here, and with it its mark in the page. docs/rendering.md, "Page tools".
 */
import {
  namesASecret,
  type PageTools,
  type PageToolsHeadEntry,
  type PageToolsTarget,
  type PageToolsValue,
  type ReportData,
  type ReportFields,
  type ReportFieldTarget,
  type ReportHead,
  type ReportNote,
  type ReportValue,
} from '@crombolo/common'
import type { PropertyTypeModel, SeoMapping } from '@crombolo/core'
import { type ContentTypeRepository, decodeEntities } from '@crombolo/data'
import { SEO_ALIASES } from '@crombolo/render'

export interface FieldsOfType {
  name: string
  properties: readonly Pick<PropertyTypeModel, 'key' | 'alias' | 'name'>[]
  seo?: SeoMapping | null
}

export interface PageToolsAsked {
  page: { key: string; name: string; type: string; culture: string | null }
  data?: ReportData
  head?: ReportHead
  fields?: ReportFields
  /** A type's fields by its alias. */
  typeOf(alias: string): Promise<FieldsOfType | undefined>
  /** What another page or a Library item is called; undefined where this person may not open it. */
  mayOpen(
    of: Pick<ReportFieldTarget, 'kind' | 'culture'> & { key: string },
  ): Promise<string | undefined>
}

/** A type's fields by its alias, those of its compositions among them. */
export const fieldsOfTypes =
  (types: ContentTypeRepository) =>
  async (alias: string): Promise<FieldsOfType | undefined> => {
    const type = await types.byAlias(alias)
    return (
      type && {
        name: type.name,
        properties: await types.resolveProperties(type.key),
        seo: type.seo ?? null,
      }
    )
  }

const MOST_TEXT = 500
const cut = (text: string) => (text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT)}…` : text)

const withoutTags = (html: string) =>
  decodeEntities(html.replace(/<[^>]*(?:>|$)/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()

/** A value in words, with none of the names its parts are stored under. */
function wordsOf(value: ReportValue): string | null {
  if (value === null) return null
  if (typeof value === 'string') return /^\s*</.test(value) ? withoutTags(value) : value
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) {
    const words = value.flatMap((one) => wordsOf(one) ?? [])
    return words.length > 0 ? words.join(', ') : null
  }
  if (!('$' in value)) return typeof value.name === 'string' && value.name ? value.name : null
  const note = value as ReportNote
  switch (note.$) {
    case 'text':
      return wordsOf(`${note.start}…`)
    case 'number':
      return note.text
    case 'date':
      return note.date
    case 'blocks':
      return `${note.count} ${note.count === 1 ? 'block' : 'blocks'}`
    case 'media':
      return note.name ?? note.url?.split('/').at(-1) ?? null
    case 'page':
    case 'block':
      return note.name ?? null
    default:
      return null
  }
}

const isWithheld = (value: ReportValue) =>
  typeof value === 'object' && value !== null && '$' in value && value.$ === 'withheld'

const lower = (key: string) => key.toLowerCase()

export async function pageToolsOf(asked: PageToolsAsked): Promise<PageTools> {
  const { page, data, head, fields = { targets: [], marks: [], head: {} } } = asked
  const types = new Map<string, Promise<FieldsOfType | undefined>>()
  const typeOf = (alias: string | null) => {
    if (alias === null) return undefined
    const known = types.get(alias) ?? asked.typeOf(alias)
    types.set(alias, known)
    return known
  }
  const names = new Map<string, Promise<string | undefined>>()
  const nameOf = (of: Pick<ReportFieldTarget, 'kind' | 'culture'> & { key: string }) => {
    if (lower(of.key) === lower(page.key)) return page.name
    const known = names.get(lower(of.key)) ?? asked.mayOpen(of)
    names.set(lower(of.key), known)
    return known
  }
  const property = async (type: string | null, alias: string) =>
    (await typeOf(type))?.properties.find((one) => one.alias === alias)

  const targets: PageToolsTarget[] = []
  /** Where each target a render found is in `targets`; undefined for one left out. */
  const placed: Array<number | undefined> = []
  for (const one of fields.targets) placed.push(await opened(one))

  async function opened(one: ReportFieldTarget): Promise<number | undefined> {
    const { kind, key, culture } = one
    if (key === null) return undefined
    const called = await nameOf({ kind, key, culture })
    if (called === undefined) return undefined
    const blocks: PageToolsTarget['blocks'] = []
    let within = one.type
    for (const block of one.blocks) {
      const holds = await property(within, block.alias)
      if (!holds) return undefined
      const name = (await typeOf(block.type))?.name ?? holds.name
      blocks.push({ field: holds.key, key: block.key, name })
      within = block.type
    }
    if (one.settings !== undefined) within = one.settings
    const field = one.alias === undefined ? undefined : await property(within, one.alias)
    targets.push({
      kind,
      key,
      culture,
      page: called,
      blocks,
      ...(field ? { field: field.key } : {}),
      ...(one.settings !== undefined ? { settings: true as const } : {}),
      name: field?.name ?? blocks.at(-1)?.name ?? called,
    })
    return targets.length - 1
  }

  const type = await typeOf(page.type)
  /** A field of this page's own, whether or not anything of it was drawn. */
  const ownField = (alias: string | undefined): { target?: number } => {
    const own = type?.properties.find((one) => one.alias === alias)
    if (!own) return {}
    const known = targets.findIndex(
      (one) =>
        one.field === own.key && one.blocks.length === 0 && lower(one.key) === lower(page.key),
    )
    if (known >= 0) return { target: known }
    targets.push({
      kind: 'page',
      key: page.key,
      culture: page.culture,
      page: page.name,
      blocks: [],
      field: own.key,
      name: own.name,
    })
    return { target: targets.length - 1 }
  }

  const values: PageToolsValue[] = []
  const held = new Map((data?.properties ?? []).map((one) => [one.alias, one]))
  for (const { alias, name } of type?.properties ?? []) {
    const { value = null, from = 'nothing', culture, page: above, pageKey } = held.get(alias) ?? {}
    if (
      from === 'ancestor' &&
      (!pageKey ||
        (await nameOf({ kind: 'page', key: pageKey, culture: page.culture })) === undefined)
    )
      continue
    const withheld = isWithheld(value)
    values.push({
      name,
      text: withheld ? null : clipped(wordsOf(value)),
      from: withheld ? 'withheld' : from,
      ...(culture === undefined ? {} : { culture }),
      ...(above ? { page: above } : {}),
      ...ownField(alias),
    })
  }

  const marks: PageTools['marks'] = {}
  fields.marks.forEach((target, index) => {
    const at = placed[target]
    if (at !== undefined) marks[index + 1] = at
  })
  // What the page shows of others, once each.
  const shown = new Set([...fields.marks, ...Object.values(fields.head)])
  fields.targets.forEach((one, index) => {
    const at = placed[index]
    if (at === undefined || !shown.has(index) || one.said === undefined || one.alias === undefined)
      return
    if (lower(targets[at]?.key ?? '') === lower(page.key)) return
    // A value from a page above, which this page falls back to, is among its own.
    if (held.get(one.alias)?.pageKey === one.key) return
    const secret = namesASecret(one.alias)
    values.push({
      name: targets[at]?.name as string,
      text: secret ? null : clipped(wordsOf(one.said)),
      from: secret ? 'withheld' : 'own',
      target: at,
    })
  })

  return {
    targets,
    marks,
    values,
    language: data?.language ?? null,
    head: headOf(),
  }

  function headOf(): PageTools['head'] {
    const entries = (head?.entries ?? []).map(({ kind, name, value }): PageToolsHeadEntry => {
      const text = wordsOf(value) ?? ''
      const from = fields.head[typeof value === 'string' ? value : text]
      const at = from === undefined ? undefined : placed[from]
      return {
        kind,
        ...(name ? { name } : {}),
        text,
        ...(at === undefined ? {} : { target: at }),
      }
    })
    if (!head) return { missing: [], entries }
    /** The page's own field for it, else the one its type draws it from alone. */
    const sets = (role: 'title' | 'description' | 'image') => {
      const own = ownField(SEO_ALIASES[role])
      const mapped = type?.seo?.[role]?.trim()
      return own.target === undefined && mapped
        ? ownField(/^\{([\w.-]+)\}$/.exec(mapped)?.[1] ?? mapped)
        : own
    }
    const pictured = entries.some(({ name }) => name === 'og:image' || name === 'twitter:image')
    return {
      missing: [
        ...(['title', 'description'] as const)
          .filter((kind) => head.missing.some((one) => one.kind === kind))
          .map((kind) => ({ kind, ...sets(kind) })),
        ...(pictured ? [] : [{ kind: 'sharing' as const, ...sets('image') }]),
      ],
      entries,
    }
  }
}

const clipped = (text: string | null) => (text === null || text.trim() === '' ? null : cut(text))

const COMPONENT_MARK = /<!--\/?c:\d+-->/g
const FIELD_MARK = /<!--\/?f:(\d+)-->/g

/** A page with the marks its reader may follow alone, and the components' only for someone with Code. */
export function markedFor(html: string, { marks }: PageTools, code: boolean): string {
  const kept = html.replace(FIELD_MARK, (mark, id: string) => (id in marks ? mark : ''))
  return code ? kept : kept.replace(COMPONENT_MARK, '')
}
