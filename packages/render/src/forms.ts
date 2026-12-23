/**
 * Rendering a form definition to HTML.
 *
 * Built with `element()` rather than JSX syntax: `jsxImportSource` is `@crombolo/crombolo`,
 * which depends on this package, so a `.tsx` file here would be a cycle.
 *
 * Progressive enhancement is the baseline. The form is a real
 * `<form method="post">` that works with no JavaScript: conditional fields are
 * all present in the markup, hidden when the current answers hide them, and
 * carry their condition as data so a script can reveal them without a round
 * trip. The server re-evaluates every condition anyway (`form-submissions.ts`),
 * so what a script does to the DOM can only change what a visitor sees.
 *
 * Theming is composition, not directories. `components` overrides the renderer
 * for a field type, and a site that wants different markup altogether writes it
 * from the definition — which is three lines of TSX and needs nothing from here.
 * `docs/forms.md` says why this diverges from Umbraco's theme folders.
 */
import {
  allFormFields,
  BUILT_IN_FORM_TYPES,
  type BuiltInFormFieldType,
  choiceOptions,
  FORM_HONEYPOT_FIELD,
  FORM_LIBRARY_FIELD,
  FORM_RENDERED_FIELD,
  FORM_TOKEN_FIELD,
  type FormFieldError,
  type FormFieldType,
  type FormSubmissionState,
  type FormTypes,
  formFieldType,
  formTokenSubject,
  isBuiltInFieldType,
  isShown,
  type PickedForm,
  type SchemaForm,
  type SchemaFormField,
  type SchemaFormGroup,
  type SchemaFormPage,
  type SubmittedValues,
} from '@crombolo/core'
import { formComponentLoader } from './context.ts'
import { drawPicked, type FormValuesGiven } from './form-component.ts'
import { RawHtml } from './html.ts'
import { type Child, element, Fragment, type Html } from './jsx-runtime.ts'

/** Where a submission is posted; the form's key is the only identifier it needs. */
export const FORM_SUBMIT_PATH = '/crombolo/forms'

/**
 * How a rendered form gets its signed token.
 *
 * Process-wide rather than a prop or a context: the signing key is one
 * immutable value per process, so there is no per-request state to interleave,
 * and threading it through every view that draws a form would be noise. The
 * server sets this once at boot; without it a form renders with no token, which
 * is what a unit test sees and what the endpoint then refuses.
 */
let signer: ((formKey: string, renderedAt: number) => string) | undefined

export function setFormTokenSigner(
  sign: ((formKey: string, renderedAt: number) => string) | undefined,
): void {
  signer = sign
}

/**
 * The field types a wired bundle adds, and how each draws itself. Process-wide
 * for the reason the signer is: bundles are wired once per process, at boot.
 * A site's own `components` still wins over a bundle's renderer.
 */
let registered: { types: FormTypes; renderers: ReadonlyMap<string, FormFieldRenderer> } = {
  types: BUILT_IN_FORM_TYPES,
  renderers: new Map(),
}

export function setFormFieldTypes(
  types: FormTypes,
  renderers: ReadonlyMap<string, FormFieldRenderer>,
): void {
  registered = { types, renderers }
}

export const formAction = (form: SchemaForm): string =>
  `${FORM_SUBMIT_PATH}/${encodeURIComponent(form.key ?? form.alias)}`

export interface FormFieldRenderProps {
  field: SchemaFormField
  /** What this field currently holds, after a failed submission or from a default. */
  values: string[]
  /** The message for this field, when the last submission failed on it. */
  error: string | undefined
  /** The input's `id`, already unique within the form. */
  id: string
  /** The name to post under, which is the field's alias. */
  name: string
  /**
   * Whether the current answers show this field.
   *
   * A renderer must not mark a hidden field `required`: a browser with no
   * JavaScript would then refuse to submit the form over a field nobody can
   * see. `mandatory && shown` is the rule, and the server validates the real
   * one anyway.
   */
  shown: boolean
}

export type FormFieldRenderer = (props: FormFieldRenderProps) => Child

