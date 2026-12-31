/**
 * Story 740: a form's type, `formType`: read from its file and never run, refused where a
 * visitor could not answer it, kept in the database and in a workspace, saved from the back
 * office, and made, listed and shown from the command line.
 */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkAnswers } from '@crombolo/core'
import {
  ContentTypeRepository,
  compositionOrderMigration,
  cromboloPlan,
  DataTypeRepository,
  EMAIL_DATA_TYPE_KEY,
  ensureBuiltInDataTypes,
  formTypesMigration,
  migrate,
  personPicturesMigration,
  publishRequestsMigration,
  rejectionThreadsMigration,
  scheduledClashesMigration,
  userHandlesMigration,
  valuesAsTheyAreMigration,
  workspaceHoldsMigration,
  workspaceUntilMigration,
} from '@crombolo/data'
import {
  askedFields,
  canonicalContentType,
  definitionEdits,
  describeFileChange,
  exportSchemaSet,
  formTypesOf,
  generateDeliveryTypes,
  hashSchemaSet,
  loadSchemaDirectory,
  moveProperty,
  newFormType,
  renameProperty,
  type SchemaContentType,
  type SchemaSet,
  syncSchema,
  typeKeyFor,
  validateSchemaSet,
} from '@crombolo/schema'
import { loadConfig, VERSION } from '@crombolo/server'
import { compileSeed } from '../packages/server/src/seed/compile.ts'
import { migratedDb, undoFormTypes } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const BOOKING = 'components/content-types/tableBooking.type.ts'
const BOOKING_TS = `// What a table is booked with.
import {
  checkboxList,
  datePicker,
  dropdown,
  email,
  formType,
  numeric,
  textarea,
  textstring,
  trueFalse,
  upload,
} from '@crombolo/crombolo/schema'
import { contactDetails } from './contactDetails.type.ts'

export const tableBooking = formType({
  name: 'Table booking',
  minimumSubmitSeconds: 3,
  maxEntries: 500,
  requiresApproval: true,
  compositions: [contactDetails],
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true, maxlength: 80 },
    email: { type: email, name: 'Your email', mandatory: true, autocomplete: 'email' },
    guests: { type: numeric, name: 'Guests', description: 'Children too', min: 1, max: 12 },
    day: { type: datePicker, name: 'Day', min: '2026-01-01' },
    occasion: { type: dropdown, name: 'Occasion', choices: ['Birthday', 'Business'] },
    company: {
      type: textstring,
      name: 'Company',
      // Only for work.
      showWhen: { field: 'occasion', equals: 'Business' },
    },
    diets: { type: checkboxList, name: 'Diets', source: { kind: 'dictionary', parent: 'diets' } },
    allergies: {
      type: textarea,
      name: 'Allergies',
      sensitive: true,
      hideWhen: { any: [{ field: 'diets', isEmpty: true }, { field: 'phone', isEmpty: true }] },
    },
    menu: { type: upload, name: 'Your menu', accept: ['.pdf'], maxSizeKb: 2048, multiple: true },
    news: { type: trueFalse, name: 'Send me news' },
  },
})
`
const DETAILS_TS = `import { composition, textstring } from '@crombolo/crombolo/schema'

export const contactDetails = composition({
  name: 'Contact details',
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`

const SITE = {
  'schema/schema.ts': SCHEMA_TS,
  [BOOKING]: BOOKING_TS,
  'components/content-types/contactDetails.type.ts': DETAILS_TS,
}

function folder(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'crombolo-form-types-'))
  made.push(root)
  mkdirSync(join(root, 'schema'), { recursive: true })
  writeFiles(root, files)
  return root
}

const load = (files: Record<string, string>) => loadSchemaDirectory(join(folder(files), 'schema'))

