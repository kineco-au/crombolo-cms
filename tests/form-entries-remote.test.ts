/**
 * Story 243: form entries over the remote protocol, as the command line reaches them: the
 * forms with their counts, a form's entries listed and as CSV, sensitive values hidden
 * without the permission, and entries deleted by id or by what a field holds, on one form or
 * every form, always audited, the back office's deletions too.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FormEntryRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
} from './support/harness.ts'

const CONTACT_KEY = '9c4a7d1e-0243-4b2a-9f31-6d8e2c5a7b40'
const NEWSLETTER_KEY = '9c4a7d1e-1243-4b2a-9f31-6d8e2c5a7b40'

const CONTACT = `[form]
key = "${CONTACT_KEY}"
alias = "contactUs"
name = "Contact us"

[[page]]
caption = "Your details"

  [[page.group]]

    [[page.group.field]]
    alias = "email"
    type = "email"
    caption = "Email address"

    [[page.group.field]]
    alias = "orderNumber"
    type = "shortAnswer"
    caption = "Order number"
    sensitive = true
`

const NEWSLETTER = `[form]
key = "${NEWSLETTER_KEY}"
alias = "newsletter"
name = "Newsletter"

[[page]]
caption = "Sign up"

  [[page.group]]

    [[page.group.field]]
    alias = "email"
    type = "email"
    caption = "Email address"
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

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-entries-remote-'))
  dirs.push(root)
  mkdirSync(join(root, 'schema', 'forms'), { recursive: true })
  mkdirSync(join(root, 'components'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(root, 'schema', 'forms', 'contact-us.toml'), CONTACT)
  writeFileSync(join(root, 'schema', 'forms', 'newsletter.toml'), NEWSLETTER)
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
        access: 'all',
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
      await s.h.call(`${BACKOFFICE}/crombolo/api/forms/${CONTACT_KEY}/entries.csv`)
    ).text()
    expect(csv).toBe(backOffice)
    expect(csv.split('\r\n')).toHaveLength(3)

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
      (await s.h.call(`${BACKOFFICE}/crombolo/api/forms/entries/${left}`, { method: 'DELETE' }))
        .status,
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
})
