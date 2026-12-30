/**
 * Story 746: `site().email.send` and `site().http.post`, from an action, a route, a job and an
 * event handler. Nothing leaves until the work that asked has finished, refusing and failing at
 * nothing; then it is a job of its own, tried as a form's handlers are. Off the live site each is
 * listed and not sent. No sensitive answer goes unless it is asked for, and a password never.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_FORM_FIELD, Ok, Outcome, route, type SiteRoute } from '@crombolo/common'
import {
  ContentTypeRepository,
  type Db,
  DbDate,
  FormEntryRepository,
  JobRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { EmailToSend, InterceptRule, RequestMember, SiteServices } from '@crombolo/render'
import type { CromboloConfig, EmailMessage, EmailResult } from '@crombolo/server'
import { listJobs, retryJob } from '@crombolo/server'
import { HeldSends, SENDS_OWNER } from '../packages/server/src/held-sends.ts'
import { createSendsPort, sendsOwner } from '../packages/server/src/site-sends.ts'
import { expectServerError } from './support/answers.ts'
import { componentRoutes } from './support/component-routes.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const TOKEN = 'Bearer a-token-nobody-is-shown'
const SECRET_KEY = 'a-test-secret-key-that-is-long-enough-to-use'
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

const ENQUIRY = `import { email, formType, textarea, textstring, upload } from '@crombolo/crombolo/schema'

export const enquiry = formType({
  name: 'Enquiry',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email' },
    how: { type: textarea, name: 'Notes' },
    health: { type: textstring, name: 'Health', sensitive: true },
    wifiPassword: { type: textstring, name: 'Wifi' },
    menu: { type: upload, name: 'Menu' },
    scan: { type: upload, name: 'Scan', sensitive: true },
  },
})
`

/** What an answer to \`how\` has the action do, and when it asks to send. */
const ACTIONS = (
  root: string,
  hook: string,
  by: string,
) => `import { appendFileSync } from 'node:fs'
import { formAction, interceptable, ok, site } from '@crombolo/crombolo/server'
import { enquiry } from '../content-types/enquiry.type.ts'

const called = (what) => appendFileSync(${JSON.stringify(join(root, 'calls.jsonl'))}, JSON.stringify({ by: '${by}', ...what }) + '\\n')
const said = (answer) => (answer.isOk() ? 'ok' : [answer.status, answer.message].join(' '))

async function ask(entry, { name }, how) {
  const includeSensitive = how.includes('all')
  const subject = 'From ' + name + '\\n of ${by}'
  const to = 'sales@shop.test'
  const mail = await site().email.send({ to, subject, entry, attachUploads: true, includeSensitive })
  const told = await site().http.post('${hook}/leads?key=in-the-address', entry, {
    headers: { Authorization: '${TOKEN}' }, includeSensitive,
  })
  called({ mail: said(mail), told: said(told) })
}
const run = async (entry) => {
  const { how = '' } = entry.values
  const asked = (given = entry) => ask(given, entry.values, how)
  if (how.startsWith('template')) {
    const sent = await site().email.send({
      to: entry.values.email, subject: 'Thanks', template: how.split(' ')[1], entry, props: { when: new Date(0), says: () => 'a function' },
    })
    called({ mail: said(sent) })
    return entry.accept()
  }
  if (how.startsWith('before') || how.startsWith('wait')) {
    await asked()
    if (how.startsWith('wait')) await Bun.sleep(3000)
    return entry.accept()
  }
  if (how.startsWith('only')) {
    await asked()
    return ok()
  }
  if (how.startsWith('refuse')) {
    await asked()
    return entry.refuse({ name: 'Not you.' })
  }
  const kept = await entry.accept()
  if (!kept.isOk()) return kept
  await asked(how.startsWith('value') ? kept.value : entry)
  if (how.startsWith('late')) return entry.refuse('Not after all.')
  if (how.startsWith('throw')) throw new Error('The CRM is down.')
  return how.startsWith('away') ? entry.accept({ redirectTo: '/' }) : kept
}
export const send = formAction(enquiry, run)
export const wrapped = interceptable(formAction(enquiry, run))
export const forReal = interceptable(formAction(enquiry, run), { interceptIn: () => false })
export const page = interceptable(formAction(enquiry, async (entry) => {
  const { health, wifiPassword, ...values } = entry.values
  const { name, email } = values
  const content = site().content
  const made = await content.create({ parent: null, contentType: 'lead', name, values })
  if (!made.isOk()) return made
  if (email) {
    const published = await content.publish(made.value.key)
    if (!published.isOk()) return published
  }
  called({ page: made.value.key })
  return entry.accept()
}))
`
const tagOf = (name: string) => `${name[0]?.toUpperCase()}${name.slice(1)}`
const FORM = (action: string) => `import { defineForm } from '@crombolo/crombolo'
import { ${action} } from '../actions/enquiries.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

export const ${tagOf(action)} = defineForm({ name: '${action === 'send' ? 'Enquiries' : action}', type: enquiry, action: ${action} })
`
const FORMS = ['send', 'wrapped', 'forReal', 'page']
const VIEW = `import { site } from '@crombolo/crombolo/server'
${FORMS.map((name) => `import { ${tagOf(name)} } from '../forms/${name}.tsx'`).join('\n')}

export default async () => {
  const mail = await site().email.send({ to: 'a@shop.test', subject: 'Drawn', body: 'Drawn' })
  const told = await site().http.post('https://crm.test/', { drawn: true })
  return <main>
    <output>{mail.status} {told.status} {mail.message}</output>
    ${FORMS.map((name) => `<${tagOf(name)} />`).join('')}
  </main>
}
`

