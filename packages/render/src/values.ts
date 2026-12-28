/**
 * What templates get for structured property values: Umbraco's published value
 * converters. A picker yields the content it points at, a link picker yields
 * links with their URLs resolved, and block editors yield element models with
 * the same `value()` API as a page.
 */
import {
  type Block,
  type BlockData,
  blockShownIn,
  blockValueOf,
  COMMERCE_COLLECTION_EDITOR,
  COMMERCE_PRODUCTS_EDITOR,
  type CollectionReference,
  type CollectionWithProducts,
  editorAlias18,
  everyBlock,
  isBlockValue,
  keyFromReference,
  MARKDOWN_EDITOR_ALIAS,
  MEDIA_PICKER_EDITORS,
  markdownToHtml,
  type PickedForm,
  type Product,
  type ProductReference,
  readBlocks,
  readCollectionReference,
  readProductReferences,
  resolveDictionaryWords,
  resolveDictionaryWordsInMarkup,
  SINGLE_BLOCK_EDITOR_ALIAS,
  SINGLE_MEDIA_PICKER_EDITOR_ALIAS,
  withAreasSettled,
} from '@crombolo/core'
import type { PropertiesFor } from './definitions.ts'
import { currentFields } from './developer-render.ts'
import { RawHtml } from './html.ts'
import { ImageCropperValue, MediaWithCrops, PublishedMedia } from './media.ts'
import type { PublishedProperty } from './model.ts'

/** What conversion needs from the published cache. */
export interface ValueContext<Content = unknown, Media = unknown> {
  /**
   * The culture being read (story 456): a block whose element varies by culture
   * shows its values in it, and a block not exposed in it is left out. Absent, all.
   */
  culture?: string | null
  content(key: string): Content | undefined
  /**
   * The form a `formPicker` holds the key or alias of. Absent until the renderer is
   * given one, which is what makes one resolve.
   */
  form?(key: string): PickedForm | undefined
  /**
   * A media item by key, looked up in the media cache (story 197); absent where
   * nothing resolves media. Lookups made together go to the database as one. It is as
   * the culture being read shows it, and undefined where it is left out of that culture.
   */
  media?(key: string): Promise<Media | undefined>
  /** Whether a media item there is none of in this culture is one of another (story 581). */
  mediaLeftOut?(key: string): Promise<boolean>
  /**
   * What `{#name}` in a text reads as in this culture (story 297): a dictionary
   * item's words, or undefined when no item has the name. Absent, a text is as written.
   */
  word?(name: string): string | undefined
  /** A published library element by key; absent until the cache knows them. */
  element?(key: string): PublishedElement | undefined
  /** A content type's alias by key, which is all a block records of its element type. */
  contentTypeAlias?(key: string): string | undefined
  /**
   * The shop (story 567): a product picker's references read as the products they
   * name, a collection picker's as the collection. Absent, there are none.
   */
  commerce?: CommerceLookup
  /** When the item whose values these are last changed: an Image Cropper's cache buster. */
  updated?: Date
  /** A content URL, for links. */
  urlOf(content: Content): string
  mediaUrlOf?(media: Media): string
}

/**
 * A commerce property's stored references, by what its value reads as (story 567):
 * a product picker's `ProductReference[]`, a collection picker's `CollectionReference | null`.
 */
export type ReferencesOf<Value> = 0 extends 1 & Value
  ? ProductReference[] | CollectionReference | null
  : [NonNullable<Awaited<Value>>] extends [Product[]]
    ? ProductReference[]
    : [NonNullable<Awaited<Value>>] extends [CollectionWithProducts]
      ? CollectionReference | null
      : never

/** A commerce property's references as stored, read without asking the shop; null for any other. */
export function referencesOf(
  property: { editorAlias: string; value: unknown } | undefined,
): ProductReference[] | CollectionReference | null {
  if (property?.editorAlias === COMMERCE_PRODUCTS_EDITOR)
    return readProductReferences(property.value)
  if (property?.editorAlias === COMMERCE_COLLECTION_EDITOR)
    return readCollectionReference(property.value)
  return null
}

