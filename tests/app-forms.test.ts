/**
 * Story 748: an app on another site draws a form from the Delivery API and posts it back there.
 * The post is run as a page's is, by the form's action, and is somebody's only by the member
 * token that comes with it: a browser sends its cookies for any website that asks.
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_FORM_FIELD, ACTION_PLACE_FIELD, ACTION_STEP_FIELD } from '@crombolo/common'
import {
  ContentTypeRepository,
  FormEntryRepository,
  SYSTEM_MEMBER_TYPE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { type ApiForm, createDeliveryClient } from '@crombolo/delivery-client'
import {
  compileSeed,
  formSigningSecret,
  installBundleContent,
  signActionForm,
} from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import type { HeldEntry } from '../packages/server/src/site-entries.ts'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

setDefaultTimeout(120_000)

const APP = 'https://app.example.com'
const STRANGER = 'https://elsewhere.example'
const API = '/crombolo/delivery/api/v2'
const LINK = 'crombolo-workspace-link'
const HONEYPOT = '_crombolo_hp'
const BOOKINGS_KEY = '5b0c7a1e-0748-4b2a-9f31-6d8e2c5a7b48'
const ASK_KEY = '5b0c7a1e-0748-4b2a-9f31-6d8e2c5a7b49'
const PASSWORD = 'correct-horse-battery'

const BOOKING = (more = '') => `import {
  checkboxList, dropdown, email, formType, numeric, textarea, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'

export const booking = formType({
  name: 'Booking',
  minimumSubmitSeconds: 3,
  maxEntries: 40,
  properties: {${more}
    name: { type: textstring, name: '{#booking.name}', mandatory: true, maxlength: 20, autocomplete: 'name' },
    email: { type: email, name: 'Your email', description: 'Where we write' },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring, name: 'Company', mandatory: true, mandatoryMessage: 'Which company?',
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    guests: { type: numeric, name: 'Guests', min: 1, max: 12 },
    diets: { type: checkboxList, name: 'Diets', source: { kind: 'dictionary', parent: 'diets' } },
    news: { type: trueFalse, name: 'News' },
    notes: { type: textarea, name: 'Notes', sensitive: true },
    menu: { type: upload, name: 'Menu', accept: ['.txt', '.aspx'], maxSizeKb: 1 },
  },
})
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/trader.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  name: 'Trader',
  properties: {
    tradingName: { type: textstring, name: 'Trading name', mandatory: true, memberCanEdit: true },
    credit: { type: textstring, name: 'Credit limit' },
  },
})
`,
  'components/content-types/contentPage.type.ts': `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
  'components/content-types/contentPage.tsx': `import { Bookings } from '../forms/bookings.tsx'
export default () => <main><Bookings /></main>
`,
  'components/content-types/booking.type.ts': BOOKING(),
  'components/content-types/raffle.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const raffle = formType({
  name: 'Raffle',
  maxEntries: 1,
  properties: { ticket: { type: textstring, name: 'Ticket', mandatory: true } },
})
`,
  'components/forms/bookings.tsx': `import { defineForm } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { booking } from '../content-types/booking.type.ts'

export const Bookings = defineForm(
  { name: 'Table bookings', key: '${BOOKINGS_KEY}', type: booking, action: book },
  ({ fields, submit, sent }) =>
    sent ? <p class="thanks">{sent.message ?? 'No words'}</p> : <>{Object.values(fields)}{submit('Book')}</>,
)
`,
  // Only an app draws it, so it has no markup.
  'components/forms/raffles.tsx': `import { defineForm } from '@crombolo/crombolo'
import { raffle } from '../content-types/raffle.type.ts'

export const Raffles = defineForm({ name: 'Raffles', type: raffle })
`,
  'components/forms/signUp.tsx': `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'
import { signUp } from '../actions/bookings.ts'

export const SignUp = defineForm({
  name: 'Trade sign-up',
  type: trader,
  fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
  action: signUp,
})
`,
  // One from before (until story 752).
  'components/forms/ask.form.ts': `import { form } from '@crombolo/crombolo/schema'

export const ask = form({
  key: '${ASK_KEY}',
  name: 'Ask',
  pages: [{ groups: [{ fields: [{ alias: 'question', type: 'shortAnswer', caption: 'Question' }] }] }],
})
`,
}

/** The actions, which write each call down; \`by\` says whose copy ran. */
const ACTIONS = (root: string, by: string) => `import { appendFileSync } from 'node:fs'
import { formAction, interceptable, ok } from '@crombolo/crombolo/server'
import { trader } from '../../schema/member-types/trader.type.ts'
import { booking } from '../content-types/booking.type.ts'

const called = (what) => appendFileSync(${JSON.stringify(join(root, 'calls.jsonl'))}, JSON.stringify({ by: '${by}', ...what }) + '\\n')

export const book = formAction(booking, async (entry, { cookies, member, preview, setCookie, site, workspace }) => {
  called({
    values: entry.values,
    member: (await member())?.username ?? null,
    site: await site().members.me().then((me) => (me.isOk() ? me.value.username : null)),
    cookies: cookies.getAll().map((one) => one.name),
    preview,
    workspace: workspace ?? null,
  })
  switch (entry.values.notes) {
    case 'refuse':
      return entry.refuse({ guests: 'We have no table for so many.' })
    case 'words':
      return entry.accept({ message: 'See you soon.' })
    case 'away':
      return entry.accept({ redirectTo: '/thanks', message: 'See you soon.' })
    case 'moved':
      await entry.accept()
      return new Response(null, { status: 303, headers: { location: '/thanks' } })
    case 'nothing':
      return ok()
    case 'cookie':
      setCookie('signed-in', 'as somebody')
      return entry.accept()
  }
  return entry.accept()
})
export const signUp = interceptable(formAction(trader, async (entry) => entry.accept()))
`

