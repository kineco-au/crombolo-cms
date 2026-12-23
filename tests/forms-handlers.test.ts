/**
 * Forms, phase 4 (`docs/forms.md`): the three handlers, and the queue they
 * run from.
 *
 * The exit: a submission is stored before any handler runs, a handler that
 * fails is retried without duplicating its effect, and two nodes polling the
 * same queue send one email rather than two.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type SchemaForm, withFormWords } from '@crombolo/core'
import {
  AuditLog,
  ContentTypeRepository,
  FormEntryRepository,
  FormHandlerRepository,
} from '@crombolo/data'
import {
  type CromboloConfig,
  createHandlerRunner,
  type EmailMessage,
  type EmailPort,
  emailTemplateProps,
  MAX_HANDLER_ATTEMPTS,
  plainSummary,
  retryAfter,
  runHandler,
  substitute,
} from '@crombolo/server'
import { leftOutFields } from '../packages/server/src/form-handlers.ts'
import { withFormsBefore } from './support/forms-before.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

const BACKOFFICE_FORMS = `${BACKOFFICE}/crombolo/api/forms`
const BACKOFFICE_ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const FORM_KEY = '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b40'

const FIELDS = `
          { alias: 'email', type: 'email', caption: 'Email address', mandatory: true },
          { alias: 'topic', type: 'shortAnswer', caption: 'Topic' },`

/** The contact form, its handlers' entries in `handlers`; `head` and `imports` go before. */
const definition = (
  handlers: string,
  head = '',
  imports = '',
  fields = FIELDS,
) => `import { form } from '@crombolo/crombolo/schema'
${imports}
export const contactUs = form({
  key: '${FORM_KEY}',
  name: 'Contact us',
  ${head}pages: [{ groups: [{ fields: [${fields}
        ] }] }],
  get handlers() {
    return [${handlers}]
  },
})
`

const EMAIL_HANDLER = `{
      type: 'sendEmail',
      name: 'Tell the team',
      settings: { to: 'enquiries@example.com', subject: 'Contact from {email} about {topic}' },
    }`

const TYPE = `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    contactForm: { type: formPicker, name: 'Contact form' },
  },
})
`

