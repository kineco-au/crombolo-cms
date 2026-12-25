/**
 * What a developer render read (story 801), beside what drew it: the page's own properties and
 * how each was asked for, the site's settings, and dictionary items. Whoever resolves a value says
 * where it came from. docs/rendering.md, "What drew a page".
 */
import { COMMERCE_COLLECTION_EDITOR, COMMERCE_PRODUCTS_EDITOR } from '@crombolo/core'
import type { PublishedContent, PublishedProperty, RequestMember, ValueOptions } from './model.ts'

/** Where a value came from, as the code that resolved it says. */
export type ValueSource =
  | { from: 'own' | 'language'; property: PublishedProperty }
  | { from: 'ancestor'; property: PublishedProperty; page: PublishedContent }
  | { from: 'default' | 'nothing' }

export type SaysSource = (source: ValueSource) => void

/** A word read, in the language it was wanted in and the one its text is in. */
export interface ReadWord {
  key: string
  wanted: string | null
  culture: string | null
  text: string | null
}

export interface DrawnPage {
  settings: PublishedContent | null
  member: RequestMember | undefined
  language: string | null
}

export class DrawnReads {
  #model: PublishedContent | undefined
  drawn: DrawnPage | undefined
  /** How each property of the page was asked for: the first time that gave something, else the first. */
  readonly asked = new Map<string, { options: ValueOptions; from: ValueSource['from'] }>()
  readonly settings = new Set<string>()
  readonly words = new Map<string, ReadWord>()

  /** The page about to be drawn, whose reads are kept, with what its templates are given. */
  draws(model: PublishedContent, drawn: DrawnPage): void {
    this.#model = model
    this.drawn = drawn
  }

  /** A property was asked for of the page or the site's settings; any other content is not kept. */
  read(content: PublishedContent, alias: string): void {
    if (this.drawn && content === this.drawn.settings) this.settings.add(alias)
  }

  /** As `read`, answering what is told where the value came from, where that is kept. */
  value(content: PublishedContent, alias: string, options: ValueOptions): SaysSource | undefined {
    this.read(content, alias)
    if (content !== this.#model) return undefined
    return ({ from }) => {
      const before = this.asked.get(alias)
      if (!before || (before.from === 'nothing' && from !== 'nothing'))
        this.asked.set(alias, { options, from })
    }
  }

  word(key: string, wanted: string | null, culture: string | null, text: string | null): void {
    const known = `${wanted ?? ''}|${key}`.toLowerCase()
    if (!this.words.has(known)) this.words.set(known, { key, wanted, culture, text })
  }
}

/** Set by `PublishedContent`, whose resolving is its own. */
export const resolving: {
  /** A property as `value()` reads it, with where it came from; what the shop has, by reference. */
  value?: (
    content: PublishedContent,
    alias: string,
    options: ValueOptions,
  ) => { value: unknown; source: ValueSource }
} = {}

/** Whether reading a value asks the shop, which a report does not: it gives what is picked. */
export const heldByShop = ({ editorAlias }: PublishedProperty): boolean =>
  editorAlias === COMMERCE_PRODUCTS_EDITOR || editorAlias === COMMERCE_COLLECTION_EDITOR
