/**
 * Member types: the same table, rules and files as document and media types —
 * `components/member-types/*.type.ts` as `memberType(...)` — with no templates,
 * cleanup or allowed children, and per-property visibility and sensitivity.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEMBER_TYPE } from '@crombolo/data'
import { loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page' })
`

const memberTypeOf = (schemaDir: string, alias: string) =>
  loadSchemaDirectory(schemaDir).set.memberTypes?.find((t) => t.alias === alias)

const TEXTSTRING = '0cc0eba1-9960-42c9-bf9b-60e150b429ae'

async function site(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'member-types-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    ...files,
  })
  const h = await signedInServer({
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  return { h, schemaDir: join(root, 'schema') }
}

function property(
  alias: string,
  name: string,
  visibility: { memberCanView: boolean; memberCanEdit: boolean },
  isSensitive = false,
) {
  return {
    id: crypto.randomUUID(),
    container: null,
    sortOrder: 0,
    alias,
    name,
    description: null,
    dataType: { id: TEXTSTRING },
    variesByCulture: false,
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null },
    appearance: { labelOnTop: false },
    isSensitive,
    visibility,
  }
}

/** What the member-type workspace posts. */
function memberType(alias: string, overrides: Record<string, unknown> = {}) {
  return {
    alias,
    name: alias.charAt(0).toUpperCase() + alias.slice(1),
    icon: 'icon-user',
    description: null,
    allowedAsRoot: false,
    variesByCulture: false,
    variesBySegment: false,
    isElement: false,
    allowedInLibrary: false,
    collection: null,
    properties: [] as unknown[],
    containers: [],
    compositions: [] as unknown[],
    parent: null as { id: string } | null,
    ...overrides,
  }
}

async function create(h: Harness, body: Record<string, unknown>): Promise<string> {
  const response = await h.post(`${V1}/member-type`, body)
  if (response.status !== 201)
    throw new Error(`member type: ${response.status} ${await response.text()}`)
  return response.headers.get('umb-generated-resource') as string
}

type MemberTypeResponse = {
  alias: string
  name: string
  compositions: Array<{ memberType: { id: string }; compositionType: string }>
  properties: Array<{
    alias: string
    isSensitive: boolean
    visibility: { memberCanView: boolean; memberCanEdit: boolean }
  }>
}

