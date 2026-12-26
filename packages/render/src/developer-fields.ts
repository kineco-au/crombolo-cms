/**
 * Which field each part of a page came from (story 582): what a developer render's values said as
 * they were read, looked up as each piece of text, markup and picture is written. Nothing here is
 * kept past the render. docs/rendering.md, "How a click finds its field".
 */
import type { ReportFields, ReportFieldTarget } from '@crombolo/common'
import type { DrawnEntry } from './developer-render.ts'
import { ImageCropperValue, MediaWithCrops, PublishedMedia } from './media.ts'
import type { BlockGridItem, BlockItem, Link } from './values.ts'
import { RichTextValue } from './values.ts'

/** What holds a field: a page, a Library item, or a block, by its key; a block's settings apart. */
export interface FieldHolder {
  kind: 'page' | 'element' | 'block'
  key: string
  type?: string | null
  culture?: string | null
  settings?: true
}

interface Said {
  text: string
  holder: FieldHolder
  alias: string
  /** The drawings whose code read it; `undefined` is what no component did. */
  readBy: Set<number | undefined>
}

/** Something a field said, and the mark it is known by. */
export interface SaidField {
  as: 'text' | 'picture' | 'markup'
  words: string
  alias: string
  mark: number
}

/** Where a block is: the field that holds it, and that field's holder. */
interface Place {
  type: string | null
  holder: FieldHolder
  alias: string
}

type Marked = Pick<Said, 'holder'> & Partial<Pick<Said, 'alias' | 'text'>>

/** The drawings round what is being written, the innermost first. */
type DrawnRound = () => readonly DrawnEntry[]

/** How much one value may say: a value of thousands of parts is no field a person clicks. */
const MOST_PARTS = 500

/** The fields that said the same, found by field, by block and by the drawing that read them. */
class SaidBy {
  readonly all: Said[] = []
  readonly #known = new Map<string, Said>()
  readonly #blocks = new Map<string, Said[]>()
  readonly #readers = new Map<number | undefined, Said[]>()

