/**
 * Where a block shows (story 597): a block value's `expose` names, for each block, the
 * languages it is in, as Umbraco 13+ stores it. docs/api-contract.md, "Where a block
 * shows".
 */
import {
  type BlockData,
  type BlockExpose,
  type BlockLayoutEntry,
  type BlockValue,
  isBlockValue,
} from './blocks.ts'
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

/** Layout entries with a key each, as Umbraco 19 stores them: the content's, where one has none. */
function keyedLayout(layout: BlockValue['layout']): BlockValue['layout'] {
  const keyed = (entries: BlockLayoutEntry[]): BlockLayoutEntry[] =>
    entries.map((entry) => {
      if (typeof entry !== 'object' || entry === null) return entry
      const { key, ...rest } = entry
      const own = key ?? entry.contentKey
      return {
        ...rest,
        ...(Array.isArray(entry.areas)
          ? {
              areas: entry.areas.map((area) =>
                Array.isArray(area?.items) ? { ...area, items: keyed(area.items) } : area,
              ),
            }
          : {}),
        ...(own === undefined ? {} : { key: own }),
      }
    })
  return Object.fromEntries(
    Object.entries(layout ?? {}).map(([alias, entries]) => [
      alias,
      Array.isArray(entries) ? keyed(entries) : entries,
    ]),
  )
}

const compared = (a: string | null | undefined, b: string | null | undefined): number => {
  const [one, other] = [a ?? '', b ?? '']
  return one === other ? 0 : one < other ? -1 : 1
}

/** The order Umbraco's editor keeps `expose` in: by culture, segment, then block. */
const exposeOrder = (a: BlockExpose, b: BlockExpose): number =>
  compared(a.culture, b.culture) ||
  compared(a.segment, b.segment) ||
  compared(a.contentKey, b.contentKey)

/**
 * A value as the block editor needs it: each block that shows everywhere named in every
 * language, or in none for an element type that does not vary. The editor takes a block
 * nothing names to be hidden, and saves it so. Its layout has keys and its `expose` the
 * editor's order: the editor writes both as it opens, and would take them for a change.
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
    const layout = keyedLayout(blocks.layout)
    const kept = (blocks.expose ?? []).filter((e) => !filled.has(lower(e.contentKey)))
    const expose = [...kept, ...[...filled.values()].flat()].sort(exposeOrder)
    return { ...blocks, layout, expose }
  })
}

/**
 * A value whose blocks' shared fields name no language, as their types have them: one labelled
 * with a language is no more that language's own for it (story 887).
 */
export function withSharedFieldsNamed(
  value: unknown,
  shared: (elementTypeKey: string, alias: string) => boolean,
): unknown {
  const named = (data: BlockData): BlockData =>
    Array.isArray(data.values)
      ? {
          ...data,
          values: data.values.map((v) =>
            v.culture && shared(data.contentTypeKey, v.alias) ? { ...v, culture: null } : v,
          ),
        }
      : data
  return mapBlocks(value, [], (blocks) => ({
    ...blocks,
    ...(blocks.contentData ? { contentData: blocks.contentData.map(named) } : {}),
    ...(blocks.settingsData ? { settingsData: blocks.settingsData.map(named) } : {}),
  }))
}

const inOrder = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(inOrder)
    : isRecord(value)
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([, each]) => each !== null && each !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, each]) => [key, inOrder(each)]),
        )
      : value

/** The entries that say where a block shows, or undefined where it shows everywhere. */
export function blockPlaces(value: BlockValue, block: BlockData): BlockExpose[] | undefined {
  const entries = entriesOf(value, block)
  return entries === 'everywhere' || entries.some((e) => !e.culture && !e.segment)
    ? undefined
    : entries
}

/**
 * A value as two are compared (story 983): by what its blocks hold and where they show, whatever
 * order or names its keys are stored in. Any other value is itself.
 */
