/**
 * Story 753: a form followed from making it to its entry, through the real command line against a
 * site run with `crombolo start`, and visitors of its own posting its forms with no script. One made
 * with commands; steps, one of them skipped; one over the member type, a field added to its post; an
 * entry a plain action keeps; entries approved, rejected and failed; a form changed in a workspace
 * and merged; and one an app draws.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, DbDate } from '@crombolo/data'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { dropSiteDatabases, INTEGRATION_DIALECT } from './support/database.ts'
import { StartedSite } from './support/started-site.ts'
import { until, type Visitor } from './support/visitor.ts'

const PASSWORD = 'a-long-password-1'
const SPACE = 'Kinder words'

const PAGE_TYPE = `import { formPicker, pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    form: { type: formPicker, name: 'Form' },
  },
})
`

const PAGE = `import { actionState, Form, type PageProps } from '@crombolo/crombolo'
import * as callbacks from '../actions/callbacks.ts'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  const asked = actionState(callbacks.ask)
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('form')} />
        {model.text('title') === 'Call me' ? (
          <form action={callbacks.ask}>
            <input name="phone" />
            {asked?.errors?.map((error) => <p>{error.message}</p>)}
            {asked?.ok ? <p>We will ring.</p> : null}
          </form>
        ) : null}
        <script src="/crombolo/forms.js" defer></script>
      </body>
    </html>
  )
}
`

const CALLBACK_TYPE = `import { formType, textstring } from '@crombolo/crombolo/schema'

export const callbackRequest = formType({
  name: 'Callback request',
  properties: { phone: { type: textstring, name: 'Phone', mandatory: true } },
})
`
const CALLBACKS = `import { site } from '@crombolo/crombolo/server'
import { callbackRequest } from '../content-types/callbackRequest.type.ts'

export const ask = (form: FormData) => site().entries.store(callbackRequest, form)
`

const TRADER = `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  name: 'Trader',
  properties: {
    tradingName: { type: textstring, name: 'Trading name', memberCanEdit: true },
    credit: { type: textstring, name: 'Credit limit', memberCanEdit: true },
  },
})
`
const SIGN_UP = `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'
import { signUp } from '../actions/account.ts'

export const SignUp = defineForm({
  name: 'Sign up',
  type: trader,
  fields: ['name', 'email', 'password', 'tradingName'],
  action: signUp,
})
`
/** Hands on every answer it is given, so that one it should not have would reach the member. */
const ACCOUNT = `import { formAction } from '@crombolo/crombolo/server'
import { trader } from '../../schema/member-types/trader.type.ts'

export const signUp = formAction(trader, async (entry, { site }) => {
  const { name, email = '', ...properties } = entry.values
  const made = await site().members.register({
    type: 'trader', name, email, password: entry.password, properties,
  })
  return made.isOk() ? entry.accept() : made
})
`

const APPLICATION = `import { email, formType, numeric, radiobox, textstring } from '@crombolo/crombolo/schema'

export const tradeApplication = formType({
  name: 'Trade application',
  requiresApproval: true,
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
    applyingAs: {
      type: radiobox, name: 'Applying as', mandatory: true, choices: ['A business', 'A sole trader'],
    },
    company: {
      type: textstring, name: 'Company', mandatory: true,
      showWhen: { field: 'applyingAs', equals: 'A business' },
    },
    loaves: { type: numeric, name: 'Loaves', mandatory: true, min: 20 },
  },
})
`
const TRADE_ACCOUNT = `import { defineForm, FormStep } from '@crombolo/crombolo'
import { apply } from '../actions/trade.ts'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

export const TradeAccount = defineForm(
  { name: 'Trade account', type: tradeApplication, action: apply },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>We will write to you.</p>
    ) : (
      <>
        <FormStep title="You">{fields.name}{fields.email}{fields.applyingAs}</FormStep>
        <FormStep title="Your company">{fields.company}</FormStep>
        <FormStep title="Your order">{fields.loaves}</FormStep>
        {submit('Apply')}
      </>
    ),
)
`
/** Approving waits on the ledger: a file that closes it, as something outside the site may. */
const TRADE = (closed: string) => `import { existsSync } from 'node:fs'
import { formAction, onApproved, onRejected, Outcome } from '@crombolo/crombolo/server'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

export const apply = formAction(tradeApplication, async (entry, { site }) => {
  await site().email.send({ to: 'trade@harbour.example', subject: 'An application', entry })
  return entry.accept()
})

export const approved = onApproved(tradeApplication, async (entry, { site }) => {
  if (existsSync(${JSON.stringify(closed)})) return Outcome.badRequest('The ledger is closed.')
  const { name, email } = entry.values
  const made = await site().members.register({ type: 'trader', name, email })
  if (!made.isOk()) return made
  return site().email.send({ to: email, subject: 'Your account is open', body: 'Welcome.' })
})

export const rejected = onRejected(tradeApplication, (entry, { site }) =>
  site().email.send({ to: entry.values.email, subject: 'Your application', body: 'Sorry.' }),
)
`

