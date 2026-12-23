/**
 * Story 392: forms and workflows in a workspace. Their designers, given the workspace,
 * read and write its copy of `components/` (story 527); Main's files and its workflows are left
 * alone until the merge brings them in.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  ContentTypeRepository,
  FormEntryRepository,
  readWorkflows,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { workspaceHeaders } from '../packages/backoffice-host/plugin/workspace-client.js'
import { dialectUnderTest } from './support/db.ts'
import { withFormsBefore } from './support/forms-before.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

withFormsBefore()

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const NEWS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const news = pageType({
  name: 'News',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const CONTACT = `import { form } from '@crombolo/crombolo/schema'

export const contactUs = form({
  key: '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92',
  name: 'Contact us',
  pages: [
    {
      groups: [
        {
          fields: [
            { alias: 'email', type: 'email', caption: 'Email address' },
            { alias: 'note', type: 'longAnswer', caption: 'Note' },
          ],
        },
      ],
    },
  ],
})
`

const SIGN_OFF = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'review', approvers: ['admin'] }],
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const FORMS = `${BACKOFFICE}/crombolo/api/forms`
const WORKFLOWS = `${BACKOFFICE}/crombolo/api/approvals/workflows`

async function site(extra: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-designers-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/news.type.ts': NEWS,
    'components/forms/contactUs.form.ts': CONTACT,
    'components/workflows/signOff.ts': SIGN_OFF,
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      ...extra,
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
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const file = (...path: string[]) => join(root, 'components', ...path)
  return { h, send, opened, file }
}

const JOBS = {
  key: '9c4a7d1e-0002-4b2a-9f31-6d8e2c5a7b92',
  alias: 'jobApplication',
  name: 'Job application',
  pages: [
    {
      groups: [
        {
          columns: 1,
          fields: [{ alias: 'name', type: 'shortAnswer', caption: 'Name', mandatory: true }],
        },
      ],
    },
  ],
}

describe(`the designers in a workspace (${dialectUnderTest})`, () => {
  test('a form saved there is the workspace’s until the merge writes it into Main', async () => {
    const { send, opened, file } = await site()
    const sale = await opened('Spring sale')
    expect((await send('PUT', FORMS, JOBS, sale.key)).status).toBe(200)
    expect(existsSync(file('forms', 'jobApplication.form.ts'))).toBe(false)

    const aliases = async (workspace?: string) =>
      (
        (await (await send('GET', FORMS, undefined, workspace)).json()) as {
          items: Array<{ alias: string }>
        }
      ).items.map((f) => f.alias)
    expect(await aliases(sale.key)).toEqual(['contactUs', 'jobApplication'])
    expect(await aliases()).toEqual(['contactUs'])

    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(readFileSync(file('forms', 'jobApplication.form.ts'), 'utf8')).toContain(
      'export const jobApplication = form(',
    )
  }, 20_000)

  test('a form deleted there stays in Main until the merge', async () => {
    const { send, opened, file } = await site()
    const sale = await opened('Spring sale')
    const removed = await send(
      'DELETE',
      `${FORMS}/9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92`,
      undefined,
      sale.key,
    )
    expect(removed.status).toBe(200)
    expect(existsSync(file('forms', 'contactUs.form.ts'))).toBe(true)
    // Removing a definition loses it, so the merge asks for that to be accepted.
    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(409)
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {
      accept: ['file-removed:components/forms/contactUs.form.ts'],
    })
    expect(merged.status).toBe(200)
    expect(existsSync(file('forms', 'contactUs.form.ts'))).toBe(false)
  }, 20_000)

  test('a workflow is set in Main whatever workspace is named, and in force at once (story 674)', async () => {
    const { h, send, opened, file } = await site()
    const sale = await opened('Spring sale')
    const listed = (await (await send('GET', WORKFLOWS, undefined, sale.key)).json()) as {
      items: Array<Record<string, unknown>>
    }
    const workflow = listed.items.find((w) => w.alias === 'signOff') as Record<string, unknown>
    const saved = await send(
      'PUT',
      `${WORKFLOWS}/signOff`,
      { workflow: { ...workflow, name: 'Careful sign-off' } },
      sale.key,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(readFileSync(file('workflows', 'signOff.ts'), 'utf8')).toContain(
      "name: 'Careful sign-off'",
    )
    expect((await readWorkflows(h.server.db)).map((w) => w.workflow.name)).toEqual([
      'Careful sign-off',
    ])
    const held = await new WorkspaceFileRepository(h.server.db).files(
      (await new WorkspaceRepository(h.server.db).byKey(sale.key))?.id as number,
      'components/workflows/',
    )
    expect([...held.keys()]).toEqual([])
  }, 20_000)
})

describe(`blueprints in a workspace (${dialectUnderTest})`, () => {
  const blueprint = (typeKey: string, name: string) => ({
    documentType: { id: typeKey },
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: name }],
    variants: [{ culture: null, segment: null, name }],
  })
  const setUp = async () => {
    const s = await site()
    const typeKey = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))
      ?.key as string
    const names = async (workspace?: string) =>
      (
        (await (
          await s.send(
            'GET',
            `${V1}/tree/document-blueprint/root?skip=0&take=50`,
            undefined,
            workspace,
          )
        ).json()) as { items: Array<{ name: string }> }
      ).items.map((i) => i.name)
    const made = async (name: string, workspace?: string) => {
      const response = await s.send(
        'POST',
        `${V1}/document-blueprint`,
        blueprint(typeKey, name),
        workspace,
      )
      expect(response.status).toBe(201)
      return response.headers.get('umb-generated-resource') as string
    }
    return { ...s, typeKey, names, made }
  }

  test('one made there is the workspace’s until the merge brings it into Main', async () => {
    const { send, opened, names, made } = await setUp()
    const sale = await opened('Spring sale')
    const key = await made('Sale page', sale.key)
    expect(await names(sale.key)).toEqual(['Sale page'])
    expect(await names()).toEqual([])
    expect((await send('GET', `${V1}/document-blueprint/${key}`)).status).toBe(404)
    expect((await send('GET', `${V1}/document-blueprint/${key}`, undefined, sale.key)).status).toBe(
      200,
    )

    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(await names()).toEqual(['Sale page'])
  }, 20_000)

  test('Main’s, changed or deleted there, stays as it was in Main until the merge', async () => {
    const { send, opened, names, made } = await setUp()
    const plain = await made('Plain page')
    const old = await made('Old page')
    const sale = await opened('Spring sale')
    const renamed = await send(
      'PUT',
      `${V1}/document-blueprint/${plain}`,
      {
        values: [{ alias: 'title', culture: null, segment: null, value: 'Sale' }],
        variants: [{ culture: null, segment: null, name: 'Sale page' }],
      },
      sale.key,
    )
    expect(renamed.status).toBe(200)
    expect(
      (await send('DELETE', `${V1}/document-blueprint/${old}`, undefined, sale.key)).status,
    ).toBe(200)
    expect(await names(sale.key)).toEqual(['Sale page'])
    expect(await names()).toEqual(['Old page', 'Plain page'])

    // A delete is accepted first, as a page's is.
    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(409)
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {
      accept: ['page-deleted'],
    })
    expect(merged.status).toBe(200)
    expect(await names()).toEqual(['Sale page'])
  }, 20_000)

  test('their folders are Main’s', async () => {
    const { send, opened } = await setUp()
    const sale = await opened('Spring sale')
    const refused = await send(
      'POST',
      `${V1}/document-blueprint/folder`,
      { name: 'Sales', parent: null },
      sale.key,
    )
    expect(refused.status).toBe(409)
  })
})

describe(`removing what the site's data holds (${dialectUnderTest})`, () => {
  const blockers = async (response: Response) =>
    ((await response.json()) as { blockers: string[] }).blockers.join(' ')

  test('a form field with entries is accepted first; the entries are kept', async () => {
    const { h, send, opened } = await site()
    await new FormEntryRepository(h.server.db).create({
      formKey: '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92',
      formAlias: 'contactUs',
      culture: null,
      pageKey: null,
      ipHash: null,
      userAgent: null,
      values: [{ fieldAlias: 'note', values: ['Call me'] }],
    })
    const sale = await opened('Spring sale')
    const form = (await (
      await send('GET', `${FORMS}/9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92`, undefined, sale.key)
    ).json()) as {
      definition: { pages: Array<{ groups: Array<{ fields: Array<{ alias: string }> }> }> }
    }
    const definition = form.definition
    for (const page of definition.pages)
      for (const group of page.groups) group.fields = group.fields.filter((f) => f.alias !== 'note')
    expect((await send('PUT', FORMS, definition, sale.key)).status).toBe(200)

    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(409)
    expect(await blockers(refused)).toContain('form-field-entries-orphaned:contactUs.note')
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {
      accept: ['form-field-entries-orphaned'],
    })
    expect(merged.status).toBe(200)
  }, 20_000)

  test('a workflow with a request waiting is accepted first', async () => {
    const { h, send, file } = await site()
    await h.server.db.q
      .insertInto('approval_request')
      .values({
        key: crypto.randomUUID(),
        action: 'publish',
        node_key: crypto.randomUUID(),
        requested_at: new Date().toISOString(),
        requested_by: crypto.randomUUID(),
        state: 'waiting',
        workflow: JSON.stringify({ alias: 'signOff' }),
        workflow_key: 'signOff',
        workflow_version: '1',
      })
      .execute()
    // Story 674: raised as it is deleted in Main, not at a merge.
    const refused = await send('DELETE', `${WORKFLOWS}/signOff`)
    expect(refused.status).toBe(409)
    const said = (await refused.json()) as { findings: Array<{ id: string; says: string }> }
    expect(said.findings.map((f) => f.id)).toEqual(['workflow-requests-withdrawn:signOff'])
    expect(said.findings[0]?.says).toContain('1 requests waiting under it are withdrawn')
    expect(existsSync(file('workflows', 'signOff.ts'))).toBe(true)
    expect(
      (await send('DELETE', `${WORKFLOWS}/signOff`, { accept: ['workflow-requests-withdrawn'] }))
        .status,
    ).toBe(200)
    expect(existsSync(file('workflows', 'signOff.ts'))).toBe(false)
  }, 20_000)

  test('a language with values is accepted first; one without merges as it is', async () => {
    const { h, send, opened } = await site()
    for (const [isoCode, name] of [
      ['da-DK', 'Danish'],
      ['fr-FR', 'French'],
    ])
      expect(
        (
          await send('POST', `${V1}/language`, {
            isoCode,
            name,
            isDefault: false,
            isMandatory: false,
            fallbackIsoCode: null,
          })
        ).status,
      ).toBe(201)
    const news = (await new ContentTypeRepository(h.server.db).byAlias('news'))?.key as string
    const made = await send('POST', `${V1}/document`, {
      documentType: { id: news },
      template: null,
      parent: null,
      values: [{ alias: 'title', culture: 'da-DK', segment: null, value: 'Nyheder' }],
      variants: [{ culture: 'da-DK', segment: null, name: 'Nyheder' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)

    // Story 599: a property shared by all languages from now on says how many items lose text.
    const both = await send('POST', `${V1}/document`, {
      documentType: { id: news },
      template: null,
      parent: null,
      values: [
        { alias: 'title', culture: 'en-US', segment: null, value: 'News' },
        { alias: 'title', culture: 'da-DK', segment: null, value: 'Nyt' },
      ],
      variants: ['en-US', 'da-DK'].map((culture) => ({ culture, segment: null, name: culture })),
    })
    expect(both.status, await both.clone().text()).toBe(201)
    const one = await opened('One title')
    const type = (await (
      await send('GET', `${V1}/document-type/${news}`, undefined, one.key)
    ).json()) as { properties: Array<Record<string, unknown>> }
    const saved = await send(
      'PUT',
      `${V1}/document-type/${news}`,
      { ...type, properties: type.properties.map((p) => ({ ...p, variesByCulture: false })) },
      one.key,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    const asked = await send('POST', `${WORKSPACES}/${one.key}/merge`, {})
    expect(asked.status).toBe(409)
    expect(await asked.text()).toContain("1 item loses another language's text")
    const merged = await send('POST', `${WORKSPACES}/${one.key}/merge`, {
      accept: ['property-made-invariant:news.title'],
    })
    expect(merged.status, await merged.clone().text()).toBe(200)
    const key = both.headers.get('umb-generated-resource')
    const page = (await (await send('GET', `${V1}/document/${key}`)).json()) as {
      values: Array<{ culture: string | null; value: unknown }>
    }
    expect(page.values.map((v) => [v.culture, v.value])).toEqual([[null, 'News']])

    const unused = await opened('No French')
    expect((await send('DELETE', `${V1}/language/fr-FR`, undefined, unused.key)).status).toBe(200)
    expect((await send('POST', `${WORKSPACES}/${unused.key}/merge`, {})).status).toBe(200)

    const used = await opened('No Danish')
    expect((await send('DELETE', `${V1}/language/da-DK`, undefined, used.key)).status).toBe(200)
    const refused = await send('POST', `${WORKSPACES}/${used.key}/merge`, {})
    expect(refused.status).toBe(409)
    expect(await blockers(refused)).toContain('language-values-dropped:da-DK')
  }, 30_000)
})

describe(`a page that varies by language, saved in a workspace (${dialectUnderTest})`, () => {
  test('is saved there again and again, one Main has and one made there', async () => {
    const { h, send, opened } = await site()
    expect(
      (
        await send('POST', `${V1}/language`, {
          isoCode: 'da-DK',
          name: 'Danish',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
    const news = (await new ContentTypeRepository(h.server.db).byAlias('news'))?.key as string
    const make = (name: string, workspace?: string) =>
      send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: news },
          template: null,
          parent: null,
          values: [{ alias: 'title', culture: 'da-DK', segment: null, value: name }],
          variants: [{ culture: 'da-DK', segment: null, name }],
        },
        workspace,
      )
    const shared = await make('Nyheder')
    expect(shared.status, await shared.clone().text()).toBe(201)
    const workspace = await opened('Spring launch')
    const there = await make('Forår', workspace.key)
    expect(there.status, await there.clone().text()).toBe(201)

    for (const [made, last] of [
      [shared, 'Anden'],
      [there, 'Tredje'],
    ] as const) {
      const key = made.headers.get('umb-generated-resource') as string
      for (const name of ['Første', last]) {
        const document = (await (
          await send('GET', `${V1}/document/${key}`, undefined, workspace.key)
        ).json()) as { values: unknown[]; variants: Array<{ culture: string | null }> }
        const saved = await send(
          'PUT',
          `${V1}/document/${key}`,
          {
            ...document,
            values: [{ alias: 'title', culture: 'da-DK', segment: null, value: name }],
            variants: [{ culture: 'da-DK', segment: null, name }],
          },
          workspace.key,
        )
        expect(saved.status, await saved.clone().text()).toBe(200)
      }
      const now = (await (
        await send('GET', `${V1}/document/${key}`, undefined, workspace.key)
      ).json()) as { variants: Array<{ culture: string | null; name: string }> }
      expect(now.variants.find((v) => v.culture === 'da-DK')?.name).toBe(last)
    }
  }, 30_000)
})

describe(`a direct edit in Main (${dialectUnderTest})`, () => {
  test('to a form, a language or a blueprint is recorded as the person’s change; a workflow is not (674)', async () => {
    const { h, send } = await site()
    expect((await send('PUT', FORMS, JOBS)).status).toBe(200)
    const listed = (await (await send('GET', WORKFLOWS)).json()) as {
      items: Array<Record<string, unknown>>
    }
    const workflow = listed.items[0] as Record<string, unknown>
    expect(
      (await send('PUT', `${WORKFLOWS}/signOff`, { workflow: { ...workflow, name: 'Careful' } }))
        .status,
    ).toBe(200)
    const language = {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    }
    expect((await send('POST', `${V1}/language`, language)).status).toBe(201)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    const made = await send('POST', `${V1}/document-blueprint`, {
      documentType: { id: typeKey },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Plain page' }],
    })
    expect(made.status).toBe(201)
    const blueprint = made.headers.get('umb-generated-resource') as string

    const changes = new ChangeRepository(h.server.db)
    const paths: string[] = []
    for (const change of (await changes.list()).items)
      for (const item of await changes.itemsOf(change.id, { pages: true })) paths.push(item.path)
    expect(paths).toEqual(
      expect.arrayContaining(['components/forms/jobApplication.form.ts', 'schema/languages.ts']),
    )
    expect(paths).not.toContain('components/workflows/signOff.ts')
    const pages = await h.server.db.q
      .selectFrom('content_transfer_change')
      .select('node_key')
      .where('node_key', '=', blueprint.toLowerCase())
      .execute()
    expect(pages).toHaveLength(1)
  }, 20_000)
})

describe(`with content locked (${dialectUnderTest})`, () => {
  test('a language, a blueprint, a form and a workflow are read-only, saying why', async () => {
    const { h, send } = await site({ contentEditing: 'locked' })
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    const tries = [
      await send('POST', `${V1}/language`, {
        isoCode: 'da-DK',
        name: 'Danish',
        isDefault: false,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
      await send('POST', `${V1}/document-blueprint`, {
        documentType: { id: typeKey },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Plain page' }],
      }),
      await send('PUT', FORMS, JOBS),
      await send('DELETE', `${WORKFLOWS}/signOff`),
    ]
    expect(tries.map((r) => r.status)).toEqual([409, 409, 409, 409])
    const forms = (await (await send('GET', FORMS)).json()) as { readOnlyBecause: string | null }
    expect(forms.readOnlyBecause).toBe('locked')
    const workflows = (await (await send('GET', WORKFLOWS)).json()) as { editable: boolean }
    expect(workflows.editable).toBe(false)
  })
})

describe('the back office’s designer calls', () => {
  const storage = (value: unknown) => ({
    getItem: () => (value === undefined ? null : JSON.stringify(value)),
    setItem: () => {},
    removeItem: () => {},
  })
  test('carry the tab’s workspace, and none in Main', () => {
    expect(workspaceHeaders(storage({ key: 'abc', name: 'Sale' }))).toEqual({
      'Crombolo-Workspace': 'abc',
    })
    expect(workspaceHeaders(storage({ key: 'shared' }))).toEqual({})
  })
})
