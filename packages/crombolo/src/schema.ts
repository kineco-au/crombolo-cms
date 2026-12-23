/**
 * What a definition file imports: a function for each kind of definition, and
 * the data types that need no file. They are for the compiler and the editor.
 * The CMS reads a definition's text and never runs it, so these only hand back
 * what they are given. See docs/schema-as-code.md, "Definitions in TypeScript".
 */

import type {
  AnswerOperator,
  ChoiceSource,
  CollectionWithProducts,
  PickedForm,
  Product,
  RuleValue,
  SchemaForm,
} from '@crombolo/core'
import type {
  BlockGridItem,
  BlockItem,
  BlockListValue,
  TypeDefinition as Definition,
  ImageCropperValue,
  Link,
  MediaWithCrops,
  PublishedContent,
  PublishedElement,
  TypedElement,
} from '@crombolo/render'

declare const VALUE: unique symbol
declare const WRITTEN: unique symbol
declare const EDITOR: unique symbol

/**
 * A data type; `Value` is what a property of it holds, `Written` what a content file
 * writes for it (story 504), and `Editor` the editor it names, where that is known.
 */
export interface DataType<Value = unknown, Written = unknown, Editor = unknown> {
  readonly kind: 'data'
  readonly [VALUE]?: Value
  readonly [WRITTEN]?: Written
  readonly [EDITOR]?: Editor
}

/** What an extension's field may hold; which of them, `extensionField<number>(…)` says. */
export type ExtensionFieldValue = string | number | boolean | string[]

/** A form's field an extension makes (story 750), in place of a data type. */
export interface ExtensionField<Value = ExtensionFieldValue> {
  readonly kind: 'extension'
  readonly [VALUE]?: Value
}

/**
 * A page type, block type, composition, form's type, media type or member type. `Properties`
 * is what a template reads from one: each property's alias and the value it holds.
 * `Written` is what a content file writes for each (story 504).
 */
export type ContentType<
  Kind extends 'page' | 'block' | 'composition' | 'form' | 'media' | 'member',
  Properties = unknown,
  Written = unknown,
> = Definition<Kind, Properties> & { readonly [WRITTEN]?: Written }

export type PageType<Properties = unknown, Written = unknown> = ContentType<
  'page',
  Properties,
  Written
>
export type BlockType<Properties = unknown, Written = unknown> = ContentType<
  'block',
  Properties,
  Written
>
export type Composition<Properties = unknown, Written = unknown> = ContentType<
  'composition',
  Properties,
  Written
>
export type MediaType<Properties = unknown, Written = unknown> = ContentType<
  'media',
  Properties,
  Written
>
export type MemberType<Properties = unknown> = ContentType<'member', Properties>
/** What a visitor is asked (story 740); `Properties` is each answer, as an action is handed it. */
export type FormType<Properties = unknown> = ContentType<'form', Properties>

/** What a content file writes for each property of a type (story 504). */
export type WrittenOfType<T> = T extends { readonly [WRITTEN]?: infer W } ? W : unknown

interface EveryPropertyDefinition {
  type: DataType
  name: string
  key?: string
  description?: string
  notes?: string
  mandatory?: boolean
  mandatoryMessage?: string
  regex?: string
  regexMessage?: string
  since?: string
}

/** One rule: another field, by its alias, and one way its answer is compared. */
export type FormRuleDefinition = {
  [Operator in AnswerOperator]: { readonly field: string } & {
    readonly [O in Operator]: O extends 'isEmpty' | 'isNotEmpty' ? true : RuleValue
  } & { readonly [O in Exclude<AnswerOperator, Operator>]?: never }
}[AnswerOperator]

/** When a field is asked: a rule, or several under `all` or `any`. */
export type FormRulesDefinition =
  | FormRuleDefinition
  | { readonly all: readonly FormRuleDefinition[] }
  | { readonly any: readonly FormRuleDefinition[] }

/** What a form's type says of a field beside what every property says (story 740). */
export interface FormFieldSettingsDefinition {
  /** What the answer is, as HTML's `autocomplete` names it: `email`, `postal-code`. */
  autocomplete?: string
  choices?: readonly string[]
  /** Where the choices come from instead: a page's children or a dictionary item's. */
  source?: Readonly<ChoiceSource>
  /** A number, or a date as `2026-12-31`. */
  min?: number | string
  max?: number | string
  step?: number
  maxlength?: number
  /** File extensions, with their dot. */
  accept?: readonly string[]
  maxSizeKb?: number
  multiple?: boolean
  /** The field is asked only when this holds of the ones before it; one of the two. */
  showWhen?: FormRulesDefinition
  hideWhen?: FormRulesDefinition
}

/** Refuses what only a form's type says of a property. */
type NotAForms = { [K in keyof FormFieldSettingsDefinition | 'sensitive']?: never }

