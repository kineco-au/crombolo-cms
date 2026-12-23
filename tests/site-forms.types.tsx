/**
 * Story 741: a form's markup is typed by the type it is over, with nothing written by hand.
 * Nothing here runs; `tsc --noEmit` (in `bun run check`) is the test: an unused
 * `@ts-expect-error` fails it.
 */
import { defineForm, type FormMarkupProps, FormStep } from '@crombolo/crombolo'
import {
  composition,
  dropdown,
  formType,
  mediaType,
  memberType,
  pageType,
  textstring,
} from '@crombolo/crombolo/schema'

const contactDetails = composition({
  name: 'Contact details',
  properties: { phone: { type: textstring, name: 'Phone' } },
})
const booking = formType({
  name: 'Booking',
  compositions: [contactDetails],
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
  },
})
const member = memberType({
  name: 'Member',
  properties: { tradingName: { type: textstring, name: 'Trading name' } },
})
const page = pageType({
  name: 'Page',
  properties: { summary: { type: textstring, name: 'Summary' } },
})
const picture = mediaType({ name: 'Picture' })
const book = async (_form: FormData) => new Response()

const Booking = defineForm(
  { name: 'Bookings', type: booking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>{sent.message}</p>
    ) : (
      <>
        <FormStep title="You" next="On" back="Back">
          {fields.name}
          {fields.phone}
        </FormStep>
        {fields.occasion.label}
        {fields.occasion.input}
        {fields.occasion.choices.map((choice) => choice.label)}
        {submit}
        {submit('Send')}
        {/* @ts-expect-error the type has no such field */}
        {fields.guests}
      </>
    ),
)
export const Page = () => (
  <main>
    <Booking />
  </main>
)

defineForm({ name: 'Bookings', type: booking })
// @ts-expect-error a form has a name
defineForm({ type: booking })
// @ts-expect-error a form's type says what is asked itself
defineForm({ name: 'Bookings', type: booking, fields: ['name'] })
// @ts-expect-error nor may it ask for a password
defineForm({ name: 'Bookings', type: booking }, ({ fields }) => fields.password)

defineForm(
  {
    name: 'Sign-up',
    type: member,
    fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
  },
  ({ fields }) => (
    <>
      {fields.name}
      {fields.password}
      {fields.tradingName}
      {/* @ts-expect-error the form does not name it */}
      {fields.username}
    </>
  ),
)
// @ts-expect-error over a member type a form names what it asks
defineForm({ name: 'Sign-up', type: member })
// @ts-expect-error and at least one property
defineForm({ name: 'Sign-up', type: member, fields: [] })
// @ts-expect-error the type has no such property
defineForm({ name: 'Sign-up', type: member, fields: ['shoeSize'] })

defineForm({ name: 'Suggest', type: page, fields: ['summary'] }, ({ fields }) => fields.summary)
// @ts-expect-error over a page type a form names what it asks
defineForm({ name: 'Suggest', type: page })
// @ts-expect-error only a member has a password
defineForm({ name: 'Suggest', type: page, fields: ['summary', 'password'] })
// @ts-expect-error a media type is not one a form is over
defineForm({ name: 'Picture', type: picture, fields: ['altText'] })

export const Default = ({ fields, submit }: FormMarkupProps) => [
  ...Object.values(fields).map((field) => <div>{field}</div>),
  submit,
]
