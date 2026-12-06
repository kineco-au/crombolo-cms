import type { Child, FormFieldPart, FormLayoutProps } from '@crombolo/crombolo'
import type { contact } from '../../schema/forms/contact.ts'

/** The contact form's markup: drawn here, so styled here, element by element. */
export default function Contact({ fields, submit }: FormLayoutProps<typeof contact>) {
  const { visitorName, visitorEmail, message } = fields
  return (
    <div class="space-y-6">
      <div class="grid gap-5 sm:grid-cols-2">
        <Field part={visitorName}>
          <input class={BOX} type="text" autocomplete="name" {...own(visitorName)} />
        </Field>
        <Field part={visitorEmail}>
          <input class={BOX} type="email" autocomplete="email" {...own(visitorEmail)} />
        </Field>
      </div>
      <Field part={message}>
        <textarea class={BOX} rows={5} {...own(message, false)}>
          {message.answer}
        </textarea>
      </Field>
      <div class="[&_button]:cursor-pointer [&_button]:rounded [&_button]:bg-green [&_button]:px-5 [&_button]:py-2.5 [&_button]:text-white [&_button]:transition-colors [&_button]:hover:bg-green-deep">
        {submit}
      </div>
    </div>
  )
}

const BOX =
  'w-full rounded border border-line bg-white px-3 py-2 focus:border-green focus:ring-2 focus:ring-green/20 focus:outline-none'

/** What every input carries: its name, its answer, and its error for a screen reader. */
const own = (part: FormFieldPart, value = true) => ({
  id: part.id,
  name: part.name,
  required: part.field.mandatory || undefined,
  'aria-invalid': part.message ? true : undefined,
  'aria-describedby': part.message ? `${part.id}-error` : undefined,
  ...(value ? { value: part.answer } : {}),
})

function Field({ part, children }: { part: FormFieldPart; children: Child }) {
  return (
    <div data-field={part.name}>
      <label class="mb-1 block font-semibold" for={part.id}>
        {part.field.caption}
        {part.field.mandatory ? (
          <span class="ms-0.5 text-green" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {part.message ? (
        <p class="mt-1 text-sm text-danger" id={`${part.id}-error`} role="alert">
          {part.message}
        </p>
      ) : null}
    </div>
  )
}
