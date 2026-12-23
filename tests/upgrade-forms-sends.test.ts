/**
 * Story 751: what a form did once it was sent, and once its entry was approved, it does converted:
 * the same e-mails to the same people, the same post to a service, the same page, and the site's
 * own code given the same entry, from its action, from `onApproved` and from its jobs. And what a
 * site holds stays: its entries, the ones waiting, its Library forms on every page showing them,
 * and a form's words in each language. What it is compared with is what 0.108.0 did (story 752).
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DbDate,
  type FormEntry,
  FormHandlerRunRepository,
  heldLibraryFormNames,
  JobRepository,
  libraryFormsOfEntries,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dropJob, type EmailMessage, readFormsBefore, syncDomainsFile } from '@crombolo/server'
import {
  closeSites,
  convert,
  folder,
  listener,
  recorded,
  type Served,
  serve,
  serveBefore,
} from './support/converted-site.ts'
import {
  dialectUnderTest,
  freshDb,
  migratedDb,
  undoMigrationsSinceContentEditing,
} from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

setDefaultTimeout(180_000)
afterEach(closeSites)

const SCHEMA = '@crombolo/crombolo/schema'
const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const KEY = '9c4a7d1e-0751-4b2a-9f31-6d8e2c5a7b40'

const PAGE = {
  'components/content-types/contentPage.type.ts': `import { formPicker, pageType } from '${SCHEMA}'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
  'components/content-types/contentPage.tsx': `import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return <main><Form form={model.value('form')} submission={submission} /></main>
}
`,
}

const FIELDS = `
          { alias: 'name', type: 'shortAnswer', caption: 'Your name', mandatory: true },
          { alias: 'email', type: 'email', caption: 'Your e-mail' },
          { alias: 'days', type: 'multipleChoice', caption: 'Days', values: ['Mon', 'Tue'] },
          { alias: 'guests', type: 'number', caption: 'Guests' },
          { alias: 'health', type: 'longAnswer', caption: 'Health', sensitive: true },
          { alias: 'news', type: 'checkbox', caption: 'News' },
          { alias: 'menu', type: 'fileUpload', caption: 'Menu' },`

/** A site whose forms do everything a form's file could. */
const files = (service: string) => ({
  ...PAGE,
  'schema/schema.ts': SCHEMA_TS,
  'crombolo.config.ts':
    "import { defineConfig } from '@crombolo/crombolo'\n\nexport default defineConfig({ siteName: 'A site' })\n",
  'components/content-types/lead.type.ts': `import { pageType, textstring } from '${SCHEMA}'

export const lead = pageType({
  name: 'Lead',
  allowAtRoot: true,
  properties: { who: { type: textstring, name: 'Who' }, when: { type: textstring, name: 'When' } },
})
`,
  'components/content-types/lead.tsx':
    "export default ({ model }) => <p>{model.text('who')} on {model.text('when')}</p>\n",
  'components/emails/receipt.tsx': `export default function Receipt({ form, fields, value, entry, subject, site }) {
  return (
    <main>
      <h1>{subject} from {form.name}, {site.url}</h1>
      <ul>{fields.map((f) => <li>{f.alias} {f.caption} {f.type}={f.leftOut ? 'left out' : f.values.join()}{f.answered ? '' : '-'}</li>)}</ul>
      <p>{value('name')} {entry.id ? 'kept' : 'not kept'}</p>
    </main>
  )
}
`,
  'handlers/crm.ts': `import { formHandler, formValidator } from '@crombolo/crombolo/server'
import type { contact } from '../components/forms/contact.form.ts'

const tell = async (what: string, entry: unknown, attempt: number, send: typeof fetch) => {
  const told = await send('${service}/' + what, { method: 'POST', body: JSON.stringify({ entry, attempt }) })
  return told.ok ? undefined : { ok: false as const, error: 'The CRM said ' + told.status, retry: true }
}
export const tellCrm = formHandler<typeof contact>((entry, context) =>
  tell('crm', entry, context.attempt, context.fetch as typeof fetch))
export const mailIt = formHandler<typeof contact>(async (entry, context) =>
  context.sendEmail({ to: [{ email: 'own@shop.test' }], subject: 'Own', text: 'For ' + entry.values.name }) as never)
export const welcome = formHandler<typeof contact>((entry, context) =>
  tell('welcome', entry, context.attempt, context.fetch as typeof fetch))
export const checkContact = formValidator<typeof contact>((entry) => {
  if (entry.values.name === 'Throw') throw new Error('It broke')
  if (entry.values.name === 'Nobody') return 'Not from nobody'
  if ((entry.values.guests ?? 0) > 4) return { guests: 'So many?' }
  const none: Record<string, string> = {}
  return entry.values.name === 'Empty' ? none : undefined
})
`,
  'components/forms/contact.form.ts': `import { form } from '${SCHEMA}'
import { checkContact, mailIt, tellCrm } from '../../handlers/crm.ts'
import { lead } from '../content-types/lead.type.ts'

export const contact = form({
  key: '${KEY}',
  name: 'Contact us',
  submitLabel: 'Send',
  messageOnSubmit: 'Thank you, from the form.',
  requiresApproval: true,
  get validator() {
    return checkContact
  },
  pages: [{ groups: [{ fields: [${FIELDS}
  ] }] }],
  get handlers() {
    return [
      { type: 'sendEmail', name: 'The team', settings: { to: 'team@shop.test, desk@shop.test', cc: 'copy@shop.test', subject: 'From {name} on {days} {nothing}', replyTo: '{email}', attachUploads: true } },
      { type: 'sendEmail', name: 'The visitor', settings: { to: '{email}', subject: 'Thanks, {NAME}', template: 'emails/receipt' } },
      { type: 'sendEmail', name: 'The rest', settings: { to: 'all@shop.test', bcc: 'hidden@shop.test', from: 'other@shop.test', subject: 'All', body: '{name} has "{health}", {guests} and {news}.', includeSensitive: true } },
      { type: 'sendToUrl', name: 'The hook', settings: { url: '${service}/hook', headers: { 'X-Source': 'web' } } },
      { type: 'saveAsContent', name: 'A page', settings: { contentType: lead, parent: 'root', nameField: 'name', map: { name: 'who', days: 'when' }, publish: true } },
      { run: tellCrm, name: 'The CRM' },
      { run: mailIt, name: 'Its own e-mail' },
      { type: 'sendEmail', name: 'Yes', on: 'approve', settings: { to: '{email}', subject: 'Yes, {name}', template: 'emails/receipt' } },
      { type: 'sendToUrl', name: 'Yes, hook', on: 'approve', settings: { url: '${service}/approved' } },
    ]
  },
})
`,
  'components/forms/apply.form.ts': `import { form } from '${SCHEMA}'
import { welcome } from '../../handlers/crm.ts'

export const apply = form({
  name: 'Apply',
  requiresApproval: true,
  pages: [{ groups: [{ fields: [${FIELDS}
  ] }] }],
  get handlers() {
    return [{ run: welcome, name: 'Welcome', on: 'approve' }]
  },
})
`,
  'components/forms/unkept.form.ts': `import { form } from '${SCHEMA}'

export const unkept = form({
  name: 'Unkept',
  storeEntries: false,
  pages: [{ groups: [{ fields: [
    { alias: 'name', type: 'shortAnswer', caption: 'Your name', mandatory: true },
  ] }] }],
  get handlers() {
    return [{ type: 'sendEmail', name: 'The team', settings: { to: 'team@shop.test', subject: '{name}', template: 'emails/receipt' } }]
  },
})
`,
})