export type FormFieldComponents = Partial<Record<FormFieldType, FormFieldRenderer>>

export interface FormProps {
  /** What a `formPicker` property holds: a form of `components/forms/`, or a form's file's definition. */
  form: SchemaForm | PickedForm | null | undefined
  /** Defaults to this form's own endpoint. */
  action?: string
  /** The signed token the endpoint checks; omitted only in tests. */
  token?: string
  /** When the form was rendered, for the timing guard. Defaults to now. */
  renderedAt?: number
  /**
   * What the page hands the form an editor picked, by name (story 749): `{ button: 'Send' }`. For
   * a form's file's definition, the answers to show again after a refused submission.
   */
  values?: FormValuesGiven | SubmittedValues
  errors?: readonly FormFieldError[]
  /** @deprecated Draw a field's input in the form's component (story 096). */
  components?: FormFieldComponents
  /** Shown in place of the form, after a submission it accepted. */
  message?: string
  /**
   * What just happened to a submission, as the page received it. Used only when
   * its key matches this form, so two forms on one page do not show each
   * other's errors. `values`, `errors` and `message` override it when given.
   */
  submission?: FormSubmissionState
  /** @deprecated Change the form's markup in its component (story 096). */
  className?: string
  /**
   * The component that lays the form out, in place of the one found by its alias
   * (`components/forms/<alias>.tsx`) or `components/forms/default.tsx`.
   */
  layout?: FormLayoutComponent
  /** Props of the template's own, handed to the form's component beside its parts. */
  layoutProps?: Record<string, unknown>
}

const attrs = (record: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record))
    if (value !== undefined && value !== null && value !== false) out[key] = value
  return out
}

const first = (values: readonly string[]): string => values[0] ?? ''

const checked = (values: readonly string[]): boolean =>
  values.some((value) => value === 'true' || value === 'on' || value === '1')

/** The input types that are a plain `<input>` differing only by `type`. */
const INPUT_TYPES: Partial<Record<BuiltInFormFieldType, string>> = {
  shortAnswer: 'text',
  email: 'email',
  number: 'number',
  date: 'date',
  hidden: 'hidden',
}

function textInput({ field, values, id, name, error, shown }: FormFieldRenderProps): Child {
  return element(
    'input',
    attrs({
      type: INPUT_TYPES[field.type as BuiltInFormFieldType] ?? 'text',
      id,
      name,
      value: first(values),
      required: (field.mandatory && shown) || undefined,
      placeholder: field.placeholder,
      maxlength: field.maxlength,
      min: field.min,
      max: field.max,
      step: field.step,
      autocomplete: field.autocomplete,
      // The browser's own pattern check, with the server's as the authority.
      pattern: field.pattern,
      'aria-invalid': error ? 'true' : undefined,
      'aria-describedby': describedBy(field, id, error),
    }),
  )
}

const describedBy = (
  field: SchemaFormField,
  id: string,
  error: string | undefined,
): string | undefined => {
  const ids = [field.helpText ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean)
  return ids.length > 0 ? ids.join(' ') : undefined
}

