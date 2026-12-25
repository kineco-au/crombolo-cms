/**
 * A developer render (story 799): the same page, with each component numbered as it draws and a
 * comment written before and after what it drew. What it records belongs to that render alone,
 * so one beside it that was not asked for writes no comment and keeps nothing.
 * docs/rendering.md, "What drew a page".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type {
  ReportComponentKind,
  ReportLookup,
  ReportProblem,
  ReportSubject,
} from '@crombolo/common'
import { isOutcome } from '@crombolo/core'
import { DrawnFields } from './developer-fields.ts'
import { DrawnReads } from './developer-reads.ts'
import { RawHtml } from './html.ts'
import type { BlockItem } from './values.ts'

/** What is about to be drawn, as whoever draws it knows it. */
export interface Drawn {
  kind: ReportComponentKind
  /** The component, by which its file is found. */
  type?: unknown
  name?: string
  /** A template's alias, or a block's element type. */
  alias?: string
  /** Its module's path under `components/`, where that is known instead. */
  module?: string
  extension?: string
  missing?: true
  props: Readonly<Record<string, unknown>>
  of?: ReportSubject
  block?: BlockItem
}

/** One drawing, as it is recorded. */
export interface DrawnEntry extends Drawn {
  id: number
  /** The drawing whose code wrote it. */
  by: number | undefined
  started: number
  ms?: number
  empty?: boolean
  threw?: unknown
  /** The redirect or refusal its code answered with. */
  answered?: unknown
}

/** A lookup as it was made (story 804): `ms` is absent until it answers. */
export interface DrawnLookup {
  kind: ReportLookup['kind']
  name: string
  args: readonly unknown[]
  /** The drawing whose code made it; none for the page's `generateMetadata`. */
  by: DrawnEntry | undefined
  started: number
  ms?: number
}

/** What a component said was missing as it drew. */
export type Missed = Extract<ReportProblem, { kind: 'gap' | 'dictionary' }>

interface Frame {
  drawing: Drawing
  entry?: DrawnEntry
}

/** On `globalThis`, so a site's copy of this module and the server's share one render. */
const FRAMES = Symbol.for('crombolo.developerRender')
const shared = globalThis as Record<symbol, unknown>
shared[FRAMES] ??= { frames: new AsyncLocalStorage<Frame>(), underWay: 0 }
/** `underWay`: how many there are in this process, so that with none a render asks nothing more. */
const renders = shared[FRAMES] as { frames: AsyncLocalStorage<Frame>; underWay: number }
const { frames } = renders

/**
 * While a page draws, its comments carry the render they are of and are kept beside the markup, never
 * in it: markup kept from one render and used in another brings none.
 */
const MARK = /<!--(\/?)c~([0-9a-z]+):(f?)(\d+)-->/g
const HINT = 'c~'

const withoutMarks = (text: string) => (text.includes(HINT) ? text.replace(MARK, '') : text)

/** Markup with the comments of the render drawing it, which only that render reads. */
class MarkedHtml extends RawHtml {
  readonly marked: string

  constructor(marked: string) {
    super('')
    this.marked = marked
    let clean: string | undefined
    Object.defineProperties(this, {
      value: {
        enumerable: true,
        get: () => {
          clean ??= withoutMarks(marked)
          return clean
        },
      },
      marked: { enumerable: false },
    })
  }
}

/** The developer render under way here, if this is in one. */
function current(): Frame | undefined {
  if (renders.underWay === 0) return undefined
  const frame = frames.getStore()
  return frame && !frame.drawing.over ? frame : undefined
}

/** Whether what is drawn here is recorded. */
export const isDeveloperRender = (): boolean => current() !== undefined

/** The numbers of the drawings whose code is running here, the innermost first. */
export function drawingsHere(): number[] {
  const frame = current()
  return frame ? entriesOf(frame).map(({ id }) => id) : []
}

/** What the developer render under way here has read; undefined where nobody asked for one. */
export const currentReads = (): DrawnReads | undefined => current()?.drawing.reads

/** What the fields read by the developer render under way here said (story 582). */
export const currentFields = (): { fields: DrawnFields; by: number | undefined } | undefined => {
  const frame = current()
  return frame && { fields: frame.drawing.fields, by: frame.entry?.id }
}

/** The drawings whose code is running here, the innermost first. */
const entriesOf = ({ drawing, entry }: Frame) => {
  const all: DrawnEntry[] = []
  for (let at = entry; at; at = drawing.entries[(at.by ?? 0) - 1]) all.push(at)
  return all
}

