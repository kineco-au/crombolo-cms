/**
 * Story 751: a form of before with an extension's field becomes one with the extension's field of
 * that name, drawn, refused and sent as any; one that has none here, or an extension's handler,
 * is left, saying why and what to write, and no secret of its settings.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadSchemaDirectory } from '@crombolo/schema'
import type { ExtensionOffer } from '@crombolo/server'
import {
  type FormsPlan,
  offersForForms,
  planForms,
} from '../packages/cli/src/support/upgrade-forms/plan.ts'
import { siteDeclaring } from './support/bundles.ts'
import {
  FORMS_EXTENSION,
  type FormsSite,
  formsExtension,
  formsGrant,
  formsSite,
  visitor,
} from './support/forms-extension.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const FORM_FILE = 'components/forms/delivery.form.ts'
const TYPE_FILE = 'components/content-types/delivery.type.ts'
const POSTCODE = "{ alias: 'postcode', type: 'postcode', caption: 'Postcode', mandatory: true"
const delivery = (fields: string, handlers = '', says = '') =>
  `import { form } from '@crombolo/crombolo/schema'

export const delivery = form({
  name: 'Delivery',${says}
  pages: [{ groups: [{ fields: [${fields}] }] }],${
    handlers
      ? `\n  get handlers() {
    return [${handlers}]
  },`
      : ''
  }
})
`
const WHOLE = delivery(
  `
    { alias: 'name', type: 'shortAnswer', caption: 'Your name', mandatory: true },
    ${POSTCODE}, helpText: 'Where to send it', cssClass: 'wide', autocomplete: 'postal-code', settings: { country: 'AU' } },
    { alias: 'stars', type: 'stars', caption: 'Stars' },
    { alias: 'agree', type: 'agree', caption: 'Agreed' },
    { alias: 'tags', type: 'tags', caption: 'Tags' },
    { alias: 'why', type: 'shortAnswer', caption: 'Why', mandatory: true, condition: { rules: [{ field: 'stars', operator: 'lessThan', value: '3' }] } },
    { alias: 'more', type: 'shortAnswer', caption: 'More', mandatory: true, condition: { rules: [{ field: 'agree', operator: 'is', value: 'true' }] } },
  `,
  "{ type: 'sendEmail', name: 'Tell them', settings: { to: 'desk@shop.test', subject: 'To {postcode}', body: '{name}: {stars}, {agree}, {tags}' } }",
)
const PAGE = {
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`,
  'components/content-types/contentPage.tsx': `import { Form, type PageProps } from '@crombolo/crombolo'
import { delivery } from '../forms/delivery.form.ts'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ submission }: PageProps<typeof contentPage>) {
  return <main><Form form={delivery} submission={submission} /></main>
}
`,
}

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})
function site(form: string, options: { extension?: boolean; granted?: boolean } = {}): LocalSite {
  const local = localSite(
    'forms-extensions',
    siteDeclaring('forms-extensions', options.extension === false ? {} : formsExtension()),
  )
  made.push(local.dir)
  writeFiles(local.dir, { ...PAGE, [FORM_FILE]: form })
  if (options.granted) grant(local)
  return local
}
const grant = (local: LocalSite) =>
  writeFileSync(
    join(local.dir, 'crombolo.config.ts'),
    `export default { extensions: ${JSON.stringify(formsGrant())} }\n`,
  )
const report = (out: string) => (JSON.parse(out).data ?? JSON.parse(out)).forms

const HELD = {
  workspaces: [],
  runs: [],
  library: [],
  items: new Set<string>(),
  addresses: new Map(),
}
const field = (name: string, id = FORMS_EXTENSION): ExtensionOffer['fields'][number] => ({
  name: `${id}/${name}`,
  label: name,
  stores: 'string',
  settings: [
    { key: 'country', label: 'Country', kind: 'text', required: true },
    { key: 'apiKey', label: 'Key', kind: 'number' },
  ],
})
const offer = (more: Partial<ExtensionOffer> = {}): ExtensionOffer => ({
  id: FORMS_EXTENSION,
  fields: [field('postcode')],
  functions: ['crmHandoff'],
  ...more,
})

describe('from the command line, on a site with the extension', () => {
  let local: LocalSite
  let s: FormsSite
  let b: ReturnType<typeof visitor>
  beforeAll(async () => {
    local = site(WHOLE)
    const waits = cli(local, ['upgrade', 'check', '-o', 'json'])
    expect(waits.code, waits.err).toBe(21)
    const [left] = report(waits.out).left
    expect(left.reason).toContain('"postcode" is a field of the kind "postcode"')
    expect(left.reason).toContain('acme-forms, it is not granted')
    expect(left.write).toContain('crombolo extension grant acme-forms')
    const held = cli(local, ['upgrade', 'check', '--fix'])
    expect(held.code, held.err).toBe(21)
    // The site's other definitions are applied as ever, the form's file being read.
    expect(held.out).toContain('sync     ')
    expect(held.out).not.toMatch(/sync +refused|no wired bundle/)
    expect(readFileSync(join(local.dir, FORM_FILE), 'utf8')).toBe(WHOLE)

    grant(local)
    const fixed = cli(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(fixed.code, fixed.err + fixed.out).toBe(0)
    expect((JSON.parse(fixed.out).data ?? JSON.parse(fixed.out)).blocking).toBe(false)
    expect(report(fixed.out)).toMatchObject({ left: [], converted: ['delivery'] })

    const files = [
      TYPE_FILE,
      'components/forms/delivery.tsx',
      'components/actions/forms/delivery.ts',
      'components/shared/form-field.tsx',
      'components/content-types/contentPage.type.ts',
      'components/content-types/contentPage.tsx',
    ]
    s = await formsSite(
      Object.fromEntries(files.map((file) => [file, readFileSync(join(local.dir, file), 'utf8')])),
    )
    b = visitor(s)
  })
  afterAll(async () => {
    await s?.close()
  })

  test('its type names each field the extension offers, with its settings and what it holds', () => {
    const text = readFileSync(join(local.dir, TYPE_FILE), 'utf8')
    expect(text).toContain("extensionField<string>('acme-forms/postcode', { country: 'AU' })")
    expect(text).toContain("extensionField<number>('acme-forms/stars')")
    expect(text).toContain("extensionField<boolean>('acme-forms/agree')")
    expect(text).toContain("extensionField<string[]>('acme-forms/tags')")
    expect(text).toContain("showWhen: { field: 'stars', lessThan: 3 }")
    expect(text).toContain("showWhen: { field: 'agree', equals: true }")
    const again = cli(local, ['types', 'check', '--static'])
    expect(again.code, again.out + again.err).toBe(0)
  })

  test('the compiler takes all that is written', () => {
    writeFileSync(
      join(local.dir, 'tsconfig.json'),
      JSON.stringify({ extends: '../../tsconfig.json', include: ['components'] }),
    )
    const tsc = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc')
    const run = Bun.spawnSync(['bun', tsc, '--noEmit', '-p', local.dir])
    const said = run.stdout.toString().split('\n')
    expect(
      said.filter((line) => /^\S*components\//.test(line) && !/packages\//.test(line)),
    ).toEqual([])
  })

  test('is drawn by the extension, in the frame and with the class it had', async () => {
    const drawn = (await b.form('delivery')) as string
    expect(drawn).toMatch(
      /<div class="crombolo-form__field crombolo-form__field--extension wide" data-field="postcode"/,
    )
    expect(drawn).toContain('data-country="AU"')
    expect(drawn).toMatch(/<input[^>]*name="postcode"[^>]*autocomplete="postal-code"/)
    expect(drawn).toContain('Where to send it')
    expect(drawn).toContain('type="range"')
  })

  test('refuses what the extension does, and by the same conditions', async () => {
    const wrong = async (answers: Record<string, string | string[]>) => {
      const response = await b.send('delivery', answers)
      expect(response.status, await response.clone().text()).toBe(422)
      return ((await response.json()) as { errors: Array<{ field: string }> }).errors
    }
    expect(
      await wrong({ name: 'Ada', postcode: 'AB1', stars: '4', agree: 'true', more: 'Yes' }),
    ).toEqual([{ field: 'postcode', message: 'That is not a postcode of AU' }] as never)
    const hidden = await wrong({ name: 'Ada', postcode: '2000', stars: '2', agree: 'true' })
    expect(hidden.map((one) => one.field)).toEqual(['why', 'more'])
    expect(await s.entries()).toEqual([])
  })

  test('is sent, kept, and e-mailed with each answer', async () => {
    const answers = { name: 'Ada', postcode: '2000', stars: '4', agree: 'true', more: 'Yes' }
    const sent = await b.send('delivery', { ...answers, tags: ['red', 'blue'] })
    expect(sent.status, await sent.clone().text()).toBe(200)
    const [entry] = await s.entries()
    const kept = Object.fromEntries(
      entry?.values.map(({ fieldAlias, values }) => [fieldAlias, values]) ?? [],
    )
    expect(kept).toMatchObject({ postcode: ['2000'], stars: ['4'], tags: ['red', 'blue'] })
    await s.sent()
    expect(s.inbox).toHaveLength(1)
    expect(s.inbox[0]?.subject).toBe('To 2000')
    expect(s.inbox[0]?.text).toContain('Ada: 4, true, red, blue')
  })
})

describe('what is offered', () => {
  test('is asked of the extensions only where a form names a type that is not built in', async () => {
    const plain = site(delivery("{ alias: 'name', type: 'shortAnswer', caption: 'Name' }"), {
      granted: true,
    })
    // Not granted, it would still be named had it been asked.
    expect(await offersForForms(plain.config)).toEqual([])
    const asked = await offersForForms(site(WHOLE).config)
    expect(asked).toEqual([
      { id: FORMS_EXTENSION, fields: [], functions: [], unknown: 'it is not granted' },
    ])
  })

  test('and the site goes on refusing such a form’s file, but for the conversion', () => {
    const { config } = site(WHOLE)
    const { problems } = loadSchemaDirectory(config.schemaDir)
    expect(problems.map(({ message }) => message).join('\n')).toContain(
      '"postcode" is not built in',
    )
  })
})

describe('a form is left where', () => {
  let local: LocalSite
  beforeAll(() => {
    local = site(WHOLE, { extension: false })
  })
  const planned = (form: string, offers: ExtensionOffer[]): FormsPlan => {
    writeFileSync(join(local.dir, FORM_FILE), form)
    return planForms(local.config, HELD, offers)
  }
  const left = (form: string, offers: ExtensionOffer[]) => {
    const plan = planned(form, offers)
    expect(plan.converts).toEqual([])
    expect([...plan.writes.keys()]).toEqual([])
    expect(plan.left).toHaveLength(1)
    return plan.left[0] as FormsPlan['left'][number]
  }
  const NAME = "{ alias: 'name', type: 'shortAnswer', caption: 'Name' }"
  const AU = delivery(`${POSTCODE}, settings: { country: 'AU' } }`)

  test('no extension offers its field', () => {
    const { reason, write } = left(AU, [offer({ fields: [field('other')] })])
    expect(reason).toContain('no extension here offers it')
    expect(write).toContain('install a release of its extension')
    // Read, so what is said is not that it cannot be.
    expect(reason).not.toContain('cannot be read')
  })

  test('two do', () => {
    const { reason, write } = left(AU, [
      offer(),
      offer({ id: 'post', fields: [field('postcode', 'post')] }),
    ])
    expect(reason).toContain('acme-forms and post each offer one')
    expect(write).toContain("extensionField('acme-forms/postcode')")
    expect(write).toContain("extensionField('post/postcode')")
  })

  test('its field has a setting the one offered does not take, or lacks one it needs', () => {
    const { reason, write } = left(
      delivery(`${POSTCODE}, settings: { country: 'AU', colour: 'red' } }`),
      [offer()],
    )
    expect(reason).toContain('has the setting "colour", which it does not take')
    expect(write).toContain('crombolo extension show acme-forms')
    expect(left(delivery(`${POSTCODE} }`), [offer()]).reason).toContain(
      'needs the setting "country"',
    )
  })

  test('a setting that may be a secret is wrong, whose value is not said', () => {
    const { reason, write } = left(
      delivery(`${POSTCODE}, settings: { country: 'AU', apiKey: 'hush' } }`),
      [offer()],
    )
    expect(reason).toContain('has the setting "apiKey" as a value not shown, which is not a number')
    expect(reason + write).not.toContain('hush')
  })

  test('its field says what only a built-in one does', () => {
    const { reason } = left(
      delivery(`${POSTCODE}, placeholder: '2000', settings: { country: 'AU' } }`),
      [offer()],
    )
    expect(reason).toContain('has `placeholder`')
  })

  test('the extension cannot be asked, with what to do for each reason', () => {
    const none = { fields: [], functions: [] }
    const off = left(AU, [offer({ ...none, unknown: 'it is not granted' })])
    expect(off.reason).toContain('cannot be asked: acme-forms, it is not granted')
    expect(off.write).toContain('crombolo extension grant acme-forms')
    expect(off.write).toContain('crombolo extension enable acme-forms')
    const broken = left(AU, [offer({ ...none, unknown: 'It broke' })])
    expect(broken.reason).toContain('acme-forms, It broke')
    expect(broken.write).toContain('crombolo extension show acme-forms')
    // One that does offer it settles it, whatever another says.
    const other = offer({ ...none, id: 'other', unknown: 'It broke' })
    expect(planned(AU, [other, offer()]).left).toEqual([])
  })

  const handler = (settings: string, more = '') =>
    `{ type: 'crmHandoff', name: 'Hand off'${more}, settings: { ${settings} } }`

  test('it has an extension’s handler, with the call to write where a function has its name', () => {
    const { reason, write } = left(
      delivery(NAME, handler("endpoint: 'https://crm.test/leads', list: ['a', 'b'], tries: 3")),
      [offer()],
    )
    expect(reason).toContain('its handler "Hand off" is of the kind "crmHandoff"')
    expect(reason).toContain('acme-forms offers a function of that name now')
    expect(write).toContain(
      "`await site().extension('acme-forms').crmHandoff({ entry, endpoint: 'https://crm.test/leads', list: ['a', 'b'], tries: 3 })` in the form's action",
    )
    expect(write).not.toContain('secret')
  })

  test('one that ran on approval is called there, and given the sensitive answers it had', () => {
    const { write } = left(
      delivery(
        "{ alias: 'health', type: 'longAnswer', caption: 'Health', sensitive: true }",
        handler("list: 'a'", ", on: 'approve'"),
        '\n  requiresApproval: true,',
      ),
      [offer()],
    )
    expect(write).toContain("crmHandoff({ entry, list: 'a' }, { includeSensitive: true })")
    expect(write).toContain('`onApproved`')
  })

  test('no function has the handler’s name, or its extension cannot be asked', () => {
    const { reason, write } = left(delivery(NAME, handler("list: 'a'")), [offer({ functions: [] })])
    expect(reason).toContain('no extension here offers a function of that name')
    expect(write).toContain('a call of a function its extension offers')
    expect(
      left(delivery(NAME, handler("list: 'a'")), [
        offer({ functions: [], unknown: 'it is not granted' }),
      ]).write,
    ).toContain('crombolo extension grant acme-forms')
  })

  test('no value of a setting that may be a secret is said, by its name or by what it is', () => {
    const settings = {
      apiKey: "'hush'",
      password: "'opensesame'",
      sealed: '{ secret: true }',
      to: "'https://ada:letmein@crm.test/x'",
      hook: "'https://crm.test/x?sig=quiet'",
      plain: "'sk_live_4f9a8b7c6d5e'",
      list: "['ab12cd34ef56ab78']",
    }
    const { reason, write } = left(
      delivery(
        NAME,
        handler(
          Object.entries(settings)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', '),
        ),
      ),
      [offer()],
    )
    for (const secret of ['hush', 'opensesame', 'letmein', 'quiet', 'sk_live', 'ab12cd'])
      expect(reason + write).not.toContain(secret)
    expect(write).toContain('apiKey: process.env.API_KEY')
    expect(write).toContain('`apiKey` and `password`')
    expect(write).toContain('may be a secret and is not shown')
  })

  test('it has both, and every reason is given', () => {
    const { reason } = left(delivery(`${POSTCODE} }, ${NAME}`, handler("list: 'a'")), [
      offer({ fields: [] }),
    ])
    expect(reason).toContain('no extension here offers it')
    expect(reason).toContain('its handler "Hand off"')
  })
})

test('the class a field of an extension had is named with what it is now, before and after', () => {
  const local = site(WHOLE, { extension: false })
  writeFiles(local.dir, { 'css/site.css': '.crombolo-form__field--postcode { color: red }\n' })
  const named = {
    file: 'css/site.css',
    line: 1,
    was: 'crombolo-form__field--postcode',
    becomes: 'crombolo-form__field--extension',
  }
  expect(planForms(local.config, HELD).classes).toEqual([named])
  rmSync(join(local.dir, FORM_FILE))
  writeFiles(local.dir, {
    [TYPE_FILE]: `import { extensionField, formType } from '@crombolo/crombolo/schema'

export const delivery = formType({
  name: 'Delivery',
  properties: { code: { type: extensionField('acme-forms/postcode', { country: 'AU' }), name: 'Code' } },
})
`,
  })
  expect(planForms(local.config, HELD).classes).toEqual([named])
})
