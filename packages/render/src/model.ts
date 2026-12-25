/**
 * The model a template sees.
 *
 * Deliberately close to Umbraco's `IPublishedContent`: small, with no `parent` or
 * `children` properties — navigation is a separate service, which is what keeps
 * the published cache cheap. `value()` carries the ergonomics: culture is
 * ambient, so `model.value('title')` returns the current request's culture.
 */

import { type FieldError, isFileTreeAlias, type Product, type TemporaryOrder } from '@crombolo/core'
import type { PropertiesFor } from './definitions.ts'
import { heldByShop, resolving, type SaysSource, type ValueSource } from './developer-reads.ts'
import { currentFields, currentReads } from './developer-render.ts'
import type { RawHtml } from './html.ts'
import type { MediaWithCrops } from './media.ts'
import type { MenuItem } from './menus.ts'
import type { SeoSiteDefaults } from './seo.ts'
import { NAVI_HIDE_ALIAS } from './url-segment.ts'
import {
  convertValue,
  convertValueNow,
  htmlOf,
  picksOf,
  type ReferencesOf,
  referencesOf,
  textOf,
  type ValueContext,
} from './values.ts'

export type FallbackStrategy = 'none' | 'defaultValue' | 'language' | 'ancestors'

export interface ValueOptions {
  culture?: string | null
  segment?: string | null
  fallback?: FallbackStrategy
  default?: unknown
}

/** The property aliases a page's type names; any string for an untyped page. */
export type AliasOf<Type> = keyof PropertiesFor<Type> & string

/** A property's type from the page's type; `unknown` for an untyped page. */
export type ValueOf<Type, Alias extends keyof PropertiesFor<Type>> = 0 extends 1 & Type
  ? unknown
  : PropertiesFor<Type>[Alias]

export interface PublishedProperty {
  alias: string
  editorAlias: string
  culture: string | null
  segment: string | null
  value: unknown
  /** The data type's configuration, for converters that depend on it. */
  config?: Record<string, unknown>
}

/** How a value found is given: as `value()`, as `text()`, or for a report, which asks no shop. */
type Reading = 'value' | 'now' | 'report'

export interface PublishedContentInit {
  key: string
  id: number
  name: string
  contentTypeAlias: string
  urlSegment: string
  url: string
  level: number
  path: string
  sortOrder: number
  createDate: Date
  updateDate: Date
  cultures: string[]
  properties: PublishedProperty[]
  /** The culture in scope for this request; null for an invariant site. */
  variationCulture: string | null
  /** Fallback chain for `language` fallback, nearest first. */
  languageFallback?: string[]
}

/**
 * A published page. `Properties` is the page's type: its definition
 * (`typeof blogPost`, story 499) or an interface of its properties;
 * given one, `value()` and its siblings accept only that type's aliases and
 * `value()` returns the property's type. Without one, any alias is accepted and
 * `value()` returns `unknown`.
 *
 * The default is `any` rather than an index type so that a typed page fits
 * wherever a plain `PublishedContent` is accepted: `nav.children(model)`, a
 * component's own props.
 */
// biome-ignore lint/suspicious/noExplicitAny: the default that lets every typed page in; see above.
export class PublishedContent<Properties = any> {
  readonly key: string
  readonly id: number
  readonly name: string
  readonly contentType: { alias: string }
  readonly urlSegment: string
  readonly url: string
  readonly level: number
  readonly path: string
  readonly sortOrder: number
  readonly createDate: Date
  readonly updateDate: Date
  readonly cultures: string[]
  readonly properties: PublishedProperty[]
  #culture: string | null
  #fallbackChain: string[]
  #ancestors: PublishedContent[] = []
  #context: ValueContext<PublishedContent> | undefined