/** What is about to be written, with the mark of the field it came from where one says the same. */
function fieldMarked(
  html: string,
  find: (fields: DrawnFields, at: () => readonly DrawnEntry[]) => number | undefined,
): string {
  const frame = current()
  if (!frame) return html
  const mark = find(frame.drawing.fields, () => entriesOf(frame))
  return mark === undefined ? html : frame.drawing.marked(mark, html)
}

export const markedAsText = (text: string, html: string): string =>
  fieldMarked(html, (fields, at) => fields.text(text, at))

export const markedAsHtml = (html: string): string =>
  fieldMarked(html, (fields, at) => fields.html(html, at))

export const markedAsPicture = (props: Readonly<Record<string, unknown>>, html: string): string =>
  fieldMarked(html, (fields, at) => fields.picture(props, at))

/** What the page's head says of it, for the field it came from. */
export function headSays(text: unknown): void {
  const frame = current()
  if (frame && typeof text === 'string') frame.drawing.fields.headed(text, () => entriesOf(frame))
}

/** Makes a lookup, timed from its call to its answer where this is a developer render. */
export function timedLookup<T>(
  what: Pick<DrawnLookup, 'kind' | 'name' | 'args'>,
  make: () => T,
): T {
  const frame = current()
  if (!frame) return make()
  const { drawing, entry } = frame
  const lookup: DrawnLookup = { ...what, by: entry, started: performance.now() }
  drawing.lookups.push(lookup)
  const answered = () => {
    if (!drawing.over) lookup.ms = performance.now() - lookup.started
  }
  let waiting = false
  try {
    const answer = make()
    waiting = answer instanceof Promise
    return waiting ? ((answer as Promise<unknown>).finally(answered) as T) : answer
  } finally {
    if (!waiting) answered()
  }
}

/** Times the page's `generateMetadata`, which no component's time has in it. */
export async function timedMetadata<T>(generate: () => T | Promise<T>): Promise<T> {
  const drawing = current()?.drawing
  if (!drawing) return generate()
  const metadata: Drawing['metadata'] = { started: performance.now() }
  drawing.metadata = metadata
  try {
    return await generate()
  } finally {
    if (!drawing.over) metadata.ms = performance.now() - metadata.started
  }
}

/** Runs what is no part of the page being drawn, such as an e-mail or another page. */
export const outsideDrawing = <T>(run: () => T): T =>
  isDeveloperRender() ? frames.exit(run) : run()

/** Text a component drew, as markup: with its comments kept beside it where it has any. */
export const drawnMarkup = (text: string): RawHtml =>
  current() && text.includes(HINT) ? new MarkedHtml(text) : new RawHtml(text)

/** Markup as text to put in other markup: with its comments inside the render that made them. */
export const markedText = (html: RawHtml): string =>
  html instanceof MarkedHtml && current() ? html.marked : markedAsHtml(html.value)

/**
 * Text without its comments, for where a comment is not one. What was drawn there is still under
 * whatever wrote it, with no place of its own on the page.
 */
export function unmarked(text: string): string {
  const frame = current()
  frame?.drawing.keep(text, frame.entry)
  return withoutMarks(text)
}

/** A module's export as it is shown: by its file, where it is the default. */
export const drawnName = (module: string, exportName: string): string =>
  exportName === 'default'
    ? ((module.split('/').at(-1) ?? module).replace(/\.[jt]sx?$/, '') ?? module)
    : exportName

/** Says more of the component drawing now: that it is an island, a form, a part. */
export function describeDrawn(what: Partial<Drawn>): void {
  const entry = current()?.entry
  if (entry) Object.assign(entry, what)
}