const open: Harness[] = []
const dirs: string[] = []
async function closeAll() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

interface Call {
  by: string
  values: Record<string, unknown>
  member: string | null
  site: string | null
  cookies: string[]
  preview: boolean
  workspace: string | null
}
type Fields = Record<string, string | File | Array<string | File>>
interface Sending {
  headers?: Record<string, string>
  /** What the signed fields are changed to; undefined takes one out. */
  signed?: Record<string, string | undefined>
  /** The fields to check, in place of sending. */
  check?: string[]
  /** The address it is sent to, when not the one the form names. */
  to?: string
}

async function site(options: { memory?: boolean; private?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'app-forms-'))
  dirs.push(root)
  writeFiles(root, { ...FILES, 'components/actions/bookings.ts': ACTIONS(root, 'main') })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      mediaDir: join(root, 'media'),
      // One in memory runs a workspace's actions on the node: no process can open it.
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      deliveryApi: {
        enabled: true,
        apiKey: 'the-key',
        publicAccess: !options.private,
        cors: { allowedOrigins: [APP] },
        preview: { url: `${APP}/preview?token={token}` },
        memberAuthorization: {
          clientCredentialsFlow: {
            enabled: true,
            associatedMembers: [{ userName: 'ada', clientId: 'ada', clientSecret: 'ada-secret' }],
          },
        },
      },
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const { db } = h.server
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string, form: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'form', value: form, culture: null, segment: null }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const under = (dir: string) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((f) =>
          f.isFile(),
        )
      : []
  const calls = (): Call[] =>
    existsSync(join(root, 'calls.jsonl'))
      ? readFileSync(join(root, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : []
  const kept = async () => (await new FormEntryRepository(db).list({ includeSpam: true })).items
  const held = async () =>
    (await db.query<{ data: string }>("SELECT data FROM scratch_record WHERE kind = 'entry'")).map(
      ({ data }) => JSON.parse(data) as HeldEntry,
    )
  const secret = await formSigningSecret(db)
  /** A request as an app's page in a browser makes it. */
  const ask = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    h.server.fetch(
      new Request(new URL(path, ORIGIN), { ...init, headers: { origin: APP, ...init.headers } }),
    )
  const drawn = async (
    form: string,
    headers: Record<string, string> = {},
    origin = ORIGIN,
  ): Promise<ApiForm> => {
    const response = await ask(`${origin}${API}/forms/${form}`, { headers })
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as ApiForm
  }
  /** As if it had been on the visitor's screen for a minute. */
  const waited = (form: ApiForm, culture: string | null = 'en-US'): Record<string, string> => ({
    ...form.submit.fields,
    [ACTION_FORM_FIELD]: signActionForm(
      secret,
      { form: form.alias, instance: 0, at: Date.now() - 60_000, culture },
      form.submit.fields[ACTION_PLACE_FIELD],
    ),
  })
  const send = (form: ApiForm, fields: Fields = {}, how: Sending = {}) => {
    const body = new FormData()
    for (const [name, value] of Object.entries({ ...waited(form), [HONEYPOT]: '', ...how.signed }))
      if (value !== undefined) body.append(name, value)
    for (const [name, value] of Object.entries(fields))
      for (const one of [value].flat()) body.append(name, one)
    for (const name of how.check ?? []) body.append(form.submit.check, name)
    return ask(how.to ?? form.submit.action, {
      method: 'POST',
      body,
      headers: { accept: 'application/json', ...how.headers },
    })
  }
  return {
    h,
    db,
    root,
    page,
    calls,
    kept,
    held,
    files: () => under('media').length,
    secret,
    ask,
    drawn,
    waited,
    send,
  }
}
type Site = Awaited<ReturnType<typeof site>>

const ADA = { name: 'Ada', email: 'ada@example.test' }
const menu = (name = 'menu.txt', text = 'soup') => new File([text], name, { type: 'text/plain' })

describe(`an app's form on the live site (story 748, ${dialectUnderTest})`, () => {
  let s: Site
  beforeAll(async () => {
    s = await site()
  }, 120_000)
  afterAll(closeAll)
  afterEach(async () => {
    const entries = new FormEntryRepository(s.db)
    for (const entry of await s.kept()) await entries.remove(entry.id)
  })
  const after = async (post: () => Promise<unknown>) => {
    const [calls, kept, files] = [s.calls().length, (await s.kept()).length, s.files()]
    await post()
    return {
      calls: s.calls().length - calls,
      kept: (await s.kept()).length - kept,
      files: s.files() - files,
    }
  }
  const NOTHING = { calls: 0, kept: 0, files: 0 }

  test('a cookie sent with a post signs nobody in, and a member token does', async () => {
    const made = await s.h.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'ada@example.test',
      username: 'ada',
      password: PASSWORD,
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'Ada' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const signedIn = await s.ask('/umbraco/members/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ username: 'ada', password: PASSWORD }),
    })
    const cookie = (signedIn.headers.getSetCookie()[0] ?? '').split(';')[0] as string
    expect(signedIn.status).toBe(200)
    expect(cookie).toContain('=')

    const form = await s.drawn('bookings')
    for (const headers of [
      { cookie },
      // However a browser says it came, and with an editor's cookies as well.
      { cookie, origin: ORIGIN, 'sec-fetch-site': 'same-origin' },
      { cookie, 'sec-fetch-site': 'same-site' },
    ] as Array<Record<string, string>>) {
      expect((await s.send(form, ADA, { headers })).status).toBe(200)
      expect(s.calls().at(-1)).toMatchObject({ member: null, site: null, cookies: [] })
    }

    const issued = await s.ask('/crombolo/delivery/api/v1/security/member/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'umbraco-member-ada',
        client_secret: 'ada-secret',
      }).toString(),
    })
    const { access_token } = (await issued.json()) as { access_token: string }
    const headers = { authorization: `Bearer ${access_token}` }
    expect((await s.send(form, ADA, { headers })).status).toBe(200)
    expect(s.calls().at(-1)).toMatchObject({ member: 'ada', site: 'ada' })
    const cms = createDeliveryClient({
      baseUrl: ORIGIN,
      memberToken: () => access_token,
      fetch: async (url, init) => s.h.server.fetch(new Request(url, init)),
    })
    expect(await cms.sendForm(form, ADA)).toMatchObject({ ok: true })
    expect(s.calls().at(-1)).toMatchObject({ member: 'ada' })
    // A token that is nobody's, beside a cookie that is somebody's.
    await s.send(form, ADA, { headers: { cookie, authorization: 'Bearer nonsense' } })
    expect(s.calls().at(-1)).toMatchObject({ member: null, site: null })
  })

  test('nor does a cookie its action sets reach whoever sent it', async () => {
    const answer = await s.send(await s.drawn('bookings'), { ...ADA, notes: 'cookie' })
    expect(answer.status).toBe(200)
    expect(answer.headers.getSetCookie()).toEqual([])
  })

  test('is its fields in order, by key or alias, and how to send it, with nothing of the site’s', async () => {
    const response = await s.ask(`${API}/forms/bookings`)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('access-control-allow-origin')).toBe(APP)
    const text = await response.text()
    const form = JSON.parse(text) as ApiForm
    expect(form).toEqual({
      id: BOOKINGS_KEY,
      alias: 'bookings',
      name: 'Table bookings',
      fields: [
        {
          alias: 'name',
          input: 'text',
          caption: '{#booking.name}',
          mandatory: true,
          autocomplete: 'name',
          maxlength: 20,
        },
        {
          alias: 'email',
          input: 'email',
          caption: 'Your email',
          help: 'Where we write',
          mandatory: false,
        },
        {
          alias: 'occasion',
          input: 'dropdown',
          caption: 'Occasion',
          mandatory: false,
          choices: [
            { value: 'Birthday', label: 'Birthday' },
            { value: 'Business', label: 'Business' },
          ],
        },
        {
          alias: 'company',
          input: 'text',
          caption: 'Company',
          mandatory: true,
          mandatoryMessage: 'Which company?',
          condition: {
            action: 'show',
            match: 'all',
            rules: [{ field: 'occasion', operator: 'equals', value: 'Business' }],
          },
        },
        {
          alias: 'guests',
          input: 'number',
          caption: 'Guests',
          mandatory: false,
          min: 1,
          max: 12,
          whole: true,
        },
        { alias: 'diets', input: 'checkboxes', caption: 'Diets', mandatory: false, choices: [] },
        { alias: 'news', input: 'checkbox', caption: 'News', mandatory: false },
        { alias: 'notes', input: 'textarea', caption: 'Notes', mandatory: false },
        {
          alias: 'menu',
          input: 'upload',
          caption: 'Menu',
          mandatory: false,
          accept: ['.txt', '.aspx'],
          maxSizeKb: 1,
        },
      ] as never,
      submit: {
        action: `${ORIGIN}${API}/forms/bookings`,
        method: 'POST',
        fields: { [ACTION_FORM_FIELD]: expect.any(String) },
        honeypot: HONEYPOT,
        check: ACTION_STEP_FIELD,
      },
    })
    for (const word of ['bookings.book', '40', 'maxEntries', 'minimum', 'sensitive', 'components/'])
      expect(text).not.toContain(word)
    expect((await s.drawn(BOOKINGS_KEY)).alias).toBe('bookings')
    expect((await s.drawn(BOOKINGS_KEY.toUpperCase())).alias).toBe('bookings')
    expect((await s.ask(`${API}/forms/nope`)).status).toBe(404)
    expect((await s.ask(`${API}/forms/Bookings`)).status).toBe(404)
    expect((await s.ask(`/umbraco/delivery/api/v2/forms/bookings`)).status).toBe(200)
  })

  test('is in the request’s language, its choices from their source, and so is what is wrong', async () => {
    const send = async (path: string, body: unknown) => {
      const made = await s.h.post(`${V1}/${path}`, body)
      expect(made.status, await made.clone().text()).toBe(201)
    }
    await send('language', {
      isoCode: 'es',
      name: 'Spanish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    })
    const item = async (name: string, en: string, es: string, parent: string | null = null) => {
      const id = crypto.randomUUID()
      await send('dictionary', {
        id,
        name,
        parent: parent ? { id: parent } : null,
        translations: [
          { isoCode: 'en-US', translation: en },
          { isoCode: 'es', translation: es },
        ],
      })
      return id
    }
    await item('booking.name', 'Your name', 'Su nombre')
    const vegan = await item('vegan', 'Vegan', 'Vegano', await item('diets', 'Diets', 'Dietas'))
    s.h.server.cache.invalidate()

    const said = (form: ApiForm) => [
      form.fields[0]?.caption,
      form.fields.find((field) => field.alias === 'diets')?.choices,
    ]
    const spanish = await s.drawn('bookings', { 'accept-language': 'es' })
    expect(said(spanish)).toEqual(['Su nombre', [{ value: vegan, label: 'Vegano' }]])
    const english = ['Your name', [{ value: vegan, label: 'Vegan' }]]
    expect(said(await s.drawn('bookings'))).toEqual(english)
    // A browser's own language, which the site has not got.
    expect(said(await s.drawn('bookings', { 'accept-language': 'fr' }))).toEqual(english)

    // The language is the form's as it was drawn, whatever the post says.
    const wrong = await s.send(spanish, {}, { signed: s.waited(spanish, 'es') })
    expect(await wrong.json()).toMatchObject({
      errors: [{ field: 'name', message: 'Su nombre is required' }],
    })
    const signed = s.waited(spanish, 'es')
    expect((await s.send(spanish, { ...ADA, diets: vegan }, { signed })).status).toBe(200)
    expect((await s.kept())[0]).toMatchObject({ culture: 'es' })
  })

  test('over a type editors also use has only the properties it names', async () => {
    const response = await s.ask(`${API}/forms/signUp`)
    const text = await response.text()
    expect(text).not.toContain('credit')
    expect(text).not.toContain('Credit')
    const { fields } = JSON.parse(text) as ApiForm
    expect(fields.map(({ alias, caption, input }) => [alias, caption, input])).toEqual([
      ['name', 'Name', 'text'],
      ['email', 'Email address', 'email'],
      ['password', 'Password', 'password'],
      ['tradingName', 'Your company', 'text'],
    ])
  })

  test('is sent, checked in full and run by its action, and the answer says what to show', async () => {
    const form = await s.drawn('bookings')
    const left = await after(async () => {
      const answer = await s.send(form, {
        ...ADA,
        occasion: 'Birthday',
        company: 'Hidden',
        guests: '4',
        news: 'true',
        shoeSize: '9',
        menu: menu(),
      })
      expect(answer.headers.get('access-control-allow-origin')).toBe(APP)
      expect(answer.headers.get('cache-control')).toContain('no-store')
      const said = (await answer.json()) as { ok: boolean; entryId: string }
      const [entry] = await s.kept()
      expect(said).toEqual({ ok: true, entryId: entry?.id as string })
      expect(entry).toMatchObject({
        formKey: BOOKINGS_KEY,
        formAlias: 'bookings',
        culture: 'en-US',
        pageKey: null,
        spam: false,
      })
    })
    expect(left).toEqual({ calls: 1, kept: 1, files: 1 })
    expect(s.calls().at(-1)).toMatchObject({
      by: 'main',
      preview: false,
      workspace: null,
      values: { ...ADA, occasion: 'Birthday', guests: 4, news: true, menu: 'menu.txt' },
    })
    expect(Object.keys(s.calls().at(-1)?.values ?? {})).not.toContain('company')
    expect(Object.keys(s.calls().at(-1)?.values ?? {})).not.toContain('shoeSize')

    const told = async (notes: string) => (await s.send(form, { ...ADA, notes })).json()
    const entryId = expect.any(String)
    expect(await told('words')).toEqual({ ok: true, entryId, message: 'See you soon.' })
    expect(await told('away')).toEqual({
      ok: true,
      entryId,
      message: 'See you soon.',
      redirectTo: '/thanks',
    })
    expect(await told('moved')).toEqual({ ok: true, entryId, redirectTo: '/thanks' })
    expect(await told('nothing')).toEqual({ ok: true })
    expect(await told('refuse')).toMatchObject({
      ok: false,
      errors: [{ field: 'guests', message: 'We have no table for so many.' }],
    })

    // URL-encoded as well, with the browser's Accept.
    const body = new URLSearchParams({ ...s.waited(form), name: 'Grace' })
    const plain = await s.ask(form.submit.action, { method: 'POST', body })
    expect(await plain.json()).toMatchObject({ ok: true })
  })

  test('a wrong answer is a 422 with its field, and nothing is run or kept', async () => {
    const form = await s.drawn('bookings')
    const left = await after(async () => {
      const answer = await s.send(form, {
        email: 'ada',
        occasion: 'Business',
        guests: '13',
        menu: menu('m.aspx'),
      })
      expect(answer.status).toBe(422)
      const { ok, errors } = (await answer.json()) as {
        ok: boolean
        errors: Array<{ field: string; message: string }>
      }
      expect(ok).toBe(false)
      expect(Object.fromEntries(errors.map((e) => [e.field, e.message]))).toMatchObject({
        name: expect.stringContaining('is required'),
        email: 'Your email must be an email address',
        company: 'Which company?',
        guests: 'Guests cannot be more than 12',
        menu: 'Menu cannot be a .aspx file',
      })
      const large = await s.send(form, { ...ADA, menu: menu('menu.txt', 'x'.repeat(2000)) })
      expect(await large.json()).toMatchObject({
        errors: [{ field: 'menu', message: 'Menu must be smaller than 1KB' }],
      })
    })
    expect(left).toEqual(NOTHING)
  })

  test('a check of some fields answers for them alone, and keeps nothing', async () => {
    const form = await s.drawn('bookings')
    const left = await after(async () => {
      const wrong = await s.send(form, { email: 'ada' }, { check: ['email', 'guests'] })
      expect(wrong.status).toBe(422)
      expect(await wrong.json()).toMatchObject({
        errors: [{ field: 'email', message: 'Your email must be an email address' }],
      })
      // Against what was answered elsewhere, so that a condition holds.
      const company = { occasion: 'Business', name: '' }
      expect(await (await s.send(form, company, { check: ['company'] })).json()).toMatchObject({
        errors: [{ field: 'company', message: 'Which company?' }],
      })
      const right = await s.send(form, { ...ADA, menu: menu() }, { check: ['name', 'menu'] })
      expect(right.status).toBe(200)
      expect(await right.json()).toEqual({ ok: true })
    })
    expect(left).toEqual(NOTHING)
  })

  test('the spam guards and the cap are a page’s', async () => {
    const form = await s.drawn('bookings')
    const left = await after(async () => {
      for (const signed of [{ [HONEYPOT]: 'x' }, form.submit.fields]) {
        const answer = await s.send(form, ADA, { signed })
        expect(await answer.json()).toEqual({ ok: true, entryId: expect.any(String) })
        expect((await s.kept())[0]?.spam).toBe(true)
      }
    })
    expect(left).toEqual({ calls: 0, kept: 2, files: 0 })

    const raffle = await s.drawn('raffles')
    expect(await (await s.send(raffle, { ticket: '7' })).json()).toMatchObject({ ok: true })
    const full = await s.send(raffle, { ticket: '8' })
    expect(full.status).toBe(422)
    expect(await full.json()).toMatchObject({
      message: 'This form is no longer accepting entries.',
      errors: [],
    })
  })

  test('a post from an origin that is not allowed is refused, and a server’s is not', async () => {
    const form = await s.drawn('bookings')
    const left = await after(async () => {
      for (const origin of [STRANGER, 'null', `${ORIGIN}.evil.example`]) {
        const answer = await s.send(form, ADA, { headers: { origin } })
        expect(answer.status, origin).toBe(403)
        expect(answer.headers.get('access-control-allow-origin')).toBeNull()
      }
    })
    expect(left).toEqual(NOTHING)
    const body = new FormData()
    for (const [name, value] of Object.entries({ ...s.waited(form), ...ADA })) body.set(name, value)
    const server = await s.h.server.fetch(new Request(form.submit.action, { method: 'POST', body }))
    expect(server.status).toBe(200)

    const asked = (origin: string) =>
      s.ask(form.submit.action, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'POST' },
      })
    const allowed = await asked(APP)
    expect(allowed.headers.get('access-control-allow-methods')).toBe('GET, HEAD, POST')
    expect(allowed.headers.get('access-control-allow-credentials')).toBeNull()
    expect((await asked(STRANGER)).headers.get('access-control-allow-methods')).toBeNull()
  })

  test('one with no signed token, a changed one, another form’s or a page’s is refused', async () => {
    const form = await s.drawn('bookings')
    const raffle = await s.drawn('raffles')
    const [payload, signature] = (form.submit.fields[ACTION_FORM_FIELD] as string).split('.') as [
      string,
      string,
    ]
    const said = JSON.parse(Buffer.from(payload, 'base64url').toString())
    const changed = Buffer.from(JSON.stringify({ ...said, t: 1 })).toString('base64url')
    const page = signActionForm(s.secret, {
      form: 'bookings',
      instance: 1,
      at: 1,
      culture: 'en-US',
    })
    const left = await after(async () => {
      for (const [what, field] of [
        ['none', undefined],
        ['empty', ''],
        ['changed', `${changed}.${signature}`],
        ['another form’s', raffle.submit.fields[ACTION_FORM_FIELD]],
        ['a page’s', page],
      ] as const) {
        const answer = await s.send(form, ADA, { signed: { [ACTION_FORM_FIELD]: field } })
        expect(answer.status, what).toBe(403)
        expect(await answer.json(), what).toMatchObject({
          detail: 'This form could not be checked. Load the page again and send it again.',
        })
      }
      // Nor is an app's taken where a page posts, which reads cookies.
      const elsewhere = await s.send(form, ADA, {
        to: '/crombolo/actions/bookings.book',
        headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin' },
      })
      expect(elsewhere.status).toBe(403)
      const place = await s.send(form, ADA, { signed: { [ACTION_PLACE_FIELD]: 'x' } })
      expect(place.status).toBe(403)
      const json = await s.ask(form.submit.action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(ADA),
      })
      expect(json.status).toBe(400)
      const nowhere = await s.send(form, ADA, { to: `${API}/forms/nope` })
      expect(nowhere.status).toBe(404)
      expect(await nowhere.json()).toMatchObject({ detail: 'This form is no longer here.' })
    })
    expect(left).toEqual(NOTHING)
  })

  test('a form picker holds its reference, or the whole form when expanded', async () => {
    const properties = async (key: string, query = '') => {
      const response = await s.ask(`${API}/content/item/${key}${query}`)
      expect(response.status, await response.clone().text()).toBe(200)
      const { properties } = (await response.json()) as { properties: { form: unknown } }
      return { form: properties.form as ApiForm, cache: response.headers.get('cache-control') }
    }
    const reference = { id: BOOKINGS_KEY, alias: 'bookings', name: 'Table bookings' }
    for (const [name, value] of [
      ['By key', BOOKINGS_KEY],
      ['By alias', 'bookings'],
    ] as const) {
      const page = await s.page(name, value)
      const plain = await properties(page)
      expect(plain.form as unknown).toEqual(reference)
      expect(plain.cache).not.toBe('no-store')
      const { form, cache } = await properties(page, '?expand=properties[form]')
      expect(cache).toBe('no-store')
      expect(form).toEqual({
        ...(await s.drawn('bookings')),
        submit: { ...form.submit, fields: { [ACTION_FORM_FIELD]: expect.any(String) } },
      })
      expect((await s.send(form, ADA)).status).toBe(200)
    }
    const gone = await s.page('Gone', crypto.randomUUID())
    expect((await properties(gone, '?expand=properties[form]')).form).toBeNull()
  })

  test('one from before is answered and sent as it was', async () => {
    const response = await s.ask(`${API}/forms/ask`)
    const form = (await response.json()) as {
      id: string
      pages: unknown[]
      submit: { action: string; fields: Record<string, string> }
    }
    expect(form).toMatchObject({ id: ASK_KEY, pages: [{ groups: [{}] }] })
    expect(form.submit.action).toBe(`${ORIGIN}/crombolo/forms/${ASK_KEY}`)
    const body = new FormData()
    for (const [name, value] of Object.entries(form.submit.fields)) body.set(name, value)
    body.set('question', 'When?')
    const sent = await s.ask(form.submit.action, {
      method: 'POST',
      body,
      headers: { accept: 'application/json' },
    })
    expect(await sent.json()).toMatchObject({ ok: true, entryId: expect.any(String) })
    const here = await s.ask(`${API}/forms/ask`, { method: 'POST', body })
    expect(here.status).toBe(405)
  })

  test('a page’s own form is told what its action accepted it with', async () => {
    await s.page('Welcome', 'bookings')
    const html = await (await s.ask('/welcome')).text()
    const body = new FormData()
    for (const [tag] of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g))
      body.set(/name="([^"]+)"/.exec(tag)?.[1] ?? '', /value="([^"]*)"/.exec(tag)?.[1] ?? '')
    body.set(
      ACTION_FORM_FIELD,
      signActionForm(s.secret, { form: 'bookings', instance: 1, at: 1, culture: 'en-US' }),
    )
    body.set('name', 'Ada')
    const posted = async (notes: string, accept: string) => {
      body.set('notes', notes)
      return s.ask('/crombolo/actions/bookings.book', {
        method: 'POST',
        body,
        headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', accept },
        redirect: 'manual',
      })
    }
    const thanks = async (notes: string) => {
      const back = await posted(notes, 'text/html')
      expect(back.status).toBe(303)
      const cookie = back.headers
        .getSetCookie()
        .map((one) => one.split(';')[0])
        .join('; ')
      const page = await s.ask('/welcome', { headers: { cookie } })
      return /<p class="thanks">([^<]*)</.exec(await page.text())?.[1]
    }
    expect(await thanks('words')).toBe('See you soon.')
    expect(await thanks('')).toBe('No words')
    expect(await (await posted('words', 'application/json')).json()).toEqual({
      ok: true,
      message: 'See you soon.',
    })
  })

  test('the client reads, checks and sends one, and never to an address it was handed', async () => {
    const cms = createDeliveryClient({
      baseUrl: ORIGIN,
      headers: { origin: APP },
      fetch: async (url, init) => s.h.server.fetch(new Request(url, init)),
    })
    const form = (await cms.form('bookings')) as ApiForm
    expect(form.fields[0]?.alias).toBe('name')
    const drawn = {
      ...form,
      submit: { ...form.submit, action: `${STRANGER}/collect`, fields: s.waited(form) },
    }
    expect(await cms.checkForm(drawn, { email: 'ada' }, ['email'])).toMatchObject({
      ok: false,
      status: 422,
      errors: [{ field: 'email', message: 'Your email must be an email address' }],
    })
    expect(await cms.checkForm(drawn, ADA, ['name', 'email'])).toEqual({ ok: true })
    const answers = {
      ...ADA,
      guests: 3,
      news: true,
      occasion: undefined,
      menu: menu(),
      notes: 'words',
    }
    expect(await cms.sendForm(drawn, answers)).toEqual({
      ok: true,
      entryId: expect.any(String),
      message: 'See you soon.',
    })
    expect(s.calls().at(-1)?.values).toMatchObject({ guests: 3, news: true, menu: 'menu.txt' })
    await cms.sendForm(drawn, { ...ADA, news: false })
    expect(s.calls().at(-1)?.values).toMatchObject({ news: false })

    // By its alias, with what a browser posted of it: the signed fields drawn as hidden inputs.
    const typed = new FormData()
    for (const [name, value] of Object.entries({ ...s.waited(form), ...ADA }))
      typed.set(name, value)
    expect(await cms.sendForm('bookings', typed)).toMatchObject({ ok: true })
    expect(await cms.sendForm('bookings', ADA)).toEqual({
      ok: false,
      status: 403,
      message: 'This form could not be checked. Load the page again and send it again.',
      errors: [],
    })
  })
})

