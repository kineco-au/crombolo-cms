/**
 * Story 503: a form written in TypeScript, read and never run; a save changes it where
 * it differs.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SchemaForm } from '@crombolo/core'
import { followingSetup, loadSchemaDirectory, setupText } from '@crombolo/schema'
import { withFormsBefore } from './support/forms-before.ts'
import { BACKOFFICE, type Harness, signedInServer } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'

withFormsBefore()

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function site(files: Record<string, string>, under = tmpdir()): string {
  const root = mkdtempSync(join(under, 'crombolo-form-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return join(root, 'schema')
}

const said = (schemaDir: string) =>
  loadSchemaDirectory(schemaDir).problems.map(
    (p) => `${p.file}:${p.line ?? '-'} ${p.path ? `${p.path}: ` : ''}${p.message}`,
  )

const ENQUIRY = `import { pageType } from '@crombolo/crombolo/schema'

export const enquiry = pageType({ name: 'Enquiry' })
`
const FORM_TS = `import { form } from '@crombolo/crombolo/schema'
import { enquiry } from '../content-types/enquiry.type.ts'

export const contactUs = form({
  name: 'Contact us',
  requiresApproval: true,
  submitLabel: 'Send',
  pages: [
    {
      caption: 'About you',
      groups: [
        {
          caption: 'Details',
          columns: 2,
          fields: [
            { alias: 'email', type: 'email', caption: 'Your e-mail', mandatory: true },
            { alias: 'topic', type: 'dropdown', caption: 'Topic', values: ['Sales', 'Support'] },
            {
              alias: 'order',
              type: 'shortAnswer',
              caption: 'Order number',
              condition: { rules: [{ field: 'topic', operator: 'is', value: 'Support' }] },
            },
          ],
        },
      ],
    },
  ],
  get handlers() {
    return [
      {
        type: 'sendEmail',
        name: 'Tell the team',
        settings: {
          to: 'team@example.com',
          subject: 'A new enquiry',
          replyTo: 'email',
          includeSensitive: false,
        },
      },
      {
        type: 'saveAsContent',
        name: 'Keep it',
        on: 'approve',
        settings: { contentType: enquiry, parent: '/enquiries', map: { email: 'senderEmail' } },
      },
    ]
  },
})
`
const BASE = { 'components/content-types/enquiry.type.ts': ENQUIRY }

const formIn = (schemaDir: string): SchemaForm => {
  const loaded = loadSchemaDirectory(schemaDir)
  expect(loaded.problems).toEqual([])
  return loaded.set.forms?.[0] as SchemaForm
}
const fromTs = () => formIn(site({ ...BASE, 'components/forms/contactUs.form.ts': FORM_TS }))
const places = (schemaDir: string) => ({
  schemaDir,
  typeFile: (alias: string) =>
    alias === 'enquiry'
      ? join(dirname(schemaDir), 'components/content-types/enquiry.type.ts')
      : undefined,
})

describe('a form written in TypeScript', () => {
  test('refuses a setting a built-in handler has not got, and a type by its name', () => {
    const schemaDir = site({
      ...BASE,
      'components/forms/contactUs.form.ts': FORM_TS.replace(
        "replyTo: 'email'",
        "replyTo: 'email', cc2: 'x'",
      )
        .replace('contentType: enquiry', "contentType: 'enquiry'")
        .replace("import { enquiry } from '../content-types/enquiry.type.ts'\n", ''),
    })
    const problems = said(schemaDir)
    expect(problems[0]).toStartWith(
      'components/forms/contactUs.form.ts:36 handlers[0].settings.cc2: unknown key; expected one of to, subject, cc,',
    )
    expect(problems[1]).toBe(
      'components/forms/contactUs.form.ts:44 handlers[1].settings.contentType: expected a type by name, imported at the top of the file',
    )
  })
})

describe('a save', () => {
  test('writes a new form as it would be written by hand', () => {
    const schemaDir = site(BASE)
    const file = join(schemaDir, '..', 'components', 'forms', 'contactUs.form.ts')
    expect(setupText(file, undefined, { kind: 'form', form: fromTs() }, places(schemaDir))).toBe(
      FORM_TS,
    )
  })

  test('changes what differs, a field added in its group, the comments kept', () => {
    const commented = FORM_TS.replace(
      "            { alias: 'email'",
      "            // Where the reply goes.\n            { alias: 'email'",
    )
    const schemaDir = site({ ...BASE, 'components/forms/contactUs.form.ts': commented })
    const form = formIn(schemaDir)
    const group = form.pages[0]?.groups[0] as SchemaForm['pages'][number]['groups'][number]
    const next: SchemaForm = {
      ...form,
      name: 'Get in touch',
      pages: [
        {
          ...form.pages[0],
          groups: [
            {
              ...group,
              fields: [
                ...group.fields,
                {
                  ...(group
                    .fields[0] as SchemaForm['pages'][number]['groups'][number]['fields'][number]),
                  alias: 'phone',
                  type: 'shortAnswer',
                  caption: 'Phone',
                  mandatory: false,
                },
              ],
            },
          ],
        },
      ],
    }
    const file = join(schemaDir, '..', 'components', 'forms', 'contactUs.form.ts')
    expect(setupText(file, commented, { kind: 'form', form: next }, places(schemaDir))).toBe(
      commented
        .replace("name: 'Contact us'", "name: 'Get in touch'")
        .replace(
          "              condition: { rules: [{ field: 'topic', operator: 'is', value: 'Support' }] },\n            },\n",
          "              condition: { rules: [{ field: 'topic', operator: 'is', value: 'Support' }] },\n            },\n            { alias: 'phone', type: 'shortAnswer', caption: 'Phone' },\n",
        ),
    )
  })

  test('a type moved is followed into the forms that import it', () => {
    const schemaDir = site({
      ...BASE,
      'components/forms/desk/contactUs.form.ts': FORM_TS.replace(
        '../content-types',
        '../../content-types',
      ),
    })
    const root = dirname(schemaDir)
    const [edit] = followingSetup(
      { schemaDir, componentsDir: join(root, 'components') },
      { file: join(root, 'components/content-types/enquiry.type.ts'), alias: 'enquiry' },
      { file: join(root, 'components/content-types/lead.type.ts'), alias: 'lead' },
    )
    expect(edit?.file).toEndWith('forms/desk/contactUs.form.ts')
    expect(edit?.next).toContain('settings: { contentType: lead,')
  })
})

describe('the designer', () => {
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
  })

  async function server(files: Record<string, string>) {
    const schemaDir = site(
      {
        'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n`,
        'components/content-types/enquiry.tsx':
          'export default function Enquiry({ model }) { return <main>{model.name}</main> }\n',
        ...BASE,
        ...files,
      },
      join(process.cwd(), 'output'),
    )
    const root = dirname(schemaDir)
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir,
        componentsDir: join(root, 'components'),
        schemaWritable: true,
      },
    })
    open.push(h)
    return { h, schemaDir }
  }
  const api = `${BACKOFFICE}/crombolo/api/forms`
  const keyOf = async (h: Harness) =>
    (await h.json<{ items: { key: string; alias: string }[] }>(api)).items.find(
      (f) => f.alias === 'contactUs',
    )?.key as string

  test('saves a form kept in TypeScript in place, and shows its source', async () => {
    const commented = `// The site's one form.\n${FORM_TS}`
    const { h, schemaDir } = await server({ 'components/forms/contactUs.form.ts': commented })
    const key = await keyOf(h)
    const detail = await h.json<{
      definition: SchemaForm
      source: { path: string; content: string }
    }>(`${api}/${key}`)
    expect(detail.source.path).toBe('components/forms/contactUs.form.ts')
    expect(detail.source.content).toBe(commented)
    const saved = await h.put(api, { ...detail.definition, name: 'Get in touch' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(
      readFileSync(join(schemaDir, '..', 'components', 'forms', 'contactUs.form.ts'), 'utf8'),
    ).toBe(commented.replace("name: 'Contact us'", "name: 'Get in touch'"))
  })

  test('refuses a source that breaks the form, putting the file back', async () => {
    const { h, schemaDir } = await server({ 'components/forms/contactUs.form.ts': FORM_TS })
    const key = await keyOf(h)
    const file = join(schemaDir, '..', 'components', 'forms', 'contactUs.form.ts')
    const broken = await h.put(`${api}/${key}/source`, {
      content: FORM_TS.replace("type: 'dropdown'", "type: 'carousel'"),
    })
    expect(broken.status).toBe(400)
    expect(readFileSync(file, 'utf8')).toBe(FORM_TS)
    const next = FORM_TS.replace("'Your e-mail'", "'E-mail'")
    const saved = await h.put(`${api}/${key}/source`, { content: next })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(file, 'utf8')).toBe(next)
  })
})

describe('the Template tab (story 096)', () => {
  const api = `${BACKOFFICE}/crombolo/api/forms`
  const open: Harness[] = []
  afterEach(async () => {
    while (open.length > 0)
      await open
        .pop()
        ?.db.close()
        .catch(() => {})
  })

  test('makes, reads and saves the form’s component, refusing one that does not compile', async () => {
    const schemaDir = site(
      {
        'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n`,
        'components/content-types/enquiry.tsx':
          'export default function Enquiry({ model }) { return <main>{model.name}</main> }\n',
        ...BASE,
        'components/forms/contactUs.form.ts': FORM_TS,
      },
      join(process.cwd(), 'output'),
    )
    const root = dirname(schemaDir)
    const h = await signedInServer({
      config: {
        siteDir: root,
        schemaDir,
        componentsDir: join(root, 'components'),
        schemaWritable: true,
      },
    })
    open.push(h)
    const key = (await h.json<{ items: { key: string; alias: string }[] }>(api)).items.find(
      (f) => f.alias === 'contactUs',
    )?.key as string

    const before = await h.json<{
      content: string | null
      path: string
      fields: { alias: string }[]
    }>(`${api}/${key}/template`)
    expect(before.content).toBeNull()
    expect(before.path).toBe('components/forms/contactUs.tsx')
    expect(before.fields.map((f) => f.alias)).toEqual(['email', 'topic', 'order'])

    const made = await h.post(`${api}/${key}/template/new`, {})
    expect(made.status, await made.clone().text()).toBe(200)
    const file = join(root, 'components', 'forms', 'contactUs.tsx')
    expect(readFileSync(file, 'utf8')).toContain(
      "import type { contactUs } from './contactUs.form.ts'",
    )
    expect((await h.post(`${api}/${key}/template/new`, {})).status).toBe(409)

    const broken = await h.put(`${api}/${key}/template`, { content: 'export default (' })
    expect(broken.status).toBe(400)
    const next = 'export default ({ fields, submit }) => [fields.email, submit]\n'
    const saved = await h.put(`${api}/${key}/template`, { content: next })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(file, 'utf8')).toBe(next)
  })
})

describe('the command line', () => {
  test('starts a form in TypeScript where the types are, and changes it in place', () => {
    const local = localSite('form-definitions')
    made.push(local.dir)
    for (const [path, text] of Object.entries({
      'components/content-types/enquiry.tsx':
        'export default function Enquiry({ model }) { return <main>{model.name}</main> }\n',
      ...BASE,
    })) {
      mkdirSync(dirname(join(local.dir, path)), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    const created = cli(local, ['forms', 'new', 'feedback', '--name', 'Feedback'])
    expect(created.code, created.out + created.err).toBe(0)
    const file = join(local.dir, 'components', 'forms', 'feedback.form.ts')
    const written = readFileSync(file, 'utf8')
    expect(written).toContain("export const feedback = form({\n  name: 'Feedback',")
    writeFileSync(file, `// Kept by the web team.\n${written}`)
    const changed = cli(local, ['forms', 'update', 'feedback', '--name', 'Your feedback'])
    expect(changed.code, changed.out + changed.err).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(
      `// Kept by the web team.\n${written.replace("name: 'Feedback'", "name: 'Your feedback'")}`,
    )
  }, 120_000)
})
