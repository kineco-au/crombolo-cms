/**
 * Story 751: a converted form is the form it was. Each kind of field, each condition, a form in
 * steps, one with a component of its own and one in two languages is drawn and posted as it was
 * written before 0.109.0 and as it is converted, and what is drawn, kept and refused compared.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  type Answers,
  closeSites,
  convert,
  folder,
  type Served,
  serve,
} from './support/converted-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const SCHEMA = '@crombolo/crombolo/schema'
const file = (name: string, size = 4) =>
  new File(['x'.repeat(size)], name, { type: 'application/octet-stream' })

interface Case {
  /** Its field, as a form's file writes it, but for its alias. */
  field: string
  /** What is posted for it, right and wrong. */
  answers: Array<string | File | Array<string | File> | undefined>
}

const REQUIRED = "mandatory: true, mandatoryMessage: 'We need it'"
const CASES: Record<string, Case> = {
  shortAnswer: {
    field: `type: 'shortAnswer', caption: 'Short', helpText: 'A few words', ${REQUIRED}, pattern: '^[a-z ]+$', patternMessage: 'Small letters', maxlength: 6, autocomplete: 'name'`,
    answers: [undefined, ' ', 'ada', ' ada ', 'ADA', 'abcdefgh'],
  },
  shortPlain: { field: "type: 'shortAnswer', caption: 'Plain'", answers: [undefined, 'Any <b>'] },
  shortDrawn: {
    field:
      "type: 'shortAnswer', caption: 'Drawn', placeholder: 'Say \"it\"', defaultValue: 'Now', cssClass: 'wide', sensitive: true",
    answers: [undefined, 'Then'],
  },
  longAnswer: {
    field: `type: 'longAnswer', caption: 'Long', rows: 7, placeholder: 'At length', maxlength: 9, ${REQUIRED}`,
    answers: [undefined, 'one\ntwo', 'far too long'],
  },
  email: {
    field: "type: 'email', caption: 'E-mail', pattern: '.nz$'",
    answers: [undefined, 'ada', 'ada@example.nz', 'ada@example.com'],
  },
  number: {
    field: "type: 'number', caption: 'Guests', min: 1, max: 12, step: 2",
    answers: [undefined, '4', '4.5', '0', '13', 'four', '04'],
  },
  date: {
    field: "type: 'date', caption: 'Day', mandatory: true",
    answers: [undefined, '2026-12-31', '2026-13-45', 'soon'],
  },
  checkbox: {
    field: `type: 'checkbox', caption: 'News', ${REQUIRED}`,
    answers: [undefined, 'true', 'on', 'no'],
  },
  ticked: {
    field: "type: 'checkbox', caption: 'On', defaultValue: 'true'",
    answers: [undefined, 'true'],
  },
  dropdown: {
    field: `type: 'dropdown', caption: 'Topic', values: ['Sales', 'Support'], ${REQUIRED}`,
    answers: [undefined, '', 'Sales', 'Wine'],
  },
  chosen: {
    field:
      "type: 'dropdown', caption: 'Chosen', values: ['Sales', 'Support'], defaultValue: 'Support'",
    answers: [undefined, 'Sales'],
  },
  singleChoice: {
    field: "type: 'singleChoice', caption: 'Size', values: ['S', 'L'], defaultValue: 'L'",
    answers: [undefined, 'S', 'XL'],
  },
  multipleChoice: {
    field: `type: 'multipleChoice', caption: 'Days', values: ['Mon', 'Tue', 'Wed'], ${REQUIRED}`,
    answers: [undefined, ['Mon'], ['Mon', 'Wed'], ['Mon', 'Sun']],
  },
  fileUpload: {
    field: "type: 'fileUpload', caption: 'CV', accept: ['.txt', '.pdf'], maxSizeKb: 1",
    answers: [
      undefined,
      file('cv.txt'),
      file('cv.jpg'),
      file('cv.aspx'),
      file('cv.pdf', 2000),
      [file('a.txt'), file('b.txt')],
    ],
  },
  files: {
    field: `type: 'fileUpload', caption: 'Files', multiple: true, ${REQUIRED}`,
    answers: [undefined, [file('a.txt'), file('b.txt')]],
  },
  dataConsent: {
    field: "type: 'dataConsent', caption: 'I agree', mandatoryMessage: 'You have to'",
    answers: [undefined, 'true'],
  },
  hidden: {
    field: "type: 'hidden', caption: 'Campaign', defaultValue: 'spring', sensitive: true",
    answers: [undefined, 'autumn'],
  },
}

