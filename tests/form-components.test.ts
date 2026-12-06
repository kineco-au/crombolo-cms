/**
 * Story 096: a form's markup is a component typed from the form. `<Form>` keeps what
 * lets a form submit; the component lays out its fields, and what it leaves out that a
 * visitor needs is drawn after it.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  FORM_RENDERED_FIELD,
  FORM_TOKEN_FIELD,
  type SchemaForm,
  type SchemaFormField,
} from '@crombolo/core'
import {
  Form,
  FormGroup,
  type FormLayoutComponent,
  type FormLayoutProps,
  FormPage,
  formComponentPlaces,
  formComponentProblems,
  jsx,
  Renderer,
} from '@crombolo/render'
import { formComponentScaffold, loadSchemaDirectory } from '@crombolo/schema'
import { formComponentFindings, formComponentPlacements, saveForm } from '@crombolo/server'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const field = (overrides: Partial<SchemaFormField> & { alias: string }): SchemaFormField => ({
  type: 'shortAnswer',
  caption: overrides.alias,
  mandatory: false,
  sensitive: false,
  values: [],
  accept: [],
  ...overrides,
})

const form = (fields: SchemaFormField[], overrides: Partial<SchemaForm> = {}): SchemaForm => ({
  key: '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b40',
  alias: 'contactUs',
  name: 'Contact us',
  storeEntries: true,
  requiresApproval: false,
  honeypot: true,
  pages: [{ groups: [{ columns: 1, fields }] }],
  handlers: [],
  ...overrides,
})

const contact = form([
  field({ alias: 'email', type: 'email', caption: 'Email', mandatory: true }),
  field({ alias: 'topic', type: 'dropdown', caption: 'Topic', values: ['Sales', 'Support'] }),
  field({ alias: 'phone', caption: 'Phone' }),
])

/** The props a component of a form with these fields is given, as `typeof` a form file types them. */
type Props<Alias extends string> = FormLayoutProps<{
  pages: [{ groups: [{ fields: { alias: Alias }[] }] }]
}> &
  Record<string, unknown>

const html = <Alias extends string = 'email' | 'topic' | 'phone'>(
  subject: SchemaForm,
  layout: (props: Props<Alias>) => unknown,
  props = {},
) =>
  Form({
    form: subject,
    token: 'TOKEN',
    renderedAt: 1700000000000,
    layout: layout as FormLayoutComponent,
    ...props,
  }).value

const wrap = (tag: string, children: unknown) => jsx(tag, { children } as never)