const TEMPLATE = (
  by: string,
) => `export default function Receipt({ value, fields, entry, site, subject, when, says, form }) {
  return (
    <main>
      <h1>{subject} from ${by}</h1>
      <p>{value('name')}, {when.getUTCFullYear()}, {says()}, {form.name}</p>
      <ul>{fields.map((f) => <li>{f.caption}={f.leftOut ? 'left out' : f.values.join()}</li>)}</ul>
      <p>{entry.id ?? 'no id'} {entry.submittedAt.getUTCFullYear() > 2000 ? 'dated' : ''} {site.url}</p>
    </main>
  )
}
`
const FILES = (root: string, hook: string) => ({
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts':
    "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n",
  'components/content-types/contentPage.tsx': VIEW,
  'components/content-types/lead.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const lead = pageType({
  name: 'Lead',
  allowAtRoot: true,
  properties: {
    name: { type: textstring, name: 'Name' },
    email: { type: textstring, name: 'Email', mandatory: true },
    how: { type: textstring, name: 'How' },
  },
})
`,
  'components/content-types/enquiry.type.ts': ENQUIRY,
  'components/actions/enquiries.ts': ACTIONS(root, hook, 'main'),
  'components/emails/receipt.tsx': TEMPLATE('main'),
  'components/emails/broken.tsx': "export default () => { throw new Error('No such thing.') }\n",
  ...Object.fromEntries(FORMS.map((name) => [`components/forms/${name}.tsx`, FORM(name)])),
})

/** Another service, and what it was told. */
function crm() {
  const told: Array<{ headers: Headers; url: string; body: unknown }> = []
  const answers = { status: 200 }
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      told.push({ headers: request.headers, url: request.url, body: await request.json() })
      return new Response(`ada@example.test ${TOKEN}`, {
        status: answers.status,
        headers: answers.status === 302 ? { location: '/elsewhere' } : {},
      })
    },
  })
  return { told, answers, url: `http://localhost:${server.port}`, stop: () => server.stop(true) }
}

const open: Harness[] = []
const dirs: string[] = []
const servers: Array<ReturnType<typeof crm>> = []
async function closeAll() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (servers.length > 0) servers.pop()?.stop()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

