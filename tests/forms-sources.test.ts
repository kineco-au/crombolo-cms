/**
 * Story 299: a form whose choices come from the site: the pages under one, or a dictionary item's.
 * A post is checked against the list as it is now, and an entry keeps what its visitor saw.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { formFiles, sendForm } from './support/site-forms.ts'

const FORM_KEY = '9c4a7d1e-0299-4b2a-9f31-6d8e2c5a7b40'
const DEPARTMENTS = '9c4a7d1e-1299-4b2a-9f31-6d8e2c5a7b40'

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
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'forms-sources-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`,
    'components/content-types/contentPage.tsx': `import { Enquiry } from '../forms/enquiry.tsx'

export default ({ model }) => <main>{model.name === 'Contact' ? <Enquiry /> : model.name}</main>
`,
    ...formFiles('enquiry', {
      key: FORM_KEY,
      name: 'Enquiry',
      fields: [
        [
          'department',
          'dropdown',
          'Department',
          `source: { kind: 'content', parent: '${DEPARTMENTS}' }`,
        ],
        [
          'region',
          'checkboxList',
          'Regions',
          "sensitive: false, source: { kind: 'dictionary', parent: 'Regions' }",
        ],
      ],
    }),
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
    },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const page = async (name: string, options: { id?: string; parent?: string } = {}) => {
    const created = await h.post(`${V1}/document`, {
      ...(options.id ? { id: options.id } : {}),
      documentType: { id: typeKey },
      parent: options.parent ? { id: options.parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    return key
  }
  const dictionary = async (name: string, translation: string, parent?: string) => {
    const created = await h.post(`${V1}/dictionary`, {
      name,
      parent: parent ? { id: parent } : null,
      translations: translation ? [{ isoCode: 'en-US', translation }] : [],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  await page('Contact')
  await page('Departments', { id: DEPARTMENTS })
  const sales = await page('Sales', { parent: DEPARTMENTS })
  const support = await page('Support', { parent: DEPARTMENTS })
  const regions = await dictionary('Regions', '')
  const north = await dictionary('Regions.North', 'The North', regions)
  const south = await dictionary('Regions.South', '', regions)
  const drawn = async () => (await h.server.fetch(new Request(`${ORIGIN}/`))).text()
  const post = (fields: Record<string, string | string[]>) =>
    sendForm(h.server.fetch, `${ORIGIN}/`, 'enquiry', fields)
  return { h, sales, support, north, south, drawn, post }
}

describe(`a form whose choices come from the site (${dialectUnderTest})`, () => {
  test('draws, checks and keeps the current list, and an entry outlives a rename', async () => {
    const { h, sales, support, north, south, drawn, post } = await site()
    const markup = await drawn()
    expect(markup).toContain(`<option value="${sales}">Sales</option>`)
    expect(markup).toContain(`<option value="${support}">Support</option>`)
    expect(markup).toContain(`value="${north}"`)
    expect(markup).toContain('The North')
    // An item with no translation is shown by its name.
    expect(markup).toContain('Regions.South')

    expect((await post({ department: 'Sales' })).status).toBe(422)
    const accepted = await post({ department: support, region: [north, south] })
    expect(accepted.status, await accepted.clone().text()).toBe(200)

    const entries = new FormEntryRepository(h.server.db)
    const [entry] = (await entries.list({ formKey: FORM_KEY })).items
    expect(entry?.values).toEqual([
      { fieldAlias: 'department', values: [support], labels: ['Support'], sensitive: false },
      {
        fieldAlias: 'region',
        values: [north, south],
        labels: ['The North', 'Regions.South'],
        sensitive: false,
      },
    ])

    const detail = await h.json<object>(`${V1}/document/${support}`)
    await h.put(`${V1}/document/${support}`, {
      ...detail,
      variants: [{ culture: null, segment: null, name: 'Customer care' }],
    })
    await h.put(`${V1}/document/${support}/publish`, { publishSchedules: [] })
    expect(await drawn()).toContain(`<option value="${support}">Customer care</option>`)
    const again = await entries.byId(entry?.id as string)
    expect(again?.values[0]?.labels).toEqual(['Support'])
    expect(await entries.list({ formKey: FORM_KEY, search: 'support' })).toMatchObject({ total: 1 })

    const csv = await h.call(`${BACKOFFICE}/crombolo/api/form-entries/forms/${FORM_KEY}/csv`)
    expect(await csv.text()).toContain('Support')
  })
})