/** One property's form's type, and what is wrong with it. */
function wrongWith(properties: string, more = ''): string[] {
  const helpers = [
    'blockType',
    'checkboxList',
    'datePicker',
    'dropdown',
    'email',
    'formType',
    'mediaPicker',
    'numeric',
    'radiobox',
    'richtext',
    'textstring',
    'trueFalse',
    'upload',
  ].filter((name) => new RegExp(`\\b${name}\\b`).test(`formType ${properties} ${more}`))
  const loaded = load({
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/asked.type.ts': `import { ${helpers.join(', ')} } from '@crombolo/crombolo/schema'

export const asked = formType({
  name: 'Asked',
  ${more}
  properties: { ${properties} },
})
`,
  })
  return [...loaded.problems, ...validateSchemaSet(loaded.set)].map(
    (p) => `${p.path}: ${p.message}`,
  )
}

const booking = (set: SchemaSet) =>
  set.contentTypes.find((t) => t.alias === 'tableBooking') as SchemaContentType

describe('its file', () => {
  test('is read as a type, with a key of its own', () => {
    const { set, problems } = load(SITE)
    expect([...problems, ...validateSchemaSet(set)]).toEqual([])
    const type = booking(set)
    expect(type).toMatchObject({
      name: 'Table booking',
      isElement: false,
      compositions: ['contactDetails'],
      formType: { minimumSubmitSeconds: 3, maxEntries: 500, requiresApproval: true },
    })
    expect(type.properties.find((p) => p.alias === 'company')?.formField).toEqual({
      showWhen: { field: 'occasion', equals: 'Business' },
    })
    expect(formTypesOf(set).map((t) => t.alias)).toEqual(['tableBooking'])
    expect(typeKeyFor('document', 'tableBooking')).not.toBe(typeKeyFor('document', 'other'))
    const keyed = BOOKING_TS.replace(
      "name: 'Table booking',",
      "key: '7f8a2c10-5b1d-4e0f-9a3c-2d6e8b4f1a90',\n  name: 'Table booking',",
    )
    expect(booking(load({ ...SITE, [BOOKING]: keyed }).set).key).toBe(
      '7f8a2c10-5b1d-4e0f-9a3c-2d6e8b4f1a90',
    )
  })

  test('is never run: a call in it is refused, naming its line', () => {
    const { problems } = load({
      ...SITE,
      [BOOKING]: BOOKING_TS.replace("name: 'Guests'", 'name: worked()'),
    })
    expect(problems).toEqual([
      expect.objectContaining({ message: expect.stringContaining('a call is not allowed') }),
    ])
  })

  test('changes the hash with each thing it asks, and leaves every other type’s as it was', () => {
    const hash = (text: string) => hashSchemaSet(load({ ...SITE, [BOOKING]: text }).set)
    const before = hash(BOOKING_TS)
    for (const [from, to] of [
      ['max: 12', 'max: 14'],
      ["'Birthday', 'Business'", "'Business', 'Birthday'"],
      ["equals: 'Business'", "notEquals: 'Business'"],
      ['sensitive: true', 'sensitive: false'],
      ['maxEntries: 500', 'maxEntries: 501'],
      ['requiresApproval: true', 'requiresApproval: false'],
      ["accept: ['.pdf']", "accept: ['.doc']"],
    ] as const)
      expect(hash(BOOKING_TS.replace(from, to)), to).not.toBe(before)
    const { set } = load(SITE)
    const details = set.contentTypes.find((t) => t.alias === 'contactDetails')
    expect(canonicalContentType(details as SchemaContentType)).toBe(`[content-type]
alias = "contactDetails"
name = "Contact details"

[[property]]
alias = "phone"
name = "Phone"
type = "textstring"
`)
  })

  test('a save keeps what is written, and changes only what differs', () => {
    const root = folder(SITE)
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    const model = booking(loaded.set)
    expect(definitionEdits(loaded, loaded.dirs, { kind: 'document', model })).toEqual([])
    const [edit] =
      definitionEdits(loaded, loaded.dirs, {
        kind: 'document',
        model: {
          ...model,
          properties: model.properties.map((p) =>
            p.alias === 'guests' ? { ...p, formField: { ...p.formField, max: 20 } } : p,
          ),
        },
      }) ?? []
    expect(edit?.next).toBe(BOOKING_TS.replace('max: 12', 'max: 20'))
  })

  test('a save that puts a field in a tab is refused, saying why', () => {
    const loaded = loadSchemaDirectory(join(folder(SITE), 'schema'))
    const model = booking(loaded.set)
    const [first, ...rest] = model.properties
    expect(() =>
      definitionEdits(loaded, loaded.dirs, {
        kind: 'document',
        model: {
          ...model,
          properties: rest,
          tabs: [{ name: 'Content', properties: first ? [first] : [], groups: [] }],
        },
      }),
    ).toThrow("a form's type has no tabs or groups")
  })
})

describe('what a visitor is asked, from the type alone', () => {
  const fields = () => {
    const { set } = load(SITE)
    return askedFields(set, booking(set))
  }

  test('each field, its composition’s first', () => {
    const asked = fields()
    expect(asked.map((f) => `${f.alias} ${f.input}`)).toEqual([
      'phone text',
      'name text',
      'email email',
      'guests number',
      'day date',
      'occasion dropdown',
      'company text',
      'diets checkboxes',
      'allergies textarea',
      'menu upload',
      'news checkbox',
    ])
    const field = (alias: string) => asked.find((f) => f.alias === alias)
    expect(field('guests')).toEqual({
      alias: 'guests',
      input: 'number',
      kind: 'number',
      caption: 'Guests',
      help: 'Children too',
      mandatory: false,
      sensitive: false,
      min: 1,
      max: 12,
      whole: true,
    })
    expect(field('occasion')?.choices).toEqual([
      { value: 'Birthday', label: 'Birthday' },
      { value: 'Business', label: 'Business' },
    ])
    expect(field('diets')).toMatchObject({
      choices: [],
      source: { kind: 'dictionary', parent: 'diets' },
    })
    expect(field('allergies')).toMatchObject({
      sensitive: true,
      condition: { action: 'hide', match: 'any' },
    })
    expect(field('email')?.autocomplete).toBe('email')
  })

  test('posted answers are checked against it', () => {
    const checked = checkAnswers(fields(), {
      name: ['Ada'],
      email: ['nobody'],
      guests: ['40'],
      occasion: ['Birthday'],
      company: ['Forged Ltd'],
    })
    expect(checked.errors).toEqual([
      { field: 'email', message: 'Your email must be an email address' },
      { field: 'guests', message: 'Guests cannot be more than 12' },
    ])
    expect(checked.applies).not.toContain('company')
    expect(checked.applies).not.toContain('allergies')
  })

  test('a data type shared by several forms gives its choices and limits; the field’s own win', () => {
    const { set, problems } = load({
      'schema/schema.ts': SCHEMA_TS,
      'components/data-types/offices.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const offices = dataType({
  name: 'Offices',
  editor: 'Umbraco.DropDown.Flexible',
  config: { multiple: true, items: ['Auckland', 'Wellington'] },
})
`,
      'components/data-types/score.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const score = dataType({
  name: 'Score',
  editor: 'Umbraco.Decimal',
  config: { min: 1, max: 10, step: 0.5 },
})
`,
      'components/content-types/visit.type.ts': `import { formType, uploadArticle } from '@crombolo/crombolo/schema'
import { offices } from '../data-types/offices.type.ts'
import { score } from '../data-types/score.type.ts'

export const visit = formType({
  name: 'Visit',
  properties: {
    office: { type: offices, name: 'Office' },
    score: { type: score, name: 'Score', max: 5 },
    cv: { type: uploadArticle, name: 'CV' },
  },
})
`,
    })
    expect([...problems, ...validateSchemaSet(set)]).toEqual([])
    const [office, score, cv] = askedFields(set, set.contentTypes[0] as SchemaContentType)
    expect(office).toMatchObject({ kind: 'strings', multiple: true })
    expect(office?.choices?.map((choice) => choice.value)).toEqual(['Auckland', 'Wellington'])
    expect(score).toMatchObject({ min: 1, max: 5, step: 0.5 })
    expect(cv?.accept).toEqual(['.pdf', '.docx', '.doc'])
  })
})

describe('what is refused', () => {
  test('an editor a visitor cannot fill in', () => {
    for (const editor of ['richtext', 'mediaPicker'])
      expect(wrongWith(`body: { type: ${editor}, name: 'Body' }`)).toEqual([
        expect.stringContaining(`property "body".type: a visitor cannot fill in "${editor}"`),
      ])
  })

  test('a condition naming a property the type lacks, or one after it', () => {
    const two = (condition: string) =>
      wrongWith(
        `a: { type: textstring, name: 'A', ${condition} }, b: { type: textstring, name: 'B' }`,
      )
    expect(two("showWhen: { field: 'c', equals: 'x' }")).toEqual([
      'property "a".showWhen: the type has no property "c"',
    ])
    expect(two("hideWhen: { field: 'b', equals: 'x' }")).toEqual([
      'property "a".hideWhen: "b" does not come before this one, so it has no answer yet',
    ])
  })

  test('a condition that compares no way, two ways, or with what cannot be', () => {
    const on = (rule: string, kind = "textstring, name: 'A'") =>
      wrongWith(`a: { type: ${kind} }, b: { type: textstring, name: 'B', showWhen: ${rule} }`)
    expect(on("{ field: 'a' }")[0]).toContain('a rule compares one way')
    expect(on("{ field: 'a', equals: 'x', contains: 'y' }")[0]).toContain('not equals and contains')
    expect(on("{ field: 'a', is: 'x' }")[0]).toContain('unknown key')
    expect(on("{ field: 'a', isEmpty: false }")).toEqual([
      'property "b".showWhen: `isEmpty` takes `true` and nothing else',
    ])
    expect(on("{ field: 'a', equals: 'z' }", "dropdown, name: 'A', choices: ['x']")).toEqual([
      'property "b".showWhen: "z" is not one of the choices of "a"',
    ])
    expect(on("{ field: 'a', equals: 'yes' }", "trueFalse, name: 'A'")[0]).toContain(
      '"a" is true or false',
    )
    expect(on('{ all: [] }')).toEqual(['property "b".showWhen: needs at least one rule'])
    expect(
      wrongWith(
        "a: { type: textstring, name: 'A' }, b: { type: textstring, name: 'B', showWhen: { field: 'a', equals: 'x' }, hideWhen: { field: 'a', equals: 'y' } }",
      ),
    ).toEqual(['property "b".hideWhen: a field takes `showWhen` or `hideWhen`, not both'])
  })

  test('choices missing where the input needs them, given twice, or where it has none', () => {
    for (const [editor, words] of [
      ['dropdown', 'a dropdown'],
      ['radiobox', 'a radio button list'],
      ['checkboxList', 'a checkbox list'],
    ])
      expect(wrongWith(`a: { type: ${editor}, name: 'A' }`)).toEqual([
        `property "a".choices: ${words} needs \`choices\` or a \`source\``,
      ])
    expect(wrongWith("a: { type: dropdown, name: 'A', choices: ['x', 'x'] }")).toEqual([
      'property "a".choices: "x" is there twice',
    ])
    expect(
      wrongWith(
        "a: { type: dropdown, name: 'A', choices: ['x'], source: { kind: 'dictionary', parent: 'p' } }",
      ),
    ).toEqual(['property "a".source: a field takes `choices` or a `source`, not both'])
    expect(
      wrongWith("a: { type: dropdown, name: 'A', source: { kind: 'content', parent: 'x' } }"),
    ).toEqual(['property "a".source: a content source names its parent page by key'])
    expect(wrongWith("a: { type: numeric, name: 'A', choices: ['1'] }")).toEqual([
      'property "a".choices: a number takes no `choices`',
    ])
  })

  test('limits an input does not take, or that cannot be met', () => {
    expect(wrongWith("a: { type: trueFalse, name: 'A', maxlength: 3 }")).toEqual([
      'property "a".maxlength: a true/false field takes no `maxlength`',
    ])
    expect(wrongWith("a: { type: numeric, name: 'A', min: 5, max: 2 }")).toEqual([
      'property "a".min: 5 is greater than max 2',
    ])
    expect(wrongWith("a: { type: datePicker, name: 'A', min: 5 }")).toEqual([
      'property "a".min: expected a date, such as 2026-12-31',
    ])
    expect(wrongWith("a: { type: upload, name: 'A', accept: ['pdf'] }")).toEqual([
      'property "a".accept: "pdf" is not a file extension, such as .pdf',
    ])
    expect(wrongWith("a: { type: textstring, name: 'A', regex: '(' }")[0]).toContain(
      'is not a valid regular expression',
    )
    expect(wrongWith("a: { type: textstring, name: 'A' }", 'maxEntries: 0,')).toEqual([
      'content-type.max-entries: must be a whole number, at least 1',
    ])
  })

  test('tabs, groups and what only a page says', () => {
    const one = "a: { type: textstring, name: 'A' }"
    expect(wrongWith(one, 'tabs: [],')).toEqual([
      "tabs: a form's type has no tabs or groups: the form's markup lays it out",
    ])
    expect(wrongWith(one, 'groups: [],')[0]).toContain('has no tabs or groups')
    expect(wrongWith(one, 'allowAtRoot: true,')).toEqual([
      'allowAtRoot: `allowAtRoot` is for a page type',
    ])
    expect(wrongWith("a: { type: textstring, name: 'A', variesByCulture: true }")).toEqual([
      "properties.a.variesByCulture: `variesByCulture` is not for a form's type",
    ])
  })

  test('two forms’ types of one alias', () => {
    const { problems } = load({
      ...SITE,
      'components/content-types/old/tableBooking.type.ts': BOOKING_TS.replace(
        './contactDetails',
        '../contactDetails',
      ),
    })
    expect(problems.map((p) => p.message)).toEqual([
      expect.stringContaining('"tableBooking" is also the alias in'),
    ])
  })

  test('a form’s settings on any other kind of type, naming the property', () => {
    for (const [helper, dir] of [
      ['pageType', 'components/content-types'],
      ['blockType', 'components/content-types'],
      ['composition', 'components/content-types'],
      ['mediaType', 'components/media-types'],
      ['memberType', 'schema/member-types'],
    ] as const) {
      const problems = (setting: string, more = '') =>
        load({
          'schema/schema.ts': SCHEMA_TS,
          [`${dir}/thing.type.ts`]: `import { dropdown, ${helper} } from '@crombolo/crombolo/schema'

export const thing = ${helper}({
  name: 'Thing',
  ${more}
  properties: { size: { type: dropdown, name: 'Size', ${setting} } },
})
`,
        }).problems.map((p) => `${p.path}: ${p.message}`)
      for (const setting of [
        "showWhen: { field: 'a', equals: 'b' }",
        "hideWhen: { field: 'a', equals: 'b' }",
        "autocomplete: 'name'",
        "choices: ['S']",
        "source: { kind: 'dictionary', parent: 'sizes' }",
        'min: 1',
        'max: 1',
        'step: 1',
        'maxlength: 1',
        "accept: ['.pdf']",
        'maxSizeKb: 1',
        'multiple: true',
      ]) {
        const name = setting.split(':')[0]
        expect(problems(setting), `${helper} ${name}`).toEqual([
          `properties.size.${name}: \`${name}\` is for a form's type, made with \`formType\``,
        ])
      }
      for (const setting of ['minimumSubmitSeconds', 'maxEntries', 'requiresApproval'])
        expect(problems('', `${setting}: 3,`), `${helper} ${setting}`).toEqual([
          `${setting}: \`${setting}\` is for a form's type, made with \`formType\``,
        ])
    }
  })

  test('`sensitive` anywhere but a form’s type and a member type', () => {
    const thing = (helper: string, dir: string) => {
      const loaded = load({
        'schema/schema.ts': SCHEMA_TS,
        [`${dir}/thing.type.ts`]: `import { ${helper}, textstring } from '@crombolo/crombolo/schema'

export const thing = ${helper}({
  name: 'Thing',
  properties: { size: { type: textstring, name: 'Size', sensitive: true } },
})
`,
      })
      return [...loaded.problems, ...validateSchemaSet(loaded.set)].map((p) => p.message)
    }
    expect(thing('formType', 'components/content-types')).toEqual([])
    expect(thing('memberType', 'schema/member-types')).toEqual([])
    expect(thing('pageType', 'components/content-types')).toEqual([
      "sensitive belongs to member types and forms' types",
    ])
  })

  test('a form’s type composed, allowed as a child, offered as a block, or composed of a page', () => {
    const problems = (more: string, helper = 'pageType') =>
      load({
        ...SITE,
        'components/content-types/other.type.ts': `import { ${helper} } from '@crombolo/crombolo/schema'
import { tableBooking } from './tableBooking.type.ts'

export const other = ${helper}({ name: 'Other', ${more} })
`,
      }).problems.map((p) => p.message)
    expect(problems('compositions: [tableBooking]')[0]).toContain("is a form's type")
    expect(problems('get allowChildren() { return [tableBooking] }')[0]).toContain(
      "is a form's type",
    )
    const composed = load({
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/news.type.ts':
        "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const news = pageType({ name: 'News' })\n",
      'components/content-types/asked.type.ts':
        "import { formType } from '@crombolo/crombolo/schema'\nimport { news } from './news.type.ts'\n\nexport const asked = formType({ name: 'Asked', compositions: [news] })\n",
    })
    expect(composed.problems.map((p) => p.message)).toEqual([
      '`news` is a page type, and this takes compositions',
    ])
  })
})