async function site(
  options: {
    config?: Partial<CromboloConfig>
    routes?: SiteRoute<SiteServices, RequestMember>[]
    memory?: boolean
    rule?: InterceptRule
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-sends-'))
  dirs.push(root)
  const service = crm()
  servers.push(service)
  writeFiles(root, FILES(root, service.url))
  const inbox: EmailMessage[] = []
  const provider: { answer: EmailResult } = { answer: { ok: true, id: null } }
  const ask = async (services: SiteServices, name: string) => {
    const mail = await services.email.send({ to: 'team@shop.test', subject: name, body: name })
    const told = await services.http.post(`${service.url}/${name}`, { name })
    if (!mail.isOk() || !told.isOk()) throw new Error('One of them was refused.')
  }
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      mediaDir: join(root, 'media'),
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      applicationUrl: ORIGIN,
      secretKey: SECRET_KEY,
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      // Nothing is sent but by `sent()`, so that what waits can be looked at.
      runJobs: false,
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test', name: 'The shop' },
        async send(message) {
          if (provider.answer.ok) inbox.push(message)
          return provider.answer
        },
      },
      ...componentRoutes(
        [
          route('/ask/:how', {
            async POST(request, { params, site: services }) {
              const its = (services as () => SiteServices)()
              const { how = '' } = params
              await ask(its, how)
              if (how === 'refuses') return Outcome.unprocessableContent([], 'No.')
              if (how === 'answers') return new Response('No.', { status: 409 })
              if (how === 'throws') throw new Error('It broke.')
              if (how === 'redirects') throw Outcome.seeOther('/')
              if (how === 'waits') await Bun.sleep(3000)
              if (how === 'queues') await its.jobs.enqueue('work.run', await request.json())
              return new Ok({ how })
            },
          }),
          ...(options.routes ?? []),
        ] as never,
        join(root, 'components'),
      ),
      jobs: {
        work: {
          async run(
            payload: { name: string; fails?: number },
            { site: services, job }: { site: SiteServices; job: { attempt: number } },
          ) {
            await ask(services, payload.name)
            if (job.attempt <= (payload.fails ?? 0)) throw new Error('Not this time.')
          },
        },
      },
      events: {
        'Crombolo.ContentPublish': (_event, { site: services }) => ask(services, 'published'),
      },
      ...(options.rule ? { interceptIn: options.rule } : {}),
      ...options.config,
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const { db } = h.server
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const publish = async (name: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }
  const queued = async () => (await new JobRepository(db).list({ owner: SENDS_OWNER })).items
  const clear = async () => {
    await db.q.deleteFrom('job').execute()
    inbox.length = 0
    service.told.length = 0
    provider.answer = { ok: true, id: null }
    service.answers.status = 200
  }
  await publish('Home')
  // What the page's own publishing queued is not the tests'.
  await h.server.jobs.runEvents()
  await h.server.jobs.runWebhooks()
  await clear()
  const under = (dir: string) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((f) =>
          f.isFile(),
        )
      : []
  const logged = () =>
    under('logs')
      .map((file) => readFileSync(join(file.parentPath, file.name), 'utf8'))
      .join('\n')
  const calls = () =>
    existsSync(join(root, 'calls.jsonl'))
      ? (readFileSync(join(root, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line)) as Array<Record<string, string>>)
      : []
  const sent = () => h.server.sends.runDue()
  return { h, db, root, inbox, provider, crm: service, queued, clear, logged, calls, sent, publish }
}
type Site = Awaited<ReturnType<typeof site>>

/** A visitor's browser, and one form of the page sent from it. */
function browser(s: Site, origin = ORIGIN) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, origin), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const at = pair.indexOf('=')
      if (/Max-Age=0/i.test(set)) jar.delete(pair.slice(0, at))
      else jar.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return response
  }
  const send = async (form: string, how: string, fields: Record<string, string | File> = {}) => {
    const html = await (await fetch('/')).text()
    const drawn = html.split('<form ').find((part) => part.includes(`data-form="${form}"`))
    expect(drawn, `${html.slice(0, 800)}\n${s.logged().slice(-3000)}`).toBeDefined()
    const its = (drawn as string).split('</form>')[0] as string
    expect(its).toContain(ACTION_FORM_FIELD)
    const body = new FormData()
    for (const [tag] of its.matchAll(/<input[^>]*type="hidden"[^>]*>/g))
      body.append(/name="([^"]+)"/.exec(tag)?.[1] ?? '', /value="([^"]*)"/.exec(tag)?.[1] ?? '')
    for (const [name, value] of Object.entries({ ...ADA, how, ...fields })) body.append(name, value)
    return fetch(/action="([^"]+)"/.exec(its)?.[1] as string, {
      method: 'POST',
      body,
      headers: { 'sec-fetch-site': 'same-origin', accept: 'application/json' },
    })
  }
  return { fetch, send }
}

const ADA = {
  name: 'Ada',
  email: 'ada@example.test',
  health: 'A bad knee',
  wifiPassword: 'hunter-2-hunter-2',
}
const file = (name: string, text: string) => new File([text], name, { type: 'text/plain' })
const UPLOADS = { menu: file('menu.txt', 'soup'), scan: file('scan.txt', 'bones') }
const textOf = (message: EmailMessage | undefined) =>
  (message?.attachments ?? []).map(({ filename, bytes, contentType }) => [
    filename,
    new TextDecoder().decode(bytes),
    contentType.split(';')[0],
  ])