const DEFAULTS: Record<BuiltInFormFieldType, FormFieldRenderer> = {
  shortAnswer: textInput,
  email: textInput,
  number: textInput,
  date: textInput,
  hidden: textInput,

  longAnswer: ({ field, values, id, name, error, shown }) =>
    element(
      'textarea',
      attrs({
        id,
        name,
        rows: field.rows ?? 4,
        required: (field.mandatory && shown) || undefined,
        placeholder: field.placeholder,
        maxlength: field.maxlength,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': describedBy(field, id, error),
        children: first(values),
      }),
    ),

  checkbox: ({ field, values, id, name, error, shown }) =>
    element(
      'input',
      attrs({
        type: 'checkbox',
        id,
        name,
        value: 'true',
        checked: checked(values) || undefined,
        required: (field.mandatory && shown) || undefined,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': describedBy(field, id, error),
      }),
    ),

  // Consent reads as a checkbox whose label is the caption, because the wording
  // of the consent *is* the question.
  dataConsent: ({ field, values, id, name, error, shown }) =>
    element(
      'input',
      attrs({
        type: 'checkbox',
        id,
        name,
        value: 'true',
        checked: checked(values) || undefined,
        required: (field.mandatory && shown) || undefined,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': describedBy(field, id, error),
      }),
    ),

  dropdown: ({ field, values, id, name, error, shown }) =>
    element(
      'select',
      attrs({
        id,
        name,
        required: (field.mandatory && shown) || undefined,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': describedBy(field, id, error),
        children: [
          // An empty first option, so a mandatory dropdown starts unanswered
          // rather than silently defaulting to whatever is first.
          field.mandatory || first(values) === ''
            ? element('option', { value: '', children: field.placeholder ?? '' })
            : null,
          ...choiceOptions(field).map((option) =>
            element(
              'option',
              attrs({
                value: option.value,
                selected: option.value === first(values) || undefined,
                children: option.label,
              }),
            ),
          ),
        ],
      }),
    ),

  singleChoice: ({ field, values, id, name, shown }) =>
    element('div', {
      class: 'crombolo-form__choices',
      role: 'radiogroup',
      children: choiceOptions(field).map((option, index) =>
        element('label', {
          class: 'crombolo-form__choice',
          children: [
            element(
              'input',
              attrs({
                type: 'radio',
                id: `${id}-${index}`,
                name,
                value: option.value,
                checked: option.value === first(values) || undefined,
                required: (field.mandatory && shown) || undefined,
              }),
            ),
            element('span', { children: option.label }),
          ],
        }),
      ),
    }),

  multipleChoice: ({ field, values, id, name }) =>
    element('div', {
      class: 'crombolo-form__choices',
      children: choiceOptions(field).map((option, index) =>
        element('label', {
          class: 'crombolo-form__choice',
          children: [
            element(
              'input',
              attrs({
                type: 'checkbox',
                id: `${id}-${index}`,
                name,
                value: option.value,
                checked: values.includes(option.value) || undefined,
              }),
            ),
            element('span', { children: option.label }),
          ],
        }),
      ),
    }),

  fileUpload: ({ field, id, name, error, shown }) =>
    element(
      'input',
      attrs({
        type: 'file',
        id,
        name,
        multiple: field.multiple || undefined,
        accept: field.accept.length > 0 ? field.accept.join(',') : undefined,
        required: (field.mandatory && shown) || undefined,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': describedBy(field, id, error),
      }),
    ),

  // Presentational: the content comes from the schema file, which a developer
  // wrote and a deploy reviewed, so it is emitted as the markup it is.
  titleAndDescription: ({ field }) =>
    element(Fragment, {
      children: [
        element('h3', { class: 'crombolo-form__title', children: field.caption }),
        field.content
          ? element('div', {
              class: 'crombolo-form__description',
              setInnerHTML: { __html: field.content, dangerously: true },
            })
          : null,
      ],
    }),

  richText: ({ field }) =>
    element('div', {
      class: 'crombolo-form__richtext',
      setInnerHTML: { __html: field.content ?? '', dangerously: true },
    }),
}

/** Which renderer draws a field: the site's override, else the built-in one. */
export function rendererFor(
  type: FormFieldType,
  components: FormFieldComponents | undefined,
): FormFieldRenderer | undefined {
  return (
    components?.[type] ??
    registered.renderers.get(type) ??
    (isBuiltInFieldType(type) ? DEFAULTS[type] : undefined)
  )
}

interface DrawOptions {
  values: SubmittedValues
  errors: readonly FormFieldError[]
  components: FormFieldComponents | undefined
  idPrefix: string
  /** For the check: a type no wired bundle draws is drawn as a plain input, so it can be placed. */
  anyType?: boolean
}

const asHtml = (child: Child): RawHtml =>
  child instanceof RawHtml ? child : element(Fragment, { children: child })

/**
 * One field of a form, as a form's component is handed it (story 096): the whole field
 * as markup, so `{fields.email}` draws it, and each of its parts, so a component can lay
 * it out in part or draw its own input.
 */
