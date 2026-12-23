/**
 * A form as a component over a type and an action (story 741): `defineForm`, and
 * `<FormStep>` for one drawn in steps. `docs/forms.md`, "A form as a component".
 *
 * What a form says is not taken from the call: the server read it from the form's file,
 * and hands it over by that file. Only the markup and the action's function are the call's.
 */
import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTIONS_PATH,
  type ActionForm,
  KEEP_ENTRIES_ACTION,
} from '@crombolo/common'
import {
  type AskedField,
  type ChoiceOption,
  FORM_HONEYPOT_FIELD,
  type FormInput,
  fieldsThatApply,
  isTicked,
  type SiteForm,
  type SiteForms,
  type SubmittedValues,
  withFieldChoices,
  withFieldWords,
} from '@crombolo/core'
import {
  actionFormFields,
  actionIdFor,
  currentCulture,
  type FormsInScope,
  formComponentLoader,
  formsInScope,
  OutsidePageError,
} from './context.ts'
import { formActionProblem } from './form-action.ts'
import { RawHtml } from './html.ts'
import { type Child, element, Fragment, type Html, isPromise, jsx } from './jsx-runtime.ts'

/** What the call says, of which only these are used as a page renders. */
export interface FormDefined {
  name: string
  action?: unknown
}

/** That a form was sent, and what its action said. */
export interface FormSent {
  message?: string
}

/** The form's button: `{submit}`, or `{submit('Send')}` for words of its own. */
export type FormSubmit = RawHtml & ((words?: Child) => Html)

/** What a form's markup is given: its fields by name, its button, and whether it was sent. */
export interface FormMarkupProps<Names extends string = string> {
  fields: { readonly [Name in Names]: FormField }
  submit: FormSubmit
  /** Set on the page a sent form returns to, for its thank-you. */
  sent: FormSent | undefined
}

export type FormMarkup<Names extends string = string> = (props: FormMarkupProps<Names>) => Child

/** A form, drawn as any component is: `<TableBookings />`. */
export type FormComponent = (props: Record<never, never>) => Html

interface Defined {
  definition: FormDefined
  markup: FormMarkup | undefined
  /** Its file under `components/`, once the views it is one of are loaded. */
  file?: string
}

/** On the function itself, so that two copies of this module read one another's forms. */
const DEFINED = Symbol.for('crombolo.form')

const definedOf = (component: unknown): Defined | undefined =>
  typeof component === 'function' ? (component as { [DEFINED]?: Defined })[DEFINED] : undefined

/** Whether a component is a form made by `defineForm`. */
export const isDefinedForm = (component: unknown): boolean => definedOf(component) !== undefined

/** The action a form made by `defineForm` is given; undefined where it has none. */
export const actionOfForm = (component: unknown): unknown => definedOf(component)?.definition.action

/** Records which file a form was loaded from, which is how what it says is found. */
export function rememberFormFile(component: unknown, file: string): void {
  const defined = definedOf(component)
  if (defined) defined.file = file
}

/** A form: its name, its type, its action, and the markup that draws it. */
export function defineForm(definition: FormDefined, markup?: FormMarkup): FormComponent {
  const defined: Defined = { definition, markup }
  const component: FormComponent = () => drawInPage(defined)
  Object.defineProperty(component, 'name', { value: 'Form' })
  return Object.assign(component, { [DEFINED]: defined })
}

// ------------------------------------------------------------------ signing

/** Signs a form beside the field that says where it was drawn, so that neither goes with another. */
export type ActionFormSigner = (form: ActionForm, place: string | undefined) => string

let signer: ActionFormSigner | undefined

/** How a drawn form's field is signed: one key for each process, given once as it starts. */
export function setActionFormSigner(sign: ActionFormSigner | undefined): void {
  signer = sign
}

// ------------------------------------------------------------------ one field

const attrs = (record: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(record).filter(
      ([, value]) => value !== undefined && value !== null && value !== false,
    ),
  )

interface Drawing {
  field: AskedField
  id: string
  values: readonly string[]
  message: string | undefined
  shown: boolean
  /** On the input itself where it is drawn apart from its field, so that a condition still holds. */
  own: Record<string, unknown>
}