describe('changed', () => {
  test('a field renamed is followed by the conditions that name it', () => {
    const { set } = load(SITE)
    const renamed = renameProperty(set, 'document', 'tableBooking', 'occasion', 'reason')
    if (!renamed.ok) throw new Error(renamed.reason)
    expect(renamed.references).toEqual([])
    const company = booking(renamed.set).properties.find((p) => p.alias === 'company')
    expect(company?.formField?.showWhen).toEqual({ field: 'reason', equals: 'Business' })
    expect(validateSchemaSet(renamed.set)).toEqual([])
    // Another type's property, which only --everywhere renames there.
    const phone = renameProperty(set, 'document', 'contactDetails', 'phone', 'mobile')
    if (!phone.ok) throw new Error(phone.reason)
    expect(phone.references).toEqual([
      { in: 'form\'s type "tableBooking"', how: 'condition on "allergies"' },
    ])
    expect(validateSchemaSet(phone.set)).toEqual([])
  })

  test('a field is moved among the others, as there are no tabs', () => {
    const type = newFormType({ alias: 'enquiry' })
    const moved = moveProperty(type, 'email', { before: 'name' })
    expect(moved.ok && moved.type.properties.map((p) => p.alias)).toEqual(['email', 'name'])
    expect(moveProperty(type, 'email', { tab: 'Content' })).toMatchObject({ ok: false })
    expect(moveProperty(type, 'email', { after: 'phone' })).toMatchObject({ ok: false })
  })

  test('a change says which field is asked differently', () => {
    const items = describeFileChange(
      BOOKING,
      BOOKING_TS,
      BOOKING_TS.replace('max: 12', 'max: 14').replace('maxEntries: 500', 'maxEntries: 5'),
    )
    expect(items.map((item) => `${item.kind} ${item.says}`)).toEqual([
      'type-described The type "Table booking" is described differently.',
      'form-field-changed "Guests" is asked differently.',
    ])
  })
})

