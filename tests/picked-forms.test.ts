/**
 * Story 749: a page shows the form an editor picked, on the page, in a block and from the Library,
 * and hands it their words: to its markup, and to its action apart from the visitor's answers. They
 * cannot be read in the page or changed. The form is given the page's dictionary.
 */
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_FORM_FIELD, ACTION_STEP_FIELD } from '@crombolo/common'
import { FormEntryRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { compileSeed, installBundleContent, pageShown, syncDomainsFile } from '@crombolo/server'
import { writeSeedPackage } from '../packages/cli/src/support/seed.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const KEY = '9c4a7d1e-0749-4b2a-9f31-6d8e2c5a7b40'
const GONE = '9c4a7d1e-0749-4b2a-9f31-6d8e2c5a7b41'
const TEAM = 'team@example.test'

const TYPES = `from '@crombolo/crombolo/schema'\n`
const ACTION = (root: string, by: string) => `import { appendFileSync } from 'node:fs'
import { formAction } from '@crombolo/crombolo/server'

export const send = formAction(async (entry) => {
  const { form, values, given } = entry
  appendFileSync(${JSON.stringify(join(root, 'calls.jsonl'))}, JSON.stringify({ by: '${by}', form, values, given }) + '\\n')
  return entry.accept()
})
`
const ENQUIRIES = `import { defineForm } from '@crombolo/crombolo'
import { send } from '../actions/enquiries.ts'
import { enquiry } from '../content-types/enquiry.type.ts'

export const Enquiries = defineForm(
  {
    key: '${KEY}',
    name: 'Enquiries',
    type: enquiry,
    action: send,
    values: ['button', 'thanks', 'recipients'],
  },
  ({ fields, submit, sent, values, dictionary }) =>
    sent ? (
      <p>{values.thanks || dictionary('forms.thanks')}</p>
    ) : (
      <div data-by="enquiries">{fields.name}{submit(values.button || dictionary('forms.send'))}</div>
    ),
)
`
const FILES = {
  'package.json': '{ "name": "site", "type": "module" }\n',
  'schema/schema.ts': SCHEMA_TS,
  'schema/languages.ts': `import { language } ${TYPES}
export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const esES = language({ iso: 'es-ES', name: 'Español', fallback: enUS })
`,
  'domains.ts': `import { siteDomains } ${TYPES}import { esES } from './schema/languages.ts'

export const domains = siteDomains([{ node: '/', host: '/es', culture: esES }])
`,
  'components/content-types/enquiry.type.ts': `import { formType, textstring } ${TYPES}
export const enquiry = formType({
  name: 'Enquiry',
  properties: { name: { type: textstring, name: '{#forms.name}', mandatory: true } },
})
`,
  'components/content-types/formBlock.type.ts': `import { blockType, formPicker, textstring } ${TYPES}
export const formBlock = blockType({
  name: 'Form',
  allowInLibrary: true,
  properties: {
    heading: { type: textstring, name: 'Heading' },
    form: { type: formPicker, name: 'Form' },
    button: { type: textstring, name: 'Button' },
    thanks: { type: textstring, name: 'Thanks' },
    recipients: { type: textstring, name: 'Tell' },
  },
})
`,
  'components/data-types/formBlocks.type.ts': `import { dataType } ${TYPES}import { formBlock } from '../content-types/formBlock.type.ts'

export const formBlocks = dataType({
  name: 'Form blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: formBlock }],
})
`,
  'components/data-types/formElement.type.ts': `import { dataType } ${TYPES}
export const formElement = dataType({
  name: 'Form element',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
  config: { allowedContentTypes: ['formBlock'] },
})
`,
  'components/content-types/formsPage.type.ts': `import { formPicker, pageType } ${TYPES}import { formBlocks } from '../data-types/formBlocks.type.ts'
import { formElement } from '../data-types/formElement.type.ts'

export const formsPage = pageType({
  name: 'Forms page',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [formsPage]
  },
  properties: {
    form: { type: formPicker, name: 'Form' },
    blocks: { type: formBlocks, name: 'Blocks', variesByCulture: true },
    shared: { type: formElement, name: 'Shared' },
  },
})
`,
  'components/content-types/formBlock.tsx': `import { Form } from '@crombolo/crombolo'

export default function FormBlock({ content }) {
  return (
    <section id={content.text('heading')}>
      <Form
        form={content.value('form')}
        values={{
          button: content.text('button'),
          thanks: content.text('thanks'),
          recipients: content.text('recipients'),
        }}
      />
    </section>
  )
}
`,
  'components/content-types/formsPage.tsx': `import { Blocks, Form } from '@crombolo/crombolo'
import FormBlock from './formBlock.tsx'

export default function FormsPage({ model }) {
  return (
    <main>
      <section id="page"><Form form={model.value('form')} /></section>
      <Blocks items={model.value('blocks')} />
      {(model.value('shared') ?? []).map((element) => <FormBlock content={element} />)}
    </main>
  )
}
`,
  'components/forms/enquiries.tsx': ENQUIRIES,
  'components/forms/callbacks.tsx': `import { defineForm } from '@crombolo/crombolo'
import { enquiry } from '../content-types/enquiry.type.ts'

export const Callbacks = defineForm({ name: 'Callbacks', type: enquiry })
`,
  'content/dictionary.ts': `import { dictionary } from '@crombolo/crombolo/content'

export default dictionary({
  'forms.name': { 'en-US': 'Your name', 'es-ES': 'Tu nombre' },
  'forms.send': { 'en-US': 'Send', 'es-ES': 'Enviar' },
  'forms.thanks': { 'en-US': 'Thanks' },
  'team.email': { 'en-US': '${TEAM}' },
})
`,
  'content/library/shared.ts': `import { element } from '@crombolo/crombolo/content'
import { formBlock } from '../../components/content-types/formBlock.type.ts'

export default element(formBlock, {
  name: 'Shared',
  values: { heading: 'library', form: 'enquiries', button: 'Ask the library' },
})
`,
  'content/pages/home.ts': `import { page } from '@crombolo/crombolo/content'
import { formsPage } from '../../components/content-types/formsPage.type.ts'

export default page(formsPage, { name: { 'en-US': 'Home', 'es-ES': 'Inicio' }, values: {} })
`,
  'content/pages/home/contact.ts': `import { page } from '@crombolo/crombolo/content'
import { formBlock } from '../../../components/content-types/formBlock.type.ts'
import { formsPage } from '../../../components/content-types/formsPage.type.ts'

export default page(formsPage, {
  name: { 'en-US': 'Contact', 'es-ES': 'Contacto' },
  values: {
    form: 'callbacks',
    shared: '/shared',
    'en-US': {
      blocks: [
        {
          type: formBlock,
          values: {
            heading: 'worded',
            form: 'enquiries',
            button: 'Ask us',
            thanks: 'See you, {#forms.name}',
            recipients: '{#team.email}',
          },
        },
        { type: formBlock, values: { heading: 'plain', form: 'enquiries' } },
      ],
    },
    'es-ES': { blocks: [{ type: formBlock, values: { heading: 'plain', form: 'enquiries' } }] },
  },
})
`,
  'content/pages/home/other.ts': `import { page } from '@crombolo/crombolo/content'
import { formsPage } from '../../../components/content-types/formsPage.type.ts'

export default page(formsPage, {
  name: { 'en-US': 'Other', 'es-ES': 'Otra' },
  values: { shared: '/shared' },
})
`,
  'content/pages/home/gone.ts': `import { page } from '@crombolo/crombolo/content'
import { formsPage } from '../../../components/content-types/formsPage.type.ts'

export default page(formsPage, {
  name: { 'en-US': 'Gone', 'es-ES': 'Ida' },
  values: { form: '${GONE}' },
})
`,
}

interface Call {
  by: string
  form: string
  values: Record<string, unknown>
  given: Record<string, unknown>
}

const open: Harness[] = []
const dirs: string[] = []
async function closeAll() {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'picked-forms-'))
  dirs.push(root)
  writeFiles(root, { ...FILES, 'components/actions/enquiries.ts': ACTION(root, 'main') })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      sqliteFile: join(root, 'site.sqlite'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const build = await compileSeed(h.server.db, h.server.config)
  expect(build.findings).toEqual([])
  const dir = join(root, 'seed-package')
  writeSeedPackage(build, dir)
  await installBundleContent(h.server.db, h.server.config, {
    firstContent: true,
    bundle: dir,
    withoutSchema: true,
    withoutFiles: true,
    backupTaken: true,
    publish: true,
  })
  expect((await syncDomainsFile(h.server.db, root)).problems).toEqual([])
  h.server.cache.invalidate()
  await h.server.cache.fresh()
  const calls = (): Call[] =>
    existsSync(join(root, 'calls.jsonl'))
      ? readFileSync(join(root, 'calls.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
  return { h, db: h.server.db, root, calls, entries: new FormEntryRepository(h.server.db) }
}
type Site = Awaited<ReturnType<typeof site>>

/** A browser of its own, keeping its cookies. */
function browser(s: Site, origin = ORIGIN) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, origin), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const at = pair.indexOf('=')
      if (/Max-Age=0/i.test(set)) jar.delete(pair.slice(0, at))
      else jar.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return response
  }
  const section = async (path: string, id: string) => {
    const response = await fetch(path)
    const html = (await response.text()).replaceAll('<!-- -->', '')
    expect(response.status, html.slice(0, 2000)).toBe(200)
    const found = new RegExp(`<section id="${id}">([\\s\\S]*?)</section>`).exec(html)?.[1]
    expect(found, `${id} in ${html}`).toBeDefined()
    return found as string
  }
  /** Sends a form as it was drawn, with what a visitor typed; `signed` in place of its own field. */
  const send = (
    drawn: string,
    fields: Record<string, string>,
    how: { json?: boolean; signed?: string; step?: string[] } = {},
  ) => {
    const body = new FormData()
    for (const [tag] of drawn.matchAll(/<input[^>]*type="hidden"[^>]*>/g))
      body.set(
        /name="([^"]+)"/.exec(tag)?.[1] as string,
        /value="([^"]*)"/.exec(tag)?.[1] as string,
      )
    if (how.signed) body.set(ACTION_FORM_FIELD, how.signed)
    for (const [name, value] of Object.entries(fields)) body.set(name, value)
    for (const name of how.step ?? []) body.append(ACTION_STEP_FIELD, name)
    return fetch(/action="([^"]+)"/.exec(drawn)?.[1] as string, {
      method: 'POST',
      body,
      headers: {
        'sec-fetch-site': 'same-origin',
        ...(how.json ? { accept: 'application/json' } : {}),
      },
    })
  }
  return { fetch, section, send }
}

