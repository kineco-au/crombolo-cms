/**
 * Story 747: *New form* and `crombolo forms new --type`: the file each writes, what is offered
 * and refused, what the editor's panel reads from a form as it is changed, and a form's type
 * made in the type designer and from the command line.
 */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_FORM_FIELD, ACTION_PLACE_FIELD } from '@crombolo/common'
import { SECTION_ALIASES, type SiteForm } from '@crombolo/core'
import { ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import {
  conditionTyped,
  fieldsLeftOut,
  loadSchemaDirectory,
  type NewSiteForm,
  siteFormText,
  updateProperty,
} from '@crombolo/schema'
import { type CromboloConfig, checkComponents, siteFormFindings } from '@crombolo/server'
import { formActionReader } from '../packages/server/src/action-interceptions.ts'
import { ROOT } from '../scripts/packages.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const open: Harness[] = []
const made: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const BOOKING = 'components/content-types/tableBooking.type.ts'
const BOOKINGS = 'components/forms/tableBookings.tsx'

const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      jsxImportSource: '@crombolo/crombolo',
      strict: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ['bun'],
    },
  }),
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/trader.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const trader = memberType({
  name: 'Trader',
  properties: {
    tradingName: { type: textstring, name: 'Trading name' },
    vatNumber: { type: textstring, name: 'VAT number' },
  },
})
`,
  [BOOKING]: `import { email, formType, numeric, textstring } from '@crombolo/crombolo/schema'

export const tableBooking = formType({
  name: 'Table booking',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email', mandatory: true },
    guests: { type: numeric, name: 'Guests' },
  },
})
`,
  'components/content-types/shared.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const shared = composition({
  name: 'Shared',
  properties: { note: { type: textstring, name: 'Note' } },
})
`,
  'components/content-types/homePage.type.ts': `import { pageType, richtext, textstring } from '@crombolo/crombolo/schema'

export const homePage = pageType({
  name: 'Home page',
  allowAtRoot: true,
  properties: {
    heading: { type: textstring, name: 'Heading' },
    body: { type: richtext, name: 'Body' },
  },
})
`,
  'components/content-types/homePage.tsx': `export default function HomePage() {
  return <main>Home</main>
}
`,
  'components/actions/bookings.ts': `import { formAction, interceptable } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const book = interceptable(formAction(tableBooking, async (entry) => entry.accept()))
`,
  'components/actions/shop/trade.ts': `import { ok } from '@crombolo/crombolo/routes'
import { formAction } from '@crombolo/crombolo/server'
import { trader } from '../../../schema/member-types/trader.type.ts'

export const signUp = formAction(trader, async (entry) => entry.accept())
export const anyForm = formAction(async (entry) => entry.accept())
export const ordinary = async () => ok('done')
`,
}

const TABLE_BOOKINGS = `import { defineForm } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you.</p>
    ) : (
      <>
        {fields.name}
        {fields.email}
        {fields.guests}
        {submit('Send')}
      </>
    ),
)
`

const folder = (name: string) => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', `${name}-`))
  made.push(root)
  return root
}

// ------------------------------------------------------------------ the file

describe('the file it writes', () => {
  const type = { alias: 'tableBooking', file: 'content-types/tableBooking.type.ts' }
  const member = { alias: 'member', file: '../schema/member-types/member.type.ts' }
  const book = { name: 'book', file: 'actions/bookings.ts' }
  const base = { type, asks: ['name', 'email'], names: false }
  const cases: Array<[string, NewSiteForm]> = [
    ['with an action', { ...base, alias: 'tableBookings', name: 'Table bookings', action: book }],
    ['short, on one line', { ...base, alias: 'a', name: 'A' }],
    ['with an apostrophe in its name', { ...base, alias: 'ours', name: "Ada's", action: book }],
    [
      'in a folder, over the member type',
      {
        alias: 'tradeSignUp',
        folder: 'members/trade',
        name: 'Trade sign-up',
        type: member,
        asks: ['name', 'email', 'password', 'tradingName'],
        names: true,
        action: { name: 'signUp', file: 'actions/shop/trade.ts' },
      },
    ],
    [
      'asking more than a line holds',
      {
        alias: 'long',
        name: 'Long',
        type: member,
        asks: ['name', 'email', 'username', 'password', 'aPropertyWithALongName', 'anotherOfThem'],
        names: true,
        action: { name: 'default', file: 'actions/trade.ts' },
      },
    ],
    [
      'where one name is the type’s, the action’s and its own',
      {
        ...base,
        alias: 'Enquiry',
        name: 'Enquiry',
        type: { alias: 'Enquiry', file: 'content-types/Enquiry.type.ts' },
        action: { name: 'Enquiry', file: 'actions/enquiry.ts' },
      },
    ],
  ]

  test.each(cases)('is as the formatter leaves it, %s', (_, form) => {
    const text = siteFormText(form)
    const formatted = Bun.spawnSync(
      ['bunx', 'biome', 'check', '--write', '--stdin-file-path=components/forms/form.tsx'],
      { cwd: ROOT, stdin: Buffer.from(text) },
    )
    expect(formatted.stdout.toString(), formatted.stderr.toString()).toBe(text)
  })

  test('draws each field whole in order, then the button, and says thank you', () => {
    expect(
      siteFormText({
        ...(cases[0] as [string, NewSiteForm])[1],
        asks: ['name', 'email', 'guests'],
      }),
    ).toBe(TABLE_BOOKINGS)
  })
})

