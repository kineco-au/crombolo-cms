/**
 * Story 503: a form's own handlers and validator, written in `handlers/` and typed by
 * the form. Read from the form without being run; run on submit and from the queue.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  BUILT_IN_FORM_TYPES,
  FORM_RENDERED_FIELD,
  FORM_TOKEN_FIELD,
  formTokenSubject,
  formTypesWith,
  type SchemaForm,
} from '@crombolo/core'
import type { Db } from '@crombolo/data'
import { loadSchemaDirectory, parseForm, setupText } from '@crombolo/schema'
import {
  type FormRegistry,
  formEntryOf,
  formSigningSecret,
  runHandler,
  signFormToken,
  siteHandlersIn,
  submitForm,
} from '@crombolo/server'
import { addSiteHandler } from '../packages/backoffice-host/plugin/forms-handlers.js'
import { migratedDb } from './support/db.ts'
import { cli, localSite } from './support/local-site.ts'

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** Under the repository, so that `handlers/` resolves `@crombolo/crombolo` when it is run. */
function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'form-site-code-'))
  made.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const said = (root: string) =>
  loadSchemaDirectory(join(root, 'schema')).problems.map(
    (p) => `${p.file}:${p.line ?? '-'} ${p.path ? `${p.path}: ` : ''}${p.message}`,
  )

const CRM = `import { formHandler, formValidator } from '@crombolo/crombolo/server'
import type { contactUs } from '../schema/forms/contactUs.ts'

const seen = globalThis as unknown as { formSiteCode: { email: string; age?: number; attempt: number }[]; failing?: boolean }

export const tellCrm = formHandler<typeof contactUs>(async (entry, context) => {
  seen.formSiteCode.push({ email: entry.values.email, age: entry.values.age, attempt: context.attempt })
  if (seen.failing) return { ok: false, error: 'The CRM is down', retry: true }
  return undefined
})

export const checkContact = formValidator<typeof contactUs>((entry) =>
  entry.values.age !== undefined && entry.values.age < 18
    ? { age: 'You must be 18 or over' }
    : undefined,
)
`
const FORM = `import { form } from '@crombolo/crombolo/schema'
import { checkContact, tellCrm } from '../../handlers/crm.ts'

export const contactUs = form({
  name: 'Contact us',
  get validator() {
    return checkContact
  },
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'E-mail', mandatory: true },
            { alias: 'age', type: 'number', caption: 'Age' },
          ],
        },
      ],
    },
  ],
  get handlers() {
    return [{ run: tellCrm, name: 'Tell the CRM' }]
  },
})
`
const FILES = { 'handlers/crm.ts': CRM, 'schema/forms/contactUs.ts': FORM }

const formIn = (root: string): SchemaForm => {
  const loaded = loadSchemaDirectory(join(root, 'schema'))
  expect(loaded.problems).toEqual([])
  return loaded.set.forms?.[0] as SchemaForm
}

