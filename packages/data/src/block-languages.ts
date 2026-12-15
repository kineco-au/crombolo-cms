/**
 * Story 592: one language of a shared block list brought back from an earlier version,
 * leaving the other languages' text and the list's shared structure as they are now.
 */
import { type BlockValue, blockExposures } from '@crombolo/core'

interface StoredValue {
  alias: string
  culture?: string | null
  segment?: string | null
  value?: unknown
  [k: string]: unknown
}
interface BlockData {
  key: string
  values?: StoredValue[]
  [k: string]: unknown
}
interface Expose {
  contentKey: string
  culture?: string | null
  segment?: string | null
}
interface LayoutItem {
  contentKey?: string
  [k: string]: unknown
}
interface Blocks {
  layout?: Record<string, LayoutItem[]>
  contentData?: BlockData[]
  settingsData?: BlockData[]
  expose?: Expose[]
  [k: string]: unknown
}

const parse = (value: unknown): Blocks | undefined => {
  const parsed = typeof value === 'string' ? safeParse(value) : value
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const blocks = parsed as Blocks
  return Array.isArray(blocks.contentData) ? blocks : undefined
}

const safeParse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const sameCulture = (a: string | null | undefined, b: string) =>
  typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
const sameKey = (a: string | undefined, b: string | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

/** Whether a shared value holds blocks whose content differs by language. */
export function blocksVaryByLanguage(value: unknown): boolean {
  const blocks = parse(value)
  if (!blocks) return false
  const data = [...(blocks.contentData ?? []), ...(blocks.settingsData ?? [])]
  return (
    data.some((d) => (d.values ?? []).some((v) => v.culture != null)) ||
    (blocks.expose ?? []).some((e) => e.culture != null)
  )
}

function mergeData(
  now: readonly BlockData[],
  then: readonly BlockData[],
  culture: string,
): { data: BlockData[]; back: string[] } {
  const thenByKey = new Map(then.map((d) => [d.key.toLowerCase(), d]))
  const nowKeys = new Set(now.map((d) => d.key.toLowerCase()))
  const data = now.map((block) => {
    const was = thenByKey.get(block.key.toLowerCase())
    if (!was) return block
    return {
      ...block,
      values: [
        ...(block.values ?? []).filter((v) => !sameCulture(v.culture, culture)),
        ...(was.values ?? []).filter((v) => sameCulture(v.culture, culture)),
      ],
    }
  })
  const back: string[] = []
  for (const block of then) {
    if (nowKeys.has(block.key.toLowerCase())) continue
    back.push(block.key)
    data.push({
      ...block,
      values: (block.values ?? []).filter(
        (v) => v.culture == null || sameCulture(v.culture, culture),
      ),
    })
  }
  return { data, back }
}

/** A layout item anywhere in a layout (a grid's areas hold their own), by its block. */
function findLayout(items: readonly LayoutItem[] | undefined, key: string): LayoutItem | undefined {
  for (const item of items ?? []) {
    if (sameKey(item.contentKey, key)) return item
    const areas = (item.areas as Array<{ items?: LayoutItem[] }> | undefined) ?? []
    for (const area of areas) {
      const found = findLayout(area.items, key)
      if (found) return found
    }
  }
  return undefined
}

/**
 * `now` with one language as `then` had it: that language's values in every block, the
 * blocks it showed, and a block it had that has gone since put back for it alone, at the
 * end. A block added since stays, hidden from it. Values and the other languages' blocks
 * are untouched. Anything not a block value is answered as `now`.
 */
export function restoreBlockLanguage(now: unknown, then: unknown, culture: string): unknown {
  const current = parse(now)
  const earlier = parse(then)
  if (!current || !earlier) return now
  const content = mergeData(current.contentData ?? [], earlier.contentData ?? [], culture)
  const settings = mergeData(current.settingsData ?? [], earlier.settingsData ?? [], culture)
  const layout: Record<string, LayoutItem[]> = {}
  for (const [alias, items] of Object.entries(current.layout ?? {})) layout[alias] = [...items]
  for (const key of content.back)
    for (const [alias, items] of Object.entries(earlier.layout ?? {})) {
      const item = findLayout(items, key)
      if (!item) continue
      const { areas: _areas, ...flat } = item
      layout[alias] = [...(layout[alias] ?? []), flat]
      break
    }
  const keys = new Set(content.data.map((d) => d.key.toLowerCase()))
  const merged: Blocks = {
    ...current,
    layout,
    contentData: content.data,
    ...(current.settingsData || earlier.settingsData ? { settingsData: settings.data } : {}),
  }
  if (current.expose || earlier.expose) {
    const kept = blockExposures(current as BlockValue).filter(
      (e) => !sameCulture(e.culture, culture),
    )
    const everywhere = new Set(
      kept.filter((e) => e.culture == null).map((e) => e.contentKey.toLowerCase()),
    )
    // A block put back shows in this language alone, even where it showed in every one.
    const restored = blockExposures(earlier as BlockValue)
      .filter((e) => keys.has(e.contentKey.toLowerCase()))
      .filter((e) => e.culture == null || sameCulture(e.culture, culture))
      .filter((e) => !everywhere.has(e.contentKey.toLowerCase()))
      .map((e) => ({ ...e, culture }))
    merged.expose = [...kept, ...restored]
  }
  return typeof now === 'string' ? JSON.stringify(merged) : merged
}
