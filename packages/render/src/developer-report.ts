/**
 * The report of a developer render (story 799), from what it recorded: the components as they
 * sit in the page, a list's repeats together, with their files and what each was given.
 */
import {
  type ReportComponent,
  type ReportData,
  type ReportDrawing,
  type ReportElement,
  type ReportLookups,
  type ReportNote,
  type ReportProblem,
  type ReportProperty,
  type ReportTiming,
  type ReportWriter,
  reportWriter,
} from '@crombolo/common'
import { SINGLE_BLOCK_EDITOR_ALIAS } from '@crombolo/core'
import { heldByShop, resolving, type ValueSource } from './developer-reads.ts'
import type { Drawing, DrawnEntry, DrawnLookup } from './developer-render.ts'
import { RawHtml } from './html.ts'
import { ImageCropperValue, MediaWithCrops, PublishedMedia } from './media.ts'
import { PublishedContent } from './model.ts'
import { type BlockGridItem, type BlockItem, PublishedElement, RichTextValue } from './values.ts'

/** Where a component is, as the views it was drawn from say. */
export interface FoundComponent {
  name: string
  file: string | null
  extension?: string
  /** It is one of Crombolo's own, such as `<Blocks>`: what it draws is under whatever wrote it. */
  own?: true
  /** Its file is a deferred part's. */
  part?: true
}

/** The kinds of object a page is made of, named and not written out. */
export function describeValue(value: object): ReportNote | undefined {
  if (value instanceof RawHtml || value instanceof RichTextValue) return { $: 'markup' }
  if (value instanceof PublishedContent)
    return { $: 'page', name: value.name, type: value.contentType.alias, key: value.key }
  if (value instanceof PublishedElement)
    return {
      $: 'block',
      ...(value.contentType.alias ? { type: value.contentType.alias } : {}),
      key: value.key,
    }
  const media = value instanceof MediaWithCrops ? value.media : value
  if (media instanceof PublishedMedia)
    return { $: 'media', name: media.name, type: media.mediaType.alias, key: media.key }
  return undefined
}

/** What a page's template is told of the page itself: the rest of its props are tools. */
const OF_THE_PAGE = ['model', 'culture', 'settings', 'member', 'product', 'order', 'outcome']

interface Node {
  entry: DrawnEntry
  found: FoundComponent
  drawing: ReportDrawing
  children: Node[]
}

const keyOf = ({ entry, found }: Node) =>
  JSON.stringify([entry.kind, found.name, found.file, found.extension, entry.missing])

/** The children of one component, over all its drawings: repeats beside one another are one. */
function together(lists: readonly (readonly Node[])[]): ReportComponent[] {
  const runs = new Map<string, Node[]>()
  for (const list of lists) {
    /** How many runs of each component this list has had, so a second one is matched to a second. */
    const had = new Map<string, number>()
    let last: string | undefined
    for (const node of list) {
      const key = keyOf(node)
      if (key !== last) had.set(key, (had.get(key) ?? 0) + 1)
      last = key
      const run = `${had.get(key)} ${key}`
      runs.set(run, [...(runs.get(run) ?? []), node])
    }
  }
  return [...runs.values()].map((nodes) => {
    const { entry, found } = nodes[0] as Node
    return {
      name: found.name,
      kind: found.part ? 'part' : entry.kind,
      file: found.file,
      ...(found.extension ? { extension: found.extension } : {}),
      ...(entry.missing ? { missing: true as const } : {}),
      drawings: nodes.map((node) => node.drawing),
      children: together(nodes.map((node) => node.children)),
    }
  })
}

const givenTo = (entry: DrawnEntry): Record<string, unknown> =>
  entry.kind === 'template' || entry.kind === 'layout'
    ? Object.fromEntries(
        OF_THE_PAGE.flatMap((name) =>
          entry.props[name] === undefined ? [] : [[name, entry.props[name]]],
        ),
      )
    : { ...entry.props }