describe(`what an action asks to send (story 746, ${dialectUnderTest})`, () => {
  let s: Site
  let b: ReturnType<typeof browser>
  const kept = async () => (await new FormEntryRepository(s.db).list({})).items
  beforeAll(async () => {
    s = await site({ config: { routeTimeoutMs: 1500 } })
    b = browser(s)
  }, 120_000)
  afterAll(closeAll)
  beforeEach(async () => {
    await s.clear()
    const entries = new FormEntryRepository(s.db)
    for (const entry of await kept()) await entries.remove(entry.id)
  })

  test('leaves once its post stands, held in the database, whichever it does first', async () => {
    for (const how of ['before', 'after', 'value', 'away', 'only']) {
      const answer = await b.send('send', how, UPLOADS)
      expect(answer.status, how).toBe(200)
      expect(s.calls().at(-1), how).toEqual({ by: 'main', mail: 'ok', told: 'ok' })
      expect(s.inbox, how).toEqual([])
      const jobs = await s.queued()
      expect(jobs.map((job) => `${job.name} ${job.state} ${job.queuedBy}`).sort()).toEqual([
        'email.send queued action enquiries.send',
        'http.post queued action enquiries.send',
      ])
      // As a restart leaves it: whoever runs jobs next sends it.
      expect(await s.sent()).toBe(2)

      const id = how === 'only' ? null : ((await kept())[0]?.id as string)
      const menu =
        how === 'only' ? 'menu.txt' : expect.stringMatching(/^\/media\/[^/]+\/menu\.txt$/)
      const [message] = s.inbox
      expect(message, how).toMatchObject({
        to: [{ email: 'sales@shop.test' }],
        subject: 'From Ada of main',
      })
      expect(message?.text?.split('\n').slice(0, 6), how).toEqual([
        'Enquiries',
        '',
        'Your name: Ada',
        'Your email: ada@example.test',
        `Notes: ${how}`,
        'Health: (sensitive, not included)',
      ])
      expect(message?.text).toMatch(
        how === 'only' ? /\nMenu: menu\.txt\n/ : /\nMenu: \/media\/[^/]+\/menu\.txt\n/,
      )
      expect(message?.text).toEndWith('\nScan: (sensitive, not included)')
      // The files themselves, asked for before `accept()` or after it, or with none at all.
      expect(textOf(message), how).toEqual([['menu.txt', 'soup', 'text/plain']])

      const [told] = s.crm.told
      expect(told?.url).toEndWith('/leads?key=in-the-address')
      expect(told?.headers.get('authorization')).toBe(TOKEN)
      expect(told?.headers.get('content-type')).toBe('application/json')
      expect(told?.body, how).toEqual({
        form: 'send',
        formName: 'Enquiries',
        entryId: id,
        submittedAt: expect.stringMatching(/^\d{4}-.*Z$/),
        fields: { name: 'Ada', email: 'ada@example.test', how, menu },
      })
      const rows = await s.db.q.selectFrom('job').select(['state', 'payload']).execute()
      expect(rows.map((row) => [row.state, JSON.parse(String(row.payload))])).toEqual([
        ['succeeded', null],
        ['succeeded', null],
      ])
      await s.clear()
      const entries = new FormEntryRepository(s.db)
      for (const entry of await kept()) await entries.remove(entry.id)
    }
  })

  test('has its sensitive answers and files only where they are asked for, and never a password', async () => {
    await b.send('send', 'before all', UPLOADS)
    await b.send('send', 'value all', UPLOADS)
    await s.sent()
    for (const message of s.inbox) {
      expect(message.text).toContain('Health: A bad knee')
      expect(textOf(message).map(([name]) => name)).toEqual(['menu.txt', 'scan.txt'])
    }
    for (const { body } of s.crm.told)
      expect(body).toMatchObject({ fields: { health: 'A bad knee' } })
    expect([s.inbox.length, s.crm.told.length]).toEqual([2, 2])
    expect(JSON.stringify([s.inbox, s.crm.told])).not.toMatch(/hunter|[Ww]ifi/)
  })

  test('does not leave when it refuses, throws or runs out of time', async () => {
    expectServerError('The CRM is down.')
    for (const [how, status] of [
      ['refuse', 422],
      ['late', 422],
      ['throw', 500],
      ['wait', 504],
    ] as const) {
      const before = s.calls().length
      expect((await b.send('send', how, UPLOADS)).status, how).toBe(status)
      if (how === 'wait') await Bun.sleep(2500)
      expect(s.calls()).toHaveLength(before + 1)
      expect([await s.queued(), await kept()], how).toEqual([[], []])
    }
  })

  test('its template is given the entry and props of any kind, drawn as it asks', async () => {
    expect((await b.send('send', 'template emails/receipt')).status).toBe(200)
    await s.sent()
    const [message] = s.inbox
    expect(message?.to).toEqual([{ email: ADA.email }])
    expect(message?.html).toContain('<h1>Thanks from main</h1>')
    expect(message?.html).toContain('<p>Ada, 1970, a function, Enquiries</p>')
    expect(message?.html).toContain('<li>Health=left out</li>')
    expect(message?.html).not.toMatch(/hunter|Wifi/)
    expect(message?.html).toContain(`<p>no id dated ${ORIGIN}</p>`)
    expect(message?.text).toContain('Thanks from main')

    for (const [template, says] of [
      ['emails/broken', 'failed at components/emails/broken.tsx:1: No such thing.'],
      ['emails/none', 'no components/emails/none.tsx in the views'],
    ] as const) {
      expect((await b.send('send', `template ${template}`)).status).toBe(200)
      expect(s.calls().at(-1)?.mail).toBe(
        `422 The e-mail template "${template}" could not be drawn, so nothing is sent.`,
      )
      expect(s.logged()).toContain(says)
    }
    // The entry is kept whatever its e-mail came to.
    expect(await kept()).toHaveLength(3)
    expect(await s.queued()).toHaveLength(1)
  })

  test('makes a page of its entry, published when asked', async () => {
    interface Page {
      values: Array<{ alias: string; value: unknown }>
      variants: Array<{ state: string }>
    }
    const made = () => s.h.json<Page>(`${V1}/document/${s.calls().at(-1)?.page}`)
    expect((await b.send('page', 'By post')).status).toBe(200)
    const page = await made()
    expect(Object.fromEntries(page.values.map((v) => [v.alias, v.value]))).toEqual({
      name: 'Ada',
      email: ADA.email,
      how: 'By post',
    })
    expect(page.variants[0]?.state).toBe('Published')
    expect((await b.send('page', 'x', { email: '' })).status).toBe(200)
    expect((await made()).variants[0]?.state).toBe('Draft')
  })

  test('a page’s render that asks for either is refused, and sends nothing', async () => {
    const html = (await (await b.fetch('/')).text()).replaceAll('<!-- -->', '')
    expect(html).toContain('<output>403 403 A page render sends nothing')
    expect(await s.queued()).toEqual([])
  })
})

