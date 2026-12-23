/**
 * Story 741: a form is a component over a type and an action. What it says is read from its
 * file and never run; its markup draws the type's fields inside the form's own machinery.
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACTION_FORM_FIELD, ACTION_PLACE_FIELD } from '@crombolo/common'
import {
  ANSWER_OPERATORS,
  type AskedField,
  answerCondition,
  checkAnswers,
  conditionApplies,
  FORM_HONEYPOT_FIELD,
  ruleHolds,
  type SiteForm,
  type SubmittedValues,
} from '@crombolo/core'
import {
  defineForm,
  FORM_SCRIPT,
  Form,
  type FormComponent,
  type FormMarkup,
  FormStep,
  type FormsInScope,
  type FormValuesGiven,
  formMarkupProblems,
  formsScope,
  type PageActions,
  type PageProps,
  type PostedForm,
  RawHtml,
  rememberFormFile,
  renderScope,
  renderToString,
  setActionFormSigner,
} from '@crombolo/render'
import { loadSchemaDirectory, siteFormsIn, withoutFormTypes } from '@crombolo/schema'
import { formTransform, readActionForm, signActionForm, siteFormsReader } from '@crombolo/server'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const made: string[] = []
afterAll(() => {
  setActionFormSigner(undefined)
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const TYPES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/shopper.type.ts': `import { memberType, richtext, textstring } from '@crombolo/crombolo/schema'

export const shopper = memberType({
  name: 'Shopper',
  properties: {
    tradingName: { type: textstring, name: 'Trading name', mandatory: true, regex: '^[A-Z]' },
    story: { type: richtext, name: 'Story' },
  },
})
`,
  'components/content-types/tableBooking.type.ts': `import { dropdown, email, formType, numeric, textstring } from '@crombolo/crombolo/schema'

export const tableBooking = formType({
  name: 'Table booking',
  minimumSubmitSeconds: 3,
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    email: { type: email, name: 'Your email', mandatory: true },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring,
      name: 'Company',
      mandatory: true,
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    guests: { type: numeric, name: 'Guests', min: 1, max: 12 },
  },
})
`,
  'components/content-types/newsPage.type.ts': `import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const newsPage = pageType({
  name: 'News page',
  allowAtRoot: true,
  properties: {
    headline: { type: textstring, name: 'Headline', mandatory: true },
    summary: { type: textarea, name: 'Summary' },
  },
})
`,
}

function siteOf(files: Record<string, string>) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(tmpdir(), 'site-forms-'))
  made.push(root)
  writeFiles(root, { ...TYPES, ...files })
  const componentsDir = join(root, 'components')
  const loaded = loadSchemaDirectory(join(root, 'schema'), { componentsDir })
  expect(loaded.problems).toEqual([])
  return { root, componentsDir, said: siteFormsIn(componentsDir, loaded.set) }
}

const HEAD = `import { defineForm } from '@crombolo/crombolo'
import { tableBooking } from '../content-types/tableBooking.type.ts'
import { newsPage } from '../content-types/newsPage.type.ts'
import { shopper } from '../../schema/member-types/shopper.type.ts'
import * as bookings from '../actions/bookings.ts'
import { join as signUp } from '../actions/shop/members.ts'
`

/** One form's file, its call on line 8. */
const form = (says: string, before = '') => `${HEAD}${before}
export const Made = defineForm(${says})
`