async function site(files: Record<string, string> = SITE) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-types-'))
  made.push(root)
  writeFiles(root, files)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  return { h, db: h.server.db, root, send, read }
}

const TYPES = `${BACKOFFICE}/crombolo/api/types`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

describe('on a site', () => {
  test('the database holds all it says, and gives it back', async () => {
    const { db, root } = await site()
    const loaded = loadSchemaDirectory(join(root, 'schema'))
    const exported = booking(await exportSchemaSet(db, '1.0.0'))
    const plain = (type: SchemaContentType) => ({
      formType: type.formType,
      properties: type.properties.map(({ alias, sensitive, formField }) => ({
        alias,
        ...(sensitive ? { sensitive } : {}),
        ...(formField ? { formField } : {}),
      })),
    })
    expect(plain(exported)).toEqual(plain(booking(loaded.set)))
    const page = await new ContentTypeRepository(db).byAlias('contactDetails')
    expect(page?.formType).toBeUndefined()
  })

  test('is listed with the content types as a form, and becomes no other kind', async () => {
    const { h, db, send } = await site()
    const { kinds } = await h.json<{ kinds: Record<string, { items: { alias: string }[] }> }>(TYPES)
    expect(kinds.formTypes?.items.map((item) => item.alias)).toEqual(['tableBooking'])
    expect(kinds.pages?.items.map((item) => item.alias)).not.toContain('tableBooking')
    const key = (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key
    const files = (await (await send('GET', `${TYPES}/${key}/files`)).json()) as {
      kind: string
      template?: unknown
    }
    expect(files.kind).toBe('formTypes')
    expect(files.template).toBeUndefined()
    const offered = (await (await send('GET', `${TYPES}/${key}/kind`)).json()) as {
      choices: unknown[]
    }
    expect(offered.choices).toEqual([])
    expect((await send('POST', `${TYPES}/${key}/kind`, { to: 'pages' })).status).toBe(409)
  })

  test('saved in the type designer it keeps what the designer does not show', async () => {
    const { db, send, read } = await site()
    const key = (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key
    const type = (await (await send('GET', `${V1}/document-type/${key}`)).json()) as {
      properties: { alias: string }[]
    }
    const saved = await send('PUT', `${V1}/document-type/${key}`, {
      ...type,
      name: 'Book a table',
      properties: type.properties.map((p) => (p.alias === 'guests' ? { ...p, name: 'People' } : p)),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(read(BOOKING)).toBe(
      BOOKING_TS.replace("name: 'Table booking'", "name: 'Book a table'").replace(
        "name: 'Guests'",
        "name: 'People'",
      ),
    )
  })

  test('a workspace has its own copy, and a merge carries it to Main', async () => {
    const { db, send, read } = await site()
    const opened = (await (await send('POST', WORKSPACES, { name: 'Summer' })).json()) as {
      key: string
    }
    const key = (await new ContentTypeRepository(db).byAlias('tableBooking'))?.key
    const path = `${V1}/document-type/${key}`
    const type = (await (await send('GET', path, undefined, opened.key)).json()) as object
    const saved = await send('PUT', path, { ...type, name: 'Summer booking' }, opened.key)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(read(BOOKING)).toBe(BOOKING_TS)
    const merged = await send('POST', `${WORKSPACES}/${opened.key}/publish`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(read(BOOKING)).toBe(BOOKING_TS.replace("'Table booking'", "'Summer booking'"))
    const type2 = booking(await exportSchemaSet(db, '1.0.0'))
    expect(type2.formType).toEqual({
      minimumSubmitSeconds: 3,
      maxEntries: 500,
      requiresApproval: true,
    })
    expect(type2.properties.find((p) => p.alias === 'company')?.formField).toBeDefined()
  })

  test('is not among the pages the Delivery API’s types name', () => {
    const { set } = load(SITE)
    expect(generateDeliveryTypes(set)).not.toContain('tableBooking')
  })
})

test('a dictionary item its words name, and the site lacks, is found by the check of content', async () => {
  const { db, root } = await site({
    ...SITE,
    [BOOKING]: BOOKING_TS.replace("name: 'Guests'", "name: '{#booking.guests}'").replace(
      "description: 'Children too'",
      "description: '{#booking.children}'",
    ),
    'content/dictionary.ts': `import { dictionary } from '@crombolo/crombolo/content'

export default dictionary({ 'booking.guests': { 'en-US': 'Guests' } })
`,
  })
  const { findings } = await compileSeed(
    db,
    loadConfig(
      { siteDir: root, schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
      root,
    ),
  )
  expect(findings.map((f) => `${f.file} ${f.message}`)).toEqual([
    `${BOOKING} the form's type "tableBooking" names {#booking.children}, which is not in content/dictionary.ts`,
  ])
})

test('migration 158 ships in 0.109.0, adds its columns, and is undone and applied again', async () => {
  expect(formTypesMigration).toMatchObject({
    name: 'AddFormTypes',
    kind: 'expand',
    release: '0.109.0',
  })
  const db = await migratedDb()
  try {
    await undoFormTypes(db)
    await expect(db.query('SELECT form_type FROM content_type')).rejects.toThrow()
    await db.exec('UPDATE key_value SET value = ? WHERE value IN (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      formTypesMigration.from,
      workspaceHoldsMigration.to,
      scheduledClashesMigration.to,
      rejectionThreadsMigration.to,
      personPicturesMigration.to,
      userHandlesMigration.to,
      compositionOrderMigration.to,
      valuesAsTheyAreMigration.to,
      workspaceUntilMigration.to,
      publishRequestsMigration.to,
    ])
    await migrate(db, cromboloPlan, { by: 'test' })
    const held = await db.query('SELECT form_type FROM content_type WHERE form_type IS NOT NULL')
    expect(held).toEqual([])
  } finally {
    await db.close()
  }
})

describe('the built-in email data type', () => {
  test('is on every site, and an answer to it is checked as an address', async () => {
    const { db } = await site()
    expect((await new DataTypeRepository(db).byAlias('email'))?.editorAlias).toBe(
      'Umbraco.EmailAddress',
    )
    const set = await exportSchemaSet(db, '1.0.0')
    const [field] = askedFields(set, booking(set)).filter((f) => f.alias === 'email')
    const answered = (value: string) =>
      checkAnswers(field ? [field] : [], { email: [value] }).errors.map((e) => e.message)
    expect(answered('ada')).toEqual(['Your email must be an email address'])
    expect(answered('ada@example.com')).toEqual([])
  })

  const OWN = (key: string) => `import { dataType } from '@crombolo/crombolo/schema'

export const email = dataType({
  ${key}name: 'Our email',
  editor: 'Umbraco.TextBox',
})
`

  test('leaves a site its own data type of that alias, by either key', async () => {
    for (const key of ['', "key: '3b1f6c1e-2d47-4a58-9c0b-7e6a5d4f3c21',\n  "]) {
      const { db, read, root } = await site({
        'schema/schema.ts': SCHEMA_TS,
        'components/data-types/email.type.ts': OWN(key),
      })
      expect(await ensureBuiltInDataTypes(db)).toEqual([])
      const all = (await new DataTypeRepository(db).all()).filter((d) => d.alias === 'email')
      expect(all.map((d) => [d.name, d.key])).toEqual([
        ['Our email', key ? '3b1f6c1e-2d47-4a58-9c0b-7e6a5d4f3c21' : EMAIL_DATA_TYPE_KEY],
      ])
      expect(read('components/data-types/email.type.ts')).toBe(OWN(key))
      const again = await syncSchema(
        db,
        loadSchemaDirectory(join(root, 'schema')),
        { nodeId: 'test', version: VERSION, revision: '' },
        { mode: 'development' },
      )
      expect(again.assignedKeys).toEqual([])
    }
  })
})

interface Shown {
  items: unknown[]
  properties: unknown[]
}

describe('from the command line', () => {
  const file = (at: LocalSite, path: string) => readFileSync(join(at.dir, path), 'utf8')
  const run = (at: LocalSite, ...args: string[]) => {
    const { code, out, err } = cliLive(at, [...args, '-o', 'json'])
    return { code, err, json: JSON.parse(out || err) as Shown }
  }

  test('`types new --kind form` writes one, and `list`, `show` and `check` know it', () => {
    const at = localSite('form-types-cli')
    made.push(at.dir)
    const written = cliLive(at, ['types', 'new', 'tableBooking', '--kind', 'form'])
    expect(written.code, written.err + written.out).toBe(0)
    expect(written.out).toContain('the form\'s type "Table Booking"')
    const path = 'components/content-types/tableBooking.type.ts'
    expect(
      file(at, path),
    ).toBe(`import { email, formType, textstring } from '@crombolo/crombolo/schema'

export const tableBooking = formType({
  name: 'Table Booking',
  icon: 'icon-notepad',
  properties: {
    name: { type: textstring, name: 'Name', mandatory: true, autocomplete: 'name' },
    email: { type: email, name: 'Email', mandatory: true, autocomplete: 'email' },
  },
})
`)
    // No template: a form's markup is the form's.
    expect(existsSync(join(at.dir, 'components/content-types/tableBooking.tsx'))).toBe(false)

    const added = cliLive(at, [
      'types',
      'property',
      'add',
      'tableBooking',
      'guests',
      '--type',
      'numeric',
    ])
    expect(added.code, added.err + added.out).toBe(0)
    writeFileSync(
      join(at.dir, path),
      file(at, path)
        .replace("name: 'Table Booking',", "name: 'Table Booking',\n  maxEntries: 50,")
        .replace(
          "name: 'Guests'",
          "name: 'Guests', max: 12, showWhen: { field: 'name', isNotEmpty: true }",
        ),
    )
    const checked = cliLive(at, ['types', 'check', '--static'])
    expect(checked.code, checked.out + checked.err).toBe(0)

    const list = run(at, 'types', 'list', '--kind', 'form')
    expect(list.json.items).toEqual([
      expect.objectContaining({ alias: 'tableBooking', kind: 'form', properties: 3, items: null }),
    ])
    expect(cliLive(at, ['types', 'list', '--kind', 'form']).out).toContain("Forms' types")

    const shown = run(at, 'types', 'show', 'tableBooking').json
    expect(shown).toMatchObject({ kind: 'form', form: { maxEntries: 50 } })
    expect(shown.properties.at(-1)).toMatchObject({
      alias: 'guests',
      field: { max: 12, showWhen: { field: 'name', isNotEmpty: true } },
    })
    const text = cliLive(at, ['types', 'show', 'tableBooking']).out
    expect(text).toContain('at most 50 entries')
    expect(text).toContain('max 12, shown when name isNotEmpty')

    // What a visitor cannot fill in is refused, and nothing is written.
    const before = file(at, path)
    const refused = cliLive(at, [
      'types',
      'property',
      'add',
      'tableBooking',
      'body',
      '--type',
      'richtext',
    ])
    expect(refused.code).not.toBe(0)
    expect(refused.err + refused.out).toContain('a visitor cannot fill in "richtext"')
    expect(file(at, path)).toBe(before)
    writeFileSync(join(at.dir, path), before.replace("field: 'name'", "field: 'gone'"))
    const broken = run(at, 'types', 'check', '--static')
    expect(broken.code).toBe(20)
    expect(JSON.stringify(broken.json)).toContain('the type has no property \\"gone\\"')
  })

  test('`types new` refuses what is not a form’s, and an alias taken', () => {
    const at = localSite('form-types-refused')
    made.push(at.dir)
    const root = run(at, 'types', 'new', 'form', 'enquiry', '--at-root', '--no-apply')
    expect(root.code).not.toBe(0)
    const tab = cliLive(at, ['types', 'new', 'enquiry', '--kind=form', '--tab', 'Content'])
    expect(tab.err + tab.out).toContain("--tab is not for a form's type")
    expect(cliLive(at, ['types', 'new', 'enquiry', '--kind=form']).code).toBe(0)
    const again = cliLive(at, ['types', 'new', 'form', 'enquiry'])
    expect(again.err + again.out).toContain('already a type with the alias "enquiry"')
    expect(cliLive(at, ['types', 'new', 'enquiry', '--kind', 'nonsense']).code).not.toBe(0)
  })
})
