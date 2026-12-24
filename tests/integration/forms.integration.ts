/**
 * Story 753: a form followed from making it to its entry, through the real command line against a
 * site run with `crombolo start`, and visitors of its own posting its forms with no script. One made
 * with commands; steps, one of them skipped; one over the member type, a field added to its post; an
 * entry a plain action keeps; entries approved, rejected and failed; a form changed in a workspace
 * and merged; one an app draws; one with an extension's field and function; an entry deleted with
 * every copy of its answers; and a site whose form is
 * as sites wrote them before 0.109.0, refused, converted and sent again.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: `bun run test:integration` runs
 * it, and CI on both databases.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, type Db, DbDate, FormEntryRepository } from '@crombolo/data'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { ERROR_KINDS } from '../../packages/cli/src/errors.ts'
import { addFixture } from '../support/bundles.ts'
import { tablesHolding } from '../support/every-table.ts'
import {
  crmService,
  FORMS_EXTENSION,
  formsExtension,
  formsGrant,
} from '../support/forms-extension.ts'
import { dropSiteDatabases, INTEGRATION_DIALECT } from './support/database.ts'
import { StartedSite } from './support/started-site.ts'
import { hiddenFields, until, type Visitor } from './support/visitor.ts'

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

const DELIVERY = `import { extensionField, formType, textstring } from '@crombolo/crombolo/schema'

export const delivery = formType({
  name: 'Delivery',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    postcode: {
      type: extensionField('${FORMS_EXTENSION}/postcode', { country: 'AU' }),
      name: 'Postcode',
      mandatory: true,
    },
  },
})
`
const DELIVERIES = `import { defineForm } from '@crombolo/crombolo'
import { ask } from '../actions/deliveries.ts'
import { delivery } from '../content-types/delivery.type.ts'

export const Deliveries = defineForm({ name: 'Deliveries', type: delivery, action: ask })
`
const ASK = `import { formAction } from '@crombolo/crombolo/server'
import { delivery } from '../content-types/delivery.type.ts'

export const ask = formAction(delivery, async (entry, { site }) => {
  await site().extension('${FORMS_EXTENSION}').handoff(entry)
  return entry.accept()
})
`

const LEAD = `import { email, formType, textstring, upload } from '@crombolo/crombolo/schema'

export const lead = formType({
  name: 'Lead',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true },
    email: { type: email, name: 'Email', mandatory: true },
    health: { type: textstring, name: 'Health', sensitive: true },
    menu: { type: upload, name: 'Menu' },
  },
})
`
const LEADS = `import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/leads.ts'
import { lead } from '../content-types/lead.type.ts'

export const Leads = defineForm({ name: 'Leads', type: lead, action: send })
`
/** Hands an entry to all that may keep a copy of it, its sensitive answer and its upload too. */
const SEND_LEAD = (crm: string) => `import { formAction } from '@crombolo/crombolo/server'
import { lead } from '../content-types/lead.type.ts'

export const send = formAction(lead, async (entry, { site }) => {
  const { name, email, health } = entry.values
  await site().email.send({
    to: 'leads@harbour.example', subject: name, entry, attachUploads: true, includeSensitive: true,
  })
  await site().http.post('${crm}/leads', { name, email, health })
  await site().jobs.enqueue('leads.add', { name, email, health })
  await site().jobs.enqueue('leads.check', { name, email, health })
  return entry.accept()
})
`
/** The site's own jobs: one that is done, and one that fails quoting what it was given. */
const LEAD_JOBS = `export async function add({ email }: { email: string }, { job }: any) {
  await job.progress(1, 1, 'Added ' + email)
}

export async function check({ email }: { email: string }) {
  throw new Error('No reply from ' + email)
}
`