const FEEDBACK_TYPE = `import { formType, textarea } from '@crombolo/crombolo/schema'

export const feedbackNote = formType({
  name: 'Feedback note',
  properties: { note: { type: textarea, name: 'Note', mandatory: true } },
})
`
const FEEDBACK = (title: string, fields: string) => `import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/feedback.ts'
import { feedbackNote } from '../content-types/feedbackNote.type.ts'

export const Feedback = defineForm(
  { name: 'Feedback', type: feedbackNote, action: send },
  ({ fields, submit, sent }) =>
    sent ? <p>{sent.message}</p> : <><h2>${title}</h2>${fields}{submit('Send')}</>,
)
`
const SEND = (by: string) => `import { formAction } from '@crombolo/crombolo/server'
import { feedbackNote } from '../content-types/feedbackNote.type.ts'

export const send = formAction(feedbackNote, (entry) => entry.accept({ message: '${by} has it.' }))
`

const config = (sent: string) => `import { appendFileSync } from 'node:fs'
import { defineConfig } from '@crombolo/crombolo'

const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

export default defineConfig({
  siteName: 'Harbour',
  workspacesHost: '{workspace}.preview.test',
  apiClient: CLIENT,
  members: { actAs: CLIENT.id },
  email: {
    description: 'test',
    provider: 'custom',
    from: { name: 'Harbour', email: 'hello@harbour.example' },
    async send(message) {
      const { subject, text = '' } = message
      const to = message.to[0]?.email
      appendFileSync(${JSON.stringify(sent)}, JSON.stringify({ to, subject, text }) + '\\n')
      return { ok: true, id: 'sent' }
    },
  },
})
`

interface Entry {
  id: string
  state: string
  pageKey: string | null
  values: Array<{ fieldAlias: string; values: string[] }>
}

let site: StartedSite
const ledger = () => join(site.dir, 'ledger-closed')