const formFile = (alias: string, body: string) => `import { form } from '${SCHEMA}'

export const ${alias} = form({
  name: 'The ${alias}',
${body}
})
`
const one = (alias: string, field: string) =>
  formFile(
    alias,
    `  submitLabel: 'Send ${alias}',
  pages: [{ groups: [{ fields: [
    { alias: 'before', type: 'shortAnswer', caption: 'Before' },
    { alias: 'it', ${field} },
  ] }] }],`,
  )

/** Two pages, a group in columns, words, and a condition on each. */
const LAID_OUT = (steps: boolean) => `  stepPages: ${steps},
  nextLabel: 'Go on',
  pages: [
    {
      caption: 'About you',
      groups: [
        {
          caption: 'You',
          columns: 2,
          fields: [
            { alias: 'kind', type: 'dropdown', caption: 'Kind', values: ['Private', 'Business'], mandatory: true },
            { alias: 'agree', type: 'checkbox', caption: 'Agree' },
            { alias: 'words', type: 'titleAndDescription', caption: 'Then', content: 'Say <em>more</em>' },
          ],
        },
        {
          caption: 'Your company',
          condition: { rules: [{ field: 'kind', operator: 'is', value: 'Business' }] },
          fields: [
            { alias: 'company', type: 'shortAnswer', caption: 'Company', mandatory: true },
            {
              alias: 'vat', type: 'shortAnswer', caption: 'VAT', mandatory: true,
              condition: { action: 'hide', rules: [{ field: 'company', operator: 'isEmpty' }] },
            },
          ],
        },
      ],
    },
    {
      caption: 'The rest',
      condition: { match: 'any', rules: [{ field: 'agree', operator: 'is', value: 'true' }, { field: 'company', operator: 'startsWith', value: 'A' }] },
      groups: [{ fields: [{ alias: 'more', type: 'longAnswer', caption: 'More', mandatory: true }, { alias: 'end', type: 'richText', caption: 'End', content: '<p>Bye</p>' }] }],
    },
  ],`

/** Each operator, on a field of its own. */
const RULES: Array<[operator: string, value: string | undefined]> = [
  ['is', 'ab'],
  ['isNot', 'ab'],
  ['contains', 'b'],
  ['doesNotContain', 'b'],
  ['startsWith', 'a'],
  ['endsWith', 'c'],
  ['greaterThan', '5'],
  ['lessThan', '5'],
  ['isEmpty', undefined],
  ['isNotEmpty', undefined],
]
const CONDITIONS = `  pages: [{ groups: [{ fields: [
    { alias: 'subject', type: 'shortAnswer', caption: 'Subject' },
${RULES.flatMap(([operator, value]) =>
  ['show', 'hide'].map(
    (action) =>
      `    { alias: '${operator}${action}', type: 'shortAnswer', caption: 'x', condition: { action: '${action}', rules: [{ field: 'subject', operator: '${operator}'${value === undefined ? '' : `, value: '${value}'`} }] } },`,
  ),
).join('\n')}
  ] }] }],`

const OWN = formFile(
  'own',
  `  submitLabel: 'Off it goes',
  messageOnSubmit: 'It is off.',
  pages: [{ groups: [{ fields: [
    { alias: 'name', type: 'shortAnswer', caption: 'Name', mandatory: true, placeholder: 'Ada' },
    { alias: 'topic', type: 'shortAnswer', caption: 'Topic', helpText: 'In a word' },
    { alias: 'left', type: 'shortAnswer', caption: 'Left out', mandatory: true },
  ] }] }],`,
)
const OWN_COMPONENT = `import type { FormLayoutProps } from '@crombolo/crombolo'
import type { own } from './own.form.ts'

export default function Own({ fields, submit }: FormLayoutProps<typeof own>) {
  return (
    <div class="mine">
      {fields.name}
      <p title={fields.topic.field.helpText}>
        {fields.topic.label}
        <input class="box" id={fields.topic.id} name={fields.topic.name} value={fields.topic.answer} />
      </p>
      {submit}
    </div>
  )
}
`

const ALIASES = [...Object.keys(CASES), 'flat', 'stepped', 'conditions', 'own']
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { formPicker, pageType } from '${SCHEMA}'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
${ALIASES.map((alias) => `    ${alias}: { type: formPicker, name: '${alias}' },`).join('\n')}
  },
})
`,
  'components/content-types/contentPage.tsx': `import { Form } from '@crombolo/crombolo'

const ALIASES = ${JSON.stringify(ALIASES)}

