/**
 * Story 096: a form's component is typed from the form's file. Nothing here runs;
 * `tsc --noEmit` (in `bun run check`) is the test.
 */
import type { FormFieldAlias, FormFieldPart, FormLayoutProps } from '@crombolo/crombolo'
import { form } from '@crombolo/crombolo/schema'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_same: Equal<A, B>) => {}

const contactUs = form({
  name: 'Contact us',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email', mandatory: true },
            { alias: 'topic', type: 'dropdown', caption: 'Topic', values: ['Sales'] },
          ],
        },
      ],
    },
    { groups: [{ fields: [{ alias: 'orderNumber', type: 'shortAnswer', caption: 'Order' }] }] },
  ],
})

same<FormFieldAlias<typeof contactUs>, 'email' | 'topic' | 'orderNumber'>(true)

export function ContactUs({ fields, submit, library }: FormLayoutProps<typeof contactUs>) {
  same<typeof fields.email, FormFieldPart>(true)
  // @ts-expect-error: the form has no field 'phone'
  fields.phone
  return (
    <div class="enquiry">
      {library?.heading ? <h2>{library.heading}</h2> : null}
      {fields.email}
      {fields.topic.label}
      {fields.topic.input}
      <input
        id={fields.orderNumber.id}
        name={fields.orderNumber.name}
        value={fields.orderNumber.answer}
      />
      {submit}
    </div>
  )
}

/** `default.tsx`: any form, its fields by any alias. */
export function AnyForm({ fields }: FormLayoutProps) {
  same<keyof typeof fields, string>(true)
  return <>{Object.values(fields)}</>
}