export interface PropertyDefinition extends EveryPropertyDefinition, NotAForms {
  variesByCulture?: boolean
  variesBySegment?: boolean
  variesByEnvironment?: boolean
  labelOnTop?: boolean
  searchable?: boolean
  siteSearch?: 'high' | 'normal' | 'low' | false
  default?: unknown
}

/** A field of a form's type: the answer's kind of input, its words and its limits. */
export interface FormPropertyDefinition
  extends Omit<EveryPropertyDefinition, 'type'>,
    FormFieldSettingsDefinition {
  type: DataType | ExtensionField
  /** Held back from anyone without the sensitive-data permission. */
  sensitive?: boolean
}

/** A member type's property also says what the member sees of it. */
export interface MemberPropertyDefinition extends Omit<PropertyDefinition, 'sensitive'> {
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

export interface PageTypeDefinition extends TypeDefinition<Composition | PageType> {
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

export interface BlockTypeDefinition extends TypeDefinition<Composition | PageType> {
  allowInLibrary?: boolean
}

export type CompositionDefinition = TypeDefinition<Composition | PageType>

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

/** What a visitor is asked: every property a field, laid out by the form's markup (story 740). */
export interface FormTypeDefinition {
  name: string
  key?: string
  description?: string
  notes?: string
  icon?: string
  compositions?: readonly Composition[]
  since?: string
  /** A form sent sooner than this after it was drawn is marked as spam. */
  minimumSubmitSeconds?: number
  /** Refused once this many entries exist. */
  maxEntries?: number
  /** Its entries wait for someone to approve them (story 745). */
  requiresApproval?: boolean
  properties?: PropertiesDefinition<FormPropertyDefinition>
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
type ValueOfProperty<P> = P extends { readonly type: DataType<infer V> | ExtensionField<infer V> }
  ? V
  : unknown
type MandatoryIn<Ps> = {
  [K in keyof Ps]: Ps[K] extends { readonly mandatory: true } ? K : never
}[keyof Ps]
/** Each property's value; one not mandatory may be missing. */
type ValuesOf<Ps> = { [K in MandatoryIn<Ps>]: ValueOfProperty<Ps[K]> } & {
  [K in Exclude<keyof Ps, MandatoryIn<Ps>>]?: ValueOfProperty<Ps[K]>
}
type Own<D> = D extends { readonly properties: infer P } ? ValuesOf<P> : unknown
type InGroups<D> = D extends { readonly groups: readonly (infer G)[] } ? Intersect<Own<G>> : unknown
type InTabs<D> = D extends { readonly tabs: readonly (infer T)[] }
  ? Intersect<Own<T>> & Intersect<InGroups<T>>
  : unknown
type Composed<D> = D extends { readonly compositions: readonly (infer C)[] }
  ? Intersect<C extends ContentType<infer _Kind, infer P> ? P : unknown>
  : unknown

/** The value of every property a definition has: its own, its groups', its tabs' and its compositions'. */
export type PropertiesOf<D> = Own<D> & InGroups<D> & InTabs<D> & Composed<D>

type WrittenOfProperty<P> = P extends { readonly type: DataType<infer _Value, infer W> }
  ? W
  : unknown
/** Every property may be left out of a content file: a draft need not have it. */
type WrittenValues<Ps> = { [K in keyof Ps]?: WrittenOfProperty<Ps[K]> }
type WOwn<D> = D extends { readonly properties: infer P } ? WrittenValues<P> : unknown
type WInGroups<D> = D extends { readonly groups: readonly (infer G)[] }
  ? Intersect<WOwn<G>>
  : unknown
type WInTabs<D> = D extends { readonly tabs: readonly (infer T)[] }
  ? Intersect<WOwn<T>> & Intersect<WInGroups<T>>
  : unknown
type WComposed<D> = D extends { readonly compositions: readonly (infer C)[] }
  ? Intersect<WrittenOfType<C>>
  : unknown

/** What a content file writes for every property a definition has (story 504). */
export type WrittenOf<D> = WOwn<D> & WInGroups<D> & WInTabs<D> & WComposed<D>

/** The properties of a type made by one of the functions here. */
export type PropertiesOfType<T> = T extends ContentType<infer _Kind, infer P> ? P : never

/** The settings each editor's input takes; one that is not here cannot be asked. */
interface InputSettings {
  'Umbraco.TextBox': 'maxlength'
  'Umbraco.TextArea': 'maxlength'
  'Umbraco.EmailAddress': 'maxlength'
  'Umbraco.Integer': 'min' | 'max' | 'step'
  'Umbraco.Decimal': 'min' | 'max' | 'step'
  'Umbraco.DateTime': 'min' | 'max'
  'Umbraco.DateOnly': 'min' | 'max'
  'Umbraco.DateTimeUnspecified': 'min' | 'max'
  'Umbraco.TrueFalse': never
  'Umbraco.DropDown.Single': 'choices' | 'source'
  'Umbraco.DropDown.Flexible': 'choices' | 'source'
  'Umbraco.RadioButtonList': 'choices' | 'source'
  'Umbraco.CheckBoxList': 'choices' | 'source'
  'Umbraco.UploadField': 'accept' | 'maxSizeKb' | 'multiple'
}
/** An extension's field takes its settings and none of an input's. */
type AnExtensions = 'an extension’s'
type EditorOf<P> = P extends { readonly type: { readonly kind: 'extension' } }
  ? AnExtensions
  : P extends { readonly type: DataType<infer _V, infer _W, infer E> }
    ? E
    : unknown
type LimitSetting = InputSettings[keyof InputSettings]
/** Where the editor is not known, as for a data type typed by hand, the check says instead. */
type LimitsOf<P> =
  unknown extends EditorOf<P>
    ? LimitSetting
    : EditorOf<P> extends keyof InputSettings
      ? InputSettings[EditorOf<P>]
      : never
type BoundOf<P> =
  unknown extends EditorOf<P>
    ? number | string
    : EditorOf<P> extends 'Umbraco.Integer' | 'Umbraco.Decimal'
      ? number
      : string

/** Refuses an editor a visitor cannot fill, and a choice or a limit its input has no use for. */
type Askable<P> = {
  readonly [K in Exclude<LimitSetting & keyof P, LimitsOf<P>>]: never
} & {
  readonly [K in Extract<'min' | 'max', Extract<keyof P, LimitsOf<P>>>]: BoundOf<P>
} & (P extends { readonly showWhen: unknown; readonly hideWhen: unknown }
    ? { readonly hideWhen: never }
    : unknown) &
  (unknown extends EditorOf<P>
    ? unknown
    : EditorOf<P> extends keyof InputSettings | AnExtensions
      ? unknown
      : { readonly type: never })
type AskableProperties<D> = D extends { readonly properties: infer Ps }
  ? { readonly properties: { readonly [K in keyof Ps]: Ps[K] & Askable<Ps[K]> } }
  : unknown

/** One answer: a choice is one of its choices, and several files or choices are a list. */
type AnswerOf<P> =
  EditorOf<P> extends infer E
    ? unknown extends E
      ? ValueOfProperty<P>
      : E extends 'Umbraco.DropDown.Single' | 'Umbraco.RadioButtonList'
        ? ChoiceOf<P>
        : E extends 'Umbraco.DropDown.Flexible' | 'Umbraco.CheckBoxList'
          ? ChoiceOf<P>[]
          : E extends 'Umbraco.UploadField'
            ? P extends { readonly multiple: true }
              ? string[]
              : string
            : ValueOfProperty<P>
    : never
type ChoiceOf<P> = P extends { readonly choices: readonly (infer C)[] } ? C : string
type Conditional = { readonly showWhen: unknown } | { readonly hideWhen: unknown }
/** A box, and a list, answer whether or not anything was given; the rest only when mandatory. */
type AlwaysAnswered<P> = P extends Conditional
  ? false
  : P extends { readonly mandatory: true }
    ? true
    : EditorOf<P> extends 'Umbraco.TrueFalse' | 'Umbraco.DropDown.Flexible' | 'Umbraco.CheckBoxList'
      ? true
      : false
type Answered<Ps> = {
  [K in keyof Ps]: AlwaysAnswered<Ps[K]> extends true ? K : never
}[keyof Ps]
type OwnAnswers<D> = D extends { readonly properties: infer Ps }
  ? { [K in Answered<Ps>]: AnswerOf<Ps[K]> } & {
      [K in Exclude<keyof Ps, Answered<Ps>>]?: AnswerOf<Ps[K]>
    }
  : unknown

/** Every answer a form's type may be given: its own fields' and its compositions'. */
export type AnswersOf<D> = OwnAnswers<D> & Composed<D>

/** Refuses a key the kind does not take, which a plain constraint would let through. */
type Only<D, Allowed> = D & { readonly [K in Exclude<keyof D, keyof Allowed>]: never }

const made = <T>(definition: unknown) => definition as T

export function pageType<const D extends PageTypeDefinition>(
  definition: Only<D, PageTypeDefinition>,
): PageType<PropertiesOf<D>, WrittenOf<D>> {
  return made(definition)
}

export function blockType<const D extends BlockTypeDefinition>(
  definition: Only<D, BlockTypeDefinition>,
): BlockType<PropertiesOf<D>, WrittenOf<D>> {
  return made(definition)
}

export function composition<const D extends CompositionDefinition>(
  definition: Only<D, CompositionDefinition>,
): Composition<PropertiesOf<D>, WrittenOf<D>> {
  return made(definition)
}

export function mediaType<const D extends MediaTypeDefinition>(
  definition: Only<D, MediaTypeDefinition>,
): MediaType<PropertiesOf<D>, WrittenOf<D>> {
  return made(definition)
}

export function memberType<const D extends MemberTypeDefinition>(
  definition: Only<D, MemberTypeDefinition>,
): MemberType<PropertiesOf<D>> {
  return made(definition)
}

/** What a visitor is asked: a form's type (story 740). See docs/forms.md. */
export function formType<const D extends FormTypeDefinition>(
  definition: Only<D, FormTypeDefinition> & AskableProperties<D>,
): FormType<AnswersOf<D>> {
  return made(definition)
}

type BlocksOf<D> = D extends { readonly blocks: readonly (infer B)[] } ? B : never
type ContentOf<B> = B extends { readonly element: ContentType<'block', infer P> }
  ? TypedElement<P>
  : PublishedElement
type SettingsOf<B> = B extends { readonly settings: ContentType<'block', infer P> }
  ? TypedElement<P>
  : never
type BlockContent<D> = [BlocksOf<D>] extends [never] ? PublishedElement : ContentOf<BlocksOf<D>>
type BlockSettings<D> =
  | ([SettingsOf<BlocksOf<D>>] extends [never] ? PublishedElement : SettingsOf<BlocksOf<D>>)
  | null
type BlockOf<D> = BlockItem & { content: BlockContent<D>; settings: BlockSettings<D> }

/** What a template reads from a property, by the editor its data type names. */
export interface EditorValues {
  'Umbraco.TrueFalse': boolean
  'Umbraco.ContentPicker': PublishedContent | null
  'Umbraco.DocumentPicker.Multiple': PublishedContent[]
  'Umbraco.MultiNodeTreePicker': Promise<PublishedContent[]>
  'Umbraco.MultiUrlPicker': Promise<Link[]>
  'Umbraco.UrlPicker.Single': Promise<Link[]>
  'Umbraco.RichText': string | Promise<string>
  'Umbraco.ElementPicker': Array<PublishedElement>
  'Umbraco.Tags': string[]
  'Umbraco.CheckBoxList': string[]
  'Umbraco.DropDown.Flexible': string[]
  'Umbraco.DropDown.Single': string[]
  'Umbraco.MultipleTextstring': string[]
  'Umbraco.UploadField': string
  'Umbraco.MarkdownEditor': string
  'Umbraco.Plain.String': string
  'Umbraco.EmailAddress': string
  'Umbraco.ColorPicker.EyeDropper': string
  'Umbraco.RadioButtonList': string
  'Umbraco.MemberPicker': string
  'Umbraco.MemberPicker.Multiple': string[]
  'Umbraco.Decimal': number
  'Umbraco.Slider': { from: number; to: number }
  'Umbraco.Slider.Range': { from: number; to: number }
  'Umbraco.MediaPicker.Single': Promise<MediaWithCrops | null>
  'Umbraco.ColorPicker': { value: string; label: string } | null
  'Umbraco.ImageCropper': ImageCropperValue
  'Umbraco.TextBox': string
  'Umbraco.TextArea': string
  'Umbraco.Integer': number
  'Umbraco.DateTime': string
  'Crombolo.FormPicker': SchemaForm | PickedForm | null
  'Crombolo.Commerce.Products': Promise<Product[]>
  'Crombolo.Commerce.Collection': Promise<CollectionWithProducts | null>
}

/** The value a data type holds, worked out from its editor and what it is set to. */
export type ValueOfEditor<D> = D extends { readonly editor: infer E }
  ? E extends 'Umbraco.MediaPicker3'
    ? D extends { readonly config: { readonly multiple: false } }
      ? Promise<MediaWithCrops | null>
      : Promise<MediaWithCrops[]>
    : E extends 'Umbraco.BlockList'
      ? BlockListValue<BlockOf<D>>
      : E extends 'Umbraco.BlockGrid'
        ? BlockListValue<BlockGridItem & { content: BlockContent<D> }>
        : E extends 'Umbraco.SingleBlock'
          ? BlockOf<D> | null
          : E extends keyof EditorValues
            ? EditorValues[E]
            : unknown
  : unknown

/** Rich text written as HTML, taken exactly as written: `` html`<p>…</p>` ``. */
export interface Html {
  readonly html: string
}

/** A value in the shape its editor stores it, which a content file may always write. */
type Stored = { readonly [key: string]: unknown }

/** A link: a path, a URL, or a path or URL with a name and a target. */
export type WrittenLink =
  | string
  | {
      readonly path?: string
      readonly url?: string
      readonly name?: string
      readonly target?: string
    }

/** What a content file writes for a property, by the editor its data type names (story 504). */
export interface WrittenEditors {
  'Umbraco.TextBox': string
  'Umbraco.TextArea': string
  'Umbraco.Plain.String': string
  'Umbraco.EmailAddress': string
  'Umbraco.MarkdownEditor': string
  'Umbraco.RadioButtonList': string
  'Umbraco.RichText': string | Html | { readonly markdown: string } | { readonly markup: string }
  'Umbraco.TrueFalse': boolean
  'Umbraco.Integer': number
  'Umbraco.Decimal': number
  'Umbraco.Slider': number
  'Umbraco.Slider.Range': number
  'Umbraco.DateTime': string
  'Umbraco.DateTimeWithTimeZone': string
  'Umbraco.Tags': string | readonly string[]
  'Umbraco.CheckBoxList': readonly string[]
  'Umbraco.DropDown.Flexible': readonly string[]
  'Umbraco.DropDown.Single': readonly string[]
  'Umbraco.ContentPicker': string
  'Umbraco.DocumentPicker.Multiple': string | readonly string[]
  'Umbraco.MediaPicker3': string | readonly string[] | Stored | readonly Stored[]
  'Umbraco.MediaPicker.Single': string | readonly string[] | Stored | readonly Stored[]
  'Umbraco.ElementPicker': string | readonly string[]
  'Crombolo.FormPicker': string
  /** Handles, or `{ handle, id }` as stored. */
  'Crombolo.Commerce.Products': string | readonly (string | Stored)[]
  'Crombolo.Commerce.Collection': string | Stored
  'Umbraco.MultiUrlPicker': WrittenLink | readonly (WrittenLink | Stored)[]
  'Umbraco.UrlPicker.Single': WrittenLink | readonly (WrittenLink | Stored)[]
}

type ElementOf<B> = B extends { readonly element: infer E } ? E : never
type SettingsTypeOf<B> = B extends { readonly settings: infer S } ? S : never
/** Values inside a block: its element's properties, with no language of their own. */
type BlockValues<T> =
  unknown extends WrittenOfType<T> ? Readonly<Record<string, unknown>> : WrittenOfType<T>
type GridPart<Grid, All> = Grid extends true
  ? {
      readonly columns?: number
      readonly rows?: number
      readonly areas?: readonly { readonly key: string; readonly blocks: readonly All[] }[]
    }
  : unknown
/** One block of each kind a block editor offers, its type imported. */
type WrittenBlockEach<B, Grid, All> = B extends unknown
  ? {
      readonly type: ElementOf<B>
      readonly key?: string
      readonly alias?: string
      readonly values?: BlockValues<ElementOf<B>>
      readonly settings?: [SettingsTypeOf<B>] extends [never]
        ? never
        : {
            readonly type: SettingsTypeOf<B>
            readonly key?: string
            readonly values?: BlockValues<SettingsTypeOf<B>>
          }
    } & GridPart<Grid, All>
  : never
type AnyBlock = {
  readonly type: BlockType
  readonly key?: string
  readonly alias?: string
  readonly values?: Readonly<Record<string, unknown>>
  readonly settings?: {
    readonly type: BlockType
    readonly key?: string
    readonly values?: Readonly<Record<string, unknown>>
  }
  readonly columns?: number
  readonly rows?: number
  readonly areas?: readonly { readonly key: string; readonly blocks: readonly AnyBlock[] }[]
}
type WrittenBlock<D, Grid> = [BlocksOf<D>] extends [never]
  ? AnyBlock
  : WrittenBlockEach<BlocksOf<D>, Grid, WrittenBlockEach<BlocksOf<D>, Grid, AnyBlock>>
type StoredBlocks = { readonly layout: unknown }

/** What a content file writes for a data type, worked out from its editor (story 504). */
export type WrittenOfEditor<D> = D extends { readonly editor: infer E }
  ? E extends 'Umbraco.BlockList'
    ? readonly WrittenBlock<D, false>[] | StoredBlocks
    : E extends 'Umbraco.BlockGrid'
      ? readonly WrittenBlock<D, true>[] | StoredBlocks
      : E extends 'Umbraco.SingleBlock'
        ? WrittenBlock<D, false> | null | StoredBlocks
        : E extends keyof WrittenEditors
          ? WrittenEditors[E]
          : unknown
  : unknown

/**
 * A data type. Its value is worked out from its editor; for an editor that is
 * not known here, say it: `dataType<MyValue>({ … })`.
 */
export function dataType<Value = never, const D extends DataTypeDefinition = DataTypeDefinition>(
  definition: Only<D, DataTypeDefinition>,
): DataType<
  [Value] extends [never] ? ValueOfEditor<D> : Value,
  [Value] extends [never] ? WrittenOfEditor<D> : unknown,
  D['editor']
> {
  return made(definition)
}

/**
 * A form's field that an extension draws and checks, by the extension's id and the field's name,
 * with the settings it takes: `extensionField('acme-forms/postcode', { country: 'AU' })`.
 * See docs/forms.md, "A field from an extension".
 */
export function extensionField<Value extends ExtensionFieldValue = ExtensionFieldValue>(
  _name: `${string}/${string}`,
  _settings?: Readonly<Record<string, string | number | boolean | readonly string[]>>,
): ExtensionField<Value> {
  return { kind: 'extension' }
}

const builtIn = <Value = unknown, Editor extends string = 'not asked'>() =>
  ({ kind: 'data' }) as DataType<
    Value,
    Editor extends keyof WrittenEditors ? WrittenEditors[Editor] : unknown,
    Editor
  >
type Media = Promise<MediaWithCrops | null>
type MediaList = Promise<MediaWithCrops[]>
type MenuItems = BlockListValue<
  BlockItem & { content: PublishedElement; settings: PublishedElement | null }
>

export const label = builtIn()
export const labelInt = builtIn()
export const labelBigInt = builtIn()
export const labelDateTime = builtIn()
export const labelTime = builtIn()
export const labelDecimal = builtIn()
export const labelBytes = builtIn()
export const labelPixels = builtIn()
export const upload = builtIn<string, 'Umbraco.UploadField'>()
export const uploadVideo = builtIn<string, 'Umbraco.UploadField'>()
export const uploadAudio = builtIn<string, 'Umbraco.UploadField'>()
export const uploadArticle = builtIn<string, 'Umbraco.UploadField'>()
export const uploadVectorGraphics = builtIn<string, 'Umbraco.UploadField'>()
export const textarea = builtIn<string, 'Umbraco.TextArea'>()
export const textstring = builtIn<string, 'Umbraco.TextBox'>()
export const richtext = builtIn<string | Promise<string>, 'Umbraco.RichText'>()
export const email = builtIn<string, 'Umbraco.EmailAddress'>()
export const numeric = builtIn<number, 'Umbraco.Integer'>()
export const trueFalse = builtIn<boolean, 'Umbraco.TrueFalse'>()
export const checkboxList = builtIn<string[], 'Umbraco.CheckBoxList'>()
export const dropdown = builtIn<string[], 'Umbraco.DropDown.Single'>()
export const datePicker = builtIn<string, 'Umbraco.DateTime'>()
export const radiobox = builtIn<string, 'Umbraco.RadioButtonList'>()
export const dropdownMultiple = builtIn<string[], 'Umbraco.DropDown.Flexible'>()
export const approvedColor = builtIn<{ value: string; label: string } | null>()
export const datePickerWithTime = builtIn<string, 'Umbraco.DateTime'>()
export const listViewContent = builtIn()
export const listViewMedia = builtIn()
export const tags = builtIn<string[], 'Umbraco.Tags'>()
export const imageCropper = builtIn<ImageCropperValue>()
export const contentPicker = builtIn<PublishedContent | null, 'Umbraco.ContentPicker'>()
export const memberPicker = builtIn<string>()
export const multiUrlPicker = builtIn<Promise<Link[]>, 'Umbraco.MultiUrlPicker'>()
export const mediaPicker = builtIn<Media, 'Umbraco.MediaPicker.Single'>()
export const multipleMediaPicker = builtIn<MediaList, 'Umbraco.MediaPicker3'>()
export const imageMediaPicker = builtIn<Media, 'Umbraco.MediaPicker.Single'>()
export const multipleImageMediaPicker = builtIn<MediaList, 'Umbraco.MediaPicker3'>()
export const dateTimeWithTimeZone = builtIn<unknown, 'Umbraco.DateTimeWithTimeZone'>()
export const menuItems = builtIn<MenuItems>()
export const menuLink = builtIn<Promise<Link[]>, 'Umbraco.UrlPicker.Single'>()
export const keepCopiesFor = builtIn<string[], 'Umbraco.DropDown.Single'>()
/** The form an editor picked, for `<Form>`: the value converter resolves the stored key. */
export const formPicker = builtIn<SchemaForm | PickedForm | null, 'Crombolo.FormPicker'>()
export const fileBody = builtIn()

const shipped = <T>(kind: string) => ({ kind }) as T

/** "Search & sharing": how a page appears in search results and when shared. */
export const seoFields =
  shipped<
    Composition<
      {
        seoTitle?: string
        seoDescription?: string
        seoImage?: Media
        seoCanonical?: string
        seoNoindex?: boolean
        seoSitemapHide?: boolean
      },
      {
        seoTitle?: string
        seoDescription?: string
        seoImage?: WrittenEditors['Umbraco.MediaPicker3']
        seoCanonical?: string
        seoNoindex?: boolean
        seoSitemapHide?: boolean
      }
    >
  >('composition')
/** "Caching": how long copies of a page may be kept. */
export const cacheFields =
  shipped<Composition<{ cacheKeepFor?: string[] }, { cacheKeepFor?: readonly string[] }>>(
    'composition',
  )
export const menu = shipped<BlockType<{ alias?: string; items?: MenuItems }>>('block')
export const menuItem =
  shipped<BlockType<{ link?: Promise<Link[]>; label?: string; children?: MenuItems }>>('block')
/** A content file, served at its name. */
export const fileItem = shipped<PageType<{ body?: unknown }>>('page')
/** A folder of content files. */
export const fileFolder = shipped<PageType>('page')
/** The visitor's cart (story 572), made only on a site that names a shop. */
export const commerceCart = shipped<PageType>('page')
/** A page with every product beneath it (story 570), made only on a site that names a shop. */
export const productCatalogue = shipped<PageType>('page')

export const Folder = shipped<MediaType>('media')
export const Image = shipped<MediaType>('media')
export const File = shipped<MediaType>('media')
export const mediaCacheFields = shipped<MediaType>('media')

// ── A site's set-up (story 502) ─────────────────────────────────────────────

/** A language the site has, from `schema/languages.ts`. */
export interface Language {
  readonly kind: 'language'
}

/** A user group, from `schema/user-groups/` or built in. */
export interface UserGroup {
  readonly kind: 'userGroup'
}

/** `schema/schema.ts`: the schema's version, how URLs are built, the environments. */
export interface SiteSettingsDefinition {
  version: string
  urls?: { hideTopLevel?: boolean }
  environments?: readonly string[]
  /**
   * Written by `crombolo upgrade definitions`: the hash 0.92 stored for these
   * definitions, and theirs now. Once every copy of the site has been upgraded it
   * does nothing, and may be taken out.
   */
  upgradedFrom?: { hash: string; to: string }
}

export interface LanguageDefinition {
  iso: string
  name: string
  default?: boolean
  mandatory?: boolean
  fallback?: Language
}

export interface UserGroupDefinition {
  name: string
  description?: string
  icon?: string
  sections: readonly string[]
  permissions: readonly string[]
  languages: readonly Language[] | 'all'
  /** Whether it changes what every language of a page shares. Unset, each environment says. */
  sharedFields?: boolean
  /** The folder its blueprints start in, such as `'Campaigns'`, or `'all'` or `'none'`. Unset as above. */
  blueprints?: string
  /**
   * The groups whose members choose who is in it, as a getter so that a group may own
   * itself: `get owners() { return [subEditors, editor] }`. The check holds each to being
   * a group; the compiler cannot, or it would go round in a circle.
   */
  // biome-ignore lint/suspicious/noExplicitAny: a typed list here makes a group that owns itself circular
  readonly owners?: any
}

/**
 * @deprecated A webhook is kept in each environment's database (story 708), and a file in
 * `schema/webhooks/` is no longer read: the upgrade moves it in. Kept so an old file still
 * type-checks until it is deleted.
 */
export interface WebhookDefinition {
  key?: string
  name?: string
  description?: string
  url: string
  enabled?: boolean
  events: readonly string[]
  contentTypes?: readonly ContentType<'page' | 'block' | 'composition'>[]
  /** The workflows whose approvals it hears, by alias. */
  workflows?: readonly string[]
  /** Each value is read from the server's environment: `env:NAME`. */
  headers?: Readonly<Record<string, `env:${string}`>>
  payload?: 'minimal' | 'crombolo'
}

/** One hostname, or a path, bound to a page; `${VAR}` in a host is read from the environment. */
export interface DomainDefinition {
  /** A content path (`/`, `/fr`) or a page's key. */
  node: string
  host?: string
  culture?: Language
  defaultCulture?: Language
}

export function siteSettings<const D extends SiteSettingsDefinition>(
  definition: Only<D, SiteSettingsDefinition>,
): SiteSettingsDefinition {
  return made(definition)
}

export function language<const D extends LanguageDefinition>(
  definition: Only<D, LanguageDefinition>,
): Language {
  return made(definition)
}

export function userGroup<const D extends UserGroupDefinition>(
  definition: Only<D, UserGroupDefinition>,
): UserGroup {
  return made(definition)
}

/**
 * @deprecated A webhook is made on each environment (`crombolo webhooks new`, or Settings →
 * Webhooks), and a file in `schema/webhooks/` is no longer read. It does nothing.
 */
export function webhook<const D extends WebhookDefinition>(
  definition: Only<D, WebhookDefinition>,
): WebhookDefinition {
  return made(definition)
}

/** When a field, group or page of a form's file is shown: its rules, on other fields by alias. */
export interface FormConditionDefinition {
  action?: 'show' | 'hide'
  match?: 'all' | 'any'
  rules: readonly { field: string; operator: string; value?: string }[]
}

/** A field of a form: a built-in type, or a bundle's by its name. See docs/forms.md. */
export interface FormFieldDefinition {
  key?: string
  alias: string
  type: string
  caption: string
  helpText?: string
  mandatory?: boolean
  mandatoryMessage?: string
  pattern?: string
  patternMessage?: string
  sensitive?: boolean
  cssClass?: string
  autocomplete?: string
  values?: readonly string[]
  source?: { kind: string; parent: string }
  placeholder?: string
  defaultValue?: string
  content?: string
  maxlength?: number
  rows?: number
  min?: number
  max?: number
  step?: number
  accept?: readonly string[]
  maxSizeKb?: number
  multiple?: boolean
  /** A bundle's field type's settings, as it declares them. */
  settings?: Readonly<Record<string, string | number | boolean | readonly string[]>>
  condition?: FormConditionDefinition
}

export interface FormGroupDefinition {
  caption?: string
  columns?: number
  fields: readonly FormFieldDefinition[]
  condition?: FormConditionDefinition
}

export interface FormPageDefinition {
  caption?: string
  groups: readonly FormGroupDefinition[]
  condition?: FormConditionDefinition
}

/**
 * A built-in handler, or a bundle's by its type. A built-in's settings are camelCase
 * (`replyTo`), and `saveAsContent`'s `contentType` is imported; a bundle's are as it
 * declares them.
 */
export interface FormHandlerDefinition {
  key?: string
  type: string
  name: string
  on?: 'submit' | 'approve'
  // biome-ignore lint/suspicious/noExplicitAny: a bundle declares its own settings
  settings?: Readonly<Record<string, any>>
}

/** `components/forms/<alias>.form.ts`: a form (story 503). See docs/forms.md. */
export interface FormDefinition {
  key?: string
  name: string
  notes?: string
  storeEntries?: boolean
  requiresApproval?: boolean
  stepPages?: boolean
  submitLabel?: string
  nextLabel?: string
  previousLabel?: string
  messageOnSubmit?: string
  redirectTo?: string
  theme?: string
  honeypot?: boolean
  minimumSubmitSeconds?: number
  maxEntries?: number
  since?: string
  pages: readonly FormPageDefinition[]
  /**
   * The handlers, as a getter: `get handlers() { return [ … ] }`. A built-in's or a
   * bundle's is a `FormHandlerDefinition`; the site's own is `{ run: tellCrm, name, on }`,
   * imported from `handlers/`. A getter, and untyped here, because a site handler is
   * typed by the form and the compiler would otherwise go round in a circle; the check
   * holds each to its shape.
   */
  // biome-ignore lint/suspicious/noExplicitAny: a typed list here makes a form and its handlers circular
  readonly handlers?: any
  /** The site's own check, as a getter: `get validator() { return checkContact }`. */
  // biome-ignore lint/suspicious/noExplicitAny: as `handlers`
  readonly validator?: any
}

/** The form as written, its fields' aliases and types kept for `FormEntry<typeof form>`. */
export function form<const D extends FormDefinition>(definition: Only<D, FormDefinition>): D {
  return made<D>(definition)
}

/** One stage of an approval workflow: who approves, how many, and where it goes next. */
export interface WorkflowStageDefinition {
  alias: string
  name?: string
  /** The groups that approve it, by alias: `['legal', 'brand']`. */
  approvers: readonly string[]
  /** `one`, `majority`, `all`, or how many. */
  required?: 'one' | 'majority' | 'all' | number
  /** The stages that follow it, by alias. */
  next?: readonly string[]
  /** `editor`, or an earlier stage's alias. */
  sendBack?: string
  /** Where the designer drew it. */
  position?: { x: number; y: number }
}

/** `components/workflows/<alias>.ts`: an approval workflow (story 503). See docs/workflows.md. */
export interface WorkflowDefinition {
  key?: string
  name: string
  appliesTo?: {
    /** Branch roots, by key. */
    branches?: readonly string[]
    contentTypes?: readonly ContentType<'page' | 'block' | 'composition'>[]
    /** Everything of a kind, beside the pages it covers (story 673). */
    kinds?: readonly ('media' | 'library' | 'types' | 'settings')[]
  }
  /** Whether a publisher may choose to skip it, each time (story 671); off unless set. */
  publishersMaySkip?: boolean
  /** No longer read (story 692): a waiting workspace is read only, so nothing is saved into it. */
  onEdit?: 'withdraw' | 'approve-latest' | 'lock' | 'lock-after-first-approval'
  selfApproval?: 'refused' | 'allowed' | 'automatic'
  comments?: 'optional' | 'on-send-back' | 'always'
  unpublish?: boolean
  onChange?: 'keep' | 'restart' | 'withdraw'
  scheduling?: boolean
  /** False turns it off on its own, so it covers nothing (story 687); on unless set. */
  enabled?: boolean
  stages: readonly WorkflowStageDefinition[]
}

export function workflow<const D extends WorkflowDefinition>(
  definition: Only<D, WorkflowDefinition>,
): WorkflowDefinition {
  return made(definition)
}

/** `domains.ts`, at the site's root: which hostnames reach which page. */
export function siteDomains(domains: readonly DomainDefinition[]): readonly DomainDefinition[] {
  return domains
}

const group = () => ({ kind: 'userGroup' }) as UserGroup
export const admin = group()
export const editor = group()
export const writer = group()
export const translator = group()
export const sensitiveData = group()