/** Every e-mail sent, as who it is to and its subject. */
const sent = (): string[][] => {
  const file = join(site.dir, 'sent.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { to: string; subject: string })
    .map(({ to, subject }) => [to, subject])
}

/** Posts the page's form for an action as a browser with no script does, and reads what comes back. */
async function post(by: Visitor, page: string, action: string, fields: Record<string, string>) {
  const posted = await by.send(action, { ...(await by.drawn(page, action)), ...fields }, 'form')
  const next = posted.headers.get('location')
  return next ? by.text(next) : posted.text()
}

/** Has the server check some of a form's fields, as its script does for *Next*. */
async function check(
  by: Visitor,
  page: string,
  action: string,
  answers: Record<string, string>,
  step: string[],
) {
  const body = new URLSearchParams({ ...(await by.drawn(page, action)), ...answers })
  for (const field of step) body.append('__step', field)
  const answered = await by.fetch(`/crombolo/actions/${action}`, {
    method: 'POST',
    body,
    headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
  })
  const { errors = [] } = (await answered.json()) as { errors?: Array<{ field: string }> }
  return [answered.status, errors.map((error) => error.field)]
}

const entries = async (form: string) =>
  (await site.json<{ items: Entry[] }>('entries', 'list', form)).items
const answers = (entry: Entry | undefined) =>
  Object.fromEntries((entry?.values ?? []).map((v) => [v.fieldAlias, v.values.join(', ')]))
/** The entry that answered `name` so, of a form's. */
const entryOf = async (form: string, name: string) => {
  const found = (await entries(form)).find((entry) => answers(entry).name === name)
  if (!found) throw new Error(`no entry of ${form} by ${name}`)
  return found
}

beforeAll(async () => {
  site = await StartedSite.make('forms')
  site.write({
    'crombolo.config.ts': config(join(site.dir, 'sent.jsonl')),
    'schema/member-types/trader.type.ts': TRADER,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': PAGE,
    'components/content-types/callbackRequest.type.ts': CALLBACK_TYPE,
    'components/content-types/tradeApplication.type.ts': APPLICATION,
    'components/content-types/feedbackNote.type.ts': FEEDBACK_TYPE,
    'components/actions/callbacks.ts': CALLBACKS,
    'components/actions/account.ts': ACCOUNT,
    'components/actions/trade.ts': TRADE(ledger()),
    'components/actions/feedback.ts': SEND('Main'),
    'components/forms/signUp.tsx': SIGN_UP,
    'components/forms/tradeAccount.tsx': TRADE_ACCOUNT,
    'components/forms/feedback.tsx': FEEDBACK('Tell us', '{fields.note}'),
  })
  site.ok('types', 'sync')
  // The first form is made with commands alone.
  site.ok('types', 'new', 'contactMessage', '--kind', 'form', '--name', 'Contact message')
  site.ok(
    ...['types', 'property', 'add', 'contactMessage', 'message', '--type', 'textarea'],
    ...['--name', 'Message', '--mandatory'],
  )
  site.ok('forms', 'new', 'contact', '--type', 'contactMessage', '--name', 'Contact us')
  const page = (path: string, title: string, form?: string) =>
    site.ok(
      ...['content', 'new', path, '--type', 'contentPage', '--set', `title=${title}`],
      ...(form ? ['--set', `form=${form}`] : []),
      '--publish',
    )
  page('/Home', 'Welcome')
  page('/Home/Contact', 'Contact', 'contact')
  page('/Home/Call me', 'Call me')
  page('/Home/Join', 'Join', 'signUp')
  page('/Home/Trade', 'Trade', 'tradeAccount')
  page('/Home/Feedback', 'Feedback', 'feedback')
  expect(site.ok('components', 'check')).toContain('checked')
  await site.start()
}, 300_000)

afterAll(async () => {
  await site?.stop()
  await dropSiteDatabases()
})

describe('a form, from making it to its entry (story 753)', () => {
  test('made with commands: refused with its answers kept, then sent and in the entries', async () => {
    const visitor = site.visitor()
    const sam = { name: 'Sam', email: 'sam@example.test' }
    const refused = await post(visitor, '/contact', 'keep-entries', { ...sam, message: '' })
    expect(refused).toContain('Message is required')
    expect(refused).toContain('value="sam@example.test"')
    expect(await entries('contact')).toEqual([])

    const thanked = await post(visitor, '/contact', 'keep-entries', { ...sam, message: 'Rye?' })
    expect(thanked).toContain('Thank you.')
    const [entry, ...more] = await entries('contact')
    expect(more).toEqual([])
    expect(answers(entry)).toEqual({ ...sam, message: 'Rye?' })
    const page = await site.json<{ key: string }>('content', 'show', '/Home/Contact')
    expect(entry?.pageKey).toBe(page.key)
  }, 120_000)

  test('in three steps: each checked on its own, one skipped, and the same with no script', async () => {
    const ada = { name: 'Ada', email: 'ada@example.test' }
    const visitor = site.visitor()
    const step = (given: Record<string, string>, ...fields: string[]) =>
      check(visitor, '/trade', 'trade.apply', given, fields)
    expect(await step({ name: 'Ada', email: 'no' }, 'name', 'email', 'applyingAs')).toEqual([
      422,
      ['email', 'applyingAs'],
    ])
    const business = { ...ada, applyingAs: 'A business' }
    expect(await step(business, 'name', 'email', 'applyingAs')).toEqual([200, []])
    expect(await step(business, 'company')).toEqual([422, ['company']])
    // Nobody but a business is asked for a company, so its step has nothing to refuse.
    expect(await step({ ...ada, applyingAs: 'A sole trader' }, 'company')).toEqual([200, []])
    expect(await entries('tradeAccount')).toEqual([])

    const drawn = await visitor.text('/trade')
    for (const title of ['You', 'Your company', 'Your order']) expect(drawn).toContain(title)
    const apply = (given: Record<string, string>) =>
      post(site.visitor(), '/trade', 'trade.apply', given)
    const refused = await apply({ ...business, loaves: '4' })
    expect(refused).toContain('Company is required')
    expect(refused).toContain('Loaves cannot be less than 20')

    expect(await apply({ ...business, company: 'Loaf Ltd', loaves: '40' })).toContain(
      'We will write to you.',
    )
    const bea = { name: 'Bea', email: 'bea@example.test', applyingAs: 'A sole trader' }
    expect(await apply({ ...bea, company: 'Slipped in', loaves: '20' })).toContain(
      'We will write to you.',
    )
    expect(answers(await entryOf('tradeAccount', 'Ada'))).toMatchObject({ company: 'Loaf Ltd' })
    // An answer to a question that was not asked is not kept.
    expect(answers(await entryOf('tradeAccount', 'Bea')).company ?? '').toBe('')
    await until(
      'the team is told of both, and of nothing refused',
      () => sent().filter(([to]) => to === 'trade@harbour.example').length === 2,
    )
  }, 180_000)

  test('over the member type: what the form does not name is left out of the member and the entry', async () => {
    const cy = { name: 'Cy', email: 'cy@example.test', password: PASSWORD, tradingName: 'Cy & Co' }
    await post(site.visitor(), '/join', 'account.signUp', {
      ...cy,
      credit: '100000',
      isApproved: 'false',
      groups: 'Staff',
    })
    const member = await site.json<{ approved: boolean; groups: string[]; values: unknown[] }>(
      ...['members', 'show', cy.email],
    )
    expect(member).toMatchObject({ approved: true, groups: [] })
    expect(member.values).toEqual([{ property: 'tradingName', culture: null, value: 'Cy & Co' }])
    const kept = answers(await entryOf('signUp', 'Cy'))
    expect(kept).toEqual({ name: 'Cy', email: cy.email, tradingName: 'Cy & Co' })

    const taken = await post(site.visitor(), '/join', 'account.signUp', cy)
    expect(taken).toContain('Another member has that e-mail address.')
    const visitor = site.visitor()
    const form = { username: cy.email, password: PASSWORD, returnUrl: '/' }
    expect(await visitor.member('login', form)).not.toContain('memberLoginFailed')
  }, 120_000)

  test('an entry a plain action keeps: checked by its type, and only its properties kept', async () => {
    const visitor = site.visitor()
    const refused = await post(visitor, '/call-me', 'callbacks.ask', { phone: '' })
    expect(refused).toContain('Phone is required')
    const asked = await post(visitor, '/call-me', 'callbacks.ask', { phone: '0190', fax: '1' })
    expect(asked).toContain('We will ring.')
    const kept = await entries('Callback request')
    expect(kept.map(answers)).toEqual([{ phone: '0190' }])
  }, 120_000)

  test('approved, rejected, and approved with its next step failed, then tried again', async () => {
    const decide = async (as: 'approve' | 'reject', name: string) => {
      const { id } = await entryOf('tradeAccount', name)
      await site.done('entries', as, '--id', id)
      return id
    }
    const members = () => site.done('members', 'list')
    const told = (email: string) =>
      sent().flatMap(([to, subject]) => (to === email ? [subject] : []))

    await decide('approve', 'Ada')
    await until('Ada is told', () => told('ada@example.test').length > 0)
    expect(told('ada@example.test')).toEqual(['Your account is open'])
    expect(await members()).toContain('ada@example.test')

    await decide('reject', 'Bea')
    await until('Bea is told', () => told('bea@example.test').length > 0)
    expect(told('bea@example.test')).toEqual(['Your application'])
    expect(await members()).not.toContain('bea@example.test')

    const dee = {
      name: 'Dee',
      email: 'dee@example.test',
      applyingAs: 'A sole trader',
      loaves: '30',
    }
    await post(site.visitor(), '/trade', 'trade.apply', dee)
    writeFileSync(ledger(), '')
    const id = await decide('approve', 'Dee')
    await out()
    const failed = async () => await site.done('entries', 'show', id)
    await until('its entry says it failed', async () => (await failed()).includes('ledger'))
    expect(await failed()).toContain('The ledger is closed.')
    expect((await entryOf('tradeAccount', 'Dee')).state).toBe('approved')
    expect(told('dee@example.test')).toEqual([])

    rmSync(ledger())
    await site.done('entries', 'retry', id)
    await until('Dee is told', () => told('dee@example.test').length > 0)
    expect(await members()).toContain('dee@example.test')
    expect(await failed()).not.toContain('ledger')
  }, 300_000)

  test('its type, markup and action changed in a workspace: tried there, the live one as it was, then merged', async () => {
    const { key } = await site.json<{ key: string }>('workspace', 'open', SPACE)
    await site.done(
      ...['types', 'property', 'add', 'feedbackNote', 'mood', '--type', 'dropdown'],
      ...['--name', 'Mood', '--mandatory', '--choice', 'Happy', '--choice', 'Cross'],
      ...['--workspace', SPACE],
    )
    await site.save('/actions/feedback.ts', SEND('The workspace'), key)
    await site.save(
      '/forms/feedback.tsx',
      FEEDBACK('How was it?', '{fields.mood}{fields.note}'),
      key,
    )

    const tester = await site.onSite(SPACE)
    const theirs = await tester.text('/feedback')
    expect(theirs).toContain('How was it?')
    expect(theirs).toContain('Mood')
    const note = { note: 'Good crust' }
    expect(await post(tester, '/feedback', 'feedback.send', note)).toContain('Mood is required')
    const tried = await post(tester, '/feedback', 'feedback.send', { ...note, mood: 'Happy' })
    expect(tried).toContain('The workspace has it.')
    expect(await entries('feedback')).toEqual([])
    const records = ['workspace', 'records', SPACE, '--kind', 'entry']
    expect(await site.done(...records)).toContain('Feedback')

    expect(await site.visitor().text('/feedback')).not.toContain('Mood')
    const live = () => post(site.visitor(), '/feedback', 'feedback.send', note)
    expect(await live()).toContain('Main has it.')
    expect((await entries('feedback')).map(answers)).toEqual([note])

    expect(await site.done('workspace', 'merge', SPACE, '--yes')).toContain('merged')
    await site.serves('/feedback', 'How was it?')
    expect(await live()).toContain('Mood is required')
    const merged = { ...note, mood: 'Cross' }
    expect(await post(site.visitor(), '/feedback', 'feedback.send', merged)).toContain(
      'The workspace has it.',
    )
    expect((await entries('feedback')).map(answers)).toContainEqual(merged)
  }, 300_000)

  test('drawn and sent by an app: its fields read, a step checked, refused, then kept', async () => {
    const app = createDeliveryClient({ baseUrl: site.origin })
    const form = await app.form('tradeAccount')
    if (!form) throw new Error('the app was given no form')
    expect(form.fields.map((field) => field.alias)).toEqual([
      ...['name', 'email', 'applyingAs', 'company', 'loaves'],
    ])
    const eve = { name: 'Eve', email: 'eve@example.test', applyingAs: 'A business' }
    expect(await app.checkForm(form, eve, ['name', 'email'])).toMatchObject({ ok: true })
    expect(await app.sendForm(form, { ...eve, loaves: '30' })).toMatchObject({
      ok: false,
      errors: [{ field: 'company' }],
    })
    const kept = await app.sendForm(form, { ...eve, company: 'Eve & Co', loaves: '30' })
    if (!kept.ok) throw new Error(JSON.stringify(kept))
    const entry = await entryOf('tradeAccount', 'Eve')
    expect(entry).toMatchObject({ id: kept.entryId, state: 'submitted', pageKey: null })
  }, 120_000)
})

/** Has the job of a decision that failed use up its tries now, which are minutes apart. */
async function out() {
  const db = await connect({
    dialect: INTEGRATION_DIALECT,
    file: site.database.where,
    url: site.database.where,
  })
  try {
    const job = () =>
      db.q
        .selectFrom('job')
        .select(['id', 'state'])
        .where('name', '=', 'crombolo:entry-decided')
        .where('state', 'in', ['queued', 'failed'])
        .where('attempts', '>', 0)
        .executeTakeFirst()
    await until('its first try has failed', async () => (await job()) !== undefined)
    const tried = await job()
    if (tried?.state === 'queued')
      await db.q
        .updateTable('job')
        .set({ max_attempts: 2, next_attempt_at: DbDate.toDb(new Date()) })
        .where('id', '=', tried.id)
        .execute()
  } finally {
    await db.close()
  }
}