  constructor(init: PublishedContentInit) {
    this.key = init.key
    this.id = init.id
    this.name = init.name
    this.contentType = { alias: init.contentTypeAlias }
    this.urlSegment = init.urlSegment
    this.url = init.url
    this.level = init.level
    this.path = init.path
    this.sortOrder = init.sortOrder
    this.createDate = init.createDate
    this.updateDate = init.updateDate
    this.cultures = init.cultures
    this.properties = init.properties
    this.#culture = init.variationCulture
    this.#fallbackChain = init.languageFallback ?? []
  }

  /** False when the page is marked `umbracoNaviHide`, so menus leave it out; never a File or Folder. */
  get isVisible(): boolean {
    if (isFileTreeAlias(this.contentType.alias)) return false
    const hidden = this.#read(NAVI_HIDE_ALIAS, {})
    return !(hidden === true || hidden === 1 || hidden === '1' || hidden === 'true')
  }

  /** A dictionary item's words in the page's culture; undefined when no item has the name. */
  word(name: string): string | undefined {
    return this.#context?.word?.(name)
  }

  /** The culture in scope: the request's for content that varies by culture, else null. */
  get culture(): string | null {
    return this.#culture
  }

  /** How pickers, links and blocks resolve what they point at; the cache supplies it. */
  withValueContext(context: ValueContext<PublishedContent> | undefined): this {
    // Its own update date, for what its values say about when they changed.
    this.#context = context && { ...context, updated: this.updateDate }
    return this
  }

  #convert = (property: PublishedProperty): unknown =>
    convertValue(
      property.editorAlias,
      property.value,
      this.#context as ValueContext,
      property.config,
    )

  #convertNow = (property: PublishedProperty): unknown =>
    convertValueNow(
      property.editorAlias,
      property.value,
      this.#context as ValueContext,
      property.config,
    )

