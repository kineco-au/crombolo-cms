/**
 * Story 744: entries are kept, listed and opened by their form, whichever way it was made: a
 * component over a type, two over one type, a form's file, a type whose entry no form sent, and
 * one since deleted. A sensitive answer is in no list for anyone, and nowhere at all for someone
 * without *See sensitive answers*, its form or field deleted or not.
 */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { FormPermissions } from '@crombolo/core'
import { AuditLog, type FormEntry, FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { EntryColumn, ShownAnswer } from '../packages/server/src/entry-forms.ts'
import { MediaFileStore } from '../packages/server/src/media-files.ts'
import { entryFormOf } from '../packages/server/src/site-entries.ts'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

setDefaultTimeout(60_000)

const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const BOOKINGS = '9c4a7d1e-0744-4b2a-9f31-6d8e2c5a7b40'
const CALLBACK = '9c4a7d1e-1744-4b2a-9f31-6d8e2c5a7b40'
const TRADER = '9c4a7d1e-2744-4b2a-9f31-6d8e2c5a7b40'
const CONTACT = '9c4a7d1e-3744-4b2a-9f31-6d8e2c5a7b40'

const booking = (fields: string) => `import {
  datePickerWithTime, email, formType, numeric, radiobox, textarea, textstring, upload,
} from '@crombolo/crombolo/schema'

export const tableBooking = formType({
  name: 'Table booking',
  properties: {
${fields}
  },
})
`
const PHONE = `    phone: { type: textstring, name: 'Phone', sensitive: true },`
const FIELDS = `    name: { type: textstring, name: '{#bookings.name}', mandatory: true },
    email: { type: email, name: 'Your email', mandatory: true, sensitive: false },
    more: { type: textarea, name: 'Anything else?' },
    when: { type: datePickerWithTime, name: 'Day and time' },
${PHONE}
    menu: { type: upload, name: 'Menu' },
    passport: { type: upload, name: 'Passport', sensitive: true },
    guests: { type: numeric, name: 'Guests' },
    seat: { type: radiobox, name: 'Seat', choices: ['Window', 'Bar'] },`

const memberForm = (
  name: string,
  fields: string,
) => `import { defineForm } from '@crombolo/crombolo'
import { trader } from '../../schema/member-types/trader.type.ts'

export const ${name.replace(/\W(\w)/g, (_, one: string) => one.toUpperCase())} = defineForm({ name: '${name}', type: trader, fields: [${fields}] })
`

const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/trader.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  key: '${TRADER}',
  name: 'Trader',
  properties: {
    tradingName: { type: textstring, name: 'Trading name' },
    taxNumber: { type: textstring, name: 'Tax number', sensitive: true },
  },
})
`,
  'components/content-types/tableBooking.type.ts': booking(FIELDS),
  'components/content-types/callbackRequest.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const callbackRequest = formType({
  key: '${CALLBACK}',
  name: 'Callback request',
  properties: {
    name: { type: textstring, name: 'Your name' },
    phone: { type: textstring, name: 'Phone', sensitive: true },
  },
})
`,
  'components/forms/tableBookings.tsx': `import { defineForm } from '@crombolo/crombolo'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm({ key: '${BOOKINGS}', name: 'Table bookings', type: tableBooking })
`,
  'components/forms/tradeSignUp.tsx': memberForm(
    'Trade sign-up',
    `'name', 'email', 'password', { property: 'tradingName', caption: 'Your company' }`,
  ),
  'components/forms/newsletter.tsx': memberForm('Newsletter', `'email'`),
  'components/forms/contact.form.ts': `import { form } from '@crombolo/crombolo/schema'

export const contact = form({
  key: '${CONTACT}',
  name: 'Contact us',
  requiresApproval: true,
  pages: [{ groups: [{ fields: [
    { alias: 'email', type: 'email', caption: 'Email address' },
    { alias: 'order', type: 'shortAnswer', caption: 'Order number', sensitive: true },
    { alias: 'message', type: 'longAnswer', caption: 'Message' },
    { alias: 'urgent', type: 'checkbox', caption: 'Urgent' },
  ] }] }],
})
`,
}

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0).reverse()) await h.db.close().catch(() => {})
})
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