describe('a form drawn by its component', () => {
  test('places each field where the component puts it, inside the form’s own machinery', () => {
    const out = html(contact, ({ fields, submit }) =>
      wrap('div', [
        wrap('section', fields.topic),
        wrap('aside', fields.email),
        fields.phone,
        submit,
      ]),
    )
    expect(out).toStartWith('<form method="post"')
    expect(
      out.indexOf('<section><div class="crombolo-form__field crombolo-form__field--dropdown'),
    ).toBeGreaterThan(0)
    expect(out.indexOf('data-field="topic"')).toBeLessThan(out.indexOf('data-field="email"'))
    expect(out).toContain(`name="${FORM_TOKEN_FIELD}" value="TOKEN"`)
    expect(out).toContain(`name="${FORM_RENDERED_FIELD}"`)
    expect(out.match(/crombolo-form__submit/g)).toHaveLength(1)
  })

  test('lays a field out in part, or draws its own input from the field’s data', () => {
    const out = html(contact, ({ fields, submit }) => [
      fields.email.label,
      jsx('input', {
        id: fields.email.id,
        name: fields.email.name,
        value: fields.email.answer,
        class: 'mine',
      }),
      fields.topic.input,
      fields.phone,
      submit,
    ])
    expect(out).toContain('<label class="crombolo-form__label" for="form-contactUs-email">')
    expect(out).toContain('<input id="form-contactUs-email" name="email" value="" class="mine" />')
    expect(out).toContain('<select')
    expect(out).not.toContain('data-field="topic"')
  })

  test('a field’s parts carry its answer, choices and message after a refused submission', () => {
    let seen: FormLayoutProps['fields'][string] | undefined
    html(
      contact,
      ({ fields }) => {
        seen = fields.topic
        return null
      },
      { values: { topic: ['Support'] }, errors: [{ field: 'topic', message: 'Choose one' }] },
    )
    expect(seen?.answer).toBe('Support')
    expect(seen?.choices.map((choice) => choice.value)).toEqual(['Sales', 'Support'])
    expect(seen?.message).toBe('Choose one')
    expect(seen?.error?.value).toContain('Choose one')
  })

  test('a required field it leaves out is drawn after it, and an optional one is not shown', () => {
    const out = html(contact, ({ fields, submit }) => [fields.topic, submit])
    expect(out).toContain('data-field="email"')
    expect(out).not.toContain('data-field="phone"')
    expect(out.indexOf('data-field="email"')).toBeGreaterThan(out.indexOf('data-field="topic"'))
  })

  test('a hidden field it leaves out still carries its value', () => {
    const tracked = form([
      field({ alias: 'name' }),
      field({ alias: 'source', type: 'hidden', defaultValue: 'web' }),
    ])
    const out = html<'name' | 'source'>(tracked, ({ fields, submit }) => [fields.name, submit])
    expect(out).toContain('name="source" value="web"')
  })

  test('its buttons are drawn after it when it does not place them', () => {
    const out = html(contact, ({ fields }) => [fields.email, fields.topic])
    expect(out.match(/crombolo-form__submit/g)).toHaveLength(1)
  })

  test('a group’s fields place every field of the group, in its frame', () => {
    const out = html(contact, ({ pages, submit }) =>
      pages
        .map((page) =>
          FormPage({
            page,
            children: page.groups.map((group) => FormGroup({ group, children: group.fields })),
          }),
        )
        .concat(submit as never),
    )
    expect(out).toContain('<fieldset class="crombolo-form__page" data-page="0">')
    expect(out).toContain('<div class="crombolo-form__group">')
    expect(out.match(/data-field="/g)).toHaveLength(3)
  })

  test('a Library form’s heading and introduction are handed to it, not drawn by the form', () => {
    let library: FormLayoutProps['library']
    const out = html(
      { ...contact, library: { key: 'lib', heading: 'Write to us', introduction: '<p>Hi</p>' } },
      (props) => {
        library = props.library
        return [props.fields.email, props.submit]
      },
    )
    expect(library?.heading).toBe('Write to us')
    expect(library?.introduction?.value).toBe('<p>Hi</p>')
    expect(out).not.toContain('crombolo-form__heading')
    expect(out).toContain('name="_crombolo_library" value="lib"')
  })

  test('props of the template’s own reach it beside the parts', () => {
    const out = html(
      contact,
      (props) => [props.compact ? 'compact' : 'full', props.fields.email, props.submit],
      { layoutProps: { compact: true } },
    )
    expect(out).toContain('compact')
  })

  test('steps through its pages only where it draws every page with <FormPage>', () => {
    const stepped = form([], {
      stepPages: true,
      pages: [
        { groups: [{ columns: 1, fields: [field({ alias: 'a', mandatory: true })] }] },
        { groups: [{ columns: 1, fields: [field({ alias: 'b' })] }] },
      ],
    })
    const framed = html(stepped, ({ pages, submit }) => [
      pages.map((page) => FormPage({ page, children: page.groups.map((g) => g.fields) })),
      submit,
    ])
    expect(framed).toContain('data-step-pages="true"')
    const loose = html<'a' | 'b'>(stepped, ({ fields, submit }) => [fields.a, fields.b, submit])
    expect(loose).not.toContain('data-step-pages')
  })

  test('an async component is refused with what to do instead', () => {
    expect(() => html(contact, (async () => null) as never)).toThrow(/is async/)
  })
})

describe('what a form’s component must draw', () => {
  test('every required field', () => {
    expect(formComponentProblems(contact, ({ fields }) => [fields.topic])).toEqual([
      "It does not place 'email', which the form 'contactUs' requires, so the form could not be sent.",
    ])
    expect(formComponentProblems(contact, ({ fields }) => [fields.email])).toEqual([])
  })

  test('no field the form does not have, in its own component but not in default.tsx', () => {
    const layout = ({ fields }: FormLayoutProps) => [fields.email, fields.fax]
    expect(formComponentProblems(contact, layout, { own: true })).toEqual([
      "It names the field 'fax', which the form 'contactUs' does not have.",
    ])
    expect(formComponentProblems(contact, layout)).toEqual([])
  })

  test('every page with <FormPage>, where the form steps through its pages', () => {
    const stepped = form([], {
      stepPages: true,
      pages: [
        { groups: [{ columns: 1, fields: [field({ alias: 'a' })] }] },
        { groups: [{ columns: 1, fields: [field({ alias: 'b' })] }] },
      ],
    })
    expect(
      formComponentProblems(stepped, ({ pages }) =>
        pages
          .slice(0, 1)
          .map((page) => FormPage({ page, children: page.groups.map((group) => group.fields) })),
      ),
    ).toEqual([
      "The form 'contactUs' steps through its pages, and it does not draw page 2 with <FormPage>.",
    ])
  })

  test('one that throws is reported with its message', () => {
    expect(
      formComponentProblems(contact, () => {
        throw new Error('boom')
      }),
    ).toEqual(["It fails to draw the form 'contactUs': boom"])
  })

  test('the fields it places, for the designer', () => {
    expect(
      formComponentPlaces(contact, ({ fields }) => [fields.email, fields.phone])?.sort(),
    ).toEqual(['email', 'phone'])
  })
})

describe('the deprecated props', () => {
  // Once per process: another file in the run may have drawn the first warning already.
  test('components and className warn, and never twice', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      Form({ form: contact, components: {}, className: 'x' })
      Form({ form: contact, components: {}, className: 'x' })
      const messages = warn.mock.calls.map((call) => String(call[0]))
      for (const prop of ['components', 'className']) {
        const said = messages.filter((m) => m.startsWith(`<Form ${prop}>`))
        expect(said.length).toBeLessThanOrEqual(1)
        for (const message of said) expect(message).toContain('components/forms/<alias>.tsx')
      }
    } finally {
      warn.mockRestore()
    }
  })
})