const config = (
  sent: string,
  extensions = {},
  jobs = false,
) => `import { appendFileSync } from 'node:fs'
import { defineConfig } from '@crombolo/crombolo'
${jobs ? "import * as leads from './jobs/leads.ts'\n" : ''}
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

export default defineConfig({
  siteName: 'Harbour',
  workspacesHost: '{workspace}.preview.test',
  apiClient: CLIENT,
  members: { actAs: CLIENT.id },
  extensions: ${JSON.stringify(extensions)},
${jobs ? '  jobs: { leads },\n' : ''}  email: {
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
let crm: ReturnType<typeof crmService>
const ledger = () => join(site.dir, 'ledger-closed')

/** Every e-mail a site sent, as who it is to and its subject. */
const sent = (by = site): string[][] => {
  const file = join(by.dir, 'sent.jsonl')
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
  crm = crmService()
  for (const [name, fixture] of Object.entries(formsExtension(crm.url)))
    addFixture(site.folder, name, fixture)
  site.write({
    'crombolo.config.ts': config(join(site.dir, 'sent.jsonl'), formsGrant(crm.url), true),
    'jobs/leads.ts': LEAD_JOBS,
    'components/content-types/lead.type.ts': LEAD,
    'components/actions/leads.ts': SEND_LEAD(crm.url),
    'components/forms/leads.tsx': LEADS,
    'components/content-types/delivery.type.ts': DELIVERY,
    'components/actions/deliveries.ts': ASK,
    'components/forms/deliveries.tsx': DELIVERIES,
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
  page('/Home/Delivery', 'Delivery', 'deliveries')
  page('/Home/Lead', 'Lead', 'leads')
  expect(site.ok('components', 'check')).toContain('checked')
  await site.start()
}, 300_000)

afterAll(async () => {
  crm?.stop()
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

    expect(await site.done('workspace', 'publish', SPACE, '--yes')).toContain('published')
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

  test('with an extension’s field and function: checked by it, handed to it, and closed while it is off', async () => {
    const action = 'deliveries.ask'
    const visitor = site.visitor()
    const drawn = await visitor.text('/delivery')
    expect(drawn).toContain('data-country="AU"')
    const fay = { name: 'Fay', postcode: 'EC1A' }
    expect(await check(visitor, '/delivery', action, fay, ['name', 'postcode'])).toEqual([
      422,
      ['postcode'],
    ])
    const refused = await post(visitor, '/delivery', action, fay)
    expect(refused).toContain('That is not a postcode of AU')
    expect(refused).toContain('value="EC1A"')
    expect(await entries('deliveries')).toEqual([])

    const rightly = { ...fay, postcode: '3000' }
    expect(await post(visitor, '/delivery', action, rightly)).toContain('Thank you')
    expect((await entries('deliveries')).map(answers)).toEqual([rightly])
    await until('the extension hands it off, and nothing refused', () => crm.told.length > 0)
    expect(crm.told).toMatchObject([{ given: { form: 'deliveries', fields: rightly } }])
    await until('it says so', () => sent().some(([, subject]) => subject === 'Handed off'))

    const disable = ['extension', 'disable', FORMS_EXTENSION]
    const { confirmation_required } = ERROR_KINDS
    expect(await site.refused(confirmation_required.exitCode, ...disable)).toContain(
      'The form "Deliveries" uses its fields, and takes no more entries without it.',
    )
    const open = await visitor.drawn('/delivery', action)
    await site.done(...disable, '--yes')
    const formAt = async () =>
      hiddenFields(await site.visitor().text('/delivery'), `/crombolo/actions/${action}`)
    await until('its form is closed', async () => (await formAt()) === undefined)
    const late = await visitor.send(action, { ...open, ...rightly })
    expect(late.ok).toBe(false)
    expect(await late.text()).toContain('This form cannot be sent at the moment.')
    expect((await entries('deliveries')).map(answers)).toEqual([rightly])

    await site.done('extension', 'enable', FORMS_EXTENSION)
    await until('its form is open again', async () => (await formAt()) !== undefined)
    const gus = { name: 'Gus', postcode: '2000' }
    expect(await post(site.visitor(), '/delivery', action, gus)).toContain('Thank you')
    expect((await entries('deliveries')).map(answers)).toContainEqual(gus)
    await until('that is handed off too', () => crm.told.length === 2)
  }, 240_000)

  test('deleted: no table holds an answer, its upload is gone, and what waited is not sent', async () => {
    const zeph = { name: 'Zephyrine', email: 'zeph@example.test', health: 'Quinsy' }
    const otto = { name: 'Ottoline', email: 'otto@example.test', health: 'Croup' }
    crm.told.length = 0
    crm.answers.status = 503
    for (const [person, file] of [
      [zeph, 'zeph-menu.txt'],
      [otto, 'otto-menu.txt'],
    ] as const) {
      const visitor = site.visitor()
      const body = new FormData()
      const drawn = await visitor.drawn('/lead', 'leads.send')
      for (const [name, value] of Object.entries({ ...drawn, ...person })) body.append(name, value)
      body.append('menu', new File(['soup'], file, { type: 'text/plain' }))
      const answered = await visitor.fetch('/crombolo/actions/leads.send', {
        method: 'POST',
        body,
        headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
      })
      expect(answered.status, await answered.clone().text()).toBe(200)
    }
    const jobsNow = async () =>
      (
        await site.json<{
          items: Array<{ name: string; state: string; attempts: number; error: string | null }>
        }>('jobs', 'list', '--limit', '200')
      ).items
    /** Of each job of the two entries', how far it is: done, or tried once and to be tried again. */
    const settled = async () => {
      const jobs = await jobsNow()
      const of = (name: string) => jobs.filter((job) => job.name === name)
      return (
        sent().filter(([to]) => to === 'leads@harbour.example').length === 2 &&
        of('email.send').every((job) => job.state === 'succeeded') &&
        of('leads.add').filter((job) => job.state === 'succeeded').length === 2 &&
        [...of('http.post'), ...of('leads.check')].filter((job) => job.error).length === 4
      )
    }
    await until('the e-mails and a job are done, the posts and a job wait', settled)

    const files = () =>
      readdirSync(join(site.folder, 'media'), { recursive: true }).map(String).sort().join()
    expect(files()).toContain('zeph-menu.txt')
    const holding = () => stopped((db) => tablesHolding(db, ...Object.values(zeph), 'zeph-menu'))
    expect(await holding()).toEqual(expect.arrayContaining(['form_entry_value', 'job']))

    await site.start()
    await site.done(
      ...['entries', 'delete', '--all-forms', '--where', 'email=ZEPH@example.test', '--yes'],
    )
    expect(files()).not.toContain('zeph-menu')
    expect(files()).toContain('otto-menu.txt')
    expect(await holding()).toEqual([])

    // All that waits is due as the site starts again, and the address answers now.
    await stopped((db) =>
      db.q
        .updateTable('job')
        .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
        .where('state', '=', 'queued')
        .execute(),
    )
    crm.answers.status = 200
    crm.told.length = 0
    await site.start()
    await until('what waited for the entry that is left is sent', () => crm.told.length > 0)
    await until('nothing is left to send', async () =>
      (await jobsNow())
        .filter((job) => job.name === 'http.post')
        .every((j) => j.state === 'succeeded'),
    )
    expect(crm.told).toEqual([otto] as never)
    expect(sent().filter(([, subject]) => subject === zeph.name)).toHaveLength(1)
    expect((await entries('leads')).map((entry) => answers(entry).name)).toEqual([otto.name])
  }, 300_000)
})

const KEY = '7530753a-0753-4753-8753-075307530753'
/** A page as a site wrote it before, giving the form what was posted. */
const PAGE_BEFORE = `import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('form')} submission={submission} />
      </body>
    </html>
  )
}
`
const CONTACT_BEFORE = `import { form } from '@crombolo/crombolo/schema'
import { tellCrm } from '../../handlers/crm.ts'

