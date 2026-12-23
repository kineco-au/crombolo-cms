/**
 * Story 742: a form's action is typed by the type it is written for, and taken by a form of that
 * type alone. Nothing here runs; `tsc --noEmit` (in `bun run check`) is the test: an unused
 * `@ts-expect-error` fails it.
 */
import { defineForm, formAction as formAddress } from '@crombolo/crombolo'
import { dropdown, formType, memberType, numeric, textstring } from '@crombolo/crombolo/schema'
import { formAction, interceptable, ok, onApproved, onRejected } from '@crombolo/crombolo/server'

const booking = formType({
  name: 'Booking',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    guests: { type: numeric, name: 'Guests' },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
  },
})
const enquiry = formType({
  name: 'Enquiry',
  properties: { name: { type: textstring, name: 'Name', mandatory: true } },
})
const member = memberType({
  name: 'Member',
  properties: { tradingName: { type: textstring, name: 'Trading name' } },
})

const book = interceptable(
  formAction(booking, async (entry, { site }) => {
    const name: string = entry.values.name
    const guests: number | undefined = entry.values.guests
    const occasion: 'Birthday' | 'Business' | undefined = entry.values.occasion
    // @ts-expect-error the type has no such property
    entry.values.email
    // @ts-expect-error only a form over a member type asks for a password
    entry.password
    await site().members.register({ email: name, properties: { guests, occasion } })
    // Story 749: what the page handed the form, loosely typed.
    const recipients: string | number | boolean | undefined = entry.given.recipients
    if (recipients === '') return entry.refuse('Nobody to tell.')
    if (guests === 13) return entry.refuse({ guests: 'Not thirteen.' })
    if (guests === 14) return entry.refuse([{ field: 'guests', message: 'Nor fourteen.' }])
    const kept = await entry.accept()
    return kept.isOk() ? ok(kept.value.values.name) : kept
  }),
)
const ask = formAction(enquiry, (entry) => entry.accept({ redirectTo: '/thanks' }))
const signUp = formAction(member, async (entry, { site }) => {
  const password: string | undefined = entry.password
  const { name, email = '', tradingName } = entry.values
  await site().members.register({ email, name, password, properties: { tradingName } })
  // @ts-expect-error the password is not among the values
  entry.values.password
  return password && name && tradingName ? entry.accept() : entry.refuse('Say who you are.')
})
const any = formAction(async (entry) => {
  const form: string = entry.form
  return entry.values.anything === form ? entry.accept() : entry.refuse('No.')
})
const plain = async (_form: FormData) => new Response()

defineForm({ name: 'Bookings', type: booking, action: book })
defineForm({ name: 'Bookings', type: booking, action: any })
defineForm({ name: 'Bookings', type: booking, action: plain })
defineForm({ name: 'Enquiries', type: enquiry, action: ask })
defineForm({ name: 'Sign-up', type: member, fields: ['name', 'password'], action: signUp })
// @ts-expect-error it is written for enquiries, which ask less
defineForm({ name: 'Bookings', type: booking, action: ask })
// @ts-expect-error it is written for bookings, which ask more
defineForm({ name: 'Enquiries', type: enquiry, action: book })
// @ts-expect-error it is written for a form's type
defineForm({ name: 'Sign-up', type: member, fields: ['name'], action: ask })
// @ts-expect-error it is written for a member type
defineForm({ name: 'Enquiries', type: enquiry, action: signUp })

// The name's older use, a form's file's address, is `@crombolo/crombolo`'s until story 752.
export const address: string = formAddress({ alias: 'contactUs' } as never)

// Story 745: what runs when an entry is decided is typed by the type, and is no form's action.
const approved = interceptable(
  onApproved(booking, async (entry, { site, job }) => {
    const name: string = entry.values.name
    const guests: number | undefined = entry.values.guests
    // @ts-expect-error the type has no such property
    entry.values.email
    // @ts-expect-error an entry decided is accepted already
    entry.accept
    await site().email.send({ to: name, subject: `${guests} ${job.attempt}`, entry })
    return site().members.register({ email: name, name })
  }),
)
onRejected(booking, () => {})
// @ts-expect-error only a form's type has its entries approved
onApproved(member, () => {})
// @ts-expect-error it is sent no form
defineForm({ name: 'Bookings', type: booking, action: approved })
