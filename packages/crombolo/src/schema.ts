/**
 * What a definition file imports: a function for each kind of definition, and
 * the data types that need no file. They are for the compiler and the editor.
 * The CMS reads a definition's text and never runs it, so these only hand back
 * what they are given. See docs/schema-as-code.md, "Definitions in TypeScript".
 */

declare const VALUE: unique symbol
declare const PROPERTIES: unique symbol

/** A data type; `Value` is what a property of it holds. */
export interface DataType<Value = unknown> {
  readonly kind: 'data'
  readonly [VALUE]?: Value
}

/** A page type, block type, composition, media type or member type, with its properties. */
export interface ContentType<
  Kind extends 'page' | 'block' | 'composition' | 'media' | 'member',
  Properties = unknown,
> {
  readonly kind: Kind
  readonly [PROPERTIES]?: Properties
}

export type PageType<Properties = unknown> = ContentType<'page', Properties>
export type BlockType<Properties = unknown> = ContentType<'block', Properties>
export type Composition<Properties = unknown> = ContentType<'composition', Properties>
export type MediaType<Properties = unknown> = ContentType<'media', Properties>
export type MemberType<Properties = unknown> = ContentType<'member', Properties>

export interface PropertyDefinition {
  type: DataType
  name: string
  key?: string
  description?: string
  notes?: string
  mandatory?: boolean
  mandatoryMessage?: string
  regex?: string
  regexMessage?: string
  variesByCulture?: boolean
  variesBySegment?: boolean
  variesByEnvironment?: boolean
  labelOnTop?: boolean
  searchable?: boolean
  siteSearch?: 'high' | 'normal' | 'low' | false
  default?: unknown
  since?: string
}

/** A member type's property also says what the member sees of it. */
export interface MemberPropertyDefinition extends PropertyDefinition {
  memberCanView?: boolean
  memberCanEdit?: boolean
  sensitive?: boolean
}

type PropertiesDefinition<P = PropertyDefinition> = Readonly<Record<string, P>>

export interface GroupDefinition<P = PropertyDefinition> {
  name: string
  alias?: string
  properties?: PropertiesDefinition<P>
}

export interface TabDefinition<P = PropertyDefinition> {
  name: string
  alias?: string
  properties?: PropertiesDefinition<P>
  groups?: readonly GroupDefinition<P>[]
}

/** What every kind of content type says. */
interface TypeDefinition<Composes, P = PropertyDefinition> {
  name: string
  key?: string
  description?: string
  notes?: string
  icon?: string
  variesByCulture?: boolean
  variesBySegment?: boolean
  compositions?: readonly Composes[]
  since?: string
  properties?: PropertiesDefinition<P>
  groups?: readonly GroupDefinition<P>[]
  tabs?: readonly TabDefinition<P>[]
}

export interface PageTypeDefinition extends TypeDefinition<Composition> {
  allowAtRoot?: boolean
  /**
   * The page types allowed under this one, as a getter so that a type may
   * allow itself: `get allowChildren() { return [contentPage] }`. The check
   * holds each to being a page type; the compiler cannot, or it would go round
   * in a circle.
   */
  // biome-ignore lint/suspicious/noExplicitAny: a typed list here makes a type that allows itself circular
  readonly allowChildren?: any
  /** A list view's data type, when the type's children show as a list. */
  collection?: DataType
  cleanup?: {
    prevent?: boolean
    keepAllNewerThanDays?: number
    keepLatestPerDayForDays?: number
  }
  siteSearch?: false
  siteSettings?: boolean
  seo?: { title?: string; description?: string; image?: string; canonical?: string }
}

export interface BlockTypeDefinition extends TypeDefinition<Composition> {
  allowInLibrary?: boolean
}

export type CompositionDefinition = TypeDefinition<Composition>

export interface MediaTypeDefinition extends TypeDefinition<MediaType> {
  allowAtRoot?: boolean
  allowInLibrary?: boolean
  // biome-ignore lint/suspicious/noExplicitAny: as a page type's
  readonly allowChildren?: any
  collection?: DataType
  folder?: string
}

export interface MemberTypeDefinition extends TypeDefinition<MemberType, MemberPropertyDefinition> {
  allowAtRoot?: boolean
  allowInLibrary?: boolean
  collection?: DataType
  folder?: string
}

export interface BlockAllowance {
  element?: BlockType
  group?: string
  min?: number
  max?: number
}

export interface BlockAreaDefinition {
  alias: string
  columnSpan?: number
  rowSpan?: number
  createLabel?: string
  min?: number
  max?: number
  allow?: readonly (BlockType | BlockAllowance)[]
}

/** One block a block list, block grid or rich-text editor offers. */
export interface BlockDefinition {
  element: BlockType
  settings?: BlockType
  label?: string
  size?: string
  background?: string
  iconColor?: string
  thumbnail?: string
  group?: string
  allowAtRoot?: boolean
  allowInAreas?: boolean
  columnSpans?: readonly number[]
  rowSpan?: { min?: number; max?: number }
  areaColumns?: number
  areas?: readonly BlockAreaDefinition[]
}