const described = ({ field, id, message }: Drawing): string | undefined =>
  [field.help ? `${id}-help` : '', message ? `${id}-error` : ''].filter(Boolean).join(' ') ||
  undefined

const common = (one: Drawing): Record<string, unknown> => ({
  id: one.id,
  name: one.field.alias,
  required: one.field.mandatory && one.shown,
  autocomplete: one.field.autocomplete,
  'aria-invalid': one.message ? 'true' : undefined,
  'aria-describedby': described(one),
  ...one.own,
})

const TYPES: Partial<Record<FormInput, string>> = { email: 'email', number: 'number' }

/** A date's limit as its input takes it: a day alone covers the whole of that day. */
const bound = (field: AskedField, limit: number | string | undefined, time: string) =>
  field.time && typeof limit === 'string' && !limit.includes('T') ? `${limit}T${time}` : limit

const input = (one: Drawing, more: Record<string, unknown>): RawHtml =>
  element('input', attrs({ ...common(one), ...more }))

const options = (one: Drawing, type: 'radio' | 'checkbox'): RawHtml =>
  element(
    'div',
    attrs({
      class: 'crombolo-form__choices',
      id: one.id,
      role: type === 'radio' ? 'radiogroup' : 'group',
      'aria-labelledby': `${one.id}-label`,
      'aria-describedby': described(one),
      ...one.own,
      children: (one.field.choices ?? []).map((option, index) =>
        element('label', {
          class: 'crombolo-form__choice',
          children: [
            element(
              'input',
              attrs({
                type,
                id: `${one.id}-${index + 1}`,
                name: one.field.alias,
                value: option.value,
                checked: one.values.includes(option.value),
                required: type === 'radio' && one.field.mandatory && one.shown,
              }),
            ),
            element('span', { children: option.label }),
          ],
        }),
      ),
    }),
  )

const INPUTS: Record<FormInput, (one: Drawing) => RawHtml> = {
  text: (one) => typed(one),
  email: (one) => typed(one),
  number: (one) => {
    const { min, max, step, whole } = one.field
    return typed(one, { min, max, step: step ?? (whole ? undefined : 'any') })
  },
  date: (one) =>
    input(one, {
      type: one.field.time ? 'datetime-local' : 'date',
      value: one.values[0] ?? '',
      min: bound(one.field, one.field.min, '00:00'),
      max: bound(one.field, one.field.max, '23:59'),
    }),
  // Never with a value, whatever was posted.
  password: (one) => input(one, { type: 'password' }),
  textarea: (one) =>
    element(
      'textarea',
      attrs({
        ...common(one),
        rows: 4,
        maxlength: one.field.maxlength,
        children: one.values[0] ?? '',
      }),
    ),
  checkbox: (one) => input(one, { type: 'checkbox', value: 'true', checked: isTicked(one.values) }),
  dropdown: (one) =>
    element(
      'select',
      attrs({
        ...common(one),
        multiple: one.field.multiple,
        children: [
          one.field.multiple ? null : element('option', { value: '', children: '' }),
          ...(one.field.choices ?? []).map((option) =>
            element(
              'option',
              attrs({
                value: option.value,
                selected: one.values.includes(option.value),
                children: option.label,
              }),
            ),
          ),
        ],
      }),
    ),
  radios: (one) => options(one, 'radio'),
  checkboxes: (one) => options(one, 'checkbox'),
  upload: (one) =>
    input(one, {
      type: 'file',
      multiple: one.field.multiple,
      accept: one.field.accept?.join(',') || undefined,
    }),
}

const typed = (one: Drawing, more: Record<string, unknown> = {}): RawHtml =>
  input(one, {
    type: TYPES[one.field.input] ?? 'text',
    value: one.values[0] ?? '',
    maxlength: one.field.maxlength,
    pattern: one.field.regex,
    ...more,
  })

/** One field, as a form's markup is given it: `{fields.email}` whole, or its parts. */
export class FormField extends RawHtml {
  /** The field as its type says it, in the words the form gives it. */
  readonly field: AskedField
  /** The input's `id`, unique on the page. */
  readonly id: string
  /** The name its answer is sent under. */
  readonly name: string
  /** What was typed, on a form that was refused; a password never. */
  readonly values: readonly string[]
  /** The first of `values`, or nothing. */
  readonly answer: string
  readonly choices: readonly ChoiceOption[]
  /** What was wrong with the answer, where the form was refused. */
  readonly message: string | undefined
  /** Whether the answers so far show it; one that is hidden must not be `required`. */
  readonly shown: boolean
  readonly label: RawHtml
  readonly help: RawHtml | null
  readonly input: RawHtml
  readonly error: RawHtml | null

