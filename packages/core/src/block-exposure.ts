/**
 * Where a block shows (story 597): a block value's `expose` names, for each block, the
 * languages it is in, as Umbraco 13+ stores it. docs/api-contract.md, "Where a block
 * shows".
 */
import { type BlockData, type BlockExpose, type BlockValue, isBlockValue } from './blocks.ts'
import { sameValue } from './three-way.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const lower = (value: unknown) => String(value ?? '').toLowerCase()

/**
 * The entries that name a block, or `everywhere`: a value without `expose`, and a block
 * nothing names whose values are no language's own, which an editor saves of a value that
 * had none.
 */
function entriesOf(value: BlockValue, block: BlockData): BlockExpose[] | 'everywhere' {
  if (!Array.isArray(value.expose)) return 'everywhere'
  const own = value.expose.filter((e) => isRecord(e) && lower(e.contentKey) === lower(block.key))
  const hasLanguages = (Array.isArray(block.values) ? block.values : []).some((v) => v?.culture)
  return own.length === 0 && !hasLanguages ? 'everywhere' : own
}

/** Whether a block shows in a language; with none asked for, it does. */
export function blockShownIn(
  value: BlockValue,
  block: BlockData,
  culture: string | null | undefined,
): boolean {
  const entries = entriesOf(value, block)
  if (entries === 'everywhere' || culture === null || culture === undefined) return true
  return entries.some((e) => !e.culture || lower(e.culture) === lower(culture))
}

/** Every entry a value's blocks have, one shown everywhere given an entry that names no language. */
export function blockExposures(value: BlockValue): BlockExpose[] {
  return (value.contentData ?? []).flatMap((block) => {
    const entries = entriesOf(value, block)
    return entries === 'everywhere'
      ? [{ contentKey: block.key, culture: null, segment: null }]
      : entries
  })
}

type Cultures = ReadonlyArray<string | null>

/** A value with `change` made to its blocks, those inside its blocks first; itself when it has none. */
function mapBlocks(
  value: unknown,
  cultures: Cultures,
  change: (blocks: BlockValue, cultures: Cultures) => BlockValue,
): unknown {
  const found = typeof value === 'string' ? parsed(value) : value
  if (!isRecord(found)) return value
  const { blocks: held } = found
  if (!isBlockValue(found))
    return isBlockValue(held)
      ? { ...(found as object), blocks: mapBlocks(held, cultures, change) }
      : value
  const inner = (data: BlockData): BlockData =>
    Array.isArray(data.values)
      ? {
          ...data,
          values: data.values.map((v) => ({
            ...v,
            value: mapBlocks(v.value, v.culture ? [v.culture] : cultures, change),
          })),
        }
      : data
  const blocks = found as BlockValue
  return change(
    {
      ...blocks,
      ...(blocks.contentData ? { contentData: blocks.contentData.map(inner) } : {}),
      ...(blocks.settingsData ? { settingsData: blocks.settingsData.map(inner) } : {}),
    },
    cultures,
  )
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * A value as the block editor needs it: each block that shows everywhere named in every
 * language, or in none for an element type that does not vary. The editor takes a block
 * nothing names to be hidden, and saves it so.
 */
export function withBlocksExposed(
  value: unknown,
  cultures: Cultures,
  varies: (elementTypeKey: string) => boolean,
): unknown {
  return mapBlocks(value, cultures, (blocks, own) => {
    const contents = blocks.contentData ?? []
    const filled = new Map<string, BlockExpose[]>()
    for (const block of contents) {
      const entries = entriesOf(blocks, block)
      const byLanguage = varies(block.contentTypeKey)
      if (entries !== 'everywhere' && !(byLanguage && entries.some((e) => !e.culture))) continue
      filled.set(
        lower(block.key),
        (byLanguage ? own : [null]).map((culture) => ({
          contentKey: block.key,
          culture,
          segment: null,
        })),
      )
    }
    if (filled.size === 0) return blocks
    const kept = (blocks.expose ?? []).filter((e) => !filled.has(lower(e.contentKey)))
    return { ...blocks, expose: [...kept, ...[...filled.values()].flat()] }
  })
}

/** Whether two values hold the same blocks, shown in the same languages, however each says so. */
export function sameBlocks(a: unknown, b: unknown, cultures: Cultures): boolean {
  const said = (value: unknown) =>
    mapBlocks(value, cultures, (blocks, own) => {
      const { expose: _expose, ...rest } = blocks
      const hidden = (blocks.contentData ?? []).flatMap((block) => {
        const entries = entriesOf(blocks, block)
        if (entries !== 'everywhere' && entries.some((e) => e.segment)) return entries
        return own
          .filter((culture) => !blockShownIn(blocks, block, culture))
          .map((culture) => ({ contentKey: lower(block.key), culture }))
      })
      return { ...rest, expose: hidden }
    })
  const [one, other] = [said(a), said(b)]
  return one !== a && other !== b && sameValue(one, other)
}