export const contact = form({
  key: '${KEY}',
  name: 'Contact us',
  submitLabel: 'Send it',
  messageOnSubmit: 'We will write to you.',
  requiresApproval: true,
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'name', type: 'shortAnswer', caption: 'Your name', mandatory: true },
            { alias: 'email', type: 'email', caption: 'Your e-mail', mandatory: true },
            { alias: 'days', type: 'multipleChoice', caption: 'Days', values: ['Mon', 'Tue'] },
          ],
        },
      ],
    },
  ],
  get handlers() {
    return [
      { type: 'sendEmail', name: 'The team', settings: { to: 'team@harbour.example', subject: 'From {name}' } },
      { run: tellCrm, name: 'The CRM' },
      { type: 'sendEmail', name: 'Yes', on: 'approve', settings: { to: '{email}', subject: 'Yes, {name}' } },
    ]
  },
})
`
const HANDLER_BEFORE = (url: string) => `import { formHandler } from '@crombolo/crombolo/server'
import type { contact } from '../components/forms/contact.form.ts'

export const tellCrm = formHandler<typeof contact>(async (entry, context) => {
  const told = await context.fetch('${url}/leads', {
    method: 'POST',
    body: JSON.stringify({ given: entry.values.name, attempt: context.attempt }),
  })
  return told.ok ? undefined : { ok: false, error: 'The CRM said no', retry: true }
})
`

describe('a site as 0.108.0 left it (stories 751 and 753)', () => {
  let old: StartedSite
  let service: ReturnType<typeof crmService>
  afterAll(async () => {
    service?.stop()
    await old?.stop()
  })
  const has = (path: string) => existsSync(join(old.folder, path))
  const FORM = 'components/forms/contact.form.ts'
  const ada = { name: 'Ada', email: 'ada@example.test' }
  const listed = async () =>
    (await old.json<{ items: Entry[] }>('entries', 'list', 'contact')).items

  test('is refused at start, converted, and has its entries, its page and all its form did', async () => {
    old = await StartedSite.make('forms-before')
    service = crmService()
    const stand_in = 'components/forms/contact.tsx'
    old.write({
      'crombolo.config.ts': config(join(old.dir, 'sent.jsonl')),
      'schema/member-types/trader.type.ts': TRADER,
      'components/content-types/contentPage.type.ts': PAGE_TYPE,
      'components/content-types/contentPage.tsx': PAGE_BEFORE,
      // A picker holds a form's key, whichever way it was written: this one is only to pick it by.
      [stand_in]: `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'

