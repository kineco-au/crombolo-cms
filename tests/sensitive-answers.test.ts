/**
 * Story 758: a sensitive answer is held back from someone without *See sensitive answers* on
 * every way in: a search finds no entry by it, nor by an answer whose form or field is gone,
 * and both read withheld. With the permission nothing is held back.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { FormPermissions } from '@crombolo/core'
import { AuditLog, type FormEntry, FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { MediaFileStore } from '../packages/server/src/media-files.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { type FormField, formFiles } from './support/site-forms.ts'

const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const INBOX = `${BACKOFFICE}/crombolo/api/inbox`
const CLINIC = '9c4a7d1e-0758-4b2a-9f31-6d8e2c5a7b40'
const SURVEY = '9c4a7d1e-1758-4b2a-9f31-6d8e2c5a7b40'

const formFile = (name: string, key: string, fields: FormField[]) =>
  formFiles(name, { key, name, reviewed: true, fields })

const EMAIL: FormField = ['email', 'email', 'Email']
const NICKNAME: FormField = ['nickname', 'textstring', 'Nickname']
const CLINIC_FIELDS: FormField[] = [
  EMAIL,
  ['phone', 'textstring', 'Phone', 'sensitive: true'],
  ['condition', 'textstring', 'Condition', 'sensitive: true'],
  ['cv', 'upload', 'CV'],
  ['passport', 'upload', 'Passport', 'sensitive: true'],
]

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

/**
 * Two forms with an entry each, one person who may review entries and one who may see sensitive
 * answers too. `forget` takes the clinic form's nickname field and the survey form away.
 */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'sensitive-answers-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    ...formFile('clinic', CLINIC, [...CLINIC_FIELDS, NICKNAME]),
    ...formFile('survey', SURVEY, [EMAIL, NICKNAME]),
  })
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
  const entries = new FormEntryRepository(h.server.db)
  const add = (formKey: string, formAlias: string, values: FormEntry['values']) =>
    entries.create({
      formKey,
      formAlias,
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values,
    })
  const jo = await add(CLINIC, 'clinic', [
    { fieldAlias: 'email', values: ['jo@example.com'] },
    { fieldAlias: 'phone', values: ['0400 111 222'] },
    { fieldAlias: 'condition', values: ['k-17'], labels: ['Asthma'] },
    { fieldAlias: 'cv', values: ['/media/aaaa/cv-jo.txt'] },
    { fieldAlias: 'passport', values: ['/media/bbbb/passport-jo.txt'] },
    { fieldAlias: 'nickname', values: ['Bluebell'] },
  ])
  const sam = await add(SURVEY, 'survey', [
    { fieldAlias: 'email', values: ['sam@example.com'] },
    { fieldAlias: 'nickname', values: ['Foxglove'] },
  ])
  const forget = async () => {
    writeFiles(root, formFile('clinic', CLINIC, CLINIC_FIELDS))
    rmSync(join(root, 'components/forms/survey.tsx'))
    await h.server.snapshots.refresh()
    // The forms are read again once a second has passed.
    await Bun.sleep(1100)
  }
  const remote = (by: Harness, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const reader = await asGroup(h, 'reader', [FormPermissions.EntriesRead])
  const trusted = await asGroup(h, 'trusted', [
    FormPermissions.EntriesRead,
    FormPermissions.EntriesManage,
    FormPermissions.EntriesSensitive,
  ])

  /** What each list that searches finds, by the address it was asked at. */
  const found = async (by: Harness, text: string, extra = '') => {
    const search = `search=${encodeURIComponent(text)}`
    const out: Record<string, string[]> = {}
    const read = async (name: string, response: Promise<Response>) => {
      const answered = await response
      expect(answered.status, `${name} ${text}`).toBe(200)
      const { total, items } = (await answered.json()) as {
        total: number
        items: Array<{ id?: string; key?: string }>
      }
      const ids = items.map((item) => (item.id ?? item.key) as string)
      expect(total, `${name} ${text}: the total`).toBe(ids.length)
      out[name] = ids
    }
    for (const form of [CLINIC, SURVEY]) {
      await read(`form ${form}`, by.call(`${ENTRIES}/forms/${form}?${search}`))
      await read(
        `entries of ${form}`,
        by.call(`${ENTRIES}/entries?show=everything&form=${form}&${search}`),
      )
      await read(
        `held form ${form}`,
        remote(by, `form-entries-held/forms/${form}?${search}${extra}`),
      )
    }
    await read('entries', by.call(`${ENTRIES}/entries?show=everything&${search}`))
    await read('inbox', by.call(`${INBOX}?show=everything&kind=entry&${search}`))
    await read('remote inbox', remote(by, `inbox?show=everything&kind=entry&${search}`))
    await read(
      'held entries',
      remote(by, `form-entries-held/entries?show=everything&${search}${extra}`),
    )
    return out
  }
  return { h, root, entries, add, jo, sam, forget, remote, reader, trusted, found }
}