describe('what a form says', () => {
  test('is read from its file, which is never run', () => {
    const { said } = siteOf({
      'components/forms/shop/tableBookings.tsx': form(
        `{
  key: '9c4a7d1e-0741-4b2a-9f31-6d8e2c5a7b41',
  name: 'Table bookings', // What people call it.
  type: tableBooking,
  action: bookings.book,
  values: ['button', 'recipients'],
}, ({ fields }) => <p>Don't stop: {fields.name}</p>`,
        "const Note = () => <p>It's {`one`} /* note */</p>\nthrow new Error('run')\n",
      ).replaceAll("from '../", "from '../../"),
      'components/forms/signUp.tsx': form(`{
  name: 'Trade sign-up',
  type: shopper,
  fields: [
    'name',
    'email',
    'password',
    { property: 'tradingName', caption: 'Your company', help: 'As registered' },
  ],
  action: signUp,
}`),
      'components/forms/contact.tsx': 'export default function Contact() { return null }\n',
    })
    expect(said.problems).toEqual([])
    const [booking, sign] = said.forms as [SiteForm, SiteForm]
    expect(booking).toMatchObject({
      alias: 'tableBookings',
      key: '9c4a7d1e-0741-4b2a-9f31-6d8e2c5a7b41',
      name: 'Table bookings',
      type: { alias: 'tableBooking', kind: 'form', minimumSubmitSeconds: 3 },
      action: 'bookings.book',
      values: ['button', 'recipients'],
      markup: true,
      file: 'forms/shop/tableBookings.tsx',
    })
    expect(booking.fields.map((field) => field.alias)).toEqual([
      'name',
      'email',
      'occasion',
      'company',
      'guests',
    ])
    expect(sign).toMatchObject({
      alias: 'signUp',
      type: { alias: 'shopper', kind: 'member' },
      action: 'shop/members.join',
      markup: false,
    })
    expect(sign).not.toHaveProperty('values')
    expect(sign.fields.map(({ alias, caption, input }) => [alias, caption, input])).toEqual([
      ['name', 'Name', 'text'],
      ['email', 'Email address', 'email'],
      ['password', 'Password', 'password'],
      ['tradingName', 'Your company', 'text'],
    ])
    expect(sign.fields[3]?.help).toBe('As registered')
  })

  const refused: Array<[string, string, string]> = [
    ['with no name', '{ type: tableBooking }', 'A form has a `name`.'],
    ['with an empty name', "{ name: ' ', type: tableBooking }", 'A form has a `name`.'],
    ['with a name worked out', "{ name: 'a' + 'b', type: tableBooking }", '`+` is not allowed'],
    ['with a name called for', '{ name: named(), type: tableBooking }', 'a call is not allowed'],
    ['with a name from elsewhere', '{ name: bookings, type: tableBooking }', "A form's `name` is"],
    ['with a spread', "{ ...said, name: 'A' }", 'a spread is not allowed'],
    ['with no type', "{ name: 'A' }", 'A form names its `type`.'],
    ['with a type not imported', "{ name: 'A', type: other }", '`other` is not imported from a'],
    ['with a key that is none', "{ name: 'A', key: 'a', type: tableBooking }", 'is a UUID'],
    [
      'with a setting there is not',
      "{ name: 'A', type: tableBooking, colour: 'red' }",
      'A form has no `colour`',
    ],
    [
      'whose action is none of the site’s',
      "{ name: 'A', type: tableBooking, action: newsPage }",
      "`newsPage` is not one of the site's actions",
    ],
    [
      'over a page type with no fields',
      "{ name: 'A', type: newsPage }",
      "A form over a page type names the properties a visitor may fill: write `fields: ['…']`.",
    ],
    ['naming no field', "{ name: 'A', type: newsPage, fields: [] }", '`fields` names no property.'],
    [
      'naming a field there is not',
      "{ name: 'A', type: newsPage, fields: ['size'] }",
      '"newsPage" has no property "size".',
    ],
    [
      'naming a field twice',
      "{ name: 'A', type: newsPage, fields: ['summary', { property: 'summary' }] }",
      '`fields` names "summary" twice.',
    ],
    [
      'naming a field a visitor cannot fill',
      "{ name: 'A', type: shopper, fields: ['story'] }",
      'A visitor cannot fill in "story" of "shopper".',
    ],
    [
      'giving a field what it does not take',
      "{ name: 'A', type: newsPage, fields: [{ property: 'summary', mandatory: true }] }",
      "One of a form's `fields` has no `mandatory`",
    ],
    [
      'asking a password over a page type',
      "{ name: 'A', type: newsPage, fields: ['password'] }",
      'Only a form over a member type may ask for a password.',
    ],
    [
      'naming fields over a form’s type',
      "{ name: 'A', type: tableBooking, fields: ['password'] }",
      '"tableBooking" is a form\'s type and says what is asked itself',
    ],
    [
      'whose values are no list',
      "{ name: 'A', type: tableBooking, values: 'button' }",
      "A form's `values` is a list of names.",
    ],
    [
      'whose values have something else than names',
      "{ name: 'A', type: tableBooking, values: ['the button'] }",
      "One of a form's `values` is a name, as `'button'`.",
    ],
    [
      'listing a value twice',
      "{ name: 'A', type: tableBooking, values: ['button', 'button'] }",
      '`values` names "button" twice.',
    ],
  ]
  for (const [what, says, message] of refused)
    test(`one ${what} is refused, at its line`, () => {
      const { said } = siteOf({ 'components/forms/a.tsx': form(says) })
      expect(said.forms).toEqual([])
      expect(said.problems).toHaveLength(1)
      expect(said.problems[0]).toMatchObject({ file: 'forms/a.tsx', line: 8 })
      expect(said.problems[0]?.message).toContain(message)
    })

  test('one not exported by a tag’s name is refused, so is a second in a file, and default.tsx', () => {
    const made = "defineForm({ name: 'A', type: tableBooking })"
    const { said } = siteOf({
      'components/forms/a.tsx': `${HEAD}const Made = ${made}\nexport default Made\n`,
      'components/forms/default.tsx': form("{ name: 'A', type: tableBooking }"),
      'components/forms/lower.tsx': `${HEAD}export const tableBookings = ${made}\n`,
      'components/forms/table-bookings.tsx': `${HEAD}export default ${made}\n`,
      'components/forms/two.tsx': `${HEAD}export const One = ${made}\nexport const Two = ${made}\n`,
    })
    expect(said.forms).toEqual([])
    expect(said.problems.map(({ file, line }) => [file, line])).toEqual([
      ['forms/a.tsx', 7],
      ['forms/default.tsx', 8],
      ['forms/lower.tsx', 7],
      ['forms/table-bookings.tsx', 7],
      ['forms/two.tsx', 8],
    ])
    const [a, shared, lower, defaulted, two] = said.problems.map(({ message }) => message)
    expect(a).toContain('`export const A = defineForm({ … })`')
    expect(shared).toContain('default.tsx draws every form without markup')
    expect(lower).toContain('`export const TableBookings = defineForm({ … })`')
    expect(defaulted).toContain('`export const TableBookings = defineForm({ … })`')
    expect(two).toContain('A file holds one form')
  })

  test('one is found past another in a comment', () => {
    const { said } = siteOf({
      'components/forms/a.tsx': `${HEAD}/*\nexport const Old = defineForm({ name: 'Old' })\n*/\nexport const New = defineForm({ name: 'New', type: tableBooking })\n`,
    })
    expect(said.problems).toEqual([])
    expect(said.forms[0]).toMatchObject({ alias: 'a', component: 'New', name: 'New' })
  })

  test('two forms of one alias, or of one key, are refused, each naming the other', () => {
    const key = "key: '9c4a7d1e-0741-4b2a-9f31-6d8e2c5a7b41'"
    const { said } = siteOf({
      'components/forms/a.tsx': form("{ name: 'A', type: tableBooking }"),
      'components/forms/more/a.tsx': form("{ name: 'B', type: tableBooking }"),
      'components/forms/c.tsx': form(`{ ${key}, name: 'C', type: tableBooking }`),
      'components/forms/d.tsx': form(`{ ${key}, name: 'D', type: tableBooking }`),
    })
    expect(said.forms).toEqual([])
    expect(said.problems.map((one) => one.message)).toEqual([
      '"a" is two forms: components/forms/more/a.tsx has the same name.',
      'The form "c" has the key of components/forms/d.tsx.',
      'The form "d" has the key of components/forms/c.tsx.',
      '"a" is two forms: components/forms/a.tsx has the same name.',
    ])
  })

  test('is still read from a generation of the views, which holds none of its types', () => {
    const source = form("{ name: 'A', type: shopper, fields: ['tradingName'] }")
    const { root, componentsDir, said } = siteOf({ 'components/forms/a.tsx': source })
    const bytes = new TextEncoder().encode(source)
    const written = formTransform('forms/a.tsx', bytes) as { bytes: Uint8Array; beside: string }
    const drawn = new TextDecoder().decode(written.bytes)
    expect(drawn).not.toContain('member-types')
    expect(drawn).toContain('const shopper = undefined')
    expect(drawn).toContain("from '../actions/bookings.ts'")
    expect(drawn.split('\n')).toHaveLength(source.split('\n').length)
    writeFiles(componentsDir, { 'forms/a.tsx': drawn, [written.beside]: source })
    const set = loadSchemaDirectory(join(root, 'schema'), { componentsDir }).set
    expect(siteFormsIn(componentsDir, set)).toEqual(said)

    expect(formTransform('content-types/a.tsx', bytes)).toBeUndefined()
    expect(withoutFormTypes("import { a } from './a.type.ts'\n")).toBeUndefined()
    expect(existsSync(join(componentsDir, written.beside))).toBe(true)
  })
})