export function drawnReport(
  drawing: Drawing,
  html: string | undefined,
  found: ReadonlyMap<number, FoundComponent>,
  /** An error in words, naming files a person can open. */
  say: (error: unknown) => string,
  writer: ReportWriter = reportWriter({ describe: describeValue }),
): {
  html: string | undefined
  components: ReportComponent[]
  /** The number of the drawing whose code answered with this redirect or refusal. */
  answeredBy: (outcome: unknown) => number | undefined
  /** The number a drawing is listed under: its own, or that of what wrote one of Crombolo's own. */
  listedAs: (entry: DrawnEntry) => number | undefined
} {
  const { entries } = drawing
  const shown = (id: number) => found.get(id)?.own !== true
  const { within, placed, order, html: page } = drawing.finish(html, shown)

  /** The nearest one listed that this is in; none round and round. */
  const parentOf = (id: number): number | undefined => {
    const seen = new Set([id])
    let at = within(id)
    while (at !== undefined && !seen.has(at)) {
      if (shown(at)) return at
      seen.add(at)
      at = within(at)
    }
    return undefined
  }
  const writtenBy = (entry: DrawnEntry): number | undefined => {
    let at = entry.by
    while (at !== undefined && !shown(at)) at = entries[at - 1]?.by
    return at
  }

  const nodes = new Map<number, Node>()
  for (const id of order) {
    const entry = entries[id - 1]
    if (!entry || !shown(id)) continue
    const page = entry.props.model
    const of =
      entry.of ??
      ((entry.kind === 'template' || entry.kind === 'layout') && page instanceof PublishedContent
        ? {
            kind: 'page' as const,
            key: page.key,
            type: page.contentType.alias,
            name: page.name,
          }
        : undefined)
    nodes.set(id, {
      entry,
      found: found.get(id) ?? { name: 'Anonymous', file: null },
      children: [],
      drawing: {
        id,
        placed: placed(id),
        within: parentOf(id) ?? null,
        by: writtenBy(entry) ?? null,
        props: writer.props(givenTo(entry)),
        ...(of ? { of } : {}),
        ms: entry.ms === undefined ? null : Math.round(entry.ms * 100) / 100,
        empty: entry.empty === true,
      },
    })
  }
  const listedAs = (entry: DrawnEntry) =>
    shown(entry.id) ? entry.id : (writtenBy(entry) ?? parentOf(entry.id))
  for (const entry of entries) {
    if (entry.threw === undefined) continue
    const id = listedAs(entry)
    const node = id === undefined ? undefined : nodes.get(id)
    if (node) node.drawing.threw ??= say(entry.threw)
  }

  const roots: Node[] = []
  const climbs = (id: number): boolean => {
    const seen = new Set<number>()
    let at: number | null | undefined = id
    while (at !== null && at !== undefined) {
      if (seen.has(at)) return false
      seen.add(at)
      at = nodes.get(at)?.drawing.within
    }
    return true
  }
  for (const [id, node] of nodes) {
    if (!climbs(id)) node.drawing.within = null
    const parent = node.drawing.within === null ? undefined : nodes.get(node.drawing.within)
    ;(parent?.children ?? roots).push(node)
  }
  const answeredBy = (outcome: unknown) => {
    const entry = entries.find(({ answered }) => answered !== undefined && answered === outcome)
    return entry && listedAs(entry)
  }
  return { html: page, components: together([roots]), answeredBy, listedAs }
}

// ------------------------------------------------------------------ what it cost

/** The lookups one report lists, the slowest; every one is counted. */
const MOST_LOOKUPS = 1_000
/** What the arguments of a report's lookups come to. */
const MOST_ARGUMENTS = 100_000

const inHundredths = (ms: number) => Math.round(ms * 100) / 100