export default function Page({ model, submission }) {
  return <main>{ALIASES.map((alias) => <Form form={model.value(alias)} submission={submission} />)}</main>
}
`,
  ...Object.fromEntries(
    Object.entries(CASES).map(([alias, { field }]) => [
      `components/forms/${alias}.form.ts`,
      one(alias, field),
    ]),
  ),
  'components/forms/flat.form.ts': formFile('flat', LAID_OUT(false)),
  'components/forms/stepped.form.ts': formFile('stepped', LAID_OUT(true)),
  'components/forms/conditions.form.ts': formFile('conditions', CONDITIONS),
  'components/forms/own.form.ts': OWN,
  'components/forms/own.tsx': OWN_COMPONENT,
}

/** The class names story 741 changed, and what only one kind of form carries, made the same. */
function same(html: string): string {
  const field: Record<string, string> = {
    shortAnswer: 'text',
    longAnswer: 'textarea',
    singleChoice: 'radios',
    multipleChoice: 'checkboxes',
    fileUpload: 'upload',
    dataConsent: 'checkbox',
  }
  const operators: Record<string, string> = {
    is: 'equals',
    isNot: 'notEquals',
    doesNotContain: 'notContains',
  }
  return (
    html
      .replace(/<form [^>]*>/, '<form>')
      .replace(/<input[^>]*type="hidden"[^>]*name="_[^>]*>/g, '')
      .replace(/<div class="crombolo-form__honeypot"[\s\S]*?<\/div>/, '')
      .replace(/crombolo-form__field--(\w+)/g, (all, type: string) =>
        field[type] ? `crombolo-form__field--${field[type]}` : all,
      )
      .replace(/&quot;operator&quot;:&quot;(\w+)&quot;/g, (_, one: string) => operators[one] ?? one)
      // A group of choices has no one input for a label to name.
      .replace(
        /<(label|span) class="crombolo-form__label"[^>]*>((?:[^<]|<span class="crombolo-form__required"[^>]*>\*<\/span>)*)<\/\1>/g,
        '<label>$2</label>',
      )
      // The frame of what a form's markup leaves out.
      .replace(/<div class="crombolo-form__left-out">([\s\S]*)<\/div>/, '$1')
      .replace(/ (?:data-page|id|for|aria-labelledby|aria-describedby|data-field)="[^"]*"/g, '')
      .replace(/ data-condition="[^"]*"| data-required="true"/g, '')
      .replace(/ role="(?:radiogroup|group)"/g, '')
  )
}

/** Each element of a form's markup, its attributes in one order. */
const elements = (html: string): string[] =>
  (same(html).match(/<[^>]+>|[^<]+/g) ?? []).flatMap((part) => {
    if (!part.startsWith('<')) return part.trim() ? [part.trim()] : []
    const [, name = '', rest = ''] = /^<(\/?[\w-]+)([\s\S]*?)\/?>$/.exec(part) ?? []
    const attributes = [...rest.matchAll(/([\w-]+)(?:="([^"]*)")?/g)]
      .map(([, key, value]) => (value === undefined ? key : `${key}=${value}`))
      .filter((one) => one !== 'value=')
      .sort()
    return [[name, ...attributes].join(' ')]
  })

interface Ran {
  drawn: Record<string, string>
  outcomes: Record<string, unknown[]>
  thanks: string
  redrawn: string
}

/** Everything asked of one site, in the same order of each. */
async function ask(site: Served): Promise<Ran> {
  await site.publish(
    'Home',
    ALIASES.map((alias) => ({ alias, value: alias })),
  )
  const drawn: Record<string, string> = {}
  for (const alias of ALIASES) drawn[alias] = await site.drawn(alias)
  const outcomes: Record<string, unknown[]> = {}
  for (const [alias, { answers }] of Object.entries(CASES)) {
    outcomes[alias] = []
    for (const it of answers)
      outcomes[alias].push(
        await site.outcome(alias, { before: 'x', ...(it === undefined ? {} : { it }) }),
      )
  }
  const LAID: Answers[] = [
    {},
    { kind: 'Private' },
    { kind: 'Private', company: 'Hidden', more: 'Hidden' },
    { kind: 'Business' },
    { kind: 'Business', company: 'Bee' },
    { kind: 'Business', company: 'Bee', vat: '1' },
    { kind: 'Business', company: 'Ada', vat: '1' },
    { kind: 'Business', company: 'Ada', vat: '1', more: 'Yes' },
    { kind: 'Private', agree: 'true', more: 'Yes' },
  ]
  for (const alias of ['flat', 'stepped']) {
    outcomes[alias] = []
    for (const answers of LAID) outcomes[alias].push(await site.outcome(alias, answers))
  }
  const all = Object.fromEntries(
    RULES.flatMap(([operator]) => [
      [`${operator}show`, 's'],
      [`${operator}hide`, 'h'],
    ]),
  )
  outcomes.conditions = []
  for (const subject of ['', 'ab', 'abc', 'bc', '4', '5', '6'])
    outcomes.conditions.push(await site.outcome('conditions', { subject, ...all }))
  outcomes.own = [
    await site.outcome('own', { name: 'Ada' }),
    await site.outcome('own', { name: 'Ada', topic: 'T', left: 'L' }),
  ]
  // One step alone is checked, and nothing kept.
  await site.clear()
  outcomes.step = []
  for (const answers of [{}, { kind: 'Business' }, { kind: 'Private' }] as Answers[]) {
    const answer = await site.send('stepped', answers, {
      step: { index: 0, fields: ['kind', 'agree', 'company', 'vat'] },
    })
    outcomes.step.push([answer.status, ((await answer.json()) as { errors?: unknown }).errors])
  }
  outcomes.step.push(await site.stored())

  await site.clear()
  // Without JavaScript: refused with what was typed, then thanked.
  const refused = await site.send('own', { name: 'Ada', topic: 'Typed' }, { json: false })
  expect(refused.status).toBe(303)
  const redrawn = await site.drawn('own')
  const sent = await site.send('own', { name: 'A', left: 'L' }, { json: false })
  expect(sent.status).toBe(303)
  const thanks =
    /<div class="crombolo-form crombolo-form--submitted"[^>]*>[\s\S]*?<\/div>/.exec(
      await site.html(),
    )?.[0] ?? ''
  return { drawn, outcomes, thanks, redrawn }
}

describe(`a converted form beside the one it was (story 751, ${dialectUnderTest})`, () => {
  let was: Ran
  let is: Ran
  beforeAll(async () => {
    const before = folder('forms-were', FILES)
    const old = await serve(before, { before: true })
    was = await ask(old)
    await old.h.db.close()
    const after = folder('forms-are', FILES)
    const plan = await convert(after)
    expect(plan.left).toEqual([])
    expect(plan.converts).toHaveLength(ALIASES.length)
    is = await ask(await serve(after))
  }, 180_000)
  afterAll(closeSites)

  for (const alias of ALIASES)
    test(`${alias}: is drawn with the markup it had`, () => {
      const now = elements(is.drawn[alias] as string)
      const then = elements(was.drawn[alias] as string)
      // A field of a page or a group that is hidden is hidden itself now, and asks for no answer.
      const asked = (list: string[]) =>
        list.map((one) =>
          one.replace(/^(div class=crombolo-form__field.*) hidden$/, '$1').replace(' required', ''),
        )
      if (alias === 'flat') return expect(asked(now)).toEqual(asked(then))
      if (alias !== 'stepped') return expect(now).toEqual(then)
      // A page is a step now, whose buttons are its own.
      const steps = (list: string[]) =>
        asked(list).filter(
          (one) => !/fieldset|legend|button|step-actions|__actions|Go on|Back|^\/div/.test(one),
        )
      expect(steps(now)).toEqual(steps(then))
      expect(is.drawn.stepped).toContain('data-steps="true"')
      expect(is.drawn.stepped?.match(/data-form-step/g)).toHaveLength(2)
      for (const words of ['About you', 'The rest', 'Go on'])
        expect(is.drawn.stepped).toContain(words)
    })

  for (const alias of [...Object.keys(CASES), 'flat', 'stepped', 'conditions', 'own'])
    test(`${alias}: keeps the same answers and refuses the same ones`, () => {
      expect(is.outcomes[alias]).toEqual(was.outcomes[alias] as unknown[])
      // Neither is a comparison of nothing.
      expect(was.outcomes[alias]?.length).toBeGreaterThan(1)
    })

  test('a step going forward is checked alone, and keeps nothing', () => {
    expect(is.outcomes.step).toEqual(was.outcomes.step as unknown[])
  })

  test('without JavaScript it comes back with what was typed, then with its thanks', () => {
    expect(is.thanks).toBe(was.thanks)
    expect(is.thanks).toContain('It is off.')
    for (const redrawn of [is.redrawn, was.redrawn]) {
      expect(redrawn).toContain('value="Typed"')
      expect(redrawn).toContain('value="Ada"')
      expect(redrawn).toContain('Left out is required')
    }
  })
})