describe('as they change', () => {
  test('is read again when a form, its type or a member type is written, and not before', () => {
    const forms = {
      'components/forms/a.tsx': form("{ name: 'A', type: shopper, fields: ['tradingName'] }"),
    }
    const { root, componentsDir } = siteOf(forms)
    const read = siteFormsReader(join(root, 'schema'), 0)
    const first = read(componentsDir)
    expect(first.forms[0]?.fields[0]?.caption).toBe('Trading name')
    expect(read(componentsDir)).toBe(first)
    const path = 'schema/member-types/shopper.type.ts' as const
    writeFiles(root, { [path]: TYPES[path].replace("'Trading name'", "'Traded as'") })
    expect(read(componentsDir).forms[0]?.fields[0]?.caption).toBe('Traded as')
    writeFiles(root, { 'components/forms/a.tsx': form('{ type: shopper }') })
    expect(read(componentsDir).problems).toHaveLength(1)
  })
})

describe('a message about a field says the form’s words for it', () => {
  const named = siteOf({
    'components/forms/a.tsx': form(`{
  name: 'A',
  type: shopper,
  fields: [
    { property: 'email', caption: 'Work email', mandatoryMessage: 'We write to you here' },
    { property: 'password', caption: 'A password' },
    { property: 'tradingName', caption: 'Your company', regexMessage: 'Start with a capital' },
  ],
}`),
    'components/forms/b.tsx': form(`{
  name: 'B',
  type: shopper,
  fields: [{ property: 'tradingName', caption: 'Your company' }],
}`),
  }).said.forms as [SiteForm, SiteForm]
  const says = (which: 0 | 1, posted: SubmittedValues) =>
    checkAnswers(named[which].fields, posted).errors.map((error) => error.message)

  test('missing, wrong for its kind, against its pattern, and a password’s rules', () => {
    expect(says(0, {})).toEqual([
      'We write to you here',
      'A password is required',
      'Your company is required',
    ])
    expect(says(0, { email: ['ada'], password: ['short'], tradingName: ['acme'] })).toEqual([
      'Work email must be an email address',
      'A password must be at least 10 characters',
      'Start with a capital',
    ])
    expect(says(1, { tradingName: ['acme'] })).toEqual(['Your company is not valid'])
  })

  test('a password is judged as typed, spaces and all, and is never among what to keep', () => {
    const checked = checkAnswers(named[0].fields, {
      email: ['ada@example.test'],
      password: ['  a pass  '],
      tradingName: ['Acme'],
    })
    expect(checked.errors).toEqual([])
    expect(checked.values.map((value) => value.fieldAlias)).toEqual(['email', 'tradingName'])
  })
})

const asked = (field: Partial<AskedField> & { alias: string }): AskedField => ({
  input: 'text',
  kind: 'string',
  caption: field.alias,
  mandatory: false,
  sensitive: false,
  ...field,
})

