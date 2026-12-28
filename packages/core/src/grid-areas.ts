/**
 * Which of a block grid's areas its blocks are in (story 973). A value names an area by its key,
 * and the grid's own key for it may have changed since. docs/schema-as-code.md, "A grid's areas".
 */
import {
  BLOCK_EDITORS,
  BLOCK_GRID_EDITOR_ALIAS,
  type BlockData,
  type BlockLayoutEntry,
  type BlockValue,
  blockValueOf,
} from './blocks.ts'
import { RICH_TEXT_EDITOR_ALIAS } from './property-values.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const lower = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : '')
const recordsOf = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])

/** The areas each of a grid's blocks has, by its element type's key. */
export function gridAreas(
  config: Readonly<Record<string, unknown>>,
): Map<string, Record<string, unknown>[]> {
  return new Map(
    recordsOf(config.blocks).map((b) => [lower(b.contentElementTypeKey), recordsOf(b.areas)]),
  )
}

const earlierOf = (area: Record<string, unknown>) =>
  (Array.isArray(area.earlierKeys) ? area.earlierKeys : []).map(lower).filter(Boolean)

/**
 * A grid's settings about to replace others, each area with the keys it had before as its
 * `earlierKeys`, so that what was saved under one is still in it.
 */
export function withEarlierAreaKeys(
  before: Readonly<Record<string, unknown>>,
  config: Record<string, unknown>,
): Record<string, unknown> {
  const were = gridAreas(before)
  if (![...were.values()].some((areas) => areas.length > 0)) return config
  let changed = false
  const blocks = (Array.isArray(config.blocks) ? config.blocks : []).map((block: unknown) => {
    if (!isRecord(block)) return block
    const was = were.get(lower(block.contentElementTypeKey)) ?? []
    const areas = recordsOf(block.areas)
    if (was.length === 0 || areas.length === 0) return block
    const live = new Set(areas.map((a) => lower(a.key)))
    return {
      ...block,
      areas: areas.map((area) => {
        const same =
          was.find((a) => lower(a.key) === lower(area.key)) ??
          was.find((a) => a.alias === area.alias && !live.has(lower(a.key)))
        const earlier = [
          ...new Set([...earlierOf(area), ...(same ? [...earlierOf(same), lower(same.key)] : [])]),
        ].filter((key) => key && !live.has(key))
        if (earlier.length === earlierOf(area).length) return area
        changed = true
        return { ...area, earlierKeys: earlier }
      }),
    }
  })
  return changed ? { ...config, blocks } : config
}

/** A version 5 uuid is one made from names, as a sync makes an area's; the editor's are random. */
const isDerivedKey = (key: unknown) => /^.{14}5/.test(lower(key))

function mayHold(
  area: Record<string, unknown>,
  items: readonly BlockLayoutEntry[],
  typeOf: (entry: BlockLayoutEntry) => string,
  groupOf: (type: string) => string,
): boolean {
  const rules = recordsOf(area.specifiedAllowance)
  return (
    rules.length === 0 ||
    items.every((entry) => {
      const type = typeOf(entry)
      return rules.some((r) =>
        r.elementTypeKey
          ? lower(r.elementTypeKey) === type
          : Boolean(r.groupKey) && lower(r.groupKey) === groupOf(type),
      )
    })
  )
}

type LayoutArea = { key: string; items?: BlockLayoutEntry[] }

/**
 * A grid's own value with each area under the key the grid has for it now: the same key, one it
 * had before, or, where a sync gave the areas left over their keys, the one in the same place.
 * An area that can't be told is left as it is. The same value where nothing changes.
 */
function settledGrid(value: BlockValue, config: Readonly<Record<string, unknown>>): BlockValue {
  const layout = value.layout?.[BLOCK_GRID_EDITOR_ALIAS]
  if (!Array.isArray(layout)) return value
  const declared = gridAreas(config)
  const types = new Map(
    recordsOf(value.contentData).map((c) => [String(c.key), lower(c.contentTypeKey)]),
  )
  const groups = new Map(
    recordsOf(config.blocks).map((b) => [lower(b.contentElementTypeKey), lower(b.groupKey)]),
  )
  const typeOf = (entry: BlockLayoutEntry) => types.get(entry.contentKey ?? '') ?? ''
  const groupOf = (type: string) => groups.get(type) ?? ''

  const settledAreas = (type: string, held: LayoutArea[]): LayoutArea[] => {
    const areas = declared.get(type) ?? []
    const own = held.map(
      (h) =>
        areas.find((a) => lower(a.key) === lower(h.key)) ??
        areas.find((a) => earlierOf(a).includes(lower(h.key))),
    )
    const lost = held.flatMap((_, i) => (own[i] ? [] : [i]))
    if (lost.length > 0) {
      const free = areas.filter((a) => !own.includes(a))
      if (
        free.length === lost.length &&
        free.every(
          (a, n) =>
            isDerivedKey(a.key) &&
            mayHold(a, held[lost[n] as number]?.items ?? [], typeOf, groupOf),
        )
      )
        for (const [n, i] of lost.entries()) own[i] = free[n]
    }
    if (held.every((h, i) => !own[i] || lower(own[i]?.key) === lower(h.key))) return held
    const out: LayoutArea[] = []
    for (const [i, h] of held.entries()) {
      const key = own[i] ? String(own[i]?.key) : h.key
      const there = out.findIndex((o) => lower(o.key) === lower(key))
      const first = out[there]
      if (first) out[there] = { ...first, items: [...(first.items ?? []), ...(h.items ?? [])] }
      else out.push({ ...h, key })
    }
    return out
  }
  const settle = (entries: BlockLayoutEntry[]): BlockLayoutEntry[] => {
    const next = entries.map((entry) => {
      if (!isRecord(entry) || !Array.isArray(entry.areas) || entry.areas.length === 0) return entry
      const before: readonly LayoutArea[] = entry.areas
      const inside = before.map((area) => {
        if (!isRecord(area) || !Array.isArray(area.items)) return area
        const items = settle(area.items)
        return items === area.items ? area : { ...area, items }
      })
      const areas = inside.every(isRecord) ? settledAreas(typeOf(entry), inside) : inside
      return areas.every((area, i) => area === before[i]) && areas.length === before.length
        ? entry
        : { ...entry, areas }
    })
    return next.some((entry, i) => entry !== entries[i]) ? next : entries
  }
  const settled = settle(layout)
  return settled === layout
    ? value
    : { ...value, layout: { ...value.layout, [BLOCK_GRID_EDITOR_ALIAS]: settled } }
}

