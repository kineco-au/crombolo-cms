/**
 * Story 750: a form's field an installed extension makes, end to end. It is drawn and checked by
 * the extension's own process, on a page, on a step and in a workspace; whatever goes wrong with
 * it refuses the post and keeps the answers; and what it took reads the same once it is gone.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { EXTENSION_FIELD_UNCHECKED } from '@crombolo/render'
import { NOT_OFFERED } from '../packages/server/src/extension-fields.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  FORMS_EXTENSION,
  type FormsSite,
  formsExtension,
  formsSite,
  typeWith,
  visitor,
} from './support/forms-extension.ts'
import { BACKOFFICE, bootServer, ORIGIN } from './support/harness.ts'

setDefaultTimeout(120_000)

const DELIVERY = `import { email, extensionField, formType, textstring } from '@crombolo/crombolo/schema'

export const delivery = formType({
  name: 'Delivery',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email' },
    postcode: {
      type: extensionField('acme-forms/postcode', { country: 'AU' }),
      name: 'Postcode',
      description: 'Where to send it',
      mandatory: true,
      autocomplete: 'postal-code',
    },
    stars: { type: extensionField<number>('acme-forms/stars'), name: 'Stars' },
    agree: { type: extensionField<boolean>('acme-forms/agree'), name: 'Agreed' },
    tags: { type: extensionField<string[]>('acme-forms/tags'), name: 'Tags' },
    why: {
      type: textstring,
      name: 'Why',
      mandatory: true,
      showWhen: { field: 'stars', lessThan: 3 },
    },
  },
})
`
const tag = (name: string) => `${name[0]?.toUpperCase()}${name.slice(1)}`
const FORM = (
  name: string,
  markup = '',
) => `import { defineForm, FormStep } from '@crombolo/crombolo'
import { ${name} } from '../content-types/${name}.type.ts'

export const ${tag(name)} = defineForm({ name: '${tag(name)}', type: ${name} }${markup})
`
const STEPS = `, ({ fields, submit, sent }) => sent ? <p>On its way</p> : (
  <>
    <FormStep title="You">{fields.name}{fields.email}</FormStep>
    <FormStep title="Where">{fields.postcode}{fields.stars}{fields.why}</FormStep>
    <FormStep title="Last">{fields.agree}{fields.tags}</FormStep>
    {submit('Send')}
  </>
)`
const BROKEN = ['throws', 'waits', 'hangs', 'odd', 'undrawn', 'hostile', 'missing']
const FORMS = ['delivery', ...BROKEN, 'plain']
const VIEW = `${FORMS.map((name) => `import { ${tag(name)} } from '../forms/${name}.tsx'`).join('\n')}

export default () => <main>${FORMS.map((name) => `<${tag(name)} />`).join('')}</main>
`
const FILES = {
  'components/content-types/contentPage.tsx': VIEW,
  'components/content-types/delivery.type.ts': DELIVERY,
  'components/content-types/plain.type.ts': `import { formType, textstring } from '@crombolo/crombolo/schema'

export const plain = formType({ name: 'Plain', properties: { name: { type: textstring, name: 'Name' } } })
`,
  'components/actions/keep.ts': `import { site } from '@crombolo/crombolo/server'
import { delivery } from '../content-types/delivery.type.ts'

export const keep = (form) => site().entries.store(delivery, form)
`,
  'components/forms/delivery.tsx': FORM('delivery', STEPS),
  'components/forms/plain.tsx': FORM('plain'),
  ...Object.fromEntries(
    BROKEN.flatMap((name) => [
      [`components/content-types/${name}.type.ts`, typeWith(name, name)],
      [`components/forms/${name}.tsx`, FORM(name)],
    ]),
  ),
}
const RIGHT = { name: 'Ada', postcode: '2000', stars: '4', agree: 'true', tags: ['red', 'blue'] }

const wrongWith = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(422)
  return ((await response.json()) as { errors?: unknown }).errors
}

describe(`a field from an installed extension (${dialectUnderTest})`, () => {
  let s: FormsSite
  let b: ReturnType<typeof visitor>
  beforeAll(async () => {
    s = await formsSite(FILES)
    b = visitor(s)
  })
  afterAll(async () => {
    await s?.close()
  })

  test('is drawn by its process where the markup places it, with its label and help', async () => {
    const drawn = (await b.form('delivery')) as string
    expect(drawn).toContain('data-country="AU"')
    expect(drawn).toMatch(
      /<div class="crombolo-form__field crombolo-form__field--extension" data-field="postcode">/,
    )
    expect(drawn).toContain(
      '<label class="crombolo-form__label" id="form-delivery-postcode-label" for="form-delivery-postcode">Postcode',
    )
    expect(drawn).toMatch(/<input[^>]*name="postcode"[^>]*id="form-delivery-postcode"[^>]*required/)
    expect(drawn).toMatch(
      /<input[^>]*name="postcode"[^>]*aria-describedby="form-delivery-postcode-help"/,
    )
    expect(drawn).toMatch(/<input[^>]*name="postcode"[^>]*autocomplete="postal-code"/)
    expect(drawn).toContain('type="range"')
  })

  test('takes a right answer, kept as the kind it stores', async () => {
    const before = (await s.entries()).length
    expect((await b.send('delivery', RIGHT)).status).toBe(200)
    const entries = await s.entries()
    expect(entries).toHaveLength(before + 1)
    expect(
      Object.fromEntries(entries[0]?.values.map((v) => [v.fieldAlias, v.values]) ?? []),
    ).toEqual({
      name: ['Ada'],
      email: [''],
      postcode: ['2000'],
      stars: ['4'],
      agree: ['true'],
      tags: ['red', 'blue'],
    })
  })

  test('has a wrong answer refused beside it, what was typed shown again', async () => {
    const before = (await s.entries()).length
    expect(
      await wrongWith(
        await b.send('delivery', {
          name: 'Ada',
          postcode: 'nowhere',
          stars: '9',
          tags: ['red', 'blue', 'green'],
        }),
      ),
    ).toEqual([
      { field: 'postcode', message: 'That is not a postcode of AU' },
      { field: 'stars', message: 'Five at most' },
      { field: 'agree', message: 'Say yes' },
      { field: 'tags', message: 'Two at most' },
    ])
    // Its own kind and `mandatory` come first.
    expect(
      await wrongWith(await b.send('delivery', { ...RIGHT, postcode: '', stars: 'four' })),
    ).toEqual([
      { field: 'postcode', message: 'Postcode is required' },
      { field: 'stars', message: 'Stars must be a number' },
    ])
    expect(
      (await b.send('delivery', { ...RIGHT, postcode: 'nowhere' }, { html: true })).status,
    ).toBe(303)
    const again = (await b.form('delivery')) as string
    expect(again).toContain('That is not a postcode of AU')
    expect(again).toMatch(/<input[^>]*name="postcode"[^>]*value="nowhere"[^>]*aria-invalid="true"/)
    expect(again).toMatch(/<input[^>]*value="blue"[^>]*checked/)
    expect(again).toMatch(/<input[^>]*name="name"[^>]*value="Ada"/)
    expect(await s.entries()).toHaveLength(before)
  })

  test('is checked as its step goes forward, and asked nothing of another', async () => {
    const step = (fields: Record<string, string>, names: string[]) =>
      b.send('delivery', fields, { step: names })
    expect((await step({ name: 'Ada' }, ['name', 'email'])).status).toBe(200)
    expect(
      await wrongWith(
        await step({ name: 'Ada', postcode: '1', stars: '4' }, ['postcode', 'stars', 'why']),
      ),
    ).toEqual([{ field: 'postcode', message: 'That is not a postcode of AU' }])
  })

  test('is what a condition reads, as the kind it stores', async () => {
    expect(await wrongWith(await b.send('delivery', { ...RIGHT, stars: '2' }))).toEqual([
      { field: 'why', message: 'Why is required' },
    ])
  })

  test('is checked where code stores an entry with no form', async () => {
    const keep = (postcode: string) => {
      const body = new FormData()
      for (const [name, value] of Object.entries({ ...RIGHT, tags: 'red', postcode }))
        body.append(name, value)
      return b.fetch('/crombolo/actions/keep.keep', {
        method: 'POST',
        body,
        headers: { 'sec-fetch-site': 'same-origin', accept: 'application/json' },
      })
    }
    const before = (await s.entries()).length
    expect(await wrongWith(await keep('nowhere'))).toEqual([
      { field: 'postcode', message: 'That is not a postcode of AU' },
    ])
    expect(await s.entries()).toHaveLength(before)
    expect((await keep('2000')).status).toBe(200)
    expect(await s.entries()).toHaveLength(before + 1)
  })

  for (const [name, message] of [
    ['throws', EXTENSION_FIELD_UNCHECKED],
    ['waits', EXTENSION_FIELD_UNCHECKED],
    ['odd', 'A field is not valid'],
    ['hangs', EXTENSION_FIELD_UNCHECKED],
  ] as const)
    test(`one whose check ${name} refuses the post, keeping the answers`, async () => {
      const before = (await s.entries()).length
      const fields = { name: 'Ada', [name]: 'typed' }
      // One that hangs ends its process, which a step before would do twice.
      if (name !== 'hangs')
        expect(await wrongWith(await b.send(name, fields, { step: [name] }))).toEqual([
          { field: name, message },
        ])
      expect((await b.send(name, fields, { html: true })).status).toBe(303)
      const again = (await b.form(name)) as string
      expect(again).toContain(message)
      expect(again).toMatch(/value="typed"/)
      expect(again).toMatch(/name="name"[^>]*value="Ada"/)
      expect(await s.entries()).toHaveLength(before)
    })

  test('one hostile is held to an input: no script, nothing sent elsewhere, no other answer', async () => {
    const drawn = (await b.form('hostile')) as string
    expect(drawn).toContain('id="form-hostile-hostile"')
    for (const never of ['steal', 'thief.example/', 'formaction', 'onfocus', '<script'])
      expect(drawn, never).not.toContain(never)
    expect(drawn.match(/name="email"/g)).toHaveLength(1)
    expect(s.logged()).toContain('input carried what a form may not')
  })

  test('one that cannot be asked takes its form off the page for a visitor, and is said to staff', async () => {
    const answer = await b.fetch('/')
    expect(answer.headers.get('cache-control')).toContain('no-store')
    const html = await answer.text()
    expect(b.formIn(html, 'undrawn')).toBeUndefined()
    expect(b.formIn(html, 'missing')).toBeUndefined()
    expect(html).not.toContain('unavailable')
    expect(b.formIn(html, 'plain')).toBeDefined()
    const staff = await (await s.h.call('/')).text()
    expect(b.formIn(staff, 'missing')).toContain('This field is unavailable.')
    expect(b.formIn(staff, 'undrawn')).toContain('This field is unavailable.')
    expect(s.logged()).toContain('offers no field \\"missing\\"')
    expect(s.logged()).toContain('No input today')
    // Someone signed in to the back office sees it, and cannot send it either.
    expect(
      await wrongWith(
        await b.post(b.formIn(staff, 'missing') as string, { name: 'A', missing: 'x' }),
      ),
    ).toEqual([])
  })

  /** What the forms' entries say in the back office: listed, found and exported. */
  const readsAsBefore = async () => {
    const list = async (search = '') =>
      s.h.json<{
        items: Array<{ values: Array<{ fieldAlias: string; label: string; shows: string }> }>
      }>(`${BACKOFFICE}/crombolo/api/form-entries/forms/delivery${search}`)
    const [entry] = (await list()).items
    expect(
      Object.fromEntries(entry?.values.map((v) => [v.fieldAlias, v.shows]) ?? []),
    ).toMatchObject({
      postcode: 'text',
      stars: 'number',
      agree: 'yesNo',
    })
    expect((await list('?search=2000')).items).toHaveLength(1)
    expect((await list('?search=9999')).items).toHaveLength(0)
    const csv = await (
      await s.h.call(`${BACKOFFICE}/crombolo/api/form-entries/forms/delivery/csv`)
    ).text()
    expect(csv).toContain('Postcode')
    expect(csv).toContain('2000')
  }

  test('turned off, its form is offered to nobody and takes no post drawn before; its entries read as they did', async () => {
    const drawn = (await b.form('delivery')) as string
    const off = await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/disable`, {
      id: FORMS_EXTENSION,
    })
    expect(off.status, await off.clone().text()).toBe(200)
    expect(await b.form('delivery')).toBeUndefined()
    const before = (await s.entries()).length
    const answer = await b.post(drawn, RIGHT)
    expect(answer.status).toBe(422)
    expect(await answer.json()).toMatchObject({ message: NOT_OFFERED })
    expect((await b.post(drawn, RIGHT, { step: ['name'] })).status).toBe(422)
    expect((await b.post(drawn, RIGHT, { html: true })).status).toBe(303)
    expect(await b.page()).toContain(NOT_OFFERED)
    expect(await s.entries()).toHaveLength(before)
    expect(s.logged()).toContain('is turned off, or waits for a grant')

    await readsAsBefore()

    const on = await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/enable`, { id: FORMS_EXTENSION })
    expect(on.status).toBe(200)
    expect(await b.form('delivery')).toContain('data-country="AU"')
  })

  test('removed, its entries still read, filter and export as they did', async () => {
    const removed = await s.h.post(`${BACKOFFICE}/crombolo/api/extensions/uninstall`, {
      name: '@acme/forms',
    })
    expect(removed.status, await removed.clone().text()).toBe(200)
    expect(await b.form('delivery')).toBeUndefined()
    expect(await b.form('plain')).toBeDefined()
    await readsAsBefore()
  })
})

