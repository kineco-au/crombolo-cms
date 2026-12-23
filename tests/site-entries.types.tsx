/** Story 743: what the compiler holds `site().entries.store` to. Compiled by `bun run check`, never run. */
import {
  checkboxList,
  dropdown,
  email,
  formType,
  memberType,
  numeric,
  pageType,
  textstring,
  trueFalse,
  upload,
} from '@crombolo/crombolo/schema'
import { type Outcome, site } from '@crombolo/crombolo/server'

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_: Same<A, B>) => {}

const callback = formType({
  name: 'Callback request',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
    guests: { type: numeric, name: 'Guests' },
    topic: { type: dropdown, name: 'Topic', choices: ['Sales', 'Support'] },
    days: { type: checkboxList, name: 'Days', choices: ['Monday', 'Tuesday'] },
    news: { type: trueFalse, name: 'News' },
    proof: { type: upload, name: 'Proof' },
  },
})
const trader = memberType({
  name: 'Trader',
  properties: { tradingName: { type: textstring, name: 'Trading name' } },
})
const article = pageType({
  name: 'Article',
  properties: { summary: { type: textstring, name: 'Summary' } },
})

/** An action that only stores is one line. */
export const store = (form: FormData) => site().entries.store(callback, form)

export async function answers(form: FormData) {
  const stored = await site().entries.store(callback, form)
  if (!stored.isOk()) {
    same<typeof stored, Outcome<400 | 403 | 422>>(true)
    return stored
  }
  same<typeof stored.value.values.name, string>(true)
  same<typeof stored.value.values.guests, number | undefined>(true)
  same<typeof stored.value.values.topic, 'Sales' | 'Support' | undefined>(true)
  // @ts-expect-error: the type asks for no such thing
  stored.value.values.fax
  return stored.value.key
}

export async function values(proof: File) {
  await site().entries.store(callback, { name: 'Ada', guests: 2, news: true, proof })
  await site().entries.store(callback, { days: ['Monday'], topic: null }, { name: 'By phone' })
  // @ts-expect-error: a number is not text
  await site().entries.store(callback, { guests: 'two' })
  // @ts-expect-error: not one of the choices
  await site().entries.store(callback, { topic: 'Billing' })
  // @ts-expect-error: the type has no such property
  await site().entries.store(callback, { fax: '1' })
}

export async function others(form: FormData) {
  const options = { fields: ['name', 'email', 'tradingName'], name: 'Trade sign-up' } as const
  const stored = await site().entries.store(trader, form, options)
  if (stored.isOk()) {
    stored.value.values.tradingName
    // @ts-expect-error: only the fields named are kept
    stored.value.values.username
  }
  await site().entries.store(
    article,
    { summary: 'Short' },
    { fields: ['summary'], name: 'Suggestions' },
  )
  // @ts-expect-error: a type that is not a form's says which fields, and a name
  await site().entries.store(trader, form)
  // @ts-expect-error: and the name as well
  await site().entries.store(trader, form, { fields: ['email'] })
  // @ts-expect-error: a password is never kept
  await site().entries.store(trader, form, { fields: ['password'], name: 'Trade sign-up' })
  // @ts-expect-error: only a member has an account
  await site().entries.store(article, form, { fields: ['username'], name: 'Suggestions' })
}
