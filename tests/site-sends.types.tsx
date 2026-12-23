/** Story 746: what the compiler holds `site().email` and `site().http` to. Compiled by `bun run check`, never run. */
import { formType, textstring, upload } from '@crombolo/crombolo/schema'
import { formAction, type Outcome, site } from '@crombolo/crombolo/server'

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_: Same<A, B>) => {}

const enquiry = formType({
  name: 'Enquiry',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    menu: { type: upload, name: 'Menu' },
  },
})
const mail = { to: 'a@shop.test', subject: 'Hello' }

export const send = formAction(enquiry, async (entry) => {
  const sent = await site().email.send({ ...mail, entry, attachUploads: true })
  if (!sent.isOk()) {
    same<typeof sent, Outcome<400 | 403 | 422>>(true)
    return sent
  }
  await site().http.post('https://crm.test', entry, { headers: { a: 'b' }, includeSensitive: true })
  await site().http.post('https://crm.test', entry.values)
  // A page of the form's own properties takes its values as they are.
  await site().content.create({
    parent: null,
    contentType: 'lead',
    name: entry.values.name,
    values: entry.values,
  })
  const kept = await entry.accept()
  if (kept.isOk()) await site().email.send({ ...mail, entry: kept.value })
  return kept
})
export const store = formAction(async (entry) => entry.accept())

export async function wrong() {
  await site().email.send({ ...mail, body: 'Hello', cc: ['b@shop.test'] })
  await site().email.send({ ...mail, template: 'emails/receipt', props: { order: 1 } })
  // @ts-expect-error: nothing to say
  await site().email.send(mail)
  // @ts-expect-error: the template writes the body
  await site().email.send({ ...mail, template: 'emails/receipt', body: 'Hello' })
  // @ts-expect-error: values are not an entry
  await site().email.send({ ...mail, entry: { name: 'Ada' } })
  // @ts-expect-error: to nobody
  await site().email.send({ subject: 'Hello', body: 'Hello' })
}
