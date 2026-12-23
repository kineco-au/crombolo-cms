/**
 * The markup a form's file was drawn with, written out as its component's (story 751): its pages,
 * groups and columns, its words, and each field, whole where the form draws it as it was and
 * around an input written out where it does not.
 */
import type { SiteFormMarkup } from '@crombolo/schema'
import { scriptCondition, shownExpression } from './conditions.ts'
import type { FormCondition, SchemaForm, SchemaFormField, SchemaFormPage } from './form-file.ts'
import { FormLeft } from './left.ts'
import { answered, isWords } from './type.ts'
import { quoted, type Words } from './words.ts'

/** What a page may hand a form in place of its own words (story 749), as `formBlock` does. */
export const FORM_VALUES = ['button', 'thanks', 'recipients', 'goTo'] as const

export interface DrawnForm {
  form: SchemaForm
  words: Words
  /** Whether a page hands it an editor's words. */
  handed: boolean
  /** The site's module that draws a field around an input, by its path from `components/`. */
  fieldModule: string
}

const indented = (lines: readonly string[], by = 2) =>
  lines.map((line) => (line ? `${' '.repeat(by)}${line}` : line))

const json = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(json).join(', ')}]`
    : value !== null && typeof value === 'object'
      ? `{ ${Object.entries(value)
          .map(([key, one]) => `${key}: ${json(one)}`)
          .join(', ')} }`
      : typeof value === 'string'
        ? quoted(value)
        : String(value)

const WIDTH = 92

/** An element on one line where it fits, else its attributes a line each. */
function element(
  tag: string,
  attributes: readonly string[],
  children: readonly string[] | undefined,
): string[] {
  const flat = [tag, ...attributes].join(' ')
  const [only] = children ?? []
  if (!children) {
    const line = `<${flat} />`
    if (line.length <= WIDTH) return [line]
    return [`<${tag}`, ...indented(attributes), '/>']
  }
  const line = `<${flat}>${only}</${tag}>`
  if (children.length === 1 && line.length <= WIDTH) return [line]
  const opens = flat.length + 2 <= WIDTH ? [`<${flat}>`] : [`<${tag}`, ...indented(attributes), '>']
  return [...opens, ...indented(children), `</${tag}>`]
}

/** What a form's markup draws, and what it uses to. */
export class FormMarkupWriter {
  readonly #form: SchemaForm
  readonly #words: Words
  readonly handed: boolean
  readonly #fields: readonly SchemaFormField[]
  readonly #fieldModule: string
  /** What it uses of the site's module for a field. */
  readonly helpers = new Set<string>()
  readonly uses = new Set<string>()

  constructor({ form, words, handed, fieldModule }: DrawnForm) {
    this.#fieldModule = fieldModule
    this.#form = form
    this.#words = words
    this.handed = handed
    this.#fields = answered(form)
  }

  /** What is shown once the form is sent. */
  thanks(): string {
    const own = this.#words.code(this.#form.messageOnSubmit ?? 'Thank you.')
    return this.handed ? `values.thanks || ${own}` : own
  }

  /** The button, in the frame it had. */
  submit(): string[] {
    const own = this.#words.code(this.#form.submitLabel ?? 'Submit')
    const words = this.handed ? `values.button || ${own}` : own
    return element('div', ['class="crombolo-form__actions"'], [`{submit(${words})}`])
  }

  /** Whether `{fields.x}` draws the field as it was. */
  whole(field: SchemaFormField): boolean {
    return !(
      field.type === 'hidden' ||
      field.type === 'number' ||
      field.cssClass ||
      field.defaultValue !== undefined ||
      field.placeholder !== undefined ||
      (field.rows !== undefined && field.rows !== 4)
    )
  }

  /** Whether the input alone is the form's own to draw. */
  ownInput(field: SchemaFormField): boolean {
    return !this.whole({ ...field, cssClass: undefined })
  }

  #answer(field: SchemaFormField): string {
    const part = `fields.${field.alias}`
    if (field.defaultValue === undefined) return `${part}.answer`
    const wordy = field.type === 'shortAnswer' || field.type === 'longAnswer'
    const value = wordy ? this.#words.code(field.defaultValue) : quoted(field.defaultValue)
    return `(${part}.values[0] ?? ${value})`
  }

  /** The input of a field the form draws itself, as it was. */
  input(field: SchemaFormField): string[] {
    const part = `fields.${field.alias}`
    this.helpers.add('asked')
    const asked = `{...asked(${part})}`
    const answer = this.#answer(field)
    const alone = answer.replace(/^\((.*)\)$/s, '$1')
    const placeholder =
      field.placeholder === undefined
        ? []
        : [this.#words.attribute('placeholder', field.placeholder)]
    const ticked = (value: string) => [
      `checked={${field.defaultValue === undefined ? `${part}.values.includes(${value})` : `${value} === ${answer}`}}`,
    ]
    switch (field.type) {
      case 'longAnswer':
        return element(
          'textarea',
          [`rows={${field.rows ?? 4}}`, ...placeholder, asked],
          [`{${alone}}`],
        )
      case 'checkbox':
      case 'dataConsent':
        return element(
          'input',
          ['type="checkbox"', 'value="true"', asked, ...ticked("'true'")],
          undefined,
        )
      case 'dropdown': {
        const selected =
          field.defaultValue === undefined
            ? `${part}.values.includes(value)`
            : `value === ${answer}`
        return element(
          'select',
          [asked],
          [
            ...(field.mandatory || field.defaultValue === undefined ? ['<option value="" />'] : []),
            `{${part}.choices.map(({ value, label }) => (`,
            ...indented(
              element('option', ['value={value}', `selected={${selected}}`], ['{label}']),
            ),
            '))}',
          ],
        )
      }
      case 'singleChoice':
        return element(
          'div',
          ['class="crombolo-form__choices"', 'role="radiogroup"'],
          [
            `{${part}.choices.map(({ value, label }, at) => (`,
            ...indented(
              element(
                'label',
                ['class="crombolo-form__choice"'],
                [
                  ...element(
                    'input',
                    [
                      'type="radio"',
                      asked,
                      `id={\`\${${part}.id}-\${at + 1}\`}`,
                      'value={value}',
                      ...ticked('value'),
                    ],
                    undefined,
                  ),
                  '<span>{label}</span>',
                ],
              ),
            ),
            '))}',
          ],
        )
      case 'hidden':
        return element(
          'input',
          [
            'type="hidden"',
            `id={${part}.id}`,
            `name={${part}.name}`,
            `value={${alone}}`,
            ...(this.#conditional(field) ? [this.#follows(field)] : []),
          ],
          undefined,
        )
      default: {
        const limits = (['min', 'max'] as const).flatMap((limit) =>
          field[limit] === undefined || field.type === 'date' ? [] : [`${limit}={${field[limit]}}`],
        )
        const type = { email: 'email', number: 'number', date: 'date' }[field.type] ?? 'text'
        return element(
          'input',
          [
            `type="${type}"`,
            ...placeholder,
            ...limits,
            ...(field.step === undefined ? [] : [`step={${field.step}}`]),
            ...(field.pattern ? [`pattern={${part}.field.regex}`] : []),
            asked,
            `value={${alone}}`,
          ],
          undefined,
        )
      }
    }
  }

  #conditional(field: SchemaFormField): boolean {
    return this.#form.pages.some((page) =>
      page.groups.some(
        (group) =>
          group.fields.includes(field) &&
          Boolean(field.condition || group.condition || page.condition),
      ),
    )
  }

  #follows(field: SchemaFormField): string {
    this.helpers.add('follows')
    return `{...follows(fields.${field.alias})}`
  }

  /** One field, as it was drawn. */
  field(field: SchemaFormField): string[] {
    if (field.type === 'titleAndDescription' || field.type === 'richText') return this.#text(field)
    if (field.type === 'hidden') return this.input(field)
    if (this.whole(field)) return [`{fields.${field.alias}}`]
    this.helpers.add('Field')
    const attributes = [
      `part={fields.${field.alias}}`,
      ...(field.cssClass ? [`class="${field.cssClass}"`] : []),
    ]
    return element('Field', attributes, this.ownInput(field) ? this.input(field) : undefined)
  }

  /** Words on the form, with nothing to answer. */
  #text(field: SchemaFormField): string[] {
    const { caption, content } = field
    const words = (name: string, html: string) =>
      /[<&]/.test(html) || /\{#/.test(html)
        ? element(
            'div',
            [
              `class="${name}"`,
              `setInnerHTML={{ __html: ${this.#words.code(html)}, dangerously: true }}`,
            ],
            undefined,
          )
        : element('div', [`class="${name}"`], [this.#words.child(html)])
    if (field.type === 'richText') return words('crombolo-form__richtext', content ?? '')
    return [
      ...element('h3', ['class="crombolo-form__title"'], [this.#words.child(caption)]),
      ...(content ? words('crombolo-form__description', content) : []),
    ]
  }

  /** What hides a page's or a group's frame while its condition does not hold. */
  #hiddenBy(condition: FormCondition | undefined, inside: readonly SchemaFormField[]): string[] {
    if (!condition) return []
    const same = inside.find((field) => !isWords(field) && !field.condition)
    if (same) return [this.#follows(same)]
    const shown = shownExpression(condition, this.#fields, quoted)
    const hidden =
      shown.startsWith('!') && !/&&|\|\|/.test(shown)
        ? shown.slice(1)
        : /[ ]/.test(shown) && !shown.startsWith('(')
          ? `!(${shown})`
          : `!${shown}`
    return [
      `hidden={${hidden}}`,
      `data-condition={JSON.stringify(${json(scriptCondition(condition))})}`,
    ]
  }

  #groups(page: SchemaFormPage): string[] {
    return page.groups.flatMap((group) => {
      const columns = group.columns > 1
      return element(
        'div',
        [
          `class="crombolo-form__group${columns ? ` crombolo-form__group--columns-${group.columns}` : ''}"`,
          ...(columns ? [`style="--crombolo-form-columns:${group.columns}"`] : []),
          // A group's own condition is its page's too, on each of its fields.
          ...(group.condition && page.condition
            ? this.#hiddenApart(group.condition)
            : this.#hiddenBy(group.condition, group.fields)),
        ],
        [
          ...(group.caption
            ? element(
                'legend',
                ['class="crombolo-form__group-caption"'],
                [this.#words.child(group.caption)],
              )
            : []),
          ...group.fields.flatMap((field) => this.field(field)),
        ],
      )
    })
  }

  /** The same, from the condition alone: its fields follow another as well. */
  #hiddenApart(condition: FormCondition): string[] {
    return this.#hiddenBy(condition, [])
  }

  /** Every page, as a step or in a frame. */
  pages(): string[] {
    const form = this.#form
    const steps = form.stepPages === true && form.pages.length > 1
    return form.pages.flatMap((page) => {
      const fields = page.groups.flatMap((group) => group.fields)
      if (steps) {
        if (page.condition && fields.every(isWords))
          throw new FormLeft(
            `its page "${page.caption ?? form.pages.indexOf(page) + 1}" has a condition and asks nothing, and a step is passed over by its fields' conditions`,
            'the step with a field in it, or its words in the step before',
          )
        this.uses.add('FormStep')
        const words = (name: string, text: string | undefined) =>
          text ? [this.#words.attribute(name, text)] : []
        return element(
          'FormStep',
          [
            ...words('title', page.caption),
            ...words('next', form.nextLabel),
            ...words('back', form.previousLabel),
          ],
          this.#groups(page),
        )
      }
      const own = page.groups.every((group) => !group.condition)
      return element(
        'fieldset',
        [
          'class="crombolo-form__page"',
          ...(own
            ? this.#hiddenBy(page.condition, fields)
            : page.condition
              ? this.#hiddenApart(page.condition)
              : []),
        ],
        [
          ...(page.caption
            ? element(
                'legend',
                ['class="crombolo-form__page-caption"'],
                [this.#words.child(page.caption)],
              )
            : []),
          ...this.#groups(page),
        ],
      )
    })
  }

  /** What its component takes and imports, for a body already written. */
  parts(body: readonly string[]): Pick<SiteFormMarkup, 'given' | 'body' | 'uses' | 'modules'> {
    return {
      given: [
        'fields',
        'submit',
        'sent',
        ...(this.handed ? ['values'] : []),
        ...(this.#words.used ? ['dictionary'] : []),
      ],
      body,
      uses: [...this.uses],
      modules:
        this.helpers.size > 0
          ? [{ names: [...this.helpers].sort(byName), file: this.#fieldModule }]
          : [],
    }
  }

  /** The whole markup of a form without a component of its own. */
  markup(): SiteFormMarkup {
    const thanks = this.thanks()
    const theme = this.#form.theme
    const drawn = [...this.pages(), ...this.submit()]
    const all = theme
      ? element('div', [`class="crombolo-form--${theme}"`], drawn)
      : ['<>', ...indented(drawn), '</>']
    return this.parts([...onceSent(thanks), 'return (', ...indented(all), ')'])
  }
}

/** What a form draws once it is sent, before its fields. */
export const onceSent = (thanks: string): string[] =>
  thanks.length + 21 <= 100 ? [`if (sent) return ${thanks}`] : ['if (sent)', `  return ${thanks}`]

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' })

/** What a form's markup draws a field with, around an input of its own. */
export const FIELD_MODULE_TEXT = `import type { Child, FormField } from '@crombolo/crombolo'

/** What makes an element show and hide with a form's field. */
export const follows = ({ shown, field }: FormField) => ({
  hidden: !shown,
  'data-condition': field.condition ? JSON.stringify(field.condition) : undefined,
})

/** What an input written in a form's markup carries of its field. */
export const asked = ({ id, name, message, shown, field }: FormField) => ({
  id,
  name,
  required: field.mandatory && shown,
  autocomplete: field.autocomplete,
  maxlength: field.maxlength,
  'aria-invalid': message ? true : undefined,
  'aria-describedby':
    [field.help ? \`\${id}-help\` : '', message ? \`\${id}-error\` : ''].filter(Boolean).join(' ') ||
    undefined,
})

/** A field as a form draws it whole, around an input written in its markup, or with a class. */
export function Field(props: { part: FormField; class?: string; children?: Child }) {
  const { part } = props
  const { field, message, shown } = part
  const classes = [
    'crombolo-form__field',
    \`crombolo-form__field--\${field.extension ? 'extension' : field.input}\`,
    props.class,
    message ? 'crombolo-form__field--invalid' : undefined,
  ]
  return (
    <div
      class={classes.filter(Boolean).join(' ')}
      data-field={part.name}
      data-required={field.mandatory && !shown ? 'true' : undefined}
      {...follows(part)}
    >
      {part.label}
      {part.help}
      {props.children ?? part.input}
      {part.error}
    </div>
  )
}
`