describe(`what a route, a job and an event handler ask to send (story 746, ${dialectUnderTest})`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site({ config: { routeTimeoutMs: 1500 } })
  }, 120_000)
  afterAll(closeAll)
  beforeEach(() => s.clear())
  const post = (how: string, body: unknown = {}) =>
    s.h.server.fetch(
      new Request(`${ORIGIN}/ask/${how}`, { method: 'POST', body: JSON.stringify(body) }),
    )
  const received = () => [s.inbox.map((m) => m.text), s.crm.told.map((one) => one.body)]

  test('a route’s leaves once it answers, and not when it refuses, fails or overruns', async () => {
    expectServerError('POST /ask/throws was')
    for (const [how, status, leaves] of [
      ['ok', 200, true],
      ['redirects', 303, true],
      ['refuses', 422, false],
      ['answers', 409, false],
      ['throws', 500, false],
      ['waits', 504, false],
    ] as const) {
      expect((await post(how)).status, how).toBe(status)
      if (how === 'waits') await Bun.sleep(2000)
      expect(await s.queued(), how).toHaveLength(leaves ? 2 : 0)
      await s.sent()
      expect(received(), how).toEqual(leaves ? [[how], [{ name: how }]] : [[], []])
      await s.clear()
    }
  }, 30_000)

  test('a job’s leaves once it has finished, so one that fails and is tried again sends once', async () => {
    expect((await post('queues', { name: 'nightly', fails: 2 })).status).toBe(200)
    await s.db.q.deleteFrom('job').where('owner', '=', SENDS_OWNER).execute()
    for (const attempt of [1, 2]) {
      await s.h.server.backgroundJobs.runDue()
      const [job] = (await new JobRepository(s.db).list({ owner: 'site' })).items
      expect(job).toMatchObject({ state: 'queued', attempts: attempt })
      expect(await s.queued()).toEqual([])
      await due(s.db)
    }
    await s.h.server.backgroundJobs.runDue()
    expect((await s.queued()).map((job) => job.queuedBy)).toEqual(['job work.run', 'job work.run'])
    await s.sent()
    expect(received()).toEqual([['nightly'], [{ name: 'nightly' }]])
  })

  test('an event handler’s is sent the same way', async () => {
    await s.publish('News')
    await s.h.server.jobs.runEvents()
    await s.h.server.jobs.runWebhooks()
    await s.h.server.backgroundJobs.runDue()
    await s.sent()
    expect(received()).toEqual([['published'], [{ name: 'published' }]])
    expect((await s.queued())[0]?.queuedBy).toStartWith('event Crombolo.ContentPublish ')
  })

  test('a site that runs its jobs sends it by itself', async () => {
    const running = await site({ config: { runJobs: true } })
    await running.h.server.fetch(new Request(`${ORIGIN}/ask/ok`, { method: 'POST', body: '{}' }))
    const until = Date.now() + 4000
    while (Date.now() < until && running.crm.told.length === 0) await Bun.sleep(20)
    expect([running.inbox.length, running.crm.told.length]).toEqual([1, 1])
  })
})

