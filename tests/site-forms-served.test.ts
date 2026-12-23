/**
 * Story 741: a form as a component, on a site: drawn by a page and a block, over a type of
 * its own and over the member type, a step of it checked by the server with nothing stored,
 * in Main and in a workspace's own process, and what the command line says of it.
 */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTION_FORM_FIELD,
  ACTION_PLACE_FIELD,
  ACTION_STEP_FIELD,
  KEEP_ENTRIES_ACTION,
} from '@crombolo/common'
import { AuditLog, ContentTypeRepository, FormEntryRepository } from '@crombolo/data'
import { checkComponents, signActionForm } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite } from './support/local-site.ts'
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

const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/shopper.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const shopper = memberType({
  name: 'Shopper',
  properties: { tradingName: { type: textstring, name: 'Trading name', mandatory: true } },
})
`,
  'components/content-types/tableBooking.type.ts': `import { dropdown, email, formType, textstring, upload } from '@crombolo/crombolo/schema'

export const tableBooking = formType({
  name: 'Table booking',
  properties: {
    name: { type: textstring, name: '{#bookings.name}', mandatory: true },
    email: { type: email, name: 'Your email', mandatory: true },
    occasion: { type: dropdown, name: 'Occasion', source: { kind: 'dictionary', parent: 'occasions' } },
    menu: { type: upload, name: 'Your menu', maxSizeKb: 1 },
    company: {
      type: textstring,
      name: 'Company',
      mandatory: true,
      showWhen: { field: 'name', equals: 'Acme' },
    },
  },
})
`,
  'components/content-types/bookingBlock.type.ts': `import { blockType } from '@crombolo/crombolo/schema'

export const bookingBlock = blockType({ name: 'Booking block' })
`,
  'components/data-types/blocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { bookingBlock } from '../content-types/bookingBlock.type.ts'

export const blocks = dataType({
  name: 'Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: {},
  blocks: [{ element: bookingBlock }],
})
`,
  'components/content-types/formsPage.type.ts': `import { pageType, textarea } from '@crombolo/crombolo/schema'
import { blocks } from '../data-types/blocks.type.ts'

export const formsPage = pageType({
  name: 'Forms page',
  allowAtRoot: true,
  properties: {
    blocks: { type: blocks, name: 'Blocks' },
    suggestion: { type: textarea, name: 'Suggestion' },
  },
})
`,
  'components/content-types/bookingBlock.tsx': `import { TableBookings } from '../forms/tableBookings.tsx'

export default function BookingBlock() {
  return <section id="block"><TableBookings /></section>
}
`,
  'components/content-types/formsPage.tsx': `import { Blocks } from '@crombolo/crombolo'
import { SignUp } from '../forms/members/signUp.tsx'
import { Suggestions } from '../forms/suggestions.tsx'
import { TableBookings } from '../forms/tableBookings.tsx'

export default function FormsPage({ model }) {
  return (
    <main>
      <section id="one"><TableBookings /></section>
      <section id="two"><TableBookings /></section>
      <Blocks items={model.value('blocks')} />
      <section id="sign-up"><SignUp /></section>
      <section id="suggest"><Suggestions /></section>
    </main>
  )
}
`,
  'components/actions/bookings.ts': `import { Outcome, ok } from '@crombolo/common'

export async function book(form) {
  globalThis.bookings = [...(globalThis.bookings ?? []), [...form.keys()]]
  if (form.get('name') === 'Nobody')
    return Outcome.unprocessableContent([{ field: 'name', message: 'Say who.' }])
  return ok({ name: form.get('name') })
}

export const signUp = async () => ok()
`,
  'components/forms/tableBookings.tsx': `import { defineForm, FormStep } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Your table is booked.</p>
    ) : (
      <>
        <FormStep title="You">{fields.name}{fields.email}</FormStep>
        <FormStep title="More">{fields.company}</FormStep>
        <FormStep title="Your visit">{fields.occasion}{fields.menu}</FormStep>
        {submit('Book')}
      </>
    ),
)
`,
  'components/forms/members/signUp.tsx': `import { defineForm } from '@crombolo/crombolo'
import { shopper } from '../../../schema/member-types/shopper.type.ts'
import * as bookings from '../../actions/bookings.ts'

export const SignUp = defineForm(
  {
    name: 'Sign-up',
    type: shopper,
    fields: ['email', 'password', { property: 'tradingName', caption: 'Your company' }],
    action: bookings.signUp,
  },
  ({ fields, submit }) => <>{fields.email}{fields.password}{fields.tradingName}{submit}</>,
)
`,
  'components/forms/suggestions.tsx': `import { defineForm } from '@crombolo/crombolo'
import { formsPage } from '../content-types/formsPage.type.ts'

export const Suggestions = defineForm({ name: 'Suggestions', type: formsPage, fields: ['suggestion'] })
`,
}

