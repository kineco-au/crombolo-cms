/**
 * Story 751: a site's forms as they were before 0.109.0 are listed by `crombolo upgrade check`
 * and converted by `--fix`, after its backup: each whole, or left with every file of it as it was,
 * the reason and what to write. Run again it changes nothing, and a site with one left is refused.
 */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { formsBeforeIn } from '@crombolo/core'
import {
  linkedWorkspacesMigration,
  MIGRATION_STATE_KEY,
  readLedger,
  readState,
} from '@crombolo/data'
import { loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import {
  buildBundleFromDirectory,
  createServer,
  describeBootFailure,
  FormsBeforeError,
  type FormsBeforeHeld,
  installDatabase,
} from '@crombolo/server'
import { type ChangeBundle, loadBundle } from '@crombolo/transfer'
import { applyForms, planForms } from '../packages/cli/src/support/upgrade-forms/plan.ts'
import { formComponentScaffold } from '../packages/cli/src/support/upgrade-forms/scaffold.ts'
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { undoFormTypes } from './support/db.ts'
import { queueHandlerRun } from './support/handler-runs.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

setDefaultTimeout(180_000)

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const SCHEMA = '@crombolo/crombolo/schema'
const field = (alias: string, type = 'shortAnswer', more = '') =>
  `{ alias: '${alias}', type: '${type}', caption: '${alias}'${more ? `, ${more}` : ''} }`

/** A form's file, its fields on one page. */
const form = (
  alias: string,
  options: { fields?: string[]; says?: string; imports?: string; handlers?: string } = {},
) => `import { form } from '${SCHEMA}'
${options.imports ?? ''}
export const ${alias} = form({
  name: '${alias} form',${options.says ? `\n  ${options.says}` : ''}
  pages: [{ groups: [{ fields: [${(options.fields ?? [field('email', 'email', 'mandatory: true')]).join(', ')}] }] }],${
    options.handlers
      ? `
  get handlers() {
    return [${options.handlers}]
  },`
      : ''
  }
})
`

const CRM = `import { formHandler, formValidator } from '@crombolo/crombolo/server'
import type { contactUs } from '../components/forms/contactUs.form.ts'
import { words } from './shared/words.ts'

export const tellCrm = formHandler<typeof contactUs>(async (entry, context) => {
  const sent = await context.fetch('https://crm.example/leads', { method: 'POST', body: words(entry.values.email) })
  return sent.ok ? undefined : { ok: false, error: 'The CRM said no', retry: true }
})

export const checkContact = formValidator<typeof contactUs>((entry) =>
  entry.values.email.endsWith('.test') ? undefined : { email: 'Not from there' },
)
`
const CONTACT = form('contactUs', {
  imports: "import { checkContact, tellCrm } from '../../handlers/crm.ts'\n",
  says: `key: '9c4a7d1e-0751-4b2a-9f31-6d8e2c5a7b40',
  submitLabel: 'Send it',
  messageOnSubmit: 'Thanks — we will write.',
  minimumSubmitSeconds: 3,
  get validator() {
    return checkContact
  },`,
  handlers: "{ run: tellCrm, name: 'Tell the CRM' }",
})
const PAGE_TYPE = `import { formPicker, pageType } from '${SCHEMA}'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { contactForm: { type: formPicker, name: 'Form' } },
})
`
const PAGE = `import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return <main><Form form={model.value('contactForm')} submission={submission} /></main>
}
`
const CONFIG = `import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({
  siteName: 'A site',
})
`
const FILES = {
  'crombolo.config.ts': CONFIG,
  'handlers/crm.ts': CRM,
  'handlers/shared/words.ts': 'export const words = (email: string) => JSON.stringify({ email })\n',
  'components/forms/contactUs.form.ts': CONTACT,
  'components/content-types/contentPage.type.ts': PAGE_TYPE,
  'components/content-types/contentPage.tsx': PAGE,
  'tsconfig.json': JSON.stringify({
    extends: '../../tsconfig.json',
    include: ['components', 'jobs', 'crombolo.config.ts'],
  }),
}

function site(files: Record<string, string> = {}): LocalSite {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const local = localSite('upgrade-forms')
  made.push(local.dir)
  writeFiles(local.dir, { ...FILES, ...files })
  return local
}

/** Every file a site's code is made of, by path, and its text. */
function codeOf(local: LocalSite): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!['backups', 'logs', 'media', '.crombolo', '.cache'].includes(entry.name)) walk(path)
      } else if (!/\.sqlite/.test(entry.name) && entry.name !== 'credentials')
        out[relative(local.dir, path)] = readFileSync(path, 'utf8')
    }
  }
  walk(local.dir)
  return out
}

