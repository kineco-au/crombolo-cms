import type { Child, FormField } from '@crombolo/crombolo'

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
    [field.help ? `${id}-help` : '', message ? `${id}-error` : ''].filter(Boolean).join(' ') ||
    undefined,
})

/** A field as a form draws it whole, around an input written in its markup, or with a class. */
export function Field(props: { part: FormField; class?: string; children?: Child }) {
  const { part } = props
  const { field, message, shown } = part
  const classes = [
    'crombolo-form__field',
    `crombolo-form__field--${field.input}`,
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