test('one granted no templates draws none, which the log says, and its form takes no post', async () => {
  const s = await formsSite(FILES, {
    grant: ['http.outbound'],
    packages: formsExtension(undefined, { templates: false }),
  })
  try {
    const b = visitor(s)
    expect(await b.form('delivery')).toBeUndefined()
    expect(await b.form('plain')).toBeDefined()
    expect(s.logged()).toContain('was not granted templates, so it draws no input')
  } finally {
    await s.close()
  }
})

test('an app is told the field, what it stores and its settings, and has its check run', async () => {
  const s = await formsSite(FILES, { config: { deliveryApi: { enabled: true } } })
  try {
    const api = `${ORIGIN}/crombolo/delivery/api/v2/forms`
    const get = (alias: string) => s.h.server.fetch(new Request(`${api}/${alias}`))
    const form = (await (await get('delivery')).json()) as {
      fields: Array<Record<string, unknown>>
      submit: { action: string; fields: Record<string, string> }
    }
    expect(form.fields[2]).toEqual({
      alias: 'postcode',
      input: 'text',
      extension: { name: 'acme-forms/postcode', stores: 'string', settings: { country: 'AU' } },
      caption: 'Postcode',
      help: 'Where to send it',
      mandatory: true,
      autocomplete: 'postal-code',
    })
    expect(form.fields[3]).toMatchObject({ input: 'number', extension: { stores: 'number' } })
    const send = (postcode: string) => {
      const body = new FormData()
      const answers = { ...form.submit.fields, name: 'Ada', stars: '4', agree: 'true', postcode }
      for (const [name, value] of Object.entries(answers)) body.append(name, value)
      return s.h.server.fetch(new Request(form.submit.action, { method: 'POST', body }))
    }
    expect(await wrongWith(await send('nowhere'))).toEqual([
      { field: 'postcode', message: 'That is not a postcode of AU' },
    ])
    expect(await (await send('2000')).json()).toMatchObject({ ok: true })
    // One that cannot be asked is offered to no app either.
    expect((await get('missing')).status).toBe(404)
  } finally {
    await s.close()
  }
})