const signedIn = (html: string) =>
  new RegExp(`name="${ACTION_FORM_FIELD}" value="([^"]+)"`).exec(html)?.[1] as string

describe(`a form an editor picked (story 749, ${dialectUnderTest})`, () => {
  let s: Site
  let b: ReturnType<typeof browser>
  beforeAll(async () => {
    s = await site()
    b = browser(s)
  }, 120_000)
  afterAll(closeAll)

  test('is drawn by its component on a page, in a block and from the Library', async () => {
    const page = await b.section('/contact', 'page')
    expect(page).toContain('data-form="callbacks"')
    expect(page).toContain('>Submit</button>')
    const block = await b.section('/contact', 'worded')
    expect(block).toContain('data-by="enquiries"')
    expect(block).toContain('>Ask us</button>')
    expect(await b.section('/contact', 'library')).toContain('>Ask the library</button>')
  })

  test('is stored by its key, or its alias where it has none', async () => {
    const rows = await s.db.query<{ varchar_value: string }>(
      `SELECT varchar_value FROM property_value WHERE varchar_value IN ('callbacks', '${KEY}')`,
    )
    expect([...new Set(rows.map((row) => row.varchar_value))].sort()).toEqual([KEY, 'callbacks'])
  })

  test('is named as it is held where the page is shown', async () => {
    const [row] = await s.db.query<{ unique_id: string }>(
      `SELECT n.unique_id FROM node n JOIN property_value pv ON pv.node_id = n.id
       WHERE pv.varchar_value = 'callbacks'`,
    )
    const shown = await pageShown(s.db, row?.unique_id as string)
    expect(shown?.values.find(({ property }) => property === 'form')?.value).toBe('callbacks')
  })

  test('that is gone draws nothing, the page its own, and is said once', async () => {
    const told: string[] = []
    const { warn } = console
    console.warn = (message: string) => told.push(message)
    try {
      expect(await b.section('/gone', 'page')).toBe('')
      expect(await b.section('/gone?again=1', 'page')).toBe('')
    } finally {
      console.warn = warn
    }
    expect(told.filter((message) => message.includes(GONE))).toEqual([
      `The page /gone shows the form "${GONE}", which is not one of the site's forms, so nothing is drawn for it.`,
    ])
  })

  test('hands its action the editor’s words, their items read, apart from the answers', async () => {
    const drawn = await b.section('/contact', 'worded')
    // Posted as an answer, a name of a value is no field of the form's, and changes nothing.
    const sent = await b.send(drawn, { name: 'Ada', recipients: 'eve@example.test' })
    expect(sent.status).toBe(303)
    expect(s.calls().at(-1)).toEqual({
      by: 'main',
      form: 'enquiries',
      values: { name: 'Ada' },
      given: { button: 'Ask us', thanks: 'See you, Your name', recipients: TEAM },
    })
    const [entry] = (await s.entries.list({ formKey: KEY })).items
    expect(entry?.values.map((value) => value.fieldAlias)).toEqual(['name'])
    expect(await b.section('/contact', 'worded')).toContain('<p>See you, Your name</p>')
  })

  test('keeps them through a refused post, and the check of a step', async () => {
    const refused = await b.send(await b.section('/contact', 'worded'), { name: '' })
    expect(refused.status).toBe(303)
    const again = await b.section('/contact', 'worded')
    expect(again).toContain('Your name is required')
    expect(again).toContain('>Ask us</button>')
    const calls = s.calls().length
    const step = await b.send(again, { name: 'Ada' }, { step: ['name'], json: true })
    expect(await step.json()).toEqual({ ok: true })
    expect(s.calls()).toHaveLength(calls)
    await b.send(again, { name: 'Ada' }, { json: true })
    expect(s.calls().at(-1)?.given.recipients).toBe(TEAM)
  })

  test('and none of them can be read in the page, changed, or sent with another form', async () => {
    const drawn = await b.section('/contact', 'worded')
    const signed = signedIn(drawn)
    const [payload = '', signature = ''] = signed.split('.')
    const decoded = Buffer.from(payload, 'base64url').toString()
    const whole = await (await b.fetch('/contact')).text()
    for (const text of [whole, decoded]) expect(text).not.toContain(TEAM)

    const calls = s.calls().length
    const said = JSON.parse(decoded) as Record<string, unknown>
    const other = await b.section('/contact', 'plain')
    const theirs = JSON.parse(
      Buffer.from(signedIn(other).split('.')[0] as string, 'base64url').toString(),
    ) as Record<string, unknown>
    expect(said.v).toBeDefined()
    for (const changed of [
      { ...said, v: undefined },
      { ...said, v: JSON.stringify({ recipients: 'eve@example.test' }) },
      { ...said, v: theirs.v ?? null },
      { ...said, f: 'callbacks' },
    ]) {
      const forged = `${Buffer.from(JSON.stringify(changed)).toString('base64url')}.${signature}`
      const answer = await b.send(drawn, { name: 'Eve' }, { signed: forged, json: true })
      expect(answer.status).toBe(403)
    }
    // Another form's, whole: it is not sent to this action.
    const callbacks = signedIn(await b.section('/contact', 'page'))
    const answer = await b.send(drawn, { name: 'Eve' }, { signed: callbacks, json: true })
    expect(answer.status).toBe(404)
    expect(s.calls()).toHaveLength(calls)
  })

  test('has the dictionary of the page’s language, with its fallbacks, however it is drawn', async () => {
    for (const [path, send, name] of [
      ['/contact', 'Send', 'Your name'],
      ['/es/contacto', 'Enviar', 'Tu nombre'],
    ] as const) {
      const drawn = await b.section(path, 'plain')
      expect(drawn).toContain(`>${send}</button>`)
      expect(drawn).toContain(`>${name}<span`)
      await b.send(drawn, { name: '' })
      expect(await b.section(path, 'plain')).toContain(`>${send}</button>`)
      await b.send(drawn, { name: 'Ada' })
      expect(s.calls().at(-1)?.given).toEqual({ button: '', thanks: '', recipients: '' })
      // Spanish has no word for it, and falls back to English.
      expect(await b.section(path, 'plain')).toContain('<p>Thanks</p>')
    }
  })

  test('its entries are listed by the page they were sent from', async () => {
    const send = async (path: string, id: string) =>
      (await b.send(await b.section(path, id), { name: path }, { json: true })).status
    expect(await send('/other', 'library')).toBe(200)
    // One from before, by its Library form, and one of a page since deleted.
    const from = (more: { pageKey?: string; libraryKey?: string }) =>
      s.entries.create({
        formKey: KEY,
        formAlias: 'enquiries',
        culture: null,
        pageKey: null,
        ipHash: null,
        userAgent: null,
        values: [],
        ...more,
      })
    const shared = await s.db.q
      .selectFrom('node')
      .select('unique_id')
      .where('text', '=', 'Shared')
      .executeTakeFirstOrThrow()
    const before = await from({ libraryKey: String(shared.unique_id) })
    const orphan = await from({ pageKey: GONE })

    const api = `${BACKOFFICE}/crombolo/api`
    interface Listed {
      total: number
      pages: Array<{ key: string | null; name: string | null }>
      items: Array<{ id: string }>
    }
    for (const list of [
      `${api}/inbox?kind=entry&show=everything&form=${KEY}`,
      `${api}/form-entries/entries?show=everything&form=${KEY}`,
    ]) {
      const all = await s.h.json<Listed>(list)
      expect(all.pages.map((page) => page.name)).toEqual(['Contact', 'Other', null, null])
      const [, other, deleted, none] = all.pages
      expect([deleted?.key, none?.key]).toEqual([GONE, null])
      expect((await s.h.json<Listed>(`${list}&sentFrom=${other?.key}`)).total).toBe(1)
      expect((await s.h.json<Listed>(`${list}&sentFrom=${GONE}`)).total).toBe(1)
      expect((await s.h.json<Listed>(`${list}&sentFrom=none`)).total).toBe(1)
      expect((await s.h.json<Listed>(`${list}&sentFrom=${KEY}`)).total).toBe(0)
      expect(all.total).toBeGreaterThan(3)
    }
    const places = async (id: string) =>
      (await s.h.json<{ sentFrom: unknown }>(`${api}/form-entries/entries/${id}`)).sentFrom
    expect(await places(before.id)).toMatchObject({ kind: 'library', name: 'Shared' })
    expect(await places(orphan.id)).toEqual({ kind: 'page', key: GONE, name: null })
    const [last] = (await s.entries.list({ formKey: KEY, pageKey: null })).items
    expect(last?.id).toBe(before.id)
  })

  test('is what the picker lists, by its key or alias and with what it asks', async () => {
    const { items } = await s.h.json<{ items: unknown[] }>(
      `${BACKOFFICE}/crombolo/api/forms/made-forms`,
    )
    const fields = [{ alias: 'name', caption: 'Your name', mandatory: true, values: [] }]
    expect(items).toEqual([
      { key: 'callbacks', alias: 'callbacks', name: 'Callbacks', fields },
      { key: KEY, alias: 'enquiries', name: 'Enquiries', fields },
    ])
  })
})