const FIELDS: AskedField[] = [
  asked({ alias: 'name', caption: 'Your name', mandatory: true, help: 'In full' }),
  asked({
    alias: 'occasion',
    input: 'dropdown',
    choices: [
      { value: 'Birthday', label: 'Birthday' },
      { value: 'Business', label: 'Business' },
    ],
  }),
  asked({
    alias: 'company',
    mandatory: true,
    condition: {
      action: 'show',
      match: 'all',
      rules: [{ field: 'occasion', operator: 'equals', value: 'Business' }],
    },
  }),
  asked({ alias: 'notes', input: 'textarea' }),
]

const SAID: SiteForm = {
  alias: 'tableBookings',
  component: 'TableBookings',
  name: 'Table bookings',
  type: {
    alias: 'tableBooking',
    name: 'Table booking',
    kind: 'form',
    said: { properties: FIELDS.map((field) => field.alias).sort() },
  },
  fields: FIELDS,
  markup: true,
  file: 'forms/tableBookings.tsx',
  line: 3,
}

interface Page {
  fields?: AskedField[]
  answered?: FormsInScope['answered']
  shared?: FormMarkup
  place?: string
  times?: number
  /** The values it lists, and those the page hands it (story 749). */
  values?: string[]
  given?: FormValuesGiven
  /** Drawn as a picker's form is, through `<Form>`. */
  picked?: boolean
}

/** A form of these fields drawn on a page, as the page has it. */
async function page(markup: FormMarkup | undefined, options: Page = {}): Promise<string> {
  const Table = defineForm({ name: 'Table bookings' }, markup) as FormComponent<string>
  rememberFormFile(Table, SAID.file)
  const drawn = () =>
    options.picked
      ? Form({ form: { alias: SAID.alias, name: SAID.name }, values: options.given })
      : Table({ values: options.given })
  const said = { ...SAID, fields: options.fields ?? FIELDS, values: options.values }
  const scope = formsScope(
    { forms: [said], problems: [] },
    {
      word: (text) => text.replace('{#hello}', 'Hello'),
      choices: () => [],
      dictionary: (key) => (key === 'forms.send' ? 'Enviar' : ''),
      component: (file) => (file === SAID.file ? Table : undefined),
    },
    options.answered,
  )
  const props = { request: { origin: '', url: 'http://site.test/book?at=1' }, culture: 'en-AU' }
  const actions: PageActions = options.place ? { place: options.place } : {}
  return renderScope(
    props as unknown as PageProps,
    async () => renderToString(Array.from({ length: options.times ?? 1 }, drawn)),
    {
      forms: scope,
      actions,
      formMarkup: options.shared as never,
    },
  )
}

const answered = (state: object, more: Partial<PostedForm> = {}) =>
  ({ form: 'tableBookings', instance: 1, state, ...more }) as FormsInScope['answered']

const refused = (errors: Array<{ field: string; message: string }>, values: SubmittedValues) =>
  answered({ ok: false, status: 422, errors }, { values })