/** How long at least one of these was under way, between two times. */
function covered(spans: ReadonlyArray<readonly [number, number]>, from: number, to: number) {
  let total = 0
  let at = from
  for (const [start, end] of [...spans].sort(([a], [b]) => a - b)) {
    const stop = Math.min(end, to)
    if (stop <= at) continue
    total += stop - Math.max(start, at)
    at = stop
  }
  return total
}

/** The lookups a render of `ms` made, by the drawing whose code made each (story 804). */
export function drawnTiming(
  drawing: Drawing,
  ms: number,
  listedAs: (entry: DrawnEntry) => number | undefined,
): ReportTiming {
  const { entries, lookups, metadata, started } = drawing
  const over = started + ms
  const took = (lookup: DrawnLookup) => lookup.ms ?? Math.max(0, over - lookup.started)
  const writer = reportWriter({ describe: describeValue, most: MOST_ARGUMENTS })
  const made = new Map<number | null, { all: DrawnLookup[]; listed: ReportLookups['lookups'] }>()
  const slowest = [...lookups].sort((a, b) => took(b) - took(a))
  for (const [index, lookup] of slowest.entries()) {
    const { kind, name, args, by } = lookup
    const id = (by && listedAs(by)) ?? null
    const own = made.get(id) ?? { all: [], listed: [] }
    made.set(id, own)
    own.all.push(lookup)
    if (index >= MOST_LOOKUPS) continue
    own.listed.push({
      kind,
      name,
      args: args.map((arg) => writer.value(name, arg)),
      ms: lookup.ms === undefined ? null : inHundredths(lookup.ms),
    })
  }
  return {
    lookups: [...made]
      .sort(([a], [b]) => (a ?? 0) - (b ?? 0))
      .map(([id, { all, listed }]) => {
        const whose = id === null ? metadata : entries[id - 1]
        const from = whose?.started ?? started
        const to = whose?.ms === undefined ? over : from + whose.ms
        const spans = all.map((one) => [one.started, one.started + took(one)] as const)
        return {
          by: id,
          count: all.length,
          ms: inHundredths(covered(spans, from, to)),
          lookups: listed,
        }
      }),
    ...(metadata
      ? { metadata: { ms: metadata.ms === undefined ? null : inHundredths(metadata.ms) } }
      : {}),
  }
}

// ------------------------------------------------------------------ what it was given

/** What the values of a page and its blocks come to, beside the props. */
const MOST_DATA = 200_000

/** The blocks a value holds, counted: each drawn is listed by itself. */
class HeldBlocks {
  readonly items: readonly BlockItem[]

  constructor(value: unknown) {
    this.items = Array.isArray(value) ? value : value ? [value as BlockItem] : []
  }
}

/** Every block among these, those in a grid's areas too. */
const everyItem = (items: readonly BlockItem[]): BlockItem[] =>
  items.flatMap((item) => [
    item,
    ...('areas' in item
      ? (item as BlockGridItem).areas.flatMap((area) => everyItem(area.items))
      : []),
  ])

/** As `describeValue`, with a file by its address and blocks by how many. */
function describeData(value: object): ReportNote | undefined {
  if (value instanceof HeldBlocks) return { $: 'blocks', count: value.items.length }
  if (value instanceof ImageCropperValue)
    return value.src ? { $: 'media', url: value.src } : undefined
  const note = describeValue(value)
  if (note?.$ !== 'media') return note
  const { url } = value instanceof MediaWithCrops ? value.media : (value as PublishedMedia)
  return url ? { ...note, url } : note
}

interface Read {
  alias: string
  value: unknown
  /** The blocks in it, whose values are in its language where they name none. */
  blocks?: readonly BlockItem[]
  source: ValueSource
}