export interface DataTypeDefinition {
  name: string
  editor: string
  key?: string
  notes?: string
  editorUi?: string
  folder?: string
  config?: Readonly<Record<string, unknown>>
  blocks?: readonly BlockDefinition[]
  since?: string
}

type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void
  ? I
  : never
type Own<D> = D extends { readonly properties: infer P } ? P : unknown
type InGroups<D> = D extends { readonly groups: readonly (infer G)[] } ? Intersect<Own<G>> : unknown
type InTabs<D> = D extends { readonly tabs: readonly (infer T)[] }
  ? Intersect<Own<T>> & Intersect<InGroups<T>>
  : unknown
type Composed<D> = D extends { readonly compositions: readonly (infer C)[] }
  ? Intersect<C extends ContentType<infer _Kind, infer P> ? P : unknown>
  : unknown

/** Every property a definition has: its own, its groups', its tabs' and its compositions'. */
export type PropertiesOf<D> = Own<D> & InGroups<D> & InTabs<D> & Composed<D>

/** The properties of a type made by one of the functions here. */
export type PropertiesOfType<T> = T extends ContentType<infer _Kind, infer P> ? P : never

/** Refuses a key the kind does not take, which a plain constraint would let through. */
type Only<D, Allowed> = D & { readonly [K in Exclude<keyof D, keyof Allowed>]: never }

const made = <T>(definition: unknown) => definition as T

export function pageType<const D extends PageTypeDefinition>(
  definition: Only<D, PageTypeDefinition>,
): PageType<PropertiesOf<D>> {
  return made(definition)
}

export function blockType<const D extends BlockTypeDefinition>(
  definition: Only<D, BlockTypeDefinition>,
): BlockType<PropertiesOf<D>> {
  return made(definition)
}

export function composition<const D extends CompositionDefinition>(
  definition: Only<D, CompositionDefinition>,
): Composition<PropertiesOf<D>> {
  return made(definition)
}

export function mediaType<const D extends MediaTypeDefinition>(
  definition: Only<D, MediaTypeDefinition>,
): MediaType<PropertiesOf<D>> {
  return made(definition)
}

export function memberType<const D extends MemberTypeDefinition>(
  definition: Only<D, MemberTypeDefinition>,
): MemberType<PropertiesOf<D>> {
  return made(definition)
}

export function dataType(definition: DataTypeDefinition): DataType {
  return made(definition)
}

const builtIn: DataType = { kind: 'data' }

export const label = builtIn
export const labelInt = builtIn
export const labelBigInt = builtIn
export const labelDateTime = builtIn
export const labelTime = builtIn
export const labelDecimal = builtIn
export const labelBytes = builtIn
export const labelPixels = builtIn
export const upload = builtIn
export const uploadVideo = builtIn
export const uploadAudio = builtIn
export const uploadArticle = builtIn
export const uploadVectorGraphics = builtIn
export const textarea = builtIn
export const textstring = builtIn
export const richtext = builtIn
export const numeric = builtIn
export const trueFalse = builtIn
export const checkboxList = builtIn
export const dropdown = builtIn
export const datePicker = builtIn
export const radiobox = builtIn
export const dropdownMultiple = builtIn
export const approvedColor = builtIn
export const datePickerWithTime = builtIn
export const listViewContent = builtIn
export const listViewMedia = builtIn
export const tags = builtIn
export const imageCropper = builtIn
export const contentPicker = builtIn
export const memberPicker = builtIn
export const multiUrlPicker = builtIn
export const mediaPicker = builtIn
export const multipleMediaPicker = builtIn
export const imageMediaPicker = builtIn
export const multipleImageMediaPicker = builtIn
export const dateTimeWithTimeZone = builtIn
export const menuItems = builtIn
export const menuLink = builtIn
export const keepCopiesFor = builtIn
export const formPicker = builtIn
export const fileBody = builtIn

type Shipped<Aliases extends string> = Readonly<Record<Aliases, PropertyDefinition>>
const shipped = <T>(kind: string) => ({ kind }) as T

/** "Search & sharing": how a page appears in search results and when shared. */
export const seoFields =
  shipped<
    Composition<
      Shipped<
        | 'seoTitle'
        | 'seoDescription'
        | 'seoImage'
        | 'seoCanonical'
        | 'seoNoindex'
        | 'seoSitemapHide'
      >
    >
  >('composition')
/** "Caching": how long copies of a page may be kept. */
export const cacheFields = shipped<Composition<Shipped<'cacheKeepFor'>>>('composition')
export const menu = shipped<BlockType<Shipped<'alias' | 'items'>>>('block')
export const menuItem = shipped<BlockType<Shipped<'link' | 'label' | 'children'>>>('block')
/** A content file, served at its name. */
export const fileItem = shipped<PageType<Shipped<'body'>>>('page')
/** A folder of content files. */
export const fileFolder = shipped<PageType>('page')

export const Folder = shipped<MediaType>('media')
export const Image = shipped<MediaType>('media')
export const File = shipped<MediaType>('media')
export const mediaCacheFields = shipped<MediaType>('media')