describe("a form naming the site's code", () => {
  test('reads each as its file under handlers/ and its export', () => {
    const form = formIn(site(FILES))
    expect(form.validator).toBe('crm.ts#checkContact')
    expect(form.handlers).toEqual([
      { type: 'site', run: 'crm.ts#tellCrm', name: 'Tell the CRM', on: 'submit', settings: {} },
    ])
  })

  test('refuses code from outside handlers/, one not made as a handler, and a plain list', () => {
    const root = site({
      'lib/crm.ts': CRM,
      'handlers/crm.ts': CRM.replace('formHandler<typeof contactUs>', 'helper<typeof contactUs>'),
      'schema/forms/contactUs.ts': FORM.replace(
        "import { checkContact, tellCrm } from '../../handlers/crm.ts'",
        "import { tellCrm } from '../../handlers/crm.ts'\nimport { checkContact } from '../../lib/crm.ts'",
      ),
    })
    expect(said(root)).toEqual([
      "schema/forms/contactUs.ts:8 validator: `checkContact` is imported from ../../lib/crm.ts: a form's code is imported from handlers/",
      'schema/forms/contactUs.ts:23 handlers[0].run: `tellCrm` is not a handler ../../handlers/crm.ts exports made with `formHandler`',
    ])
    const plain = site({
      ...FILES,
      'schema/forms/contactUs.ts': FORM.replace(
        "  get handlers() {\n    return [{ run: tellCrm, name: 'Tell the CRM' }]\n  },",
        "  handlers: [{ run: tellCrm, name: 'Tell the CRM' }],",
      ),
    })
    expect(said(plain)).toEqual([
      'schema/forms/contactUs.ts:21 handlers: `handlers` is written as a getter, so that a definition may name itself: `get handlers() { return [ … ] }`',
    ])
  })

  test('in TOML is refused: only a form in TypeScript imports code', () => {
    const parsed = parseForm(
      'contact-us.toml',
      `[form]\nalias = "contactUs"\nname = "Contact us"\nvalidator = "crm.ts#checkContact"\n\n[[handler]]\nrun = "crm.ts#tellCrm"\nname = "Tell the CRM"\n`,
    )
    expect(parsed.problems.map((p) => `${p.path}: ${p.message}`)).toEqual([
      'form.validator: a validator is named in a form written in TypeScript, which imports it from handlers/',
      'handler[0].run: a site handler is named in a form written in TypeScript, which imports it from handlers/',
    ])
  })

  test('is written back with its imports, as getters', () => {
    const root = site(FILES)
    const schemaDir = join(root, 'schema')
    const file = join(schemaDir, 'forms', 'contactUs.ts')
    expect(setupText(file, undefined, { kind: 'form', form: formIn(root) }, { schemaDir })).toBe(
      FORM,
    )
  })
})

describe("a form's entry", () => {
  test('is typed as each field stores it, and a missing answer is left out', () => {
    const form = {
      alias: 'f',
      name: 'F',
      storeEntries: true,
      requiresApproval: false,
      honeypot: true,
      handlers: [],
      pages: [
        {
          groups: [
            {
              columns: 1,
              fields: [
                { alias: 'n', type: 'number' },
                { alias: 'ok', type: 'checkbox' },
                { alias: 'picks', type: 'multipleChoice' },
                { alias: 'note', type: 'shortAnswer' },
                { alias: 'heading', type: 'titleAndDescription' },
              ].map((f) => ({
                ...f,
                caption: f.alias,
                mandatory: false,
                sensitive: false,
                values: [],
                accept: [],
              })),
            },
          ],
        },
      ],
    } as unknown as SchemaForm
    const entry = formEntryOf(
      form,
      [
        { fieldAlias: 'n', values: ['42'] },
        { fieldAlias: 'ok', values: ['true'] },
        { fieldAlias: 'picks', values: ['a', 'b'], labels: ['A', 'B'] },
      ],
      'entry-1',
    )
    expect(entry.values).toEqual({ n: 42, ok: true, picks: ['a', 'b'] } as never)
    expect(entry.labels).toEqual({ picks: ['A', 'B'] })
    expect(entry.entryId).toBe('entry-1')
  })
})

describe("the site's code at run time", () => {
  let db: Db | undefined
  const seen = globalThis as unknown as {
    formSiteCode: { email: string; age?: number; attempt: number }[]
    failing?: boolean
  }
  afterEach(async () => {
    await db?.close()
    db = undefined
    seen.formSiteCode = []
    seen.failing = false
  })

  async function submission(root: string, values: Record<string, string>) {
    db = await migratedDb()
    const form = formIn(root)
    const forms: FormRegistry = {
      all: () => [form],
      byKey: () => form,
      invalidate: () => {},
      types: BUILT_IN_FORM_TYPES,
    }
    const renderedAt = Date.now() - 10_000
    const body = new FormData()
    for (const [name, value] of Object.entries(values)) body.append(name, value)
    body.set(FORM_RENDERED_FIELD, String(renderedAt))
    body.set(
      FORM_TOKEN_FIELD,
      signFormToken(await formSigningSecret(db), formTokenSubject(form.alias), renderedAt),
    )
    const request = new Request('http://site.test/crombolo/forms/contactUs', {
      method: 'POST',
      body,
    })
    const outcome = await submitForm(
      { db, forms, mediaFiles: {} as never, handlersDir: join(root, 'handlers') },
      request,
      form.alias,
    )
    return { form, outcome }
  }

  test('the validator refuses a submission with its message against the field it names', async () => {
    seen.formSiteCode = []
    const { outcome } = await submission(site(FILES), { email: 'a@example.com', age: '16' })
    expect(outcome.status).toBe('invalid')
    expect(outcome.status === 'invalid' && outcome.state.errors).toEqual([
      { field: 'age', message: 'You must be 18 or over' },
    ])
  })

  test('a submission that passes queues the handler, which runs with its entry typed', async () => {
    seen.formSiteCode = []
    const root = site(FILES)
    const { form, outcome } = await submission(root, { email: 'a@example.com', age: '30' })
    expect(outcome.status).toBe('ok')
    expect(outcome.status === 'ok' && outcome.queued).toBe(1)
    const context = {
      form,
      values: [
        { fieldAlias: 'email', values: ['a@example.com'] },
        { fieldAlias: 'age', values: ['30'] },
      ],
      entryId: null,
      attempt: 2,
    }
    const deps = { db: db as Db, handlersDir: join(root, 'handlers') }
    expect(await runHandler(form.handlers[0] as never, context, deps)).toEqual({ ok: true })
    expect(seen.formSiteCode).toEqual([{ email: 'a@example.com', age: 30, attempt: 2 }])
    seen.failing = true
    expect(await runHandler(form.handlers[0] as never, context, deps)).toEqual({
      ok: false,
      error: 'The CRM is down',
      retry: true,
    })
  })
})