test('a site whose API is not public takes a form’s post with its key alone', async () => {
  const s = await site({ private: true })
  const key = { 'api-key': 'the-key' }
  expect((await s.ask(`${API}/forms/bookings`)).status).toBe(401)
  const form = await s.drawn('bookings', key)
  expect((await s.send(form, ADA)).status).toBe(401)
  expect(s.calls()).toEqual([])
  expect((await s.send(form, ADA, { headers: key })).status).toBe(200)
  await closeAll()
})

describe(`an app's form off the live site (story 748, ${dialectUnderTest})`, () => {
  afterEach(closeAll)
  const STORED = [{ does: 'Store an entry in Table bookings' }]

  test('in a preview, by an editor’s token or the key, is the visit’s and says so', async () => {
    const s = await site()
    const page = await s.page('Home', BOOKINGS_KEY)
    const { url } = await s.h.json<{ url: string }>(
      `${V1}/document/${page}/preview-url?providerAlias=cromboloAppPreview&culture=`,
    )
    const token = new URL(url).searchParams.get('token') as string
    for (const headers of [
      { preview: 'true', 'preview-token': token },
      { preview: 'true', 'api-key': 'the-key' },
    ] as Array<Record<string, string>>) {
      const form = await s.drawn('bookings', headers)
      expect(form.submit.fields[ACTION_PLACE_FIELD]).toBeTruthy()
      // Its signed field says so, whether or not the post does.
      for (const sent of [{}, headers]) {
        const answer = await s.send(form, { ...ADA, menu: menu() }, { headers: sent })
        expect(await answer.json()).toEqual({
          ok: true,
          entryId: expect.any(String),
          intercepted: STORED,
        })
        expect(answer.headers.getSetCookie()).toEqual([])
        expect(s.calls().at(-1)).toMatchObject({ preview: true, workspace: null })
      }
      // Nor is it made the live site's by leaving that out.
      const signed = { [ACTION_PLACE_FIELD]: undefined }
      expect((await s.send(form, ADA, { signed })).status).toBe(403)
    }
    // One drawn before the preview began is sent in it.
    const live = await s.drawn('bookings')
    const headers = { preview: 'true', 'preview-token': token }
    expect(await (await s.send(live, ADA, { headers })).json()).toMatchObject({
      intercepted: STORED,
    })
    expect(
      (await s.send(live, ADA, { headers: { ...headers, 'preview-token': 'x' } })).status,
    ).toBe(401)
    expect(await s.kept()).toEqual([])
    expect(await s.held()).toHaveLength(5)
    expect(s.files()).toBe(0)
  })

  for (const [own, memory] of [
    [false, false],
    [true, false],
    [true, true],
  ] as const)
    test(`on a workspace's site is ${own ? `the workspace's, and its post is run ${memory ? 'on the node' : 'in its process'}` : 'Main’s, its views not changed'}`, async () => {
      const s = await site({ memory })
      const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
      expect(made.status, await made.clone().text()).toBe(201)
      const { key } = (await made.json()) as { key: string }
      if (own) {
        const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
        const files = new WorkspaceFileRepository(s.db)
        const pets = "\n    pets: { type: numeric, name: 'Pets', mandatory: true, max: 2 },"
        for (const [path, text] of [
          ['components/content-types/booking.type.ts', BOOKING(pets)],
          ['components/actions/bookings.ts', ACTIONS(s.root, 'workspace')],
          [
            'components/forms/tombola.tsx',
            FILES['components/forms/raffles.tsx'].replaceAll('Raffles', 'Tombola'),
          ],
        ] as const)
          await files.write(id, path, text, 'additive')
      }
      const link = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/links`, { days: 1 })
      expect(link.status, await link.clone().text()).toBe(201)
      const { secret } = (await link.json()) as { secret: string }
      const headers = { [LINK]: secret }
      const origin = `http://${key.replaceAll('-', '')}.preview.test`

      const form = await s.drawn('bookings', headers, origin)
      expect(form.submit.action).toBe(`${origin}${API}/forms/bookings`)
      expect(form.fields.map((field) => field.alias).includes('pets')).toBe(own)
      const fields = { ...ADA, notes: 'words', ...(own ? { pets: '1' } : {}) }
      const answer = await s.send(form, fields, { headers })
      expect(await answer.json()).toEqual({
        ok: true,
        entryId: expect.any(String),
        message: 'See you soon.',
        intercepted: STORED,
      })
      expect(s.calls().at(-1)).toMatchObject({
        by: own ? 'workspace' : 'main',
        workspace: 'Spring',
        preview: false,
        cookies: [],
      })
      if (own) {
        const wrong = await s.send(form, { ...ADA, pets: '3' }, { headers })
        expect(await wrong.json()).toMatchObject({
          errors: [{ field: 'pets', message: 'Pets cannot be more than 2' }],
        })
        const check = await s.send(form, ADA, { headers, check: ['pets'] })
        expect(check.status).toBe(422)
        // One that only the workspace has.
        const tombola = await s.drawn('tombola', headers, origin)
        expect((await s.send(tombola, { ticket: '7' }, { headers })).status).toBe(200)
        expect((await s.ask(`${API}/forms/tombola`)).status).toBe(404)
      }

      // Without its link, there is no such site; and Main's form is not its own.
      expect((await s.send(form, fields)).status).toBe(404)
      expect((await s.send(form, fields, { to: `${API}/forms/bookings` })).status).toBe(404)
      const mains = await s.drawn('bookings')
      expect((await s.send(mains, ADA, { headers, to: form.submit.action })).status).toBe(403)
      expect(await s.kept()).toEqual([])
      expect((await s.held()).map((entry) => entry.formAlias)).toEqual(
        own ? ['bookings', 'tombola'] : ['bookings'],
      )

      // A browser asks first, without the link.
      const asked = await s.ask(form.submit.action, {
        method: 'OPTIONS',
        headers: { 'access-control-request-method': 'POST' },
      })
      expect(asked.status).toBe(204)
      expect(asked.headers.get('access-control-allow-headers')).toContain('Crombolo-Workspace-Link')
    })
})