/** Has every job waiting due now. */
const due = (db: Db) =>
  db.q
    .updateTable('job')
    .set({ next_attempt_at: DbDate.toDb(new Date(0)) })
    .where('state', '=', 'queued')
    .execute()

describe(`sending what was asked for (story 746, ${dialectUnderTest})`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site()
  }, 120_000)
  afterAll(closeAll)
  beforeEach(() => s.clear())
  const b = () => browser(s)
  const job = async (name: string) => (await s.queued()).find((one) => one.name === name)

  test('is tried five times, 1, 5, 15 and 60 minutes apart, then again from Background jobs', async () => {
    s.crm.answers.status = 503
    s.provider.answer = { ok: false, error: 'the relay lost ada@example.test' }
    await b().send('send', 'after', UPLOADS)
    for (const minutes of [1, 5, 15, 60]) {
      const at = Date.now()
      expect(await s.sent()).toBe(2)
      for (const name of ['email.send', 'http.post']) {
        const one = await job(name)
        expect(one?.state).toBe('queued')
        const wait = ((one?.nextAttemptAt.getTime() ?? 0) - at) / 60_000
        expect(wait, `${name} ${minutes}`).toBeGreaterThanOrEqual(minutes - 0.02)
        expect(wait, `${name} ${minutes}`).toBeLessThan(minutes + 0.5)
      }
      await due(s.db)
    }
    await s.sent()
    expect(await s.sent()).toBe(0)
    const host = new URL(s.crm.url).host
    const { items } = await listJobs(s.db, { owner: SENDS_OWNER })
    expect(
      items
        .map(({ name, state, attempts, error }) => ({ name, state, attempts, error }))
        .sort((x, y) => x.name.localeCompare(y.name)),
    ).toEqual([
      {
        name: 'email.send',
        state: 'failed',
        attempts: 5,
        error: 'The e-mail provider could not be reached, or did not take it.',
      },
      { name: 'http.post', state: 'failed', attempts: 5, error: `${host} answered 503.` },
    ])
    // Neither says who sent the form, what they said, or what was sent with it.
    for (const shown of [JSON.stringify(items), s.logged()])
      expect(shown).not.toMatch(/ada@example|A bad knee|hunter|nobody-is-shown|in-the-address/)
    const rows = await s.db.q.selectFrom('job').select('payload').execute()
    expect(JSON.stringify(rows)).not.toMatch(/nobody-is-shown|in-the-address|hunter|bad knee/)

    s.crm.answers.status = 204
    s.provider.answer = { ok: true, id: 'x' }
    for (const { id } of items) await retryJob(s.db, id, { name: 'Ada', source: 'cli' })
    expect(await s.sent()).toBe(2)
    expect(textOf(s.inbox[0])).toEqual([['menu.txt', 'soup', 'text/plain']])
    expect(s.crm.told.at(-1)?.headers.get('authorization')).toBe(TOKEN)
    expect((await s.queued()).map((one) => one.state)).toEqual(['succeeded', 'succeeded'])
  })

  test('a 4xx is not tried again, nor a redirect; a provider asked for too much at once is', async () => {
    for (const [status, mail, told] of [
      [400, 'failed', 'failed'],
      [401, 'failed', 'failed'],
      [302, 'failed', 'failed'],
      [429, 'queued', 'failed'],
      [500, 'queued', 'queued'],
    ] as const) {
      s.crm.answers.status = status
      s.provider.answer = { ok: false, error: 'to ada@example.test', status }
      await b().send('send', 'after')
      await s.sent()
      expect([(await job('email.send'))?.state, (await job('http.post'))?.state]).toEqual([
        mail,
        told,
      ])
      expect((await job('email.send'))?.lastError).toStartWith(
        `The e-mail provider answered ${status}.`,
      )
      expect(s.crm.told).toHaveLength(1)
      await s.clear()
    }
  })

  test('another node sends it, once the one that took the post has gone', async () => {
    await b().send('send', 'after')
    const { createJobRunner } = await import('@crombolo/server')
    const inbox: EmailMessage[] = []
    const deps = {
      db: s.db,
      mediaFiles: { open: async () => undefined },
      site: async () => ({ name: '', url: '' }),
      scratch: { here: () => undefined },
      secretKey: SECRET_KEY,
      email: {
        description: '',
        provider: 'custom' as const,
        send: async (message: EmailMessage) => {
          inbox.push(message)
          return { ok: true as const, id: null }
        },
      },
    }
    const other = createJobRunner({ db: s.db, nodeId: 'other', owners: () => [sendsOwner(deps)] })
    await Promise.all([other.runDue(), s.sent()])
    expect(inbox.length + s.inbox.length).toBe(1)
    expect(s.crm.told).toHaveLength(1)
  })
})