describe('a form drawn', () => {
  test('puts each field where the markup does, inside the form’s own machinery', async () => {
    setActionFormSigner((said) => signActionForm('secret', said))
    const out = await page(
      ({ fields, submit }) => [
        fields.notes,
        <aside>{fields.name}</aside>,
        fields.occasion,
        fields.company,
        submit('Book'),
      ],
      { place: 'PLACE' },
    )
    setActionFormSigner(undefined)
    expect(out).toStartWith(
      '<form method="post" action="/crombolo/actions/keep-entries" class="crombolo-form" data-form="tableBookings">',
    )
    expect(out).toContain('name="__return" value="/book?at=1"')
    expect(out).toContain(`name="${ACTION_PLACE_FIELD}" value="PLACE"`)
    expect(out).toContain(`name="${FORM_HONEYPOT_FIELD}"`)
    const signed = new RegExp(`name="${ACTION_FORM_FIELD}" value="([^"]+)"`).exec(out)?.[1]
    expect(readActionForm('secret', signed as string)).toMatchObject({
      form: 'tableBookings',
      instance: 1,
      culture: 'en-AU',
    })
    expect(readActionForm('another', signed as string)).toBeUndefined()
    expect(readActionForm('secret', `x${signed}`)).toBeUndefined()
    expect(out.indexOf('data-field="notes"')).toBeLessThan(
      out.indexOf('<aside><div class="crombolo-form__field crombolo-form__field--text"'),
    )
    expect(out).toContain('<button type="submit" class="crombolo-form__submit">Book</button>')
    expect(out).not.toContain('left-out')
  })

  test('a field is drawn from its parts, which hold what an input of one’s own needs', async () => {
    const out = await page(
      ({ fields, submit }) => {
        const { name } = fields as Record<string, import('@crombolo/render').FormField>
        return [
          name?.label,
          name?.help,
          <input id={name?.id} name={name?.name} value={name?.answer} class="mine" />,
          name?.error,
          fields.occasion?.input,
          submit,
        ]
      },
      { answered: refused([{ field: 'name', message: 'Say who' }], { name: ['A "b"'] }) },
    )
    expect(out).toContain('for="form-tableBookings-name"')
    expect(out).toContain('id="form-tableBookings-name-help">In full</p>')
    expect(out).toContain('value="A &quot;b&quot;" class="mine"')
    expect(out).toContain('role="alert">Say who</p>')
    expect(out).toContain('<select id="form-tableBookings-occasion" name="occasion">')
    expect(out).not.toContain('data-field="name"')
  })

  test('a hidden field is in the markup, not required, with its condition for the browser', async () => {
    const whole = await page(({ fields, submit }) => [fields.name, fields.company, submit])
    expect(whole).toMatch(
      /<div class="[^"]*" data-field="company" hidden data-condition="[^"]+" data-required="true">/,
    )
    expect(whole).toContain('<input id="form-tableBookings-company" name="company" type="text"')
    const parts = await page(({ fields, submit }) => [
      fields.name,
      fields.company?.label,
      fields.company?.input,
      submit,
    ])
    expect(parts).toMatch(/<label [^>]*for="form-tableBookings-company" hidden data-condition=/)
    expect(parts).toMatch(/<input [^>]*name="company" [^>]*hidden data-condition=/)
    const shown = await page(({ fields }) => [fields.name, fields.company], {
      answered: refused([], { occasion: ['Business'] }),
    })
    expect(shown).toMatch(/<input id="form-tableBookings-company" name="company" required/)
  })

  test('a mandatory field the markup leaves out is drawn after it, and so is the button', async () => {
    const out = await page(({ fields }) => fields.notes)
    const after = out.slice(out.indexOf('crombolo-form__left-out'))
    expect(after).toContain('data-field="name"')
    expect(after).toContain('data-field="company"')
    expect(after).not.toContain('data-field="occasion"')
    expect(after).toContain('class="crombolo-form__submit">Submit</button>')
    const own = await page(({ fields }) => [
      fields.name,
      fields.company,
      <input type="submit" value="Go" />,
    ])
    expect(own).not.toContain('crombolo-form__submit')
  })

  test('without markup, a field to a row, or as default.tsx draws every form', async () => {
    const plain = await page(undefined)
    const at = FIELDS.map((field) => plain.indexOf(`data-field="${field.alias}"`))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(at[0]).toBeGreaterThan(0)
    const shared = await page(undefined, {
      shared: ({ fields, submit }) => (
        <section>
          {Object.values(fields)}
          {submit('Go')}
        </section>
      ),
    })
    expect(shared).toContain('<section><div class="crombolo-form__field')
    expect(shared).toContain('>Go</button></section>')
  })

  test('twice on a page, each has ids of its own and is told only what it was sent', async () => {
    const out = await page(({ fields, submit }) => [fields.name, submit], {
      times: 2,
      answered: {
        ...refused([{ field: 'name', message: 'Say who' }], {}),
        instance: 2,
      } as FormsInScope['answered'],
    })
    const [one, two] = out.split('</form>') as [string, string]
    expect(one).toContain('id="form-tableBookings-name"')
    expect(one).not.toContain('Say who')
    expect(two).toContain('id="form-tableBookings-2-name"')
    expect(two).toContain('<li>Say who</li>')
  })

  test('once sent, the markup draws its thank-you, and one without says "Thank you"', async () => {
    const sent = { answered: answered({ ok: true, message: 'See you' }) }
    const own = await page(
      ({ fields, submit, sent }) => (sent ? <p>Booked: {sent.message}</p> : [fields.name, submit]),
      sent,
    )
    expect(own).toBe(
      '<div class="crombolo-form crombolo-form--submitted" role="status"><p>Booked: See you</p></div>',
    )
    const thanks =
      '<div class="crombolo-form crombolo-form--submitted" role="status"><p>Thank you</p></div>'
    expect(await page(undefined, sent)).toBe(thanks)
    // A default.tsx that does not ask whether the form was sent.
    const shared: FormMarkup = ({ fields, submit }) => [...Object.values(fields), submit]
    expect(await page(undefined, { ...sent, shared })).toBe(thanks)
    // Markup that offers the form again beneath its thanks.
    const again = await page(
      ({ fields, submit, sent }) => [sent && 'Thanks', fields.name, submit],
      sent,
    )
    expect(again).toStartWith('<form ')
    expect(again).toContain('Thanks')
  })

  test('a refusal with no field says itself at the top', async () => {
    const out = await page(({ fields }) => fields.name, {
      answered: answered({ ok: false, status: 409, message: 'We are full.' }),
    })
    expect(out).toContain('role="alert"><ul><li>We are full.</li></ul>')
  })

  test('a password is never drawn with a value, a refused form’s included', async () => {
    const password = asked({ alias: 'password', input: 'password', mandatory: true })
    let held: readonly string[] | undefined
    const out = await page(
      ({ fields }) => {
        held = fields.password?.values
        return fields.password
      },
      {
        fields: [password],
        answered: refused([{ field: 'password', message: 'Too short' }], { password: ['hunter2'] }),
      },
    )
    expect(out).toContain('type="password"')
    expect(out).toContain('Too short')
    expect(out).not.toContain('hunter2')
    expect(held).toEqual([])
  })

  test('every kind of input is drawn, filled in with what was typed, and an upload makes the form carry files', async () => {
    const list = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ]
    const out = await page(({ fields }) => Object.values(fields), {
      fields: [
        asked({ alias: 'email', input: 'email', autocomplete: 'email' }),
        asked({ alias: 'age', input: 'number', kind: 'number', min: 1, max: 9, whole: true }),
        asked({ alias: 'price', input: 'number', kind: 'number' }),
        asked({ alias: 'day', input: 'date', min: '2026-01-01' }),
        asked({ alias: 'at', input: 'date', time: true, min: '2026-01-01', max: '2026-02-01' }),
        asked({ alias: 'news', input: 'checkbox', kind: 'boolean' }),
        asked({ alias: 'one', input: 'radios', choices: list, mandatory: true }),
        asked({ alias: 'some', input: 'checkboxes', kind: 'strings', choices: list }),
        asked({ alias: 'many', input: 'dropdown', kind: 'strings', choices: list, multiple: true }),
        asked({ alias: 'long', input: 'textarea', maxlength: 5 }),
        asked({ alias: 'cv', input: 'upload', kind: 'files', accept: ['.pdf', '.doc'] }),
        asked({ alias: 'said', caption: '{#hello}' }),
      ],
      answered: refused([], {
        age: ['4'],
        news: ['true'],
        one: ['b'],
        some: ['a', 'b'],
        many: ['a'],
        long: ['<b>'],
      }),
    })
    expect(out).toContain('enctype="multipart/form-data"')
    expect(out).toContain('name="email" autocomplete="email" type="email"')
    expect(out).toContain('name="age" type="number" value="4" min="1" max="9"')
    expect(out).toContain('name="price" type="number" value="" step="any"')
    expect(out).toContain('name="day" type="date" value="" min="2026-01-01"')
    expect(out).toContain(
      'type="datetime-local" value="" min="2026-01-01T00:00" max="2026-02-01T23:59"',
    )
    expect(out).toContain('name="news" type="checkbox" value="true" checked')
    expect(out).toContain('role="radiogroup" aria-labelledby="form-tableBookings-one-label"')
    expect(out).toContain('name="one" value="b" checked required')
    expect(out).toContain('id="form-tableBookings-some-1" name="some" value="a" checked')
    expect(out).toContain('name="many" multiple')
    expect(out).toContain('<option value="a" selected>A</option>')
    expect(out).toContain('maxlength="5">&lt;b&gt;</textarea>')
    expect(out).toContain('name="cv" type="file" accept=".pdf,.doc"')
    expect(out).toContain('>Hello</label>')
  })

  test('markup may be async, as any component may', async () => {
    const out = await page(async ({ fields }) => [await Promise.resolve('Ready'), fields.name])
    expect(out).toContain('Ready<div class="crombolo-form__field')
  })

  test('one that cannot be read, or is not a page’s to draw, fails the render, naming it', () => {
    const Form = defineForm({ name: 'Table bookings' })
    expect(() => Form({})).toThrow('The form "Table bookings" cannot be drawn')
    rememberFormFile(Form, 'forms/tableBookings.tsx')
    const scope = formsScope(
      { forms: [], problems: [{ file: 'forms/tableBookings.tsx', line: 4, message: 'No name.' }] },
      { word: (text) => text, choices: () => [], dictionary: () => '', component: () => undefined },
      undefined,
    )
    expect(() => renderScope({} as unknown as PageProps, () => Form({}), { forms: scope })).toThrow(
      'components/forms/tableBookings.tsx:4: No name.',
    )
  })
})