const HELD: FormsBeforeHeld = {
  workspaces: [],
  runs: [],
  library: [],
  items: new Set(),
  addresses: new Map(),
}
const plan = (local: LocalSite, held: Partial<FormsBeforeHeld> = {}) =>
  planForms(local.config, { ...HELD, ...held })

describe('losing nothing', () => {
  test('the check names each form and what it becomes, in words and in JSON, and changes nothing', () => {
    const local = site({ 'components/forms/odd.form.ts': form('odd', { handlers: SECRET }) })
    const before = codeOf(local)
    const run = cli(local, ['upgrade', 'check'])
    expect(run.code, run.err).toBe(21)
    expect(run.out).toContain(
      'form     components/forms/contactUs.form.ts: components/content-types/contactUs.type.ts, components/actions/forms/contactUs.ts, components/forms/contactUs.tsx',
    )
    expect(run.out).toContain('left     components/forms/odd.form.ts')
    expect(run.out).toContain('X-Key')
    expect(run.out).toContain('Run `crombolo upgrade check --fix` to convert them.')
    const json = cli(local, ['upgrade', 'check', '-o', 'json'])
    const { forms, blocking } = JSON.parse(json.out).data ?? JSON.parse(json.out)
    expect(blocking).toBe(true)
    expect(forms.converts.map((one: { form: string }) => one.form)).toEqual(['contactUs'])
    expect(forms.left).toEqual([
      expect.objectContaining({ form: 'odd', file: 'components/forms/odd.form.ts' }),
    ])
    expect(forms.converted).toEqual([])
    expect(codeOf(local)).toEqual(before)
  })

  test('--fix backs up first and writes them; run again it changes nothing, and the site starts', async () => {
    const local = site()
    // A site has a database to back up by then.
    cli(local, ['upgrade', 'check'])
    const run = cli(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(run.code, run.err + run.out).toBe(0)
    const { forms, backup } = JSON.parse(run.out).data ?? JSON.parse(run.out)
    expect(existsSync(backup)).toBe(true)
    expect(forms.converted).toEqual(['contactUs'])
    const after = codeOf(local)
    expect(
      Object.keys(after)
        .filter((path) => /form|handler|jobs|contactUs/i.test(path))
        .sort(),
    ).toEqual([
      'components/actions/forms/contactUs.ts',
      'components/content-types/contactUs.type.ts',
      'components/forms/contactUs.tsx',
      'components/lib/handlers/crm.ts',
      'components/lib/handlers/form-handler.ts',
      'components/lib/handlers/shared/words.ts',
      'jobs/forms.ts',
    ])
    expect(existsSync(join(local.dir, 'handlers'))).toBe(false)
    expect(after['components/content-types/contentPage.tsx']).not.toContain('submission')
    expect(after['crombolo.config.ts']).toContain('jobs: { forms }')

    const again = cli(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(again.code, again.err).toBe(0)
    expect((JSON.parse(again.out).data ?? JSON.parse(again.out)).forms).toBeNull()
    expect(codeOf(local)).toEqual(after)

    // Every form reads, and nothing the site's files say is wrong.
    const loaded = loadSchemaDirectory(local.config.schemaDir)
    expect(loaded.problems).toEqual([])
    const { forms: found, problems } = siteFormsIn(local.config.componentsDir, loaded.set)
    expect(problems).toEqual([])
    expect(found).toEqual([
      expect.objectContaining({
        alias: 'contactUs',
        component: 'ContactUs',
        key: '9c4a7d1e-0751-4b2a-9f31-6d8e2c5a7b40',
        action: 'forms/contactUs.send',
      }),
    ])
    const checked = cli(local, ['components', 'check'])
    expect(checked.code, checked.out + checked.err).toBe(0)
    expect(checked.out).not.toContain('not checked')
  })

  test('a backup that cannot be taken leaves every file as it was', () => {
    const local = site()
    cli(local, ['upgrade', 'check'])
    rmSync(join(local.dir, 'backups'), { recursive: true, force: true })
    writeFileSync(join(local.dir, 'backups'), 'not a folder')
    const before = codeOf(local)
    const run = cli(local, ['upgrade', 'check', '--fix'])
    expect(run.code).not.toBe(0)
    expect(codeOf(local)).toEqual(before)
  })

  test('a file that cannot be written leaves none written', () => {
    const local = site({ 'components/forms/other.form.ts': form('other') })
    const planned = plan(local)
    expect(planned.left).toEqual([])
    // Where the last file goes there is a folder.
    const last = [...planned.writes.keys()].at(-1) as string
    rmSync(join(local.dir, last), { force: true })
    mkdirSync(join(local.dir, last), { recursive: true })
    writeFileSync(join(local.dir, last, 'x.txt'), 'x')
    const before = codeOf(local)
    expect(() => applyForms(local.config, planned)).toThrow()
    expect(codeOf(local)).toEqual(before)
  })

  test('a form left keeps every file as it was, the code it runs too, and the site is refused by name', async () => {
    const local = site({
      'components/forms/contactUs.form.ts': CONTACT.replace(
        "{ run: tellCrm, name: 'Tell the CRM' }",
        `{ run: tellCrm, name: 'Tell the CRM' }, ${SECRET}`,
      ),
      'components/forms/news.form.ts': form('news', {
        imports: "import { tellNews } from '../../handlers/news.ts'\n",
        handlers: "{ run: tellNews, name: 'Tell them' }",
      }),
      'handlers/news.ts': CRM.replaceAll('contactUs', 'news')
        .replace('tellCrm', 'tellNews')
        .replace('checkContact', 'checkNews'),
    })
    const before = codeOf(local)
    const run = cli(local, ['upgrade', 'check', '--fix'])
    expect(run.code, run.err).toBe(21)
    const after = codeOf(local)
    for (const file of [
      'components/forms/contactUs.form.ts',
      'handlers/crm.ts',
      'handlers/shared/words.ts',
      // Its page still has what the form left behind is shown with.
      'components/content-types/contentPage.tsx',
    ])
      expect(after[file]).toBe(before[file] as string)
    // The other is converted, with a copy of the code they share.
    expect(after['components/forms/news.form.ts']).toBeUndefined()
    expect(after['handlers/news.ts']).toBeUndefined()
    expect(after['components/lib/handlers/news.ts']).toContain("from './shared/words.ts'")
    expect(after['components/lib/handlers/shared/words.ts']).toBe(
      before['handlers/shared/words.ts'],
    )

    const refused = await createServer(local.config).then(
      () => undefined,
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(FormsBeforeError)
    expect((refused as Error).message).toContain('components/forms/contactUs.form.ts')
    expect((refused as Error).message).toContain('handlers/crm.ts')
    expect((refused as Error).message).toContain('crombolo upgrade check --fix')
    const page = describeBootFailure(refused, 'site.sqlite')
    expect(page.detail).toContain('components/forms/contactUs.form.ts')
    expect(page.remedy).toContain('crombolo upgrade check --fix')

    // Run again nothing more is converted, and nothing is converted twice.
    expect(cli(local, ['upgrade', 'check', '--fix']).code).toBe(21)
    expect(codeOf(local)).toEqual(after)
  })
})

/** A handler with a header whose value is sealed in the database. */
const SECRET =
  "{ type: 'sendToUrl', name: 'Tell them', settings: { url: 'https://crm.example/x', headers: { 'X-Source': 'site', 'X-Key': { secret: true } } } }"

describe('a form that cannot be converted whole is left, saying why, and the rest are converted', () => {
  const email = (settings: string, more = '') =>
    `{ type: 'sendEmail', name: 'Tell them'${more}, settings: { ${settings} } }`
  const own = (
    body: string,
    given = 'fields, submit',
  ) => `import { FormGroup, type FormLayoutProps, FormPage } from '@crombolo/crombolo'
import type { odd } from './odd.form.ts'

export default function Odd({ ${given} }: FormLayoutProps<typeof odd>) {
  return (
    <div>
      ${body}
    </div>
  )
}
`
  const drawn = (tag: string) => ({
    'components/content-types/contentPage.tsx': PAGE.replace(
      "<Form form={model.value('contactForm')} submission={submission} />",
      tag,
    ),
  })
  const DROPDOWN = field('topic', 'dropdown', "source: { kind: 'dictionary', parent: 'Topics' }")
  const at = (more: string) => ({ says: more })
  const LEFT: Array<
    [why: string, reason: string, files: Record<string, string>, held?: Partial<FormsBeforeHeld>]
  > = [
    [
      'a secret header, by its name',
      'secret header X-Key',
      { form: form('odd', { handlers: SECRET }) },
    ],
    [
      'its own component using pages',
      '`pages`, `<FormPage>` or `<FormGroup>`',
      {
        own: own(
          '{pages.map((page) => <FormPage page={page}>{page.caption}</FormPage>)}',
          'pages, submit',
        ),
      },
    ],
    [
      'its own component using form',
      'uses `form`',
      { own: own('{form.name}{submit}', 'form, submit') },
    ],
    [
      'its own component taking a prop of a page’s',
      '`tone`',
      { own: own('{tone}{submit}', 'tone, submit') },
    ],
    [
      'its own component drawing a Library form’s words',
      'heading and introduction',
      { own: own('<b>{library?.heading}</b>{submit}', 'library, submit') },
    ],
    [
      'its own component reading what a type does not say',
      '`field.cssClass`',
      { own: own('<i>{fields.email.field.cssClass}</i>{submit}') },
    ],
    [
      'its own component written another way',
      'its markup cannot be carried over',
      { own: 'const Odd = () => null\nexport default Odd\n' },
    ],
    [
      'a page giving a layout',
      '`layout`',
      drawn("<Form form={model.value('contactForm')} layout={X} />"),
    ],
    [
      'a page giving layoutProps',
      '`layoutProps`',
      drawn("<Form form={model.value('contactForm')} layoutProps={{ a: 1 }} />"),
    ],
    [
      'a page giving components',
      '`components`',
      drawn("<Form form={model.value('contactForm')} components={{}} />"),
    ],
    [
      'a page doing more with its definition',
      'imports its definition',
      {
        'components/shared/count.tsx':
          "import { odd } from '../forms/odd.form.ts'\n\nexport const count = odd.pages.length\n",
      },
    ],
    [
      'two conditions no one condition says',
      'one condition cannot say both',
      {
        form: `import { form } from '${SCHEMA}'

export const odd = form({
  name: 'Odd',
  pages: [{ groups: [
    { fields: [${field('a')}, ${field('b')}] },
    {
      condition: { match: 'any', rules: [{ field: 'a', operator: 'is', value: '1' }, { field: 'b', operator: 'is', value: '1' }] },
      fields: [${field('c', 'shortAnswer', "condition: { rules: [{ field: 'a', operator: 'startsWith', value: '1' }] }")}],
    },
  ] }],
})
`,
      },
    ],
    [
      'a box compared with nothing it can be',
      'never holds or always does',
      {
        form: form('odd', {
          fields: [
            field('box', 'checkbox'),
            field(
              'c',
              'shortAnswer',
              "condition: { rules: [{ field: 'box', operator: 'is', value: 'false' }] }",
            ),
          ],
        }),
      },
    ],
    [
      'a choice given twice',
      'is there twice',
      { form: form('odd', { fields: [field('c', 'dropdown', "values: ['A', 'A']")] }) },
    ],
    [
      'a date with a limit that is none',
      'which is no year',
      { form: form('odd', { fields: [field('c', 'date', 'min: 20260101')] }) },
    ],
    [
      'a choice from a source written into an e-mail',
      'comes from the dictionary',
      {
        form: form('odd', {
          fields: [DROPDOWN],
          handlers: email("to: 'a@x.test', subject: 'On {topic}'"),
        }),
      },
    ],
    [
      'a sender with a name',
      'more than an address',
      {
        form: form('odd', {
          handlers: email("to: 'a@x.test', from: 'Shop <a@x.test>', subject: 'x'"),
        }),
      },
    ],
    [
      'an e-mail to a sensitive answer',
      'goes to nobody',
      {
        form: form('odd', {
          fields: [field('email', 'email', 'sensitive: true')],
          handlers: email("to: '{email}', subject: 'x'"),
        }),
      },
    ],
    [
      'a PUT',
      'sends with PUT',
      {
        form: form('odd', {
          handlers:
            "{ type: 'sendToUrl', name: 'Tell', settings: { url: 'https://x.test', method: 'PUT' } }",
        }),
      },
    ],
    [
      'answers sent without the form’s name',
      "without the form's name",
      {
        form: form('odd', {
          handlers:
            "{ type: 'sendToUrl', name: 'Tell', settings: { url: 'https://x.test', includeStandardFields: false } }",
        }),
      },
    ],
    [
      'an upload of a form that keeps nothing',
      'the address of an uploaded file',
      {
        form: form('odd', {
          ...at('storeEntries: false,'),
          fields: [field('cv', 'fileUpload')],
          handlers: email("to: 'a@x.test', subject: 'x'"),
        }),
      },
    ],
    [
      'a page to go to that is not published',
      'is not published',
      { form: form('odd', at("redirectTo: '0b6f3d6e-0751-4b2a-9f31-6d8e2c5a7b40',")) },
    ],
    [
      'a validator reaching outside components/',
      'outside components/',
      {
        'lib/x.ts': 'export const ok = (a: string) => a.length > 1\n',
        'handlers/odd.ts': `import { formValidator } from '@crombolo/crombolo/server'
import type { odd } from '../components/forms/odd.form.ts'
import { ok } from '../lib/x.ts'

export const check = formValidator<typeof odd>((entry) => (ok(entry.values.email) ? undefined : 'No'))
`,
        form: form('odd', {
          imports: "import { check } from '../../handlers/odd.ts'\n",
          says: 'get validator() {\n    return check\n  },',
        }),
      },
    ],
    [
      'a handler sending HTML of its own',
      'HTML or attachments',
      {
        'handlers/odd.ts': `import { formHandler } from '@crombolo/crombolo/server'

export const mail = formHandler(async (_entry, context) => {
  await context.sendEmail({ to: [{ email: 'a@x.test' }], subject: 'x', html: '<p>x</p>' })
})
`,
        form: form('odd', {
          imports: "import { mail } from '../../handlers/odd.ts'\n",
          handlers: "{ run: mail, name: 'Mail' }",
        }),
      },
    ],
    [
      'an action’s place taken',
      'is already there',
      {
        form: form('odd', { handlers: email("to: 'a@x.test', subject: 'x'") }),
        'components/actions/forms/odd.ts': 'export const other = async () => {}\n',
      },
    ],
    [
      'a config its jobs cannot be added to',
      'lists its jobs in a way this cannot add to',
      {
        'crombolo.config.ts': "import jobs from './jobs.ts'\n\nexport default { jobs }\n",
        'handlers/odd.ts': CRM.replaceAll('contactUs', 'odd'),
        form: form('odd', {
          imports: "import { tellCrm } from '../../handlers/odd.ts'\n",
          handlers: "{ run: tellCrm, name: 'Tell' }",
        }),
      },
    ],
    ['a file that cannot be read', 'cannot be read', { form: form('odd', at("nmae: 'x',")) }],
    [
      'addresses on a Library form, e-mailed on approval',
      'on approval to the addresses written on a Library form',
      {
        form: form('odd', {
          ...at('requiresApproval: true,'),
          handlers: email("to: 'a@x.test', subject: 'x'", ", on: 'approve'"),
        }),
      },
      { library: [{ key: 'k', name: 'Sales', formKey: 'odd', recipients: ['sales@x.test'] }] },
    ],
  ]

  for (const [why, reason, files, held] of LEFT)
    test(why, () => {
      const { form: written, own: component, ...rest } = files
      const wholeSite = Object.keys(rest).some((path) => path.endsWith('contentPage.tsx'))
      const local = localSite('forms-left')
      made.push(local.dir)
      writeFiles(local.dir, {
        'crombolo.config.ts': CONFIG,
        'components/content-types/contentPage.type.ts': PAGE_TYPE,
        'components/content-types/contentPage.tsx': PAGE,
        'components/forms/plain.form.ts': form('plain'),
        'components/forms/odd.form.ts': written ?? form('odd'),
        ...(component ? { 'components/forms/odd.tsx': component } : {}),
        ...rest,
      })
      const before = codeOf(local)
      const planned = plan(local, held)
      const left = planned.left.find((one) => one.form === 'odd')
      expect(left?.reason).toContain(reason)
      expect(left?.write).not.toBe('')
      // Nothing of a value sealed in the database is known, or said.
      expect(planned.converts.map((one) => one.form)).toEqual(wholeSite ? [] : ['plain'])
      applyForms(local.config, planned)
      const after = codeOf(local)
      const touched = Object.keys(before).filter((path) => after[path] !== before[path])
      expect(touched).toEqual(wholeSite ? [] : ['components/forms/plain.form.ts'])
      const refused = createServer(local.config)
      return expect(refused).rejects.toThrow('components/forms/odd.form.ts')
    })
})

describe('a component as the command first wrote it', () => {
  const scaffold = formComponentScaffold('contactUs', './contactUs.form.ts')

  test('draws the form as it is drawn without one, on its own or inside the site’s markup', () => {
    const without = plan(site()).writes.get('components/forms/contactUs.tsx') as string
    const same = plan(site({ 'components/forms/contactUs.tsx': scaffold }))
    expect(same.left).toEqual([])
    expect(same.writes.get('components/forms/contactUs.tsx')).toBe(without)
    // For any form, as default.tsx.
    const shared = plan(site({ 'components/forms/default.tsx': formComponentScaffold(undefined) }))
    expect(shared.writes.get('components/forms/contactUs.tsx')).toBe(without)
    expect(shared.notes).toEqual([expect.stringContaining('components/forms/default.tsx')])

    const inside = plan(
      site({
        'components/forms/contactUs.tsx': scaffold
          .replace('<>', '<div class="mine">')
          .replace('</>', '</div>'),
      }),
    )
    expect(inside.left).toEqual([])
    const written = inside.writes.get('components/forms/contactUs.tsx') as string
    expect(written).toContain('<div class="mine">')
    expect(written).toContain('<fieldset class="crombolo-form__page">')
    expect(written).toContain("{submit('Send it')}")
    expect(written).not.toMatch(/library|pages|FormGroup|FormLayoutProps/)
  })

  test('a default.tsx of the site’s own draws each form without one by its own markup', () => {
    const local = site({
      'components/forms/default.tsx': `import type { FormLayoutProps } from '@crombolo/crombolo'

export default function AnyForm({ fields, submit }: FormLayoutProps) {
  return (
    <div class="any">
      {Object.values(fields)}
      {submit}
    </div>
  )
}
`,
    })
    const planned = plan(local)
    expect(planned.left).toEqual([])
    const written = planned.writes.get('components/forms/contactUs.tsx') as string
    expect(written).toContain('<div class="any">')
    expect(written).toContain('{Object.values(fields)}')
    // The file stays, for what the site makes of it.
    expect(planned.removes).not.toContain('components/forms/default.tsx')
  })
})

describe('what a converted site is told', () => {
  test('the class names its stylesheets and components use that changed, with what each is now', () => {
    const local = site({
      'css/site.css':
        '.crombolo-form__field--shortAnswer,\n.crombolo-form__field--email { color: red }\n.crombolo-form__page { x: y }\n',
      'components/shared/box.tsx':
        "export const box = '[&_.crombolo-form__field--dataConsent]:flex'\n",
      'components/forms/contactUs.form.ts': CONTACT,
    })
    const named = [
      {
        file: 'css/site.css',
        line: 1,
        was: 'crombolo-form__field--shortAnswer',
        becomes: 'crombolo-form__field--text',
      },
      {
        file: 'components/shared/box.tsx',
        line: 1,
        was: 'crombolo-form__field--dataConsent',
        becomes: 'crombolo-form__field--checkbox',
      },
    ]
    expect(plan(local).classes).toEqual(named)
    applyForms(local.config, plan(local))
    // They stay listed until they are changed, and stop nothing.
    const run = cli(local, ['upgrade', 'check'])
    expect(run.code, run.err).toBe(0)
    expect(run.out).toContain(
      'css/site.css:1 names .crombolo-form__field--shortAnswer, which is .crombolo-form__field--text now',
    )
  })

  test('a site with no form of before, and nothing of theirs, is told nothing', () => {
    const local = localSite('forms-none')
    made.push(local.dir)
    writeFiles(local.dir, {
      'components/content-types/contentPage.type.ts': PAGE_TYPE,
      'components/content-types/contentPage.tsx': PAGE,
    })
    const before = codeOf(local)
    const run = cli(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(run.code, run.err).toBe(0)
    expect((JSON.parse(run.out).data ?? JSON.parse(run.out)).forms).toBeNull()
    expect(codeOf(local)).toEqual(before)
  })

  test('code outside components/ runs from the jobs, and a config with jobs keeps them', () => {
    const local = site({
      'lib/x.ts': 'export const url = "https://crm.example"\n',
      'handlers/crm.ts': CRM.replace(
        'import { words }',
        "import { url } from '../lib/x.ts'\nimport { words }",
      ).replace("'https://crm.example/leads'", 'url'),
      'components/forms/contactUs.form.ts': CONTACT.replace(
        / {2}get validator[\s\S]*?\n {2}\},\n/,
        '',
      ).replace('checkContact, ', ''),
      'jobs/imports.ts': 'export async function run() {}\n',
      'crombolo.config.ts': `import { defineConfig } from '@crombolo/crombolo'
import * as imports from './jobs/imports.ts'

export default defineConfig({
  jobs: { imports },
})
`,
    })
    const planned = plan(local)
    expect(planned.left).toEqual([])
    expect(planned.writes.get('crombolo.config.ts')).toContain('jobs: { forms, imports }')
    expect(planned.writes.get('jobs/handlers/crm.ts')).toContain("from '../../lib/x.ts'")
    expect(planned.writes.get('jobs/forms.ts')).toContain("from './handlers/crm.ts'")
  })
})

describe('what was made on a release before', () => {
  test('is refused by name, but for what takes a form away', () => {
    expect(
      formsBeforeIn(['components/forms/a/contactUs.form.ts', 'components/forms/x.tsx']),
    ).toContain('components/forms/a/contactUs.form.ts')
    expect(formsBeforeIn(['site/handlers/crm.ts'])).toContain('site/handlers/crm.ts')
    expect(formsBeforeIn(['components/forms/x.tsx', 'components/content-types/a.type.ts'])).toBe(
      undefined,
    )
  })

  test('a bundle, or a site’s export, that holds one', async () => {
    const local = site()
    const built = await buildBundleFromDirectory(local.dir)
    expect(built.problems).toEqual([])
    const dir = join(local.dir, 'output-bundle')
    for (const { path, text, bytes } of built.files ?? []) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text ?? bytes ?? '')
    }
    const { problems } = loadBundle(dir)
    expect(problems.map(({ message }) => message)).toEqual([
      expect.stringContaining(
        'components/forms/contactUs.form.ts: upgrade the site it came from first',
      ),
    ])
  })

  test('a change that brings one, and not one that takes it away', async () => {
    const change = (after: string | null) =>
      ({
        key: '0b6f3d6e-0751-4b2a-9f31-6d8e2c5a7b40',
        name: 'Spring',
        kind: 'merge',
        madeBy: 'Ada',
        createdAt: '2026-12-01T00:00:00.000Z',
        source: 'elsewhere',
        depends: [],
        pages: [],
        files: [
          {
            path: 'components/forms/contactUs.form.ts',
            kind: 'component',
            class: 'additive',
            before: after === null ? 'was' : null,
            after,
            lastChange: null,
          },
        ],
        media: [],
      }) as unknown as ChangeBundle
    const local = site()
    const read = async (after: string | null) => {
      const file = join(local.dir, 'change.tgz')
      writeFileSync(file, packChange(change(after), new Map()))
      return unpackChange(file)
    }
    await expect(read(CONTACT)).rejects.toThrow('components/forms/contactUs.form.ts')
    expect((await read(null)).change.files).toHaveLength(1)
  })
})

describe('--fix, where a handler still waits', () => {
  test('changes nothing, a database of 0.108.0 included; with it dropped, it goes on', async () => {
    const local = site()
    expect(cli(local, ['upgrade', 'check']).code).toBe(0)
    const waiting = await withSiteDb(local, async (db) => {
      await installDatabase(db, local.config)
      await undoFormTypes(db)
      await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        linkedWorkspacesMigration.to,
        MIGRATION_STATE_KEY,
      ])
      return queueHandlerRun(db)
    })
    const held = () =>
      withSiteDb(local, async (db) => ({
        state: await readState(db),
        applied: (await readLedger(db)).map(({ name }) => name),
        tables: await db.query(db.dialect.tableNames),
        types: await db.query('SELECT alias FROM content_type ORDER BY alias'),
      }))
    const [files, before] = [codeOf(local), await held()]
    expect(before.state).toBe(linkedWorkspacesMigration.to)

    const stopped = cli(local, ['upgrade', 'check', '--fix'])
    expect(stopped.code, stopped.err).toBe(21)
    expect(stopped.out).toContain(`crombolo jobs drop ${waiting}`)
    expect(stopped.out).toContain('Nothing was changed, the database included')
    expect(codeOf(local)).toEqual(files)
    expect(await held()).toEqual(before)

    // As it says, on the database it left alone.
    const dropped = cli(local, ['jobs', 'drop', waiting])
    expect(dropped.code, dropped.out + dropped.err).toBe(0)
    const fixed = cli(local, ['upgrade', 'check', '--fix'])
    expect(fixed.code, fixed.out + fixed.err).toBe(0)
    expect(fixed.out).toContain('contactUs.form.ts converted')
    expect((await held()).applied).toContain('AddFormTypes')
  })
})

describe('crombolo upgrade', () => {
  test('is refused while a form is as it was, and by a handler still waiting', async () => {
    const local = site()
    const refused = cli(local, ['upgrade'])
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain('components/forms/contactUs.form.ts')
    expect(refused.out + refused.err).toContain('crombolo upgrade check --fix')

    expect(cli(local, ['upgrade', 'check', '--fix']).code).toBe(0)
    // One a server on the release before queued since.
    const waiting = await withSiteDb(local, (db) => queueHandlerRun(db))
    const held = cli(local, ['upgrade'])
    expect(held.code).not.toBe(0)
    expect(held.out + held.err).toContain(`crombolo jobs drop ${waiting}`)
    expect(cli(local, ['jobs', 'drop', waiting]).code).toBe(0)
    const done = cli(local, ['upgrade'])
    expect(done.code, done.out + done.err).toBe(0)
  })
})
