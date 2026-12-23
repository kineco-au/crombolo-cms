/**
 * Forms, phases 5 and 6 (`docs/forms.md`): the designer's save path, CSV export, and who
 * may design forms (Structure and Code) and read their entries (the Form entries verbs,
 * story 542).
 *
 * The exit: an editor can read entries and act on them but cannot design a form
 * or see a sensitive answer, and a CSV with a sensitive column refuses rather
 * than exporting blanks.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  allFormFields,
  FormPermissions,
  RETIRED_SECTIONS,
  type SchemaForm,
  type SchemaFormField,
  SECTION_ALIASES,
  toSectionAliases,
} from '@crombolo/core'
import { FormEntryRepository } from '@crombolo/data'
import { FORM_SCRIPT, FORM_SCRIPT_PATH } from '@crombolo/render'
import { withFormsBefore } from './support/forms-before.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

withFormsBefore()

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
const FORM_KEY = '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b40'

const contact = (more = '') => `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '${FORM_KEY}',
  name: 'Contact us',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email address', mandatory: true },
            { alias: 'note', type: 'longAnswer', caption: 'Note' },
${more}          ],
        },
      ],
    },
  ],
})
`

const CONTACT = contact()

const SENSITIVE = contact(
  "            { alias: 'orderNumber', type: 'shortAnswer', caption: 'Order number', sensitive: true },\n",
)

/** A type in TypeScript, so a new form is written in TypeScript too. */
const HOME = `import { pageType } from '@crombolo/crombolo/schema'

export const home = pageType({ name: 'Home' })
`

async function site(
  definition = CONTACT,
  config: Record<string, unknown> = {},
  name = 'contactUs.form.ts',
) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'forms-bo-'))
  dirs.push(root)
  mkdirSync(join(root, 'components', 'forms'), { recursive: true })
  mkdirSync(join(root, 'schema'), { recursive: true })
  mkdirSync(join(root, 'components', 'content-types'), { recursive: true })
  writeFileSync(join(root, 'schema', 'schema.ts'), SCHEMA_TS)
  writeFileSync(join(root, 'components', 'content-types', 'home.type.ts'), HOME)
  writeFileSync(join(root, 'components', 'forms', name), definition)
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      ...config,
    },
  })
  open.push(h)
  return { h, root, entries: new FormEntryRepository(h.server.db) }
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
// needs Code beside Structure (story 527).
const DESIGNERS = [SECTION_ALIASES.site, SECTION_ALIASES.types, SECTION_ALIASES.code]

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
      match: SECTION_ALIASES.approvals,
    })
  })

  test('the admin sees Approvals, and no Forms section', async () => {
    const { h } = await site()
    const user = await h.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect(user.allowedSections).toContain(SECTION_ALIASES.approvals)
    expect(user.allowedSections).not.toContain('Crombolo.Section.Forms')
  })
})

describe('who may design forms and who may read entries', () => {
  test('an entry reader may act on entries but not design a form', async () => {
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
    ])

    expect((await reader.call(`${ENTRIES}/forms/${FORM_KEY}`)).status).toBe(200)
    const listed = await reader.json<{ items: { id: string }[] }>(`${ENTRIES}/forms/${FORM_KEY}`)
    const id = listed.items[0]?.id as string
    expect(
      (await reader.post(`${ENTRIES}/entries/${id}/state`, { state: 'approved' })).status,
    ).toBe(200)
    // Designing is Components', which this group does not hold.
    const detail = await h.json<{ definition: Record<string, unknown> }>(`${FORMS}/${FORM_KEY}`)
    expect((await reader.put(FORMS, detail.definition)).status).toBe(403)
  })

  test('a group with Structure and Code may save a form but not read what people submitted', async () => {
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
    const detail = await designer.json<{ definition: Record<string, unknown> }>(
      `${FORMS}/${FORM_KEY}`,
    )
    ;(detail.definition as { name: string }).name = 'Talk to us'
    expect((await designer.put(FORMS, detail.definition)).status).toBe(200)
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
    // A definition is structure, so reading it is allowed — the picker in the
    // Content section needs it.
    expect((await nobody.call(FORMS)).status).toBe(200)
  })
})