const ENQUIRY_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const enquiry = pageType({
  name: 'Enquiry',
  allowAtRoot: true,
  properties: {
    fromAddress: { type: textstring, name: 'From' },
  },
})
`

const VIEW = `import { Form } from '@crombolo/crombolo'
export default function Page({ model, submission }) {
  return <Form form={model.value('contactForm')} submission={submission} />
}
`

/** A port that records, and can be made to fail a set number of times. */
function recordingEmail(failures = 0): EmailPort & { sent: EmailMessage[]; attempts: number } {
  let left = failures
  const port = {
    sent: [] as EmailMessage[],
    attempts: 0,
    description: 'test',
    provider: 'custom' as const,
    async send(message: EmailMessage) {
      port.attempts++
      if (left > 0) {
        left--
        return { ok: false as const, error: 'the provider is down' }
      }
      port.sent.push(message)
      return { ok: true as const, id: 'test-1' }
    },
  }
  return port
}

async function site(
  options: {
    form?: string
    extraTypes?: Record<string, string>
    /** More files under components/, by alias. */
    components?: Record<string, string>
    config?: Partial<CromboloConfig>
  } = {},
) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'forms-wf-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/forms/contactUs.form.ts': options.form ?? definition(EMAIL_HANDLER),
  })
  for (const [name, content] of Object.entries(options.extraTypes ?? {}))
    writeFileSync(join(root, 'components', 'content-types', name), content)
  for (const [alias, source] of Object.entries(options.components ?? {})) {
    mkdirSync(dirname(join(root, 'components', alias)), { recursive: true })
    writeFileSync(join(root, 'components', `${alias}.tsx`), source)
  }

  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      ...options.config,
    },
  })
  open.push(h)

  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const created = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [{ alias: 'contactForm', culture: null, segment: null, value: FORM_KEY }],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  await h.put(`${V1}/document/${created.headers.get('umb-generated-resource')}/publish`, {
    publishSchedules: [],
  })

  const post = async (values: Record<string, string>) => {
    const page = await h.server.fetch(new Request(`${ORIGIN}/`))
    const markup = await page.text()
    const token = /name="_crombolo_token" value="([^"]+)"/.exec(markup)?.[1] as string
    const at = /name="_crombolo_at" value="([^"]+)"/.exec(markup)?.[1] as string
    const body = new FormData()
    for (const [name, value] of Object.entries(values)) body.set(name, value)
    body.set('_crombolo_token', token)
    body.set('_crombolo_at', at)
    return h.server.fetch(
      new Request(`${ORIGIN}/crombolo/forms/${FORM_KEY}`, {
        method: 'POST',
        body,
        headers: { referer: `${ORIGIN}/`, accept: 'application/json' },
      }),
    )
  }

  const forms = { byKey: (key: string) => (key === FORM_KEY ? current() : undefined) }
  const current = (): SchemaForm | undefined => {
    // Read through the same loader the server uses, so a test that rewrites the
    // file sees what the runner would.
    const { loadSchemaDirectory } = require('@crombolo/schema') as typeof import('@crombolo/schema')
    return loadSchemaDirectory(join(root, 'schema')).set.forms?.[0]
  }

  return {
    h,
    root,
    post,
    forms,
    runs: new FormHandlerRepository(h.server.db),
    entries: new FormEntryRepository(h.server.db),
  }
}

describe('substitution', () => {
  const values = [
    { fieldAlias: 'email', values: ['a@example.com'] },
    { fieldAlias: 'tags', values: ['x', 'y'] },
  ]

  test('a field alias in braces becomes what was submitted', () => {
    expect(substitute('From {email}', values)).toBe('From a@example.com')
    expect(substitute('Tags: {tags}', values)).toBe('Tags: x, y')
  })

  test('an unknown alias is left as written, so a stray brace reads as itself', () => {
    expect(substitute('Hello {nobody}', values)).toBe('Hello {nobody}')
    expect(substitute('100% {of} it', values)).toBe('100% {of} it')
  })

  test('the default body lists every field by its caption', () => {
    const form = {
      alias: 'f',
      name: 'Contact us',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      handlers: [],
      pages: [
        {
          groups: [
            {
              columns: 1,
              fields: [
                {
                  alias: 'email',
                  type: 'email' as const,
                  caption: 'Email address',
                  mandatory: false,
                  sensitive: false,
                  values: [],
                  accept: [],
                },
              ],
            },
          ],
        },
      ],
    }
    const summary = plainSummary({
      form,
      values: [
        { fieldAlias: 'email', values: ['a@example.com'] },
        { fieldAlias: 'missing', values: [] },
      ],
      entryId: null,
    })
    expect(summary).toContain('Contact us')
    expect(summary).toContain('Email address: a@example.com')
    // An unanswered field says so rather than showing an empty line.
    expect(summary).toContain('missing: (not answered)')
  })
})

describe('the retry schedule', () => {
  test('backs off, then gives up so a person looks', () => {
    const now = new Date('2026-01-05T00:00:00Z')
    const first = retryAfter(1, now)
    const second = retryAfter(2, now)
    expect(first).toBeDefined()
    expect(second?.getTime()).toBeGreaterThan((first as Date).getTime())
    expect(retryAfter(MAX_HANDLER_ATTEMPTS, now)).toBeUndefined()
  })
})

describe('sendEmail', () => {
  test('sends with the subject substituted, and the body listing the answers', async () => {
    const { post, runs, forms, h } = await site()
    const email = recordingEmail()
    expect((await post({ email: 'a@example.com', topic: 'Sales' })).status).toBe(200)

    // Queued, not sent: the request returned before anything left the building.
    const counts = await runs.counts()
    expect(counts.pending).toBe(1)
    expect(email.sent).toHaveLength(0)

    const runner = createHandlerRunner({ db: h.server.db, forms, email })
    expect(await runner.runDue()).toEqual({ claimed: 1, done: 1, retrying: 0, failed: 0 })
    expect(email.sent).toHaveLength(1)
    const sent = email.sent[0] as EmailMessage
    expect(sent.to).toEqual([{ email: 'enquiries@example.com' }])
    expect(sent.subject).toBe('Contact from a@example.com about Sales')
    expect(sent.text).toContain('Email address: a@example.com')
  })

  test('a message shows a form’s words, not the dictionary names behind them', async () => {
    const { post, forms, h } = await site()
    const email = recordingEmail()
    await post({ email: 'a@example.com', topic: 'Sales' })
    const runner = createHandlerRunner({
      db: h.server.db,
      forms,
      email,
      resolveForm: async (form) => withFormWords(form, (text) => `Word for ${text}`),
    })
    await runner.runDue()
    expect((email.sent[0] as EmailMessage).text).toContain('Word for Email address: a@example.com')
  })

  test('a site with no e-mail fails the run permanently, naming what to configure', async () => {
    const { post, runs, forms, h } = await site()
    await post({ email: 'a@example.com', topic: 'Sales' })
    // No `email` in the deps at all, which is a site that never configured one.
    const runner = createHandlerRunner({ db: h.server.db, forms })
    expect(await runner.runDue()).toEqual({ claimed: 1, done: 0, retrying: 0, failed: 1 })
    const [run] = await runs.forForm(FORM_KEY)
    expect(run?.state).toBe('failed')
    expect(run?.lastError).toContain('CROMBOLO_EMAIL_PROVIDER')
  })

  test('a provider that is down is retried, and succeeds without sending twice', async () => {
    const { post, runs, forms, h } = await site()
    const email = recordingEmail(1)
    await post({ email: 'a@example.com', topic: 'Sales' })
    const runner = createHandlerRunner({ db: h.server.db, forms, email })

    const first = await runner.runDue()
    expect(first.retrying).toBe(1)
    const [queued] = await runs.forForm(FORM_KEY)
    expect(queued?.state).toBe('pending')
    expect(queued?.attempts).toBe(1)
    expect(queued?.lastError).toContain('down')
    // Not due yet, so nothing happens on the next tick.
    expect((await runner.runDue()).claimed).toBe(0)

    const later = new Date(Date.now() + 10 * 60_000)
    expect(await runner.runDue(later)).toEqual({ claimed: 1, done: 1, retrying: 0, failed: 0 })
    // The point of all this: one email, not two.
    expect(email.sent).toHaveLength(1)
    expect(email.attempts).toBe(2)
  })

  test('a run gives up after enough attempts rather than retrying for ever', async () => {
    const { post, runs, forms, h } = await site()
    const email = recordingEmail(99)
    await post({ email: 'a@example.com', topic: 'Sales' })
    const runner = createHandlerRunner({ db: h.server.db, forms, email })

    let at = Date.now()
    for (let i = 0; i < MAX_HANDLER_ATTEMPTS; i++) {
      at += 2 * 60 * 60_000
      await runner.runDue(new Date(at))
    }
    const [run] = await runs.forForm(FORM_KEY)
    expect(run?.state).toBe('failed')
    expect(run?.attempts).toBe(MAX_HANDLER_ATTEMPTS)
    expect(email.sent).toHaveLength(0)
  })
})

/** A public address for hooks.example.com, so no test asks the network. */
const PUBLIC = { lookup: async () => ['93.184.216.34'] }

describe('sendToUrl', () => {
  const URL_HANDLER = `{
      type: 'sendToUrl',
      name: 'Tell the API',
      settings: { url: 'https://hooks.example.com/forms' },
    }`

  test('posts the answers as JSON, with the standard fields', async () => {
    const { post, forms, h, entries } = await site({ form: definition(URL_HANDLER) })
    await post({ email: 'a@example.com', topic: 'Sales' })
    const calls: { url: string; host: string | null; body: unknown }[] = []
    const runner = createHandlerRunner({
      db: h.server.db,
      forms,
      outbound: PUBLIC,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({
          url: String(url),
          host: new Headers(init.headers).get('host'),
          body: await new Response(init.body).json(),
        })
        return new Response('{}', { status: 200 })
      }) as unknown as typeof fetch,
    })
    expect((await runner.runDue()).done).toBe(1)

    // Story 304: sent to the address that was checked, under its own name.
    expect(calls[0]?.url).toBe('https://93.184.216.34/forms')
    expect(calls[0]?.host).toBe('hooks.example.com')
    const body = calls[0]?.body as Record<string, unknown>
    expect(body.form).toBe('contactUs')
    expect(body.fields).toEqual({ email: 'a@example.com', topic: 'Sales' })
    // The entry id ties the call to the record it came from.
    const stored = await entries.list({ formKey: FORM_KEY })
    expect(body.entryId).toBe(stored.items[0]?.id)
  })

  test('a 4xx is final and a 5xx is retried, because one of them might fix itself', async () => {
    for (const [status, expected] of [
      [400, 'failed'],
      [503, 'retrying'],
    ] as const) {
      const { post, forms, h } = await site({ form: definition(URL_HANDLER) })
      await post({ email: 'a@example.com', topic: 'Sales' })
      const runner = createHandlerRunner({
        db: h.server.db,
        forms,
        outbound: PUBLIC,
        fetch: (async () => new Response('no', { status })) as unknown as typeof fetch,
      })
      const report = await runner.runDue()
      expect(report[expected], `${status} is ${expected}`).toBe(1)
    }
  })

  test('a network that is gone is retried, not lost', async () => {
    const { post, forms, h } = await site({ form: definition(URL_HANDLER) })
    await post({ email: 'a@example.com', topic: 'Sales' })
    const runner = createHandlerRunner({
      db: h.server.db,
      forms,
      outbound: PUBLIC,
      fetch: (async () => {
        throw new Error('ENOTFOUND')
      }) as unknown as typeof fetch,
    })
    expect((await runner.runDue()).retrying).toBe(1)
  })
})

describe('where a send-to-URL handler may go (story 304)', () => {
  const form = {
    alias: 'f',
    name: 'F',
    storeEntries: true,
    requiresApproval: false,
    honeypot: true,
    pages: [],
    handlers: [],
  }
  const context = { form, values: [], entryId: null }
  const send = (settings: Record<string, unknown>, deps: Record<string, unknown> = {}) => {
    const calls: { url: string; init: RequestInit }[] = []
    const result = runHandler({ type: 'sendToUrl', name: 'w', on: 'submit', settings }, context, {
      db: undefined as never,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url: String(url), init })
        return new Response('{}', { status: 200 })
      }) as unknown as typeof fetch,
      ...deps,
    })
    return { calls, result }
  }

  test('an address on this machine or its network sends nothing, and says why', async () => {
    for (const [url, lookup] of [
      ['http://127.0.0.1/hook', undefined],
      ['http://10.0.0.1/hook', undefined],
      ['http://169.254.169.254/latest/meta-data', undefined],
      ['https://inside.example.com/hook', async () => ['10.0.0.5']],
    ] as const) {
      const { calls, result } = send({ url }, { outbound: lookup ? { lookup } : {} })
      const outcome = await result
      expect(calls, url).toEqual([])
      expect(outcome.ok).toBe(false)
      expect(outcome.ok === false && outcome.retry, url).toBe(false)
      expect(outcome.ok === false && outcome.error, url).toContain(
        'which this site does not send to',
      )
    }
  })

  test('the setting lets it reach a private address', async () => {
    const { calls, result } = send(
      { url: 'http://10.0.0.1/hook' },
      { outbound: { allowPrivateAddresses: true } },
    )
    expect((await result).ok).toBe(true)
    expect(calls[0]?.url).toBe('http://10.0.0.1/hook')
  })

  test('a redirect is the answer, not followed, and not retried', async () => {
    const calls: string[] = []
    const outcome = await runHandler(
      {
        type: 'sendToUrl',
        name: 'w',
        on: 'submit',
        settings: { url: 'https://hooks.example.com/' },
      },
      context,
      {
        db: undefined as never,
        outbound: PUBLIC,
        fetch: (async (url: string, init: RequestInit) => {
          calls.push(String(url))
          expect(init.redirect).toBe('manual')
          return new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } })
        }) as unknown as typeof fetch,
      },
    )
    expect(calls).toHaveLength(1)
    expect(outcome).toMatchObject({ ok: false, retry: false })
    expect(outcome.ok === false && outcome.error).toContain('not followed')
  })

  test('a header naming a server variable is sent as written', async () => {
    Bun.env.DATABASE_PASSWORD_FOR_FORMS = 'hunter2'
    const { calls, result } = send(
      {
        url: 'https://hooks.example.com/',
        headers: { authorization: 'env:DATABASE_PASSWORD_FOR_FORMS' },
      },
      { outbound: PUBLIC },
    )
    expect((await result).ok).toBe(true)
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe(
      'env:DATABASE_PASSWORD_FOR_FORMS',
    )
    delete Bun.env.DATABASE_PASSWORD_FOR_FORMS
  })

  test('a failure keeps a short text answer, and nothing of a binary one', async () => {
    for (const [type, body, kept] of [
      ['text/plain', 'x'.repeat(1000), 'x'.repeat(300)],
      ['application/octet-stream', 'secret bytes', ''],
    ] as const) {
      const outcome = await runHandler(
        {
          type: 'sendToUrl',
          name: 'w',
          on: 'submit',
          settings: { url: 'https://hooks.example.com/' },
        },
        context,
        {
          db: undefined as never,
          outbound: PUBLIC,
          fetch: (async () =>
            new Response(body, {
              status: 400,
              headers: { 'content-type': type },
            })) as unknown as typeof fetch,
        },
      )
      expect(outcome.ok === false && outcome.error).toBe(
        `the endpoint answered 400${kept ? `: ${kept}` : ''}`,
      )
    }
  })
})

describe('saveAsContent', () => {
  const CONTENT_HANDLER = `{
      type: 'saveAsContent',
      name: 'File it',
      settings: {
        contentType: enquiry,
        parent: 'root',
        publish: true,
        nameField: 'topic',
        map: { email: 'fromAddress' },
      },
    }`

  const ENQUIRY_IMPORT =
    "import { enquiry } from '../../components/content-types/enquiry.type.ts'\n"

  test('creates a document from the submission, named and published', async () => {
    const { post, h } = await site({
      form: definition(CONTENT_HANDLER, '', ENQUIRY_IMPORT),
      extraTypes: { 'enquiry.type.ts': ENQUIRY_TYPE },
    })
    await post({ email: 'a@example.com', topic: 'Pricing' })
    // Through the server's own runner: writing content needs the node's schema
    // state, and a hand-built runner without it is refused as a stale node.
    expect((await h.server.jobs.runFormHandlers()).done).toBe(1)

    const tree = await h.json<{
      items: { id: string; hasChildren: boolean; variants: { name: string; state: string }[] }[]
    }>(`${V1}/tree/document/root?take=100`)
    // Named from `name-field`, which is the topic the visitor chose.
    const filed = tree.items.find((item) => item.variants[0]?.name === 'Pricing')
    expect(filed).toBeDefined()
    // `publish = true`, so it is live rather than a draft nobody sees.
    expect(filed?.variants[0]?.state).toBe('Published')
    const document = await h.json<{ values: { alias: string; value: unknown }[] }>(
      `${V1}/document/${filed?.id}`,
    )
    expect(document.values.find((v) => v.alias === 'fromAddress')?.value).toBe('a@example.com')
    // Recorded as the form's doing (story 170): it wrote no audit entry before.
    const audit = await new AuditLog(h.server.db).query(
      { entityKey: filed?.id },
      { skip: 0, take: 10 },
    )
    expect(audit.items.map((e) => [e.action, e.source])).toEqual([['CreateAndPublish', 'job']])
    expect(audit.items[0]?.userName).toMatch(/^The form "/)
  })

  test('a runner given no way to make pages fails the run for good, and makes none', async () => {
    const { post, runs, forms, h } = await site({
      form: definition(CONTENT_HANDLER, '', ENQUIRY_IMPORT),
      extraTypes: { 'enquiry.type.ts': ENQUIRY_TYPE },
    })
    await post({ email: 'a@example.com', topic: 'Pricing' })
    const runner = createHandlerRunner({ db: h.server.db, forms })
    expect(await runner.runDue()).toEqual({ claimed: 1, done: 0, retrying: 0, failed: 1 })
    const [run] = await runs.forForm(FORM_KEY)
    expect(run?.lastError).toBe('This site cannot save a submission as a page.')
    const tree = await h.json<{ items: { variants: { name: string }[] }[] }>(
      `${V1}/tree/document/root?take=100`,
    )
    expect(tree.items.some((item) => item.variants[0]?.name === 'Pricing')).toBe(false)
  })

  test('a handler naming a content type that does not exist never reaches the queue', async () => {
    // The validator catches it at boot, which is the real protection: a site
    // does not start with a handler that could never work. The runner's own
    // check stays as defence for a schema store that changes under a running
    // node, which is the only way to reach it.
    let message = ''
    try {
      await site({
        form: definition(
          CONTENT_HANDLER.replace('contentType: enquiry', 'contentType: nothingLikeThis'),
          '',
          "import { nothingLikeThis } from '../../components/content-types/nothingLikeThis.type.ts'\n",
        ),
        extraTypes: { 'enquiry.type.ts': ENQUIRY_TYPE },
      })
    } catch (error) {
      message = error instanceof Error ? error.message : String(error)
    }
    expect(message).toContain(
      'imports ../../components/content-types/nothingLikeThis.type.ts, which this site does not have',
    )
  })
})

describe('the queue', () => {
  test('a submission is stored before any handler runs', async () => {
    const { post, entries, runs } = await site()
    await post({ email: 'a@example.com', topic: 'Sales' })
    // The entry exists and the handler has not run: a mail server being down
    // can never cost the entry, which is the whole ordering.
    expect((await entries.list({ formKey: FORM_KEY })).total).toBe(1)
    expect((await runs.counts()).pending).toBe(1)
  })

  test('only one of two nodes polling the queue runs a row', async () => {
    const { post, forms, h } = await site()
    const email = recordingEmail()
    await post({ email: 'a@example.com', topic: 'Sales' })

    // Two runners over one database, as two nodes would be.
    const a = createHandlerRunner({ db: h.server.db, forms, email })
    const b = createHandlerRunner({ db: h.server.db, forms, email })
    const [first, second] = await Promise.all([a.runDue(), b.runDue()])
    expect(first.claimed + second.claimed).toBe(1)
    expect(email.sent).toHaveLength(1)
  })

  test('a spam submission queues nothing, so a form cannot be used as a relay', async () => {
    const { h, runs } = await site()
    const page = await h.server.fetch(new Request(`${ORIGIN}/`))
    const markup = await page.text()
    const body = new FormData()
    body.set('email', 'a@example.com')
    body.set('topic', 'Sales')
    body.set('_crombolo_hp', 'i am a bot')
    body.set(
      '_crombolo_token',
      /name="_crombolo_token" value="([^"]+)"/.exec(markup)?.[1] as string,
    )
    body.set('_crombolo_at', /name="_crombolo_at" value="([^"]+)"/.exec(markup)?.[1] as string)
    const response = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/forms/${FORM_KEY}`, {
        method: 'POST',
        body,
        headers: { referer: `${ORIGIN}/`, accept: 'application/json' },
      }),
    )
    expect(response.status).toBe(200)
    expect((await runs.counts()).pending).toBe(0)
  })

  test('a handler removed from the file stops rather than erroring for ever', async () => {
    const { post, forms, h, root, runs } = await site()
    await post({ email: 'a@example.com', topic: 'Sales' })
    // The definition is a file, and somebody deleted the handler from it.
    writeFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), definition(''))
    const runner = createHandlerRunner({ db: h.server.db, forms, email: recordingEmail() })
    expect((await runner.runDue()).failed).toBe(1)
    expect((await runs.forForm(FORM_KEY))[0]?.lastError).toContain('no longer a handler')
  })

  test('nothing due is a quiet no-op, which is most ticks', async () => {
    const { forms, h } = await site()
    const runner = createHandlerRunner({ db: h.server.db, forms })
    expect(await runner.runDue()).toEqual({ claimed: 0, done: 0, retrying: 0, failed: 0 })
  })

  test('the job runs it, and reports nothing when no runner is configured', async () => {
    const { h } = await site()
    // The server builds a runner, so the job is wired; a bare jobs object is
    // what a node that should not run them gets.
    expect(await h.server.jobs.runFormHandlers()).toEqual({
      claimed: 0,
      done: 0,
      retrying: 0,
      failed: 0,
    })
  })
})