describe(`what is asked for wrongly (story 746, ${dialectUnderTest})`, () => {
  afterAll(closeAll)

  test('is refused, saying what to give; with no provider an e-mail says what to set', async () => {
    const s = await site({
      config: {
        email: null as never,
      },
      routes: [
        route('/try', {
          async POST(request, { site: services }) {
            const { email, http } = (services as () => SiteServices)()
            const { mail, to, body, headers } = (await request.json()) as {
              mail?: EmailToSend
              to: string
              body: unknown
              headers?: Record<string, string>
            }
            const answer = mail
              ? await email.send(mail)
              : await http.post(to, body, headers ? { headers } : undefined)
            return Response.json(answer.isOk() ? 'ok' : [answer.status, answer.message])
          },
        }),
      ] as never,
    })
    const ask = async (body: unknown) => {
      const posted = await s.h.server.fetch(
        new Request(`${ORIGIN}/try`, { method: 'POST', body: JSON.stringify(body) }),
      )
      return (await posted.json()) as [number, string] | 'ok'
    }
    const mail = { to: 'a@shop.test', subject: 'Hello', body: 'Hello' }
    for (const [given, status, says] of [
      [{ mail: { ...mail, subject: ' ' } }, 400, '`subject`'],
      [{ mail: { ...mail, to: [] } }, 422, 'this one is empty'],
      [{ mail: { ...mail, to: 'a@shop.test, ada.example' } }, 422, '"to" is an address'],
      [{ mail: { ...mail, replyTo: 'ada.example' } }, 422, '"replyTo" is an address'],
      [{ mail: { ...mail, body: undefined } }, 400, '`template`, a `body` or an `entry`'],
      [{ mail: { ...mail, template: 'emails/receipt' } }, 400, 'give one or the other'],
      [{ mail: { ...mail, attachUploads: true } }, 400, 'give the `entry`'],
      [{ mail: { ...mail, entry: { key: 'x', values: {} } } }, 400, 'not a copy of it'],
      [{ mail }, 422, 'CROMBOLO_EMAIL_PROVIDER'],
      [{ to: 'file:///etc/passwd', body: {} }, 400, 'http:// or https://'],
      [{ to: 'crm', body: {} }, 400, 'http:// or https://'],
      [{ to: 'https://crm.test' }, 400, 'given neither'],
      [{ to: 'https://crm.test', body: {}, headers: { 'bad name': 'x' } }, 400, 'a header'],
    ] as const) {
      const answer = await ask(given)
      expect(answer[0] as unknown, JSON.stringify(given)).toBe(status)
      expect(String(answer[1])).toContain(says)
      expect(String(answer[1])).not.toContain('ada.example')
    }
    expect(await s.queued()).toEqual([])
    expect(await ask({ to: 'https://crm.test', body: { when: new Date(0) } })).toBe('ok')
    expect(await s.queued()).toHaveLength(1)
  })
})