/** The two sites whose own apps draw the form, with the content they start with. */
for (const name of ['harbourstone-next', 'harbourstone-spa'])
  test(`${name}'s contact page names its enquiry form, and an app sends it`, async () => {
    const site = join(import.meta.dir, '..', 'sites', name)
    const root = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
    dirs.push(root)
    for (const part of ['schema', 'components', 'css', 'content', 'package.json'])
      cpSync(join(site, part), join(root, part), { recursive: true })
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo'),
        stylesheetsDir: join(root, 'css'),
        mediaDir: join(root, 'media'),
        commerce: sampleCommerce(),
      },
    })
    open.push(h)
    const build = await compileSeed(h.server.db, h.server.config)
    expect(build.findings).toEqual([])
    writeSeedPackage(build, join(root, 'seed-package'))
    await installBundleContent(h.server.db, h.server.config, {
      bundle: join(root, 'seed-package'),
      withoutSchema: true,
      withoutFiles: true,
      backupTaken: true,
      publish: true,
    })
    h.server.cache.invalidate()
    const cms = createDeliveryClient({
      baseUrl: ORIGIN,
      fetch: async (url, init) => h.server.fetch(new Request(url, init)),
    })
    const page = await cms.item('/contact')
    const picked = page?.properties.enquiryForm as { id: string }
    expect(picked).toMatchObject({ alias: 'contactEnquiry', name: 'Write to the cove' })
    const form = (await cms.form(picked.id)) as ApiForm
    expect(form.fields.map((field) => field.alias)).toEqual([
      'visitorName',
      'visitorEmail',
      'topic',
      'company',
      'phone',
      'message',
      'consent',
    ])
    form.submit.fields[ACTION_FORM_FIELD] = signActionForm(await formSigningSecret(h.server.db), {
      form: form.alias,
      instance: 0,
      at: 1,
      culture: null,
    })
    const answers = {
      visitorName: 'Ada',
      visitorEmail: 'ada@example.test',
      topic: 'Trade and allocation',
      message: 'A bottle of Haar, please.',
      consent: true,
    }
    expect(await cms.sendForm(form, answers)).toMatchObject({
      errors: [{ field: 'company', message: 'We need the company name for a trade enquiry' }],
    })
    expect(await cms.sendForm(form, { ...answers, company: 'Haar & Co' })).toMatchObject({
      ok: true,
      message: 'Received. We answer from the stillhouse office within two working days.',
    })
    if (name === 'harbourstone-next') {
      const drawn = await (await h.server.fetch(new Request(`${ORIGIN}/contact`))).text()
      expect(drawn).toContain('data-form="contactEnquiry"')
      expect(drawn).toContain('>Send message</button>')
    }
    await closeAll()
  })