export class FormFieldPart extends RawHtml {
  /** The field as the form defines it. */
  readonly field: SchemaFormField
  /** The input's `id`, unique within the form. */
  readonly id: string
  /** The name its value is posted under: the field's alias. */
  readonly name: string
  /** What the field holds now, after a failed submission or from its default. */
  readonly values: readonly string[]
  /** `values`' first, for a field that holds one. */
  readonly answer: string
  /** A choice field's options. */
  readonly choices: readonly { value: string; label: string }[]
  /** A bundle field type's settings. */
  readonly settings: Readonly<Record<string, unknown>>
  /** Whether the current answers show it; a hidden field must not be marked `required`. */
  readonly shown: boolean
  /** The last submission's message for it. */
  readonly message: string | undefined
  readonly label: RawHtml | null
  readonly help: RawHtml | null
  /** The input itself: the built-in one, or a bundle field type's. */
  readonly input: RawHtml
  readonly error: RawHtml | null

  constructor(whole: RawHtml, parts: Omit<FormFieldPart, 'answer' | keyof RawHtml>) {
    super(whole.value)
    this.field = parts.field
    this.id = parts.id
    this.name = parts.name
    this.values = parts.values
    this.answer = first(parts.values)
    this.choices = parts.choices
    this.settings = parts.settings
    this.shown = parts.shown
    this.message = parts.message
    this.label = parts.label
    this.help = parts.help
    this.input = parts.input
    this.error = parts.error
  }
}

function fieldPart(field: SchemaFormField, options: DrawOptions): FormFieldPart | null {
  const info =
    formFieldType(field.type, registered.types) ??
    (options.anyType ? { presentational: false } : undefined)
  if (!info) return null
  const renderer =
    rendererFor(field.type, options.components) ?? (options.anyType ? textInput : undefined)
  if (!renderer) return null

  const id = `${options.idPrefix}-${field.alias}`
  const message = options.errors.find((candidate) => candidate.field === field.alias)?.message
  const values = options.values[field.alias] ?? (field.defaultValue ? [field.defaultValue] : [])
  // A conditional field is always in the markup: a script needs something to
  // reveal, and a visitor without one gets the server's answer on submit.
  const shown = isShown(field.condition, options.values)
  const input = asHtml(renderer({ field, values, error: message, id, name: field.alias, shown }))
  const parts = {
    field,
    id,
    name: field.alias,
    values,
    choices: choiceOptions(field),
    settings: field.settings ?? {},
    shown,
    message,
    label: null as RawHtml | null,
    help: null as RawHtml | null,
    input,
    error: null as RawHtml | null,
  }

  if (field.type === 'hidden' || info.presentational) return new FormFieldPart(input, parts)

  const classes = ['crombolo-form__field', `crombolo-form__field--${field.type}`]
  if (field.cssClass) classes.push(field.cssClass)
  if (message) classes.push('crombolo-form__field--invalid')

  parts.label = element('label', {
    class: 'crombolo-form__label',
    for: id,
    children: [
      field.caption,
      field.mandatory
        ? element('span', {
            class: 'crombolo-form__required',
            'aria-hidden': 'true',
            children: '*',
          })
        : null,
    ],
  })
  parts.help = field.helpText
    ? element('p', { class: 'crombolo-form__help', id: `${id}-help`, children: field.helpText })
    : null
  parts.error = message
    ? element('p', {
        class: 'crombolo-form__error',
        id: `${id}-error`,
        role: 'alert',
        children: message,
      })
    : null

  const whole = element(
    'div',
    attrs({
      class: classes.join(' '),
      hidden: shown ? undefined : true,
      'data-field': field.alias,
      'data-condition': field.condition ? JSON.stringify(field.condition) : undefined,
      // So the script can put `required` back when it reveals the field; the
      // markup could not carry it without breaking a no-JavaScript submit.
      'data-required': field.mandatory && !shown ? 'true' : undefined,
      children: [parts.label, parts.help, input, parts.error],
    }),
  )
  return new FormFieldPart(whole, parts)
}