describe('what a page hands a form (story 749)', () => {
  const values = ['button', 'thanks', 'recipients', 'most', 'open']
  const markup: FormMarkup = ({ fields, submit, sent, values, dictionary }) =>
    sent ? (
      <p>{values.thanks || dictionary('forms.thanks') || 'Thanks'}</p>
    ) : (
      [fields.name, submit(values.button || dictionary('forms.send'))]
    )
  const signedIn = (html: string) =>
    new RegExp(`name="${ACTION_FORM_FIELD}" value="([^"]+)"`).exec(html)?.[1] as string
  /** Drawn with its field signed, and what the console was told. */
  const drawn = async (options: Page) => {
    const told = spyOn(console, 'warn').mockImplementation(() => {})
    setActionFormSigner((said, place) => signActionForm('secret', said, place))
    try {
      const html = await page(markup, { values, ...options })
      return { html, told: told.mock.calls.map(([message]) => String(message)) }
    } finally {
      setActionFormSigner(undefined)
      told.mockRestore()
    }
  }

  test('reaches its markup, and is sealed in its field, whichever way it is drawn', async () => {
    for (const picked of [true, false]) {
      const given = { button: 'Book it', recipients: 'ada@example.test', most: 4, open: false }
      const { html, told } = await drawn({ picked, given: { ...given, thanks: null } })
      expect(html).toContain('>Book it</button>')
      expect(told).toEqual([])
      const signed = signedIn(html)
      expect(readActionForm('secret', signed)?.values).toEqual(given)
      // Not in the page, nor in what anyone may decode of it.
      const payload = Buffer.from(signed.split('.')[0] as string, 'base64url').toString()
      const { v } = JSON.parse(payload) as { v: string }
      const sealed = Buffer.from(v.split(':')[1] as string, 'base64').toString('latin1')
      for (const text of [html, payload, sealed])
        for (const word of ['ada@example.test', 'recipients']) expect(text).not.toContain(word)
      expect(readActionForm('another', signed)).toBeUndefined()
      expect(readActionForm('secret', `${signed}x`)).toBeUndefined()
    }
  })

  test('the dictionary’s word stands where there is none, and a form handed nothing carries none', async () => {
    const { html } = await drawn({ given: { button: '' } })
    expect(html).toContain('>Enviar</button>')
    const none = await drawn({})
    expect(none.html).toContain('>Enviar</button>')
    expect(readActionForm('secret', signedIn(none.html))).not.toHaveProperty('values')
  })

  test('is given the thank-you, and the form drawn again after a refusal', async () => {
    const given = { thanks: 'See you', button: 'Again' }
    expect((await drawn({ given, answered: answered({ ok: true }) })).html).toContain(
      '<p>See you</p>',
    )
    const again = await drawn({ given, answered: refused([], { thanks: ['Typed'] }) })
    expect(again.html).toContain('>Again</button>')
    expect(readActionForm('secret', signedIn(again.html))?.values).toEqual(given)
  })

  test('one it does not list is left out, and said once with the form, the page and its name', async () => {
    const given = { button: 'Book it', buton: 'ada@example.test' }
    const first = await drawn({ picked: true, given, times: 2 })
    expect(first.told).toEqual([
      'The page /book hands the form "Table bookings" the value "buton", which the form does not list in its `values`, so it is left out.',
    ])
    expect(readActionForm('secret', signedIn(first.html))?.values).toEqual({ button: 'Book it' })
    expect((await drawn({ picked: true, given })).told).toEqual([])
    // A form that lists none takes none.
    const none = await drawn({ values: undefined, given: { thanks: 'x' } })
    expect(none.told).toHaveLength(1)
    expect(readActionForm('secret', signedIn(none.html))).not.toHaveProperty('values')
  })

  test('more than 4 KB, or what is no text, number or true or false, fails the render', async () => {
    const refused = (given: object) => drawn({ given: given as FormValuesGiven })
    expect((await refused({ thanks: 'x'.repeat(4000) })).html).toContain('<form')
    await expect(refused({ thanks: 'é'.repeat(2050) })).rejects.toThrow(
      'The form "Table bookings" is handed more than 4 KB of values.',
    )
    for (const thanks of [new RawHtml('<p>'), ['x'], Promise.resolve('x'), Number.NaN])
      await expect(refused({ thanks })).rejects.toThrow(
        'The form "Table bookings" is handed "thanks", which is not text, a number, or true or false.',
      )
  })

  test('a picked form with no component of its own to be found fails, naming it', () => {
    expect(() => Form({ form: { alias: 'gone', name: 'Gone' } })).toThrow(
      'The form "Gone" cannot be drawn',
    )
    expect(renderToString(Form({ form: null }) as RawHtml)).toBe('')
  })
})

