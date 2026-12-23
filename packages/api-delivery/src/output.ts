/**
 * The JSON the Delivery API answers with, built from what the published cache
 * holds: content, media, links, blocks and each editor's value, in Umbraco
 * 18.2's shapes. docs/delivery-api.md, "Output".
 */

import {
  COMMERCE_COLLECTION_EDITOR,
  COMMERCE_PRODUCTS_EDITOR,
  FILE_BODY_EDITOR_ALIAS,
  fileKindOf,
  fileTextOf,
  fileUploadOf,
  type PickedForm,
  type SchemaForm,
} from '@crombolo/core'
import {
  type BlockGridItem,
  type BlockItem,
  type CommerceLookup,
  convertValue,
  ImageCropperValue,
  type Link,
  MediaWithCrops,
  PublishedContent,
  type PublishedElement,
  PublishedMedia,
  type PublishedProperty,
  RawHtml,
  RichTextValue,
  referencesOf,
  richTextSource,
} from '@crombolo/render'
import { type ExpansionNode, keeps, nextNode } from './expansion.ts'
import { apiFormReference, type NamedForm } from './forms.ts'
import type { Access } from './protection.ts'
import { richTextTree } from './rich-text.ts'

export interface ApiRoute {
  path: string
  queryString: string | null
  startItem: { id: string; path: string }
}

/** What building output needs from the request and the cache. */
export interface OutputContext {
  /** The route of a page in the request's culture; undefined when it has none. */
  route(content: PublishedContent): ApiRoute | undefined
  /** A page by key, in the request's culture. */
  content(key: string): PublishedContent | undefined
  allowedType(alias: string): boolean
  /** Whether the caller may see a page's properties when a reference to it is expanded. */
  access(content: PublishedContent): Access
  /** Whether the caller may read a media item; a reference to one they may not is its key and name. */
  mediaAccess?(media: PublishedMedia): Access
  /** An expanded form picker's form, as `v2/forms/{key}` answers it (story 056). */
  form?(form: SchemaForm): Promise<Record<string, unknown>>
  /** The form a picker names by key or alias, one made by `defineForm` (story 748). */
  siteForm?(keyOrAlias: string): Promise<NamedForm | undefined>
  /** Media by key, for the links and images rich text names (story 216). */
  media?(keys: readonly string[]): Promise<PublishedMedia[]>
  /** Where a File's bytes are, by its path (story 450). */
  fileUrl?(path: string): string
  /** The shop, for an expanded product or collection property (story 567). */
  commerce?: CommerceLookup
}

const iso = (date: Date): string => date.toISOString()

/** A property's stored shape and settings, for the one alias in the culture in scope. */
function propertyOf(
  properties: readonly PublishedProperty[],
  alias: string,
  culture: string | null,
): PublishedProperty | undefined {
  const own = properties.filter((p) => p.alias === alias)
  return (
    own.find((p) => p.culture && culture && p.culture.toLowerCase() === culture.toLowerCase()) ??
    own.find((p) => p.culture === null) ??
    own[0]
  )
}

const empty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === '' ||
  (Array.isArray(value) && value.length === 0)

/** A page as a reference: everything but `cultures`, its properties only when expanded. */
export async function apiContent(
  content: PublishedContent,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
  topLevel = false,
): Promise<Record<string, unknown> | null> {
  const route = ctx.route(content)
  if (!route) return null
  const showProperties = topLevel || (expand !== undefined && ctx.access(content) === 'allowed')
  return {
    contentType: content.contentType.alias,
    name: content.name,
    createDate: iso(content.createDate),
    updateDate: iso(content.updateDate),
    route,
    id: content.key,
    properties: showProperties ? await properties(content, ctx, expand, include) : {},
  }
}

async function properties(
  item: PublishedContent | PublishedElement,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
): Promise<Record<string, unknown>> {
  const culture = item instanceof PublishedContent ? item.culture : null
  const out: Record<string, unknown> = {}
  const aliases = [...new Set(item.properties.map((p) => p.alias))].filter((alias) =>
    keeps(include, alias),
  )
  // Values that name media are looked up in the media cache together (story 197); the
  // shop's are read below, only where `expand` names them (story 567).
  const values = await Promise.all(
    aliases.map((alias) =>
      COMMERCE_EDITORS.has(propertyOf(item.properties, alias, culture)?.editorAlias ?? '')
        ? null
        : item.value(alias),
    ),
  )
  for (const [index, alias] of aliases.entries()) {
    const property = propertyOf(item.properties, alias, culture) as PublishedProperty
    const converted = values[index]
    // Story 450: a File's body is described, and its bytes are at `v2/file?path=`.
    if (property.editorAlias === FILE_BODY_EDITOR_ALIAS && item instanceof PublishedContent) {
      out[alias] = fileDescription(item, property.value, ctx)
      continue
    }
    out[alias] = await deliveryValue(
      property,
      converted,
      ctx,
      nextNode(expand, alias),
      include === undefined || include.children.length === 0 ? include : nextNode(include, alias),
    )
  }
  return out
}