function groupFrame(group: SchemaFormGroup, shown: boolean, children: Child): RawHtml {
  const classes = ['crombolo-form__group']
  if (group.columns > 1) classes.push(`crombolo-form__group--columns-${group.columns}`)
  return element(
    'div',
    attrs({
      class: classes.join(' '),
      hidden: shown ? undefined : true,
      'data-condition': group.condition ? JSON.stringify(group.condition) : undefined,
      style: group.columns > 1 ? `--crombolo-form-columns:${group.columns}` : undefined,
      children: [
        group.caption
          ? element('legend', { class: 'crombolo-form__group-caption', children: group.caption })
          : null,
        children,
      ],
    }),
  )
}

function pageFrame(page: SchemaFormPage, index: number, shown: boolean, children: Child): RawHtml {
  return element(
    'fieldset',
    attrs({
      class: 'crombolo-form__page',
      'data-page': index,
      hidden: shown ? undefined : true,
      'data-condition': page.condition ? JSON.stringify(page.condition) : undefined,
      children: [
        page.caption
          ? element('legend', { class: 'crombolo-form__page-caption', children: page.caption })
          : null,
        children,
      ],
    }),
  )
}

function renderPage(page: SchemaFormPage, index: number, options: DrawOptions): Child {
  return pageFrame(
    page,
    index,
    isShown(page.condition, options.values),
    page.groups.map((group) =>
      groupFrame(
        group,
        isShown(group.condition, options.values),
        group.fields.map((field) => fieldPart(field, options)),
      ),
    ),
  )
}

/** A group of a form, as a form's component is handed it: draw it with `<FormGroup>`. */
export interface FormGroupPart {
  readonly group: SchemaFormGroup
  readonly caption: string | undefined
  readonly columns: number
  readonly shown: boolean
  /** Every field of the group, in order: reading it places them all. */
  readonly fields: RawHtml
}

/** A page of a form, as a form's component is handed it: draw it with `<FormPage>`. */
export interface FormPagePart {
  readonly page: SchemaFormPage
  readonly index: number
  readonly caption: string | undefined
  readonly shown: boolean
  readonly groups: readonly FormGroupPart[]
}

type AliasOfField<X> = X extends { alias: infer A extends string } ? A : never
type AliasOfGroup<G> = G extends { fields: readonly (infer X)[] } ? AliasOfField<X> : never
type AliasOfPage<P> = P extends { groups: readonly (infer G)[] } ? AliasOfGroup<G> : never

/** Every field alias of a form, from its file's `typeof` (story 096). */
export type FormFieldAlias<F> = F extends { pages: readonly (infer P)[] } ? AliasOfPage<P> : never

/**
 * What a form's component is given (story 096), typed from the form's file:
 * `FormLayoutProps<typeof contactUs>`. A field the form does not have is a compile error.
 */
export interface FormLayoutProps<F = SchemaForm> {
  /** The form, its words as a Library form sets them where it is one. */
  form: SchemaForm
  /** Each field by its alias: the whole field, and its parts. */
  fields: { readonly [A in FormFieldAlias<F>]: FormFieldPart }
  pages: readonly FormPagePart[]
  /** The form's buttons: Submit, and Back and Next where it steps through its pages. */
  submit: RawHtml
  /** A Library form's heading and introduction. */
  library: { heading?: string; introduction?: RawHtml } | undefined
}

/** A form's component: `components/forms/<alias>.tsx`, or `forms/default.tsx` for any form. */
export type FormLayoutComponent = (props: FormLayoutProps & Record<string, unknown>) => Child

const DRAWING = Symbol('crombolo.form-drawing')

/** What a form's component drew: which fields, pages and whether its buttons. */
interface Drawing {
  fields: Set<string>
  pages: Set<number>
  submit: boolean
  /** Aliases read from `fields` that the form does not have, when checking. */
  unknown: Set<string>
}

function drawingOf(part: FormPagePart | FormGroupPart): Drawing | undefined {
  return (part as unknown as Record<symbol, Drawing | undefined>)[DRAWING]
}