type Shown = {
  id: string
  says?: string
  values: Array<{ fieldAlias: string; values: string[]; labels?: string[]; redacted: boolean }>
}

/** The addresses that found the entry, and those that could have. */
const finding = (found: Record<string, string[]>, id: string) =>
  Object.keys(found).filter((name) => found[name]?.includes(id))

describe(`a search by someone without See sensitive answers (${dialectUnderTest}, story 758)`, () => {
  test('finds no entry by a sensitive answer or its label, and the total says nothing', async () => {
    const s = await site()
    for (const text of ['0400', '111 222', 'k-17', 'asthma', 'passport-jo']) {
      expect(finding(await s.found(s.reader, text), s.jo.id), text).toEqual([])
      expect(finding(await s.found(s.trusted, text), s.jo.id).length, text).toBe(7)
    }
    // What anyone who reads entries may see is found as before.
    for (const text of ['JO@example', 'bluebell', 'cv-jo'])
      expect(finding(await s.found(s.reader, text), s.jo.id).length, text).toBe(7)
  }, 60_000)

  test('nor by an answer whose form or field is gone', async () => {
    const s = await site()
    await s.forget()
    for (const [text, id] of [
      ['bluebell', s.jo.id],
      ['foxglove', s.sam.id],
      ['sam@example.com', s.sam.id],
    ] as const) {
      expect(finding(await s.found(s.reader, text), id), text).toEqual([])
      expect(finding(await s.found(s.trusted, text), id).length, text).toBe(7)
    }
    expect(finding(await s.found(s.reader, 'jo@example.com'), s.jo.id).length).toBe(7)
  }, 60_000)

  test('nor through another site’s account that asks for none', async () => {
    const s = await site()
    await s.forget()
    for (const text of ['0400', 'asthma', 'bluebell', 'foxglove']) {
      const found = await s.found(s.h, text, '&sensitive=false')
      const held = Object.keys(found).filter((name) => name.startsWith('held'))
      expect(held).toHaveLength(3)
      for (const name of held) expect(found[name], `${name} ${text}`).toEqual([])
    }
  }, 60_000)
})

describe(`an answer whose form or field is gone (${dialectUnderTest}, story 758)`, () => {
  test('is withheld from someone without the permission wherever an entry is read, and shown with it', async () => {
    const s = await site()
    await s.forget()
    const everything = 'show=everything&take=100'
    const reads: Array<[string, (by: Harness) => Promise<Response>]> = [
      ['the clinic entry', (by) => by.call(`${ENTRIES}/entries/${s.jo.id}`)],
      ['the survey entry', (by) => by.call(`${ENTRIES}/entries/${s.sam.id}`)],
      ['to review', (by) => by.call(`${ENTRIES}/review`)],
      ['the clinic form', (by) => by.call(`${ENTRIES}/forms/${CLINIC}`)],
      ['the survey form', (by) => by.call(`${ENTRIES}/forms/${SURVEY}`)],
      ['every entry', (by) => by.call(`${ENTRIES}/entries?${everything}`)],
      ['the remote’s clinic form', (by) => s.remote(by, 'form-entries/clinic')],
      ['held, the clinic entry', (by) => s.remote(by, `form-entries-held/entries/${s.jo.id}`)],
      ['held, the survey entry', (by) => s.remote(by, `form-entries-held/entries/${s.sam.id}`)],
      ['held, every entry', (by) => s.remote(by, `form-entries-held/entries?${everything}`)],
    ]
    const secrets = ['Bluebell', 'Foxglove', 'sam@example.com', '0400 ', 'k-17', 'Asthma']
    // What each answer is, is read in an entry opened alone: a list says it to nobody (story 744).
    const opened = ['the clinic entry', 'the survey entry', 'held, the clinic entry']
    opened.push('held, the survey entry')
    for (const [name, read] of reads) {
      const text = await (await read(s.reader)).text()
      for (const secret of [...secrets, 'passport-jo'])
        expect(text, `${name} to a reader`).not.toContain(secret)
      const shown = await (await read(s.trusted)).text()
      const whole = opened.includes(name)
      expect(
        secrets.some((secret) => shown.includes(secret)),
        `${name} to someone who may see them`,
      ).toBe(whole)
      expect(shown.includes('"redacted":true'), name).toBe(!whole)
    }
    const entry = await s.reader.json<Shown>(`${ENTRIES}/entries/${s.jo.id}`)
    expect(entry.values.map((v) => [v.fieldAlias, v.redacted]).sort()).toEqual([
      ['condition', true],
      ['cv', false],
      ['email', false],
      ['nickname', true],
      ['passport', true],
      ['phone', true],
    ])
    // The lists' line of what an entry says, too.
    for (const read of [
      () => s.reader.call(`${INBOX}?${everything}`),
      () => s.remote(s.reader, `inbox?${everything}`),
    ]) {
      const { items } = (await (await read()).json()) as { items: Array<{ says: string }> }
      expect(items.map((item) => item.says).sort()).toEqual(['', 'jo@example.com'])
    }
  }, 60_000)
})