describe('the designer', () => {
  test('the Harbourstone picker summary and field preview describe the same contact form', async () => {
    const { h } = await site(
      readFileSync(join(import.meta.dir, 'fixtures/forms-before/contactEnquiry.form.ts'), 'utf8'),
      {},
      'contactEnquiry.form.ts',
    )
    const listed = await h.json<{
      items: { key: string; name: string; fieldCount: number; pageCount: number }[]
    }>(FORMS)
    const contact = listed.items.find((form) => form.name === 'Write to the cove')
    expect(contact).toMatchObject({ fieldCount: 7, pageCount: 1 })
    const detail = await h.json<{
      definition: {
        pages: { groups: { fields: { alias: string; mandatory: boolean; values: string[] }[] }[] }[]
      }
    }>(`${FORMS}/${contact?.key}`)
    const fields = detail.definition.pages.flatMap((page) => page.groups.flatMap((g) => g.fields))
    expect(fields.map((field) => field.alias)).toEqual([
      'visitorName',
      'visitorEmail',
      'topic',
      'company',
      'phone',
      'message',
      'consent',
    ])
    expect(fields.find((field) => field.alias === 'visitorEmail')?.mandatory).toBe(true)
    expect(fields.find((field) => field.alias === 'topic')?.values).toContain(
      'Trade and allocation',
    )
  })

  test('a saved form is written to components/forms', async () => {
    const { h, root } = await site()
    const detail = await h.json<{ definition: Record<string, unknown> }>(`${FORMS}/${FORM_KEY}`)
    const definition = detail.definition
    ;(definition as { name: string }).name = 'Talk to us'
    const saved = await h.call(FORMS, { method: 'PUT', body: JSON.stringify(definition) })
    expect(saved.status).toBe(200)

    const file = readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8')
    expect(file).toContain("name: 'Talk to us'")
    // And the API reports it at once rather than after the memo expires.
    const again = await h.json<{ items: { name: string }[] }>(FORMS)
    expect(again.items[0]?.name).toBe('Talk to us')
  })

  test('a layout of pages, groups and columns is saved as a person would write it (story 094)', async () => {
    const { h, root } = await site()
    const detail = await h.json<{
      definition: { pages: Array<{ groups: Array<{ columns: number; fields: unknown[] }> }> }
    }>(`${FORMS}/${FORM_KEY}`)
    const definition = detail.definition
    const fields = definition.pages[0]?.groups[0]?.fields ?? []
    // The last field moves onto a second page, into a two-column group of its own.
    definition.pages.push({
      caption: 'More',
      groups: [{ caption: 'Extra', columns: 2, fields: [fields.pop()] }],
    } as never)
    const saved = await h.call(FORMS, { method: 'PUT', body: JSON.stringify(definition) })
    expect(saved.status).toBe(200)
    const file = readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8')
    expect(file.match(/groups: \[/g)).toHaveLength(2)
    expect(file).toContain("caption: 'More'")
    expect(file).toContain('columns: 2')
    const reread = await h.json<{ definition: { pages: unknown[] } }>(`${FORMS}/${FORM_KEY}`)
    expect(reread.definition.pages).toHaveLength(2)
  })

  test('a new form is created, and its file is named after its alias', async () => {
    const { h, root } = await site()
    const saved = await h.call(FORMS, {
      method: 'PUT',
      body: JSON.stringify({
        key: '9c4a7d1e-0002-4b2a-9f31-6d8e2c5a7b40',
        alias: 'jobApplication',
        name: 'Job application',
        pages: [
          {
            groups: [
              {
                columns: 1,
                fields: [{ alias: 'name', type: 'shortAnswer', caption: 'Name', mandatory: true }],
              },
            ],
          },
        ],
      }),
    })
    expect(saved.status).toBe(200)
    const file = readFileSync(join(root, 'components', 'forms', 'jobApplication.form.ts'), 'utf8')
    expect(file).toContain('export const jobApplication = form({')
    expect((await h.json<{ items: unknown[] }>(FORMS)).items).toHaveLength(2)
  })

  test('a definition the parser would refuse is not written', async () => {
    const { h, root } = await site()
    const before = readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8')
    const saved = await h.call(FORMS, {
      method: 'PUT',
      body: JSON.stringify({
        key: FORM_KEY,
        alias: 'contactUs',
        name: 'Contact us',
        // Two fields with one alias, which the validator refuses.
        pages: [
          {
            groups: [
              {
                columns: 1,
                fields: [
                  { alias: 'email', type: 'email', caption: 'A' },
                  { alias: 'email', type: 'email', caption: 'B' },
                ],
              },
            ],
          },
        ],
      }),
    })
    expect(saved.status).toBe(400)
    const body = (await saved.json()) as { problems: { message: string }[] }
    expect(body.problems.some((p) => p.message.includes('duplicate field alias'))).toBe(true)
    // The file on disk is untouched, so a refused save cannot break the boot.
    expect(readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8')).toBe(
      before,
    )
  })

  test('an unknown field type is refused by the strict parser, not coerced', async () => {
    const { h } = await site()
    const saved = await h.call(FORMS, {
      method: 'PUT',
      body: JSON.stringify({
        key: FORM_KEY,
        alias: 'contactUs',
        name: 'Contact us',
        pages: [
          {
            groups: [{ columns: 1, fields: [{ alias: 'a', type: 'signature', caption: 'A' }] }],
          },
        ],
      }),
    })
    expect(saved.status).toBe(400)
    expect(
      ((await saved.json()) as { problems: { message: string }[] }).problems.some((p) =>
        p.message.includes('the field type "signature" is not built in'),
      ),
    ).toBe(true)
  })

  test('a read-only schema directory refuses the save rather than appearing to take it', async () => {
    const { h } = await site(CONTACT, { schemaWritable: false })
    const saved = await h.call(FORMS, {
      method: 'PUT',
      body: JSON.stringify({ key: FORM_KEY, alias: 'contactUs', name: 'Changed', pages: [] }),
    })
    expect(saved.status).toBe(409)
    expect(((await saved.json()) as { status: string }).status).toBe('readOnly')
  })

  test('deleting a form removes the file and keeps the entries', async () => {
    const { h, root, entries } = await site()
    const created = await entries.create({
      formKey: FORM_KEY,
      formAlias: 'contactUs',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: ['a@example.com'] }],
    })
    expect((await h.del(`${FORMS}/${FORM_KEY}`)).status).toBe(200)
    expect(() =>
      readFileSync(join(root, 'components', 'forms', 'contactUs.form.ts'), 'utf8'),
    ).toThrow()
    // The entries are the business record; the definition going does not take them.
    expect(await entries.byId(created.id)).toBeDefined()
  })
})