/** A form's page, drawn by its component: the page the steps show one at a time. */
export function FormPage(props: { page: FormPagePart; children?: Child }): RawHtml {
  drawingOf(props.page)?.pages.add(props.page.index)
  return pageFrame(props.page.page, props.page.index, props.page.shown, props.children)
}

/** A form's group, drawn by its component: its caption, columns and condition. */
export function FormGroup(props: { group: FormGroupPart; children?: Child }): RawHtml {
  return groupFrame(props.group.group, props.group.shown, props.children)
}

function layoutParts(
  form: SchemaForm,
  options: DrawOptions,
  submit: RawHtml,
  drawing: Drawing,
): FormLayoutProps {
  const all = new Map<string, FormFieldPart>()
  for (const field of allFormFields(form)) {
    const part = fieldPart(field, options)
    if (part) all.set(field.alias, part)
  }
  const fields: Record<string, FormFieldPart> = {}
  for (const [alias, part] of all)
    Object.defineProperty(fields, alias, {
      enumerable: true,
      get: () => {
        drawing.fields.add(alias)
        return part
      },
    })
  const pages = form.pages.map((page, index): FormPagePart => {
    const groups = page.groups.map((group): FormGroupPart => {
      const part = {
        group,
        caption: group.caption,
        columns: group.columns,
        shown: isShown(group.condition, options.values),
      } as FormGroupPart
      Object.defineProperty(part, 'fields', {
        enumerable: true,
        get: () => {
          for (const field of group.fields) drawing.fields.add(field.alias)
          return element(Fragment, { children: group.fields.map((field) => all.get(field.alias)) })
        },
      })
      return part
    })
    const part = {
      page,
      index,
      caption: page.caption,
      shown: isShown(page.condition, options.values),
      groups,
    }
    Object.defineProperty(part, DRAWING, { value: drawing })
    return part
  })
  const watched = options.anyType
    ? new Proxy(fields, {
        get(target, key, receiver) {
          if (typeof key === 'string' && !(key in target) && !NOT_ALIASES.has(key))
            drawing.unknown.add(key)
          return Reflect.get(target, key, receiver)
        },
      })
    : fields
  const parts = {
    form,
    fields: watched,
    pages,
    library: libraryWords(form),
  } as unknown as FormLayoutProps
  Object.defineProperty(parts, 'submit', {
    enumerable: true,
    get: () => {
      drawing.submit = true
      return submit
    },
  })
  return parts
}

function libraryWords(form: SchemaForm): FormLayoutProps['library'] {
  const library = form.library
  if (!library) return undefined
  return {
    heading: library.heading,
    introduction: library.introduction ? new RawHtml(library.introduction) : undefined,
  }
}

/** What a form's component draws, and the fields, pages and buttons it leaves out. */
function drawWith(
  component: FormLayoutComponent,
  form: SchemaForm,
  options: DrawOptions,
  submit: RawHtml,
  extra: Record<string, unknown> = {},
): { html: RawHtml; drawing: Drawing } {
  const drawing: Drawing = {
    fields: new Set(),
    pages: new Set(),
    submit: false,
    unknown: new Set(),
  }
  const parts = layoutParts(form, options, submit, drawing)
  // Copied as they are, getters and all: spreading would read every part and mark it placed.
  const props = Object.defineProperties({ ...extra }, Object.getOwnPropertyDescriptors(parts))
  const drawn = component(props as FormLayoutProps & Record<string, unknown>)
  if (drawn instanceof Promise)
    throw new Error(
      `The component of the form '${form.alias}' is async. A form's component draws at once: read what it needs before the page renders.`,
    )
  return { html: asHtml(drawn), drawing }
}

/** What a probe of an object reads that is no field's alias. */
const NOT_ALIASES = new Set(['then', 'toJSON', 'constructor', '$$typeof', 'valueOf', 'toString'])

const CHECKING = (form: SchemaForm): DrawOptions => ({
  values: {},
  errors: [],
  components: undefined,
  idPrefix: `form-${form.alias}`,
  anyType: true,
})

