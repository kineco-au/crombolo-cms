/**
 * Story 743: an action stores an entry in one call. `site().entries.store` takes the posted form
 * whole, or values, converts and checks each answer by its property's kind, and answers with the
 * entry or with what is wrong with each field. Off the live site the entry is the visit's
 * temporary record, wrapped or not, unless a rule performs there.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import {
  ContentTypeRepository,
  FormEntryRepository,
  JobRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { InterceptRule, SiteServices } from '@crombolo/render'
import type { SchemaSet } from '@crombolo/schema'
import {
  entryFormOf,
  entryTypeKey,
  type HeldEntry,
  typesSaid,
} from '../packages/server/src/site-entries.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const BOOKING_KEY = '9c4a7d1e-0743-4b2a-9f31-6d8e2c5a7b40'

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { summary: { type: textstring, name: 'Summary' } },
})
`
const VIEW = `import { actionState } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import * as entries from '../actions/entries.ts'
import { tableBooking } from './tableBooking.type.ts'

export default async function Page() {
  const drawn = await site().entries.store(tableBooking, new FormData())
  const state = actionState(entries.book)
  return (
    <main>
      <form action={entries.book}><input name="name" value={state?.values?.name ?? ''} /></form>
      <p id="drawn">{\`Drawn: \${drawn.isOk() ? 'kept' : drawn.status}.\`}</p>
      <p id="state">{JSON.stringify(state?.errors ?? state?.value ?? null)}</p>
    </main>
  )
}
`
const BOOKING = (more = '') => `import {
  checkboxList, datePicker, dropdown, dropdownMultiple, email, formType, numeric, radiobox,
  textarea, textstring, trueFalse, upload,
} from '@crombolo/crombolo/schema'
import { contactFields } from './contactFields.type.ts'

export const tableBooking = formType({
  key: '${BOOKING_KEY}',
  name: 'Table booking',
  compositions: [contactFields],
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true, maxlength: 20 },
    email: { type: email, name: 'Your email', mandatory: true, mandatoryMessage: 'We reply by email' },
    notes: { type: textarea, name: 'Notes' },
    postcode: { type: textstring, name: 'Postcode', regex: '^[A-Z]{2}\\\\d$', regexMessage: 'Two letters and a digit' },
    guests: { type: numeric, name: 'Guests', min: 1, max: 12 },
    day: { type: datePicker, name: 'Day', min: '2026-01-01' },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring, name: 'Company', mandatory: true,
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    seat: { type: radiobox, name: 'Seat', choices: ['Inside', 'Outside'] },
    extras: { type: checkboxList, name: 'Extras', choices: ['Cake', 'Flowers', 'Wine'] },
    courses: { type: dropdownMultiple, name: 'Courses', choices: ['Fish', 'Meat'] },
    news: { type: trueFalse, name: 'News' },
    menu: { type: upload, name: 'Menu', accept: ['.txt', '.exe'], maxSizeKb: 1 },
    photos: { type: upload, name: 'Photos', multiple: true },
    allergies: { type: textstring, name: 'Allergies', sensitive: true },
    department: { type: dropdown, name: 'Department', source: { kind: 'dictionary', parent: 'Departments' } },
    password: { type: textstring, name: 'Password', mandatory: true },${more}
  },
})
`
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/account.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const account = memberType({
  name: 'Account',
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`,
  'schema/member-types/trader.type.ts': `import { memberType, numeric, richtext, textstring } from '@crombolo/crombolo/schema'
import { account } from './account.type.ts'

export const trader = memberType({
  name: 'Trader',
  compositions: [account],
  properties: {
    tradingName: { type: textstring, name: 'Trading name', mandatory: true },
    staff: { type: numeric, name: 'Staff' },
    about: { type: richtext, name: 'About' },
  },
})
`,
  'components/content-types/contentPage.type.ts': PAGE,
  'components/content-types/contentPage.tsx': VIEW,
  'components/content-types/contactFields.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const contactFields = composition({
  name: 'Contact fields',
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`,
  'components/content-types/tableBooking.type.ts': BOOKING(),
  'components/content-types/raffle.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const raffle = formType({
  name: 'Raffle',
  maxEntries: 1,
  properties: { ticket: { type: textstring, name: '{#Ticket}', mandatory: true } },
})
`,
  'components/content-types/twin.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const twin = formType({ name: 'Twin', properties: { a: { type: textstring, name: 'A' } } })
`,
  'components/content-types/otherTwin.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const otherTwin = formType({ name: 'Twin', properties: { a: { type: textstring, name: 'A' } } })
`,
  'package.json': '{ "name": "site", "type": "module" }\n',
}

/** The actions; `by` says whose copy answered. */
const ACTIONS = (by: string) => `import { interceptable, ok, site } from '@crombolo/crombolo/server'
import { trader } from '../../schema/member-types/trader.type.ts'
import { contentPage } from '../content-types/contentPage.type.ts'
import { raffle } from '../content-types/raffle.type.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'
import { twin } from '../content-types/twin.type.ts'

const TYPES = { contentPage, raffle, tableBooking, trader, twin, gone: { name: 'Gone' }, none: null }
const keep = (form) => site().entries.store(tableBooking, form)

export const by = () => ok('${by}')
export const book = (form) => keep(form)
export const bookWrapped = interceptable(async (form) => keep(form))
export const bookForReal = interceptable(async (form) => keep(form), { interceptIn: () => false })

export const given = (form) =>
  site().entries.store(TYPES[form.get('type')], JSON.parse(form.get('values')), JSON.parse(form.get('options') ?? 'null') ?? undefined)

export function sent(form) {
  const type = TYPES[form.get('type')]
  const options = JSON.parse(form.get('options') ?? 'null') ?? undefined
  form.delete('type')
  form.delete('options')
  return site().entries.store(type, form, options)
}

export const typed = (form) =>
  site().entries.store(tableBooking, {
    name: 'Ada', email: 'ada@example.test', guests: 4, news: false, day: new Date('2026-12-31'),
    extras: ['Cake', 'Wine'], occasion: null, menu: form.get('menu') ?? undefined, notes: undefined,
  })

export const untyped = () =>
  site().entries.store(tableBooking, { name: { first: 'Ada' }, email: 'ada@example.test', notes: new File(['x'], 'x.txt') })

export async function queue(form) {
  const stored = await keep(form)
  return ok({ job: await site().jobs.enqueue('entries.later', { entry: stored.value.key }) })
}

export const later = async () => ok({ job: await site().jobs.enqueue('entries.keep', {}) })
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

async function site(options: { development?: boolean; rule?: InterceptRule } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-entries-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, { ...FILES, 'components/actions/entries.ts': ACTIONS('main') })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      development: options.development === true,
      ...(options.rule ? { interceptIn: options.rule } : {}),
      jobs: {
        entries: {
          later: async () => {},
          keep: async (_payload: unknown, { site }: { site: SiteServices }) => {
            const raffle = { kind: 'form', name: 'Raffle', properties: { ticket: {} } } as const
            await site.entries.store(raffle, { ticket: 'A job' })
          },
        },
      } as never,
    } as never,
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
  const home = await page('Home', null)
  const contact = await page('Contact', home)
  const word = async (name: string, translation: string, parent?: string) => {
    const made = await h.post(`${V1}/dictionary`, {
      name,
      parent: parent ? { id: parent } : null,
      translations: [{ isoCode: 'en-US', translation }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  await word('Ticket', 'Ticket number')
  const sales = await word('Departments.Sales', 'Sales team', await word('Departments', ''))
  const entries = new FormEntryRepository(db)
  const kept = async (formKey?: string) =>
    (await entries.list({ ...(formKey ? { formKey } : {}) })).items
  const held = async () =>
    (await db.query<{ data: string }>("SELECT data FROM scratch_record WHERE kind = 'entry'")).map(
      ({ data }) => JSON.parse(data) as HeldEntry,
    )
  const warnings = () =>
    readdirSync(join(root, 'logs'))
      .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.SourceContext === 'crombolo.forms' && line['@l'] === 'Warning')
  const files = () =>
    existsSync(join(root, 'media'))
      ? readdirSync(join(root, 'media'), { recursive: true, withFileTypes: true }).filter((f) =>
          f.isFile(),
        ).length
      : 0
  const typeKeys = new ContentTypeRepository(db, { kind: 'member' })
  return { h, db, home, contact, sales, entries, kept, held, warnings, files, typeKeys }
}
type Site = Awaited<ReturnType<typeof site>>

interface Answer {
  ok: boolean
  status?: number
  message?: string
  errors?: Array<{ field: string; message: string }>
  value: { key: string; values: Record<string, unknown>; job?: string }
  intercepted?: Array<{ does: string; shows?: string }>
}
type Fields = Record<string, string | File | Array<string | File>>
const formOf = (fields: Fields) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) form.append(name, one)
  return form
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
  const placeOn = async (page: string) =>
    new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(await text(page))?.[1]
  /** Posts to an action as an island on `page` does, and reads its answer as JSON. */
  const act = async (
    action: string,
    fields: Fields = {},
    { page = '/contact', headers = {} }: { page?: string; headers?: Record<string, string> } = {},
  ): Promise<Answer> => {
    const place = await placeOn(page)
    const body = formOf({ ...fields, ...(place ? { [ACTION_PLACE_FIELD]: place } : {}) })
    const response = await fetch(`/crombolo/actions/entries.${action}`, {
      method: 'POST',
      body,
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
    })
    return (await response.json()) as Answer
  }
  /** Posts the form a page draws, as a browser with no script does, and reads the page after. */
  const send = async (fields: Fields, page = '/contact') => {
    const drawn = await text(page)
    const hidden = Object.fromEntries(
      [...drawn.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(([tag]) => [
        /name="([^"]+)"/.exec(tag)?.[1] ?? '',
        /value="([^"]*)"/.exec(tag)?.[1] ?? '',
      ]),
    )
    expect(Object.keys(hidden)).toContain('__return')
    const posted = await fetch('/crombolo/actions/entries.book', {
      method: 'POST',
      body: formOf({ ...hidden, ...fields }),
      headers: { 'sec-fetch-site': 'same-origin' },
    })
    expect(posted.status, await posted.clone().text()).toBe(303)
    return text(posted.headers.get('location') as string)
  }
  return { fetch, text, act, send }
}

const ADA = { name: 'Ada', email: 'ada@example.test' }
const valuesOf = (entry: { values: Array<{ fieldAlias: string; values: string[] }> } | undefined) =>
  Object.fromEntries((entry?.values ?? []).map((v) => [v.fieldAlias, v.values]))

describe(`an entry stored on the live site (story 743, ${dialectUnderTest})`, () => {
  let s: Site
  let b: ReturnType<typeof browser>
  beforeAll(async () => {
    s = await site()
    b = browser(s)
  }, 120_000)
  afterAll(closeAll)
  afterEach(async () => {
    for (const entry of await s.kept()) await s.entries.remove(entry.id)
  })

  test('each kind of property is converted, and stored as it was sent', async () => {
    const menu = new File(['soup'], 'menu.txt', { type: 'text/plain' })
    const photos = [new File(['one'], 'one.png'), new File(['two'], 'two.png')]
    const { value, ...rest } = await b.act('book', {
      ...ADA,
      phone: '020 7946 0000',
      notes: 'By the window',
      postcode: 'AB1',
      guests: '4',
      day: '2026-12-31',
      occasion: 'Business',
      company: 'Analytical',
      seat: 'Inside',
      extras: ['Cake', 'Wine'],
      courses: ['Fish'],
      news: 'on',
      menu,
      photos,
      department: s.sales,
    })
    expect(rest).toEqual({ ok: true })
    expect(value.values).toMatchObject({
      ...ADA,
      phone: '020 7946 0000',
      notes: 'By the window',
      postcode: 'AB1',
      guests: 4,
      day: '2026-12-31',
      occasion: 'Business',
      company: 'Analytical',
      seat: 'Inside',
      extras: ['Cake', 'Wine'],
      courses: ['Fish'],
      news: true,
      department: s.sales,
    })
    expect(value.values.menu).toMatch(/^\/media\/[^/]+\/menu\.txt$/)
    expect(value.values.photos).toHaveLength(2)

    const [entry] = await s.kept(BOOKING_KEY)
    expect(entry).toMatchObject({
      id: value.key,
      formAlias: 'tableBooking',
      state: 'submitted',
      spam: false,
    })
    expect(valuesOf(entry)).toMatchObject({
      guests: ['4'],
      extras: ['Cake', 'Wine'],
      news: ['true'],
      menu: [value.values.menu],
      allergies: [''],
    })
    expect(entry?.values.find((v) => v.fieldAlias === 'department')?.labels).toEqual(['Sales team'])
    // Each says whether it was sensitive, for when its type is gone (story 744).
    expect(entry?.values.filter((v) => v.sensitive).map((v) => v.fieldAlias)).toEqual(['allergies'])
    expect(entry?.values.every((v) => v.sensitive !== undefined)).toBe(true)
  })

  test('an unticked box is false, and what was not answered is not there', async () => {
    const { value } = await b.act('book', { ...ADA, company: 'Hidden' })
    expect(value.values).toEqual({ ...ADA, news: false, extras: [], courses: [], photos: [] })
    // Its condition does not hold, so what was posted for it is not kept.
    expect(valuesOf((await s.kept())[0])).not.toHaveProperty('company')
  })

  test('values a developer gives are converted the same way', async () => {
    const menu = new File(['soup'], 'menu.txt', { type: 'text/plain' })
    const { value } = await b.act('typed', { menu })
    expect(value.values).toMatchObject({
      ...ADA,
      guests: 4,
      news: false,
      day: '2026-12-31',
      extras: ['Cake', 'Wine'],
    })
    expect(value.values.menu).toMatch(/menu\.txt$/)
    expect(value.values).not.toHaveProperty('occasion')

    const wrong = await b.act('untyped')
    expect(wrong).toMatchObject({ ok: false, status: 422 })
    expect(wrong.errors).toEqual([
      { field: 'name', message: 'Your name is not valid' },
      { field: 'notes', message: 'Notes is not valid' },
    ])
  })

  for (const [what, fields, errors] of [
    [
      'what is mandatory',
      { name: ' ', email: '' },
      [
        { field: 'name', message: 'Your name is required' },
        { field: 'email', message: 'We reply by email' },
      ],
    ],
    [
      'a length',
      { ...ADA, name: 'A'.repeat(21) },
      [{ field: 'name', message: 'Your name cannot be longer than 20 characters' }],
    ],
    [
      'an address',
      { ...ADA, email: 'ada' },
      [{ field: 'email', message: 'Your email must be an email address' }],
    ],
    [
      'a pattern',
      { ...ADA, postcode: 'abc' },
      [{ field: 'postcode', message: 'Two letters and a digit' }],
    ],
    [
      'a number',
      { ...ADA, guests: 'four' },
      [{ field: 'guests', message: 'Guests must be a number' }],
    ],
    [
      'a whole number',
      { ...ADA, guests: '1.5' },
      [{ field: 'guests', message: 'Guests must be a whole number' }],
    ],
    [
      'a limit',
      { ...ADA, guests: '13' },
      [{ field: 'guests', message: 'Guests cannot be more than 12' }],
    ],
    ['a date', { ...ADA, day: 'soon' }, [{ field: 'day', message: 'Day must be a date' }]],
    [
      'a first date',
      { ...ADA, day: '2025-12-31' },
      [{ field: 'day', message: 'Day cannot be before 2026-01-01' }],
    ],
    [
      'a choice',
      { ...ADA, occasion: 'Wedding', seat: 'Roof', extras: ['Cake', 'Band'], courses: 'Soup' },
      ['occasion', 'seat', 'extras', 'courses'].map((field) => ({
        field,
        message: `${field.charAt(0).toUpperCase()}${field.slice(1)} is not one of the choices`,
      })),
    ],
    [
      'a choice from the dictionary',
      { ...ADA, department: 'Sales team' },
      [{ field: 'department', message: 'Department is not one of the choices' }],
    ],
    [
      'a field its condition asks',
      { ...ADA, occasion: 'Business' },
      [{ field: 'company', message: 'Company is required' }],
    ],
    [
      "a file's kind",
      { ...ADA, menu: new File(['x'], 'menu.png') },
      [{ field: 'menu', message: 'Menu must be .txt or .exe' }],
    ],
    [
      'a file the site takes none of',
      { ...ADA, photos: new File(['x'], 'run.aspx') },
      [{ field: 'photos', message: 'Photos cannot be a .aspx file' }],
    ],
    [
      "a file's size",
      { ...ADA, menu: new File(['x'.repeat(1025)], 'menu.txt') },
      [{ field: 'menu', message: 'Menu must be smaller than 1KB' }],
    ],
    [
      'how many files',
      { ...ADA, menu: [new File(['x'], 'a.txt'), new File(['x'], 'b.txt')] },
      [{ field: 'menu', message: 'Menu takes one file' }],
    ],
  ] as Array<[string, Fields, Answer['errors']]>)
    test(`refuses with the field at fault: ${what}`, async () => {
      const before = s.files()
      const answer = await b.act('book', fields)
      expect(answer).toMatchObject({ ok: false, status: 422 })
      expect(answer.errors).toEqual(errors as never)
      expect(await s.kept()).toEqual([])
      expect(s.files()).toBe(before)
    })

  test('a password, a field the type lacks and an upload sent as text are in no entry', async () => {
    const { value } = await b.act('book', {
      ...ADA,
      password: 'hunter-2-hunter-2',
      confirmPassword: 'hunter-2-hunter-2',
      fax: '1',
      menu: 'https://elsewhere.example/menu.txt',
    })
    expect(Object.keys(value.values).sort()).toEqual(
      ['courses', 'email', 'extras', 'name', 'news', 'photos'].sort(),
    )
    const rows = await s.db.query('SELECT * FROM form_entry_value')
    expect(JSON.stringify(rows)).not.toMatch(/hunter|fax|elsewhere/)
    // Said in development alone.
    expect(s.warnings()).toEqual([])
  })

  test('its page and its language, from the form a page drew and from an island on it', async () => {
    const after = await b.send(ADA)
    const [entry] = await s.kept()
    expect(entry).toMatchObject({ pageKey: s.contact, culture: 'en-US' })
    expect(JSON.stringify(valuesOf(entry))).not.toContain('__')
    expect(after).toContain(String(entry?.id))

    await b.act('book', ADA, { headers: { referer: `${ORIGIN}/`, 'user-agent': 'island' } })
    const island = (await s.kept()).find((e) => e.id !== entry?.id)
    expect(island).toMatchObject({ pageKey: s.home, culture: 'en-US', userAgent: 'island' })

    // By its key, as a preview's address is; and never a key that is no page's.
    for (const [key, pageKey] of [
      [s.home, s.home],
      [BOOKING_KEY, null],
    ]) {
      const { value } = await b.act('book', { ...ADA, __return: `/${key}` })
      expect((await s.entries.byId(value.key))?.pageKey ?? null).toBe(pageKey as string | null)
    }

    // From no page: the language an app says, where the site has it, and no page.
    for (const [language, culture] of [
      ['en-US', 'en-US'],
      ['fr-FR', null],
    ]) {
      const { value } = await b.act('book', ADA, {
        headers: { 'accept-language': language as string, referer: 'https://other.example/' },
      })
      expect(await s.entries.byId(value.key)).toMatchObject({ pageKey: null, culture })
    }
  })

  test('a refusal returned as it is shows on the page, with what was typed', async () => {
    const after = await b.send({ name: 'Ada', email: 'ada' })
    expect(after).toContain('Your email must be an email address')
    expect(after).toContain('value="Ada"')
    expect(after).toContain('Drawn: 403.')
    expect(await s.kept()).toEqual([])
  })

  test('is in the Inbox, under its type or the name it was given', async () => {
    await b.act('book', ADA)
    await b.act('sent', {
      type: 'raffle',
      options: JSON.stringify({ name: 'Summer raffle' }),
      ticket: '7',
    })
    const api = `${BACKOFFICE}/crombolo/api/form-entries`
    const { forms } = (await (await s.h.call(api)).json()) as {
      forms: Array<{ key: string; name: string; entries: number }>
    }
    expect(forms.map(({ name, entries }) => [name, entries]).sort()).toEqual([
      ['Summer raffle', 1],
      ['Table booking', 1],
    ])
    const one = forms.find((form) => form.name === 'Summer raffle')?.key as string
    const listed = (await (await s.h.call(`${api}/forms/${one}`)).json()) as {
      items: Array<{ state: string; culture: string | null }>
    }
    expect(listed.items).toMatchObject([{ state: 'submitted' }])
  })

  test('a type is full at its most entries, and its words are the dictionary’s', async () => {
    const wrong = await b.act('sent', { type: 'raffle' })
    expect(wrong.errors).toEqual([{ field: 'ticket', message: 'Ticket number is required' }])
    expect((await b.act('sent', { type: 'raffle', ticket: '1' })).ok).toBe(true)
    expect(await b.act('sent', { type: 'raffle', ticket: '2' })).toMatchObject({
      ok: false,
      status: 422,
      message: 'This form is no longer accepting entries.',
    })
  })

  test('a member type keeps the fields named, its account’s and its compositions’ too', async () => {
    const options = {
      fields: ['name', 'email', 'phone', 'tradingName', 'staff'],
      name: 'Trade sign-up',
    }
    const { value } = await b.act('sent', {
      type: 'trader',
      options: JSON.stringify(options),
      ...ADA,
      username: 'ada',
      password: 'hunter-2-hunter-2',
      phone: '1',
      tradingName: 'Analytical',
      staff: '3',
      about: '<p>Us</p>',
    })
    expect(value.values).toEqual({ ...ADA, phone: '1', tradingName: 'Analytical', staff: 3 })
    const [entry] = await s.kept()
    expect(entry?.formAlias).toBe('Trade sign-up')
    const trader = await s.typeKeys.byAlias('trader')
    expect(entryTypeKey(entry?.formKey as string)).toBe(trader?.key as string)
    expect(JSON.stringify(entry)).not.toContain('hunter')

    const wrong = await b.act('given', {
      type: 'trader',
      values: JSON.stringify({ email: 'ada', staff: 'many' }),
      options: JSON.stringify(options),
    })
    expect(wrong.errors).toEqual([
      { field: 'name', message: 'Name is required' },
      { field: 'email', message: 'Email address must be an email address' },
      { field: 'tradingName', message: 'Trading name is required' },
      { field: 'staff', message: 'Staff must be a number' },
    ])
  })

  for (const [type, options, says] of [
    ['trader', null, `"Trader" is not a form's type, so say which of its fields to keep`],
    ['trader', { fields: ['email'] }, `"Trader" is not a form's type, so say which`],
    ['trader', { fields: ['email'], name: ' ' }, `"Trader" is not a form's type, so say which`],
    ['trader', { fields: [], name: 'T' }, `"Trader" is not a form's type, so say which`],
    [
      'trader',
      { fields: ['email', 'password'], name: 'T' },
      'A password is never kept in an entry: leave out "password".',
    ],
    [
      'trader',
      { fields: ['about'], name: 'T' },
      '"about" is not a property of "Trader" a visitor can fill in.',
    ],
    [
      'contentPage',
      { fields: ['email'], name: 'T' },
      '"email" is not a property of "Content page" a visitor can fill in.',
    ],
    [
      'raffle',
      { fields: ['ticket'] },
      '"Raffle" is a form\'s type, whose entries keep every field',
    ],
    ['raffle', { name: 'x'.repeat(256) }, 'What entries are called is text, of at most 255'],
    ['twin', null, 'say the same, so "Twin" could be either: give each a `key`.'],
    ['gone', null, '"Gone" is not one of this site\'s types.'],
    ['none', null, 'An entry is stored with one of the site'],
  ] as Array<[string, unknown, string]>)
    test(`refuses ${type} with ${JSON.stringify(options)?.slice(0, 60)}, saying why`, async () => {
      const answer = await b.act('sent', { type, options: JSON.stringify(options), ...ADA })
      expect(answer).toMatchObject({ ok: false, status: 400 })
      expect(answer.message).toContain(says)
      expect(await s.kept()).toEqual([])
    })

  test('a page type keeps the fields named', async () => {
    const answer = await b.act('given', {
      type: 'contentPage',
      values: '{"summary":"Short"}',
      options: '{"fields":["summary"],"name":"Suggestions"}',
    })
    expect(answer.value.values).toEqual({ summary: 'Short' })
  })

  test('from a job, with no page and no language', async () => {
    await b.act('later')
    await s.h.server.backgroundJobs.runDue()
    const [entry] = await s.kept()
    expect(entry).toMatchObject({ formAlias: 'raffle', pageKey: null, culture: null })
  })
})