describe('the components under forms/', () => {
  const roots: string[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })
  const files = (tree: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'form-components-'))
    roots.push(root)
    for (const [path, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    return root
  }

  test('a form’s own by its alias, in any folder, else default.tsx, else none', async () => {
    const componentsDir = files({
      'forms/sales/contactUs.tsx': "export default () => 'contact'\n",
      'forms/default.tsx': "export default () => 'default'\n",
    })
    const loader = await new Renderer({ cache: undefined as never, componentsDir }).formComponents()
    expect(loader('contactUs')?.({} as never)).toBe('contact')
    expect(loader('other')?.({} as never)).toBe('default')

    const bare = files({ 'content-types/home.tsx': "export default () => ''\n" })
    expect(
      (await new Renderer({ cache: undefined as never, componentsDir: bare }).formComponents())(
        'x',
      ),
    ).toBeUndefined()
  })

  test('one that fails to load is left out, so the page still draws', async () => {
    const componentsDir = files({ 'forms/contactUs.tsx': "throw new Error('broken')\n" })
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const loader = await new Renderer({
        cache: undefined as never,
        componentsDir,
      }).formComponents()
      expect(loader('contactUs')).toBeUndefined()
      expect(String(warn.mock.calls[0]?.[0])).toContain("'forms/contactUs' did not load")
    } finally {
      warn.mockRestore()
    }
  })
})