describe('member types', () => {
  test("saving one keeps each property's visibility and sensitivity, and writes its file", async () => {
    const { h, schemaDir } = await site()
    const key = await create(
      h,
      memberType('customer', {
        properties: [
          property('nickname', 'Nickname', { memberCanView: true, memberCanEdit: true }),
          property(
            'creditLimit',
            'Credit limit',
            { memberCanView: true, memberCanEdit: false },
            true,
          ),
          property('notes', 'Notes', { memberCanView: false, memberCanEdit: false }),
        ],
      }),
    )
    const read = await h.json<MemberTypeResponse & Record<string, unknown>>(
      `${V1}/member-type/${key}`,
    )
    expect(read).toMatchObject({ alias: 'customer', name: 'Customer' })
    for (const absent of [
      'allowedTemplates',
      'cleanup',
      'allowedDocumentTypes',
      'allowedMediaTypes',
    ])
      expect(read).not.toHaveProperty(absent)
    expect(read.properties.map((p) => [p.alias, p.visibility, p.isSensitive])).toEqual([
      ['nickname', { memberCanView: true, memberCanEdit: true }, false],
      ['creditLimit', { memberCanView: true, memberCanEdit: false }, true],
      ['notes', { memberCanView: false, memberCanEdit: false }, false],
    ])

    const file = join(schemaDir, '..', 'components', 'member-types', 'customer.type.ts')
    expect(readFileSync(file, 'utf8')).toContain('export const customer = memberType(')
    expect(loadSchemaDirectory(schemaDir).problems).toEqual([])
    expect(
      memberTypeOf(schemaDir, 'customer')?.properties.map((p) => [
        p.alias,
        p.memberCanView === true,
        p.memberCanEdit === true,
        p.sensitive === true,
      ]),
    ).toEqual([
      ['nickname', true, true, false],
      ['creditLimit', true, false, true],
      ['notes', false, false, false],
    ])

    // Update changes a flag; delete removes the file
    const updated = await h.put(
      `${V1}/member-type/${key}`,
      memberType('customer', {
        properties: [
          property('nickname', 'Nickname', { memberCanView: true, memberCanEdit: false }),
        ],
      }),
    )
    expect(updated.status).toBe(200)
    const after = await h.json<MemberTypeResponse>(`${V1}/member-type/${key}`)
    expect(after.properties.map((p) => p.visibility)).toEqual([
      { memberCanView: true, memberCanEdit: false },
    ])
    expect((await h.del(`${V1}/member-type/${key}`)).status).toBe(200)
    expect(existsSync(file)).toBe(false)
  })

  test('compositions, tree, items, search, folders and configuration; apart from other kinds', async () => {
    const { h, schemaDir } = await site()
    const contact = await create(
      h,
      memberType('contactDetails', {
        properties: [property('phone', 'Phone', { memberCanView: true, memberCanEdit: true })],
      }),
    )
    const customer = await create(
      h,
      memberType('customer', {
        compositions: [{ memberType: { id: contact }, compositionType: 'Composition' }],
      }),
    )
    expect(
      (await h.json<MemberTypeResponse>(`${V1}/member-type/${customer}`)).compositions,
    ).toEqual([{ memberType: { id: contact }, compositionType: 'Composition' }])
    expect(
      (
        await h.json<Array<{ id: string }>>(`${V1}/member-type/${contact}/composition-references`)
      ).map((r) => r.id),
    ).toEqual([customer])

    const tree = await h.json<{ items: Array<{ id: string; isFolder: boolean }> }>(
      `${V1}/tree/member-type/root?skip=0&take=10`,
    )
    // The framework's own "Member" type is always there, alongside the site's.
    expect(tree.items.map((i) => i.id).sort()).toEqual(
      [contact, customer, SYSTEM_MEMBER_TYPE.key].sort(),
    )
    expect(
      await h.json<Array<Record<string, unknown>>>(`${V1}/item/member-type?id=${customer}`),
    ).toEqual([{ id: customer, name: 'Customer', icon: 'icon-user', flags: [] }])
    const search = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/item/member-type/search?query=cust&skip=0&take=10`,
    )
    expect(search.items.map((i) => i.id)).toEqual([customer])
    expect(await h.json<Record<string, unknown>>(`${V1}/member-type/configuration`)).toEqual({
      reservedFieldNames: expect.any(Array),
    })

    const folder = await h.post(`${V1}/member-type/folder`, { name: 'Shop', parent: null })
    expect(folder.status).toBe(201)
    const shop = folder.headers.get('umb-generated-resource') as string
    expect(
      (await h.put(`${V1}/member-type/${customer}/move`, { target: { id: shop } })).status,
    ).toBe(200)
    expect(memberTypeOf(schemaDir, 'customer')?.folder).toBe('Shop')

    // Not a content type, and the member-type contract has no allowed children
    expect((await h.call(`${V1}/document-type/${customer}`)).status).toBe(404)
    expect((await h.call(`${V1}/member-type/${customer}/allowed-children`)).status).toBe(404)
  })

  test('a member type defined in a file syncs at boot; visibility keys belong to member types only', async () => {
    const { h, schemaDir } = await site({
      'components/member-types/partner.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const partner = memberType({
  key: '0b1c8e3a-8888-4a5b-9c1d-000000000001',
  name: 'Partner',
  icon: 'icon-user',
  properties: {
    company: {
      key: '0b1c8e3a-8888-4a5b-9c1d-000000000002',
      type: textstring,
      name: 'Company',
      memberCanView: true,
      sensitive: true,
    },
  },
})
`,
    })
    const read = await h.json<MemberTypeResponse>(
      `${V1}/member-type/0b1c8e3a-8888-4a5b-9c1d-000000000001`,
    )
    expect(read.properties.map((p) => [p.alias, p.visibility, p.isSensitive])).toEqual([
      ['company', { memberCanView: true, memberCanEdit: false }, true],
    ])

    writeFiles(join(schemaDir, '..'), {
      'components/member-types/other.type.ts': `import { memberType } from '@crombolo/crombolo/schema'

export const other = memberType({ name: 'Other', allowChildren: [] })
`,
      'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  properties: { t: { type: textstring, name: 'T', sensitive: true } },
})
`,
    })
    const loaded = loadSchemaDirectory(schemaDir)
    expect(loaded.problems.map((p) => [p.file, p.message])).toEqual([
      ['components/member-types/other.type.ts', expect.stringContaining('unknown key')],
    ])
    expect(validateSchemaSet(loaded.set).map((p) => p.message)).toEqual([
      'member-can-view, member-can-edit and sensitive belong to member types',
    ])
  })
})