  #as(reading: Reading, property: PublishedProperty): unknown {
    if (reading === 'now') return this.#convertNow(property)
    return reading === 'report' && heldByShop(property)
      ? referencesOf(property)
      : this.#convert(property)
  }

  static {
    resolving.value = (content, alias, options) => {
      let source: ValueSource = { from: 'nothing' }
      const value = content.#resolve(alias, options, 'report', (said) => {
        source = said
      })
      return { value, source }
    }
  }

  /**
   * A Media Picker's picks as a list, whether the picker allows one or many.
   * Media is looked up as it is read (story 197): `await model.media('hero')`.
   */
  async media(alias: AliasOf<Properties>, options: ValueOptions = {}): Promise<MediaWithCrops[]> {
    return picksOf(await this.#read(alias, options))
  }

  /** Ancestors, nearest first; used by the `ancestors` fallback strategy. */
  withAncestors(ancestors: PublishedContent[]): this {
    this.#ancestors = ancestors
    return this
  }

  /**
   * A product or collection picker's references as stored, without asking the shop
   * (story 567); `value()` reads the products they name.
   */
  references<Alias extends AliasOf<Properties>>(
    alias: Alias,
    options: ValueOptions = {},
  ): ReferencesOf<ValueOf<Properties, Alias>> {
    currentReads()?.read(this, alias)
    return referencesOf(this.#find(alias, options)) as ReferencesOf<ValueOf<Properties, Alias>>
  }

  getProperty(alias: AliasOf<Properties>): PublishedProperty | undefined {
    currentReads()?.read(this, alias)
    return this.properties.find((property) => property.alias === alias)
  }

  hasValue(alias: AliasOf<Properties>, options: ValueOptions = {}): boolean {
    currentReads()?.read(this, alias)
    const found = this.#find(alias, options)
    return found !== undefined && found.value !== null && found.value !== ''
  }

  /**
   * Resolves a property value: exact match first, then the fallback strategy,
   * then the raw value regardless of culture — the same order Umbraco uses.
   */
  value<Alias extends AliasOf<Properties>>(
    alias: Alias,
    options: ValueOptions = {},
  ): ValueOf<Properties, Alias> {
    return this.#read(alias, options) as ValueOf<Properties, Alias>
  }

  #read(alias: string, options: ValueOptions, now = false): unknown {
    const reading = now ? 'now' : 'value'
    const read = currentFields()
    if (!read) return this.#resolve(alias, options, reading)
    const said = currentReads()?.value(this, alias, options)
    let page: PublishedContent = this
    const value = this.#resolve(alias, options, reading, (source) => {
      if (source.from === 'ancestor') page = source.page
      said?.(source)
    })
    read.fields.read(
      { kind: 'page', key: page.key, type: page.contentType.alias, culture: this.#culture },
      alias,
      value,
      read.by,
    )
    return value
  }

  #resolve(alias: string, options: ValueOptions, reading: Reading, said?: SaysSource): unknown {
    const exact = this.#find(alias, options)
    if (exact && exact.value !== null && exact.value !== '') {
      said?.({ from: 'own', property: exact })
      return this.#as(reading, exact)
    }

    switch (options.fallback) {
      case 'defaultValue':
        said?.({ from: options.default === undefined ? 'nothing' : 'default' })
        return options.default ?? null
      case 'language': {
        for (const culture of this.#fallbackChain) {
          const found = this.#find(alias, { ...options, culture })
          if (found && found.value !== null && found.value !== '') {
            said?.({ from: 'language', property: found })
            return this.#as(reading, found)
          }
        }
        break
      }
      case 'ancestors': {
        for (const ancestor of this.#ancestors) {
          let source: ValueSource | undefined
          const found = ancestor.#resolve(
            alias,
            { ...options, fallback: 'none' },
            reading,
            said &&
              ((its) => {
                source = its
              }),
          )
          if (found !== null && found !== undefined && found !== '') {
            if (source)
              said?.(
                source.from === 'own' ? { ...source, from: 'ancestor', page: ancestor } : source,
              )
            return found
          }
        }
        break
      }
      default:
        break
    }

    if (options.default !== undefined) {
      said?.({ from: 'default' })
      return options.default
    }
    said?.({ from: 'nothing' })
    return exact?.value ?? null
  }

  /**
   * `value()` coerced to a string, for direct use in markup. It never waits: a
   * rich text's links to media, which have to be looked up, are `#` here, so
   * rich text is written with `html()`.
   */
  text(alias: AliasOf<Properties>, options: ValueOptions = {}): string {
    return textOf(this.#read(alias, options, true))
  }

  /**
   * A rich-text value, marked so the renderer does not escape it. A promise when
   * it links to media, which JSX renders as it is: `{model.html('body')}`.
   */
  html(alias: AliasOf<Properties>, options: ValueOptions = {}): RawHtml | Promise<RawHtml> {
    return htmlOf(this.#read(alias, options))
  }

  #find(alias: string, options: ValueOptions): PublishedProperty | undefined {
    const culture = options.culture === undefined ? this.#culture : options.culture
    const segment = options.segment ?? null
    const matches = this.properties.filter((property) => property.alias === alias)
    return (
      matches.find(
        (property) =>
          (property.culture ?? null) === (culture ?? null) &&
          (property.segment ?? null) === segment,
      ) ??
      // An invariant value satisfies a culture-scoped read.
      matches.find((property) => property.culture === null && property.segment === null)
    )
  }
}

/**
 * The member signed in on this request. `roles` are member group **names**, the
 * same currency public-access rules deal in, so a template can ask
 * `member?.roles.includes('Subscribers')`.
 */
export interface RequestMember {
  key: string
  name: string
  username: string
  email: string
  roles: string[]
  /** What their member type lets them see of themselves (story 207). */
  properties?: Readonly<Record<string, unknown>>
}

/** The query string, as Next.js hands it to a page: repeated names become arrays. */
export type SearchParams = Record<string, string | string[] | undefined>

/**
 * What a status page is told about the outcome it is answering (story 206):
 * the status, the words the code gave, any field errors, and for a server
 * error its reference, with the details only where they may be shown.
 */