describe('steps', () => {
  test('each is a fieldset with its own buttons, hidden until the script runs', async () => {
    const out = await page(({ fields, submit }) => [
      <FormStep title="You" next="Continue">
        {fields.name}
      </FormStep>,
      <FormStep title="More" back="Return">
        {fields.occasion}
        {fields.company}
      </FormStep>,
      submit,
    ])
    expect(out).toContain('data-steps="true"')
    expect(out).toContain(
      '<fieldset class="crombolo-form__step" data-form-step="true"><legend class="crombolo-form__step-title">You</legend>',
    )
    expect(out).not.toMatch(/<fieldset[^>]*hidden/)
    expect(out).toContain('class="crombolo-form__next" data-step="next" hidden>Continue</button>')
    expect(out).toContain('class="crombolo-form__back" data-step="back" hidden>Return</button>')
    const one = await page(({ fields }) => <FormStep>{fields.name}</FormStep>)
    expect(one).not.toContain('data-steps')
  })
})

describe('what the check says of markup', () => {
  const problems = (markup?: FormMarkup) =>
    formMarkupProblems(SAID, defineForm({ name: 'Table bookings' }, markup))

  test('a mandatory field left out, and one the form does not have', async () => {
    expect(await problems(({ fields }) => [fields.name, fields.compnay])).toEqual([
      'Its markup names the field "compnay", which it does not have.',
      'Its markup leaves out "company", which must be answered.',
    ])
    expect(await problems(({ fields }) => [fields.name?.input, fields.company])).toEqual([])
    expect(await problems()).toEqual([])
  })

  test('a value its markup reads and the form does not list', async () => {
    const listing = { ...SAID, values: ['button'] }
    const markup: FormMarkup = ({ fields, values, submit, dictionary }) => [
      fields.name,
      fields.company,
      submit(values.button || values.buton || dictionary('forms.send')),
    ]
    expect(
      await formMarkupProblems(listing, defineForm({ name: 'Table bookings' }, markup)),
    ).toEqual(['Its markup reads the value "buton", which its `values` does not list.'])
  })

  test('default.tsx, for a form it draws', async () => {
    const drawn = (shared: FormMarkup) =>
      formMarkupProblems(SAID, defineForm({ name: 'Table bookings' }), shared)
    expect(await drawn(({ fields }) => [fields.name, fields.phone])).toEqual([
      'default.tsx, which draws it, leaves out "company", which must be answered.',
    ])
    // One written for a form's file, which is given `pages`.
    expect(await drawn((props) => (props as never as { pages: [] }).pages.map(() => null))).toEqual(
      [expect.stringContaining('default.tsx, which draws it, fails to draw: ')],
    )
  })

  test('markup that fails, and none for markup that reads its page', async () => {
    const { usePage } = await import('@crombolo/render')
    expect(
      await problems(() => {
        throw new Error('Oh no')
      }),
    ).toEqual(['Its markup fails to draw: Oh no'])
    expect(await problems(() => usePage().model.name)).toEqual([])
    expect(await formMarkupProblems(SAID, () => new RawHtml(''))).toEqual([
      'It does not export the form `defineForm` made.',
    ])
  })
})