const mail = (message: EmailMessage) => ({
  to: message.to.map(({ email }) => email),
  cc: (message.cc ?? []).map(({ email }) => email),
  bcc: (message.bcc ?? []).map(({ email }) => email),
  replyTo: message.replyTo?.email,
  from: message.from?.email,
  // One space for several, as a mail program shows them.
  subject: message.subject.replace(/\s+/g, ' ').trim(),
  text: message.text?.replace(/\/media\/[^/]+\//g, '/media/x/'),
  html: message.html?.replace(/\/media\/[^/]+\//g, '/media/x/'),
  attachments: (message.attachments ?? []).map(({ filename, bytes }) => [
    filename,
    new TextDecoder().decode(bytes),
  ]),
})
const bySubject = (a: { subject: string }, b: { subject: string }) =>
  a.subject < b.subject ? -1 : 1
const menu = () => new File(['soup'], 'menu.txt', { type: 'text/plain' })
const ADA = {
  name: 'Ada',
  email: 'ada@example.test',
  days: ['Mon', 'Tue'],
  guests: '3',
  health: 'A bad knee',
  news: 'true',
}

/** What a service was told, its ids and dates told apart from none and no more. */
const toldTo = (service: ReturnType<typeof listener>) =>
  service.told
    .map(({ path, headers, body }) => ({
      path,
      source: headers.get('x-source'),
      body: JSON.parse(
        JSON.stringify(body)
          .replace(/"entryId":"[^"]+"/, '"entryId":"id"')
          .replace(/"submittedAt":"\d[^"]+"/, '"submittedAt":"then"')
          .replace(/\/media\/[^/]+\//g, '/media/x/'),
      ),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : 1))

const decide = async (s: Served, id: string, state: string) =>
  expect((await s.h.post(`${ENTRIES}/entries/${id}/state`, { state })).status).toBe(200)

describe(`what a form did (story 751, ${dialectUnderTest})`, () => {
  test('is done converted, on submit and on approval: e-mails, a service, a page and the site’s own code', async () => {
    const run = async () => {
      const service = listener()
      const at = folder('forms-send', files(service.url))
      const plan = await convert(at)
      expect(plan.left).toEqual([])
      expect(plan.converts.find(({ form }) => form === 'contact')?.notes).toEqual([
        expect.stringContaining('content.actAs'),
      ])
      const s = await serve(at)
      await s.publish('Home', [{ alias: 'form', value: KEY }])
      const refused: unknown[] = []
      for (const [name, guests] of [
        ['Nobody', '1'],
        ['Ada', '5'],
        ['Throw', '1'],
        ['Empty', '1'],
      ] as const)
        refused.push((await s.outcome('contact', { ...ADA, name, guests })).errors)
      expect(s.inbox).toEqual([])
      // What the one that passed queued is not looked at.
      await s.settle()
      await s.clear()
      service.told.length = 0

      const answer = await s.send('contact', { ...ADA, menu: menu() }, { json: false })
      expect(answer.status).toBe(303)
      const thanks = await s.html()
      await s.settle()
      const submitted = { inbox: s.inbox.map(mail).sort(bySubject), told: toldTo(service) }
      const page = await (await s.fetch('/ada')).text()

      const stored = await s.stored()
      s.inbox.length = 0
      service.told.length = 0
      const [entry] = (await s.entries.list({})).items
      await decide(s, entry?.id as string, 'approved')
      await s.settle()
      const approved = { inbox: s.inbox.map(mail).sort(bySubject), told: toldTo(service) }

      // Someone who gives no address is written to by nobody, and the rest goes.
      await s.clear()
      service.told.length = 0
      await s.send('contact', { name: 'Bee' })
      await s.settle()
      const without = { inbox: s.inbox.map(mail).sort(bySubject), told: toldTo(service) }
      return {
        refused,
        thanks: thanks.includes('Thank you, from the form.'),
        submitted,
        page: page.includes('Ada on Mon, Tue'),
        stored,
        approved,
        without,
      }
    }
    const is = await run()
    const was = recorded<typeof is>('sends')
    expect(was.submitted.inbox).toHaveLength(4)
    expect(was.submitted.told.map(({ path }) => path)).toEqual(['/crm', '/hook'])
    expect(was.approved.inbox).toHaveLength(1)
    expect(was.page && was.thanks).toBe(true)
    // A box is a box to a design, whichever kind it was; the rest is word for word.
    expect(is).toEqual(was)
  })

  test('a form that keeps no entries keeps none, and sends what it did', async () => {
    const at = folder('forms-unkept', files('http://localhost:1'))
    await convert(at)
    const s = await serve(at)
    await s.publish('Home', [{ alias: 'form', value: 'unkept' }])
    expect(await (await s.send('unkept', { name: 'Ada' })).json()).toMatchObject({ ok: true })
    await s.settle()
    const is = { inbox: s.inbox.map(mail), stored: await s.stored() }
    const was = recorded<typeof is>('unkept')
    expect(was.stored).toEqual([])
    expect(was.inbox[0]?.html).toContain('not kept')
    expect(is).toEqual(was)
  })

  test('the compiler takes all that is written, the site’s own code as it was', async () => {
    const at = folder('forms-typed', {
      ...files('https://crm.example'),
      'components/forms/words.form.ts': `import { form } from '${SCHEMA}'

export const words = form({
  name: 'Words',
  stepPages: true,
  redirectTo: '${KEY}',
  pages: [
    { caption: 'Zero', groups: [{ fields: [{ alias: 'on', type: 'checkbox', caption: 'On' }] }] },
    { caption: 'One', groups: [{ columns: 2, condition: { action: 'hide', rules: [{ field: 'on', operator: 'isEmpty' }] }, fields: [{ alias: 'size', type: 'singleChoice', caption: 'Size', values: ['S', 'L'], defaultValue: 'S', cssClass: 'wide' }] }] },
    { caption: 'Two', groups: [{ fields: [{ alias: 'when', type: 'date', caption: 'When', defaultValue: '2026-12-31' }, { alias: 'from', type: 'hidden', caption: 'From', defaultValue: 'web' }] }] },
  ],
})
`,
      'tsconfig.json': JSON.stringify({
        extends: '../../tsconfig.json',
        include: ['components', 'jobs', 'crombolo.config.ts'],
      }),
    })
    const plan = await convert(at, {
      addresses: new Map([[KEY, '/thanks']]),
      library: [{ key: 'k', name: 'Sales', formKey: 'words', recipients: ['a@shop.test'] }],
    })
    expect(plan.left).toEqual([])
    expect(plan.library.type).toBe('formBlock')
    const tsc = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc')
    const run = Bun.spawnSync(['bun', tsc, '--noEmit', '-p', at.root])
    // Of what the conversion wrote alone, the CMS's own sources being read with it.
    const said = run.stdout.toString().split('\n')
    expect(
      said.filter((line) => [...plan.writes.keys()].some((file) => line.includes(file))),
    ).toEqual([])
    expect(run.stderr.toString()).toBe('')
  })

  test('a visitor is sent on to the page it named, and an entry approved is saved as a page', async () => {
    const thanks = '0b6f3d6e-0751-4b2a-9f31-6d8e2c5a7b41'
    const more = {
      'components/forms/away.form.ts': `import { form } from '${SCHEMA}'
import { lead } from '../content-types/lead.type.ts'

export const away = form({
  name: 'Away',
  redirectTo: '${thanks}',
  requiresApproval: true,
  pages: [{ groups: [{ fields: [{ alias: 'name', type: 'shortAnswer', caption: 'Name' }] }] }],
  get handlers() {
    return [{ type: 'saveAsContent', name: 'A page', on: 'approve', settings: { contentType: lead, parent: 'root', nameField: 'name', map: { name: 'who' }, publish: true } }]
  },
})
`,
    }
    const { at, old, arrive } = await serveBefore('forms-away', {
      ...files('http://localhost:1'),
      ...more,
    })
    await old.publish('Home', [{ alias: 'form', value: 'away' }])
    await old.publish('Thank you', [], 'contentPage', thanks)
    arrive()
    const plan = await convert(at, old.h)
    expect(plan.left).toEqual([])
    await old.h.db.close()

    const s = await serve(at, { keepDatabase: true })
    const answer = await s.send('away', { name: 'Cee' }, { json: false })
    expect(answer.headers.get('location')).toBe('/thank-you')
    const [entry] = (await s.entries.list({})).items
    await decide(s, entry?.id as string, 'approved')
    await s.settle()
    expect(await s.html('/cee')).toContain('Cee on')
  })

  test('the site’s own code is tried again as a job, given what it was', async () => {
    const service = listener()
    const at = folder('forms-job', files(service.url))
    await convert(at)
    const s = await serve(at)
    await s.publish('Home', [{ alias: 'form', value: KEY }])
    service.answers.status = 500
    await s.send('contact', { ...ADA, menu: menu() })
    await s.h.server.backgroundJobs.runDue()
    const waiting = (await new JobRepository(s.db).list({ owner: 'site', state: 'queued' })).items
    expect(waiting).toEqual([
      expect.objectContaining({
        name: 'forms.tellCrm',
        attempts: 1,
        maxAttempts: 5,
        lastError: expect.stringContaining('The CRM said 500'),
      }),
    ])
    service.answers.status = 200
    service.told.length = 0
    await s.db.q
      .updateTable('job')
      .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
      .execute()
    await s.h.server.backgroundJobs.runDue()
    expect(toldTo(service)[0]?.body).toEqual({
      attempt: 2,
      entry: {
        form: { key: KEY, alias: 'contact', name: 'Contact us' },
        entryId: 'id',
        values: {
          name: 'Ada',
          email: 'ada@example.test',
          days: ['Mon', 'Tue'],
          guests: 3,
          health: 'A bad knee',
          news: true,
          menu: ['/media/x/menu.txt'],
        },
        labels: {},
      },
    })
  })

  test('entries from before are there under it, and one waiting is approved by what it is now', async () => {
    const service = listener()
    const { at, old, arrive } = await serveBefore('forms-held', files(service.url))
    await old.publish('Home', [{ alias: 'form', value: 'apply' }])
    for (const held of recorded<FormEntry[]>('held-entries').reverse()) {
      await old.entries.create(held)
      await Bun.sleep(5)
    }
    const before = await old.stored()
    expect(before).toHaveLength(2)
    arrive()
    await convert(at, old.h)
    await old.h.db.close()

    const s = await serve(at, { keepDatabase: true })
    expect(await s.stored()).toEqual(before)
    const listed = await s.h.json<{
      total: number
      items: Array<{ id: string }>
      columns: unknown[]
    }>(`${ENTRIES}/entries?show=everything&form=apply&search=Ada`)
    expect(listed.columns).toHaveLength(4)
    const csv = await (await s.h.call(`${ENTRIES}/forms/apply/csv`)).text()
    expect(csv).toContain('Ada')
    expect(csv).toContain('Your e-mail')
    const ada = (await s.entries.list({})).items.find((entry) =>
      entry.values.some(({ values }) => values.includes('Ada')),
    )
    const shown = await s.h.json<{ entry?: unknown }>(`${ENTRIES}/entries/${ada?.id}`)
    expect(JSON.stringify(shown)).toContain('Your name')
    await decide(s, ada?.id as string, 'approved')
    await s.settle()
    expect(toldTo(service)).toEqual([
      {
        path: '/welcome',
        source: null,
        body: {
          attempt: 1,
          entry: expect.objectContaining({
            form: { key: 'apply', alias: 'apply', name: 'Apply' },
            entryId: 'id',
            values: expect.objectContaining({ guests: 3, menu: ['/media/x/menu.txt'] }),
          }),
        },
      },
    ])
    // The page's picker held the form's alias, and still does.
    expect(await s.drawn('apply')).toContain('Your name')
  })

  test('a post from a page drawn before is told the page has changed, and nothing is run or kept', async () => {
    const service = listener()
    const at = folder('forms-open', files(service.url))
    await convert(at)
    const s = await serve(at)
    await s.publish('Home', [{ alias: 'form', value: KEY }])
    const page = recorded<string>('page-open')
    const post = (headers: Record<string, string>, more: Record<string, string> = {}) => {
      const body = new FormData()
      for (const [tag] of page.matchAll(/<input[^>]*type="hidden"[^>]*>/g))
        body.append(/name="([^"]+)"/.exec(tag)?.[1] ?? '', /value="([^"]*)"/.exec(tag)?.[1] ?? '')
      for (const [name, value] of Object.entries({ name: 'Ada', ...more })) body.append(name, value)
      return s.fetch(/action="([^"]+)"/.exec(page)?.[1] as string, {
        method: 'POST',
        body,
        headers,
      })
    }
    const browser = await post({ referer: 'http://localhost/contact?a=1&b=2', accept: 'text/html' })
    expect(browser.status).toBe(410)
    const said = await browser.text()
    expect(said).toContain(
      'This page has changed since you opened it. Load it again to send your form.',
    )
    expect(said).toContain('href="/contact?a=1&amp;b=2"')
    const script = await post({ accept: 'application/json' })
    expect(script.status).toBe(410)
    expect(await script.json()).toMatchObject({
      ok: false,
      errors: [{ field: '', message: expect.stringContaining('This page has changed') }],
    })
    // One page of a form in steps goes on, to be told as the whole is sent.
    const step = await post({ accept: 'application/json' }, { _crombolo_page: '0' })
    expect(step.status).toBe(410)
    expect(await step.json()).not.toHaveProperty('errors')
    expect(await s.stored()).toEqual([])
    await s.settle()
    expect([s.inbox, service.told]).toEqual([[], []])
  })
})

describe(`a site's Library forms (story 751, ${dialectUnderTest})`, () => {
  const libraryForm = async (
    s: Served,
    name: string,
    words: Record<string, unknown>,
    publish = true,
  ) => {
    const type = await new ContentTypeRepository(s.db).byAlias('contactElement')
    const created = await s.h.post(`${V1}/element`, {
      documentType: { id: type?.key },
      parent: null,
      values: Object.entries(words).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (publish)
      expect((await s.h.put(`${V1}/element/${key}/publish`, { cultures: [] })).status).toBe(200)
    return key
  }

  test('become elements of a type in its code, with the words they had, on each page showing them', async () => {
    const service = listener()
    const { 'components/forms/contact.form.ts': contact, ...others } = files(service.url)
    const { at, old, arrive } = await serveBefore('forms-library', {
      ...others,
      // An e-mail on approval to an address on a Library form is what a form is left for.
      'components/forms/contact.form.ts': contact.replace(
        / *\{ type: 'sendEmail', name: 'Yes'.*\n/,
        '',
      ),
    })
    // The type each form had for its Library forms, as 0.108.0 made it.
    await new ContentTypeRepository(old.db).save(
      recorded<Parameters<ContentTypeRepository['save']>[0]>('library-type'),
    )
    const sales = await libraryForm(old, 'Sales', {
      heading: 'Talk to sales',
      introduction: '<p>We reply <strong>today</strong>.</p>',
      submitLabel: 'Ask sales',
      messageOnSubmit: 'Sales will write.',
      recipients: 'sales@shop.test; lead@shop.test',
    })
    await old.publish('Home', [{ alias: 'form', value: sales }])
    await old.entries.create({
      ...{ formKey: KEY, formAlias: 'contact', libraryKey: sales, culture: null, pageKey: null },
      ...{ ipHash: null, userAgent: null, values: [] },
    })
    const thanks = await old.publish('Thanks')
    const onward = await libraryForm(old, 'Onward', {
      redirectTo: thanks,
    })
    const draft = await libraryForm(old, 'Draft', { heading: 'Not yet' }, false)
    await old.publish('Second', [{ alias: 'form', value: sales }])
    await old.publish('Third', [{ alias: 'form', value: onward }])
    await old.publish('Fourth', [{ alias: 'form', value: draft }])
    arrive()

    const plan = await convert(at, old.h)
    expect(plan.left).toEqual([])
    expect(plan.library.type).toBe('formBlock')
    expect(plan.library.forms.map(({ name }) => name).sort()).toEqual(['Draft', 'Onward', 'Sales'])
    await old.h.db.close()

    const s = await serve(at, { keepDatabase: true })
    expect(await heldLibraryFormNames(s.db)).toEqual([])
    // An entry that came through one is still found by its name.
    expect(await libraryFormsOfEntries(s.db)).toEqual([{ key: sales, name: 'Sales', formKey: KEY }])
    for (const path of ['/', '/second']) {
      const html = await s.html(path)
      expect(html).toContain('<h2 class="crombolo-form__heading">Talk to sales</h2>')
      expect(html).toContain('We reply <strong>today</strong>.')
      expect(await s.drawn('contact', path)).toContain('>Ask sales</button>')
      // An address an editor wrote is not for a visitor.
      expect(html).not.toContain('sales@shop.test')
    }
    expect(await s.html('/fourth')).not.toContain('<form')

    // Sent, it says the editor's thanks, and tells the people they named.
    expect((await s.send('contact', ADA, { json: false })).status).toBe(303)
    expect(await s.html()).toContain('Sales will write.')
    await s.settle()
    const [team] = s.inbox.filter(({ subject }) => subject.startsWith('From Ada'))
    expect(team?.to.map(({ email }) => email)).toEqual(['sales@shop.test', 'lead@shop.test'])
    const away = await s.send('contact', ADA, { json: false, page: '/third' })
    expect(away.headers.get('location')).toBe('/thanks')

    // In the back office each is an element of that type, its form picked and its words in place.
    const element = await s.h.json<{
      documentType: { id: string }
      values: Array<{ alias: string; value: unknown }>
    }>(`${V1}/element/${sales}`)
    const type = await new ContentTypeRepository(s.db).byAlias('formBlock')
    expect(element.documentType.id).toBe(type?.key as string)
    expect(
      Object.fromEntries(element.values.map(({ alias, value }) => [alias, value])),
    ).toMatchObject({
      form: KEY,
      heading: 'Talk to sales',
      button: 'Ask sales',
      thanks: 'Sales will write.',
      recipients: 'sales@shop.test; lead@shop.test',
    })
    // It is edited as any is: its words changed and published show.
    const saved = await s.h.put(`${V1}/element/${sales}`, {
      ...element,
      values: element.values.map((one) =>
        one.alias === 'button' ? { ...one, value: 'Ask us' } : one,
      ),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await s.h.put(`${V1}/element/${sales}/publish`, { cultures: [] })).status).toBe(200)
    expect(await s.drawn('contact')).toContain('>Ask us</button>')
    // A page's picker names the element it holds.
    const picks = await s.h.json<{
      elements: Array<{ key: string; name: string; published: boolean }>
    }>(`${BACKOFFICE}/crombolo/api/forms/made-forms`)
    expect(picks.elements).toContainEqual(
      expect.objectContaining({ key: sales, name: 'Sales', published: true }),
    )
    expect(picks.elements).toContainEqual(expect.objectContaining({ key: draft, published: false }))
    // The type they were made from is gone with them.
    expect(await new ContentTypeRepository(s.db).byAlias('contactElement')).toBeUndefined()
  })
})

describe(`what stops the conversion (story 751, ${dialectUnderTest})`, () => {
  test('is read of a database from before there were Library forms, which has none', async () => {
    const db = await migratedDb()
    try {
      await undoMigrationsSinceContentEditing(db)
      expect(await readFormsBefore(db, [])).toMatchObject({ library: [], runs: [], workspaces: [] })
    } finally {
      await db.close()
      // Postgres is shared, and still says it is up to date: the next test rebuilds it.
      await (await freshDb()).close()
    }
  })

  test('a workspace that changed a form, and a handler still waiting, are named; one that did not follows', async () => {
    const service = listener()
    const { at, old, arrive } = await serveBefore('forms-stops', files(service.url), {
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
    })
    await old.publish('Home', [{ alias: 'form', value: KEY }])
    const workspace = async (name: string) => {
      const made = await old.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name })
      const { key } = (await made.json()) as { key: string }
      return { key, id: (await new WorkspaceRepository(old.db).byKey(key))?.id as number }
    }
    const spring = await workspace('Spring')
    const autumn = await workspace('Autumn')
    const own = new WorkspaceFileRepository(old.db)
    const path = 'components/forms/unkept.form.ts'
    await own.write(
      spring.id,
      path,
      (files(service.url)[path] as string).replace("'Unkept'", "'Kept'"),
      'additive',
    )
    // What the form's seven handlers had queued for one post.
    for (const { entry_id: _, ...run } of recorded<Array<Record<string, string>>>('waiting-runs'))
      await old.db.exec(
        `INSERT INTO form_handler_run (${Object.keys(run).join(', ')})
         VALUES (${Object.keys(run)
           .map(() => '?')
           .join(', ')})`,
        Object.entries(run).map(([column, value]) =>
          /_date$|_after$/.test(column) ? DbDate.toDb(new Date(value)) : value,
        ),
      )
    const runs = await new FormHandlerRunRepository(old.db).unfinished()
    expect(runs).toHaveLength(7)
    arrive()

    const stopped = await convert(at, old.h)
    expect(stopped.stops).toHaveLength(8)
    expect(stopped.stops[0]).toMatchObject({ kind: 'workspace', name: 'Spring' })
    expect(stopped.stops[0]?.message).toContain(path)
    expect(stopped.stops[1]?.message).toContain('crombolo jobs drop ')
    expect(await Bun.file(join(at.root, path)).exists()).toBe(true)

    // Dropped, done and undone, nothing is left in the way.
    const by = { name: 'Ada', source: 'cli' as const }
    const [first] = runs
    await dropJob(old.db, first?.id.slice(0, 8) as string, by)
    await old.db.q
      .updateTable('form_handler_run')
      .set({ state: 'running' })
      .where('id', '=', runs[1]?.id as string)
      .execute()
    expect((await convert(at, old.h)).stops.map(({ message }) => message)).toContainEqual(
      expect.stringContaining('is running'),
    )
    await expect(dropJob(old.db, runs[1]?.id as string, by)).rejects.toThrow(
      'Only a job that is waiting can be dropped.',
    )
    await old.db.q.updateTable('form_handler_run').set({ state: 'done' }).execute()
    await new WorkspaceRepository(old.db).discard(spring.id, null)
    const done = await convert(at, old.h)
    expect(done.stops).toEqual([])
    expect(done.converts).toHaveLength(3)
    await old.h.db.close()

    const s = await serve(at, {
      keepDatabase: true,
      config: { workspaces: true, workspacesHost: '{workspace}.preview.test' },
    })
    const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${autumn.key}/open`, {
      path: '/',
    })
    const { url } = (await opening.json()) as { url: string }
    const entered = await s.h.server.fetch(new Request(url, { redirect: 'manual' }))
    const cookie = entered.headers
      .getSetCookie()
      .map((one) => one.split(';')[0])
      .join('; ')
    const seen = await s.h.server.fetch(new Request(new URL('/', url), { headers: { cookie } }))
    expect(await seen.text()).toContain('data-form="contact"')
  })
})

describe(`a form in several languages (story 751, ${dialectUnderTest})`, () => {
  test('keeps its words in each: a caption, a message, its button, its thanks and its own words', async () => {
    const { at, old, arrive } = await serveBefore('forms-words', {
      ...PAGE,
      'schema/schema.ts': SCHEMA_TS,
      'schema/languages.ts': `import { language } from '${SCHEMA}'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const esES = language({ iso: 'es-ES', name: 'Español', fallback: enUS })
`,
      'domains.ts': `import { siteDomains } from '${SCHEMA}'
import { esES } from './schema/languages.ts'

export const domains = siteDomains([{ node: '/', host: '/es', culture: esES }])
`,
      'components/content-types/contentPage.type.ts': PAGE[
        'components/content-types/contentPage.type.ts'
      ].replace("name: 'Page',", "name: 'Page',\n  variesByCulture: true,"),
      'components/forms/words.form.ts': `import { form } from '${SCHEMA}'

export const words = form({
  name: 'Words',
  submitLabel: '{#words.send}',
  messageOnSubmit: '{#words.thanks}, {#words.missing}',
  pages: [{ caption: '#words.page', groups: [{ caption: 'A {#words.group}', fields: [
    { alias: 'name', type: 'shortAnswer', caption: '{#words.name}', helpText: '{#words.help}', placeholder: 'e.g. {#words.name}', mandatory: true, mandatoryMessage: 'x {#words.needed}' },
    { alias: 'told', type: 'richText', caption: 'x', content: '<b>{#words.help}</b>' },
  ] }] }],
})
`,
    })
    for (const [name, en, es] of [
      ['send', 'Send', 'Enviar'],
      ['thanks', 'Thanks', 'Gracias'],
      ['page', 'You', 'Usted'],
      ['group', 'group', 'grupo'],
      ['name', 'Name', 'Nombre'],
      ['help', 'Help', 'Ayuda'],
      ['needed', 'needed', 'necesario'],
    ]) {
      const made = await old.h.post(`${V1}/dictionary`, {
        name: `words.${name}`,
        parent: null,
        translations: [
          { isoCode: 'en-US', translation: en },
          { isoCode: 'es-ES', translation: es },
        ],
      })
      expect(made.status, await made.clone().text()).toBe(201)
    }
    const typeKey = (await new ContentTypeRepository(old.db).byAlias('contentPage'))?.key
    const created = await old.h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'form', culture: null, segment: null, value: 'words' }],
      variants: ['en-US', 'es-ES'].map((culture) => ({ culture, segment: null, name: 'Home' })),
    })
    const key = created.headers.get('umb-generated-resource') as string
    const published = await old.h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: 'en-US' }, { culture: 'es-ES' }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    await syncDomainsFile(old.db, at.root)
    old.h.server.cache.invalidate()
    await old.h.server.cache.fresh()

    const look = async (s: Served) => {
      const out: Record<string, unknown> = {}
      for (const page of ['/', '/es']) {
        const html = await s.drawn('words', page)
        const refused = await s.send('words', {}, { page })
        await s.send('words', { name: 'x' }, { page, json: false })
        out[page] = {
          texts: (html.match(/>[^<]+</g) ?? [])
            .map((one) => one.slice(1, -1).trim())
            .filter(Boolean),
          placeholder: /placeholder="([^"]*)"/.exec(html)?.[1],
          errors: ((await refused.json()) as { errors: unknown }).errors,
          thanks: /role="status"[^>]*>([^<]*)</.exec(await s.html(page))?.[1],
        }
      }
      return out
    }
    const was = recorded<Awaited<ReturnType<typeof look>>>('languages')
    expect(JSON.stringify(was)).toContain('Gracias, {#words.missing}')
    expect(JSON.stringify(was)).toContain('x necesario')
    expect(JSON.stringify(was)).toContain('Usted')
    arrive()
    const plan = await convert(at, old.h)
    expect(plan.left).toEqual([])
    await old.h.db.close()
    expect(await look(await serve(at, { keepDatabase: true }))).toEqual(was)
  })
})