describe('approval', () => {
  const APPROVE_HANDLER = `{
      type: 'sendEmail',
      name: 'Tell the team',
      on: 'approve',
      settings: { to: 'enquiries@example.com', subject: 'Approved: {topic}' },
    }`

  test('an approve handler waits for the approval, then runs', async () => {
    const { post, entries, runs, forms, h } = await site({
      form: definition(APPROVE_HANDLER, 'requiresApproval: true,\n  '),
    })
    await post({ email: 'a@example.com', topic: 'Sales' })
    // Nothing on submit: the entry is waiting for somebody.
    expect((await runs.counts()).pending).toBe(0)
    const stored = await entries.list({ formKey: FORM_KEY })
    const id = stored.items[0]?.id as string
    expect(stored.items[0]?.state).toBe('submitted')

    const approved = await h.post(`${BACKOFFICE_ENTRIES}/entries/${id}/state`, {
      state: 'approved',
    })
    expect(approved.status).toBe(200)
    expect((await runs.counts()).pending).toBe(1)

    const email = recordingEmail()
    const runner = createHandlerRunner({ db: h.server.db, forms, email })
    expect((await runner.runDue()).done).toBe(1)
    expect((email.sent[0] as EmailMessage).subject).toBe('Approved: Sales')
  })

  test('rejecting runs nothing', async () => {
    const { post, entries, runs, h } = await site({
      form: definition(APPROVE_HANDLER, 'requiresApproval: true,\n  '),
    })
    await post({ email: 'a@example.com', topic: 'Sales' })
    const id = (await entries.list({ formKey: FORM_KEY })).items[0]?.id as string
    await h.post(`${BACKOFFICE_ENTRIES}/entries/${id}/state`, { state: 'rejected' })
    expect((await runs.counts()).pending).toBe(0)
  })
})