// ------------------------------------------------------------------ in the browser

interface Script {
  rule(form: unknown, rule: { field: string; operator: string; value?: string }): boolean
  shown(form: unknown, condition: unknown): boolean
  layout(form: unknown): void
  neighbour(form: unknown, from: number, step: number): number
}

const script = (() => {
  const window: Record<string, unknown> = {}
  new Function('window', 'document', FORM_SCRIPT)(window, { querySelectorAll: () => [] })
  return window.__cromboloForms as Script
})()

describe('the browser’s script', () => {
  test('compares by a form’s type’s operators as the server does', () => {
    const answers: SubmittedValues[] = [{}, { f: ['10'] }, { f: ['9', 'Sales'] }, { f: ['Sales'] }]
    for (const operator of ANSWER_OPERATORS)
      for (const submitted of answers)
        for (const value of ['10', 'Sales', 'Sal', 'les']) {
          const fake = {
            querySelectorAll: () =>
              (submitted.f ?? []).map((one) => ({ type: 'text', value: one, checked: true })),
          }
          const rule = { field: 'f', operator, value }
          expect(`${operator} ${value} ${script.rule(fake, rule)}`).toBe(
            `${operator} ${value} ${ruleHolds(rule, submitted)}`,
          )
        }
  })

  test('shows and hides as the server does, and binds once however often it is loaded', () => {
    const answers: SubmittedValues = { a: ['yes'], b: ['no'] }
    const form = {
      querySelectorAll: (selector: string) =>
        (answers[/name="(.*)"/.exec(selector)?.[1] ?? ''] ?? []).map((value) => ({
          type: 'text',
          value,
          checked: true,
        })),
    }
    const rules = ['a', 'b'].map((field) => ({ field, equals: 'yes' }))
    for (const action of ['show', 'hide'] as const)
      for (const written of [{ all: rules }, { any: rules }]) {
        const condition = answerCondition(action, written)
        expect(script.shown(form, condition), JSON.stringify(condition)).toBe(
          conditionApplies(condition, answers),
        )
      }
    expect(script.shown(form, null)).toBe(true)
    // An unticked box posts nothing, whatever its `value` says.
    const box = { querySelectorAll: () => [{ type: 'checkbox', value: 'true', checked: false }] }
    expect(script.rule(box, { field: 'f', operator: 'isEmpty' })).toBe(true)

    const window: Record<string, unknown> = { __cromboloForms: script }
    new Function('window', 'document', FORM_SCRIPT)(window, {})
    expect(window.__cromboloForms).toBe(script)
  })

  /** A step asking `inputs`, each hidden by a condition or not, as the script reads one. */
  const step = (inputs: boolean[]) => {
    const own: Record<string, { hidden: boolean }> = {
      '[data-step="back"]': { hidden: true },
      '[data-step="next"]': { hidden: true },
    }
    const names = inputs.map((hidden, index) => ({
      name: `f${index}`,
      parentElement: null,
      hidden,
      hasAttribute: (name: string) => name === 'data-condition',
    }))
    return {
      hidden: false,
      own,
      names,
      hasAttribute: (name: string) => name === 'data-form-step',
      getAttribute: () => null,
      querySelector: (selector: string) => own[selector] ?? null,
      querySelectorAll: () => names,
    }
  }
  const stepped = (...steps: ReturnType<typeof step>[]) => {
    const attrs = new Map([['data-steps', 'true']])
    const send = { hidden: false }
    const form = {
      noValidate: false,
      send,
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      querySelectorAll: (selector: string) =>
        selector === '[data-form-step]' ? steps : selector.startsWith('button') ? [send] : [],
      querySelector: () => null,
      at(index: number) {
        attrs.set('data-step-current', String(index))
        script.layout(form)
        return {
          shown: steps.map((one) => !one.hidden),
          back: !steps[index]?.own['[data-step="back"]']?.hidden,
          next: !steps[index]?.own['[data-step="next"]']?.hidden,
          send: !send.hidden,
        }
      },
    }
    return form
  }

  test('shows one step at a time, and the button with the last', () => {
    const form = stepped(step([false]), step([false]), step([false]))
    expect(form.at(0)).toEqual({
      shown: [true, false, false],
      back: false,
      next: true,
      send: false,
    })
    expect(form.noValidate).toBe(true)
    expect(form.at(1)).toEqual({ shown: [false, true, false], back: true, next: true, send: false })
    expect(form.at(2)).toEqual({ shown: [false, false, true], back: true, next: false, send: true })
    expect(form.noValidate).toBe(false)
  })

  test('skips a step whose fields are all hidden, both ways, and not one asking nothing', () => {
    const form = stepped(step([false]), step([true, true]), step([]), step([true, false]))
    expect(script.neighbour(form, 0, 1)).toBe(2)
    expect(script.neighbour(form, 2, 1)).toBe(3)
    expect(script.neighbour(form, 2, -1)).toBe(0)
    const last = stepped(step([false]), step([true]))
    expect(last.at(0)).toMatchObject({ next: false, send: true })
  })
})