describe('a site’s form components, checked', () => {
  const roots: string[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })
  const site = (tree: Record<string, string>) => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'form-components-'))
    roots.push(root)
    writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...tree })
    return root
  }
  const FORM_FILE = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  name: 'Contact us',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email', mandatory: true },
            { alias: 'phone', type: 'shortAnswer', caption: 'Phone' },
          ],
        },
      ],
    },
  ],
})
`
  const findings = (root: string) =>
    formComponentFindings({
      componentsDir: join(root, 'components'),
      siteDir: root,
      forms: loadSchemaDirectory(join(root, 'schema')).set.forms ?? [],
    })

  test('a component that leaves out a required field, at its file and line', async () => {
    const root = site({
      'components/forms/contactUs.form.ts': FORM_FILE,
      'components/forms/contactUs.tsx':
        '// the layout\nexport default ({ fields }) => fields.phone\n',
    })
    expect(await findings(root)).toEqual([
      {
        file: 'components/forms/contactUs.tsx',
        line: 2,
        code: 'form-component',
        message:
          "It does not place 'email', which the form 'contactUs' requires, so the form could not be sent.",
      },
    ])
  })

  test('default.tsx is held to every form without its own, and a component for no form is named', async () => {
    const root = site({
      'components/forms/contactUs.form.ts': FORM_FILE,
      'components/forms/default.tsx': 'export default () => null\n',
      'components/forms/gone.tsx': 'export default ({ fields }) => fields.email\n',
    })
    expect((await findings(root)).map((f) => `${f.file} ${f.message}`)).toEqual([
      "components/forms/gone.tsx There is no form 'gone' for it to draw: a form's component is named for its form's alias.",
      "components/forms/default.tsx It does not place 'email', which the form 'contactUs' requires, so the form could not be sent.",
    ])
  })

  test('a component that places what it must has no findings', async () => {
    const root = site({
      'components/forms/contactUs.form.ts': FORM_FILE,
      'components/forms/contactUs.tsx':
        'export default ({ fields, submit }) => [fields.email, submit]\n',
    })
    expect(await findings(root)).toEqual([])
  })

  test('the designer refuses to make required a field the component leaves out', async () => {
    const root = site({
      'components/forms/contactUs.form.ts': FORM_FILE,
      'components/forms/contactUs.tsx': 'export default ({ fields }) => fields.email\n',
    })
    const schemaDir = join(root, 'schema')
    const componentsDir = join(root, 'components')
    const options = {
      schemaDir,
      componentsDir,
      writable: true,
      componentPlaces: async (form: SchemaForm) =>
        (await formComponentPlacements({ componentsDir, forms: [form] })).get(form.alias),
    }
    const form = loadSchemaDirectory(schemaDir).set.forms?.[0] as SchemaForm
    const required = (alias: string): SchemaForm => ({
      ...form,
      pages: form.pages.map((page) => ({
        ...page,
        groups: page.groups.map((group) => ({
          ...group,
          fields: group.fields.map((f) => (f.alias === alias ? { ...f, mandatory: true } : f)),
        })),
      })),
    })
    const refused = await saveForm(required('phone'), options)
    expect(refused.ok).toBe(false)
    expect(refused.ok ? [] : refused.problems.map((p) => p.message)).toEqual([
      "The form's layout doesn't include Phone, so it can't be required.",
    ])
    expect((await saveForm({ ...form, name: 'Renamed' }, options)).ok).toBe(true)
  })
})

describe('the scaffold', () => {
  const roots: string[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  test('draws every page, group and field, and passes the check', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'form-scaffold-'))
    roots.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/forms/support/contactUs.form.ts': `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  name: 'Contact us',
  stepPages: true,
  pages: [
    { caption: 'You', groups: [{ caption: 'About you', columns: 2, fields: [{ alias: 'email', type: 'email', caption: 'Email', mandatory: true }] }] },
    { groups: [{ fields: [{ alias: 'note', type: 'longAnswer', caption: 'Note' }] }] },
  ],
})
`,
      'components/forms/contactUs.tsx': formComponentScaffold(
        'contactUs',
        '../../components/forms/support/contactUs.form.ts',
      ),
    })
    const forms = loadSchemaDirectory(join(root, 'schema')).set.forms ?? []
    expect(
      await formComponentFindings({
        componentsDir: join(root, 'components'),
        siteDir: root,
        forms,
      }),
    ).toEqual([])
    const module = await import(join(root, 'components/forms/contactUs.tsx'))
    const out = Form({
      form: { ...(forms[0] as SchemaForm), library: { key: 'l', heading: 'Write to us' } },
      layout: module.default,
    }).value
    expect(out).toContain('data-step-pages="true"')
    expect(out).toContain('<h2 class="crombolo-form__heading">Write to us</h2>')
    expect(out).toContain('<fieldset class="crombolo-form__page" data-page="1">')
    expect(out).toContain('crombolo-form__group--columns-2')
    expect(out.match(/data-field="/g)).toHaveLength(2)
    expect(out.match(/crombolo-form__submit/g)).toHaveLength(1)
  })

  test('default.tsx is typed for any form', () => {
    const text = formComponentScaffold(undefined)
    expect(text).toContain('}: FormLayoutProps) {')
    expect(text).not.toContain('import type {')
  })
})