test('a node that serves the site alone draws it and checks it', async () => {
  const s = await formsSite(FILES)
  const web = await bootServer({
    eachPublished: true,
    keepDatabase: true,
    config: { ...s.config, runJobs: undefined, role: 'web', nodeId: 'web-node' },
  })
  try {
    const b = visitor({ ...s, h: { ...s.h, server: web } as never })
    expect(await b.form('delivery')).toContain('data-country="AU"')
    expect(await wrongWith(await b.send('delivery', { ...RIGHT, postcode: '1' }))).toEqual([
      { field: 'postcode', message: 'That is not a postcode of AU' },
    ])
    expect((await b.send('delivery', RIGHT)).status).toBe(200)
  } finally {
    await web.close()
    await s.close()
  }
})

describe("in a workspace's own process", () => {
  for (const memory of [false, true])
    test(`it is drawn and checked by the node ${memory ? 'that draws the page' : 'the process asks'}`, async () => {
      const s = await formsSite(FILES, { memory })
      try {
        const made = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
        const { key } = (await made.json()) as { key: string }
        const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
        await new WorkspaceFileRepository(s.db).write(
          id,
          'components/content-types/delivery.type.ts',
          DELIVERY.replace("country: 'AU'", "country: 'GB'"),
          'additive',
        )
        const opening = await s.h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/open`, {
          path: '/',
        })
        const b = visitor(s, `http://${key.replaceAll('-', '')}.preview.test`)
        await b.fetch(((await opening.json()) as { url: string }).url)
        expect(await b.form('delivery')).toContain('data-country="GB"')
        expect(await b.form('missing')).toBeUndefined()
        expect(await wrongWith(await b.send('delivery', RIGHT))).toEqual([
          { field: 'postcode', message: 'That is not a postcode of GB' },
        ])
        expect((await b.send('delivery', { ...RIGHT, postcode: 'SW1A 1AA' })).status).toBe(200)
        expect(await wrongWith(await b.send('throws', { name: 'Ada', throws: 'x' }))).toEqual([
          { field: 'throws', message: EXTENSION_FIELD_UNCHECKED },
        ])
        // What is tried in a workspace is the visit's own.
        expect(await s.entries()).toEqual([])
      } finally {
        await s.close()
      }
    })
})