/** Each read once its value is there: rich text as its markup, and '' as nothing. */
const settled = (reads: readonly Read[]): Promise<Read[]> =>
  Promise.all(
    reads.map(async ({ alias, value, source }) => {
      const given = await Promise.resolve(value).catch((error) => error)
      const editor = 'property' in source ? source.property.editorAlias : undefined
      const shown =
        given === '' || given === undefined
          ? null
          : given instanceof RichTextValue
            ? given.markup
            : editor === 'Umbraco.BlockList' || editor === 'Umbraco.BlockGrid'
              ? new HeldBlocks(given)
              : editor === SINGLE_BLOCK_EDITOR_ALIAS && given
                ? new HeldBlocks(given)
                : given
      const blocks =
        shown instanceof HeldBlocks
          ? shown.items
          : given instanceof RichTextValue
            ? given.blocks
            : undefined
      return { alias, value: shown, source, ...(blocks ? { blocks } : {}) }
    }),
  )

/** A value read for the report alone, whose failing is only ever its own. */
function attempt<T>(read: () => T): T | Error {
  try {
    return read()
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

/** A block's properties: it has no fallback, so each is its own or nothing. */
const readsOf = (element: PublishedElement): Read[] =>
  [...new Set(element.properties.map(({ alias }) => alias))].map((alias) => {
    const property = element.properties.find((one) => one.alias === alias)
    if (!property || property.value === null || property.value === '')
      return { alias, value: null, source: { from: 'nothing' } }
    const value = attempt(() =>
      heldByShop(property) ? element.references(alias) : element.value(alias),
    )
    return { alias, value, source: { from: 'own', property } }
  })

/** What a developer render's page and blocks hold, and what else it read. */
export async function drawnData(content: PublishedContent, drawing: Drawing): Promise<ReportData> {
  const { asked, settings, words, drawn } = drawing.reads
  const aliases = new Set([...content.properties.map(({ alias }) => alias), ...asked.keys()])
  const page = [...aliases].map((alias): Read => {
    const read = attempt(() => resolving.value?.(content, alias, asked.get(alias)?.options ?? {}))
    return read instanceof Error || !read
      ? { alias, value: read, source: { from: 'nothing' } }
      : { alias, ...read }
  })
  const blocks = new Map(
    drawing.entries.flatMap(({ block }) => (block ? [[block.contentKey, block] as const] : [])),
  )

  const writer = reportWriter({ describe: describeData, most: MOST_DATA })
  /** The language of the property that holds a block, by the block's key. */
  const heldIn = new Map<string, string | null>()
  const written = (reads: readonly Read[], within: string | null = null): ReportProperty[] =>
    reads.map(({ alias, value, source, blocks }) => {
      const culture = 'property' in source ? (source.property.culture ?? within) : undefined
      for (const { contentKey } of everyItem(blocks ?? [])) heldIn.set(contentKey, culture ?? null)
      return {
        alias,
        value: writer.value(alias, value),
        from: source.from,
        ...(culture === undefined ? {} : { culture }),
        ...('page' in source ? { page: source.page.name, pageKey: source.page.key } : {}),
      }
    })
  const element = async (one: PublishedElement, key: string): Promise<ReportElement> => ({
    type: one.contentType.alias,
    properties: written(await settled(readsOf(one)), heldIn.get(key)),
  })

  const data: ReportData = {
    properties: written(await settled(page)),
    blocks: {},
    language: drawn?.language ?? content.culture,
    visitor: drawn?.member ? { groups: [...drawn.member.roles] } : null,
    settings: [...settings],
    dictionary: [...words.values()].map(({ key, text, wanted, culture }) => ({
      key,
      value: writer.value(key, text),
      wanted,
      culture,
    })),
  }
  for (const [key, { content: own, settings }] of blocks)
    data.blocks[key] = {
      ...(await element(own, key)),
      ...(settings ? { settings: await element(settings, key) } : {}),
    }
  return data
}

/** What was said to be missing, each by the nearest component the report lists. */
export const drawnMissed = (
  { entries, missed }: Drawing,
  found: ReadonlyMap<number, FoundComponent>,
): ReportProblem[] =>
  missed.map((one) => {
    let by = one.by
    while (by !== null && found.get(by)?.own) by = entries[by - 1]?.by ?? null
    return { ...one, by }
  })