/** What a value reads from the shop: the products and collections its references name. */
export interface CommerceLookup {
  products(refs: readonly ProductReference[]): Promise<Product[]>
  collection(ref: CollectionReference): Promise<CollectionWithProducts | null>
}

export interface Link {
  name: string
  url: string
  target: string | null
  type: 'document' | 'media' | 'external'
  /** The linked item's key; null for an external link. */
  key: string | null
}

export interface BlockItem {
  contentKey: string
  /** The name it was given on the page, unique within its property (story 253). */
  alias: string | null
  content: PublishedElement
  settingsKey: string | null
  settings: PublishedElement | null
}

export interface BlockGridArea {
  key: string
  /** The area's alias from the data type, when its block type still declares it. */
  alias: string | null
  columnSpan: number | null
  rowSpan: number | null
  items: BlockGridItem[]
}

export interface BlockGridItem extends BlockItem {
  columnSpan: number | null
  rowSpan: number | null
  /** The columns this block's areas lay out in; the grid's own when its block type says none. */
  areaGridColumns: number | null
  areas: BlockGridArea[]
}

/** A block list's items, with the one given an alias picked out by it. */
export type BlockListValue<T extends BlockItem = BlockItem> = T[] & {
  byAlias(alias: string): T | undefined
}

/** A Block Grid's items, carrying the grid's column count for its markup. */
export type BlockGridValue = BlockListValue<BlockGridItem> & { gridColumns: number }

/** Items with `byAlias`, which finds an alias in any case. */
function withAliases<T extends BlockItem>(items: T[]): BlockListValue<T> {
  return Object.assign(items, {
    byAlias: (alias: string) =>
      items.find((item) => item.alias?.toLowerCase() === alias.toLowerCase()),
  })
}

const references = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap((v) => (typeof v === 'string' ? [v] : []))
  if (typeof value === 'string')
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  return []
}

/**
 * One block's content or settings, or an element from the Library: properties,
 * but no URL or place in the tree. A Library element has a name; a block has none.
 */
export class PublishedElement {
  readonly key: string
  readonly name: string | null
  readonly contentType: { key: string; alias: string | null }
  readonly properties: PublishedProperty[]
  #context: ValueContext | undefined

  constructor(
    init: {
      key: string
      contentTypeKey: string
      contentTypeAlias?: string | null
      name?: string | null
      properties: PublishedProperty[]
    },
    context?: ValueContext,
  ) {
    this.key = init.key
    this.name = init.name ?? null
    this.contentType = { key: init.contentTypeKey, alias: init.contentTypeAlias ?? null }
    this.properties = init.properties
    this.#context = context
  }

  /** A media picker's, multi-node tree picker's or multi URL picker's value is a promise. */
  value(alias: string): unknown {
    const property = this.properties.find((p) => p.alias === alias)
    if (!property) return null
    return this.#read(
      alias,
      convertValue(property.editorAlias, property.value, this.#context, property.config),
    )
  }

  /** A value as it is given, noted in a developer render as this field's (story 582). */
  #read<T>(alias: string, value: T): T {
    const read = currentFields()
    const holder = read?.fields.holderOf(this)
    if (read && holder) read.fields.read(holder, alias, value, read.by)
    return value
  }

  /** A product or collection picker's references as stored, without asking the shop (story 567). */
  references(alias: string): ProductReference[] | CollectionReference | null {
    return referencesOf(this.properties.find((p) => p.alias === alias))
  }

  /** A media picker's picks as a list, whether the picker allows one or many. */
  async media(alias: string): Promise<MediaWithCrops[]> {
    return picksOf(await this.value(alias))
  }

  /** `value()` as a string, read now: a rich text's media links that need looking up are `#`. */
  text(alias: string): string {
    const property = this.properties.find((p) => p.alias === alias)
    if (!property) return ''
    return textOf(
      this.#read(alias, convertValueNow(property.editorAlias, property.value, this.#context)),
    )
  }

  /** A rich-text value, marked so the renderer does not escape it; a promise when it links to media. */
  html(alias: string): RawHtml | Promise<RawHtml> {
    return htmlOf(this.value(alias))
  }
}

