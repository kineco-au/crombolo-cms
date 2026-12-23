/**
 * Story 750: where `extensionField` may be written, and the answer it is typed with. Nothing
 * here runs; `tsc --noEmit` (in `bun run check`) is the test: an unused `@ts-expect-error` fails it.
 */
import type { BundleField, BundleFunction, ServerBundle } from '@crombolo/crombolo/bundle'
import {
  blockType,
  composition,
  type ExtensionFieldValue,
  extensionField,
  formType,
  memberType,
  type PropertiesOfType,
  pageType,
  textstring,
} from '@crombolo/crombolo/schema'

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_same: Equal<A, B>) => {}

const delivery = formType({
  name: 'Delivery',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    postcode: {
      type: extensionField('acme-forms/postcode', { country: 'AU' }),
      name: 'Postcode',
      mandatory: true,
      sensitive: true,
      autocomplete: 'postal-code',
      showWhen: { field: 'name', isNotEmpty: true },
    },
    rating: { type: extensionField<number>('acme-forms/stars'), name: 'Rating' },
  },
})
type Answers = PropertiesOfType<typeof delivery>
declare const answers: Answers
// Mandatory only where it is asked, so it may be missing.
same<typeof answers.postcode, ExtensionFieldValue | undefined>(true)
same<typeof answers.rating, number | undefined>(true)

const stars = extensionField('acme-forms/stars')

// @ts-expect-error: a page is edited in the back office, which an extension brings no editor to
pageType({ name: 'P', properties: { stars: { type: stars, name: 'Stars' } } })
// @ts-expect-error: nor is a block
blockType({ name: 'B', properties: { stars: { type: stars, name: 'Stars' } } })
// @ts-expect-error: nor is a member
memberType({ name: 'M', properties: { stars: { type: stars, name: 'Stars' } } })
// @ts-expect-error: nor is what pages and blocks share
composition({ name: 'C', properties: { stars: { type: stars, name: 'Stars' } } })
// @ts-expect-error: it takes its own settings, and none of an input's
formType({ name: 'F', properties: { stars: { type: stars, name: 'Stars', maxlength: 3 } } })
// @ts-expect-error: a field is named with its extension
extensionField('stars')
// @ts-expect-error: an answer is text, a number, true or false, or a list of text
extensionField<Date>('acme-forms/when')

const postcode: BundleField = {
  name: 'Postcode',
  stores: 'string',
  settings: [{ key: 'country', label: 'Country', kind: 'text', required: true }],
  validate: (value, settings) => (value === settings.country ? 'No' : undefined),
  input: ({ name, id, value }) => <input id={id} name={name} value={String(value ?? '')} />,
}
const handoff: BundleFunction = async (given, { fetch, sendEmail, log, signal, attempt }) => {
  log.info('Handing over', { attempt })
  const answer = await fetch('https://crm.example', { body: JSON.stringify(given), signal })
  if (answer.status >= 500) throw new Error('Down')
  await sendEmail({ to: [{ email: 'a@b.example' }], subject: 'Done', text: 'Done' })
  return answer.ok ? undefined : { ok: false, error: `It answered ${answer.status}`, retry: false }
}
// Nothing to say of how it went is done.
export const quiet: BundleFunction = async (_given, { log }) => {
  log.info('Told')
}
export const acme = (): ServerBundle => ({
  id: 'acme-forms',
  section: 'settings',
  capabilities: [],
  fields: { postcode },
  functions: { handoff },
  // @ts-expect-error: `forms` went with the forms of before
  forms: { fields: [] },
})