/** What is known of a field inside a block, by its element type's key and its alias. */
export type BlockFieldOf = (
  elementTypeKey: string,
  alias: string,
) => { editorAlias: string; config: Readonly<Record<string, unknown>> } | undefined

/**
 * A block editor's value with its blocks in the areas they belong to, in every grid within its
 * blocks too where `fieldOf` is given. The same value where nothing changes. Pure.
 */
export function withAreasSettled(
  editorAlias: string,
  stored: unknown,
  config: Readonly<Record<string, unknown>>,
  fieldOf?: BlockFieldOf,
): unknown {
  if (!BLOCK_EDITORS.has(editorAlias)) return stored
  const value = blockValueOf(editorAlias, stored)
  if (!value) return stored
  let next = editorAlias === BLOCK_GRID_EDITOR_ALIAS ? settledGrid(value, config) : value
  if (fieldOf) {
    const inside = (list: BlockData[] | undefined) => {
      if (!Array.isArray(list)) return list
      const out = list.map((data) => {
        if (!isRecord(data) || !Array.isArray(data.values)) return data
        const values = data.values.map((v) => {
          const field = fieldOf(data.contentTypeKey, v.alias)
          if (!field) return v
          const own = withAreasSettled(field.editorAlias, v.value, field.config, fieldOf)
          return own === v.value ? v : { ...v, value: own }
        })
        return values.some((v, i) => v !== data.values?.[i]) ? { ...data, values } : data
      })
      return out.some((data, i) => data !== list[i]) ? out : list
    }
    const contentData = inside(next.contentData)
    const settingsData = inside(next.settingsData)
    if (contentData !== next.contentData || settingsData !== next.settingsData)
      next = { ...next, contentData, settingsData }
  }
  if (next === value) return stored
  const text = typeof stored === 'string'
  const whole = (text ? JSON.parse(stored) : stored) as Record<string, unknown>
  const out = editorAlias === RICH_TEXT_EDITOR_ALIAS ? { ...whole, blocks: next } : next
  return text ? JSON.stringify(out) : out
}

/** Whether a value has a block with areas inside a field of one of its blocks. */
export function hasGridWithin(editorAlias: string, stored: unknown): boolean {
  if (!BLOCK_EDITORS.has(editorAlias)) return false
  const value = blockValueOf(editorAlias, stored)
  return [...recordsOf(value?.contentData), ...recordsOf(value?.settingsData)].some((data) =>
    recordsOf(data.values).some((v) =>
      /areas/.test(typeof v.value === 'string' ? v.value : JSON.stringify(v.value ?? '')),
    ),
  )
}

/**
 * The areas with blocks in them that a grid has not, after `withAreasSettled`: each one's key,
 * and how many blocks are in it.
 */
export function areasGone(
  editorAlias: string,
  settled: unknown,
  config: Readonly<Record<string, unknown>>,
  fieldOf?: BlockFieldOf,
): Array<{ key: string; blocks: number }> {
  if (!BLOCK_EDITORS.has(editorAlias)) return []
  const value = blockValueOf(editorAlias, settled)
  if (!value) return []
  const out: Array<{ key: string; blocks: number }> = []
  const data = [...recordsOf(value.contentData), ...recordsOf(value.settingsData)]
  if (editorAlias === BLOCK_GRID_EDITOR_ALIAS) {
    const declared = gridAreas(config)
    const types = new Map(data.map((c) => [String(c.key), lower(c.contentTypeKey)]))
    const visit = (entries: unknown) => {
      for (const entry of recordsOf(entries)) {
        const areas = declared.get(types.get(String(entry.contentKey)) ?? '')
        for (const area of recordsOf(entry.areas)) {
          const items = recordsOf(area.items)
          // A block the grid no longer offers is told of as such, not by its areas.
          if (areas && items.length > 0 && !areas.some((a) => lower(a.key) === lower(area.key)))
            out.push({ key: String(area.key), blocks: items.length })
          visit(items)
        }
      }
    }
    visit(value.layout?.[BLOCK_GRID_EDITOR_ALIAS])
  }
  if (fieldOf)
    for (const block of data)
      for (const v of recordsOf(block.values)) {
        const field = fieldOf(String(block.contentTypeKey), String(v.alias))
        if (field) out.push(...areasGone(field.editorAlias, v.value, field.config, fieldOf))
      }
  return out
}