export interface PageOutcome {
  status: number
  /** The helper's name, `notFound`; `serverError` for a 500. */
  name: string
  message?: string
  errors: readonly FieldError[]
  /** A 500's reference, which the log line carries too. */
  reference?: string
  /**
   * A 500's message, source and stack, when `errors.showDetails` allows; for a
   * template error also the code around the line and the component stack.
   */
  details?: {
    message: string
    location?: string
    stack?: string
    code?: { line: number; lines: ReadonlyArray<{ number: number; text: string }> }
    components?: readonly string[]
  }
}

/**
 * What a template receives. Name the page's type to have its properties
 * checked: `PageProps<typeof homePage>`, or an interface of properties.
 */
// biome-ignore lint/suspicious/noExplicitAny: an untyped page, as `PublishedContent` defaults to.
export type PageProps<Type = any> = PagePropsOf<PropertiesFor<Type>>

/** `PageProps`, by the page's properties. */
// biome-ignore lint/suspicious/noExplicitAny: as `PageProps`.
export interface PagePropsOf<Properties = any> {
  model: PublishedContent<Properties>
  /** Navigation, kept out of the model exactly as Umbraco does. */
  nav: Navigation
  culture: string | null
  /** A dictionary item in the request's culture, then its fallback languages; '' when missing. */
  dictionary: (key: string) => string
  /**
   * A menu's items by the menu's alias, in the request's culture: `menu('header')`.
   * Read before the page renders, media included, so it stays synchronous.
   * Empty when there is no such menu (story 141; docs/rendering.md, "Menus").
   */
  menu: (alias: string) => MenuItem[]
  /**
   * The site's settings page: its root's child of a settings type, or `null`
   * when the site has none (story 058; docs/rendering.md, "Site settings").
   */
  // biome-ignore lint/suspicious/noExplicitAny: typed by the site's own settings type.
  settings: PublishedContent<any> | null
  /** The signed-in member, or undefined for an anonymous visitor. */
  member: RequestMember | undefined
  /** The address requested, and the scheme and host it came in on. */
  request: { origin: string; url: string }
  /**
   * The query string, as a promise as in Next.js 15. Awaiting it makes the page
   * personal; empty on a page that exports `dynamic = 'force-static'`.
   */
  searchParams: Promise<SearchParams>
  /** On a status page, what it is answering; undefined on any other page. */
  outcome?: PageOutcome
  /**
   * The product a Product catalogue's product template draws (story 570); the model is
   * the catalogue. Undefined on any other page.
   */
  product?: Product
  /**
   * The order a checkout off the live site made, or refused, for the order's template (story
   * 738); the model is the Cart page, or the home page. Undefined on any other page.
   */
  order?: TemporaryOrder
  urls: {
    /** A page's address with scheme and host; undefined for one with no address here. */
    absolute(content: PublishedContent): string | undefined
    /** A page's address in each language it is published in. */
    alternates(content: PublishedContent): Array<{
      culture: string | null
      url: string
      isDefault: boolean
    }>
  }
  /** Site-wide search and sharing values, for `<SeoHead>`. */
  seo: SeoSiteDefaults
  /**
   * Aborts when the render runs out of time or the visitor disconnects. Pass it
   * to anything an async component waits on: `fetch(url, { signal })`.
   */
  signal: AbortSignal
}

export interface NavigationOptions {
  /** Leave out pages marked `umbracoNaviHide`. */
  visibleOnly?: boolean
}

export interface Navigation {
  parent(content: PublishedContent): PublishedContent | undefined
  children(content: PublishedContent, options?: NavigationOptions): PublishedContent[]
  ancestors(content: PublishedContent): PublishedContent[]
  root(options?: NavigationOptions): PublishedContent[]
  /**
   * Published content by key, in the request's culture.
   *
   * The only lookup that does not start from the page being rendered, which is
   * what a query rooted at a document somebody picked needs — the template
   * query builder writes `nav.byKey('…')` for exactly that.
   */
  byKey(key: string): PublishedContent | undefined
  /** Whether the page is a site's settings, which has no address (story 058). */
  isSettings?(content: PublishedContent): boolean
}
