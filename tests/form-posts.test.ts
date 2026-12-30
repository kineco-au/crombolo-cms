/**
 * Story 742: a form's post is an action's post. An action made by `formAction` runs only for a
 * post of a form that names it, checked and judged first, and is given what the form asks for and
 * nothing else that was posted. Its entry is kept once it is accepted, and a password never is.
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTION_STEP_FIELD,
  KEEP_ENTRIES_ACTION,
} from '@crombolo/common'
import {
  ContentTypeRepository,
  FormEntryRepository,
  MemberRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { InterceptRule } from '@crombolo/render'
import { checkComponents, formSigningSecret, signActionForm } from '@crombolo/server'
import { entriesOfPost } from '../packages/server/src/form-posts.ts'
import type { FormEntries, HeldEntry } from '../packages/server/src/site-entries.ts'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const HONEYPOT = '_crombolo_hp'
const ENQUIRIES_KEY = '9c4a7d1e-0742-4b2a-9f31-6d8e2c5a7b40'
const PASSWORD = 'hunter-2-hunter-2'

const ENQUIRY = (more = '') => `import {
  dropdown, email, formType, numeric, textarea, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'

export const enquiry = formType({
  name: 'Enquiry',
  properties: {${more}
    name: { type: textstring, name: 'Your name', mandatory: true, maxlength: 20 },
    email: { type: email, name: 'Your email' },
    topic: { type: dropdown, name: 'Topic', choices: ['Sales', 'Support'] },
    order: {
      type: textstring, name: 'Order number', mandatory: true, regex: '^\\\\d+$',
      regexMessage: 'Digits only',
      showWhen: { field: 'topic', equals: 'Support' },
    },
    guests: { type: numeric, name: 'Guests', max: 12 },
    news: { type: trueFalse, name: 'News' },
    notes: { type: textarea, name: 'Notes', sensitive: true },
    menu: { type: upload, name: 'Menu', accept: ['.txt', '.aspx'], maxSizeKb: 1 },
  },
})
`
const simple = (alias: string, name: string, says = '') =>
  `import { formType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = formType({
  name: '${name}',${says}
  properties: { ticket: { type: textstring, name: 'Ticket', mandatory: true } },
})
`
const tag = (name: string) => name.replace(/(?:^|\W)(\w)/g, (_, one: string) => one.toUpperCase())
const FORM = (name: string, type: string, action?: string, more = '') =>
  `import { defineForm } from '@crombolo/crombolo'
${action ? `import { ${action} } from '../actions/enquiries.ts'\n` : ''}import { ${type} } from '../content-types/${type}.type.ts'

export const ${tag(name)} = defineForm({ name: '${name}', type: ${type}${action ? `, action: ${action}` : ''}${more} })
`
const FORMS = ['enquiries', 'wrapped', 'ordinary', 'callbacks', 'raffles', 'sharedOne', 'sharedTwo']
const VIEW = `import { site } from '@crombolo/crombolo/server'
${FORMS.map((alias) => `import { ${tag(alias)} } from '../forms/${alias}.tsx'`).join('\n')}
import { SignUp } from '../forms/signUp.tsx'

const forms = { ${FORMS.map(tag).join(', ')}, SignUp }
export default () => <main>{Object.values(forms).map((Drawn) => <Drawn />)}</main>
`

/** The actions, which write each call down; \`by\` says whose copy ran. */
const ACTIONS = (root: string, by: string) => `import { appendFileSync } from 'node:fs'
import { formAction, interceptable, ok } from '@crombolo/crombolo/server'
import { trader } from '../../schema/member-types/trader.type.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

const called = (what) => appendFileSync(${JSON.stringify(join(root, 'calls.jsonl'))}, JSON.stringify({ by: '${by}', ...what }) + '\\n')
const given = (entry, context) => ({
  form: entry.form,
  values: entry.values,
  files: Object.entries(entry.files).map(([field, files]) => [field, files.map((file) => file.name)]),
  keys: Object.keys(entry),
  text: JSON.stringify({ ...entry }),
  context: Object.keys(context),
})

export const send = formAction(enquiry, async (entry, context) => {
  called(given(entry, context))
  switch (entry.values.notes) {
    case 'refuse':
      return entry.refuse({ name: 'Not you.' })
    case 'list':
      return entry.refuse([{ field: 'email', message: 'Not there.' }])
    case 'words':
      return entry.refuse('Not today.')
    case 'late':
      await entry.accept()
      return entry.refuse('Not after all.')
    case 'throw':
      await entry.accept()
      throw new Error('The CRM is down.')
    case 'unsafe':
      return entry.accept({ redirectTo: 'javascript:alert(1)' })
    case 'nothing':
      return ok({ kept: 'nothing' })
    case 'twice':
      await entry.accept()
      return entry.accept()
    case 'away':
      return entry.accept({ redirectTo: '/contact' })
  }
  return entry.accept()
})
export const wrapped = interceptable(formAction(enquiry, async (entry, context) => {
  called(given(entry, context))
  return entry.accept()
}))
export const forReal = interceptable(formAction(async (entry) => entry.accept()), { interceptIn: () => false })
export const shared = formAction((entry, context) => {
  called(given(entry, context))
  return entry.accept()
})
export const signUp = interceptable(formAction(trader, async (entry, { site }) => {
  called({ form: entry.form, values: entry.values, keys: Object.keys(entry), text: JSON.stringify({ ...entry }), right: entry.password?.length === ${PASSWORD.length} })
  const { name, email, tradingName } = entry.values
  const made = await site().members.register({
    type: 'trader', name, email, password: entry.password, properties: { tradingName },
  })
  return made.isOk() ? entry.accept() : made
}))
export async function ordinary(form) {
  called({ posted: [...form].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]) })
  return ok({ told: 'the page' })
}
/** Calls a form's action itself. */
export const around = async (form, context) => send(form, context)
`