describe(`what is asked for off the live site (story 746, ${dialectUnderTest})`, () => {
  afterEach(closeAll)

  /** A workspace's site, \`own\` with an action and a template of its own. */
  async function opened(s: Site, own: boolean) {
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    if (own) {
      const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
      const files = new WorkspaceFileRepository(s.db)
      for (const [path, text] of [
        ['components/actions/enquiries.ts', ACTIONS(s.root, s.crm.url, 'workspace')],
        ['components/emails/receipt.tsx', TEMPLATE('workspace')],
      ] as const)
        await files.write(id, path, text, 'additive')
    }
    const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/open`, {
      path: '/',
    })
    expect(opening.status, await opening.clone().text()).toBe(200)
    const b = browser(s, `http://${key.replaceAll('-', '')}.preview.test`)
    expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)
    return b
  }
  interface Listed {
    does: string
    shows?: string
    email?: { id: string; from: string; to: string; subject: string }
  }
  const listed = async (answer: Response) =>
    ((await answer.json()) as { intercepted?: Listed[] }).intercepted ?? []

  for (const [own, memory] of [
    [false, false],
    [true, false],
    [true, true],
  ] as Array<[boolean, boolean]>)
    test(`is listed and not sent, by ${own ? `the workspace's action, ${memory ? 'on the node' : 'in its process'}` : 'Main’s'}, wrapped or not`, async () => {
      const s = await site({ memory })
      const b = await opened(s, own)
      const by = own ? 'workspace' : 'main'
      const html = (await (await b.fetch('/')).text()).replaceAll('<!-- -->', '')
      expect(html).toContain('<output>403 403 A page render sends nothing')
      for (const form of ['send', 'wrapped'])
        for (const how of ['before', 'after']) {
          const [stored, mail, told, ...more] = await listed(await b.send(form, how, UPLOADS))
          expect(more).toEqual([])
          expect(stored?.does).toStartWith('Store an entry in ')
          expect(mail).toMatchObject({
            does: 'Send an email',
            shows: `To sales@shop.test, From Ada of ${by}`,
            email: {
              from: 'The shop <shop@shop.test>',
              to: 'sales@shop.test',
              subject: `From Ada of ${by}`,
            },
          })
          const seen = await (await b.fetch(`/crombolo/scratch/emails/${mail?.email?.id}`)).text()
          expect(seen).toContain('Your name: Ada')
          expect(seen).toContain('Health: (sensitive, not included)')
          expect(told?.does).toBe(`Post to ${new URL(s.crm.url).host}`)
          const body = JSON.parse(told?.shows as string)
          expect(body).toMatchObject({ form, fields: { name: 'Ada', how } })
          expect(body.entryId).toMatch(/^[0-9a-f-]{36}$/)
          expect(told?.shows).not.toMatch(/bad knee|hunter/)
          expect(JSON.stringify(told)).not.toMatch(/nobody-is-shown|in-the-address/)
        }

      const [drawn] = (await listed(await b.send('send', 'template emails/receipt'))).filter(
        (one) => one.email,
      )
      const seen = await (await b.fetch(`/crombolo/scratch/emails/${drawn?.email?.id}`)).text()
      expect(seen).toContain(`<h1>Thanks from ${by}</h1>`)
      expect(seen).toContain('Ada, 1970, a function')

      // One that refuses would have sent nothing on the live site either.
      expectServerError('The CRM is down.')
      for (const how of ['refuse', 'late', 'throw']) {
        const answer = await b.send('send', how)
        expect(answer.status).toBeGreaterThan(400)
        expect((await listed(answer)).map((one) => one.does)).not.toContain('Send an email')
      }
      expect(await s.queued()).toEqual([])
      expect(s.logged()).not.toMatch(/ada@example|sales@shop|nobody-is-shown|in-the-address/)

      // Its own rule performs there, whichever process its code is in.
      const real = await b.send('forReal', 'before', UPLOADS)
      expect(await listed(real)).toEqual([])
      expect(await b.send('forReal', 'refuse').then((r) => r.status)).toBe(422)
      expect(await s.queued()).toHaveLength(2)
      await s.sent()
      expect(s.inbox[0]?.subject).toBe(`From Ada of ${by}`)
      expect(textOf(s.inbox[0])).toEqual([['menu.txt', 'soup', 'text/plain']])
      expect(s.crm.told).toHaveLength(1)
      expect(s.crm.told[0]?.body).toMatchObject({ entryId: expect.any(String) })
    })

  test('is sent where the site’s rule performs, by an action, a job and an event a post set off', async () => {
    const s = await site({ rule: () => false })
    const b = await opened(s, false)
    expect(await listed(await b.send('send', 'after'))).toEqual([])
    expect(await s.queued()).toHaveLength(2)
  })

  test('a job queued there lists its own, and a route', async () => {
    const s = await site()
    const b = await opened(s, false)
    const answer = await b.fetch('/ask/queues', {
      method: 'POST',
      body: JSON.stringify({ name: 'later' }),
      headers: { 'sec-fetch-site': 'same-origin' },
    })
    expect(answer.status).toBe(200)
    await s.h.server.backgroundJobs.runDue()
    expect(await s.queued()).toEqual([])
    expect(s.logged()).toContain('"from":"the job work.run"')
    expect(s.logged()).toContain('"from":"the route POST /ask/:how"')
  })
})

describe('what one piece of work holds', () => {
  const send = async () => ({ name: 'http.post', payload: {}, queuedBy: 'a test' })

  test('leaves once, where it stands, and takes no more once it has ended', async () => {
    const held = new HeldSends()
    expect(held.add(send)).toBe(true)
    expect(await held.end(true)).toHaveLength(1)
    expect(held.add(send)).toBe(false)
    expect(await held.end(true)).toEqual([])

    const refused = new HeldSends()
    refused.add(send)
    expect(await refused.end(false)).toEqual([])
    expect(await refused.end(true)).toEqual([])
  })

  test('outside any, nothing is taken', async () => {
    const port = createSendsPort({ email: undefined } as never)
    expect(await port({ kind: 'ready', intercepted: false })).toMatchObject({ status: 403 })
  })
})