/** A field a component must place, since a form cannot be sent without it: a required one. */
const mustPlace = (field: SchemaFormField): boolean => field.mandatory

/**
 * Whether a form's component draws what it must (story 096): every required field, and
 * every page with `<FormPage>` where the form steps through its pages. Rendered with no
 * answers, as a visitor first sees it. Messages, none when it does.
 */
export function formComponentProblems(
  form: SchemaForm,
  component: FormLayoutComponent,
  options: { own?: boolean } = {},
): string[] {
  let drawing: Drawing
  try {
    drawing = drawWith(component, form, CHECKING(form), new RawHtml('')).drawing
  } catch (error) {
    return [`It fails to draw the form '${form.alias}': ${(error as Error).message}`]
  }
  const problems = allFormFields(form)
    .filter((field) => mustPlace(field) && !drawing.fields.has(field.alias))
    .map(
      (field) =>
        `It does not place '${field.alias}', which the form '${form.alias}' requires, so the form could not be sent.`,
    )
  // default.tsx may test for a field some forms have; a form's own component may not.
  if (options.own)
    for (const alias of drawing.unknown)
      problems.push(`It names the field '${alias}', which the form '${form.alias}' does not have.`)
  if (form.stepPages === true && form.pages.length > 1)
    for (const [index] of form.pages.entries())
      if (!drawing.pages.has(index))
        problems.push(
          `The form '${form.alias}' steps through its pages, and it does not draw page ${index + 1} with <FormPage>.`,
        )
  return problems
}

/** The fields of a form a component places, by alias: what the designer checks a required field against. */
export function formComponentPlaces(
  form: SchemaForm,
  component: FormLayoutComponent,
): string[] | undefined {
  try {
    return [...drawWith(component, form, CHECKING(form), new RawHtml('')).drawing.fields]
  } catch {
    return undefined
  }
}

const warned = new Set<string>()

function deprecated(prop: string): void {
  if (warned.has(prop)) return
  warned.add(prop)
  console.warn(
    `<Form ${prop}> is deprecated and will be removed: change a form's markup in its component, components/forms/<alias>.tsx, or in components/forms/default.tsx for every form (docs/forms.md, "Rendering").`,
  )
}

/**
 * A form, as HTML.
 *
 * Every page is rendered into one form. With `step-pages` the script shows one
 * at a time and checks each on the server before the next; answers stay in the
 * form, uploads included, until the one submission at the end.
 */