describe('the fields its markup leaves out', () => {
  const form = {
    alias: 'enquiry',
    fields: ['name', 'email', 'note'].map((alias) => ({ alias })),
  } as unknown as SiteForm
  const left = (markup: string) =>
    fieldsLeftOut(
      `import { defineForm } from '@crombolo/crombolo'\n\nexport const Enquiry = defineForm({ name: 'E', type: enquiry }${markup})\n`,
      form,
    )

  test.each([
    ['no markup draws them all', '', []],
    ['by name', ', ({ fields, submit }) => <>{fields.name}{submit}</>', ['email', 'note']],
    ['from its parts', ', ({ fields }) => <>{fields.name.input}{fields?.note}</>', ['email']],
    ['under another name', ', ({ fields: f }) => <>{f.name}{f["email"]}</>', ['note']],
    ['taken apart', ', ({ fields: { name, email: at } }) => <>{name}{at}</>', ['note']],
    ['of all it is given', ', (form) => <>{form.fields.email}</>', ['name', 'note']],
    ['none drawn', ', ({ submit }) => <>{submit}</>', ['name', 'email', 'note']],
    [
      'one in a comment',
      ', ({ fields }) => <>{/* fields.note */}{fields.name}</>',
      ['email', 'note'],
    ],
    [
      'beside words that say fields',
      ", ({ fields }) => <p>Don't leave the fields below empty: {fields.name}</p>",
      ['email', 'note'],
    ],
    ['handed on whole', ', ({ fields }) => <Rows {...fields} />', []],
    ['each in turn', ', ({ fields }) => <>{Object.values(fields)}</>', []],
    ['taken with the rest', ', ({ fields: { name, ...rest } }) => <Rows {...rest} />', []],
    ['written elsewhere', ', Markup', []],
  ] as Array<[string, string, string[]]>)('%s', (_, markup, expected) => {
    expect(left(markup)).toEqual(expected)
  })
})

test('an action says in its code which type it is written for', () => {
  const read = formActionReader(
    new Map([
      [
        'actions/all.ts',
        `import { formAction, interceptable } from '@crombolo/crombolo/server'
import * as server from '@crombolo/crombolo/server'
import { tableBooking as booking } from '../content-types/tableBooking.type.ts'

export const wrapped = interceptable(formAction(booking, async (entry) => entry.accept()), {})
export const any = formAction(async (entry) => entry.accept())
export const namespaced = server.formAction(booking, async (entry) => entry.accept())
const inner = formAction(booking, async (entry) => entry.accept())
export { inner as renamed }
export * from '../lib/more.ts'
export async function ordinary(form) { return form }
export const operation = interceptable('Do it', async () => {})
`,
      ],
      [
        'lib/more.ts',
        `import { formAction } from '@crombolo/crombolo/server'
export const more = formAction(async (entry) => entry.accept())
`,
      ],
    ]),
  )
  const of = (name: string) => read('actions/all.ts', name)
  for (const name of ['wrapped', 'namespaced', 'renamed'])
    expect(of(name), name).toEqual({ type: 'tableBooking' })
  for (const name of ['any', 'more']) expect(of(name), name).toEqual({ type: null })
  for (const name of ['ordinary', 'operation', 'gone']) expect(of(name), name).toBeUndefined()
})

// ------------------------------------------------------------------ in the back office

const FORMS = `${BACKOFFICE}/crombolo/api/site-forms`