describe(`the other ways to a sensitive answer (${dialectUnderTest}, story 758)`, () => {
  test('a sensitive field’s file is not given by its address, nor said to be there', async () => {
    const s = await site()
    const store = new MediaFileStore(join(s.root, 'media'))
    const placed = async (name: string) => {
      const id = crypto.randomUUID()
      await store.saveTemporary(id, new File([`the ${name}`], name))
      return (await store.place(id))?.src as string
    }
    const [passport, cv] = [await placed('passport.txt'), await placed('cv.txt')]
    const sent = await s.add(CLINIC, 'clinic', [
      { fieldAlias: 'cv', values: [cv] },
      { fieldAlias: 'passport', values: [passport] },
    ])
    const file = (by: Harness, src: string) =>
      by.call(`${ENTRIES}/entries/${sent.id}/file?src=${encodeURIComponent(src)}`)
    const held = (src: string) =>
      s.remote(
        s.h,
        `form-entries-held/entries/${sent.id}/file?sensitive=false&src=${encodeURIComponent(src)}`,
      )
    const none = await file(s.reader, '/media/bbbb/nobody.txt')
    expect(none.status).toBe(404)
    const said = await none.text()
    for (const refused of [await file(s.reader, passport), await held(passport)]) {
      expect(refused.status).toBe(404)
      expect(await refused.text()).toBe(said)
    }
    expect(await (await file(s.trusted, passport)).text()).toBe('the passport.txt')
    expect(await (await file(s.reader, cv)).text()).toBe('the cv.txt')
    expect(await (await held(cv)).text()).toBe('the cv.txt')
  }, 30_000)

  test('deleting by what a sensitive or deleted field holds needs the permission, a dry run too', async () => {
    const s = await site()
    await s.forget()
    const where = (field: string, value: string) => ({ where: [{ field, value }], dryRun: true })
    for (const target of [
      { form: 'clinic', ...where('phone', '0400 111 222') },
      { form: 'clinic', ...where('Phone', '0400 111 222') },
      { form: 'clinic', ...where('nickname', 'Bluebell') },
      { allForms: true, ...where('phone', '0400 111 222') },
    ]) {
      const asked = JSON.stringify(target)
      const refused = await s.remote(s.reader, 'form-entries/delete', target)
      expect(refused.status, asked).toBe(403)
      const said = await refused.text()
      expect(JSON.parse(said), asked).toMatchObject({
        title: 'You may not delete form entries without seeing sensitive answers here',
      })
      // The refusal is the same whether or not an entry holds it.
      const nobodys = { ...target, where: [{ ...target.where[0], value: 'nobody' }] }
      expect(await (await s.remote(s.reader, 'form-entries/delete', nobodys)).text()).toBe(said)
      const allowed = await s.remote(s.trusted, 'form-entries/delete', target)
      expect(allowed.status, asked).toBe(200)
      expect(((await allowed.json()) as { deleted: unknown[] }).deleted, asked).toHaveLength(1)
    }
    const byEmail = await s.remote(s.trusted, 'form-entries/delete', {
      allForms: true,
      ...where('email', 'jo@example.com'),
    })
    expect(((await byEmail.json()) as { deleted: unknown[] }).deleted).toHaveLength(1)
    expect(await s.entries.byId(s.jo.id)).toBeDefined()
    const logged = await new AuditLog(s.h.server.db).query(
      { action: 'Deleted form entries' },
      { skip: 0, take: 10 },
    )
    expect(logged.total).toBe(0)
  }, 30_000)

  test('entries are reviewed, deleted and added by nobody who may not see them, on any route (854)', async () => {
    const s = await site()
    // Reviewing alone, as a group of the release before holds it.
    const half = await asGroup(s.h, 'half', [FormPermissions.EntriesRead])
    const { key } = await s.h.server.db.q
      .selectFrom('user_group')
      .select('key')
      .where('alias', '=', 'half')
      .executeTakeFirstOrThrow()
    await s.h.server.db.q
      .insertInto('user_group_permission')
      .values({ user_group_key: key, permission: FormPermissions.EntriesManage } as never)
      .execute()
    const at = `entries/${s.jo.id}`
    const held = 'form-entries-held'
    const state = { state: 'approved' }
    const one = { ids: [s.jo.id] }
    for (const by of [s.reader, half]) {
      const answers: Array<[string, Response]> = [
        ['approve', await by.post(`${ENTRIES}/${at}/state`, state)],
        ['retry', await by.post(`${ENTRIES}/${at}/retry`, {})],
        ['delete', await by.call(`${ENTRIES}/${at}`, { method: 'DELETE' })],
        ['remote approve', await s.remote(by, 'form-entries/state', { ...one, ...state })],
        ['remote retry', await s.remote(by, 'form-entries/retry', one)],
        ['remote delete', await s.remote(by, 'form-entries/delete', one)],
        ['remote add', await s.remote(by, 'form-entries/add', { entries: [] })],
        ['live approve', await s.remote(by, `${held}/${at}/state`, state)],
        ['live retry', await s.remote(by, `${held}/${at}/retry`, {})],
      ]
      for (const [what, answer] of answers) {
        expect(answer.status, what).toBe(403)
        expect(await answer.text(), what).toContain('seeing sensitive answers')
      }
    }
    expect((await s.entries.byId(s.jo.id))?.state).toBe('submitted')
    // Another copy's reader who may not see them here reviews none, whatever this account may.
    const asked = `${held}/${at}/state?sensitive=false`
    expect((await s.remote(s.trusted, asked, state)).status).toBe(403)
    expect((await s.trusted.post(`${ENTRIES}/${at}/state`, state)).status).toBe(200)
  }, 30_000)

  test('a CSV is refused with a sensitive field, and has no column for one that is gone', async () => {
    const s = await site()
    await s.add(SURVEY, 'survey', [
      { fieldAlias: 'email', values: ['ana@example.com'] },
      { fieldAlias: 'phone', values: ['0499 999 999'] },
    ])
    for (const read of [
      (form: string) => s.reader.call(`${ENTRIES}/forms/${form}/csv`),
      (form: string) => s.remote(s.reader, `form-entries-held/forms/${form}/csv`),
    ]) {
      const refused = await read(CLINIC)
      expect(refused.status).toBe(403)
      expect(await refused.text()).not.toContain('0400 ')
      const csv = await (await read(SURVEY)).text()
      expect(csv).toContain('ana@example.com')
      expect(csv).not.toContain('0499 ')
    }
    await s.forget()
    expect((await s.reader.call(`${ENTRIES}/forms/${SURVEY}/csv`)).status).toBe(404)
  }, 30_000)
})