const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/trader.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  name: 'Trader',
  properties: {
    tradingName: { type: textstring, name: 'Trading name', mandatory: true, memberCanView: true, memberCanEdit: true },
    credit: { type: textstring, name: 'Credit', memberCanEdit: true },
  },
})
`,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`,
  'components/content-types/contentPage.tsx': VIEW,
  'components/content-types/enquiry.type.ts': ENQUIRY(),
  'components/content-types/callback.type.ts': simple(
    'callback',
    'Callback',
    '\n  minimumSubmitSeconds: 60,',
  ),
  'components/content-types/raffle.type.ts': simple('raffle', 'Raffle', '\n  maxEntries: 1,'),
  'components/forms/enquiries.tsx': FORM(
    'Enquiries',
    'enquiry',
    'send',
    `, key: '${ENQUIRIES_KEY}'`,
  ),
  'components/forms/wrapped.tsx': FORM('Wrapped', 'enquiry', 'wrapped'),
  'components/forms/ordinary.tsx': FORM('Ordinary', 'enquiry', 'ordinary'),
  'components/forms/callbacks.tsx': FORM('Callbacks', 'callback'),
  'components/forms/raffles.tsx': FORM('Raffles', 'raffle'),
  'components/forms/sharedOne.tsx': FORM('Shared one', 'enquiry', 'shared'),
  'components/forms/sharedTwo.tsx': FORM('Shared two', 'callback', 'shared').replace(
    /callback/g,
    'ticketed',
  ),
  'components/content-types/ticketed.type.ts': simple('ticketed', 'Ticketed'),
  'components/forms/signUp.tsx': `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'
import { signUp } from '../actions/enquiries.ts'

export const SignUp = defineForm({
  name: 'Trade sign-up',
  type: trader,
  fields: ['name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }],
  action: signUp,
})
`,
}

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

async function site(
  options: { rule?: InterceptRule; files?: Record<string, string>; memory?: boolean } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-posts-'))
  dirs.push(root)
  writeFiles(root, {
    ...FILES,
    'components/actions/enquiries.ts': ACTIONS(root, 'main'),
    ...options.files,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      mediaDir: join(root, 'media'),
      // One in memory is drawn, and its actions run, by the node: no process can open it.
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      ...(options.rule ? { interceptIn: options.rule } : {}),
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const { db } = h.server
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string, parent: string | null) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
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
  const contact = await page('Contact', await page('Home', null))
  const entries = new FormEntryRepository(db)
  const kept = async () => (await entries.list({ includeSpam: true })).items
  const held = async () =>
    (
      await db.query<{ data: string }>(
        "SELECT data FROM scratch_record WHERE kind = 'entry' ORDER BY id",
      )
    ).map(({ data }) => JSON.parse(data) as HeldEntry)
  const heldFiles = async () =>
    (await db.query("SELECT data FROM scratch_record WHERE kind = 'file'")).length
  const under = (dir: string) =>
    existsSync(join(root, dir))
      ? readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((f) =>
          f.isFile(),
        )
      : []
  const files = () => under('media').length
  const logged = () =>
    under('logs')
      .map((file) => readFileSync(join(file.parentPath, file.name), 'utf8'))
      .join('\n')
  const calls = (): Call[] =>
    existsSync(join(root, 'calls.jsonl'))
      ? readFileSync(join(root, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : []
  const secret = await formSigningSecret(db)
  return { h, db, root, contact, kept, held, heldFiles, files, logged, calls, secret }
}
type Site = Awaited<ReturnType<typeof site>>
interface Call {
  by: string
  form?: string
  values?: Record<string, unknown>
  files?: unknown
  keys?: string[]
  text?: string
  right?: boolean
  posted?: Array<[string, string]>
}

type Fields = Record<string, string | File | Array<string | File>>
interface Sending {
  /** The action it is posted to, when not the form's own. */
  to?: string
  /** What Crombolo's fields are changed to; undefined takes one out. */
  hidden?: Record<string, string | undefined>
  json?: boolean
  headers?: Record<string, string>
  step?: string[]
}

/** A browser of its own: the cookies it was given, sent to whatever it asks. */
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
  const text = async (url: string) => (await (await fetch(url)).text()).replaceAll('<!-- -->', '')
  /** One of the page's forms, as it is drawn. */
  const form = async (alias: string, page = '/contact') => {
    let drawn: string | undefined
    let html = ''
    // A page returned to says its thanks once, in the form's place.
    for (let look = 0; look < 2 && !drawn; look++) {
      html = await text(page)
      drawn = html.split('<form ').find((part) => part.includes(`data-form="${alias}"`))
    }
    expect(drawn, `${alias} in ${html.slice(-500)}\n${s.logged().slice(-3000)}`).toBeDefined()
    return (drawn as string).split('</form>')[0] as string
  }
  /** Sends one of the page's forms, with what a visitor typed and whatever else is posted. */
  const send = async (alias: string, fields: Fields = {}, how: Sending = {}) => {
    const drawn = await form(alias)
    const hidden = Object.fromEntries(
      [...drawn.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(([tag]) => [
        /name="([^"]+)"/.exec(tag)?.[1] ?? '',
        /value="([^"]*)"/.exec(tag)?.[1] ?? '',
      ]),
    )
    const body = new FormData()
    for (const [name, value] of Object.entries({ ...hidden, [HONEYPOT]: '', ...how.hidden }))
      if (value !== undefined) body.append(name, value)
    for (const [name, value] of Object.entries(fields))
      for (const one of [value].flat()) body.append(name, one)
    for (const name of how.step ?? []) body.append(ACTION_STEP_FIELD, name)
    const action = how.to ?? /action="([^"]+)"/.exec(drawn)?.[1]?.split('/').pop()
    return fetch(`/crombolo/actions/${action}`, {
      method: 'POST',
      body,
      headers: {
        'sec-fetch-site': 'same-origin',
        ...(how.json === false ? {} : { accept: 'application/json' }),
        ...how.headers,
      },
    })
  }
  return { fetch, text, form, send, jar }
}
type Browser = ReturnType<typeof browser>