async function asGroup(h: Harness, alias: string, permissions: string[]) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections: [],
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: permissions,
    permissions: [],
  })
  if (created.status !== 201) throw new Error(`group ${created.status}: ${await created.text()}`)
  const signed = await signInAsGroup(h, alias, `${alias}@example.com`)
  open.push(signed)
  return signed
}

/** An answer as a form stores it, marked as its field was. */
const answer = (fieldAlias: string, value: string, sensitive = false) => ({
  fieldAlias,
  values: value === '' ? [] : [value],
  sensitive,
})

const ADA = [
  answer('name', 'Ada Lovelace'),
  answer('email', 'ada@example.test'),
  answer('more', 'A long story\nover two lines'),
  answer('when', '2026-12-24T19:00'),
  answer('phone', '0400 111 222', true),
  answer('menu', '/media/aaaa/menu.pdf'),
  answer('passport', '/media/bbbb/passport-ada.pdf', true),
  answer('guests', '2'),
  answer('seat', 'Window'),
]
const SECRETS = /0400|passport-ada|0499|TAX-9|A-1234/

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'entries-by-form-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    },
  })
  open.push(h)
  const { db } = h.server
  await h.post(`${V1}/dictionary`, {
    name: 'bookings.name',
    parent: null,
    translations: [{ isoCode: 'en-US', translation: 'Your name' }],
  })
  const entries = new FormEntryRepository(db)
  const add = (
    formKey: string,
    formAlias: string,
    values: FormEntry['values'],
    culture = 'en-US',
  ) =>
    entries.create({
      formKey,
      formAlias,
      culture,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values,
    })
  const named = entryFormOf(CALLBACK, 'callbackRequest', 'Summer raffle')
  const made = {
    ada: await add(BOOKINGS, 'tableBookings', ADA),
    trade: await add('tradeSignUp', 'tradeSignUp', [
      answer('name', 'Grace Hopper'),
      answer('email', 'grace@example.test'),
      answer('tradingName', 'Hopper Ltd'),
    ]),
    news: await add('newsletter', 'newsletter', [answer('email', 'mary@example.test')], 'es-ES'),
    callback: await add(CALLBACK, 'callbackRequest', [
      answer('name', 'Alan Turing'),
      answer('phone', '0499 999 999', true),
    ]),
    raffle: await add(named.key, named.alias, [answer('name', 'Annie Easley')]),
    member: await add(entryFormOf(TRADER, 'trader', 'Trade fair').key, 'Trade fair', [
      answer('email', 'dorothy@example.test'),
      answer('taxNumber', 'TAX-9', true),
    ]),
    contact: await add(CONTACT, 'contact', [
      answer('email', 'katherine@example.test'),
      answer('order', 'A-1234', true),
      answer('message', 'Hello'),
      answer('urgent', 'true'),
    ]),
  }
  const remote = (by: Harness, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const [read, manage] = [FormPermissions.EntriesRead, FormPermissions.EntriesManage]
  const reviewer = await asGroup(h, 'reviewer', [read, manage])
  const trusted = await asGroup(h, 'trusted', [read, manage, FormPermissions.EntriesSensitive])
  /** The files changed, and read again. */
  const change = async (files: Record<string, string>, gone: string[] = []) => {
    writeFiles(root, files)
    for (const path of gone) rmSync(join(root, path))
    await h.server.snapshots.refresh()
    await Bun.sleep(1100)
  }
  return { h, root, db, entries, add, named, made, remote, reviewer, trusted, change }
}
type Site = Awaited<ReturnType<typeof site>>

interface Listed {
  total: number
  languages?: string[]
  columns?: EntryColumn[]
  items: Array<{ id?: string; key?: string; says?: string; values?: ShownAnswer[] }>
}
type Overview = {
  forms: Array<{ key: string; name: string; entries: number; deleted?: boolean }>
}

const table = (by: Harness, form: string, more = '') =>
  by.json<Listed>(`${INBOX}?kind=entry&show=everything&form=${encodeURIComponent(form)}${more}`)
const opened = (by: Harness, entry: FormEntry) =>
  by.json<{ formName: string; reviewed: boolean; values: ShownAnswer[] }>(
    `${ENTRIES}/entries/${entry.id}`,
  )