/** A File's address, its type and size, and where its bytes are (story 450). */
function fileDescription(item: PublishedContent, value: unknown, ctx: OutputContext) {
  const kind = fileKindOf(item.name)
  if (!kind) return null
  const upload = fileUploadOf(value)
  const path = ctx.route(item)?.path ?? null
  return {
    path,
    contentType: kind.contentType,
    size: upload ? upload.size : new TextEncoder().encode(fileTextOf(value) ?? '').length,
    url: path && ctx.fileUrl ? ctx.fileUrl(path) : null,
  }
}

/** An element (a block, a library element): its properties are always mapped. */
async function apiElement(
  element: PublishedElement | null,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
): Promise<Record<string, unknown> | null> {
  if (!element) return null
  return {
    contentType: element.contentType.alias ?? '',
    id: element.key,
    // A block has no name, and Umbraco's block element none (story 456); a Library element has one.
    ...(element.name === null ? {} : { name: element.name }),
    properties: await properties(element, ctx, expand, include ?? { key: '', children: [] }),
  }
}

const numberOf = (media: PublishedMedia, alias: string): number | null => {
  const value = Number(media.value(alias))
  return media.value(alias) === null || Number.isNaN(value) ? null : value
}

/** Media's own fields; its properties exclude the `umbraco*` ones, and appear only when expanded. */
async function mediaCore(
  media: PublishedMedia,
  expand: ExpansionNode | undefined,
  topLevel: boolean,
): Promise<Record<string, unknown>> {
  const extension = media.value('umbracoExtension')
  return {
    id: media.key,
    name: media.name,
    mediaType: media.mediaType.alias,
    url: media.url,
    extension: typeof extension === 'string' && extension ? extension : null,
    width: numberOf(media, 'umbracoWidth'),
    height: numberOf(media, 'umbracoHeight'),
    bytes: numberOf(media, 'umbracoBytes'),
    properties: topLevel || expand !== undefined ? await mediaProperties(media) : {},
  }
}

async function mediaProperties(media: PublishedMedia): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  for (const property of media.properties) {
    if (property.alias.toLowerCase().startsWith('umbraco')) continue
    const value = await convertValue(
      property.editorAlias,
      property.value,
      undefined,
      property.config,
    )
    out[property.alias] = empty(value) ? null : plain(value)
  }
  return out
}

const crops = (value: ImageCropperValue) =>
  value.crops.map((crop) => ({
    alias: crop.alias,
    width: crop.width,
    height: crop.height,
    coordinates: crop.coordinates ?? null,
  }))

/** A media item as a query or item endpoint answers it: its tree path, dates, crops. */
export async function apiMediaResponse(
  media: PublishedMedia,
  path: string,
): Promise<Record<string, unknown>> {
  const image = media.image
  return {
    path,
    createDate: iso(media.createDate),
    updateDate: iso(media.updateDate),
    ...(await mediaCore(media, undefined, true)),
    focalPoint: image.focalPoint,
    crops: image.src || image.crops.length > 0 ? crops(image) : null,
  }
}

/** A media reference the caller may not read: only what names it (story 196). */
function closedMedia(media: PublishedMedia, ctx: OutputContext): Record<string, unknown> | null {
  if (!ctx.mediaAccess || ctx.mediaAccess(media) === 'allowed') return null
  return { id: media.key, name: media.name }
}

async function mediaWithCrops(
  pick: MediaWithCrops,
  expand: ExpansionNode | undefined,
): Promise<Record<string, unknown>> {
  // The pick's own crops and focal point win; the media's fill in what it lacks.
  const own = pick.media.image
  const merged = own.crops.map((crop) => {
    const local = pick.crops.find((c) => c.alias === crop.alias)
    return local ? { ...crop, ...local, coordinates: local.coordinates ?? crop.coordinates } : crop
  })
  return {
    focalPoint: pick.focalPoint ?? own.focalPoint ?? null,
    crops: crops(new ImageCropperValue({ crops: merged })),
    ...(await mediaCore(pick.media, expand, false)),
  }
}