/** Whether a value is still being read. */
export const isPending = (value: unknown): value is Promise<unknown> =>
  value instanceof Promise ||
  (typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function')

/** A value as text; a pending one, which `text()` cannot wait for, is empty. */
export const textOf = (value: unknown): string =>
  value === null || value === undefined || isPending(value) ? '' : String(value)

/** A value as markup, waiting for it first when it is still being read. */
export function htmlOf(value: unknown): RawHtml | Promise<RawHtml> {
  if (!isPending(value)) return new RawHtml(textOf(value))
  return Promise.resolve(value).then((resolved) => new RawHtml(textOf(resolved)))
}

/**
 * Rich text with blocks, as the back office stores it (`{ markup, blocks }`):
 * the markup with its links resolved, the markup as stored, and the blocks it
 * places. Printed, it is its markup.
 */
export class RichTextValue {
  constructor(
    readonly markup: string,
    /** As stored: links still `{localLink:…}`, blocks still placeholders (story 216). */
    readonly source: string,
    readonly blocks: readonly BlockItem[],
  ) {}

  toString(): string {
    return this.markup
  }
}

/** The markup a stored rich-text value holds, whichever shape it was saved in. */
export function richTextSource(value: unknown): string {
  if (typeof value === 'string') return value
  const markup = (value as { markup?: unknown } | null | undefined)?.markup
  return typeof markup === 'string' ? markup : ''
}

/** A media picker's value as a list of picks. */
export function picksOf(value: unknown): MediaWithCrops[] {
  if (Array.isArray(value))
    return value.filter((v): v is MediaWithCrops => v instanceof MediaWithCrops)
  return value instanceof MediaWithCrops ? [value] : []
}

/** An element whose `value()` knows its properties, from its definition or an interface of them. */
export interface TypedElement<Type> extends PublishedElement {
  value<Alias extends keyof PropertiesFor<Type> & string>(alias: Alias): PropertiesFor<Type>[Alias]
  references<Alias extends keyof PropertiesFor<Type> & string>(
    alias: Alias,
  ): ReferencesOf<PropertiesFor<Type>[Alias]>
}

const sameCulture = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

/**
 * A block's values in the culture being read (story 456): for each alias its value
 * there, else its invariant one, as Umbraco 13+ reads a block that varies by culture.
 */
function valuesIn(values: NonNullable<BlockData['values']>, culture: string | null | undefined) {
  if (culture === undefined || culture === null || !values.some((v) => v.culture)) return values
  const out: typeof values = []
  for (const alias of new Set(values.map((v) => v.alias))) {
    const own = values.filter((v) => v.alias === alias && (v.segment ?? null) === null)
    const chosen =
      own.find((v) => v.culture && sameCulture(v.culture, culture)) ?? own.find((v) => !v.culture)
    if (chosen) out.push(chosen)
  }
  return out
}

const safeParse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function elementFrom(data: BlockData | undefined, context?: ValueContext): PublishedElement | null {
  if (!data) return null
  return new PublishedElement(
    {
      key: data.key,
      contentTypeKey: data.contentTypeKey,
      contentTypeAlias: context?.contentTypeAlias?.(data.contentTypeKey) ?? null,
      properties: valuesIn(data.values ?? [], context?.culture).map((v) => ({
        alias: v.alias,
        // Stored under 18.2's names, with no settings beside them (story 630).
        editorAlias: editorAlias18(v.editorAlias ?? ''),
        culture: v.culture ?? null,
        segment: v.segment ?? null,
        // A page's own values arrive published (`toPublishedValue`); a block's as stored.
        value: v.editorAlias === MARKDOWN_EDITOR_ALIAS ? markdownToHtml(v.value) : v.value,
      })),
    },
    context,
  )
}

interface GridBlockConfig {
  contentElementTypeKey?: string
  areaGridColumns?: unknown
  areas?: Array<{ key?: string; alias?: unknown; columnSpan?: unknown; rowSpan?: unknown }>
}

/** A block value's items under one editor's layout, read by `readBlocks` (story 345). */
function blockItems<T extends BlockItem>(
  value: unknown,
  layoutAlias: string,
  context: ValueContext | undefined,
  extend: (block: Block, item: BlockItem, build: (blocks: Block[]) => T[]) => T,
): T[] {
  const parsed = typeof value === 'string' ? safeParse(value) : value
  const held = isBlockValue(parsed) ? parsed : undefined
  const build = (blocks: Block[]): T[] =>
    blocks.flatMap((block) => {
      if (block.content && held && !blockShownIn(held, block.content, context?.culture)) return []
      const content = elementFrom(block.content, context)
      if (!content) return []
      const { layout } = block
      const item: BlockItem = {
        contentKey: content.key,
        alias: typeof layout.alias === 'string' && layout.alias ? layout.alias : null,
        content,
        settingsKey: layout.settingsKey ?? null,
        settings: elementFrom(block.settings, context),
      }
      return [extend(block, item, build)]
    })
  return build(readBlocks(value, layoutAlias))
}

/**
 * Schemes a link picked in the backoffice may use on the front end.
 *
 * A link's URL is typed by an editor and ends up in an `href`, where escaping
 * does nothing about the scheme: `javascript:` there runs for every visitor.
 * Relative and fragment URLs have no scheme and are left alone.
 */
const SAFE_LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:', 'ftp:'])

function safeExternalUrl(url: string): string {
  const trimmed = url.trim()
  if (trimmed === '') return ''
  // No scheme: a path, a fragment or a protocol-relative URL, none of which can
  // carry script. `new URL` needs a base to judge those, so they are let through
  // without one rather than guessed at.
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(trimmed)) return trimmed
  try {
    return SAFE_LINK_SCHEMES.has(new URL(trimmed).protocol) ? trimmed : ''
  } catch {
    return ''
  }
}