  add(text: string, holder: FieldHolder, alias: string, reader: number | undefined): void {
    const id = `${holderId(holder)}|${alias}`
    let said = this.#known.get(id)
    if (!said) {
      said = { text, holder, alias, readBy: new Set() }
      this.#known.set(id, said)
      this.all.push(said)
      if (holder.kind === 'block') listed(this.#blocks, keyOf(holder.key)).push(said)
    }
    if (said.readBy.has(reader)) return
    said.readBy.add(reader)
    listed(this.#readers, reader).push(said)
  }

  inBlock = (key: string): readonly Said[] => this.#blocks.get(keyOf(key)) ?? []
  by = (reader: number | undefined): readonly Said[] => this.#readers.get(reader) ?? []
}

function listed<K>(lists: Map<K, Said[]>, key: K): Said[] {
  const known = lists.get(key) ?? []
  if (known.length === 0) lists.set(key, known)
  return known
}

const holderId = ({ kind, key, settings }: FieldHolder) =>
  `${kind}|${key.toLowerCase()}|${settings ? 's' : ''}`

const keyOf = (key: string) => key.toLowerCase()

/** A picture's address without what sizes and cuts it. */
const pictureAt = (address: string) => (address.split(/[?#]/)[0] ?? '').trim()

const isLink = (value: object): value is Link =>
  'url' in value && 'name' in value && 'target' in value && 'type' in value

const isBlock = (value: object): value is BlockItem => 'contentKey' in value && 'content' in value

const PICTURE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i
const URL_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/g

/** Of several fields, the one the innermost drawing round this read; none where it read more. */
function nearest(
  all: readonly Said[],
  by: (reader: number | undefined) => readonly Said[],
  at: DrawnRound,
): Said | undefined {
  if (all.length < 2) return all[0]
  for (const id of [...at().map((entry) => entry.id), undefined]) {
    const near = by(id)
    if (near.length > 0) return near.length === 1 ? near[0] : undefined
  }
  return undefined
}

export class DrawnFields {
  /** What each text, markup and picture address was said by. */
  readonly #texts = new Map<string, SaidBy>()
  readonly #markup = new Map<string, SaidBy>()
  /** The lengths of the markup known, so that other markup is not looked up. */
  readonly #lengths = new Set<number>()
  readonly #pictures = new Map<string, SaidBy>()
  readonly #places = new Map<string, Place>()
  readonly #settings = new Map<string, string>()
  readonly #targets = new Map<string, number>()
  readonly #all: ReportFieldTarget[] = []
  readonly #marks: number[] = []
  readonly #head = new Map<string, number>()

  get report(): ReportFields {
    return { targets: this.#all, marks: this.#marks, head: Object.fromEntries(this.#head) }
  }

  /** Whose element this is: a block's, a block's settings, or a Library item, which has a name. */
  holderOf(element: {
    key: string
    name: string | null
    contentType: { alias: string | null }
  }): FieldHolder | undefined {
    const key = keyOf(element.key)
    if (this.#places.has(key)) return { kind: 'block', key: element.key }
    const block = this.#settings.get(key)
    if (block) return { kind: 'block', key: block, settings: true, type: element.contentType.alias }
    return element.name === null
      ? undefined
      : { kind: 'element', key: element.key, type: element.contentType.alias }
  }

  /** A value was read: what it says is this field's, once it is there. */
  read(holder: FieldHolder, alias: string, value: unknown, readBy: number | undefined): void {
    if (value instanceof Promise) {
      value.then(
        (given) => this.read(holder, alias, given, readBy),
        () => {},
      )
      return
    }
    let left = MOST_PARTS
    const say = (all: Map<string, SaidBy>, text: string) => {
      if (text === '') return
      const known = all.get(text) ?? new SaidBy()
      all.set(text, known)
      known.add(text, holder, alias, readBy)
    }
    const markup = (html: string) => {
      say(this.#markup, html)
      this.#lengths.add(html.length)
    }
    const holds = (items: readonly BlockItem[]) => {
      for (const item of items) {
        this.#places.set(keyOf(item.contentKey), {
          type: item.content.contentType.alias,
          holder,
          alias,
        })
        if (item.settingsKey) this.#settings.set(keyOf(item.settingsKey), item.contentKey)
        for (const area of (item as Partial<BlockGridItem>).areas ?? []) holds(area.items)
      }
    }
    const visit = (one: unknown): void => {
      if (one === null || one === undefined || --left < 0) return
      if (typeof one === 'string') {
        say(this.#texts, one.trim())
        if (one.trimStart().startsWith('<')) markup(one)
        else if (PICTURE.test(pictureAt(one))) say(this.#pictures, pictureAt(one))
      } else if (typeof one === 'number') say(this.#texts, String(one))
      else if (Array.isArray(one)) {
        if (
          one.length > 0 &&
          one.every((item) => item && typeof item === 'object' && isBlock(item))
        )
          holds(one)
        else for (const item of one) visit(item)
      } else if (one instanceof RichTextValue) {
        markup(one.markup)
        holds(one.blocks)
      } else if (one instanceof MediaWithCrops) say(this.#pictures, pictureAt(one.media.url))
      else if (one instanceof PublishedMedia || one instanceof ImageCropperValue)
        say(this.#pictures, pictureAt(one.url))
      else if (typeof one === 'object') {
        if (isBlock(one)) holds([one])
        else if (isLink(one)) say(this.#texts, one.name.trim())
      }
    }
    visit(value)
  }

  /** The number of the mark a piece of text gets; undefined for one no field said. */
  text(text: string, at: DrawnRound): number | undefined {
    if (this.#texts.size === 0) return undefined
    return this.#mark(this.#texts.get(text.trim()), at)
  }

  html(html: string, at: DrawnRound): number | undefined {
    return this.#lengths.has(html.length) ? this.#mark(this.#markup.get(html), at) : undefined
  }

  /** An element's, by its picture: an image's address, or one its style draws. */
  picture(props: Readonly<Record<string, unknown>>, at: DrawnRound): number | undefined {
    if (this.#pictures.size === 0) return undefined
    const { src, srcSet, srcset, style } = props
    const sets = srcSet ?? srcset
    const css =
      typeof style === 'string'
        ? style
        : style && typeof style === 'object'
          ? Object.values(style).join(' ')
          : ''
    const addresses = [
      ...(typeof src === 'string' ? [src] : []),
      ...(typeof sets === 'string'
        ? sets.split(/,\s+/).map((one) => one.trim().split(/\s/)[0])
        : []),
      ...(css.includes('url(')
        ? [...css.matchAll(URL_IN_CSS)].map(([, a, b, c]) => a ?? b ?? c)
        : []),
    ]
    for (const address of addresses) {
      const said = address && this.#pictures.get(pictureAt(address))
      if (said) return this.#mark(said, at)
    }
    return undefined
  }

  /** The number of the mark a whole block gets. */
  block(key: string): number {
    return this.#markOf({ holder: { kind: 'block', key } })
  }

  /** Everything said, each with its field's mark, for a page something else drew (story 827). */
  everySaid(): SaidField[] {
    const of = (all: ReadonlyMap<string, SaidBy>, as: 'text' | 'picture' | 'markup') =>
      [...all].flatMap(([words, by]) =>
        by.all.map(
          (said): SaidField => ({ as, words, alias: said.alias, mark: this.#markOf(said) }),
        ),
      )
    return [
      ...of(this.#texts, 'text'),
      ...of(this.#markup, 'markup'),
      ...of(this.#pictures, 'picture'),
    ]
  }

  /** The number of a mark for a field by its name, or for all of what holds it. */
  named(holder: FieldHolder, alias?: string): number {
    return this.#markOf({ holder, ...(alias === undefined ? {} : { alias }) })
  }

  /** The head says this: the page's field it came from, or begins with, as a title has the site's name after it. */
  headed(said: string, at: DrawnRound): void {
    const text = said.replace(/\s+/g, ' ').trim()
    if (text === '' || this.#head.has(text)) return
    const from =
      this.#texts.get(text) ??
      this.#pictureIn(text) ??
      [...this.#texts]
        .filter(([one]) => one.length > 3 && text.startsWith(`${one} `))
        .sort(([a], [b]) => b.length - a.length)[0]?.[1]
    const own = from?.all.filter(({ holder }) => holder.kind !== 'block') ?? []
    const found = nearest(own, (id) => own.filter(({ readBy }) => readBy.has(id)), at)
    if (found) this.#head.set(text, this.#targetOf(found))
  }

  #pictureIn(address: string): SaidBy | undefined {
    const at = pictureAt(address)
    return this.#pictures.get(at) ?? this.#pictures.get(at.replace(/^https?:\/\/[^/]+/i, ''))
  }

  /**
   * Of the fields that said something, the one it came from: that of the innermost block round it,
   * else what the nearest drawing round it read. More than one there leaves it to the block.
   */
  #mark(said: SaidBy | undefined, at: DrawnRound): number | undefined {
    if (!said) return undefined
    const found = this.#from(said, at)
    return found && this.#markOf(found)
  }

  #from(said: SaidBy, at: DrawnRound): Said | undefined {
    if (said.all.length === 1) return said.all[0]
    for (const { block } of at()) {
      const own = block ? said.inBlock(block.contentKey) : []
      if (own.length > 0) return own.length === 1 ? own[0] : undefined
    }
    return nearest(said.all, said.by, at)
  }

  #markOf(what: Marked): number {
    this.#marks.push(this.#targetOf(what))
    return this.#marks.length
  }

  #targetOf({ holder, alias, text }: Marked): number {
    const id = `${holderId(holder)}|${alias ?? ''}`
    const known = this.#targets.get(id)
    if (known !== undefined) return known
    const blocks: ReportFieldTarget['blocks'] = []
    let top: FieldHolder | undefined = holder
    while (top?.kind === 'block') {
      const place: Place | undefined = this.#places.get(keyOf(top.key))
      if (!place || blocks.length > 50) break
      blocks.unshift({ alias: place.alias, key: top.key, type: place.type })
      top = place.holder
    }
    this.#all.push({
      // A block whose holder nobody read is not one the page can be opened at.
      kind: top?.kind === 'element' ? 'element' : 'page',
      key: top && top.kind !== 'block' ? top.key : null,
      type: top?.type ?? null,
      culture: top?.culture ?? null,
      blocks,
      ...(alias === undefined ? {} : { alias }),
      ...(alias === undefined || text === undefined || blocks.length > 0 ? {} : { said: text }),
      ...(holder.settings ? { settings: holder.type ?? null } : {}),
    })
    this.#targets.set(id, this.#all.length - 1)
    return this.#all.length - 1
  }
}