function link(linkValue: Link, ctx: OutputContext): Record<string, unknown> | null {
  if (linkValue.type === 'document' && linkValue.key) {
    const target = ctx.content(linkValue.key)
    if (!target) return null
    const route = ctx.route(target)
    if (!route) return null
    return {
      url: null,
      queryString: null,
      title: linkValue.name || target.name,
      target: linkValue.target,
      destinationId: target.key,
      destinationType: target.contentType.alias,
      route,
      linkType: 'Content',
      culture: target.culture,
    }
  }
  return {
    url: linkValue.url,
    queryString: null,
    title: linkValue.name,
    target: linkValue.target,
    destinationId: linkValue.key,
    destinationType: linkValue.type === 'media' ? 'Media' : null,
    route: null,
    linkType: linkValue.type === 'media' ? 'Media' : 'External',
    culture: null,
  }
}

async function blockItem(
  item: BlockItem,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
) {
  return {
    content: await apiElement(item.content, ctx, expand, include),
    settings: await apiElement(item.settings, ctx, expand, include),
    // Crombolo's own: a block's alias, only where it has one (story 253).
    ...(item.alias ? { alias: item.alias } : {}),
  }
}

async function gridItem(
  item: BlockGridItem,
  ctx: OutputContext,
  columns: number,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
): Promise<Record<string, unknown>> {
  // Story 456: as Umbraco's — an area's alias and spans from its block type, and the
  // columns its areas lay out in, the grid's own when the block type says none.
  const areaColumns = item.areaGridColumns ?? columns
  const areas = []
  for (const area of item.areas) {
    const items = []
    for (const inner of area.items) items.push(await gridItem(inner, ctx, columns, expand, include))
    areas.push({
      alias: area.alias ?? area.key,
      rowSpan: area.rowSpan ?? 1,
      columnSpan: area.columnSpan ?? areaColumns,
      items,
    })
  }
  return {
    rowSpan: item.rowSpan ?? 1,
    columnSpan: item.columnSpan ?? columns,
    areaGridColumns: areaColumns,
    areas,
    ...(await blockItem(item, ctx, expand, include)),
  }
}

/** Each item mapped in turn, so the answer keeps its order. */
async function inOrder<T, U>(items: readonly T[], map: (item: T) => Promise<U>): Promise<U[]> {
  const out: U[] = []
  for (const item of items) out.push(await map(item))
  return out
}

/** What a value is when nothing more specific applies: dates as ISO, markup as text. */
function plain(value: unknown): unknown {
  if (value instanceof Date) return iso(value)
  if (value instanceof RawHtml) return value.value
  if (value instanceof ImageCropperValue)
    return { url: value.src || null, focalPoint: value.focalPoint, crops: crops(value) }
  if (Array.isArray(value)) return value.map(plain)
  return value
}

const list = <T>(value: unknown): T[] =>
  Array.isArray(value) ? (value as T[]) : value === null || value === undefined ? [] : [value as T]

const COMMERCE_EDITORS = new Set([COMMERCE_PRODUCTS_EDITOR, COMMERCE_COLLECTION_EDITOR])

/**
 * A product or collection property (story 567): its references as stored, or,
 * where `expand` names it, the products and collection they name.
 */
async function commerceValue(
  property: PublishedProperty,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
): Promise<unknown> {
  const refs = referencesOf(property)
  if (refs === null || (Array.isArray(refs) && refs.length === 0)) return null
  if (expand === undefined || !ctx.commerce) return refs
  return Array.isArray(refs) ? ctx.commerce.products(refs) : ctx.commerce.collection(refs)
}

/**
 * A form picker's: the form it names by key or alias, else one from before in its Library
 * form's words. Never the stored definition, whose workflows hold the site's addresses and settings.
 */
async function formValue(
  { value }: PublishedProperty,
  converted: unknown,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
): Promise<unknown> {
  const named = typeof value === 'string' && value.trim() ? value.trim() : undefined
  const picked =
    empty(converted) || 'pages' in (converted as object) ? undefined : (converted as PickedForm)
  // A Library element that shows a form is the form, to an app: an app has words of its own.
  const form =
    (named && (await ctx.siteForm?.(named))) ||
    (picked && (await ctx.siteForm?.(picked.key ?? picked.alias)))
  if (form) return expand === undefined ? form.reference : form.whole()
  if (empty(converted)) return null
  const older = converted as SchemaForm | PickedForm
  return expand !== undefined && ctx.form && 'pages' in older
    ? ctx.form(older)
    : apiFormReference(older)
}