describe('running one handler directly', () => {
  test('a type with no URL or recipient refuses without calling anything', async () => {
    const form = {
      alias: 'f',
      name: 'F',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      pages: [],
      handlers: [],
    }
    const context = { form, values: [], entryId: null }
    expect(
      await runHandler({ type: 'sendToUrl', name: 'w', on: 'submit', settings: {} }, context, {
        db: undefined as never,
      }),
    ).toEqual({ ok: false, retry: false, error: 'The handler names no URL.' })
    expect(
      await runHandler({ type: 'sendEmail', name: 'w', on: 'submit', settings: {} }, context, {
        db: undefined as never,
        email: recordingEmail(),
      }),
    ).toEqual({ ok: false, retry: false, error: 'The handler has no recipient.' })
  })
})

describe('sendEmail with a template (story 091)', () => {
  /** The contact form, with a sensitive field and a Send email carrying `settings`. */
  const mailForm = (settings = '') =>
    definition(
      `{
      type: 'sendEmail',
      name: 'Tell the team',
      settings: {
        to: 'enquiries@example.com',
        subject: 'Contact from {email} about {topic} {orderNumber}',
        ${settings}
      },
    }`,
      '',
      '',
      `${FIELDS}
          { alias: 'orderNumber', type: 'shortAnswer', caption: 'Order number', sensitive: true },`,
    )

  const RECEIPT = `import type { EmailProps } from '@crombolo/crombolo'

export const layout = 'emails/shell'

export default function Receipt({ form, fields, value, subject, entry }: EmailProps) {
  return (
    <main>
      <h1>{form.name}</h1>
      <p class="subject">{subject}</p>
      <table>
        {fields.map((field) => (
          <tr data-alias={field.alias}>
            <td>{field.caption}</td>
            <td>{field.leftOut ? 'left out' : field.values.join(', ')}</td>
          </tr>
        ))}
      </table>
      <p>
        Reply to <a href={\`mailto:\${value('email')}\`}>{value('email')}</a>
      </p>
      <p class="entry">{entry.id ? 'stored' : 'not stored'}</p>
    </main>
  )
}
`

  const SHELL = `import type { EmailLayoutProps } from '@crombolo/crombolo'

export default function Shell({ children, site }: EmailLayoutProps) {
  return (
    <html lang="en">
      <head>
        <style>{'p { margin: 0 }'}</style>
      </head>
      <body>
        <header>{site.name}</header>
        {children}
        <footer>{site.url}</footer>
      </body>
    </html>
  )
}
`

  const BROKEN = `export default function Broken() {
  throw new Error('the logo is missing')
}
`

  const ASKS_FOR_PAGE = `import { usePage } from '@crombolo/crombolo'

export default function AsksForPage() {
  return <p>{usePage().model.name}</p>
}
`

  const COMPONENTS = {
    'emails/receipt': RECEIPT,
    'emails/shell': SHELL,
    'emails/broken': BROKEN,
    'emails/asks-for-page': ASKS_FOR_PAGE,
  }

  const mailingSite = async (settings: string, email = recordingEmail()) => {
    const made = await site({
      form: mailForm(settings),
      components: COMPONENTS,
      config: {
        email,
        siteName: 'Harbour Books',
        applicationUrl: 'https://harbour.example',
        schemaWritable: true,
      },
    })
    return { ...made, email }
  }

  const answers = { email: 'a@example.com', topic: 'Sales', orderNumber: 'A-1' }

  test('renders the template inside its layout, with a text part free of tags', async () => {
    const { post, h, email } = await mailingSite("template: 'emails/receipt',")
    expect((await post(answers)).status).toBe(200)
    expect(await h.server.jobs.runFormHandlers()).toEqual({
      claimed: 1,
      done: 1,
      retrying: 0,
      failed: 0,
    })
    const sent = email.sent[0] as EmailMessage
    const html = sent.html as string
    expect(html.startsWith('<!DOCTYPE html><html lang="en">')).toBe(true)
    // The layout wraps the template, and both read the site from their props.
    expect(html).toContain('<header>Harbour Books</header><main><h1>Contact us</h1>')
    expect(html).toContain('<footer>https://harbour.example</footer>')
    expect(html).toContain('<p class="entry">stored</p>')
    // Every field in the form's order, with its caption.
    expect([...html.matchAll(/data-alias="(\w+)"><td>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual(
      [
        ['email', 'Email address'],
        ['topic', 'Topic'],
        ['orderNumber', 'Order number'],
      ],
    )
    expect(html).toContain('<td>left out</td>')

    const text = sent.text as string
    expect(text).not.toMatch(/[<>]/)
    expect(text).not.toContain('margin')
    expect(text).toContain('Harbour Books\n\nContact us')
    expect(text).toContain('Email address  a@example.com')
    expect(text).toContain('Reply to a@example.com')
    expect(sent.subject).toBe('Contact from a@example.com about Sales')
    // Not opted in, so the sensitive answer is nowhere in the message.
    for (const part of [html, text, sent.subject]) expect(part).not.toContain('A-1')
  })

  test('sends sensitive answers when the handler opts in', async () => {
    const { post, h, email } = await mailingSite(
      "template: 'emails/receipt', includeSensitive: true,",
    )
    await post(answers)
    await h.server.jobs.runFormHandlers()
    const sent = email.sent[0] as EmailMessage
    expect(sent.html).toContain('<tr data-alias="orderNumber"><td>Order number</td><td>A-1</td>')
    expect(sent.subject).toBe('Contact from a@example.com about Sales A-1')
  })

  test('without a template there is no HTML, and the default body leaves sensitive answers out', async () => {
    const { post, h, email } = await mailingSite('')
    await post(answers)
    await h.server.jobs.runFormHandlers()
    const sent = email.sent[0] as EmailMessage
    expect(sent.html).toBeUndefined()
    expect(sent.text).toContain('Email address: a@example.com')
    expect(sent.text).toContain('Order number: (sensitive, not included)')
    expect(sent.text).not.toContain('A-1')
  })

  test('the default body and the attachments carry sensitive answers only when opted in', async () => {
    const form: SchemaForm = {
      alias: 'f',
      name: 'Claims',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      handlers: [],
      pages: [
        {
          groups: [
            {
              columns: 1,
              fields: [
                {
                  alias: 'policy',
                  type: 'shortAnswer',
                  caption: 'Policy',
                  mandatory: false,
                  sensitive: true,
                  values: [],
                  accept: [],
                },
                {
                  alias: 'scan',
                  type: 'fileUpload',
                  caption: 'Scan',
                  mandatory: false,
                  sensitive: true,
                  values: [],
                  accept: [],
                },
              ],
            },
          ],
        },
      ],
    }
    const context = {
      form,
      values: [
        { fieldAlias: 'policy', values: ['P-9'] },
        { fieldAlias: 'scan', values: ['/media/forms/scan.pdf'] },
      ],
      entryId: null,
    }
    const mediaFiles = {
      open: async () => ({
        contentType: 'application/pdf',
        bytes: async () => new Uint8Array([1]),
      }),
    } as never
    const send = async (settings: Record<string, unknown>) => {
      const email = recordingEmail()
      const result = await runHandler(
        {
          type: 'sendEmail',
          name: 'w',
          on: 'submit',
          settings: {
            to: 'a@b.com',
            subject: 'Claim {policy}',
            'attach-uploads': true,
            ...settings,
          },
        },
        context,
        { db: undefined as never, email, mediaFiles },
      )
      expect(result).toEqual({ ok: true })
      return email.sent[0] as EmailMessage
    }

    const without = await send({})
    expect(without.subject).toBe('Claim')
    expect(without.text).toContain('Policy: (sensitive, not included)')
    expect(without.text).not.toContain('P-9')
    expect(without.attachments).toBeUndefined()

    const opted = await send({ 'include-sensitive': true })
    expect(opted.subject).toBe('Claim P-9')
    expect(opted.text).toContain('Policy: P-9')
    expect(opted.attachments?.map((file) => file.filename)).toEqual(['scan.pdf'])
  })

  test('an answer to a field the form no longer has is left out unless opted in (story 758)', async () => {
    const form: SchemaForm = {
      alias: 'f',
      name: 'Claims',
      storeEntries: true,
      requiresApproval: true,
      honeypot: true,
      handlers: [],
      pages: [{ groups: [{ columns: 1, fields: [] }] }],
    }
    const context = {
      form,
      values: [{ fieldAlias: 'policy', values: ['P-9'] }],
      entryId: null,
    }
    const send = async (settings: Record<string, unknown>) => {
      const email = recordingEmail()
      const result = await runHandler(
        {
          type: 'sendEmail',
          name: 'w',
          on: 'approve',
          settings: { to: 'a@b.com', subject: 'Claim {policy}', ...settings },
        },
        context,
        { db: undefined as never, email },
      )
      expect(result).toEqual({ ok: true })
      return email.sent[0] as EmailMessage
    }
    const without = await send({})
    expect(without.subject).toBe('Claim')
    expect(without.text).toContain('policy: (sensitive, not included)')
    expect(without.text).not.toContain('P-9')
    const opted = await send({ 'include-sensitive': true })
    expect(opted.subject).toBe('Claim P-9')
    expect(opted.text).toContain('policy: P-9')
  })

  test('an answer sensitive as it was given is left out though its field is not now (story 744)', () => {
    const field = { alias: 'policy', type: 'shortAnswer', caption: 'Policy', sensitive: false }
    const form = { pages: [{ groups: [{ columns: 1, fields: [field] }] }] } as unknown as SchemaForm
    const handler = { type: 'sendEmail', name: 'w', on: 'approve', settings: {} } as const
    const answered = (sensitive: boolean) => [{ fieldAlias: 'policy', values: ['P-9'], sensitive }]
    expect(leftOutFields({ form, values: answered(true) }, handler)).toEqual(new Set(['policy']))
    expect(leftOutFields({ form, values: answered(false) }, handler)).toEqual(new Set())
  })

  test('a template that throws is retried with a readable reason, then failed', async () => {
    const { post, h, runs, email } = await mailingSite("template: 'emails/broken',")
    await post(answers)
    let at = Date.now()
    expect((await h.server.jobs.runFormHandlers(new Date(at))).retrying).toBe(1)
    const [first] = await runs.forForm(FORM_KEY)
    expect(first?.state).toBe('pending')
    expect(first?.lastError).toBe(
      "The e-mail template 'emails/broken' failed at components/emails/broken.tsx:2: the logo is missing",
    )
    for (let i = 1; i < MAX_HANDLER_ATTEMPTS; i++) {
      at += 2 * 60 * 60_000
      await h.server.jobs.runFormHandlers(new Date(at))
    }
    const [last] = await runs.forForm(FORM_KEY)
    expect(last?.state).toBe('failed')
    expect(last?.attempts).toBe(MAX_HANDLER_ATTEMPTS)
    expect(last?.lastError).toContain('the logo is missing')
    expect(email.sent).toHaveLength(0)
  })

  test('a template missing when the run comes round is retried, then failed with why', async () => {
    const { post, h, runs, forms } = await mailingSite("template: 'emails/receipt',")
    await post(answers)
    const email = recordingEmail()
    // A node whose views have not caught up with the deploy that added it.
    const runner = createHandlerRunner({
      db: h.server.db,
      forms,
      email,
      renderEmail: async () => ({ status: 'missing' }),
    })
    let at = Date.now()
    expect((await runner.runDue(new Date(at))).retrying).toBe(1)
    for (let i = 1; i < MAX_HANDLER_ATTEMPTS; i++) {
      at += 2 * 60 * 60_000
      await runner.runDue(new Date(at))
    }
    const [run] = await runs.forForm(FORM_KEY)
    expect(run?.state).toBe('failed')
    expect(run?.lastError).toContain("There is no e-mail template 'emails/receipt'")
    expect(email.sent).toHaveLength(0)
  })

  test('usePage() in an e-mail template says what to do instead', async () => {
    const { h, forms } = await mailingSite("template: 'emails/receipt',")
    const props = emailTemplateProps(
      { form: forms.byKey(FORM_KEY) as SchemaForm, values: [], entryId: null },
      new Set(),
      'Hello',
      { name: 'Harbour Books', url: 'https://harbour.example' },
    )
    const result = await h.server.renderer.renderEmail('emails/asks-for-page', props)
    expect(result.status).toBe('error')
    expect(result.status === 'error' && result.message).toContain(
      'an e-mail template has no page; read what it needs from its props',
    )
    expect(await h.server.renderer.renderEmail('emails/nothing-here', props)).toEqual({
      status: 'missing',
    })
  })

  test('the props carry each field once, in order, with labels first and left-out flagged', () => {
    const form = {
      alias: 'f',
      name: 'F',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      handlers: [],
      pages: [
        {
          groups: [
            {
              columns: 1,
              fields: [
                { alias: 'intro', type: 'titleAndDescription' as const, caption: 'Intro' },
                { alias: 'branch', type: 'dropdown' as const, caption: 'Branch' },
                { alias: 'secret', type: 'shortAnswer' as const, caption: '', sensitive: true },
                { alias: 'notes', type: 'longAnswer' as const, caption: 'Notes' },
              ].map((field) => ({
                mandatory: false,
                sensitive: false,
                values: [],
                accept: [],
                ...field,
              })),
            },
          ],
        },
      ],
    }
    const props = emailTemplateProps(
      {
        form,
        values: [
          { fieldAlias: 'branch', values: ['k-1'], labels: ['Hobart'] },
          { fieldAlias: 'secret', values: ['x'] },
        ],
        entryId: 'e-1',
        submittedAt: new Date('2026-10-17T00:00:00Z'),
      },
      new Set(['secret']),
      'S',
      { name: 'N', url: 'U' },
    )
    expect(props.fields).toEqual([
      {
        alias: 'branch',
        caption: 'Branch',
        type: 'dropdown',
        values: ['Hobart'],
        answered: true,
        sensitive: false,
        leftOut: false,
      },
      {
        alias: 'secret',
        caption: 'secret',
        type: 'shortAnswer',
        values: [],
        answered: false,
        sensitive: true,
        leftOut: true,
      },
      {
        alias: 'notes',
        caption: 'Notes',
        type: 'longAnswer',
        values: [],
        answered: false,
        sensitive: false,
        leftOut: false,
      },
    ])
    expect(props.value('BRANCH')).toBe('Hobart')
    expect(props.value('secret')).toBe('')
    expect(props.entry).toEqual({ id: 'e-1', submittedAt: new Date('2026-10-17T00:00:00Z') })
  })

  test('the designer offers the e-mail templates, and saves a handler only with one that exists', async () => {
    const { h, root } = await mailingSite('')
    const offered = await h.json<{ items: { alias: string; name: string }[] }>(
      `${BACKOFFICE_FORMS}/email-templates`,
    )
    // Everything in emails/ but the layout, which takes EmailLayoutProps.
    expect(offered.items).toEqual([
      { alias: 'emails/asks-for-page', name: 'Asks for page' },
      { alias: 'emails/broken', name: 'Broken' },
      { alias: 'emails/receipt', name: 'Receipt' },
    ])

    const form = (await h.json<{ definition: SchemaForm }>(`${BACKOFFICE_FORMS}/${FORM_KEY}`))
      .definition
    const save = (template: string) =>
      h.call(BACKOFFICE_FORMS, {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          handlers: form.handlers.map((handler) => ({
            ...handler,
            settings: { ...handler.settings, template },
          })),
        }),
      })
    const refused = await save('emails/nope')
    expect(refused.status).toBe(400)
    expect(((await refused.json()) as { problems: unknown[] }).problems).toEqual([
      {
        file: 'components/forms/contactUs',
        path: 'handler[0].settings.template',
        message: 'there is no components/emails/nope.tsx',
      },
    ])
    expect((await save('emails/receipt')).status).toBe(200)
    expect(readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8')).toContain(
      "template: 'emails/receipt'",
    )
  })
})