const ADA = { name: 'Ada', email: 'ada@example.test' }
const menu = (name = 'menu.txt', text = 'soup') => new File([text], name, { type: 'text/plain' })
const valuesOf = (entry: { values: Array<{ fieldAlias: string; values: string[] }> } | undefined) =>
  Object.fromEntries((entry?.values ?? []).map((v) => [v.fieldAlias, v.values]))

describe(`a form's post on the live site (story 742, ${dialectUnderTest})`, () => {
  let s: Site
  let b: Browser
  beforeAll(async () => {
    s = await site()
    b = browser(s)
  }, 120_000)
  afterAll(closeAll)
  afterEach(async () => {
    const entries = new FormEntryRepository(s.db)
    for (const entry of await s.kept()) await entries.remove(entry.id)
  })
  /** What a post left behind: calls of an action, entries and files. */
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

  test('its action is handed the entry checked and typed, and it is kept under the form', async () => {
    const made = await s.h.post(`${V1}/language`, {
      isoCode: 'es',
      name: 'Spanish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const answer = await b.send(
      'enquiries',
      { ...ADA, topic: 'Support', order: '42', guests: '4', news: 'true', menu: menu() },
      // The page's language is the entry's, whatever the visitor's browser says.
      { headers: { 'accept-language': 'es' } },
    )
    expect(answer.status, await answer.clone().text()).toBe(200)
    expect(await answer.json()).toEqual({ ok: true })
    expect(s.calls().at(-1)).toMatchObject({
      by: 'main',
      form: 'enquiries',
      values: { ...ADA, topic: 'Support', order: '42', guests: 4, news: true, menu: 'menu.txt' },
      files: [['menu', ['menu.txt']]],
    })
    const [entry] = await s.kept()
    expect(entry).toMatchObject({
      formKey: ENQUIRIES_KEY,
      formAlias: 'enquiries',
      state: 'submitted',
      spam: false,
      culture: 'en-US',
      pageKey: s.contact,
    })
    expect(valuesOf(entry).menu?.[0]).toMatch(/^\/media\/[^/]+\/menu\.txt$/)
    expect(s.files()).toBe(1)
    // An entry's file is for whoever may read it, and never a visitor's to fetch.
    expect((await b.fetch(valuesOf(entry).menu?.[0] as string)).status).toBe(404)
  })

  test('the page it returns to says it was sent, once, and a reload sends nothing', async () => {
    const posted = await b.send('enquiries', ADA, { json: false })
    expect(posted.status).toBe(303)
    expect(posted.headers.get('location')).toBe('/contact')
    const calls = s.calls().length
    expect(await b.text('/contact')).toContain('role="status"><p>Thank you</p>')
    expect(await b.text('/contact')).not.toContain('role="status"')
    expect(s.calls().length).toBe(calls)
    expect(await s.kept()).toHaveLength(1)
    // Two posts are two, as they are for any action.
    expect(
      await after(() => Promise.all([b.send('enquiries', ADA), b.send('enquiries', ADA)])),
    ).toEqual({ calls: 2, kept: 2, files: 0 })
  })

  for (const [what, fields, field, message] of [
    ['a mandatory answer', { name: ' ' }, 'name', 'Your name is required'],
    ['a length', { name: 'x'.repeat(21) }, 'name', 'Your name cannot be longer than 20 characters'],
    ['an address', { ...ADA, email: 'ada' }, 'email', 'Your email must be an email address'],
    ['a choice', { ...ADA, topic: 'Wine' }, 'topic', 'Topic is not one of the choices'],
    ['a condition', { ...ADA, topic: 'Support' }, 'order', 'Order number is required'],
    ['a pattern', { ...ADA, topic: 'Support', order: 'x' }, 'order', 'Digits only'],
    ['a limit', { ...ADA, guests: '13' }, 'guests', 'Guests cannot be more than 12'],
    ['a number', { ...ADA, guests: 'many' }, 'guests', 'Guests must be a number'],
    ['a kind of file', { ...ADA, menu: menu('menu.pdf') }, 'menu', 'Menu must be .txt or .aspx'],
    ['the site’s files', { ...ADA, menu: menu('m.aspx') }, 'menu', 'Menu cannot be a .aspx file'],
    [
      'a size',
      { ...ADA, menu: menu('menu.txt', 'x'.repeat(2000)) },
      'menu',
      'Menu must be smaller than 1KB',
    ],
  ] as Array<[string, Fields, string, string]>)
    test(`${what} is checked before its action runs, and refused at its field`, async () => {
      const left = await after(async () => {
        const answer = await b.send('enquiries', fields)
        expect(answer.status).toBe(422)
        expect(await answer.json()).toMatchObject({ ok: false, errors: [{ field, message }] })
        await b.send('enquiries', { ...fields, notes: 'By the window' }, { json: false })
        const shown = await b.form('enquiries')
        expect(shown).toContain(message)
        expect(shown).toContain('By the window')
      })
      expect(left).toEqual(NOTHING)
    })

  test('an answer that is hidden, or is no field of the form, never reaches its action', async () => {
    await b.send('enquiries', {
      ...ADA,
      topic: 'Sales',
      order: '42',
      shoeSize: '9',
      constructor: 'x',
    })
    const call = s.calls().at(-1)
    expect(Object.keys(call?.values ?? {}).sort()).toEqual(['email', 'name', 'news', 'topic'])
    expect(JSON.stringify(call)).not.toContain('shoeSize')
    expect(Object.keys(valuesOf((await s.kept())[0]))).not.toContain('shoeSize')
    expect(Object.keys(valuesOf((await s.kept())[0]))).not.toContain('order')
  })

  test('an action refuses against fields or the whole form, and nothing is kept', async () => {
    for (const [notes, says] of [
      ['refuse', { errors: [{ field: 'name', message: 'Not you.' }] }],
      ['list', { errors: [{ field: 'email', message: 'Not there.' }] }],
      ['words', { errors: [], message: 'Not today.' }],
    ] as const) {
      const left = await after(async () => {
        const answer = await b.send('enquiries', { ...ADA, notes, menu: menu() })
        expect(answer.status).toBe(422)
        expect(await answer.json()).toMatchObject({ ok: false, ...says })
      })
      expect(left).toEqual({ calls: 1, kept: 0, files: 0 })
    }
    await b.send('enquiries', { ...ADA, notes: 'words' }, { json: false })
    const shown = await b.form('enquiries')
    expect(shown).toContain('<li>Not today.</li>')
    expect(shown).toContain('value="ada@example.test"')
  })

  test('one accepted and then refused, thrown or sent nowhere safe is taken back, its file too', async () => {
    expectServerError('The CRM is down.')
    expectServerError("Refused to redirect to 'javascript:")
    for (const [notes, status] of [
      ['late', 422],
      ['throw', 500],
      ['unsafe', 500],
    ] as const) {
      const left = await after(async () => {
        const answer = await b.send('enquiries', { ...ADA, notes, menu: menu() })
        expect(answer.status, notes).toBe(status)
      })
      expect(left, notes).toEqual({ calls: 1, kept: 0, files: 0 })
    }
  })

  test('accepting twice keeps one, and redirectTo sends the visitor on', async () => {
    expect(await after(() => b.send('enquiries', { ...ADA, notes: 'twice' }))).toMatchObject({
      kept: 1,
    })
    const away = await b.send('enquiries', { ...ADA, notes: 'away' }, { json: false })
    expect(away.status).toBe(303)
    expect(away.headers.get('location')).toBe('/contact')
    const asked = await b.send('enquiries', { ...ADA, notes: 'away' })
    expect(await asked.json()).toEqual({ ok: true, redirect: '/contact' })
  })

  test('a sensitive answer is kept with its mark, spam or not (story 744)', async () => {
    await b.send('enquiries', { ...ADA, notes: 'Allergic to nuts' })
    await b.send('enquiries', { ...ADA, notes: 'Buy now' }, { hidden: { [HONEYPOT]: 'x' } })
    const kept = await s.kept()
    expect(kept).toHaveLength(2)
    for (const entry of kept)
      expect(entry.values.filter((one) => one.sensitive).map((one) => one.fieldAlias)).toEqual([
        'notes',
      ])
  })
  test('a form that names no action keeps its entries, and one action serves two types', async () => {
    const raffle = await b.send('raffles', { ticket: '7' }, { json: false })
    expect(raffle.status).toBe(303)
    expect((await s.kept()).at(0)).toMatchObject({ formKey: 'raffles', formAlias: 'raffles' })

    expect((await b.send('sharedOne', ADA)).status).toBe(200)
    expect(s.calls().at(-1)).toMatchObject({ form: 'sharedOne', values: ADA })
    expect((await b.send('sharedTwo', { ticket: '8', name: 'Ada' })).status).toBe(200)
    expect(s.calls().at(-1)).toMatchObject({ form: 'sharedTwo', values: { ticket: '8' } })
    expect(await (await b.send('sharedTwo', ADA)).json()).toMatchObject({
      errors: [{ field: 'ticket', message: 'Ticket is required' }],
    })
    expect(new Set((await s.kept()).map((entry) => entry.formAlias))).toEqual(
      new Set(['raffles', 'sharedOne', 'sharedTwo']),
    )
  })

  test('a form at its most entries is refused before its action’s code', async () => {
    expect((await b.send('raffles', { ticket: '7' })).status).toBe(200)
    for (const hidden of [{}, { [HONEYPOT]: 'x' }]) {
      const full = await b.send('raffles', { ticket: '8' }, { hidden })
      expect(await full.json()).toMatchObject({
        status: 422,
        message: 'This form is no longer accepting entries.',
      })
    }
    expect(await s.kept()).toHaveLength(1)
    await b.send('raffles', { ticket: '8' }, { json: false })
    expect(await b.form('raffles')).toContain('This form is no longer accepting entries.')
  })

  test('an ordinary action is given what the form asks, checked, and nothing else', async () => {
    const refused = await after(() => b.send('ordinary', { ...ADA, name: '' }))
    expect(refused).toEqual(NOTHING)
    const left = await after(async () => {
      const answer = await b.send('ordinary', {
        ...ADA,
        name: ['Ada', 'Grace'],
        topic: 'Sales',
        order: '42',
        notes: '',
        menu: menu(),
        isApproved: 'true',
      })
      expect(await answer.json()).toEqual({ ok: true })
    })
    expect(left).toEqual({ calls: 1, kept: 0, files: 0 })
    expect(s.calls().at(-1)?.posted).toEqual([
      ['name', 'Ada'],
      ['email', 'ada@example.test'],
      ['topic', 'Sales'],
      ['notes', ''],
      ['menu', 'menu.txt'],
    ])
  })

  describe('that is no post of its form', () => {
    const refusal = async (how: Sending, alias = 'enquiries') => {
      const statuses: number[] = []
      const left = await after(async () => {
        for (const json of [true, false])
          statuses.push((await b.send(alias, { ...ADA, menu: menu() }, { ...how, json })).status)
      })
      expect(left).toEqual(NOTHING)
      return statuses
    }

    test('with no signed field is refused, and its action does not run', async () => {
      const hidden = { [ACTION_FORM_FIELD]: undefined }
      expect(await refusal({ hidden })).toEqual([403, 403])
      expect(await refusal({ hidden }, 'wrapped')).toEqual([403, 403])
      expect(await refusal({ hidden, to: KEEP_ENTRIES_ACTION })).toEqual([403, 403])
    })

    test('with a changed one is', async () => {
      const signed = /name="__form" value="([^."]+)\.([^"]+)"/.exec(await b.form('enquiries'))
      const [, payload, signature] = signed as unknown as [string, string, string]
      const said = JSON.parse(Buffer.from(payload, 'base64url').toString())
      const another = Buffer.from(JSON.stringify({ ...said, f: 'sharedOne' })).toString('base64url')
      for (const field of [
        `${another}.${signature}`,
        `${payload}.x`,
        payload,
        '',
        `${payload}.${signature}.x`,
      ])
        expect(await refusal({ hidden: { [ACTION_FORM_FIELD]: field } }), field).toEqual([403, 403])
      const elsewhere = signActionForm('another-site', {
        form: 'enquiries',
        instance: 1,
        at: 1,
        culture: null,
      })
      expect(await refusal({ hidden: { [ACTION_FORM_FIELD]: elsewhere } })).toEqual([403, 403])
    })

    test('with another form’s is, by the wrong action, a button’s or a form with none', async () => {
      expect(await refusal({ to: 'enquiries.send' }, 'sharedOne')).toEqual([404, 404])
      expect(await refusal({ to: 'enquiries.signUp' })).toEqual([404, 404])
      expect(await refusal({ to: 'enquiries.ordinary' })).toEqual([404, 404])
      expect(await refusal({ to: 'enquiries.send' }, 'raffles')).toEqual([404, 404])
      expect(await refusal({ to: KEEP_ENTRIES_ACTION })).toEqual([404, 404])
    })

    test('of a form that is gone is', async () => {
      const gone = signActionForm(s.secret, { form: 'gone', instance: 1, at: 1, culture: null })
      expect(await refusal({ hidden: { [ACTION_FORM_FIELD]: gone } })).toEqual([404, 404])
      expect(
        await refusal({ hidden: { [ACTION_FORM_FIELD]: gone }, to: KEEP_ENTRIES_ACTION }),
      ).toEqual([404, 404])
    })

    test('as an island’s call, as JSON, or from other code of the site is', async () => {
      const post = (action: string, body: BodyInit, headers: Record<string, string> = {}) =>
        b.fetch(`/crombolo/actions/enquiries.${action}`, {
          method: 'POST',
          body,
          headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
        })
      const typed = () => {
        const form = new FormData()
        for (const [name, value] of Object.entries(ADA)) form.set(name, value)
        return form
      }
      const left = await after(async () => {
        for (const action of ['send', 'wrapped', 'shared', 'signUp'])
          expect((await post(action, typed())).status, action).toBe(403)
        const json = JSON.stringify(ADA)
        expect((await post('send', json, { 'content-type': 'application/json' })).status).toBe(400)
        const around = await post('around', typed())
        expect(around.status).toBe(403)
        expect(await around.json()).toMatchObject({
          message: 'This action runs only for a post of a form that is sent to it.',
        })
      })
      expect(left).toEqual(NOTHING)
    })

    test('a step’s check says what is wrong and runs nothing', async () => {
      const left = await after(async () => {
        const wrong = await b.send(
          'enquiries',
          { email: 'ada', menu: menu('m.aspx') },
          {
            step: ['email', 'menu'],
            json: false,
          },
        )
        expect(await wrong.json()).toMatchObject({
          errors: [{ field: 'menu' }, { field: 'email' }],
        })
        const right = await b.send('enquiries', { ...ADA, menu: menu() }, { step: ['name'] })
        expect(await right.json()).toEqual({ ok: true })
      })
      expect(left).toEqual(NOTHING)
    })
  })

  describe('judged spam', () => {
    /** An answer as the sender has it: its cookie's words and form too. */
    const said = async (response: Response) => {
      const flash = /crombolo-action=([^.;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1]
      const { at: _, ...words } = flash
        ? JSON.parse(Buffer.from(flash, 'base64url').toString())
        : {}
      const headers = [...response.headers.keys()].sort()
      return { status: response.status, headers, words, body: await response.text() }
    }

    test('is kept with its mark and its file, its action is not run, and the answer is the same', async () => {
      // An action that stores nothing.
      const fields = { ...ADA, notes: 'nothing', menu: menu() }
      for (const json of [true, false]) {
        const accepted = await said(await b.send('enquiries', fields, { json }))
        await b.text('/contact')
        const left = await after(async () => {
          const robot = await b.send('enquiries', fields, { json, hidden: { [HONEYPOT]: 'x' } })
          expect(await said(robot)).toEqual(accepted)
        })
        expect(left).toEqual({ calls: 0, kept: 1, files: 1 })
      }
      const [entry] = await s.kept()
      expect(entry).toMatchObject({ formKey: ENQUIRIES_KEY, formAlias: 'enquiries', spam: true })
      expect(valuesOf(entry)).toMatchObject({ name: ['Ada'], notes: ['nothing'] })
      // Its answers are checked as any post's are.
      const wrong = await b.send('enquiries', { name: '' }, { hidden: { [HONEYPOT]: 'x' } })
      expect(wrong.status).toBe(422)
    })

    test('by how soon it was sent is told from the signed field, and never from another', async () => {
      const at = (when: number) => ({
        hidden: {
          [ACTION_FORM_FIELD]: signActionForm(s.secret, {
            form: 'callbacks',
            instance: 1,
            at: when,
            culture: null,
          }),
          _crombolo_at: '1',
        },
      })
      const accepted = await said(
        await b.send('callbacks', { ticket: '1' }, at(Date.now() - 61_000)),
      )
      expect((await s.kept())[0]?.spam).toBe(false)
      const soon = await said(await b.send('callbacks', { ticket: '2' }, at(Date.now() - 50_000)))
      expect(soon).toEqual(accepted)
      // As it was just drawn.
      await b.send('callbacks', { ticket: '3' }, { hidden: { _crombolo_at: '1' } })
      const marks = (await s.kept()).map((entry) => [valuesOf(entry).ticket?.[0], entry.spam])
      expect(marks.sort()).toEqual([
        ['1', false],
        ['2', true],
        ['3', true],
      ])
    })
  })

  describe('over the member type', () => {
    const TRADER = {
      name: 'Ada',
      email: 'ada@example.test',
      password: PASSWORD,
      tradingName: 'Analytical',
    }

    test('registers a member in one call; a crafted field reaches neither the action nor the entry', async () => {
      const crafted = { credit: '9999', isApproved: 'true', groups: 'Staff', username: 'root' }
      const answer = await b.send('signUp', { ...TRADER, ...crafted })
      expect(await answer.json()).toEqual({ ok: true })
      const call = s.calls().at(-1)
      const { password: _, ...asked } = TRADER
      expect(call?.values).toEqual(asked)
      expect(call?.right).toBe(true)
      expect(call?.keys).not.toContain('password')
      expect(call?.text).not.toContain(PASSWORD)
      const [entry] = await s.kept()
      expect(Object.keys(valuesOf(entry)).sort()).toEqual(['email', 'name', 'tradingName'])
      const members = new MemberRepository(s.db)
      const made = await members.byEmail(TRADER.email)
      expect(made).toMatchObject({ contentTypeAlias: 'trader', username: TRADER.email, roles: [] })
      const shown = await (await s.h.call(`${V1}/member/${made?.key}`)).json()
      expect((shown as { values: unknown[] }).values).toMatchObject([
        { alias: 'tradingName', value: 'Analytical' },
      ])

      // What `register` refuses is shown at its field, and nothing is kept.
      const left = await after(async () => {
        const taken = await b.send('signUp', TRADER)
        expect(await taken.json()).toMatchObject({
          errors: [{ field: 'email', message: 'Another member has that e-mail address.' }],
        })
      })
      expect(left).toEqual({ calls: 1, kept: 0, files: 0 })
    })

    test('a password is held to the site’s rules, and is in no answer, cookie, page, table or log', async () => {
      const short = await b.send('signUp', { ...TRADER, password: 'hunter-2' })
      expect(await short.clone().json()).toMatchObject({
        errors: [{ field: 'password', message: 'Password must be at least 10 characters' }],
      })
      const seen: string[] = [await short.text()]
      const post = async (fields: Fields, how: Sending = {}) => {
        const response = await b.send('signUp', { ...TRADER, ...fields }, { json: false, ...how })
        for (const cookie of response.headers.getSetCookie())
          for (const part of cookie.split(/[=.;]/))
            seen.push(part, Buffer.from(part, 'base64url').toString())
        seen.push(await response.text(), await b.text('/contact'))
      }
      await post({ email: 'grace@example.test' })
      await post({ email: 'grace@example.test' })
      await post({ email: 'nobody', confirmPassword: PASSWORD })
      await post({ email: 'joan@example.test' }, { hidden: { [HONEYPOT]: 'x' } })
      expect((await s.kept()).map((entry) => entry.spam).sort()).toEqual([false, true])
      expect(seen.join('\n')).toContain('value="nobody"')
      expect(seen.join('\n')).not.toContain('hunter')

      const names = await s.db.query<{ name: string }>(
        dialectUnderTest === 'sqlite'
          ? "SELECT name FROM sqlite_master WHERE type = 'table'"
          : 'SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema()',
      )
      expect(names.length).toBeGreaterThan(20)
      for (const { name } of names)
        expect(JSON.stringify(await s.db.query(`SELECT * FROM "${name}"`)), name).not.toContain(
          'hunter',
        )
      expect(s.logged()).toContain('received an entry')
      expect(s.logged()).not.toContain('hunter')
    })
  })
})

test('an action written for one type is refused on a form of another, drawn, posted and checked', async () => {
  const s = await site({
    files: {
      'components/forms/sharedOne.tsx': FORM('Shared one', 'raffle', 'send'),
      'components/content-types/contentPage.tsx': `import { SharedOne } from '../forms/sharedOne.tsx'\nexport default () => <SharedOne />\n`,
    },
  })
  const says = 'The form "Shared one" is over "Raffle", and its action is written for "Enquiry".'
  const b = browser(s)
  expectServerError('GET /contact was')
  expectServerError('POST /crombolo/actions/enquiries.send was')
  expect((await b.fetch('/contact')).status).toBe(500)
  const body = new FormData()
  body.set(
    ACTION_FORM_FIELD,
    signActionForm(s.secret, { form: 'sharedOne', instance: 1, at: 1, culture: null }),
  )
  body.set('ticket', '7')
  const posted = await b.fetch('/crombolo/actions/enquiries.send', { method: 'POST', body })
  expect(posted.status).toBe(500)
  expect(s.calls()).toEqual([])
  expect(s.logged()).toContain(JSON.stringify(says).slice(1, -1))
  const { problems } = await checkComponents({
    componentsDir: join(s.root, 'components'),
    schemaDir: join(s.root, 'schema'),
    siteDir: s.root,
  })
  expect(problems.map((one) => one.message)).toContain(says)
  await closeAll()
})

test('a form’s action given to a form written by hand, or to an island, fails the page', async () => {
  const s = await site({
    files: {
      'components/lib/Poke.tsx': `'use client'\nexport default function Poke() { return null }\n`,
      'components/content-types/contentPage.tsx': `import { send } from '../actions/enquiries.ts'
import Poke from '../lib/Poke.tsx'
export default ({ model }) => model.name === 'Home' ? <form action={send}>x</form> : <Poke send={send} />
`,
    },
  })
  const b = browser(s)
  expectServerError('GET / was')
  expectServerError('GET /contact was')
  for (const [path, where] of [
    ['/', '<form action>'],
    ['/contact', 'props.send'],
  ] as const) {
    expect((await b.fetch(path)).status, path).toBe(500)
    expect(s.logged()).toContain(`${where} is given an action made by formAction`)
  }
  await closeAll()
})

/** Opens a workspace; \`own\` gives it its own actions, and a field of its own on the type. */
async function opened(s: Site, own: boolean) {
  const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
  expect(made.status, await made.clone().text()).toBe(201)
  const { key } = (await made.json()) as { key: string }
  if (own) {
    const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
    const files = new WorkspaceFileRepository(s.db)
    const pets = "\n    pets: { type: numeric, name: 'Pets', mandatory: true, max: 2 },"
    await files.write(id, 'components/content-types/enquiry.type.ts', ENQUIRY(pets), 'additive')
    await files.write(
      id,
      'components/actions/enquiries.ts',
      ACTIONS(s.root, 'workspace'),
      'additive',
    )
  }
  const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/open`, { path: '/' })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s, `http://${key.replaceAll('-', '')}.preview.test`)
  expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

describe(`a form's post off the live site (story 742, ${dialectUnderTest})`, () => {
  afterEach(closeAll)

  for (const [own, memory] of [
    [false, false],
    [true, false],
    [true, true],
  ] as Array<[boolean, boolean]>)
    test(`is run by ${own ? `the workspace's action, over its type, ${memory ? 'on the node' : 'in its process'}` : 'Main’s'}, its entry the visit's own`, async () => {
      const s = await site({ memory })
      const b = await opened(s, own)
      const fields = { ...ADA, ...(own ? { pets: '1' } : {}), menu: menu() }
      const by = own ? 'workspace' : 'main'
      if (own) {
        const wrong = await b.send('enquiries', { ...ADA, pets: '3' })
        expect(await wrong.json()).toMatchObject({
          errors: [{ field: 'pets', message: 'Pets cannot be more than 2' }],
        })
        expect(await b.form('enquiries')).toContain('data-field="pets"')
        expect(s.calls()).toEqual([])
      }
      for (const [alias, name] of [
        ['enquiries', 'Enquiries'],
        ['wrapped', 'Wrapped'],
      ] as const) {
        const answer = await b.send(alias, fields)
        // On the card by its form's name, and none of its answers.
        expect(await answer.json()).toEqual({
          ok: true,
          intercepted: [{ does: `Store an entry in ${name}` }],
        })
        expect(s.calls().at(-1)).toMatchObject({ by, form: alias })
        if (own) expect(s.calls().at(-1)?.values?.pets).toBe(1)
      }
      expect((await b.send('raffles', { ticket: '7' })).status).toBe(200)
      expect((await b.send('raffles', { ticket: '8' })).status).toBe(422)
      expect((await s.held()).map((entry) => entry.formAlias)).toEqual([
        'enquiries',
        'wrapped',
        'raffles',
      ])
      expect((await s.held())[0]).toMatchObject({
        formKey: ENQUIRIES_KEY,
        formName: 'Enquiries',
        pageKey: s.contact,
        culture: 'en-US',
      })
      const file = valuesOf((await s.held())[0]).menu?.[0] as string
      expect(await b.text(file)).toBe('soup')
      expect(await s.heldFiles()).toBe(2)

      // What its action goes on to refuse is taken back there too.
      expectServerError('The CRM is down.')
      for (const notes of ['late', 'throw', 'refuse'])
        expect((await b.send('enquiries', { ...fields, notes })).status).toBeGreaterThan(400)
      expect(await s.held()).toHaveLength(3)
      expect(await s.heldFiles()).toBe(2)

      const calls = s.calls().length
      const robot = await b.send('wrapped', fields, { hidden: { [HONEYPOT]: 'x' } })
      expect(await robot.json()).toEqual({
        ok: true,
        intercepted: [{ does: 'Store an entry in Wrapped' }],
      })
      expect((await s.held()).at(-1)).toMatchObject({ formAlias: 'wrapped', spam: true })
      expect(s.calls().length).toBe(calls)

      // A sign-up makes nobody, and its password is in none of what the visit holds.
      const signedUp = await b.send('signUp', { ...ADA, password: PASSWORD, tradingName: 'A' })
      const answer = await signedUp.text()
      expect(JSON.parse(answer)).toEqual({
        ok: true,
        intercepted: [
          { does: 'Register a member', shows: ADA.email },
          { does: 'Store an entry in Trade sign-up' },
        ],
      })
      expect(s.calls().at(-1)?.right).toBe(true)
      const records = JSON.stringify(await s.db.query('SELECT * FROM scratch_record'))
      expect(records + answer + s.logged()).not.toContain('hunter')
      expect(await new MemberRepository(s.db).byEmail(ADA.email)).toBeUndefined()

      expect(await s.kept()).toEqual([])
      expect(s.files()).toBe(0)
    })

  test('one a workspace drew is refused by Main, whatever is changed of where it was drawn', async () => {
    const s = await site()
    const b = await opened(s, false)
    const drawn = await b.form('enquiries')
    const field = (name: string) => new RegExp(`name="${name}" value="([^"]+)"`).exec(drawn)?.[1]
    const signed = field(ACTION_FORM_FIELD) as string
    const place = field(ACTION_PLACE_FIELD) as string
    const live = browser(s)
    const post = async (fields: Record<string, string>, type?: string) =>
      (
        await live.fetch('/crombolo/actions/enquiries.send', {
          method: 'POST',
          body: new URLSearchParams({ ...ADA, ...fields }).toString(),
          headers: {
            accept: 'application/json',
            'content-type': type ?? 'application/x-www-form-urlencoded',
          },
        })
      ).status
    expect(await post({ [ACTION_FORM_FIELD]: signed })).toBe(403)
    expect(await post({ [ACTION_FORM_FIELD]: signed, [ACTION_PLACE_FIELD]: place })).toBe(404)
    // However the browser writes what it is sending.
    expect(
      await post(
        { [ACTION_FORM_FIELD]: signed, [ACTION_PLACE_FIELD]: place },
        'Application/X-WWW-Form-Urlencoded',
      ),
    ).toBe(404)
    // And Main's own, sent as if the workspace had drawn it.
    const mains = /name="__form" value="([^"]+)"/.exec(await live.form('enquiries'))?.[1] as string
    const swapped = await b.send('enquiries', ADA, { hidden: { [ACTION_FORM_FIELD]: mains } })
    expect(swapped.status).toBe(403)
    expect(s.calls()).toEqual([])
    expect([await s.kept(), await s.held()]).toEqual([[], []])
  })

  test('a rule that performs in a workspace keeps a real one, the site’s or its action’s', async () => {
    const real = await site({ rule: () => false })
    const b = await opened(real, false)
    expect(await (await b.send('enquiries', { ...ADA, menu: menu() })).json()).toEqual({ ok: true })
    await b.send('wrapped', ADA, { hidden: { [HONEYPOT]: 'x' } })
    expect((await real.kept()).map(({ formAlias, spam }) => [formAlias, spam]).sort()).toEqual([
      ['enquiries', false],
      ['wrapped', true],
    ])
    expect([await real.held(), real.files()]).toEqual([[], 1])
    await closeAll()

    const s = await site({
      files: { 'components/forms/sharedOne.tsx': FORM('Shared one', 'enquiry', 'forReal') },
    })
    const its = await opened(s, false)
    await its.send('sharedOne', ADA)
    await its.send('sharedOne', ADA, { hidden: { [HONEYPOT]: 'x' } })
    expect((await s.kept()).map((entry) => entry.spam).sort()).toEqual([false, true])
    expect(await s.held()).toEqual([])
  })
})

describe('what one post keeps', () => {
  const kept = { key: 'k', values: [], intercepted: false, files: [] }
  const store = () => {
    const dropped: string[] = []
    const entries = {
      full: async () => false,
      keep: async () => ({ isOk: () => true, value: kept }),
      drop: async ({ key }: { key: string }) => void dropped.push(key),
    } as unknown as FormEntries
    return { dropped, post: entriesOfPost(entries) }
  }

  test('is taken back where it was answered before it finished, and no more is kept', async () => {
    const { dropped, post } = store()
    const keeping = post.keep({} as never)
    const settled = post.settle(false)
    await keeping
    await settled
    // The action goes on, and succeeds, once nobody is waiting.
    await post.settle(true)
    expect(dropped).toEqual(['k'])
    await expect(post.keep({} as never)).rejects.toThrow('has been answered')
  })

  test('stands where the post does', async () => {
    const { dropped, post } = store()
    await post.keep({} as never)
    await post.settle(true)
    await post.settle(false)
    expect(dropped).toEqual([])
  })
})