export function Form(
  props: FormProps & { form: SchemaForm | null | undefined; values?: SubmittedValues },
): RawHtml
/** A form an editor picked, drawn as its component draws it, with what the page hands it. */
export function Form(props: FormProps): Html
export function Form(props: FormProps): Html {
  const form = props.form
  if (!form) return new RawHtml('')
  if (!('pages' in form)) return drawPicked(form, props.values as FormValuesGiven | undefined)
  // Only this form's own submission: a page with two forms must not show the
  // other one's errors, and its key and Library form are what tell them apart.
  const mine =
    props.submission &&
    props.submission.formKey === (form.key ?? form.alias) &&
    props.submission.libraryKey === form.library?.key
      ? props.submission
      : undefined
  const accepted = props.message ?? mine?.message
  if (accepted !== undefined)
    return element('div', {
      class: 'crombolo-form crombolo-form--submitted',
      role: 'status',
      children: accepted,
    })

  // A page that may be given either kind of form hands values to both; those are no answers.
  const typed = Object.entries(props.values ?? {}).filter(([, value]) => Array.isArray(value))
  const values =
    typed.length > 0 ? (Object.fromEntries(typed) as SubmittedValues) : (mine?.values ?? {})
  const errors = props.errors ?? mine?.errors ?? []
  const idPrefix = `form-${form.alias}`
  if (props.components) deprecated('components')
  if (props.className) deprecated('className')
  const options: DrawOptions = { values, errors, components: props.components, idPrefix }
  const hasUpload = form.pages.some((page) =>
    page.groups.some((group) => group.fields.some((field) => field.type === 'fileUpload')),
  )

  const classes = ['crombolo-form']
  if (form.theme) classes.push(`crombolo-form--${form.theme}`)
  if (props.className) classes.push(props.className)

  const key = form.key ?? form.alias
  let stepped = form.stepPages === true && form.pages.length > 1
  const renderedAt = props.renderedAt ?? Date.now()
  const library = form.library
  const token = props.token ?? signer?.(formTokenSubject(key, library?.key), renderedAt)

  const buttons = element('div', {
    class: 'crombolo-form__actions',
    children: [
      // Hidden until the script takes over: without it every page shows
      // and the form submits in one go, so these would do nothing.
      stepped
        ? element('button', {
            type: 'button',
            class: 'crombolo-form__back',
            'data-step': 'back',
            hidden: true,
            children: form.previousLabel ?? 'Back',
          })
        : null,
      stepped
        ? element('button', {
            type: 'button',
            class: 'crombolo-form__next',
            'data-step': 'next',
            hidden: true,
            children: form.nextLabel ?? 'Next',
          })
        : null,
      element('button', {
        type: 'submit',
        class: 'crombolo-form__submit',
        children: form.submitLabel ?? 'Submit',
      }),
    ],
  })

  const component =
    props.layout ?? (formComponentLoader()?.(form.alias) as FormLayoutComponent | undefined)
  let body: Child
  let after: Child = null
  if (component) {
    const { html, drawing } = drawWith(component, form, options, buttons, props.layoutProps)
    body = html
    // The safety net: a required field the component leaves out, as an editor may add one
    // in production, and a hidden one, which carries a value nobody sees.
    const missing = allFormFields(form)
      .filter(
        (field) =>
          (mustPlace(field) || field.type === 'hidden') && !drawing.fields.has(field.alias),
      )
      .map((field) => fieldPart(field, options))
    // Steps need every page drawn with <FormPage>; without them the form shows at once.
    if (stepped && form.pages.some((_, index) => !drawing.pages.has(index))) stepped = false
    after = [missing, drawing.submit ? null : buttons]
  }

  return element(
    'form',
    attrs({
      method: 'post',
      action: props.action ?? formAction(form),
      // Only when there is a file to carry: urlencoded bodies are smaller and
      // every other field posts fine without it.
      enctype: hasUpload ? 'multipart/form-data' : undefined,
      class: classes.join(' '),
      'data-form': form.alias,
      'data-step-pages': stepped ? 'true' : undefined,
      novalidate: undefined,
      children: [
        !component && library?.heading
          ? element('h2', { class: 'crombolo-form__heading', children: library.heading })
          : null,
        !component && library?.introduction
          ? element('div', {
              class: 'crombolo-form__introduction',
              children: new RawHtml(library.introduction),
            })
          : null,
        errors.length > 0
          ? element('div', {
              class: 'crombolo-form__summary',
              role: 'alert',
              children: element('ul', {
                children: errors.map((error) => element('li', { children: error.message })),
              }),
            })
          : null,
        component
          ? [body, after]
          : form.pages.map((page, index) => renderPage(page, index, options)),
        token ? element('input', { type: 'hidden', name: FORM_TOKEN_FIELD, value: token }) : null,
        library
          ? element('input', { type: 'hidden', name: FORM_LIBRARY_FIELD, value: library.key })
          : null,
        element('input', {
          type: 'hidden',
          name: FORM_RENDERED_FIELD,
          value: String(renderedAt),
        }),
        // The honeypot: off-screen rather than `hidden`, because a bot that
        // skips hidden inputs would skip this one too. `autocomplete=off` and a
        // tab stop of -1 keep a real browser out of it.
        form.honeypot
          ? element('div', {
              class: 'crombolo-form__honeypot',
              'aria-hidden': 'true',
              style: 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden',
              children: element('input', {
                type: 'text',
                name: FORM_HONEYPOT_FIELD,
                value: '',
                tabindex: '-1',
                autocomplete: 'off',
              }),
            })
          : null,
        component ? null : buttons,
      ],
    }),
  )
}