/** Every list of entries there is, by what it is called. */
const lists = (s: Site, form: string): Array<[string, (by: Harness) => Promise<Response>]> => {
  const one = encodeURIComponent(form)
  const all = 'show=everything&take=100'
  return [
    ['the table', (by) => by.call(`${INBOX}?kind=entry&${all}&form=${one}`)],
    ['the mixed list', (by) => by.call(`${INBOX}?${all}`)],
    ['the entries', (by) => by.call(`${ENTRIES}/entries?${all}`)],
    ['one form’s', (by) => by.call(`${ENTRIES}/forms/${one}`)],
    ['to review', (by) => by.call(`${ENTRIES}/review`)],
    ['the remote inbox', (by) => s.remote(by, `inbox?${all}`)],
    ['the live side’s table', (by) => s.remote(by, `form-entries-held/entries?${all}&form=${one}`)],
    ['the live side’s list', (by) => s.remote(by, `form-entries-held/entries?${all}`)],
    ['the command’s list', (by) => s.remote(by, 'form-entries/all/list')],
    ['the command’s one form', (by) => s.remote(by, `form-entries/${one}`)],
  ]
}

describe(`one form's entries (${dialectUnderTest}, story 744)`, () => {
  test('are a table of its first four short answers, in its order and its words', async () => {
    const s = await site()
    const found = await table(s.reviewer, BOOKINGS)
    expect(found.columns).toEqual([
      { field: 'name', label: 'Your name', shows: 'text' },
      { field: 'email', label: 'Your email', shows: 'text' },
      { field: 'when', label: 'Day and time', shows: 'time' },
      { field: 'guests', label: 'Guests', shows: 'number' },
    ])
    expect(found.items.map((item) => item.key)).toEqual([s.made.ada.id])
    const held = await (
      await s.remote(s.reviewer, `form-entries-held/entries?show=everything&form=${BOOKINGS}`)
    ).json()
    expect(held.columns).toEqual(found.columns)
    // With every form, no columns: it is the list it was.
    expect(await s.reviewer.json(`${INBOX}?kind=entry&show=everything`)).not.toHaveProperty(
      'columns',
    )
    const contact = await table(s.reviewer, CONTACT)
    expect(contact.columns?.map((column) => column.label)).toEqual(['Email address', 'Urgent'])
  })

  test('open whole, in its order and its words', async () => {
    const s = await site()
    const entry = await opened(s.trusted, s.made.ada)
    expect(entry).toMatchObject({ formName: 'Table bookings', reviewed: false })
    expect(entry.values.map((value) => value.label)).toEqual([
      'Your name',
      'Your email',
      'Anything else?',
      'Day and time',
      'Phone',
      'Menu',
      'Passport',
      'Guests',
      'Seat',
    ])
    expect(await opened(s.trusted, s.made.contact)).toMatchObject({
      formName: 'Contact us',
      reviewed: true,
    })
  })

  test('two forms over one type are apart by their names, and an entry no form sent too', async () => {
    const s = await site()
    const { forms } = await s.reviewer.json<Overview>(ENTRIES)
    expect(forms.map(({ name, entries }) => [name, entries]).sort()).toEqual([
      ['Callback request', 1],
      ['Contact us', 1],
      ['Newsletter', 1],
      ['Summer raffle', 1],
      ['Table bookings', 1],
      ['Trade fair', 1],
      ['Trade sign-up', 1],
    ])
    expect(forms.some((form) => form.deleted)).toBe(false)
    const { made } = s
    for (const [form, entry, columns] of [
      ['tradeSignUp', made.trade, ['Name', 'Email address', 'Your company']],
      ['newsletter', made.news, ['Email address']],
      [CALLBACK, made.callback, ['Your name']],
      [s.named.key, made.raffle, ['Your name']],
      // Of a type that is not a form's, the fields its entries keep.
      [made.member.formKey, made.member, ['Email address']],
    ] as const) {
      const found = await table(s.reviewer, form)
      expect(
        found.items.map((item) => item.key),
        form,
      ).toEqual([entry.id])
      expect(
        found.columns?.map((column) => column.label),
        form,
      ).toEqual([...columns])
      const { formName } = await opened(s.reviewer, entry)
      expect(formName).toBe(forms.find((one) => one.key === form)?.name as string)
      const csv = await (await s.trusted.call(`${ENTRIES}/forms/${form}/csv`)).text()
      expect(csv.split('\r\n'), form).toHaveLength(2)
    }
    const trade = await (await s.reviewer.call(`${ENTRIES}/forms/tradeSignUp/csv`)).text()
    expect(trade.split('\r\n')[0]).toBe('Submitted,State,Spam,Name,Email address,Your company')
    // Named by its alias, its key or its name, over the protocol.
    for (const [named, id] of [
      ['tableBookings', made.ada.id],
      [BOOKINGS, made.ada.id],
      ['trade SIGN-up', made.trade.id],
      ['Summer raffle', made.raffle.id],
      ['callbackRequest', made.callback.id],
    ] as const) {
      const listed = await s.remote(
        s.reviewer,
        `form-entries/all/list?form=${encodeURIComponent(named)}`,
      )
      expect(((await listed.json()) as Listed).items.map((item) => item.id)).toEqual([id])
    }
    expect((await s.remote(s.reviewer, 'form-entries/all/list?form=nothing')).status).toBe(404)
  })

  test('are filtered by state, language and what the answers say, spam apart', async () => {
    const s = await site()
    const second = await s.add(
      BOOKINGS,
      'tableBookings',
      [answer('name', 'Mary Jackson'), answer('guests', '6')],
      'es-ES',
    )
    await s.entries.setSpam(
      (await s.add(BOOKINGS, 'tableBookings', [answer('name', 'A bot')])).id,
      true,
    )
    await s.entries.setState(second.id, 'approved')
    const ids = async (more: string) =>
      (await table(s.reviewer, BOOKINGS, more)).items.map((item) => item.key)
    expect(await ids('')).toEqual([second.id, s.made.ada.id])
    expect(await ids('&state=approved')).toEqual([second.id])
    expect(await ids('&language=es-ES')).toEqual([second.id])
    expect(await ids('&search=lovelace')).toEqual([s.made.ada.id])
    expect(await ids('&includeSpam=true')).toHaveLength(3)
    expect((await table(s.reviewer, BOOKINGS)).languages).toEqual(['en-US', 'es-ES'])
    const asked = await s.remote(
      s.reviewer,
      'form-entries/all/list?language=es-ES&search=jackson&state=approved',
    )
    expect(((await asked.json()) as Listed).items.map((item) => item.id)).toEqual([second.id])
  })

  test('approved, rejected, reopened and deleted, each audited under its form’s name', async () => {
    const s = await site()
    const { id } = s.made.ada
    for (const state of ['approved', 'rejected', 'submitted'])
      expect((await s.reviewer.post(`${ENTRIES}/entries/${id}/state`, { state })).status).toBe(200)
    expect((await s.reviewer.call(`${ENTRIES}/entries/${id}`, { method: 'DELETE' })).status).toBe(
      200,
    )
    expect(await s.entries.byId(id)).toBeUndefined()
    const log = new AuditLog(s.db)
    const { items } = await log.query({ entityKey: id }, { skip: 0, take: 10 })
    expect(items.map((item) => [item.action, item.entityName]).reverse()).toEqual([
      ['Approved form entry', 'Table bookings'],
      ['Rejected form entry', 'Table bookings'],
      ['Reopened form entry', 'Table bookings'],
    ])
    const gone = await log.query({ action: 'Deleted form entries' }, { skip: 0, take: 10 })
    expect(gone.items).toHaveLength(1)
  })
})