  constructor(
    field: AskedField,
    options: { id: string; values: readonly string[]; message: string | undefined; shown: boolean },
  ) {
    const values = field.input === 'password' ? [] : options.values
    const one = { ...options, values, field }
    super(whole(one).value)
    this.field = field
    this.id = options.id
    this.name = field.alias
    this.values = values
    this.answer = values[0] ?? ''
    this.choices = field.choices ?? []
    this.message = options.message
    this.shown = options.shown
    const parts = partsOf({ ...one, own: follows(field, options.shown) })
    this.label = parts.label
    this.help = parts.help
    this.input = parts.input
    this.error = parts.error
  }
}

/** What makes an element follow its field's condition in the browser. */
const follows = (field: AskedField, shown: boolean): Record<string, unknown> =>
  field.condition
    ? {
        hidden: !shown,
        'data-condition': JSON.stringify(field.condition),
        // For the script to put `required` back as it shows the field.
        'data-required': field.mandatory && !shown ? 'true' : undefined,
      }
    : {}

function partsOf(one: Drawing) {
  const { field, id, message, own } = one
  const grouped = field.input === 'radios' || field.input === 'checkboxes'
  const { 'data-required': _, ...condition } = own
  return {
    label: element(
      grouped ? 'span' : 'label',
      attrs({
        class: 'crombolo-form__label',
        id: `${id}-label`,
        for: grouped ? undefined : id,
        ...condition,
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
      }),
    ),
    help: field.help
      ? element(
          'p',
          attrs({
            class: 'crombolo-form__help',
            id: `${id}-help`,
            ...condition,
            children: field.help,
          }),
        )
      : null,
    input: INPUTS[field.input](one),
    error: message
      ? element(
          'p',
          attrs({
            class: 'crombolo-form__error',
            id: `${id}-error`,
            role: 'alert',
            ...condition,
            children: message,
          }),
        )
      : null,
  }
}

function whole(one: Omit<Drawing, 'own'>): RawHtml {
  const { field, message, shown } = one
  const parts = partsOf({ ...one, own: {} })
  const classes = ['crombolo-form__field', `crombolo-form__field--${field.input}`]
  if (message) classes.push('crombolo-form__field--invalid')
  return element(
    'div',
    attrs({
      class: classes.join(' '),
      'data-field': field.alias,
      ...follows(field, shown),
      children: [parts.label, parts.help, parts.input, parts.error],
    }),
  )
}

// ------------------------------------------------------------------ steps

export interface FormStepProps {
  title?: Child
  /** The words of its button to the next step. */
  next?: Child
  /** The words of its button to the step before. */
  back?: Child
  children?: Child
}

const STEP = 'data-form-step'

/**
 * One step of a form: the browser shows one at a time, and *Next* has the server check
 * its fields first. Its buttons are hidden until the script takes over.
 */
export function FormStep({ title, next, back, children }: FormStepProps): Html {
  const button = (step: 'back' | 'next', words: Child) =>
    jsx('button', {
      type: 'button',
      class: `crombolo-form__${step}`,
      'data-step': step,
      hidden: true,
      children: words,
    })
  return jsx('fieldset', {
    class: 'crombolo-form__step',
    [STEP]: true,
    children: [
      title ? jsx('legend', { class: 'crombolo-form__step-title', children: title }) : null,
      children,
      jsx('div', {
        class: 'crombolo-form__step-actions',
        children: [button('back', back || 'Back'), button('next', next || 'Next')],
      }),
    ],
  })
}

// ------------------------------------------------------------------ the form

const button = (words?: Child): Html =>
  jsx('button', { type: 'submit', class: 'crombolo-form__submit', children: words || 'Submit' })

/** A function that is markup too, so `{submit}` and `{submit('Send')}` both draw. */
const submitButton = (): FormSubmit =>
  Object.defineProperty(
    Object.setPrototypeOf((words?: Child) => button(words), RawHtml.prototype),
    'value',
    { value: (button() as RawHtml).value },
  )