/** One property's Delivery API value. Empty is `null`, as in Umbraco. */
export async function deliveryValue(
  property: PublishedProperty,
  converted: unknown,
  ctx: OutputContext,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
): Promise<unknown> {
  if (COMMERCE_EDITORS.has(property.editorAlias)) return commerceValue(property, ctx, expand)
  if (property.editorAlias === 'Crombolo.FormPicker')
    return formValue(property, converted, ctx, expand)
  if (empty(property.value) || empty(converted)) return null
  const config = property.config ?? {}
  switch (property.editorAlias) {
    case 'Umbraco.MemberPicker':
    case 'Umbraco.MemberPicker.Multiple':
      return '(unsupported)'
    // Always the tree (story 216): there is no markup form.
    case 'Umbraco.RichText': {
      const items = converted instanceof RichTextValue ? converted.blocks : []
      const blocks = await inOrder([...items], (i) => blockItem(i, ctx, expand, include))
      return richTextTree(richTextSource(property.value), blocks, {
        content: (key) => ctx.content(key),
        route: (content) => ctx.route(content),
        media: (keys) => ctx.media?.(keys) ?? Promise.resolve([]),
      })
    }
    case 'Umbraco.ContentPicker': {
      const content = converted instanceof PublishedContent ? converted : undefined
      if (!content || !ctx.allowedType(content.contentType.alias)) return null
      return await apiContent(content, ctx, expand, include)
    }
    case 'Umbraco.DocumentPicker.Multiple':
    case 'Umbraco.MultiNodeTreePicker':
      return (
        await inOrder(list<unknown>(converted), async (item) => {
          if (item instanceof PublishedContent)
            return ctx.allowedType(item.contentType.alias)
              ? [await apiContent(item, ctx, expand, include)].filter(Boolean)
              : []
          if (item instanceof PublishedMedia)
            return [closedMedia(item, ctx) ?? (await mediaCore(item, expand, false))]
          return []
        })
      ).flat()
    case 'Umbraco.MediaPicker3':
    case 'Umbraco.MediaPicker.Single':
      return inOrder(
        list<MediaWithCrops>(converted).filter((pick) => pick instanceof MediaWithCrops),
        async (pick) => closedMedia(pick.media, ctx) ?? (await mediaWithCrops(pick, expand)),
      )
    case 'Umbraco.MultiUrlPicker':
    case 'Umbraco.UrlPicker.Single':
      return list<Link>(converted).flatMap((l) => {
        const built = link(l, ctx)
        return built ? [built] : []
      })
    case 'Umbraco.BlockList':
      return {
        items: await inOrder(list<BlockItem>(converted), (i) => blockItem(i, ctx, expand, include)),
      }
    // One item, as a list's are, or null (story 345).
    case 'Umbraco.SingleBlock':
      return converted && typeof converted === 'object' && 'content' in converted
        ? await blockItem(converted as BlockItem, ctx, expand, include)
        : null
    case 'Umbraco.BlockGrid': {
      const columns = Number(config.gridColumns) || 12
      return {
        gridColumns: columns,
        items: await inOrder(list<BlockGridItem>(converted), (i) =>
          gridItem(i, ctx, columns, expand, include),
        ),
      }
    }
    case 'Umbraco.ElementPicker':
      return inOrder(list<PublishedElement>(converted), (e) => apiElement(e, ctx, expand, include))
    case 'Umbraco.DropDown.Single':
    case 'Umbraco.DropDown.Flexible': {
      const values = list<string>(converted)
      return config.multiple === true ? values : (values[0] ?? null)
    }
    case 'Umbraco.CheckBoxList':
    case 'Umbraco.MultipleTextstring':
    case 'Umbraco.Tags':
      return list<string>(converted)
    case 'Umbraco.DateTime':
      // Umbraco's legacy date picker has no time zone, so no `Z`.
      return typeof converted === 'string' ? converted.replace(' ', 'T') : plain(converted)
    case 'Umbraco.ColorPicker': {
      if (typeof converted === 'object' && converted !== null) {
        const color = converted as { value?: unknown; label?: unknown }
        return { value: color.value ?? null, label: color.label ?? color.value ?? null }
      }
      return { value: converted, label: converted }
    }
    default:
      return plain(converted)
  }
}

/** A page as an item or query endpoint answers it: a reference, plus its routes per culture. */
export async function apiContentResponse(
  content: PublishedContent,
  ctx: OutputContext,
  routeIn: (culture: string) => ApiRoute | undefined,
  expand: ExpansionNode | undefined,
  include: ExpansionNode | undefined,
): Promise<Record<string, unknown> | null> {
  const built = await apiContent(content, ctx, expand, include, true)
  if (!built) return null
  const cultures: Record<string, ApiRoute> = {}
  for (const culture of content.cultures) {
    const route = routeIn(culture)
    if (route) cultures[culture] = route
  }
  return { ...built, cultures }
}