async function site(options: { workspaces?: boolean; file?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-forms-'))
  made.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      ...(options.workspaces
        ? {
            schemaWritable: true,
            workspaces: true,
            workspacesHost: '{workspace}.preview.test',
            // A process of its own opens a database in a file; one in memory is drawn by the node.
            ...(options.file ? { sqliteFile: join(root, 'site.sqlite') } : {}),
          }
        : {}),
    },
  })
  open.push(h)
  const db = h.server.db
  const types = new ContentTypeRepository(db)
  const typeKey = (await types.byAlias('formsPage'))?.key as string
  const blockType = (await types.byAlias('bookingBlock'))?.key as string
  const word = async (name: string, translation: string, parent: string | null = null) => {
    const answer = await h.post(`${V1}/dictionary`, {
      name,
      parent: parent ? { id: parent } : null,
      translations: [{ isoCode: 'en-US', translation }],
    })
    expect(answer.status, await answer.clone().text()).toBe(201)
    return answer.headers.get('umb-generated-resource') as string
  }
  await word('bookings.name', 'Your name')
  const birthday = await word('birthday', 'A birthday', await word('occasions', 'Occasions'))
  const block = crypto.randomUUID()
  const created = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [
      {
        alias: 'blocks',
        culture: null,
        segment: null,
        value: {
          layout: { 'Umbraco.BlockList': [{ contentKey: block }] },
          contentData: [{ key: block, contentTypeKey: blockType, values: [] }],
          settingsData: [],
          expose: [{ contentKey: block, culture: null, segment: null }],
        },
      },
    ],
    variants: [{ culture: null, segment: null, name: 'Forms' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  const published = await h.put(`${V1}/document/${key}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(published.status, await published.clone().text()).toBe(200)
  await h.server.cache.fresh()
  const visit = async (cookie?: string) => {
    const response = await h.server.fetch(
      new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }),
    )
    return { status: response.status, html: await response.text() }
  }
  return { h, db, root, birthday, visit }
}

/** The part of a page in one of its sections. */
const section = (html: string, id: string) =>
  new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`).exec(html)?.[1] ?? ''

const hidden = (html: string, name: string) =>
  new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1] as string

/** What the browser sends of a form: its hidden fields, and what a visitor typed. */
function sending(html: string, typed: Record<string, string | File>, step: string[] = []) {
  const body = new FormData()
  for (const name of ['__return', ACTION_FORM_FIELD, ACTION_PLACE_FIELD]) {
    const value = hidden(html, name)
    if (value) body.set(name, value)
  }
  for (const [name, value] of Object.entries(typed)) body.set(name, value)
  for (const name of step) body.append(ACTION_STEP_FIELD, name)
  return body
}

const send = (
  h: Harness,
  action: string,
  body: FormData,
  json = true,
  origin = ORIGIN,
  cookie = '',
) =>
  h.server.fetch(
    new Request(`${origin}/crombolo/actions/${action}`, {
      method: 'POST',
      body,
      headers: {
        ...(json ? { accept: 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
      },
      redirect: 'manual',
    }),
  )

const calls = () => (globalThis as { bookings?: string[][] }).bookings ?? []

describe(`a form on a page (story 741, ${dialectUnderTest})`, () => {
  test('is drawn by its component, twice and in a block, over a member type and with no markup', async () => {
    const { visit, birthday } = await site()
    const { status, html } = await visit()
    expect(status, html).toBe(200)
    const [one, two, block] = ['one', 'two', 'block'].map((id) => section(html, id)) as [
      string,
      string,
      string,
    ]
    expect(one).toContain('action="/crombolo/actions/bookings.book"')
    expect(one).toContain('enctype="multipart/form-data"')
    expect(one).toContain('data-steps="true"')
    expect(one).toContain('>Your name<span')
    expect(one).toContain(`<option value="${birthday}">A birthday</option>`)
    expect(one).toContain('id="form-tableBookings-name"')
    expect(two).toContain('id="form-tableBookings-2-name"')
    expect(block).toContain('id="form-tableBookings-3-name"')

    const signUp = section(html, 'sign-up')
    expect(signUp).toContain('action="/crombolo/actions/bookings.signUp"')
    expect(signUp).toContain('type="password"')
    expect(signUp).toContain('>Your company<span')
    expect(signUp).not.toContain('left-out')

    const suggest = section(html, 'suggest')
    expect(suggest).toContain(`action="/crombolo/actions/${KEEP_ENTRIES_ACTION}"`)
    expect(suggest).toContain('<textarea id="form-suggestions-suggestion"')
  })

  test('a step is checked by the server, those fields alone, with nothing stored or run', async () => {
    const { h, db, visit } = await site()
    const form = section((await visit()).html, 'one')
    const before = calls().length
    const check = async (typed: Record<string, string | File>, step: string[], json = true) => {
      const answer = await send(h, 'bookings.book', sending(form, typed, step), json)
      return { status: answer.status, ...((await answer.json()) as { errors?: unknown }) }
    }
    expect(await check({ email: 'ada' }, ['name', 'email'])).toMatchObject({
      status: 422,
      errors: [
        { field: 'name', message: 'Your name is required' },
        { field: 'email', message: 'Your email must be an email address' },
      ],
    })
    expect(await check({ name: 'Ada' }, ['name'])).toEqual({ status: 200, ok: true } as never)
    // A condition is worked out from the steps before.
    expect(await check({ name: 'Acme' }, ['company'])).toMatchObject({
      status: 422,
      errors: [{ field: 'company', message: 'Company is required' }],
    })
    expect(await check({ name: 'Ada' }, ['company'])).toMatchObject({ status: 200 })
    expect(await check({ occasion: 'Wake' }, ['occasion'])).toMatchObject({
      errors: [{ field: 'occasion', message: 'Occasion is not one of the choices' }],
    })
    // An upload, by its size and by what the site takes.
    expect(await check({ menu: new File(['x'.repeat(2000)], 'menu.pdf') }, ['menu'])).toMatchObject(
      { errors: [{ field: 'menu', message: 'Your menu must be smaller than 1KB' }] },
    )
    expect(await check({ menu: new File(['x'], 'menu.aspx') }, ['menu'])).toMatchObject({
      errors: [{ field: 'menu', message: 'Your menu cannot be a .aspx file' }],
    })
    // A step sets no cookie to return to, whatever asked: it was never sent.
    const plain = await send(h, 'bookings.book', sending(form, { name: 'Ada' }, ['name']), false)
    expect(plain.status).toBe(200)
    expect(plain.headers.get('set-cookie')).toBeNull()
    expect(calls().length).toBe(before)
    expect(await new FormEntryRepository(db).count('tableBookings')).toBe(0)
  })

  test('a step of a form with no action is checked, and a member type’s password is', async () => {
    const { h, visit } = await site()
    const { html } = await visit()
    const suggest = await send(
      h,
      KEEP_ENTRIES_ACTION,
      sending(section(html, 'suggest'), {}, ['suggestion']),
    )
    expect(suggest.status).toBe(200)
    const signUp = await send(
      h,
      'bookings.signUp',
      sending(section(html, 'sign-up'), { password: 'short' }, ['password', 'tradingName']),
    )
    expect(await signUp.json()).toMatchObject({
      errors: [
        { field: 'password', message: 'Password must be at least 10 characters' },
        { field: 'tradingName', message: 'Your company is required' },
      ],
    })
  })

  test('a step with no signed field, a changed one, or another form’s, is refused', async () => {
    const { h, visit } = await site()
    const { html } = await visit()
    const form = section(html, 'one')
    const none = sending(form, {}, ['name'])
    none.delete(ACTION_FORM_FIELD)
    expect((await send(h, 'bookings.book', none)).status).toBe(403)
    const changed = sending(form, {}, ['name'])
    changed.set(ACTION_FORM_FIELD, `A${hidden(form, ACTION_FORM_FIELD)}`)
    expect((await send(h, 'bookings.book', changed)).status).toBe(403)
    const another = sending(section(html, 'sign-up'), {}, ['email'])
    expect((await send(h, 'bookings.book', another)).status).toBe(404)
    const gone = sending(form, {}, ['name'])
    gone.set(
      ACTION_FORM_FIELD,
      signActionForm(await secretOf(h), { form: 'gone', instance: 1, at: 1, culture: null }),
    )
    expect((await send(h, 'bookings.book', gone)).status).toBe(404)
  })

  test('sent to its action, the page says so in the form that was sent, or what was wrong', async () => {
    const { h, visit } = await site()
    const form = section((await visit()).html, 'two')
    const flash = async (typed: Record<string, string>) => {
      const answer = await send(h, 'bookings.book', sending(form, typed), false)
      expect(answer.status).toBe(303)
      return /crombolo-action=[^;]+/.exec(answer.headers.get('set-cookie') ?? '')?.[0]
    }
    const ada = { name: 'Ada', email: 'ada@example.test' }
    const { html: sent } = await visit(await flash(ada))
    expect(calls().at(-1)).toEqual(['name', 'email'])
    expect(section(sent, 'two')).toContain('role="status"><p>Your table is booked.</p></div>')
    expect(section(sent, 'one')).toContain('<form ')

    const { html: refused } = await visit(
      await flash({ name: 'Nobody', email: 'ada@example.test', password: 'hunter2hunter2' }),
    )
    expect(section(refused, 'two')).toContain('<li>Say who.</li>')
    expect(section(refused, 'two')).toContain('value="ada@example.test"')
    expect(refused).not.toContain('hunter2')
    expect(section(refused, 'one')).not.toContain('Say who.')
  })

  test('one that cannot be read fails the pages that draw it, and no other', async () => {
    const { h, root, visit } = await site()
    const path = 'components/forms/suggestions.tsx'
    writeFiles(root, { [path]: FILES[path].replace("name: 'Suggestions', ", '') })
    await h.server.snapshots.refresh()
    expect((await visit()).status).toBe(500)
    writeFiles(root, {
      'components/content-types/formsPage.tsx': FILES[
        'components/content-types/formsPage.tsx'
      ].replace('<Suggestions />', 'Soon'),
    })
    await h.server.snapshots.refresh()
    expect((await visit()).status).toBe(200)
  })
})

/** The key a site's forms are signed with. */
async function secretOf(h: Harness): Promise<string> {
  const { formSigningSecret } = await import('@crombolo/server')
  return formSigningSecret(h.server.db)
}

describe('in a workspace', () => {
  test.each([
    ["in the workspace's own process", true],
    ['on the node, where the database is in memory', false],
  ])('its form is drawn over its type, and a step checked against it, %s', async (_, file) => {
    const { h, db } = await site({ workspaces: true, file })
    const json = { 'content-type': 'application/json' }
    const call = (method: string, path: string, body: unknown, workspace?: string) =>
      h.call(path, {
        method,
        headers: { ...json, ...(workspace ? { 'crombolo-workspace': workspace } : {}) },
        body: JSON.stringify(body),
      })
    const api = `${BACKOFFICE}/crombolo/api/workspaces`
    const opened = await call('POST', api, { name: 'Spring' })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const { key } = (await opened.json()) as { key: string }
    const { WorkspaceFileRepository, WorkspaceRepository } = await import('@crombolo/data')
    const workspace = await new WorkspaceRepository(db).byKey(key)
    const type = 'components/content-types/tableBooking.type.ts' as const
    await new WorkspaceFileRepository(db).write(
      workspace?.id as number,
      type,
      FILES[type].replace(
        'properties: {',
        "properties: {\n    colour: { type: textstring, name: 'Colour', mandatory: true },",
      ),
      'additive',
    )
    const view = 'components/forms/tableBookings.tsx' as const
    await new WorkspaceFileRepository(db).write(
      workspace?.id as number,
      view,
      FILES[view].replace('{fields.name}', '{fields.colour}{fields.name}'),
      'additive',
    )

    const opening = await call('POST', `${api}/${key}/open`, { path: '/' })
    const jar: string[] = []
    const handed = await h.server.fetch(
      new Request(((await opening.json()) as { url: string }).url, { redirect: 'manual' }),
    )
    for (const cookie of handed.headers.getSetCookie()) jar.push(cookie.split(';')[0] as string)
    const origin = `http://${key.replaceAll('-', '')}.preview.test`
    const cookie = jar.join('; ')
    const drawn = await h.server.fetch(new Request(`${origin}/`, { headers: { cookie } }))
    const html = await drawn.text()
    expect(drawn.status, html).toBe(200)
    const form = section(html, 'one')
    expect(form).toContain('data-field="colour"')
    expect(section(html, 'sign-up')).toContain('type="password"')
    expect(hidden(form, ACTION_PLACE_FIELD)).toBeDefined()

    const posts = async () =>
      (await new AuditLog(db).page({ action: 'ActionPosted' }, { limit: 10 })).items.length
    const before = await posts()
    const body = sending(form, { name: 'Ada' }, ['colour', 'name'])
    const checked = await send(h, 'bookings.book', body, true, origin, cookie)
    expect(checked.status, await checked.clone().text()).toBe(422)
    expect(await checked.json()).toMatchObject({
      errors: [{ field: 'colour', message: 'Colour is required' }],
    })
    const passed = sending(form, { colour: 'Teal', name: 'Ada' }, ['colour', 'name'])
    expect((await send(h, 'bookings.book', passed, true, origin, cookie)).status).toBe(200)
    expect(await posts()).toBe(before)

    // Main asks what it always did.
    const main = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(await main.text()).not.toContain('data-field="colour"')
  })
})

describe('from the command line', () => {
  test('`forms list` and `forms show` say each form’s type, fields and action', () => {
    const at = localSite('site-forms-cli')
    made.push(at.dir)
    writeFiles(at.dir, FILES)
    const list = cli(at, ['forms', 'list', '-o', 'json'])
    expect(list.code, list.err + list.out).toBe(0)
    const { items, problems } = JSON.parse(list.out)
    expect(problems).toEqual([])
    expect(items).toMatchObject([
      {
        alias: 'signUp',
        type: 'shopper',
        asks: ['email', 'password', 'tradingName'],
        action: 'bookings.signUp',
      },
      { alias: 'suggestions', type: 'formsPage', asks: ['suggestion'], action: null },
      {
        alias: 'tableBookings',
        name: 'Table bookings',
        type: 'tableBooking',
        fields: 5,
        action: 'bookings.book',
      },
    ])
    const text = cli(at, ['forms', 'list']).out
    expect(text).toContain(
      'over shopper, asks email, password, tradingName; sent to bookings.signUp',
    )
    expect(text).toContain('asks suggestion; keeps its entries')

    const shown = cli(at, ['forms', 'show', 'tableBookings', '-o', 'json'])
    expect(JSON.parse(shown.out)).toMatchObject({
      alias: 'tableBookings',
      type: { alias: 'tableBooking', kind: 'form' },
      action: 'bookings.book',
      file: 'forms/tableBookings.tsx',
    })
    expect(JSON.parse(shown.out).fields).toHaveLength(5)
    const said = cli(at, ['forms', 'show', 'tableBookings']).out
    expect(said).toContain('over "tableBooking", a form\'s type')
    expect(said).toContain('sent to the action bookings.book')
    expect(said).toContain('text field, mandatory, shown when name equals Acme')

    // One with no name is said by both, and is a component to the commands that edit a form.
    const path = 'components/forms/suggestions.tsx'
    writeFiles(at.dir, { [path]: FILES[path].replace("name: 'Suggestions', ", '') })
    expect(cli(at, ['forms', 'list']).out).toContain(`[error]  ${path}:4: A form has a \`name\`.`)
    const refused = cli(at, ['forms', 'show', 'suggestions'])
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain(`${path}:4: A form has a \`name\`.`)
    const edit = cli(at, ['forms', 'update', 'tableBookings', '--name', 'Tables'])
    expect(edit.code).not.toBe(0)
    expect(edit.err).toContain('"tableBookings" is a component')
  })

  test('`components check` passes a good form, and names the file and line of a bad one', async () => {
    const at = localSite('site-forms-check')
    made.push(at.dir)
    writeFiles(at.dir, FILES)
    const check = async () =>
      (
        await checkComponents({
          componentsDir: at.config.componentsDir,
          schemaDir: at.config.schemaDir,
          siteDir: at.dir,
        })
      ).problems.map((one) => `${one.file} ${one.message}`)
    expect(await check()).toEqual([])
    const suggest = 'components/forms/suggestions.tsx'
    const booking = 'components/forms/tableBookings.tsx'
    writeFiles(at.dir, {
      [suggest]: FILES[suggest].replace(", fields: ['suggestion']", ''),
      [booking]: FILES[booking].replace('{fields.name}', ''),
      'components/forms/more.tsx': `import { defineForm } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

const title = ['More', 'forms'].join(' ')
export const TableBookings = defineForm({ name: title, type: tableBooking, action: book })
`,
      'components/forms/lost.tsx': `import { defineForm } from '@crombolo/crombolo'
import * as bookings from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm({ name: 'Lost', type: tableBooking, action: bookings.gone })
`,
    })
    const found = await check()
    expect(found).toContain(
      `${suggest}:4 A form over a page type names the properties a visitor may fill: write \`fields: ['…']\`.`,
    )
    expect(found).toContain(`${booking}:6 Its markup leaves out "name", which must be answered.`)
    expect(found).toContain('components/forms/lost.tsx:5 There is no action "bookings.gone".')
    expect(found).toContain("components/forms/more.tsx:6 A form's `name` is text, written out.")
    // By the command, with the compiler's own word on it.
    const run = cli(at, ['components', 'check'])
    expect(run.code).toBe(20)
    expect(run.out).toContain(`[error]  ${suggest}:4: A form over a page type`)
  })
})