describe(`the search in SQL (${dialectUnderTest}, story 758)`, () => {
  test('takes a site with thousands of forms, and finds by the fields named alone', async () => {
    const s = await site()
    const searchable = new Map<string, readonly string[]>()
    for (let form = 0; form < 3000; form++)
      searchable.set(
        crypto.randomUUID(),
        Array.from({ length: 15 }, (_, field) => `field${field}`),
      )
    expect((await s.entries.list({ search: 'jo@', searchable: { open: searchable } })).total).toBe(
      0,
    )
    searchable.set(CLINIC, ['email'])
    expect((await s.entries.list({ search: 'jo@', searchable: { open: searchable } })).total).toBe(
      1,
    )
    expect((await s.entries.list({ search: '0400', searchable: { open: searchable } })).total).toBe(
      0,
    )
    expect((await s.entries.list({ search: '0400' })).total).toBe(1)
    expect((await s.entries.list({ search: 'jo@', searchable: { open: new Map() } })).total).toBe(0)
    // Its fields' names are its own: another form's do not count for it.
    searchable.set(CLINIC, [])
    searchable.set(SURVEY, ['email'])
    expect(
      (await s.entries.list({ search: '@example.com', searchable: { open: searchable } })).items,
    ).toEqual([expect.objectContaining({ id: s.sam.id })])
    expect(
      (await s.entries.list({ formKey: CLINIC, search: '@', searchable: { open: searchable } }))
        .total,
    ).toBe(0)
  }, 30_000)
})