/** Someone in a group holding these sections alone. */
async function asGroup(
  h: Harness,
  alias: string,
  ...sections: Array<keyof typeof SECTION_ALIASES>
) {
  const created = await h.post(`${V1}/user-group`, {
    name: alias,
    alias,
    sections: sections.map((section) => SECTION_ALIASES[section]),
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions: ['Umb.Document.Read'],
    permissions: [],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  return signInAsGroup(h, alias)
}

async function site(config: Partial<CromboloConfig> = {}, files: Record<string, string> = {}) {
  const root = folder('new-forms')
  writeFiles(root, { ...FILES, ...files })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const sendAs =
    (client: Harness) => (method: string, path: string, body?: unknown, workspace?: string) =>
      client.call(path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
  const send = sendAs(h)
  const make = async (asked: object, workspace?: string) => {
    const answer = await send('POST', `${FORMS}/new`, asked, workspace)
    const said = (await answer.json()) as { path?: string; message?: string }
    return { status: answer.status, ...said }
  }
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  return { h, db: h.server.db, root, send, sendAs, make, read }
}

interface Choices {
  types: Array<{ alias: string; kind: string; fields: Array<{ alias: string; name: string }> }>
  actions: Array<{ id: string; type: string | null }>
  readOnlyBecause: string | null
}
interface Read {
  path: string
  content: string
  readOnlyBecause: string | null
  usedBy: string[]
  form?: {
    type: { alias: string; key: string; kind: string }
    action: { id: string; module: string | null } | null
    fields: Array<{ alias: string; placed: boolean }>
    entries: { key: string; count: number } | null
  }
  problem?: { line: number; message: string }
}

const json = async <T>(answer: Response) => (await answer.json()) as T
const fileOf = (path: string) => `${FORMS}/file?path=${encodeURIComponent(path)}`
const ASKED = { alias: 'tableBookings', name: 'Table bookings', type: 'tableBooking' }

describe('New form', () => {
  test('offers the forms’ types, then the member and page types, and the forms’ actions', async () => {
    const { send } = await site()
    const { types, actions, readOnlyBecause } = await json<Choices>(
      await send('GET', `${FORMS}/new`),
    )
    expect(readOnlyBecause).toBeNull()
    // A composition is no type a form may be over, and a member type of no file cannot be imported.
    expect(types.map((type) => [type.kind, type.alias])).toEqual([
      ['form', 'tableBooking'],
      ['member', 'trader'],
      ['page', 'homePage'],
    ])
    expect(types.map((type) => type.fields.map((field) => field.alias))).toEqual([
      [],
      ['name', 'email', 'username', 'password', 'tradingName', 'vatNumber'],
      ['heading'],
    ])
    expect(actions).toEqual([
      { id: 'bookings.book', type: 'tableBooking' },
      { id: 'shop/trade.anyForm', type: null },
      { id: 'shop/trade.signUp', type: 'trader' },
    ])
  })

  test('writes the file, its folder made, audited as its maker’s', async () => {
    const { db, make, read } = await site()
    expect(await make({ ...ASKED, action: 'bookings.book' })).toEqual({
      status: 201,
      path: 'forms/tableBookings.tsx',
    })
    expect(read(BOOKINGS)).toBe(TABLE_BOOKINGS)
    const audit = await db.q
      .selectFrom('audit_entry')
      .select(['entity_key', 'action'])
      .where('entity_type', '=', 'PartialView')
      .execute()
    expect(audit).toEqual([{ entity_key: '/forms/tableBookings.tsx', action: 'Create' }])
  })

  test('asks over the member type what was ticked and no more, in the type’s order', async () => {
    const { make, read } = await site()
    const { path } = await make({
      alias: 'signUp',
      name: 'Sign-up',
      type: 'trader',
      fields: ['tradingName', 'password', 'email'],
      folder: 'members',
    })
    expect(path).toBe('forms/members/signUp.tsx')
    const content = read(`components/${path}`)
    expect(content).toContain(
      "import { trader } from '../../../schema/member-types/trader.type.ts'",
    )
    expect(content).toContain("fields: ['email', 'password', 'tradingName']")
    expect(content).not.toContain('vatNumber')
    expect(content).not.toContain('username')
  })

  test.each([
    ['no name', { name: ' ' }, 400, 'Give the form a name.'],
    ['a name that is no alias', { alias: '' }, 400, '"Table bookings" cannot name a form'],
    ['the name of every form’s markup', { alias: 'default' }, 400, 'cannot name a form'],
    ['a type there is not', { type: 'gone' }, 404, 'There is no type "gone"'],
    ['a composition', { type: 'shared' }, 404, 'There is no type "shared"'],
    ['fields of a form’s type', { fields: ['name'] }, 400, 'the form asks all it does'],
    ['none ticked', { type: 'trader', fields: [] }, 400, 'Choose the fields of "Trader"'],
    ['a field it has not', { type: 'trader', fields: ['nope'] }, 404, 'no field "nope"'],
    ['one nobody can fill in', { type: 'homePage', fields: ['body'] }, 404, 'no field "body"'],
    ['a password of a page', { type: 'homePage', fields: ['password'] }, 404, '"password"'],
    ['an action there is not', { action: 'gone.book' }, 404, 'There is no action "gone.book"'],
    [
      'another type’s action',
      { action: 'shop/trade.signUp' },
      400,
      'written for the type "trader"',
    ],
    ['a folder outside', { folder: '../actions' }, 400, 'not a name for a folder'],
  ])('is refused with %s', async (_, asked, status, message) => {
    const { make } = await site()
    const refused = await make({ ...ASKED, ...asked })
    expect(refused.status).toBe(status)
    expect(refused.message).toContain(message)
  })

  test('a name whose file is there is refused, naming it, in any folder', async () => {
    const { make } = await site(
      {},
      { 'components/forms/old/tableBookings.tsx': TABLE_BOOKINGS.replaceAll("'../", "'../../") },
    )
    expect(await make(ASKED)).toEqual({
      status: 409,
      message: 'There is already a form in components/forms/old/tableBookings.tsx.',
    })
    expect((await make({ ...ASKED, alias: 'TableBookings' })).message).toBe(
      'There is already a form in components/forms/old/tableBookings.tsx.',
    )
  })

  test('the form made passes the check and the type check, draws, sends and keeps its entry', async () => {
    const { h, db, root, send, make } = await site(
      {},
      {
        'components/content-types/homePage.tsx': `import { TableBookings } from '../forms/tableBookings.tsx'

export default function HomePage() {
  return (
    <main>
      <TableBookings />
    </main>
  )
}
`,
      },
    )
    expect((await make({ ...ASKED, action: 'bookings.book' })).status).toBe(201)
    const checked = await checkComponents({
      componentsDir: join(root, 'components'),
      siteDir: root,
      schemaDir: join(root, 'schema'),
    })
    expect(checked.problems).toEqual([])
    expect(checked.types).toEqual({ checked: true, problems: [] })

    await h.server.snapshots.refresh()
    const typeKey = (await new ContentTypeRepository(db).byAlias('homePage'))?.key
    const page = await send('POST', `${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    const key = page.headers.get('umb-generated-resource')
    await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
    await h.server.cache.fresh()
    const visit = async (cookie?: string) =>
      (
        await h.server.fetch(new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }))
      ).text()
    const html = await visit()
    expect(html).toContain('>Send</button>')
    const body = new FormData()
    for (const name of ['__return', ACTION_FORM_FIELD, ACTION_PLACE_FIELD]) {
      const value = new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1]
      if (value) body.set(name, value)
    }
    for (const [name, value] of [
      ['name', 'Ada'],
      ['email', 'ada@example.test'],
      ['guests', '4'],
    ] as const)
      body.set(name, value)
    const sent = await h.server.fetch(
      new Request(`${ORIGIN}/crombolo/actions/bookings.book`, { method: 'POST', body }),
    )
    expect(sent.status).toBe(303)
    const flash = /crombolo-action=[^;]+/.exec(sent.headers.get('set-cookie') ?? '')?.[0]
    expect(await visit(flash)).toContain('Thank you.')
    expect(await new FormEntryRepository(db).count('tableBookings')).toBe(1)
    const { form } = await json<Read>(await send('GET', fileOf('forms/tableBookings.tsx')))
    expect(form?.entries).toEqual({ key: 'tableBookings', count: 1 })
  })
})

describe('a form’s editor', () => {
  const withForm = { [BOOKINGS]: TABLE_BOOKINGS }

  test('lists the forms’ files, and says a form’s type, action, fields and entries', async () => {
    const { db, send } = await site({}, withForm)
    const tree = await json<{ items: unknown[] }>(
      await send('GET', `${BACKOFFICE}/crombolo/api/forms`),
    )
    expect(tree.items).toEqual([
      {
        alias: 'tableBookings',
        file: 'tableBookings.tsx',
        path: 'forms/tableBookings.tsx',
        folder: '',
        name: 'Table bookings',
        key: 'tableBookings',
        fieldCount: 3,
      },
    ])
    const read = await json<Read>(await send('GET', fileOf('forms/tableBookings.tsx')))
    expect(read).toMatchObject({ content: TABLE_BOOKINGS, readOnlyBecause: null, usedBy: [] })
    expect(read.form).toMatchObject({
      type: {
        alias: 'tableBooking',
        kind: 'form',
        key: (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key,
      },
      action: { id: 'bookings.book', module: 'bookings.ts' },
      fields: ['name', 'email', 'guests'].map((alias) => ({ alias, placed: true })),
      entries: { key: 'tableBookings', count: 0 },
    })
    for (const path of ['actions/bookings.ts', '../package.json', 'forms/gone.tsx'])
      expect((await send('GET', fileOf(path))).status, path).toBe(404)
  })

  test('follows the file as it is changed, and marks a field its markup leaves out', async () => {
    const { send, read } = await site({}, withForm)
    const said = async (content: string) =>
      json<Read>(await send('POST', `${FORMS}/file`, { path: 'forms/tableBookings.tsx', content }))
    const changed = await said(
      TABLE_BOOKINGS.replace('        {fields.guests}\n', '')
        .replace("import { book } from '../actions/bookings.ts'\n", '')
        .replace(', action: book', ''),
    )
    expect(changed.form?.action).toBeNull()
    expect(changed.form?.fields.filter((field) => !field.placed)).toEqual([
      { alias: 'guests', placed: false },
    ])
    expect((await said(TABLE_BOOKINGS.replace("'Table bookings'", 'title'))).problem).toMatchObject(
      {
        line: 6,
        message: expect.stringContaining('name'),
      },
    )
    expect((await said('export const a = 1\n')).problem?.line).toBe(1)
    expect(read(BOOKINGS)).toBe(TABLE_BOOKINGS)
  })

  test('says what draws a form, for deleting it', async () => {
    const { send } = await site(
      {},
      {
        ...withForm,
        'components/content-types/homePage.tsx': `import { TableBookings } from '../forms/tableBookings.tsx'

export default () => <TableBookings />
`,
      },
    )
    const read = await json<Read>(await send('GET', fileOf('forms/tableBookings.tsx')))
    expect(read.usedBy).toEqual(['content-types/homePage.tsx'])
  })

  test('is read only without Code and where code is locked, saying why, with no form made', async () => {
    const { h, sendAs } = await site({}, withForm)
    const modeller = await asGroup(h, 'modeller', 'site', 'types')
    const reader = sendAs(modeller)
    const read = await json<Read>(await reader('GET', fileOf('forms/tableBookings.tsx')))
    expect(read.readOnlyBecause).toBe('code')
    // Someone who may not read entries is not told how many there are.
    expect(read.form?.entries).toBeNull()
    expect((await reader('POST', `${FORMS}/new`, ASKED)).status).toBe(403)
    const editor = sendAs(await asGroup(h, 'pages', 'site'))
    expect((await editor('GET', `${FORMS}/new`)).status).toBe(403)

    const locked = await site({ code: 'locked' }, withForm)
    expect((await json<Choices>(await locked.send('GET', `${FORMS}/new`))).readOnlyBecause).toBe(
      'locked',
    )
    expect((await locked.send('POST', `${FORMS}/new`, ASKED)).status).toBe(403)
  })

  test('in a workspace it is over the workspace’s own types and actions', async () => {
    const { send, make, root } = await site()
    const opened = await json<{ key: string }>(
      await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' }),
    )
    const enc = (path: string) => encodeURIComponent(path)
    const actions = 'components/actions/bookings.ts' as const
    const changed = await send(
      'PUT',
      `${V1}/partial-view/${enc('/actions/bookings.ts')}`,
      { content: `${FILES[actions]}export const hold = book\n` },
      opened.key,
    )
    expect(changed.status, await changed.clone().text()).toBe(200)
    const asked = { ...ASKED, action: 'bookings.hold' }
    expect((await make(asked)).status).toBe(404)
    const { path, status } = await make(asked, opened.key)
    expect(status).toBe(201)
    const there = await json<Read>(await send('GET', fileOf(path as string), undefined, opened.key))
    expect(there.content).toContain("import { hold } from '../actions/bookings.ts'")
    expect(there.form?.action).toEqual({ id: 'bookings.hold', module: 'bookings.ts' })
    expect((await send('GET', fileOf(path as string))).status).toBe(404)
    expect(existsSync(join(root, BOOKINGS))).toBe(false)
  })
})

// ------------------------------------------------------------------ a form's type

describe('a form’s type in the type designer', () => {
  const dataType = async (h: Harness, alias: string) => {
    const { DataTypeRepository } = await import('@crombolo/data')
    return { id: (await new DataTypeRepository(h.server.db).byAlias(alias))?.key as string }
  }
  const property = (
    alias: string,
    name: string,
    type: { id: string },
    form: object,
    n: number,
  ) => ({
    id: crypto.randomUUID(),
    container: null,
    sortOrder: n,
    alias,
    name,
    description: null,
    dataType: type,
    variesByCulture: false,
    variesBySegment: false,
    validation: { mandatory: false, mandatoryMessage: null, regEx: null, regExMessage: null, form },
    appearance: { labelOnTop: false },
  })

  test('is made from nothing, and its file reads as one written by hand', async () => {
    const { h, send, read, root } = await site()
    const id = crypto.randomUUID()
    const of = (alias: string) => dataType(h, alias)
    const properties = [
      property('guests', 'Guests', await of('numeric'), { min: 1, max: 12 }, 0),
      property('topic', 'Topic', await of('dropdown'), { choices: [' Lunch ', '', 'Dinner'] }, 1),
      property('menu', 'Menu', await of('upload'), { accept: ['.pdf'], maxSizeKb: 500 }, 2),
      property(
        'seat',
        'Where would you like to sit?',
        await of('dropdown'),
        {
          choices: ['Window', 'Private room'],
          sensitive: true,
          autocomplete: 'off',
          showWhen: {
            all: [
              { field: 'guests', greaterThan: 1 },
              { field: 'topic', equals: 'Dinner' },
            ],
          },
        },
        3,
      ),
    ]
    const type = {
      id,
      parent: null,
      alias: 'dinner',
      name: 'Dinner',
      description: null,
      icon: 'icon-notepad',
      allowedAsRoot: false,
      variesByCulture: false,
      variesBySegment: false,
      isElement: false,
      allowedInLibrary: false,
      properties,
      containers: [],
      allowedDocumentTypes: [],
      compositions: [],
      allowedTemplates: [],
      defaultTemplate: null,
      collection: null,
      cleanup: {
        preventCleanup: false,
        keepAllVersionsNewerThanDays: null,
        keepLatestVersionPerDayForDays: null,
        form: { minimumSubmitSeconds: 3, maxEntries: 200, requiresApproval: true },
      },
      // The client calls whatever is no block or composition a page.
      crombolo: { kind: 'page', folder: 'forms' },
    }
    const created = await send('POST', `${V1}/document-type`, type)
    expect(created.status, await created.clone().text()).toBe(201)
    const path = 'components/content-types/forms/dinner.type.ts'
    // The keys are the editor's own, as any type's made in the back office.
    const text = read(path).replace(/ *key: '[0-9a-f-]{36}',\n?/g, '')
    expect(text).toContain(
      "import { dropdown, formType, numeric, upload } from '@crombolo/crombolo/schema'",
    )
    expect(text).toContain('export const dinner = formType({')
    expect(text).toContain('minimumSubmitSeconds: 3,')
    expect(text).toContain('maxEntries: 200,')
    expect(text).toContain("choices: ['Lunch', 'Dinner']")
    expect(text).toContain("accept: ['.pdf']")
    expect(text).toContain("{ field: 'guests', greaterThan: 1 }")
    expect(text).toContain('sensitive: true')
    const formatted = Bun.spawnSync(['bunx', 'biome', 'format', `--stdin-file-path=${path}`], {
      cwd: ROOT,
      stdin: Buffer.from(read(path)),
    })
    expect(formatted.stdout.toString()).toBe(read(path))
    expect(loadSchemaDirectory(join(root, 'schema')).problems).toEqual([])

    // Read back, a field is changed, and one emptied loses what it said.
    const got = await json<typeof type>(await send('GET', `${V1}/document-type/${id}`))
    expect(got.cleanup.form).toEqual({
      minimumSubmitSeconds: 3,
      maxEntries: 200,
      requiresApproval: true,
    })
    expect(got.properties[3]?.validation.form).toEqual(properties[3]?.validation.form)
    const saved = await send('PUT', `${V1}/document-type/${id}`, {
      ...got,
      cleanup: { ...got.cleanup, form: {} },
      properties: got.properties.map((p) =>
        p.alias === 'seat'
          ? { ...p, validation: { ...p.validation, form: { choices: ['Window'] } } }
          : p.alias === 'guests'
            ? { ...p, validation: { ...p.validation, form: {} } }
            : p,
      ),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    const after = read(path)
    for (const gone of ['minimumSubmitSeconds', 'showWhen', 'sensitive: true', 'max: 12'])
      expect(after).not.toContain(gone)
    expect(after).toContain("choices: ['Window']")
    expect(after).toContain('maxSizeKb: 500')
  })

  test('is offered the data types a visitor can fill in alone', async () => {
    const { h, send } = await site()
    const { items } = await json<{ items: Array<{ key: string; alias: string; input: string }> }>(
      await send('GET', `${FORMS}/inputs`),
    )
    const of = (alias: string) => items.find((item) => item.alias === alias)
    expect(of('email')?.input).toBe('email')
    expect(of('dropdown')).toMatchObject({
      input: 'dropdown',
      key: (await dataType(h, 'dropdown')).id,
    })
    expect(of('richtext')).toBeUndefined()
  })

  test('what the check refuses is refused, and a page is made no form by a save', async () => {
    const { h, db, send, read } = await site()
    const key = (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key
    const type = await json<{ properties: object[] }>(
      await send('GET', `${V1}/document-type/${key}`),
    )
    const refused = await send('PUT', `${V1}/document-type/${key}`, {
      ...type,
      properties: [
        ...type.properties,
        property(
          'late',
          'Late',
          await dataType(h, 'textstring'),
          { showWhen: { field: 'gone', equals: 'x' } },
          9,
        ),
      ],
    })
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('the type has no property')
    expect(read(BOOKING)).toBe(FILES[BOOKING])

    const page = 'components/content-types/homePage.type.ts' as const
    const home = (await new ContentTypeRepository(db).byAlias('homePage'))?.key
    const was = await json<{ cleanup: object }>(await send('GET', `${V1}/document-type/${home}`))
    expect(was.cleanup).not.toHaveProperty('form')
    const saved = await send('PUT', `${V1}/document-type/${home}`, {
      ...was,
      cleanup: { ...was.cleanup, form: { maxEntries: 1 } },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(read(page)).toBe(FILES[page])
  })

  test('says why it is read only', async () => {
    const { h, db, sendAs } = await site()
    const key = (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key
    const path = `${BACKOFFICE}/crombolo/api/types/${key}/files`
    const modeller = sendAs(await asGroup(h, 'modeller', 'site', 'types'))
    expect(await json<object>(await modeller('GET', path))).toMatchObject({
      readOnlyBecause: 'code',
      editable: { type: false },
    })
    expect(await json<object>(await sendAs(h)('GET', path))).toMatchObject({
      readOnlyBecause: null,
    })
  })
})

// ------------------------------------------------------------------ from the command line

describe('rules as they are typed', () => {
  const fields = [
    { alias: 'guests', kind: 'number' },
    { alias: 'news', kind: 'boolean' },
    { alias: 'topic', kind: 'string' },
  ] as unknown as Parameters<typeof conditionTyped>[2]

  test.each([
    ['guests>1', { field: 'guests', greaterThan: 1 }],
    ['guests < 3', { field: 'guests', lessThan: 3 }],
    ['news=true', { field: 'news', equals: true }],
    ['topic!=Sales team', { field: 'topic', notEquals: 'Sales team' }],
    ['topic=1', { field: 'topic', equals: '1' }],
    ['topic endsWith .nz', { field: 'topic', endsWith: '.nz' }],
    ['topic isNotEmpty', { field: 'topic', isNotEmpty: true }],
  ])('%s', (text, rule) => {
    expect(conditionTyped([text], 'all', fields)).toEqual(rule as never)
  })

  test('several hold together or any of them, and one that is none is refused', () => {
    expect(conditionTyped(['guests>1', 'topic=x'], 'any', fields)).toHaveProperty('any')
    expect(conditionTyped(['guests>1', 'topic=x'], 'all', fields)).toHaveProperty('all')
    for (const text of ['guests', 'topic is x', 'topic isEmpty now', 'topic equals'])
      expect(typeof conditionTyped([text], 'all', fields), text).toBe('string')
  })
})

test('another data type takes away the settings its input has no use for', () => {
  const root = folder('field-settings')
  writeFiles(root, {
    ...FILES,
    [BOOKING]: FILES[BOOKING].replace("'Guests'", "'Guests', min: 1, autocomplete: 'off'"),
  })
  const { set } = loadSchemaDirectory(join(root, 'schema'))
  const type = set.contentTypes.find((one) => one.alias === 'tableBooking')
  if (!type) throw new Error('no type')
  const changed = updateProperty(type, 'guests', { dataType: 'textstring' }, set)
  expect(changed.ok && changed.type.properties[2]?.formField).toEqual({ autocomplete: 'off' })
})

describe('from the command line', () => {
  const at = (name: string): LocalSite => {
    const local = localSite(name)
    made.push(local.dir)
    writeFiles(local.dir, FILES)
    return local
  }
  const file = (site: LocalSite, path: string) => readFileSync(join(site.dir, path), 'utf8')
  const ran = (site: LocalSite, ...args: string[]) => {
    const done = cli(site, args)
    expect(done.code, done.err + done.out).toBe(0)
    return done.out
  }

  test('`forms new --type` writes the file New form does, and `forms remove` takes it away', async () => {
    const site = at('forms-new-cli')
    const { created } = JSON.parse(
      ran(
        site,
        'forms',
        'new',
        'tableBookings',
        '--type',
        'tableBooking',
        '--action',
        'bookings.book',
        '-o',
        'json',
      ),
    ) as { created: string[] }
    expect(created).toEqual([BOOKINGS])
    expect(file(site, BOOKINGS)).toBe(TABLE_BOOKINGS)
    ran(
      site,
      'forms',
      'new',
      'signUp',
      '--type',
      'trader',
      '--field',
      'email',
      '--field',
      'name',
      '--folder',
      'members',
    )
    expect(file(site, 'components/forms/members/signUp.tsx')).toContain("fields: ['name', 'email']")
    const { componentsDir } = site.config
    const { set } = loadSchemaDirectory(join(site.dir, 'schema'))
    expect(await siteFormFindings({ componentsDir, siteDir: site.dir, set })).toEqual([])

    const refused = (code: string, ...args: string[]) => {
      const done = cli(site, ['forms', ...args, '-o', 'json'])
      expect(done.code).not.toBe(0)
      expect(done.err + done.out).toContain(code)
    }
    refused(`There is already a form in ${BOOKINGS}`, 'new', 'tableBookings', '--type=tableBooking')
    refused('Choose the fields', 'new', 'other', '--type', 'trader')
    refused(
      'written for the type',
      'new',
      'other',
      '--type=tableBooking',
      '--action=shop/trade.signUp',
    )
    refused('--type', 'new', 'other', '--field', 'name')
    // Off a terminal there is no one to ask.
    refused('Name the type the form is over.', 'new', 'other')
    refused('Pass --type with one of tableBooking, trader, homePage', 'new', 'other')
    expect(existsSync(join(site.dir, 'components/forms/other.tsx'))).toBe(false)

    const home = join(site.dir, 'components/content-types/homePage.tsx')
    writeFileSync(
      home,
      "import { TableBookings } from '../forms/tableBookings.tsx'\n\nexport default () => <TableBookings />\n",
    )
    refused('content-types/homePage.tsx draws it', 'remove', 'tableBookings')

    const listed = JSON.parse(ran(site, 'forms', 'list', '-o', 'json'))
    expect(listed).toEqual({
      items: [
        expect.objectContaining({ alias: 'signUp', type: 'trader', asks: ['name', 'email'] }),
        {
          alias: 'tableBookings',
          key: 'tableBookings',
          name: 'Table bookings',
          type: 'tableBooking',
          asks: ['name', 'email', 'guests'],
          action: 'bookings.book',
          pages: null,
          elements: null,
          entries: null,
        },
      ],
      problems: [],
    })
    expect(ran(site, 'forms', 'show', 'tableBookings')).toContain(
      'sent to the action bookings.book',
    )
    ran(site, 'forms', 'remove', 'signUp')
    expect(existsSync(join(site.dir, 'components/forms/members/signUp.tsx'))).toBe(false)
  })

  test('`types property add` and `update` take a field’s settings, and `types update` the type’s', () => {
    const site = at('field-settings-cli')
    const property = (...args: string[]) => ran(site, 'types', 'property', ...args)
    property(
      'add',
      'tableBooking',
      'seat',
      '--type',
      'dropdown',
      '--name',
      'Seat',
      '--choice',
      'Window',
      '--choice',
      'Bar',
      '--sensitive',
      '--show-when',
      'guests>1',
      '--show-when',
      'name isNotEmpty',
    )
    expect(file(site, BOOKING)).toContain(`    seat: {
      type: dropdown,
      name: 'Seat',
      sensitive: true,
      choices: ['Window', 'Bar'],
      showWhen: {
        all: [
          { field: 'guests', greaterThan: 1 },
          { field: 'name', isNotEmpty: true },
        ],
      },
    },`)
    property(
      'add',
      'tableBooking',
      'menu',
      '--type',
      'upload',
      '--accept',
      'pdf',
      '--max-size-kb',
      '500',
      '--multiple',
    )
    property(
      'add',
      'tableBooking',
      'dish',
      '--type',
      'dropdown',
      '--choices-from-dictionary',
      'dishes',
    )
    property('update', 'tableBooking', 'guests', '--min', '1', '--max', '12', '--step', '1')
    property(
      'update',
      'tableBooking',
      'name',
      '--autocomplete',
      'name',
      '--maxlength',
      '80',
      '--mandatory-message',
      'Say who.',
    )
    const text = file(site, BOOKING)
    for (const written of [
      "accept: ['.pdf']",
      'maxSizeKb: 500',
      'multiple: true',
      "source: { kind: 'dictionary', parent: 'dishes' }",
      'min: 1',
      'max: 12',
      'step: 1',
      "autocomplete: 'name'",
      'maxlength: 80',
      "mandatoryMessage: 'Say who.'",
    ])
      expect(text).toContain(written)

    property('update', 'tableBooking', 'seat', '--show-always', '--no-sensitive', '--choice', 'Bar')
    property('update', 'tableBooking', 'guests', '--min', '', '--max', '')
    property('update', 'tableBooking', 'menu', '--no-multiple', '--max-size-kb', '0')
    const after = file(site, BOOKING)
    for (const gone of [
      'showWhen',
      'sensitive: true',
      'Window',
      'min: 1',
      'max: 12',
      'multiple: true',
      'maxSizeKb',
    ])
      expect(after).not.toContain(gone)

    ran(
      site,
      'types',
      'update',
      'tableBooking',
      '--minimum-submit-seconds',
      '3',
      '--max-entries',
      '500',
    )
    expect(file(site, BOOKING)).toContain('  minimumSubmitSeconds: 3,\n  maxEntries: 500,\n')
    ran(site, 'types', 'update', 'tableBooking', '--requires-approval')
    expect(file(site, BOOKING)).toContain('  maxEntries: 500,\n  requiresApproval: true,\n')
    ran(site, 'types', 'update', 'tableBooking', '--no-requires-approval')
    expect(file(site, BOOKING)).not.toContain('requiresApproval')
    ran(site, 'types', 'update', 'tableBooking', '--max-entries', '0')
    expect(file(site, BOOKING)).not.toContain('maxEntries')
    expect(file(site, BOOKING)).toContain('minimumSubmitSeconds: 3')

    const before = file(site, BOOKING)
    const refused = (words: string, ...args: string[]) => {
      const done = cli(site, ['types', ...args])
      expect(done.code, args.join(' ')).not.toBe(0)
      expect((done.err + done.out).replace(/\s+/g, ' ')).toContain(words)
    }
    refused('takes no `choices`', 'property', 'update', 'tableBooking', 'guests', '--choice', 'a')
    refused('is not a rule', 'property', 'update', 'tableBooking', 'seat', '--show-when', 'guests')
    refused(
      'one of --choice',
      'property',
      'update',
      'tableBooking',
      'seat',
      '--choice',
      'a',
      '--choices-from-dictionary',
      'b',
    )
    refused("is not a form's type", 'property', 'update', 'homePage', 'heading', '--maxlength', '9')
    refused(
      "is not a form's type",
      'property',
      'add',
      'homePage',
      'more',
      '--type',
      'textstring',
      '--autocomplete',
      'name',
    )
    refused("is not a form's type", 'update', 'homePage', '--max-entries', '5')
    expect(file(site, BOOKING)).toBe(before)
  })
})