const SENDS = /<button\b(?![^>]*\stype="(?:button|reset)")|<input\b[^>]*\stype="(?:submit|image)"/

/** Whether markup holds a field: its own, or an input the markup wrote under its name. */
const holds = (html: string, alias: string) =>
  html.includes(` name="${alias}"`) || html.includes(` data-field="${alias}"`)

/** The markup of a form that has none: a field to a row, in order. */
const plain: FormMarkup = ({ fields, submit, sent }) =>
  sent ? thanks() : [...Object.values(fields), submit]

const thanks = () => element('p', { children: 'Thank you' })

/** What a form is drawn with, wherever it is: a page, or the check. */
interface Drawn {
  said: SiteForm
  fields: readonly AskedField[]
  idPrefix: string
  values: SubmittedValues
  errors: readonly { field: string; message: string }[]
  sent: FormSent | undefined
}

function propsOf(drawn: Drawn): FormMarkupProps {
  const applies = new Set(fieldsThatApply(drawn.fields, drawn.values).map((field) => field.alias))
  const fields = Object.fromEntries(
    drawn.fields.map((field) => [
      field.alias,
      new FormField(field, {
        id: `${drawn.idPrefix}-${field.alias}`,
        values: drawn.values[field.alias] ?? [],
        message: drawn.errors.find((error) => error.field === field.alias)?.message,
        shown: applies.has(field.alias),
      }),
    ]),
  )
  return { fields, submit: submitButton(), sent: drawn.sent }
}

const inHtml = <T>(child: Child, then: (html: string) => T): T | Promise<T> => {
  const html = jsx(Fragment, { children: child })
  return isPromise(html)
    ? html.then((done) => then((done as RawHtml).value))
    : then((html as RawHtml).value)
}

function drawInPage({ definition, markup, file }: Defined): Html {
  const scope = formsInScope()
  const said = file ? scope?.said.forms.find((form) => form.file === file) : undefined
  if (!scope || !said || !file) {
    const problem = scope?.said.problems.find((one) => one.file === file)
    throw new Error(
      problem
        ? `components/${problem.file}:${problem.line}: ${problem.message}`
        : `The form "${definition.name}" cannot be drawn: a form is exported by name from a file of its own under components/forms/, and drawn by a page.`,
    )
  }
  const id = said.action
    ? actionIdFor(definition.action, `The form "${said.name}"`)
    : KEEP_ENTRIES_ACTION
  const problem = formActionProblem(said, definition.action)
  if (problem) throw new Error(problem)
  const instance = (scope.drawn.get(said.alias) ?? 0) + 1
  scope.drawn.set(said.alias, instance)
  const answered =
    scope.answered?.form === said.alias && scope.answered.instance === instance
      ? scope.answered
      : undefined
  const state = answered?.state
  const drawn: Drawn = {
    said,
    fields: withFieldWords(withFieldChoices(said.fields, scope.choices), scope.word),
    idPrefix: `form-${said.alias}${instance > 1 ? `-${instance}` : ''}`,
    values: state?.ok === false ? (answered?.values ?? {}) : {},
    errors: state?.ok === false ? (state.errors ?? []) : [],
    sent: state?.ok ? { ...(state.message ? { message: state.message } : {}) } : undefined,
  }
  const props = propsOf(drawn)
  const shared = markup ? undefined : (formComponentLoader()?.('default') as FormMarkup | undefined)
  const asked = drawn.fields.map((field) => field.alias)
  const frame = (html: string): RawHtml => {
    const again = SENDS.test(html) || asked.some((alias) => holds(html, alias))
    if (drawn.sent && (!again || shared))
      return element('div', {
        class: 'crombolo-form crombolo-form--submitted',
        role: 'status',
        // One markup for every form need not say its thanks.
        children: again ? thanks() : new RawHtml(html),
      })
    return formElement(drawn, props, html, {
      id,
      instance,
      message: state?.ok === false ? state.message : undefined,
    })
  }
  return inHtml((markup ?? shared ?? plain)(props), frame) as Html
}

