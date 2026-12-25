/**
 * The report of a developer render (story 799), from what it recorded: the components as they
 * sit in the page, a list's repeats together, with their files and what each was given.
 */
import {
  type ReportComponent,
  type ReportDrawing,
  type ReportNote,
  type ReportWriter,
  reportWriter,
} from '@crombolo/common'
import type { Drawing, DrawnEntry } from './developer-render.ts'
import { RawHtml } from './html.ts'
import { MediaWithCrops, PublishedMedia } from './media.ts'
import { PublishedContent } from './model.ts'
import { PublishedElement, RichTextValue } from './values.ts'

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
  return { html: page, components: together([roots]), answeredBy }
}