describe('in a workspace (story 749)', () => {
  afterEach(closeAll)

  test('the form is the workspace’s own, handed its words and run by its action', async () => {
    const s = await site()
    const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
    const files = new WorkspaceFileRepository(s.db)
    for (const [path, text] of [
      [
        'components/forms/enquiries.tsx',
        ENQUIRIES.replace('data-by="enquiries"', 'data-by="spring"'),
      ],
      [
        'components/forms/raffles.tsx',
        FILES['components/forms/callbacks.tsx'].replaceAll('Callbacks', 'Raffles'),
      ],
      ['components/actions/enquiries.ts', ACTION(s.root, 'workspace')],
    ] as const)
      await files.write(id, path, text, 'additive')
    const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/open`, {
      path: '/',
    })
    expect(opening.status, await opening.clone().text()).toBe(200)
    const b = browser(s, `http://${key.replaceAll('-', '')}.preview.test`)
    expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)

    const drawn = await b.section('/contact', 'worded')
    expect(drawn).toContain('data-by="spring"')
    expect(drawn).toContain('>Ask us</button>')
    expect(drawn).not.toContain(TEAM)
    expect((await b.send(drawn, { name: 'Ada' })).status).toBe(303)
    expect(s.calls().at(-1)).toMatchObject({
      by: 'workspace',
      given: { button: 'Ask us', recipients: TEAM },
    })
    expect(await b.section('/contact', 'worded')).toContain('<p>See you, Your name</p>')

    const listed = await s.h.call(`${BACKOFFICE}/crombolo/api/forms/made-forms`, {
      headers: { 'Crombolo-Workspace': key },
    })
    const { items } = (await listed.json()) as { items: Array<{ alias: string }> }
    expect(items.map((item) => item.alias)).toEqual(['callbacks', 'enquiries', 'raffles'])
  })
})