function formElement(
  { said, fields, errors }: Drawn,
  props: FormMarkupProps,
  html: string,
  post: { id: string; instance: number; message: string | undefined },
): RawHtml {
  const { returnTo, antiforgery, place } = actionFormFields()
  const signed = signer?.(
    { form: said.alias, instance: post.instance, at: Date.now(), culture: currentCulture() },
    place,
  )
  const hidden = (name: string, value: string | undefined) =>
    value === undefined ? null : element('input', { type: 'hidden', name, value })
  const messages = [
    ...new Set(errors.length > 0 ? errors.map((error) => error.message) : [post.message]),
  ].filter(Boolean)
  const left = fields.filter((field) => field.mandatory && !holds(html, field.alias))
  return element(
    'form',
    attrs({
      method: 'post',
      action: `${ACTIONS_PATH}/${post.id}`,
      enctype: fields.some((field) => field.input === 'upload') ? 'multipart/form-data' : undefined,
      class: 'crombolo-form',
      'data-form': said.alias,
      'data-steps': html.split(` ${STEP}="`).length > 2 ? 'true' : undefined,
      children: [
        hidden('__return', returnTo),
        hidden('__antiforgery', antiforgery),
        hidden(ACTION_PLACE_FIELD, place),
        hidden(ACTION_FORM_FIELD, signed),
        // Off the screen rather than `hidden`, which a bot would leave alone.
        element('div', {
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
        }),
        messages.length > 0
          ? element('div', {
              class: 'crombolo-form__summary',
              role: 'alert',
              children: element('ul', {
                children: messages.map((message) => element('li', { children: message })),
              }),
            })
          : null,
        new RawHtml(html),
        left.length > 0
          ? element('div', {
              class: 'crombolo-form__left-out',
              children: left.map((field) => props.fields[field.alias] as FormField),
            })
          : null,
        SENDS.test(html) ? null : props.submit,
      ],
    }),
  )
}

/** The forms a page may draw, from what the server read of the views it is drawn with. */
export const formsScope = (
  said: SiteForms,
  tools: Pick<FormsInScope, 'word' | 'choices'>,
  answered: FormsInScope['answered'],
): FormsInScope => ({ said, ...tools, drawn: new Map(), answered })

/**
 * What a form's markup leaves out or gets wrong (story 741), drawn as a visitor first sees
 * it: a mandatory field it does not place, which is drawn after it, and a field it names
 * that the form does not have. None where it draws the whole form. `shared` is `default.tsx`'s,
 * for a form without markup: it may name a field that only some forms have.
 */
export async function formMarkupProblems(
  said: SiteForm,
  component: unknown,
  shared?: FormMarkup,
): Promise<string[]> {
  const defined = definedOf(component)
  if (!defined) return ['It does not export the form `defineForm` made.']
  const markup = defined.markup ?? shared
  if (!markup) return []
  const its = defined.markup ? 'Its markup' : 'default.tsx, which draws it,'
  const unknown = new Set<string>()
  const drawn: Drawn = {
    said,
    // A source's choices are the site's content, which the check has not: one stands for them.
    fields: withFieldChoices(said.fields, () => [{ value: '', label: '' }]),
    idPrefix: `form-${said.alias}`,
    values: {},
    errors: [],
    sent: undefined,
  }
  const props = propsOf(drawn)
  const fields = new Proxy(props.fields, {
    get(target, name, receiver) {
      if (typeof name === 'string' && !(name in target) && !PROBED.has(name)) unknown.add(name)
      return Reflect.get(target, name, receiver)
    },
  })
  let html: string
  try {
    html = await inHtml(markup({ ...props, fields }), (text) => text)
  } catch (error) {
    // Markup that reads the page it is on cannot be drawn without one.
    if (error instanceof OutsidePageError) return []
    return [`${its} fails to draw: ${(error as Error).message}`]
  }
  return [
    ...(defined.markup ? [...unknown] : []).map(
      (name) => `${its} names the field "${name}", which it does not have.`,
    ),
    ...drawn.fields
      .filter((field) => field.mandatory && !holds(html, field.alias))
      .map((field) => `${its} leaves out "${field.alias}", which must be answered.`),
  ]
}

/** What reading an object as something else asks of it. */
const PROBED = new Set(['then', 'toJSON', 'constructor', '$$typeof', 'valueOf', 'toString'])
