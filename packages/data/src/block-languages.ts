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

/** JSON whose keys' order says nothing, so two ways of writing one value compare equal. */
const settled = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  ) ?? ''

/** What a block value has for one language, or with null what every language shares. */
function partOf(blocks: Blocks, culture: string | null): string {
  const is = (c: string | null | undefined) =>
    culture === null ? c == null : sameCulture(c, culture)
  const data = (list: readonly BlockData[] | undefined) =>
    (list ?? [])
      .map(({ key, values, ...rest }) => ({
        key: key.toLowerCase(),
        ...(culture === null ? { rest } : {}),
        values: (values ?? [])
          .filter((v) => is(v.culture) && v.value !== null && v.value !== undefined)
          .map(({ alias, segment, value }) => settled({ alias, segment: segment ?? null, value }))
          .sort(),
      }))
      .filter((d) => culture === null || d.values.length > 0)
      .sort((a, b) => (a.key < b.key ? -1 : 1))
  const expose = blockExposures(blocks as BlockValue)
    .filter((e) => is(e.culture))
    .map((e) => e.contentKey.toLowerCase())
    .sort()
  return settled({
    content: data(blocks.contentData),
    settings: data(blocks.settingsData),
    expose,
    ...(culture === null ? { layout: blocks.layout ?? {} } : {}),
  })
}

/**
 * One block value every language shares, changed two ways from `base`: both kept where each
 * changed languages the other did not, and one at most what they share (story 585).
 * Undefined where they meet, which a person settles.
 */
export function mergeBlockLanguages(base: unknown, mine: unknown, theirs: unknown): unknown {
  const [was, here, there] = [parse(base), parse(mine), parse(theirs)]
  if (!was || !here || !there) return undefined
  const cultures = new Map<string, string>()
  for (const blocks of [was, here, there]) {
    for (const d of [...(blocks.contentData ?? []), ...(blocks.settingsData ?? [])])
      for (const v of d.values ?? [])
        if (v.culture) cultures.set(v.culture.toLowerCase(), v.culture)
    for (const e of blocks.expose ?? [])
      if (e.culture) cultures.set(e.culture.toLowerCase(), e.culture)
  }
  const changed = (side: Blocks, culture: string | null) =>
    partOf(side, culture) !== partOf(was, culture)
  const hereShared = changed(here, null)
  if (hereShared && changed(there, null)) return undefined
  const [from, other, result] = hereShared ? [here, there, mine] : [there, here, theirs]
  const keys = (blocks: Blocks) =>
    [...(blocks.contentData ?? []), ...(blocks.settingsData ?? [])].map((d) => d.key.toLowerCase())
  const kept = new Set(keys(from))
  let out = result
  for (const culture of cultures.values()) {
    if (!changed(other, culture)) continue
    if (changed(from, culture)) {
      if (partOf(from, culture) === partOf(other, culture)) continue
      return undefined
    }
    if (keys(other).some((key) => !kept.has(key))) return undefined
    out = restoreBlockLanguage(out, other, culture)
  }
  return out
}

/**
 * Story 839: a value without one language's text in its blocks, those inside its blocks among
 * them. A block shown in no other language stays named in it, which keeps it hidden from the
 * others. Answers the value itself where it has none.
 */
export function withoutBlockLanguage(value: unknown, culture: string): unknown {
  if (typeof value === 'string') {
    if (!value.trimStart().startsWith('{')) return value
    const found = safeParse(value)
    const kept = withoutBlockLanguage(found, culture)
    return kept === found ? value : JSON.stringify(kept)
  }
  if (Array.isArray(value)) {
    const kept = value.map((item) => withoutBlockLanguage(item, culture))
    return kept.some((item, n) => item !== value[n]) ? kept : value
  }
  if (!value || typeof value !== 'object') return value
  const blocks = parse(value)
  const own: Blocks | undefined = blocks && {
    ...blocks,
    ...textWithout(blocks, 'contentData', culture),
    ...textWithout(blocks, 'settingsData', culture),
    ...(Array.isArray(blocks.expose) ? { expose: exposedWithout(blocks.expose, culture) } : {}),
  }
  const from = (own ?? value) as Record<string, unknown>
  const kept = Object.fromEntries(
    Object.entries(from).map(([name, held]) => [name, withoutBlockLanguage(held, culture)]),
  )
  return Object.entries(value).some(([name, held]) => kept[name] !== held) ? kept : value
}

/** Whether a value's blocks have anything that goes with a language. */
export const blocksNameLanguage = (value: unknown, culture: string): boolean =>
  withoutBlockLanguage(value, culture) !== value

function textWithout(blocks: Blocks, part: 'contentData' | 'settingsData', culture: string) {
  const data = blocks[part]
  if (!data?.some((d) => (d.values ?? []).some((v) => sameCulture(v.culture, culture)))) return {}
  return {
    [part]: data.map((d) =>
      d.values?.some((v) => sameCulture(v.culture, culture))
        ? { ...d, values: d.values.filter((v) => !sameCulture(v.culture, culture)) }
        : d,
    ),
  }
}

function exposedWithout(expose: Expose[], culture: string): Expose[] {
  const elsewhere = new Set(
    expose.filter((e) => !sameCulture(e.culture, culture)).map((e) => e.contentKey.toLowerCase()),
  )
  const kept = expose.filter(
    (e) => !sameCulture(e.culture, culture) || !elsewhere.has(e.contentKey.toLowerCase()),
  )
  return kept.length === expose.length ? expose : kept
}