export function blocksCompared(value: unknown): unknown {
  const found = typeof value === 'string' ? parsed(value) : value
  if (!isRecord(found)) return value
  const { blocks: held } = found
  if (!isBlockValue(found))
    return isBlockValue(held)
      ? inOrder({ ...(found as object), blocks: blocksCompared(held) })
      : value
  const { layout, contentData, settingsData, expose: _expose, ...rest } = found as BlockValue
  const data = (blocks: BlockData[] | undefined) =>
    Object.fromEntries(
      (blocks ?? []).map(({ key, contentTypeKey, values, ...own }) => [
        lower(key),
        {
          ...own,
          type: lower(contentTypeKey),
          values: Object.fromEntries(
            (values ?? [])
              .filter((v) => v.value !== null && v.value !== undefined && v.value !== '')
              .map(({ alias, culture, segment, value: held, editorAlias: _editor, ...more }) => [
                `${alias}|${lower(culture)}|${segment ?? ''}`,
                { ...more, value: blocksCompared(held) },
              ]),
          ),
        },
      ]),
    )
  const entries = (list: BlockLayoutEntry[] | undefined): unknown[] =>
    (list ?? []).map(({ key, areas, ...own }) => ({
      ...own,
      ...(key && key !== own.contentKey ? { key } : {}),
      ...(areas?.length
        ? { areas: areas.map((area) => ({ ...area, items: entries(area.items) })) }
        : {}),
    }))
  return inOrder({
    ...rest,
    layout: Object.fromEntries(
      Object.entries(layout ?? {}).map(([editor, list]) => [editor, entries(list)]),
    ),
    content: data(contentData),
    settings: data(settingsData),
    shown: Object.fromEntries(
      (contentData ?? []).map((block) => [
        lower(block.key),
        blockPlaces(found as BlockValue, block)
          ?.map((e) => `${lower(e.culture)}|${e.segment ?? ''}`)
          .sort(),
      ]),
    ),
  })
}

/** A block, and the languages whose text a value would take from it. */
export interface BlockLanguagesLost {
  type: string
  key: string
  cultures: string[]
}

/**
 * The blocks held with text in several languages that `given` has with one text and no language, as
 * a content file from before 0.117.0 says it, each with the languages whose text goes (story 1038).
 */
export function blockLanguagesLost(given: unknown, held: unknown): BlockLanguagesLost[] {
  const blocksIn = (value: unknown): BlockValue | undefined => {
    const found = typeof value === 'string' ? parsed(value) : value
    if (!isRecord(found)) return undefined
    const { blocks: inside } = found
    if (isBlockValue(found)) return found as BlockValue
    return isBlockValue(inside) ? (inside as BlockValue) : undefined
  }
  const [theirs, mine] = [blocksIn(given), blocksIn(held)]
  if (!theirs || !mine) return []
  const dataOf = (value: BlockValue) => [
    ...(value.contentData ?? []),
    ...(value.settingsData ?? []),
  ]
  const here = new Map(dataOf(mine).map((block) => [lower(block.key), block]))
  return dataOf(theirs).flatMap((block) => {
    const values = here.get(lower(block.key))?.values ?? []
    const cultures = new Set<string>()
    const inside: BlockLanguagesLost[] = []
    for (const own of block.values ?? []) {
      const same = values.filter(
        (v) => v.alias === own.alias && (v.segment ?? null) === (own.segment ?? null),
      )
      const said = same.filter((v) => v.culture && (v.value ?? '') !== '')
      if (!own.culture && said.length > 1)
        for (const v of said) {
          if (!sameValue(blocksCompared(v.value), blocksCompared(own.value)))
            cultures.add(v.culture as string)
        }
      else {
        const beside = same.find((v) => lower(v.culture) === lower(own.culture))
        inside.push(...blockLanguagesLost(own.value, beside?.value))
      }
    }
    return [
      ...(cultures.size > 0
        ? [{ type: block.contentTypeKey, key: block.key, cultures: [...cultures].sort() }]
        : []),
      ...inside,
    ]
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
      return { ...rest, layout: keyedLayout(blocks.layout), expose: hidden }
    })
  const [one, other] = [said(a), said(b)]
  return one !== a && other !== b && sameValue(one, other)
}