describe(`a sensitive answer (${dialectUnderTest}, story 744)`, () => {
  /** What someone with and without the permission finds, wherever an entry is read. */
  async function held(s: Site, entry: FormEntry, form: string, secret: string) {
    for (const [name, read] of lists(s, form))
      for (const [who, by] of [
        ['without', s.reviewer],
        ['with', s.trusted],
      ] as const) {
        const response = await read(by)
        expect(response.status, `${name}, ${who}`).toBe(200)
        expect(await response.text(), `${name}, ${who}`).not.toMatch(SECRETS)
      }
    for (const read of [
      (by: Harness) => by.call(`${ENTRIES}/entries/${entry.id}`),
      (by: Harness) => s.remote(by, `form-entries-held/entries/${entry.id}`),
      (by: Harness) => s.remote(by, `form-entries/entry/${entry.id}`),
    ]) {
      expect(await (await read(s.reviewer)).text()).not.toMatch(SECRETS)
      expect(await (await read(s.trusted)).text()).toContain(secret)
    }
    // Asked for by a site whose reader may not see them.
    const theirs = await s.remote(
      s.trusted,
      `form-entries-held/entries/${entry.id}?sensitive=false`,
    )
    expect(await theirs.text()).not.toMatch(SECRETS)
    for (const [by, total] of [
      [s.reviewer, 0],
      [s.trusted, 1],
    ] as const)
      for (const path of [
        `${INBOX}?kind=entry&show=everything&`,
        `${INBOX}?kind=entry&show=everything&form=${form}&`,
        `${ENTRIES}/forms/${form}?`,
      ]) {
        const found = await by.json<Listed>(`${path}search=${encodeURIComponent(secret)}`)
        expect([found.total, found.items.length], path).toEqual([total, total])
      }
  }

  test('is in no list for anyone, and nowhere for someone without the permission', async () => {
    const s = await site()
    await held(s, s.made.ada, BOOKINGS, '0400 111 222')
    await held(s, s.made.callback, CALLBACK, '0499 999 999')
    await held(s, s.made.member, s.made.member.formKey, 'TAX-9')
    await held(s, s.made.contact, CONTACT, 'A-1234')
    const { values } = await opened(s.reviewer, s.made.ada)
    expect(values.filter((value) => value.redacted).map((value) => value.label)).toEqual([
      'Phone',
      'Passport',
    ])
    for (const [form, secret] of [
      [BOOKINGS, '0400'],
      [CALLBACK, '0499'],
      [s.made.member.formKey, 'TAX-9'],
    ] as const) {
      const refused = await s.reviewer.call(`${ENTRIES}/forms/${form}/csv`)
      expect(refused.status, form).toBe(403)
      expect(await refused.text()).not.toMatch(SECRETS)
      const csv = await s.trusted.call(`${ENTRIES}/forms/${form}/csv`)
      expect(await csv.text(), form).toContain(secret)
    }
  })

  test('is held back once its field, its form or its type is deleted, and the rest shown', async () => {
    const s = await site()
    await s.change({
      'components/content-types/tableBooking.type.ts': booking(FIELDS.replace(PHONE, '')),
    })
    await held(s, s.made.ada, BOOKINGS, '0400 111 222')
    await s.change({}, [
      'components/forms/tableBookings.tsx',
      'components/forms/contact.form.ts',
      'components/content-types/tableBooking.type.ts',
      'components/content-types/callbackRequest.type.ts',
    ])
    await held(s, s.made.ada, BOOKINGS, '0400 111 222')
    await held(s, s.made.callback, CALLBACK, '0499 999 999')
    await held(s, s.made.contact, CONTACT, 'A-1234')

    const { forms } = await s.reviewer.json<Overview>(ENTRIES)
    expect(forms.filter((form) => form.deleted).map((form) => form.name)).toEqual([
      'callbackRequest',
      'contact',
      'Summer raffle',
      'tableBookings',
    ])
    // What was known not to be sensitive is still shown, in the list and in the entry.
    const found = await table(s.reviewer, BOOKINGS)
    expect(found.items[0]?.says).toContain('Ada Lovelace')
    expect(found.columns?.map((column) => column.field)).toEqual([
      'email',
      'guests',
      'name',
      'seat',
    ])
    const { formName, values } = await opened(s.reviewer, s.made.ada)
    expect(formName).toBe('tableBookings')
    expect(values.filter((value) => value.redacted).map((value) => value.fieldAlias)).toEqual([
      'passport',
      'phone',
    ])
    expect((await table(s.reviewer, BOOKINGS, '&search=lovelace')).total).toBe(1)
    expect((await s.trusted.call(`${ENTRIES}/forms/${BOOKINGS}/csv`)).status).toBe(404)
    // Nothing is found by one either.
    const where = (value: string) => ({
      form: 'tableBookings',
      where: [{ field: 'phone', value }],
      dryRun: true,
    })
    const refused = await s.remote(s.reviewer, 'form-entries/delete', where('0400 111 222'))
    expect(refused.status).toBe(403)
    const nobody = await s.remote(s.reviewer, 'form-entries/delete', where('nobody'))
    expect(await nobody.text()).toBe(await refused.text())
    const allowed = await s.remote(s.trusted, 'form-entries/delete', where('0400 111 222'))
    expect(((await allowed.json()) as { deleted: unknown[] }).deleted).toHaveLength(1)
  })

  test('is one whose field was marked since, and stays one whose field was unmarked', async () => {
    const s = await site()
    await s.change({
      'components/content-types/tableBooking.type.ts': booking(
        FIELDS.replace(
          "name: 'Your email', mandatory: true, sensitive: false",
          "name: 'Your email', sensitive: true",
        ).replace("name: 'Phone', sensitive: true", "name: 'Phone'"),
      ),
    })
    const { values } = await opened(s.reviewer, s.made.ada)
    expect(values.filter((value) => value.redacted).map((value) => value.fieldAlias)).toEqual([
      'email',
      'phone',
      'passport',
    ])
    for (const [, read] of lists(s, BOOKINGS))
      expect(await (await read(s.trusted)).text()).not.toMatch(/ada@example|0400/)
    for (const search of ['ada@example', '0400'])
      expect((await table(s.reviewer, BOOKINGS, `&search=${search}`)).total).toBe(0)
    const found = await table(s.trusted, BOOKINGS)
    expect(found.columns?.map((column) => column.field)).toEqual([
      'name',
      'when',
      'phone',
      'guests',
    ])
    // In its field's column now, but not that answer.
    expect(found.items[0]?.values?.find((value) => value.fieldAlias === 'phone')).toMatchObject({
      values: [],
      redacted: true,
    })
    expect((await s.reviewer.call(`${ENTRIES}/forms/${BOOKINGS}/csv`)).status).toBe(403)
    const byPhone = await s.remote(s.reviewer, 'form-entries/delete', {
      form: 'tableBookings',
      where: [{ field: 'phone', value: 'nobody' }],
      dryRun: true,
    })
    expect(byPhone.status).toBe(403)
  })

  test('of an entry from before the mark is judged by its form, and withheld once that is gone', async () => {
    const s = await site()
    const before = await s.add(BOOKINGS, 'tableBookings', [
      { fieldAlias: 'name', values: ['Joan Clarke'] },
      { fieldAlias: 'phone', values: ['0400 333 444'] },
    ])
    expect((await s.entries.byId(before.id))?.values[0]).not.toHaveProperty('sensitive')
    const shown = async () =>
      (await opened(s.reviewer, before)).values.map((value) => [value.fieldAlias, value.redacted])
    expect(await shown()).toEqual([
      ['name', false],
      ['phone', true],
    ])
    await s.change({}, ['components/forms/tableBookings.tsx'])
    expect(await shown()).toEqual([
      ['name', true],
      ['phone', true],
    ])
    expect((await table(s.reviewer, BOOKINGS, '&search=clarke')).total).toBe(0)
    expect((await table(s.trusted, BOOKINGS, '&search=clarke')).total).toBe(1)
    // In a list, not even to someone who may see it.
    expect(JSON.stringify(await table(s.trusted, BOOKINGS))).not.toContain('Clarke')
  })

  test('is not given as a file by its address, nor listed among the files received', async () => {
    const s = await site()
    const store = new MediaFileStore(join(s.root, 'media'))
    const placed = async (name: string) => {
      const id = crypto.randomUUID()
      await store.saveTemporary(id, new File([`the ${name}`], name))
      return (await store.place(id))?.src as string
    }
    const [menu, passport] = [await placed('menu.txt'), await placed('passport.txt')]
    const entry = await s.add(BOOKINGS, 'tableBookings', [
      answer('name', menu),
      answer('menu', menu),
      answer('passport', passport, true),
    ])
    const file = (by: Harness, src: string) =>
      by.call(`${ENTRIES}/entries/${entry.id}/file?src=${encodeURIComponent(src)}`)
    expect(await (await file(s.reviewer, menu)).text()).toBe('the menu.txt')
    expect((await file(s.reviewer, passport)).status).toBe(404)
    expect(await (await file(s.trusted, passport)).text()).toBe('the passport.txt')
    const received = async (by: Harness) =>
      JSON.stringify(await (await s.remote(by, `received/files?form=${BOOKINGS}`)).json())
    expect(await received(s.reviewer)).toContain('menu.txt')
    expect(await received(s.reviewer)).not.toContain('passport')
    await s.change({}, ['components/forms/tableBookings.tsx'])
    // A deleted form says no longer which answers were files, so none is served by its address.
    expect((await file(s.reviewer, menu)).status).toBe(404)
  })
})