describe(`what was sent and is no field (story 743, ${dialectUnderTest})`, () => {
  afterEach(closeAll)
  test('is named in the log in development, never with what it held', async () => {
    const s = await site({ development: true })
    const b = browser(s)
    await b.act('book', { ...ADA, fax: '0400 111 222', password: 'hunter-2' })
    const options = JSON.stringify({ fields: ['email'], name: 'Trade' })
    await b.act('sent', { type: 'trader', options, ...ADA, phone: '1', shoeSize: '9' })
    const said = s.warnings().map((line) => line.fields)
    // A property of the type that is only not kept is no mistake to name.
    expect(said).toEqual(['"fax"', '"shoeSize"'])
    expect(JSON.stringify(s.warnings())).not.toMatch(/0400 |hunter/)
  }, 120_000)
})

/** A browser let into a workspace's site, through its open handoff. */
async function onSite(s: Site, key: string) {
  const opening = await s.h.call(`${WORKSPACES}/${key}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: '/' }),
  })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s, `http://${key.replaceAll('-', '')}.preview.test`)
  expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

/** Opens a workspace; \`own\` gives it its own actions, and a field of its own on the type. */
async function opened(s: Site, name: string, own: boolean) {
  const made = await s.h.post(WORKSPACES, { name })
  expect(made.status, await made.clone().text()).toBe(201)
  const key = ((await made.json()) as { key: string }).key
  const save = async (path: string, content: string) => {
    const saved = await s.h.call(`${V1}/partial-view/${encodeURIComponent(path)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ content }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  if (own) {
    await save('/actions/entries.ts', ACTIONS('workspace'))
    await new WorkspaceFileRepository(s.db).write(
      await workspaceId(s, key),
      'components/content-types/tableBooking.type.ts',
      BOOKING("\n    pets: { type: numeric, name: 'Pets', max: 2 },"),
      'additive',
    )
  }
  return key
}
const workspaceId = async (s: Site, key: string) =>
  (await new WorkspaceRepository(s.db).byKey(key))?.id as number

describe(`an entry stored off the live site (story 743, ${dialectUnderTest})`, () => {
  afterEach(closeAll)

  for (const own of [false, true])
    test(`is the visit's temporary record, wrapped or not, ${own ? "in the workspace's own process" : "by Main's action"}`, async () => {
      const s = await site()
      const key = await opened(s, 'Spring', own)
      const b = await onSite(s, key)
      expect((await b.act('by')).value as unknown).toBe(own ? 'workspace' : 'main')
      const before = s.files()
      const menu = new File(['soup'], 'menu.txt', { type: 'text/plain' })
      const fields = { ...ADA, guests: '4', allergies: 'Nuts', menu, ...(own ? { pets: '1' } : {}) }
      for (const action of ['book', 'bookWrapped']) {
        const answer = await b.act(action, fields)
        expect(answer.ok, JSON.stringify(answer)).toBe(true)
        expect(answer.value.values).toMatchObject({ guests: 4, ...(own ? { pets: 1 } : {}) })
        // On the card by what it is listed under, and none of its answers.
        expect(answer.intercepted).toEqual([{ does: 'Store an entry in Table booking' }])
        const file = answer.value.values.menu as string
        expect(await b.text(file)).toBe('soup')
        expect((await browser(s).fetch(file)).status).toBe(404)
      }
      expect(await s.kept()).toEqual([])
      expect(s.files()).toBe(before)
      const held = await s.held()
      expect(held).toHaveLength(2)
      expect(held[0]).toMatchObject({
        formKey: BOOKING_KEY,
        formAlias: 'tableBooking',
        formName: 'Table booking',
        state: 'submitted',
        pageKey: null,
      })

      // Checked as a real one is, by the workspace's own type.
      const wrong = await b.act('book', { ...ADA, guests: '40', ...(own ? { pets: '3' } : {}) })
      expect(wrong.errors?.map(({ message }) => message)).toEqual([
        'Guests cannot be more than 12',
        ...(own ? ['Pets cannot be more than 2'] : []),
      ])

      const records = (await (await s.h.call(`${WORKSPACES}/${key}/records`)).json()) as {
        items: Array<Record<string, unknown>>
        kinds: unknown[]
      }
      expect(records.kinds).toEqual([{ kind: 'entry', count: 2 }])
      expect(records.items[0]).toMatchObject({
        kind: 'entry',
        name: 'Table booking',
        detail: null,
        state: 'made',
      })
      expect(JSON.stringify(records)).not.toContain('Nuts')
      expect((await s.h.call(`${WORKSPACES}/${key}/records?kind=entry`)).status).toBe(200)

      // A job of an action that is not wrapped is real, so it is not given a temporary entry.
      expect(await b.act('queue', ADA)).toMatchObject({
        ok: false,
        message: "The entry is a temporary record and can't be saved outside this preview.",
      })

      const cleared = await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
      expect(cleared.status).toBe(200)
      expect(await s.held()).toEqual([])
    }, 120_000)

  test('records the page and the language, and counts to the most a type takes', async () => {
    const s = await site()
    const b = await onSite(s, await opened(s, 'Spring', true))
    const shown = await b.send(ADA)
    expect(shown).toContain('Intercepted, not performed')
    expect(shown).toContain('Store an entry in Table booking')
    expect(await s.held()).toMatchObject([{ pageKey: s.contact, culture: 'en-US' }])
    expect((await b.act('sent', { type: 'raffle', ticket: '1' })).ok).toBe(true)
    expect((await b.act('sent', { type: 'raffle', ticket: '2' })).message).toBe(
      'This form is no longer accepting entries.',
    )
    const options = JSON.stringify({ fields: ['email'], name: 'Trade sign-up' })
    const trade = await b.act('sent', { type: 'trader', options, ...ADA })
    expect(trade.intercepted).toEqual([{ does: 'Store an entry in Trade sign-up' }])
    expect(await s.kept()).toEqual([])
  }, 120_000)

  test('in a job, which is no visit’s, it is kept nowhere, and never as a real one', async () => {
    const s = await site()
    const b = await onSite(s, await opened(s, 'Spring', false))
    const { value } = await b.act('later')
    await s.h.server.backgroundJobs.runDue()
    expect((await new JobRepository(s.db).get(value.job as string))?.state).toBe('succeeded')
    expect(await s.kept()).toEqual([])
    expect(await s.held()).toEqual([])
  }, 120_000)

  for (const own of [false, true])
    test(`is real where a rule performs, the action's or the site's, ${own ? "in the workspace's own process" : "by Main's action"}`, async () => {
      const s = await site({
        rule: ({ preview, workspace }) =>
          preview || (workspace !== undefined && workspace !== 'UAT'),
      })
      const uat = await onSite(s, await opened(s, 'UAT', own))
      for (const action of ['book', 'bookWrapped']) {
        const answer = await uat.act(action, ADA)
        expect(answer.ok, JSON.stringify(answer)).toBe(true)
        expect(answer.intercepted).toBeUndefined()
      }
      expect(await s.kept(BOOKING_KEY)).toHaveLength(2)
      const spring = await onSite(s, await opened(s, 'Spring', own))
      expect((await spring.act('book', ADA)).intercepted).toHaveLength(1)
      expect((await spring.act('bookForReal', ADA)).intercepted).toBeUndefined()
      expect(await s.kept(BOOKING_KEY)).toHaveLength(3)
      expect(await s.held()).toHaveLength(1)
    }, 120_000)

  test('a rule that intercepts on the live site keeps it out of the entries, and lists nothing', async () => {
    const s = await site({ rule: () => true })
    const answer = await browser(s).act('book', ADA)
    expect(answer).toMatchObject({ ok: true })
    expect(answer.intercepted).toBeUndefined()
    expect(await s.kept()).toEqual([])
  }, 120_000)

  test('an action being tried keeps it in the store it is handed, and lists it', async () => {
    const s = await site()
    const action = s.h.server.actions()?.byId('entries.book')
    const run = await s.h.server.intercept('entries.book', action as never, formOf(ADA))
    expect(run.intercepted).toEqual([{ does: 'Store an entry in Table booking' }])
    expect(run.scratch.records).toMatchObject([{ kind: 'entry' }])
    expect(await s.kept()).toEqual([])
    expect(await s.held()).toEqual([])
  }, 120_000)
})

describe('the type a definition is, and what its entries are kept under', () => {
  const type = (alias: string, name: string, aliases: string[], key?: string) => ({
    ...(key ? { key } : {}),
    alias,
    name,
    properties: aliases.map((a) => ({ alias: a })),
    tabs: [],
    compositions: [],
  })
  const set = {
    contentTypes: [
      type('one', 'Same', ['a', 'b']),
      type('two', 'Same', ['a']),
      type('three', 'Kept', ['a'], BOOKING_KEY.toUpperCase()),
      type('four', 'Alone', ['a']),
    ],
  } as unknown as SchemaSet
  const found = (said: { key?: string; name: string; properties: string[] }) =>
    typesSaid(set, said).map((one) => one.type.alias)

  test('by its key, else by its name and properties, else by a name no other has', () => {
    expect(found({ key: BOOKING_KEY, name: 'Renamed', properties: [] })).toEqual(['three'])
    expect(found({ name: 'Same', properties: ['a', 'b'] })).toEqual(['one'])
    // Changed since it was loaded: its name still says which.
    expect(found({ name: 'Alone', properties: ['a', 'new'] })).toEqual(['four'])
    expect(found({ name: 'Same', properties: ['c'] })).toEqual([])
    expect(found({ name: 'Kept', properties: ['a'] })).toEqual([])
  })

  test('its key and alias, or a key of the type’s and the name', () => {
    expect(entryFormOf(BOOKING_KEY.toUpperCase(), 'tableBooking')).toEqual({
      key: BOOKING_KEY,
      alias: 'tableBooking',
    })
    const named = entryFormOf(BOOKING_KEY, 'trader', ' Trade sign-up ')
    expect(named.alias).toBe('Trade sign-up')
    // \`form_key\` holds 64 characters.
    expect(named.key.length).toBeLessThanOrEqual(64)
    expect(entryFormOf(BOOKING_KEY, 'trader', 'trade SIGN-UP').key).toBe(named.key)
    expect(entryFormOf(BOOKING_KEY, 'trader', 'Newsletter').key).not.toBe(named.key)
    expect(entryTypeKey(named.key)).toBe(BOOKING_KEY)
    expect(entryTypeKey(BOOKING_KEY)).toBe(BOOKING_KEY)
    expect(entryTypeKey('contactUs')).toBeUndefined()
  })
})
