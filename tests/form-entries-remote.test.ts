/**
 * Story 243: form entries over the remote protocol, as the command line reaches them: the
 * forms with their counts, a form's entries listed and as CSV, sensitive values hidden
 * without the permission, and entries deleted by id or by what a field holds, on one form or
 * every form, always audited, the back office's deletions too.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { AuditLog, FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH, REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

const CONTACT_KEY = '9c4a7d1e-0243-4b2a-9f31-6d8e2c5a7b40'
const NEWSLETTER_KEY = '9c4a7d1e-1243-4b2a-9f31-6d8e2c5a7b40'

const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${CONTACT_KEY}',
  name: 'Contact us',
  pages: [
    {
      caption: 'Your details',
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email address' },
            { alias: 'orderNumber', type: 'shortAnswer', caption: 'Order number', sensitive: true },
          ],
        },
      ],
    },
  ],
})
`

const NEWSLETTER = `import { form } from '@crombolo/crombolo/schema'

export const newsletter = form({
  key: '${NEWSLETTER_KEY}',
  name: 'Newsletter',
  pages: [
    {
      caption: 'Sign up',
      groups: [{ fields: [{ alias: 'email', type: 'email', caption: 'Email address' }] }],
    },
  ],
})
`

const SIGN_UP = `import { email, formType } from '@crombolo/crombolo/schema'

export const signUp = formType({
  name: 'Sign up',
  properties: { email: { type: email, name: 'Email', mandatory: true } },
})
`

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

async function site(access: 'all' | 'read' = 'all') {
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-entries-remote-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/forms/contactUs.form.ts': CONTACT,
    'components/forms/newsletter.form.ts': NEWSLETTER,
    'components/content-types/signUp.type.ts': SIGN_UP,
  })
  mkdirSync(join(root, 'components'), { recursive: true })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access,
      },
    },
  })
  open.push(h)
  const entries = new FormEntryRepository(h.server.db)
  const add = (formKey: string, formAlias: string, email: string, order?: string) =>
    entries.create({
      formKey,
      formAlias,
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [
        { fieldAlias: 'email', values: [email] },
        ...(order ? [{ fieldAlias: 'orderNumber', values: [order] }] : []),
      ],
    })
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  return { h, entries, add, remote }
}

describe(`form entries over the remote protocol (${dialectUnderTest}, story 243)`, () => {
  test('the forms counted, a form listed and as the back office’s CSV, sensitive values hidden', async () => {
    const s = await site()
    await s.add(CONTACT_KEY, 'contactUs', 'jo@example.com', 'A-1')
    await s.add(CONTACT_KEY, 'contactUs', 'sam@example.com', 'A-2')
    await s.add(NEWSLETTER_KEY, 'newsletter', 'jo@example.com')
    const forms = (await (await s.remote(s.h, 'GET', 'form-entries/forms')).json()) as {
      items: Array<{ alias: string; entries: number }>
    }
    expect(forms.items.map((f) => [f.alias, f.entries]).sort()).toEqual([
      ['contactUs', 2],
      ['newsletter', 1],
    ])
    const listed = (await (await s.remote(s.h, 'GET', 'form-entries/contactUs')).json()) as {
      total: number
      items: Array<{ values: Array<{ fieldAlias: string; redacted: boolean }> }>
    }
    expect(listed.total).toBe(2)
    const csv = await (await s.remote(s.h, 'GET', 'form-entries/contactUs/csv')).text()
    const backOffice = await (
      await s.h.call(`${BACKOFFICE}/crombolo/api/form-entries/forms/${CONTACT_KEY}/csv`)
    ).text()
    expect(csv).toBe(backOffice)
    expect(csv.split('\r\n')).toHaveLength(3)

    // Story 749: by the page they were sent from, one there is none of refused.
    const total = async (query: string) =>
      (
        (await (await s.remote(s.h, 'GET', `form-entries/all/list?${query}`)).json()) as {
          total: number
        }
      ).total
    expect(await total('sentFrom=none')).toBe(3)
    expect(await total(`sentFrom=${CONTACT_KEY}`)).toBe(0)
    expect((await s.remote(s.h, 'GET', 'form-entries/all/list?sentFrom=/Nowhere')).status).toBe(404)

    // An editor may read entries, and not their sensitive values.
    const editor = await signInAsGroup(s.h, 'editor', 'editor-243@example.com')
    open.push(editor)
    const theirs = await s.remote(editor, 'GET', 'form-entries/contactUs')
    expect(theirs.status).toBe(200)
    const seen = (await theirs.json()) as {
      items: Array<{ values: Array<{ fieldAlias: string; redacted: boolean }> }>
    }
    expect(seen.items[0]?.values.find((v) => v.fieldAlias === 'orderNumber')?.redacted).toBe(true)
    // A CSV that would leave a sensitive column blank is refused, as the back office refuses it.
    expect((await s.remote(editor, 'GET', 'form-entries/contactUs/csv')).status).toBe(403)
  })

  test('deleted by id, by a field on one form and across forms, a dry run first, audited', async () => {
    const s = await site()
    const one = await s.add(CONTACT_KEY, 'contactUs', 'jo@example.com', 'A-1')
    await s.add(CONTACT_KEY, 'contactUs', 'sam@example.com', 'A-2')
    await s.add(NEWSLETTER_KEY, 'newsletter', ' JO@example.com ')
    const dry = (await (
      await s.remote(s.h, 'POST', 'form-entries/delete', {
        allForms: true,
        where: [{ field: 'email', value: 'jo@example.com' }],
        dryRun: true,
      })
    ).json()) as { deleted: Array<{ id: string; form: string }> }
    expect(dry.deleted.map((d) => d.form).sort()).toEqual(['contactUs', 'newsletter'])
    expect(await s.entries.count(CONTACT_KEY)).toBe(2)

    const byField = (await (
      await s.remote(s.h, 'POST', 'form-entries/delete', {
        form: 'newsletter',
        where: [{ field: 'email', value: 'jo@example.com' }],
      })
    ).json()) as { deleted: unknown[] }
    expect(byField.deleted).toHaveLength(1)
    const byId = await s.remote(s.h, 'POST', 'form-entries/delete', { ids: [one.id] })
    expect(byId.status).toBe(200)
    expect(await s.entries.count(CONTACT_KEY)).toBe(1)
    const unknown = await s.remote(s.h, 'POST', 'form-entries/delete', { ids: [one.id] })
    expect(unknown.status).toBe(404)
    expect((await s.remote(s.h, 'POST', 'form-entries/delete', {})).status).toBe(400)

    // The back office's own delete is audited too.
    const left = (await s.entries.list({ formKey: CONTACT_KEY })).items[0]?.id as string
    expect(
      (
        await s.h.call(`${BACKOFFICE}/crombolo/api/form-entries/entries/${left}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(200)
    const audited = await s.h.server.db.q
      .selectFrom('audit_entry')
      .select(['detail', 'entity_type'])
      .where('action', '=', 'Deleted form entries')
      .execute()
    expect(audited).toHaveLength(3)
    expect(audited.every((a) => a.entity_type === 'FormEntry')).toBe(true)
    expect(audited.map((a) => a.detail).join(' ')).not.toContain('jo@example.com')
  })

  test('without the permission to manage entries, nothing is deleted', async () => {
    const s = await site()
    const entry = await s.add(CONTACT_KEY, 'contactUs', 'jo@example.com')
    const writer = await signInAsGroup(s.h, 'writer', 'writer-243@example.com')
    open.push(writer)
    const refused = await s.remote(writer, 'POST', 'form-entries/delete', { ids: [entry.id] })
    expect(refused.status).toBe(403)
    expect(await s.entries.byId(entry.id)).toBeDefined()
  })

  test('approved and rejected by id, each audited, the missing ones named (story 542)', async () => {
    const s = await site()
    const discovery = (await (
      await s.h.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain('form-entry-decisions')
    const one = await s.add(CONTACT_KEY, 'contactUs', 'jo@example.com')
    const two = await s.add(NEWSLETTER_KEY, 'newsletter', 'sam@example.com')
    const gone = '11111111-1111-4111-8111-111111111111'

    const approved = await s.remote(s.h, 'POST', 'form-entries/state', {
      ids: [one.id, gone],
      state: 'approved',
    })
    expect(approved.status).toBe(200)
    expect(await approved.json()).toEqual({
      decided: [{ id: one.id, state: 'approved' }],
      missing: [gone],
    })
    const rejected = (await (
      await s.remote(s.h, 'POST', 'form-entries/state', { ids: [two.id], state: 'rejected' })
    ).json()) as { decided: Array<{ id: string; state: string }> }
    expect(rejected.decided).toEqual([{ id: two.id, state: 'rejected' }])
    expect((await s.entries.byId(one.id))?.state).toBe('approved')
    expect((await s.entries.byId(two.id))?.state).toBe('rejected')

    const log = new AuditLog(s.h.server.db)
    const of = async (key: string) =>
      (await log.query({ entityKey: key }, { skip: 0, take: 10 })).items.map((e) => [
        e.action,
        e.category,
        e.entityType,
      ])
    expect(await of(one.id)).toEqual([['Approved form entry', 'content', 'FormEntry']])
    expect(await of(two.id)).toEqual([['Rejected form entry', 'content', 'FormEntry']])

    // Only approved or rejected, and only named entries.
    for (const body of [{ ids: [one.id], state: 'submitted' }, { state: 'approved' }, {}])
      expect((await s.remote(s.h, 'POST', 'form-entries/state', body)).status).toBe(400)
    expect((await s.remote(s.h, 'GET', 'form-entries/state')).status).toBe(405)
  })

  test('deciding needs the permission to review entries', async () => {
    const s = await site()
    const entry = await s.add(CONTACT_KEY, 'contactUs', 'jo@example.com')
    const writer = await signInAsGroup(s.h, 'writer', 'writer-542@example.com')
    open.push(writer)
    const refused = await s.remote(writer, 'POST', 'form-entries/state', {
      ids: [entry.id],
      state: 'approved',
    })
    expect(refused.status).toBe(403)
    expect((await s.entries.byId(entry.id))?.state).toBe('submitted')
  })

  test('one added, under the permission and the access level that reviewing needs (story 743)', async () => {
    const s = await site()
    const add = (by: Harness, body: unknown) => s.remote(by, 'POST', 'form-entries/add', body)
    const signUp = { type: 'signUp', answers: [['email', 'jo@example.com']] }
    const made = await add(s.h, signUp)
    expect(made.status, await made.clone().text()).toBe(201)
    const { entry } = (await made.json()) as { entry: { id: string } }
    expect(await s.entries.byId(entry.id)).toMatchObject({ formAlias: 'signUp' })

    for (const [body, status, code] of [
      [{ ...signUp, answers: [['email', 'jo']] }, 422, 'invalid'],
      [{ ...signUp, type: 'nothing' }, 404, 'not-found'],
      [{ ...signUp, answers: { email: 'jo@example.com' } }, 400, 'bad-request'],
      [{ ...signUp, answers: [['email', { name: 'x.txt' }]] }, 400, 'bad-request'],
      [{ answers: [] }, 400, 'bad-request'],
    ] as const) {
      const refused = await add(s.h, body)
      expect(refused.status, JSON.stringify(body)).toBe(status)
      expect(await refused.json()).toMatchObject({ code })
    }
    const writer = await signInAsGroup(s.h, 'writer', 'writer-743@example.com')
    open.push(writer)
    expect((await add(writer, signUp)).status).toBe(403)
    const reading = await site('read')
    const refused = await reading.remote(reading.h, 'POST', 'form-entries/add', signUp)
    expect(refused.status).toBe(403)
    expect((await reading.entries.list({})).total).toBe(0)
  })
})
