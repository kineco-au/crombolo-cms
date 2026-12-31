/**
 * Story 780: no form has a name the remote protocol uses itself. One is refused wherever it could
 * be made, a site that has one does not start, and `crombolo upgrade check --fix` renames it with
 * its entries, and the pages that show it, kept.
 */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { formNameRefusedIn, formNameTaken, siteFormNamed, TAKEN_FORM_NAMES } from '@crombolo/core'
import { FormEntryRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { loadSchemaDirectory, siteFormsIn, withFormKey } from '@crombolo/schema'
import {
  buildBundleFromDirectory,
  describeBootFailure,
  FormNamesError,
  pickOf,
} from '@crombolo/server'
import { type ChangeBundle, loadBundle } from '@crombolo/transfer'
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { createFormEntryRoutes } from '../packages/server/src/remote-form-entries.ts'
import { ADMIN, createServer, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import {
  keepSignIn,
  type LocalSite,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { writeFiles } from './support/schema-files.ts'
import { formFiles } from './support/site-forms.ts'

setDefaultTimeout(180_000)

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.server.close().catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const KEY = '9c4a7d1e-0780-4b2a-9f31-6d8e2c5a7b40'
const asked = (key?: string) => ({
  ...(key ? { key } : {}),
  name: 'Which state',
  fields: [['email', 'email', 'Email']] as Array<[string, 'email', string]>,
})
const STATE = formFiles('state', asked())
const PAGE = {
  'components/content-types/contentPage.type.ts': `import { formPicker, pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { form: { type: formPicker, name: 'Form' } },
})
`,
  'components/content-types/contentPage.tsx': `import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return <main><Form form={model.value('form')} /></main>
}
`,
}

function site(files: Record<string, string>): LocalSite {
  const local = localSite('form-names')
  made.push(local.dir)
  writeFiles(local.dir, files)
  return local
}
const has = (local: LocalSite, path: string) => existsSync(join(local.dir, path))
const read = (local: LocalSite, path: string) => readFileSync(join(local.dir, path), 'utf8')
const formsOf = (local: LocalSite) =>
  siteFormsIn(local.config.componentsDir, loadSchemaDirectory(local.config.schemaDir).set)

describe('the names', () => {
  test('are every word the routes under form-entries/ have of their own', async () => {
    const routes = createFormEntryRoutes({} as never).routes
    const words = routes.entries.flatMap((entry) => {
      const word = 'path' in entry ? /^form-entries\/([a-z-]+)/.exec(String(entry.path))?.[1] : ''
      return word ? [word] : []
    })
    expect(words.sort()).toEqual(['all', 'entry'])
    // The words `answer` takes are typed by the list; these are those it was written for.
    const source = readFileSync('packages/server/src/remote-form-entries.ts', 'utf8')
    const asks = [...source.matchAll(/asks\('([a-z-]+)'\)/g)].map(([, word]) => word as string)
    expect(source.slice(source.indexOf('const asks ='))).not.toMatch(/\bnamed === '/)
    expect([...new Set([...words, ...asks])].sort()).toEqual([...TAKEN_FORM_NAMES])
  })

  test('are told whatever their case, and no others are', () => {
    for (const name of TAKEN_FORM_NAMES) expect(formNameTaken(name.toUpperCase())).toBe(true)
    for (const name of ['states', 'stateForm', 'contactUs']) expect(formNameTaken(name)).toBe(false)
  })

  test('are allowed as a key, where anything else is a UUID', () => {
    const keyed = (key: string) => formsOf(site(formFiles('contactUs', asked(key))))
    expect(keyed('state').forms.map(({ key }) => key)).toEqual(['state'])
    expect(keyed(KEY).problems).toEqual([])
    expect(keyed('states').problems.map(({ message }) => message)).toEqual([
      expect.stringContaining("A form's `key` is a UUID."),
    ])
  })
})

describe('a form of one', () => {
  test('is refused by `forms new`, whatever the case', () => {
    const local = site(STATE)
    rmSync(join(local.dir, 'components/forms/state.tsx'))
    for (const name of ['state', 'Entry', 'all']) {
      const run = cliLive(local, ['forms', 'new', name, '--type', 'stateAnswers'])
      expect(run.code).not.toBe(0)
      expect(run.out + run.err).toContain(`A form cannot be called "${name}"`)
      expect(run.out + run.err).toContain('Choose another name.')
      expect(has(local, `components/forms/${name}.tsx`)).toBe(false)
    }
  })

  test('is named by `components check`, and stops the start and `crombolo upgrade`', async () => {
    const local = site(STATE)
    const checked = cliLive(local, ['components', 'check'])
    expect(checked.code).not.toBe(0)
    expect(checked.out + checked.err).toContain('A form cannot be called "state"')
    const failed = await createServer(local.config).then(
      () => undefined,
      (error) => error,
    )
    expect(failed).toBeInstanceOf(FormNamesError)
    expect(failed.message).toContain('components/forms/state.tsx')
    const said = describeBootFailure(failed, 'site.sqlite')
    expect(said.detail).toContain('components/forms/state.tsx')
    expect(said.remedy).toContain('crombolo upgrade check --fix')
    const upgraded = cliLive(local, ['upgrade'])
    expect(upgraded.code).not.toBe(0)
    expect(upgraded.out + upgraded.err).toContain('components/forms/state.tsx')
  })

  test('is refused where a file is made, saved or renamed in the back office', async () => {
    const local = site({
      ...formFiles('contactUs', asked()),
      'components/forms/default.tsx': 'export default () => null\n',
    })
    const h = await signedInServer({
      eachPublished: true,
      config: { schemaDir: local.config.schemaDir, componentsDir: local.config.componentsDir },
    })
    open.push(h)
    const files = `${V1}/partial-view`
    const content = read(local, 'components/forms/contactUs.tsx')
    const create = await h.post(files, { name: 'State.tsx', parent: { path: '/forms' }, content })
    expect(create.status).toBe(400)
    expect(await create.text()).toContain('A form cannot be called \\"State\\"')
    const rename = await h.put(`${files}/${encodeURIComponent('/forms/contactUs.tsx')}/rename`, {
      name: 'state.tsx',
    })
    expect(rename.status).toBe(400)
    expect(has(local, 'components/forms/contactUs.tsx')).toBe(true)
    expect(has(local, 'components/forms/state.tsx')).toBe(false)
    // What is no form may have the name, until it is made one.
    const plain = await h.post(files, {
      name: 'state.tsx',
      parent: { path: '/forms' },
      content: 'export const states = () => null\n',
    })
    expect(plain.status).toBe(201)
    const save = await h.put(`${files}/${encodeURIComponent('/forms/state.tsx')}`, { content })
    expect(save.status).toBe(400)
    expect(read(local, 'components/forms/state.tsx')).toContain('states')
  })

  test('is not taken from another site, in a bundle or a change', async () => {
    const source = STATE['components/forms/state.tsx'] as string
    expect(formNameRefusedIn('components/forms/a/state.tsx', source)).toContain('"state"')
    expect(formNameRefusedIn('components/shared/forms.tsx', source)).toBeUndefined()
    expect(formNameRefusedIn('components/forms/state.tsx', 'export const a = 1')).toBeUndefined()

    const local = site(STATE)
    const misnamed = await buildBundleFromDirectory(local.dir)
    expect(misnamed.problems.join()).toContain('"state"')
    // One made by a release before, which let it through.
    const other = site(formFiles('stated', asked()))
    const built = await buildBundleFromDirectory(other.dir)
    expect(built.problems).toEqual([])
    const dir = join(local.dir, 'output-bundle')
    for (const { path, text, bytes } of built.files ?? []) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      const named = path.replace('forms/stated.tsx', 'forms/state.tsx')
      writeFileSync(
        join(dir, named),
        path === 'bundle.json'
          ? String(text).replace('forms/stated.tsx', 'forms/state.tsx')
          : (text ?? bytes ?? ''),
      )
    }
    expect(loadBundle(dir).problems.map(({ message }) => message)).toContainEqual(
      expect.stringContaining('components/forms/state.tsx, a name Crombolo uses itself'),
    )

    const change = (after: string | null) =>
      ({
        key: KEY,
        name: 'Spring',
        kind: 'merge',
        madeBy: 'Ada',
        createdAt: '2026-12-01T00:00:00.000Z',
        source: 'elsewhere',
        depends: [],
        pages: [],
        files: [
          {
            path: 'components/forms/state.tsx',
            kind: 'component',
            class: 'additive',
            before: after === null ? source : null,
            after,
            lastChange: null,
          },
        ],
        media: [],
      }) as unknown as ChangeBundle
    const unpacked = async (after: string | null) => {
      const file = join(local.dir, 'change.tgz')
      writeFileSync(file, packChange(change(after), new Map()))
      return unpackChange(file)
    }
    await expect(unpacked(source)).rejects.toThrow('components/forms/state.tsx')
    expect((await unpacked(null)).change.files).toHaveLength(1)
  })
})

describe('`crombolo upgrade check --fix`', () => {
  test('renames it with what imports it, its old name its key, and changes nothing again', () => {
    const local = site({
      ...STATE,
      'components/forms/stateForm.tsx': 'export const taken = 1\n',
      ...formFiles('Retry', asked(KEY)),
      'components/shared/box.tsx': `import { State } from '../forms/state.tsx'
import { Retry as Again } from '../forms/Retry.tsx'

export const Box = () => <div><State /><Again /></div>
`,
      'components/shared/late.ts': "export const late = () => import('../forms/Retry.tsx')\n",
    })
    const found = cliLive(local, ['upgrade', 'check'])
    expect(found.code, found.err).toBe(0)
    expect(found.out).toContain('components/forms/state.tsx: components/forms/stateForm2.tsx')
    expect(has(local, 'components/forms/state.tsx')).toBe(true)

    const fixed = cliLive(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(fixed.code, fixed.err).toBe(0)
    const { formNames } = JSON.parse(fixed.out)
    expect(formNames.renamed.sort()).toEqual([
      'components/forms/RetryForm.tsx',
      'components/forms/stateForm2.tsx',
    ])
    expect(has(local, 'components/forms/state.tsx')).toBe(false)
    const state = read(local, 'components/forms/stateForm2.tsx')
    expect(state).toContain("key: 'state'")
    expect(state).toContain('export const StateForm2 = defineForm(')
    // One with a key keeps it, and one imported as a whole keeps what it exports.
    const retry = read(local, 'components/forms/RetryForm.tsx')
    expect(retry).toContain(`key: '${KEY}'`)
    expect(retry).toContain('export const Retry = defineForm(')
    const box = read(local, 'components/shared/box.tsx')
    expect(box).toContain("import { StateForm2 as State } from '../forms/stateForm2.tsx'")
    expect(box).toContain("import { Retry as Again } from '../forms/RetryForm.tsx'")
    expect(read(local, 'components/shared/late.ts')).toContain("import('../forms/RetryForm.tsx')")
    expect(formsOf(local).problems).toEqual([])

    const again = cliLive(local, ['upgrade', 'check', '--fix', '-o', 'json'])
    expect(again.code, again.err).toBe(0)
    expect(JSON.parse(again.out).formNames).toBeNull()
  })

  test('leaves one it cannot read, saying what to write', () => {
    const local = site({
      ...STATE,
      'components/forms/state.tsx': (STATE['components/forms/state.tsx'] as string).replace(
        'export const State =',
        'export default',
      ),
    })
    const run = cliLive(local, ['upgrade', 'check', '--fix'])
    expect(run.code).toBe(21)
    expect(run.out).toContain('left     components/forms/state.tsx')
    expect(run.out).toContain("write `key: 'state'`")
    expect(has(local, 'components/forms/state.tsx')).toBe(true)
  })

  test('writes the key in a definition of several lines, and beside what is there', () => {
    const lines = "export const State = defineForm({\n  name: 'S',\n  type: a,\n})\n"
    expect(withFormKey(lines, 'state', 'state')).toBe(
      "export const State = defineForm({\n  key: 'state',\n  name: 'S',\n  type: a,\n})\n",
    )
    const keyed = `export const State = defineForm({ key: '${KEY}', name: 'S', type: a })\n`
    expect(withFormKey(keyed, 'state', 'state')).toBe(keyed)
  })

  test('changes nothing while an open workspace changes one', async () => {
    const local = site({
      'crombolo.config.ts': 'export default { workspaces: true }\n',
      ...formFiles('contactUs', asked()),
    })
    expect(cliLive(local, ['types', 'sync']).code).toBe(0)
    await keepSignIn(local, await sessionFor(local, ADMIN.username))
    const opened = cliLive(local, ['workspace', 'open', 'Spring'], {
      CROMBOLO_CLI_ACCESS: 'sign-in',
    })
    expect(opened.code, opened.err).toBe(0)
    await withSiteDb(local, async (db) => {
      const [space] = await new WorkspaceRepository(db).all()
      await new WorkspaceFileRepository(db).write(
        space?.id as number,
        'components/forms/state.tsx',
        STATE['components/forms/state.tsx'] as string,
        'additive',
      )
    })
    writeFiles(local.dir, STATE)
    const run = cliLive(local, ['upgrade', 'check', '--fix'])
    expect(run.code, run.out).toBe(21)
    expect(run.out).toContain('the workspace "Spring" changes components/forms/state.tsx')
    expect(run.out).toContain('Nothing was changed')
    expect(has(local, 'components/forms/state.tsx')).toBe(true)
  })

  test('keeps its entries, the pages that show it and an app that asks for it', async () => {
    const local = site({ ...STATE, ...PAGE })
    const entry = (email: string, formAlias: string) => ({
      formKey: 'state',
      formAlias,
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'email', values: [email] }],
    })
    expect(cliLive(local, ['types', 'sync']).code).toBe(0)
    await withSiteDb(local, (db) =>
      new FormEntryRepository(db).create(entry('before@x.test', 'state')),
    )
    const fixed = cliLive(local, ['upgrade', 'check', '--fix'])
    expect(fixed.code, fixed.out + fixed.err).toBe(0)

    const { forms } = formsOf(local)
    expect(forms.map(({ alias, key }) => [alias, key])).toEqual([['stateForm', 'state']])
    expect(siteFormNamed({ forms }, 'state')?.alias).toBe('stateForm')
    expect(pickOf(forms, 'state')).toBe('state')
    expect(pickOf(forms, 'stateForm')).toBe('state')

    await keepSignIn(local, await sessionFor(local, ADMIN.username))
    const run = (...args: string[]) => {
      const done = cliLive(local, [...args, '-o', 'json'], { CROMBOLO_CLI_ACCESS: 'sign-in' })
      expect(done.code, done.err + done.out).toBe(0)
      return JSON.parse(done.out)
    }
    // A picker holds what it held before: the old name.
    run('content', 'new', '/Contact', '--type', 'contentPage', '--set', 'form=state')
    run('content', 'publish', '/Contact')

    const h = await serveSite(local, {}, {}, { eachPublished: true })
    open.push(h)
    const page = await h.server.fetch(new Request(`${ORIGIN}/contact`))
    const root = page.status === 200 ? page : await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(await root.text()).toContain('name="email"')
    await new FormEntryRepository(h.server.db).create(entry('after@x.test', 'stateForm'))
    await h.server.close()
    open.length = 0

    const listed = run('entries', 'list', 'stateForm')
    expect(listed.total).toBe(2)
    expect(run('entries', 'list').items.map((one: { formName: string }) => one.formName)).toEqual([
      'Which state',
      'Which state',
    ])
  })
})
