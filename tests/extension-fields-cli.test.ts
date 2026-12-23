/**
 * Story 750: an extension's field in a form's type's file, refused on any other; what the
 * command line says of it, writes and asks first; a save in the type designer; and a bundle that
 * still adds to forms as before 0.109, named by the checks and never started.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DataTypeRepository } from '@crombolo/data'
import { loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import { bootstrapDatabase, retiredFormsOf, validateServerBundles } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { formsRetired } from '../packages/server/src/bundle-fields.ts'
import { retiredFormsIn } from '../packages/server/src/extension-shape.ts'
import { ROOT } from '../scripts/packages.ts'
import { siteDeclaring, stubBundlePackage } from './support/bundles.ts'
import {
  FORMS_EXTENSION,
  type FormsSite,
  formsExtension,
  formsSite,
} from './support/forms-extension.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(120_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const TYPE = 'components/content-types/delivery.type.ts'
const DELIVERY = `import { extensionField, formType, textstring } from '@crombolo/crombolo/schema'

export const delivery = formType({
  name: 'Delivery',
  properties: {
    name: { type: textstring, name: 'Your name', mandatory: true },
    // Where it goes.
    postcode: {
      type: extensionField('acme-forms/postcode', { lookup: false, country: 'AU' }),
      name: 'Postcode',
      mandatory: true,
    },
  },
})
`
const FORM = `import { defineForm } from '@crombolo/crombolo'
import { delivery } from '../content-types/delivery.type.ts'

export const Deliveries = defineForm({ name: 'Deliveries', type: delivery })
`

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})
function files(given: Record<string, string>): string {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'extension-fields-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...given })
  return root
}
const problemsIn = (given: Record<string, string>) => {
  const loaded = loadSchemaDirectory(join(files(given), 'schema'))
  return [...loaded.problems, ...validateSchemaSet(loaded.set)].map((p) => p.message)
}

describe('in a definition', () => {
  test('a form’s type names one, with its settings', () => {
    const { set, problems } = loadSchemaDirectory(join(files({ [TYPE]: DELIVERY }), 'schema'))
    expect(problems).toEqual([])
    expect(validateSchemaSet(set)).toEqual([])
    expect(set.contentTypes.find((t) => t.alias === 'delivery')?.properties[1]).toMatchObject({
      type: 'textstring',
      formField: {
        extension: { name: 'acme-forms/postcode', settings: { lookup: false, country: 'AU' } },
      },
    })
  })

  test.each([
    ['pageType', 'components/content-types/other.type.ts', 'a page type'],
    ['blockType', 'components/content-types/other.type.ts', 'a block type'],
    ['composition', 'components/content-types/other.type.ts', 'a composition'],
    ['memberType', 'schema/member-types/other.type.ts', 'a member type'],
  ])('%s is refused one', (helper, path, noun) => {
    const [message] = problemsIn({
      [path]: `import { extensionField, ${helper} } from '@crombolo/crombolo/schema'

export const other = ${helper}({
  name: 'Other',
  properties: { postcode: { type: extensionField('acme-forms/postcode'), name: 'Postcode' } },
})
`,
    })
    expect(message).toContain("`extensionField` is for a form's type, made with `formType`")
    expect(message).toContain(noun)
  })

  test('what is not written as one is refused', () => {
    const say = (written: string, more = '') =>
      problemsIn({
        [TYPE]: DELIVERY.replace(/extensionField\('acme.*?\}\)/, () => written).replace(
          "name: 'Postcode',",
          `name: 'Postcode',${more}`,
        ),
      }).join('\n')
    expect(say("extensionField('postcode')")).toContain('does not name an extension')
    expect(say('extensionField(country)')).toContain("expected the field's name")
    expect(say("extensionField('acme-forms/postcode', { country: textstring })")).toContain(
      'is a name',
    )
    expect(say("extensionField('acme-forms/postcode', { country: { a: 1 } })")).toContain(
      '"country" is not text',
    )
    expect(say("extensionField('acme-forms/postcode')", ' maxlength: 4,')).toContain(
      'takes no `maxlength` but its own settings',
    )
    expect(say("extensionField<string>('acme-forms/postcode')")).toBe('')
    expect(say('madeUp("x")')).toContain('a call is not allowed')
  })
})

describe('from the command line', () => {
  let site: LocalSite
  const run = (...args: string[]) => cli(site, args)
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, `${args.join(' ')}: ${done.out}${done.err}`).toBe(0)
    return done
  }
  const json = (...args: string[]) => JSON.parse(ok(...args, '-o', 'json').out)
  const written = () => readFileSync(join(site.dir, TYPE), 'utf8')
  const code = (kind: keyof typeof ERROR_KINDS) => ERROR_KINDS[kind].exitCode

  beforeAll(async () => {
    site = localSite(
      'extension-fields-cli',
      siteDeclaring('extension-fields-cli', formsExtension()),
    )
    dirs.push(site.dir)
    writeFiles(site.dir, { [TYPE]: DELIVERY, 'components/forms/deliveries.tsx': FORM })
    writeFileSync(
      join(site.dir, 'crombolo.config.ts'),
      `export default { extensions: { '${FORMS_EXTENSION}': { grant: ['templates', 'http.outbound'], origins: ['https://crm.test'] } } }\n`,
    )
    await (await bootstrapDatabase(site.config)).db.close()
  })

  test('extension show lists its fields, its functions and the forms that use it', () => {
    const { out } = ok('extension', 'show', FORMS_EXTENSION)
    expect(out).toContain(
      'field      acme-forms/postcode  Postcode, string; country (text, required), lookup (boolean), digits (number), zones (list)',
    )
    expect(out).toContain('function   handoff')
    expect(out).toContain('used by    Deliveries (acme-forms/postcode)')
    const said = json('extension', 'show', '@acme/forms')
    expect(said).toMatchObject({
      id: FORMS_EXTENSION,
      unknown: null,
      functions: ['handoff', 'reach'],
    })
    expect(said.fields).toContainEqual({
      name: 'acme-forms/stars',
      label: 'Stars',
      stores: 'number',
      settings: [],
    })
    expect(run('extension', 'show', 'nobody').code).toBe(code('not_found'))
  })

  test('types check takes what is offered, and names what is not', () => {
    const before = written()
    ok('types', 'check', '--static')
    const refused = (from: string, to: string) => {
      writeFileSync(join(site.dir, TYPE), before.replace(from, to))
      const done = run('types', 'check', '--static')
      writeFileSync(join(site.dir, TYPE), before)
      expect(done.code).toBe(20)
      return done.out
    }
    expect(refused('acme-forms/postcode', 'acme-crm/postcode')).toContain(
      'no extension "acme-crm" is installed',
    )
    expect(refused('acme-forms/postcode', 'acme-forms/fax')).toContain(
      'the extension "acme-forms" offers no field "fax"; it offers postcode, stars',
    )
    expect(refused("country: 'AU'", "colour: 'red'")).toContain('has the setting "colour"')
    expect(refused(", country: 'AU'", '')).toContain('needs the setting "country"')
  })

  test('types property adds one with its settings, changes them, and shows it', () => {
    ok(
      'types',
      'property',
      'add',
      'delivery',
      'billing',
      '--type',
      'acme-forms/postcode',
      '--set',
      'country=GB',
      '--set',
      'lookup=yes',
      '--mandatory',
      '--no-apply',
    )
    expect(written()).toContain(
      "type: extensionField('acme-forms/postcode', { country: 'GB', lookup: true }),",
    )
    expect(written()).toContain('// Where it goes.')
    ok(
      'types',
      'property',
      'update',
      'delivery',
      'billing',
      '--set',
      'country=AU',
      '--set',
      'lookup=',
      '--no-apply',
    )
    expect(written()).toContain("extensionField('acme-forms/postcode', { country: 'AU' })")
    expect(ok('types', 'show', 'delivery').out).toContain('acme-forms/postcode')
    expect(
      json('types', 'show', 'delivery').properties.find(
        (p: { alias: string }) => p.alias === 'billing',
      ),
    ).toMatchObject({ dataType: 'acme-forms/postcode' })
    const now = written()
    for (const [args, kind, words] of [
      [['--type', 'acme-forms/fax'], 'refused', 'offers no field "fax"'],
      [['--type', 'acme-crm/fax'], 'refused', 'no extension "acme-crm" is installed'],
      [['--type', 'acme-forms/postcode'], 'refused', 'needs the setting "country"'],
      [['--type', 'Acme/Fax'], 'usage', 'names neither a data type'],
      [['--type', 'textstring', '--set', 'a=b'], 'usage', "--set gives an extension's field"],
    ] as const) {
      const done = run('types', 'property', 'add', 'delivery', 'other', ...args, '--no-apply')
      expect(done.err, args.join(' ')).toContain(words)
      expect(done.code).toBe(code(kind))
    }
    expect(written()).toBe(now)
    // To an ordinary field, which keeps nothing of the extension's.
    ok('types', 'property', 'update', 'delivery', 'billing', '--type', 'textstring', '--no-apply')
    expect(written()).toMatch(
      /billing: \{\s+type: textstring,\s+name: 'Billing',\s+mandatory: true,\s+\}/,
    )
    ok('types', 'property', 'remove', 'delivery', 'billing', '--no-apply')
  })

  test('turning it off and removing it name its forms, and ask', () => {
    const says = 'The form "Deliveries" uses its fields, and takes no more entries without it.'
    for (const args of [
      ['disable', FORMS_EXTENSION],
      ['uninstall', '@acme/forms'],
    ]) {
      const asked = run('extension', ...args)
      expect(asked.code, asked.err).toBe(code('confirmation_required'))
      expect(asked.out + asked.err).toContain(says)
      expect(asked.err).toContain('--yes')
    }
    expect(json('extension', 'disable', FORMS_EXTENSION, '--yes')).toMatchObject({
      on: false,
      forms: [{ alias: 'deliveries', name: 'Deliveries', fields: ['acme-forms/postcode'] }],
    })
    ok('extension', 'enable', FORMS_EXTENSION)
    expect(json('extension', 'uninstall', '@acme/forms', '--yes').forms).toHaveLength(1)
    expect(existsSync(join(site.dir, 'extensions', FORMS_EXTENSION))).toBe(false)
  })
})

describe('on a running site', () => {
  let s: FormsSite
  beforeAll(async () => {
    s = await formsSite(
      {
        'components/content-types/contentPage.tsx': 'export default () => <main />\n',
        [TYPE]: DELIVERY,
        'components/forms/deliveries.tsx': FORM,
      },
      {
        config: {
          cliTokens: true,
          remote: {
            enabled: true,
            environment: 'production',
            protected: false,
            approvals: false,
            maxUploadBytes: 1024 ** 2,
            oidcIssuers: [],
          },
        },
      },
    )
  })
  afterAll(async () => {
    await s?.close()
  })
  const read = () => readFileSync(join(s.root, TYPE), 'utf8')
  const typePath = async () =>
    `${V1}/document-type/${(await new ContentTypeRepository(s.db).byAlias('delivery'))?.key}`

  test('a type saved unchanged in the designer leaves its file as it was', async () => {
    const path = await typePath()
    const type = await s.h.json<{
      properties: Array<{ alias: string; validation: { form: object }; dataType: { id: string } }>
    }>(path)
    expect(type.properties[1]?.validation.form).toEqual({
      extension: { name: 'acme-forms/postcode', settings: { lookup: false, country: 'AU' } },
    })
    const before = read()
    const saved = await s.h.put(path, type)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(read()).toBe(before)
  })

  test('the designer is offered its fields with their settings, and is refused what it does not offer', async () => {
    const { items } = await s.h.json<{ items: Array<{ key: string; alias: string }> }>(
      `${BACKOFFICE}/crombolo/api/site-forms/inputs`,
    )
    expect(items.find((item) => item.key === 'acme-forms/postcode')).toEqual({
      key: 'acme-forms/postcode',
      alias: 'acme-forms/postcode',
      name: 'Postcode',
      input: 'text',
      extension: 'Acme Forms',
      dataType: (await new DataTypeRepository(s.db).byAlias('textstring'))?.key,
      settings: [
        { key: 'country', label: 'Country', kind: 'text', required: true },
        { key: 'lookup', label: 'Offer address lookup', kind: 'boolean' },
        { key: 'digits', label: 'Digits', kind: 'number' },
        { key: 'zones', label: 'Zones', kind: 'list' },
      ],
    } as never)
    const path = await typePath()
    const before = read()
    const type = await s.h.json<{
      properties: Array<{ alias: string; validation: { form: object } }>
    }>(path)
    const as = (form: object) =>
      s.h.put(path, {
        ...type,
        properties: type.properties.map((p) =>
          p.alias === 'postcode' ? { ...p, validation: { ...p.validation, form } } : p,
        ),
      })
    const refused = await as({ extension: { name: 'acme-forms/fax' } })
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('offers no field')
    expect((await as({ extension: { name: 'acme-forms/postcode' } })).status).toBe(400)
    expect(read()).toBe(before)
    expect(
      (await as({ extension: { name: 'acme-forms/postcode', settings: { country: 'GB' } } }))
        .status,
    ).toBe(200)
    expect(read()).toContain("extensionField('acme-forms/postcode', { country: 'GB' })")
    expect(read()).toContain('// Where it goes.')
  })

  test('turned off, its field is still in the designer, as unavailable, and survives a save', async () => {
    const inputs = async () =>
      (
        await s.h.json<{ items: Array<{ key: string }> }>(
          `${BACKOFFICE}/crombolo/api/site-forms/inputs`,
        )
      ).items.filter((item) => item.key.includes('/'))
    const toggle = async (to: 'disable' | 'enable') =>
      expect(
        (await s.h.post(`${BACKOFFICE}/crombolo/api/bundles/${to}`, { id: FORMS_EXTENSION }))
          .status,
      ).toBe(200)
    await toggle('disable')
    try {
      expect(await inputs()).toEqual([
        {
          key: 'acme-forms/postcode',
          alias: 'acme-forms/postcode',
          name: 'acme-forms/postcode',
          input: 'text',
          extension: FORMS_EXTENSION,
          unavailable: true,
          settings: [],
          dataType: (await new DataTypeRepository(s.db).byAlias('textstring'))?.key,
        },
      ] as never)
      const path = await typePath()
      const before = read()
      const type = await s.h.json<object>(path)
      expect((await s.h.put(path, type)).status).toBe(200)
      expect(read()).toBe(before)
    } finally {
      await toggle('enable')
    }
    expect((await inputs()).every((item) => !('unavailable' in item))).toBe(true)
  })

  test('Installed says which forms stop without it, and extension show says the same with --profile', async () => {
    const { items } = await s.h.json<{ items: Array<Record<string, unknown>> }>(
      `${BACKOFFICE}/crombolo/api/bundles/installed`,
    )
    expect(items[0]).toMatchObject({
      id: FORMS_EXTENSION,
      forms: [{ alias: 'deliveries', name: 'Deliveries', fields: ['acme-forms/postcode'] }],
      formsWarning: 'The form "Deliveries" uses its fields, and takes no more entries without it.',
      offers: { functions: ['handoff', 'reach'] },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    try {
      const profiles = join(s.root, 'profiles')
      writeFileSync(profiles, `[prod]\nurl = "http://localhost:${listening.port}"\n`)
      const made = (await (
        await s.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'extensions' })
      ).json()) as { token: string }
      const run = async (...args: string[]) => {
        const proc = Bun.spawn(
          ['bun', BIN, 'extension', ...args, '--profile', 'prod', '-o', 'json'],
          {
            cwd: s.root,
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            env: {
              ...(process.env as Record<string, string>),
              CROMBOLO_PROFILES_FILE: profiles,
              CROMBOLO_TOKEN: made.token,
            },
          },
        )
        const [out, err, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        return { out, err, code }
      }
      const shown = await run('show', FORMS_EXTENSION)
      expect(shown.code, shown.err).toBe(0)
      expect(JSON.parse(shown.out)).toMatchObject({
        functions: ['handoff', 'reach'],
        forms: [{ alias: 'deliveries' }],
        remote: 'prod',
      })
    } finally {
      await listening.stop(true)
    }
  })
})

const BEFORE = `const postcodeField = {
  type: 'postcode', label: 'Postcode', stores: 'string', render: () => '<input>',
}
export const crmHandoff = { type: 'crmHandoff', label: 'CRM', run: async () => ({ ok: true }) }
export const acmeOld = () => ({
  id: 'acme-old', section: 'settings', capabilities: [],
  forms: { fields: [postcodeField], workflows: [crmHandoff, { type: 'mailOut', run() {} }] },
})
`
const SAYS =
  'it declares `forms` (the field "postcode" and the handlers "crmHandoff", "mailOut"), which 0.109.0 took out: declare `fields: { postcode }` and `functions: { crmHandoff, mailOut }` in its place'

describe('a bundle that still declares `forms`', () => {
  const old = (more: object = {}) => ({
    '@acme/old': {
      json: { exports: './index.js', crombolo: { id: 'acme-old', server: 'acmeOld', ...more } },
      files: { 'index.js': BEFORE },
    },
  })

  test('is told what is in it, and what to declare', () => {
    expect(formsRetired({ fields: ['postcode'], handlers: ['crmHandoff', 'mailOut'] })).toContain(
      SAYS,
    )
    expect(formsRetired({ fields: ['postcode'], handlers: [] })).not.toContain('functions')
    expect(retiredFormsOf({ id: 'x' })).toBeUndefined()
    expect(retiredFormsOf({ forms: { handlers: [{ type: 'crm' }] } })).toEqual({
      fields: [],
      handlers: ['crm'],
    })
  })

  test('is named by extension check and upgrade check, and an installed one is not started', async () => {
    const dir = siteDeclaring('extension-forms-before', old())
    const site = localSite('extension-forms-before', dir)
    dirs.push(dir)
    const at = join(dir, 'extensions', 'acme-old', 'node_modules', '@acme', 'old')
    expect(retiredFormsIn(at)).toEqual({
      fields: ['postcode'],
      handlers: ['crmHandoff', 'mailOut'],
    })
    const checked = cli(site, ['extension', 'check', at])
    expect(checked.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(checked.err).toContain(SAYS)
    await (await bootstrapDatabase(site.config)).db.close()
    const upgrade = cli(site, ['upgrade', 'check', '-o', 'json'])
    expect(JSON.parse(upgrade.out)).toMatchObject({
      blocking: false,
      bundleForms: [
        {
          bundle: 'acme-old',
          blocks: false,
          fields: ['postcode'],
          handlers: ['crmHandoff', 'mailOut'],
        },
      ],
    })
    expect(cli(site, ['upgrade', 'check']).out).toContain(SAYS)
    const s = await formsSite(
      { 'components/content-types/contentPage.tsx': 'export default () => <main>Home</main>\n' },
      { packages: old(), config: { extensions: { 'acme-old': { grant: [] } } } },
    )
    try {
      expect(await (await s.h.server.fetch(new Request('http://localhost/'))).text()).toContain(
        'Home',
      )
      const { items } = await s.h.json<{ items: Array<{ couldNotStart?: string }> }>(
        `${BACKOFFICE}/crombolo/api/bundles/installed`,
      )
      expect(items[0]?.couldNotStart).toContain(SAYS)
    } finally {
      await s.close()
    }
  })

  test('imported by the site’s config, refuses the start', () => {
    const bundle = {
      id: 'acme-old',
      section: 'settings',
      capabilities: [],
      forms: { fields: [{ type: 'postcode' }] },
    }
    expect(
      validateServerBundles([bundle as never], [stubBundlePackage('acme-old')], '0.109.0').join(
        '\n',
      ),
    ).toContain('Bundle "acme-old" cannot run here: it declares `forms` (the field "postcode")')
  })
})