/** Keeps what the component drawing now has not got, where that is asked for. */
export function missed(what: DistributiveOmit<Missed, 'by'>): void {
  const frame = current()
  frame?.drawing.missed.push({ ...what, by: frame.entry?.id ?? null })
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never

/** What the component drawing now was handed already drawn, which is in it wherever it puts it. */
export function handedDrawn(html: RawHtml): void {
  const frame = current()
  frame?.drawing.keep(markedText(html), frame.entry)
}

/** Draws a component, recording it where this is a developer render. */
export function recordDrawn(
  what: Drawn,
  draw: () => string | Promise<string>,
): string | Promise<string> {
  const recording = startDrawn(what)
  if (!recording) return draw()
  try {
    const text = recording.run(draw)
    return typeof text === 'string'
      ? recording.done(text)
      : text.then(recording.done, recording.failed)
  } catch (error) {
    return recording.failed(error)
  }
}

/** One component's drawing begun; undefined where nobody asked for one. */
export function startDrawn(what: Drawn) {
  const frame = current()
  if (!frame) return undefined
  const { drawing } = frame
  const entry = drawing.begin(what, frame.entry)
  return {
    run: <T>(draw: () => T): T => frames.run({ drawing, entry }, draw),
    done: (text: string) => drawing.end(entry, text),
    failed: (error: unknown): never => {
      drawing.fail(entry, error)
      throw error
    },
  }
}

/** Counts the developer renders under way, and says whether there are any. */
export function countRenders(by: 1 | -1 | 0): boolean {
  renders.underWay += by
  return renders.underWay > 0
}

/** What one developer render recorded. */
export class Drawing {
  readonly entries: DrawnEntry[] = []
  readonly missed: Missed[] = []
  /** The drawing each one with no place of its own was found in. */
  readonly #kept = new Map<number, number>()
  readonly #of = Math.random().toString(36).slice(2, 10)
  readonly #threw = new Set<unknown>()
  readonly started = performance.now()
  readonly reads = new DrawnReads()
  readonly fields = new DrawnFields()
  readonly lookups: DrawnLookup[] = []
  metadata: { started: number; ms?: number } | undefined
  over = false

  run<T>(draw: () => T): T {
    return frames.run({ drawing: this }, draw)
  }

  begin(what: Drawn, by: DrawnEntry | undefined): DrawnEntry {
    const entry = { ...what, id: this.entries.length + 1, by: by?.id, started: performance.now() }
    this.entries.push(entry)
    return entry
  }

  end(entry: DrawnEntry, text: string): string {
    entry.ms = performance.now() - entry.started
    entry.empty = text === '' || withoutMarks(text) === ''
    const drawn = entry.block ? this.marked(this.fields.block(entry.block.contentKey), text) : text
    return `<!--c~${this.#of}:${entry.id}-->${drawn}<!--/c~${this.#of}:${entry.id}-->`
  }

  /** Something written, between the comments of its field's mark. */
  marked(mark: number, html: string): string {
    return `<!--c~${this.#of}:f${mark}-->${html}<!--/c~${this.#of}:f${mark}-->`
  }

  fail(entry: DrawnEntry, error: unknown): void {
    entry.ms = performance.now() - entry.started
    // The innermost says it first; a redirect or a refusal is an answer, not a fault.
    if (!this.#threw.has(error)) {
      if (isOutcome(error)) entry.answered = error
      else entry.threw = error ?? 'undefined'
    }
    this.#threw.add(error)
  }

  /** Remembers what was drawn in `text`, whose comments are being taken out. */
  keep(text: string, inside: DrawnEntry | undefined): void {
    this.#nest(text, (id, within) => {
      const under = within ?? inside?.id
      if (under !== undefined && !this.#kept.has(id)) this.#kept.set(id, under)
    })
  }

  /** Each of this render's comments in the text, with the one it is directly in. */
  #nest(text: string, visit: (id: number, within: number | undefined) => void): void {
    const open: number[] = []
    for (const [, closing, of, field, number] of text.matchAll(MARK)) {
      if (of !== this.#of || field) continue
      const id = Number(number)
      if (!closing) {
        visit(id, open.at(-1))
        open.push(id)
      } else if (open.at(-1) === id) open.pop()
    }
  }

  /**
   * The page once it is drawn, its comments as they are sent, and where each drawing sits: in
   * the one whose comments are round it, else in the one it was taken out of, else the one that
   * wrote it. `shown` leaves out drawings the report does not list.
   */
  finish(html: string | undefined, shown: (id: number) => boolean) {
    const places = new Map<number, number | undefined>()
    if (html !== undefined)
      this.#nest(html, (id, within) => {
        if (!places.has(id)) places.set(id, within)
      })
    const within = (id: number): number | undefined =>
      places.has(id) ? places.get(id) : (this.#kept.get(id) ?? this.entries[id - 1]?.by)
    const placed = (id: number) => places.has(id)
    const order = [
      ...places.keys(),
      ...this.entries.map(({ id }) => id).filter((id) => !places.has(id)),
    ]
    return {
      within,
      placed,
      order,
      html: html?.replace(MARK, (_, closing: string, of: string, field: string, id: string) =>
        of === this.#of && (field || shown(Number(id)))
          ? `<!--${closing}${field || 'c'}:${id}-->`
          : '',
      ),
    }
  }
}