const LOCAL_LINK = /\/?(?:\{|%7B)localLink:(?:umb:\/\/[a-z-]+\/)?([0-9a-fA-F-]{32,36})(?:\}|%7D)/g

const IMAGE_TAG = /<img\b[^>]*>/gi
const IMAGE_UDI = /\sdata-udi\s*=\s*(["'])umb:\/\/media\/([0-9a-fA-F-]{32,36})\1/i
const IMAGE_SRC = /(\ssrc\s*=\s*)(["'])([^"']*)\2/i

const isInLanguage = (item: unknown) => item instanceof PublishedMedia && item.culture !== null

/** The media keys the markup's images name by `data-udi`. */
function imageKeys(markup: string): string[] {
  if (!markup.includes('data-udi')) return []
  const keys: string[] = []
  for (const tag of markup.match(IMAGE_TAG) ?? []) {
    const key = keyFromReference(IMAGE_UDI.exec(tag)?.[2])
    if (key) keys.push(key)
  }
  return keys
}

/**
 * Each image's `src` set to its media item's current address, its query kept,
 * as Umbraco's `HtmlImageSourceParser` does; one whose item is not found is left, and one
 * whose item has nothing to show in this language has none, never another language's.
 */
function replaceImages(markup: string, urlOf: (key: string) => string | undefined): string {
  return markup.replace(IMAGE_TAG, (tag) => {
    const key = keyFromReference(IMAGE_UDI.exec(tag)?.[2])
    const url = key ? urlOf(key) : undefined
    if (url === undefined) return tag
    return tag.replace(IMAGE_SRC, (_, before: string, quote: string, src: string) => {
      if (url === '') return `${before}${quote}${quote}`
      const query = src.split('?')[1]
      return `${before}${quote}${(query ? `${url}?${query}` : url).replaceAll(quote, quote === '"' ? '%22' : '%27')}${quote}`
    })
  })
}

/**
 * Rich text links to pages and media are stored as `/{localLink:<key>}`, so a
 * move or rename never breaks them; they become URLs when rendered. A link to
 * something unpublished or gone becomes `#`. Pages resolve at once; a link to
 * media is looked up in the media cache, so markup with one is a promise. An
 * image names its item by `data-udi`, and is shown from the item's current
 * file, so a replaced or moved file still shows (story 355).
 */
export function resolveLocalLinks(
  markup: string,
  context?: ValueContext,
): string | Promise<string> {
  const pageUrl = (key: string | undefined) => {
    if (!key || !context) return undefined
    const content = context.content(key)
    return content ? context.urlOf(content) : undefined
  }
  const media = new Set<string>()
  for (const match of markup.matchAll(LOCAL_LINK)) {
    const key = keyFromReference(match[1] as string)
    if (key && context?.media && pageUrl(key) === undefined) media.add(key)
  }
  const images = context?.media && context.mediaUrlOf ? imageKeys(markup) : []
  for (const key of images) media.add(key)
  if (media.size === 0) return replaceLinks(markup, (key) => pageUrl(key) ?? '#')
  return Promise.all(
    [...media].map(async (key) => [key, await context?.media?.(key)] as const),
  ).then(async (found) => {
    const urls = new Map(
      found.flatMap(([key, item]) =>
        item && context?.mediaUrlOf ? [[key, context.mediaUrlOf(item)] as const] : [],
      ),
    )
    const none = new Set<string>()
    for (const [key, item] of images.length > 0 ? found : [])
      if (item ? isInLanguage(item) && !urls.get(key) : await context?.mediaLeftOut?.(key))
        none.add(key)
    const linked = replaceLinks(
      markup,
      (key) => pageUrl(key) ?? (key ? urls.get(key) : undefined) ?? '#',
    )
    return images.length > 0
      ? replaceImages(linked, (key) => (none.has(key) ? '' : urls.get(key) || undefined))
      : linked
  })
}

function replaceLinks(markup: string, urlOf: (key: string | undefined) => string): string {
  return markup.replace(LOCAL_LINK, (_, reference: string) => urlOf(keyFromReference(reference)))
}

/**
 * A value as `text()` reads it, without waiting: rich text with its page links
 * resolved and any media link `#`, and nothing for a value only a lookup gives.
 */
export function convertValueNow(
  editorAlias: string,
  value: unknown,
  context?: ValueContext,
  config: Record<string, unknown> = {},
): unknown {
  if (value === null || value === undefined) return value
  if (editorAlias === 'Umbraco.RichText') {
    const { media: _, ...pagesOnly } = context ?? ({} as ValueContext)
    return resolveLocalLinks(
      wordsInMarkup(richTextSource(value), context),
      context ? (pagesOnly as ValueContext) : undefined,
    )
  }
  if (ASYNC_EDITORS.has(editorAlias)) return null
  return convertValue(editorAlias, value, context, config)
}

/** Rich text with each `{#name}` in it as the context reads it, escaped for markup. */
const wordsInMarkup = (markup: string, context: ValueContext | undefined): string =>
  context?.word ? resolveDictionaryWordsInMarkup(markup, context.word) : markup

/** The editors whose values are read asynchronously, because they can name media (story 197). */
export const ASYNC_EDITORS: ReadonlySet<string> = new Set([
  ...MEDIA_PICKER_EDITORS,
  'Umbraco.MultiNodeTreePicker',
  'Umbraco.MultiUrlPicker',
  'Umbraco.UrlPicker.Single',
  COMMERCE_PRODUCTS_EDITOR,
  COMMERCE_COLLECTION_EDITOR,
])

/**
 * Every product reference in a page's values and the blocks they hold, at any
 * depth (story 567): what the renderer asks the shop for in one call.
 */
export function productReferencesIn(
  properties: readonly { editorAlias?: string; value: unknown }[],
): ProductReference[] {
  const out: ProductReference[] = []
  const visit = (values: readonly { editorAlias?: string; value: unknown }[]) => {
    for (const { editorAlias = '', value } of values) {
      if (editorAlias === COMMERCE_PRODUCTS_EDITOR) out.push(...readProductReferences(value))
      const blocks = blockValueOf(editorAlias, value)
      if (blocks === undefined) continue
      for (const block of everyBlock(blocks))
        for (const data of [block.content, block.settings])
          visit((data?.values ?? []).map((v) => ({ editorAlias: v.editorAlias, value: v.value })))
    }
  }
  visit(properties)
  return out
}

/** A stored (editor-shaped) value as a template receives it. */
export function convertValue(
  editorAlias: string,
  value: unknown,
  context?: ValueContext,
  config: Record<string, unknown> = {},
): unknown {
  if (value === null || value === undefined) return value
  switch (editorAlias) {
    case 'Umbraco.MediaPicker3':
    case SINGLE_MEDIA_PICKER_EDITOR_ALIAS:
      return Promise.all(
        (Array.isArray(value) ? value : []).map(async (raw) => {
          const pick = raw as Record<string, unknown>
          const key = keyFromReference(pick.mediaKey)
          const media = key ? await context?.media?.(key) : undefined
          return media instanceof PublishedMedia ? new MediaWithCrops(media, pick) : undefined
        }),
      ).then((found) => {
        const picks = found.filter((pick): pick is MediaWithCrops => pick !== undefined)
        return editorAlias === SINGLE_MEDIA_PICKER_EDITOR_ALIAS ? (picks[0] ?? null) : picks
      })
    case 'Umbraco.TextBox':
    case 'Umbraco.TextArea':
      return typeof value === 'string' && context?.word
        ? resolveDictionaryWords(value, context.word)
        : value
    case 'Umbraco.RichText': {
      if (typeof value === 'string')
        return resolveLocalLinks(wordsInMarkup(value, context), context)
      const source = richTextSource(value)
      const blocks = blockItems<BlockItem>(
        (value as { blocks?: unknown }).blocks,
        'Umbraco.RichText',
        context,
        (_, item) => item,
      )
      const markup = resolveLocalLinks(wordsInMarkup(source, context), context)
      return typeof markup === 'string'
        ? new RichTextValue(markup, source, blocks)
        : markup.then((resolved) => new RichTextValue(resolved, source, blocks))
    }
    case 'Umbraco.ImageCropper':
      return typeof value === 'object' || typeof value === 'string'
        ? new ImageCropperValue(
            typeof value === 'string' ? { src: value } : (value as object),
            context?.updated,
          )
        : value
    // A form is a file, so there is nothing in the content cache to resolve against:
    // the lookup reads `components/forms/`.
    case 'Crombolo.FormPicker': {
      const key = typeof value === 'string' ? value.trim() : ''
      if (!key) return null
      return context?.form?.(key) ?? null
    }
    // Story 567: the products and collection the references name, in the page's market.
    case COMMERCE_PRODUCTS_EDITOR: {
      const refs = readProductReferences(value)
      return refs.length > 0 && context?.commerce
        ? context.commerce.products(refs)
        : Promise.resolve([])
    }
    case COMMERCE_COLLECTION_EDITOR: {
      const ref = readCollectionReference(value)
      return ref && context?.commerce ? context.commerce.collection(ref) : Promise.resolve(null)
    }
    case 'Umbraco.ContentPicker': {
      const key = keyFromReference(value)
      return (key && context?.content(key)) ?? null
    }
    case 'Umbraco.DocumentPicker.Multiple':
      return references(value).flatMap((reference) => {
        const key = keyFromReference(reference)
        const found = key ? context?.content(key) : undefined
        return found ? [found] : []
      })
    /**
     * The Library's own picker. Umbraco stores a bare `Guid[]` here rather than the
     * `umb://…` references a content picker stores, and always yields a collection
     * even where the configuration allows one pick — so a template writes `[0]` for
     * a single. An element the culture cannot see is simply absent from this
     * culture's view, which is the drop Umbraco's converter does explicitly.
     */
    case 'Umbraco.ElementPicker':
      return references(value).flatMap((reference) => {
        const key = keyFromReference(reference)
        const found = key ? context?.element?.(key) : undefined
        return found ? [found] : []
      })
    case 'Umbraco.MultiNodeTreePicker':
      return Promise.all(
        references(value).map(async (reference) => {
          const key = keyFromReference(reference)
          if (!key) return undefined
          return context?.content(key) ?? (await context?.media?.(key))
        }),
      ).then((found) => found.filter((item) => item !== undefined && item !== null))
    case 'Umbraco.MultiUrlPicker':
    case 'Umbraco.UrlPicker.Single':
      return Promise.all(
        (Array.isArray(value) ? value : []).map(async (raw): Promise<Link | undefined> => {
          const link = raw as Record<string, unknown>
          const key = keyFromReference(link.unique ?? link.udi)
          const type = link.type === 'media' ? 'media' : key ? 'document' : 'external'
          const queryString = typeof link.queryString === 'string' ? link.queryString : ''
          let url: string | undefined
          if (type === 'document' && key) {
            const content = context?.content(key)
            if (!content) return undefined
            url = context?.urlOf(content)
          } else if (type === 'media' && key) {
            const media = await context?.media?.(key)
            if (!media) return undefined
            url = context?.mediaUrlOf?.(media)
          } else url = safeExternalUrl(typeof link.url === 'string' ? link.url : '')
          return {
            name: typeof link.name === 'string' ? link.name : '',
            url: `${url ?? ''}${queryString}`,
            target: typeof link.target === 'string' && link.target ? link.target : null,
            type,
            key: key ?? null,
          }
        }),
      ).then((links) => links.filter((link): link is Link => link !== undefined))
    case 'Umbraco.BlockList':
      return withAliases(
        blockItems<BlockItem>(value, 'Umbraco.BlockList', context, (_, item) => item),
      )
    // One block, or null: a page's one hero, not a list of one (story 345).
    case SINGLE_BLOCK_EDITOR_ALIAS:
      return (
        blockItems<BlockItem>(value, SINGLE_BLOCK_EDITOR_ALIAS, context, (_, item) => item)[0] ??
        null
      )
    case 'Umbraco.BlockGrid': {
      // What the data type says of each block type's areas: their aliases and spans.
      const blockTypes = Array.isArray(config.blocks) ? (config.blocks as GridBlockConfig[]) : []
      const typeOf = (key: string | undefined) =>
        blockTypes.find(
          (b) => String(b.contentElementTypeKey ?? '').toLowerCase() === (key ?? '').toLowerCase(),
        )
      const number = (value: unknown) => (typeof value === 'number' ? value : null)
      const items = blockItems<BlockGridItem>(
        withAreasSettled('Umbraco.BlockGrid', value, config),
        'Umbraco.BlockGrid',
        context,
        (block, item, build) => {
          const type = typeOf(item.content.contentType.key)
          return {
            ...item,
            columnSpan: block.layout.columnSpan ?? null,
            rowSpan: block.layout.rowSpan ?? null,
            areaGridColumns: number(type?.areaGridColumns),
            areas: block.areas.map((area) => {
              const declared = type?.areas?.find(
                (a) => String(a.key ?? '').toLowerCase() === area.key.toLowerCase(),
              )
              return {
                key: area.key,
                alias: typeof declared?.alias === 'string' ? declared.alias : null,
                columnSpan: number(declared?.columnSpan),
                rowSpan: number(declared?.rowSpan),
                items: build(area.blocks),
              }
            }),
          }
        },
      )
      return Object.assign(withAliases(items), { gridColumns: Number(config.gridColumns) || 12 })
    }
    default:
      return value
  }
}
