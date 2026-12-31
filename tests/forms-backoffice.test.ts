/**
 * Forms in the back office (`docs/forms.md`): who may change one (Structure and Code) and who may
 * read its entries (the Form entries verbs, story 542), the CSV export, and the browser script.
 *
 * An entry reader acts on entries and cannot change a form or see a sensitive answer, and a CSV
 * with a sensitive column refuses rather than exporting blanks.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  FormPermissions,
  INBOX_SECTION,
  RETIRED_SECTIONS,
  SECTION_ALIASES,
  toSectionAliases,
} from '@crombolo/core'
import { FormEntryRepository } from '@crombolo/data'
import { FORM_SCRIPT, FORM_SCRIPT_PATH } from '@crombolo/render'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { inWorkspace } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { type FormField, formFiles } from './support/site-forms.ts'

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

const FORMS = `${BACKOFFICE}/crombolo/api/forms`
const ENTRIES = `${BACKOFFICE}/crombolo/api/form-entries`
const NEW_FORM = `${BACKOFFICE}/crombolo/api/site-forms/new`
const SECOND = { alias: 'second', name: 'Second', type: 'contactUsAnswers' }
const FORM_KEY = '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b40'

const FIELDS: FormField[] = [
  ['email', 'email', 'Email address', 'mandatory: true'],
  ['note', 'textarea', 'Note'],
]
const SENSITIVE: FormField[] = [
  ...FIELDS,
  ['orderNumber', 'textstring', 'Order number', 'sensitive: true'],
]

async function site(fields = FIELDS) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'forms-bo-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    ...formFiles('contactUs', { key: FORM_KEY, name: 'Contact us', fields }),
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    },
  })
  open.push(h)
  return { h, entries: new FormEntryRepository(h.server.db) }
}

/** A client in a group with exactly the verbs and sections named. */
async function asGroup(h: Harness, alias: string, permissions: string[], sections: string[] = []) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections,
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
  return signInAsGroup(h, alias)
}

// A place under Content needs Content too (story 385); a form is code, so designing one
// needs Code (story 854).
const DESIGNERS = [SECTION_ALIASES.site, SECTION_ALIASES.code]

describe('no Forms section (story 542)', () => {
  test('the alias is gone, and a stored `forms` is read and dropped', () => {
    expect('forms' in SECTION_ALIASES).toBe(false)
    expect(RETIRED_SECTIONS.has('forms')).toBe(true)
    expect(toSectionAliases(['site', 'forms'])).toEqual([SECTION_ALIASES.site])
  })

  test('the manifests hold no Forms section, and the entries view is in the Inbox', async () => {
    const { h } = await site()
    const manifests = await h.json<
      Array<{
        name: string
        extensions: Array<{
          type: string
          alias: string
          meta?: { pathname?: string }
          conditions?: Array<{ alias: string; match?: string }>
        }>
      }>
    >(`${V1}/manifest/manifest`)
    const ours = manifests.find((manifest) => manifest.name === 'Crombolo')
    const aliases = ours?.extensions.map((e) => `${e.type}:${e.alias}`) ?? []
    expect(aliases).not.toContain('section:Crombolo.Section.Forms')
    expect(aliases.filter((alias) => alias.includes('SectionView.Forms'))).toEqual([])
    const entries = ours?.extensions.find((e) => e.alias === 'Crombolo.SectionView.Inbox.Entries')
    expect(entries?.type).toBe('sectionView')
    expect(entries?.meta?.pathname).toBe('entries')
    expect(entries?.conditions).toContainEqual({
      alias: 'Umb.Condition.SectionAlias',
      match: INBOX_SECTION,
    })
  })

  test('the admin sees the Inbox, and no Forms section', async () => {
    const { h } = await site()
    const user = await h.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect(user.allowedSections).toContain(INBOX_SECTION)
    expect(user.allowedSections).not.toContain('Crombolo.Section.Forms')
  })
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const opened = async (by: Harness) => {
  const answer = await by.post(WORKSPACES, { name: 'Forms' })
  expect(answer.status, await answer.clone().text()).toBe(201)
  return { workspace: ((await answer.json()) as { key: string }).key }
}

describe('who may make forms and who may read entries', () => {
  test('an entry reviewer may act on entries but not make a form', async () => {
    const { h, entries } = await site()
    await entries.create({
      formKey: FORM_KEY,
      formAlias: 'contactUs',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: ['a@example.com'] }],
    })
    const reader = await asGroup(h, 'entryReader', [
      FormPermissions.EntriesRead,
      FormPermissions.EntriesManage,
      FormPermissions.EntriesSensitive,
    ])

    expect((await reader.call(`${ENTRIES}/forms/${FORM_KEY}`)).status).toBe(200)
    const listed = await reader.json<{ items: { id: string }[] }>(`${ENTRIES}/forms/${FORM_KEY}`)
    const id = listed.items[0]?.id as string
    expect(
      (await reader.post(`${ENTRIES}/entries/${id}/state`, { state: 'approved' })).status,
    ).toBe(200)
    // Making a form is Code's, in a workspace, which this group may not open.
    expect((await reader.post(WORKSPACES, { name: 'Forms' })).status).toBe(403)
    expect((await reader.post(NEW_FORM, SECOND)).status).toBeOneOf([403, 409])
  })

  test('a group with Structure and Code may make a form but not read what people submitted', async () => {
    const { h, entries } = await site()
    await entries.create({
      formKey: FORM_KEY,
      formAlias: 'contactUs',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [],
    })
    const designer = await asGroup(h, 'formDesigner', [], DESIGNERS)
    expect((await designer.call(ENTRIES)).status).toBe(403)
    expect((await designer.call(`${ENTRIES}/forms/${FORM_KEY}`)).status).toBe(403)
    const { workspace } = await opened(designer)
    const made = await inWorkspace(designer, workspace).post(NEW_FORM, SECOND)
    expect(made.status, await made.clone().text()).toBe(201)
  })

  test('without the sensitive verb the value is withheld, not blanked', async () => {
    const { h, entries } = await site(SENSITIVE)
    const created = await entries.create({
      formKey: FORM_KEY,
      formAlias: 'contactUs',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [
        { fieldAlias: 'email', values: ['a@example.com'] },
        { fieldAlias: 'orderNumber', values: ['A-1234'] },
      ],
    })
    const reader = await asGroup(h, 'plainReader', [FormPermissions.EntriesRead])
    const body = await reader.call(`${ENTRIES}/entries/${created.id}`).then((r) => r.text())
    expect(body).not.toContain('A-1234')
    expect(body).toContain('"redacted":true')

    // With the verb, it is there.
    const trusted = await asGroup(h, 'trustedReader', [
      FormPermissions.EntriesRead,
      FormPermissions.EntriesSensitive,
    ])
    const seen = await trusted.json<{ values: { fieldAlias: string; values: string[] }[] }>(
      `${ENTRIES}/entries/${created.id}`,
    )
    expect(seen.values.find((v) => v.fieldAlias === 'orderNumber')?.values).toEqual(['A-1234'])
  })

  test('a group with no form verbs cannot read entries at all', async () => {
    const { h } = await site()
    const nobody = await asGroup(h, 'formNobody', [], [SECTION_ALIASES.site])
    expect((await nobody.call(`${ENTRIES}/forms/${FORM_KEY}`)).status).toBe(403)
    // The forms are structure, so reading them is allowed: the picker in Content needs them.
    expect((await nobody.call(FORMS)).status).toBe(200)
  })
})