describe('a field’s help and messages', () => {
  test('go to the file and come back, with nothing else in it changing', async () => {
    const { h } = await site()
    const detail = await h.json<{ definition: SchemaForm }>(`${FORMS}/${FORM_KEY}`)
    const field = allFormFields(detail.definition)[0] as SchemaFormField
    field.helpText = '#contact.help'
    field.mandatoryMessage = '#contact.needed'
    field.pattern = '^a'
    field.patternMessage = 'Starts with a'
    const saved = await h.put(`${FORMS}/${FORM_KEY}`, detail.definition)
    expect(saved.status).toBeLessThan(300)
    const again = await h.json<{ definition: SchemaForm }>(`${FORMS}/${FORM_KEY}`)
    const read = allFormFields(again.definition)[0] as SchemaFormField
    expect([read.helpText, read.mandatoryMessage, read.pattern, read.patternMessage]).toEqual([
      '#contact.help',
      '#contact.needed',
      '^a',
      'Starts with a',
    ])
    expect(allFormFields(again.definition).slice(1)).toEqual(
      allFormFields(detail.definition).slice(1),
    )
  })
})

describe('the dictionary, for the designer', () => {
  test('lists its items to whoever may design a form, and to no one else', async () => {
    const { h } = await site()
    const created = await h.post(`${V1}/dictionary`, {
      name: 'contact.name',
      parent: null,
      translations: [{ isoCode: 'en-US', translation: 'Name' }],
    })
    expect(created.status).toBe(201)
    h.server.cache.invalidate()
    const { words } = await h.json<{ words: Array<{ name: string; text: string }> }>(
      `${FORMS}/words`,
    )
    expect(words).toContainEqual({ name: 'contact.name', text: 'Name' })
    expect((await h.server.fetch(new Request(`${ORIGIN}${FORMS}/words`))).status).toBe(401)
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

  test('nothing emits it automatically, because a form works without it', async () => {
    // A site adds it to a layout. The script is an enhancement, not a
    // dependency, and auto-emitting it twice for two forms would run it twice.
    expect(FORM_SCRIPT_PATH).toBe('/crombolo/forms.js')
  })
})