describe('the compiler', () => {
  const TSCONFIG = JSON.stringify({
    compilerOptions: {
      lib: ['ESNext', 'DOM'],
      target: 'ESNext',
      module: 'Preserve',
      moduleResolution: 'bundler',
      strict: true,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: ['bun'],
    },
    include: ['components', 'schema', 'handlers'],
  })
  const typed = (crm: string) => {
    const local = localSite('form-site-code')
    made.push(local.dir)
    rmSync(join(local.dir, 'schema', 'schema.toml'), { force: true })
    for (const [path, text] of Object.entries({
      'tsconfig.json': TSCONFIG,
      'schema/schema.ts': `import { siteSettings } from '@crombolo/crombolo/schema'\n\nexport const settings = siteSettings({ version: '1.0.0' })\n`,
      ...FILES,
      'handlers/crm.ts': crm,
    })) {
      mkdirSync(dirname(join(local.dir, path)), { recursive: true })
      writeFileSync(join(local.dir, path), text)
    }
    return cli(local, ['types', 'check', '--static'])
  }

  test('passes a handler typed by its form', () => {
    const run = typed(CRM)
    expect(run.code, run.out + run.err).toBe(0)
  }, 120_000)

  test('fails a handler reading a field its form has not got', () => {
    const run = typed(CRM.replace('email: entry.values.email', 'email: entry.values.phone'))
    expect(run.code, run.out + run.err).not.toBe(0)
    expect(run.out).toContain("Property 'phone' does not exist")
  }, 120_000)
})

describe('the designer', () => {
  test('is offered the handlers handlers/ exports, read and not run', () => {
    const root = site({ ...FILES, 'handlers/more/ops.ts': CRM.replaceAll('tellCrm', 'pageOps') })
    expect(siteHandlersIn(join(root, 'handlers'))).toEqual([
      { run: 'crm.ts#tellCrm', name: 'tellCrm' },
      { run: 'more/ops.ts#pageOps', name: 'pageOps' },
    ])
  })

  test("adds one of the site's handlers as a row with no settings", () => {
    const form = { handlers: [{ name: 'tellCrm', type: 'sendEmail', on: 'submit', settings: {} }] }
    const added = addSiteHandler(form, 'crm.ts#tellCrm', 'tellCrm')
    expect(added.handlers[1]).toMatchObject({
      run: 'crm.ts#tellCrm',
      name: 'tellCrm 2',
      on: 'submit',
      settings: {},
    })
  })
})

describe('a bundle', () => {
  test("cannot add a handler type named for the site's own", () => {
    const { problems } = formTypesWith(BUILT_IN_FORM_TYPES, 'crm', {
      handlers: [{ type: 'site', label: 'Site', declared: [] }],
    })
    expect(problems).toEqual([
      'The bundle "crm" adds the handler type "site", which is the site\'s own handlers\' (story 503).',
    ])
  })
})