describe('exporting entries', () => {
  const entry = (values: { fieldAlias: string; values: string[] }[]) => ({
    formKey: FORM_KEY,
    formAlias: 'contactUs',
    culture: null,
    pageKey: null,
    ipHash: null,
    userAgent: null,
    values,
  })

  test('is CSV with a column per field, in definition order', async () => {
    const { h, entries } = await site()
    await entries.create(
      entry([
        { fieldAlias: 'email', values: ['a@example.com'] },
        { fieldAlias: 'note', values: ['Hello'] },
      ]),
    )
    const response = await h.call(`${ENTRIES}/forms/${FORM_KEY}/csv`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/csv')
    expect(response.headers.get('content-disposition')).toContain('contactUs-entries.csv')
    const csv = await response.text()
    const [header, row] = csv.split('\r\n')
    expect(header).toBe('Submitted,State,Spam,Email address,Note')
    expect(row).toContain('a@example.com')
    expect(row).toContain('Hello')
  })

  test('a value that would be a formula is defused', async () => {
    const { h, entries } = await site()
    await entries.create(entry([{ fieldAlias: 'note', values: ['=1+1'] }]))
    const csv = await (await h.call(`${ENTRIES}/forms/${FORM_KEY}/csv`)).text()
    // A leading = makes a spreadsheet run the cell; the quote stops that.
    expect(csv).toContain("'=1+1")
  })

  test('a comma, a quote and a newline survive the round trip', async () => {
    const { h, entries } = await site()
    await entries.create(entry([{ fieldAlias: 'note', values: ['a,b "c"\nd'] }]))
    const csv = await (await h.call(`${ENTRIES}/forms/${FORM_KEY}/csv`)).text()
    expect(csv).toContain('"a,b ""c""\nd"')
  })

  test('a form with a sensitive field refuses the export without the permission', async () => {
    const { h, entries } = await site(SENSITIVE)
    await entries.create(entry([{ fieldAlias: 'orderNumber', values: ['A-1234'] }]))
    const reader = await asGroup(h, 'csvReader', [FormPermissions.EntriesRead])
    const refused = await reader.call(`${ENTRIES}/forms/${FORM_KEY}/csv`)
    // A file that looks complete and quietly is not is worse than an error.
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('sensitive-data access')

    // The admin has the verb, so the export includes the column.
    const allowed = await h.call(`${ENTRIES}/forms/${FORM_KEY}/csv`)
    expect(allowed.status).toBe(200)
    expect(await allowed.text()).toContain('A-1234')
  })
})

describe('the enhancement script', () => {
  test('is served, and is the same script the package ships', async () => {
    const { h } = await site()
    const response = await h.server.fetch(new Request(`${ORIGIN}${FORM_SCRIPT_PATH}`))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    expect(await response.text()).toBe(FORM_SCRIPT)
  })

  test('guards against running twice, since two forms could each load it', () => {
    expect(FORM_SCRIPT).toContain('window.__cromboloForms')
  })
})