export const Contact = defineForm({ key: '${KEY}', name: 'Contact us', type: trader, fields: ['name'] })
`,
    })
    old.ok('types', 'sync')
    old.ok(
      ...['content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Welcome'],
      ...['--set', 'form=contact', '--publish'],
    )
    rmSync(join(old.folder, stand_in))
    old.write({ [FORM]: CONTACT_BEFORE, 'handlers/crm.ts': HANDLER_BEFORE(service.url) })
    const waiting = await held(old, ada)

    const refused = await old.refusedStart()
    for (const words of [FORM, 'handlers/crm.ts', 'crombolo upgrade check --fix'])
      expect(refused).toContain(words)

    const checked = await old.done('upgrade', 'check')
    const becomes = [
      'components/content-types/contact.type.ts',
      'components/actions/forms/contact.ts',
      'components/forms/contact.tsx',
    ]
    expect(checked).toContain(`form     ${FORM}: ${becomes.join(', ')}`)
    expect([has(FORM), ...becomes.map(has)]).toEqual([true, false, false, false])

    expect(await old.done('upgrade', 'check', '--fix')).toContain(`${FORM} converted`)
    expect([has(FORM), has('handlers'), ...becomes.map(has)]).toEqual([
      ...[false, false],
      ...[true, true, true],
    ])
    await old.done('upgrade')
    await old.start()

    // What was sent before is where it was, and is approved as before.
    expect(await listed()).toMatchObject([{ id: waiting, state: 'submitted' }])
    expect(answers((await listed())[0])).toEqual({ ...ada, days: 'Mon, Tue' })
    await old.done('entries', 'approve', '--id', waiting)
    await until('Ada is told yes', () => sent(old).length > 0)
    expect(sent(old)).toEqual([[ada.email, 'Yes, Ada']])

    // And it is sent again, from the page that picked it.
    const bea = { name: 'Bea', email: 'bea@example.test' }
    const action = 'forms/contact.send'
    const visitor = old.visitor()
    expect(await visitor.text('/')).toContain('Send it')
    expect(await post(visitor, '/', action, { name: 'Bea' })).toContain('value="Bea"')
    expect(await post(visitor, '/', action, bea)).toContain('We will write to you.')
    expect((await listed()).map((entry) => answers(entry).name).sort()).toEqual(['Ada', 'Bea'])
    await until('the team is told', () => sent(old).length === 2)
    expect(sent(old)).toContainEqual(['team@harbour.example', 'From Bea'])
    await until('its handler runs, as a job', () => service.told.length > 0)
    expect(service.told).toEqual([{ given: 'Bea', attempt: 1 }])
  }, 300_000)
})

/** An entry waiting in the database as a release before 0.109.0 kept it, unmarked. */
async function held(by: StartedSite, given: { name: string; email: string }): Promise<string> {
  const db = await connect({
    dialect: INTEGRATION_DIALECT,
    file: by.database.where,
    url: by.database.where,
  })
  try {
    const { id } = await new FormEntryRepository(db).create({
      formKey: KEY,
      formAlias: 'contact',
      state: 'submitted',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [
        { fieldAlias: 'name', values: [given.name] },
        { fieldAlias: 'email', values: [given.email] },
        { fieldAlias: 'days', values: ['Mon', 'Tue'] },
      ],
    })
    return id
  } finally {
    await db.close()
  }
}

/** Looks in the site's database once the site has stopped, leaving it so. */
async function stopped<T>(look: (db: Db) => Promise<T>): Promise<T> {
  await site.halt()
  const db = await connect({
    dialect: INTEGRATION_DIALECT,
    file: site.database.where,
    url: site.database.where,
  })
  try {
    return await look(db)
  } finally {
    await db.close()
  }
}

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
