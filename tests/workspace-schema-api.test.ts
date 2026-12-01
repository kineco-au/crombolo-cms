/**
 * Story 376: a workspace's types over HTTP. With the `Crombolo-Workspace` header a
 * type or data type is read and saved in the workspace's own copy, taken from
 * Shared's files as it opened; its pages use it; a merge brings its files into
 * Shared, three ways, before its pages; "update from Shared" brings Shared's
 * later changes in; and every type and data-type operation is classified.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  WORKSPACE_OPERATIONS,
  WORKSPACE_REFUSALS,
  WORKSPACE_SHARED_SCHEMA_READS,
} from '@crombolo/api-management/domain'
import { listOperations, loadSpec } from '@crombolo/contracts'
import { ComponentRepository, ContentTypeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'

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

const PAGE_TOML = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
components = ["page"]
default-component = "page"

[[property]]
alias = "title"
name = "Title"
type = "textstring"

[[property]]
alias = "summary"
name = "Summary"
type = "textstring"
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

type TypeModel = { properties: Array<Record<string, unknown>> } & Record<string, unknown>

async function site(options: { writable?: boolean; remote?: boolean } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-schema-api-'))
  dirs.push(root)
  const schemaDir = join(root, 'schema')
  for (const dir of ['schema/content-types', 'components'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(schemaDir, 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
  writeFileSync(join(schemaDir, 'content-types', 'page.toml'), PAGE_TOML)
  writeFileSync(join(root, 'components', 'page.tsx'), 'export default () => <main />\n')
  const h = await signedInServer({
    config: {
      schemaDir,
      componentsDir: join(root, 'components'),
      schemaWritable: options.writable ?? true,
      workspaces: true,
      ...(options.remote
        ? {
            remote: {
              enabled: true,
              environment: 'production',
              protected: false,
              approvals: false,
              maxUploadBytes: 1024 ** 2,
            },
          }
        : {}),
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('page'))?.key as string
  const componentKey = (await new ComponentRepository(db).byAlias('page'))?.key as string
  // An error the handler throws is answered 500, as the served site answers it.
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h
      .call(path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      .catch((error: unknown) => new Response(String(error), { status: 500 }))
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const readType = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document-type/${key}`, undefined, workspace)
    return response.status === 200 ? ((await response.json()) as TypeModel) : undefined
  }
  /** The type with a property added, as the back office sends it. */
  const withProperty = (type: TypeModel, alias: string, name: string): TypeModel => ({
    ...type,
    properties: [
      ...type.properties,
      {
        ...(type.properties[0] as Record<string, unknown>),
        id: crypto.randomUUID(),
        alias,
        name,
        sortOrder: type.properties.length,
      },
    ],
  })
  const aliases = (type: TypeModel | undefined) => type?.properties.map((p) => p.alias)
  const page = async (
    name: string,
    values: Record<string, string>,
    workspace?: string,
    type = typeKey,
  ) => {
    const created = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: type },
        template: { id: componentKey },
        parent: null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  /** A type made from Page's model with no properties, in a workspace when one is named. */
  const makeType = async (alias: string, workspace?: string, more: Partial<TypeModel> = {}) => {
    const model = (await readType(typeKey, workspace)) as TypeModel
    const key = crypto.randomUUID()
    const made = await send(
      'POST',
      `${V1}/document-type`,
      {
        ...model,
        id: key,
        alias,
        name: alias[0]?.toUpperCase() + alias.slice(1),
        properties: [],
        containers: [],
        ...more,
      },
      workspace,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    return key
  }
  /** What a refused merge says stands in its way: the whole answer when it is no JSON. */
  const blockers = async (response: Response): Promise<string[]> => {
    const text = await response.text()
    try {
      return (JSON.parse(text) as { blockers?: string[] }).blockers ?? []
    } catch {
      return [text]
    }
  }
  const valuesOf = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const body = (await response.json()) as { values: Array<{ alias: string; value: unknown }> }
    return Object.fromEntries(body.values.map((v) => [v.alias, v.value]))
  }
  const pageFile = () => readFileSync(join(schemaDir, 'content-types', 'page.toml'), 'utf8')
  return {
    h,
    db,
    schemaDir,
    typeKey,
    send,
    opened,
    readType,
    withProperty,
    aliases,
    page,
    makeType,
    blockers,
    valuesOf,
    pageFile,
  }
}

describe(`a workspace's types over HTTP (${dialectUnderTest})`, () => {
  test('a type saved with the header is the workspace’s, filled in on its pages, and merged with them', async () => {
    const { send, opened, readType, withProperty, aliases, typeKey, page, valuesOf, pageFile } =
      await site()
    const fileBefore = pageFile()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const saved = await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      withProperty(own, 'subtitle', 'Subtitle'),
      sale.key,
    )
    expect(saved.status).toBe(200)
    expect(aliases(await readType(typeKey, sale.key))).toEqual(['title', 'summary', 'subtitle'])
    expect(aliases(await readType(typeKey))).toEqual(['title', 'summary'])
    expect(pageFile()).toBe(fileBefore)

    const files = await (await send('GET', `${WORKSPACES}/${sale.key}/files`)).json()
    expect(files).toMatchObject({
      changes: [{ path: 'content-types/page.toml', class: 'additive' }],
      conflicts: [],
    })

    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const document = (await (
      await send('GET', `${V1}/document/${home}`, undefined, sale.key)
    ).json()) as Record<string, unknown>
    const put = await send(
      'PUT',
      `${V1}/document/${home}`,
      {
        ...document,
        values: [
          { alias: 'title', culture: null, segment: null, value: 'Welcome' },
          { alias: 'summary', culture: null, segment: null, value: 'Hello' },
          { alias: 'subtitle', culture: null, segment: null, value: 'Spring' },
        ],
      },
      sale.key,
    )
    expect(put.status).toBe(200)
    expect(await valuesOf(home, sale.key)).toMatchObject({ subtitle: 'Spring' })
    expect(await valuesOf(home)).not.toHaveProperty('subtitle')

    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(merged.status).toBe(200)
    expect(aliases(await readType(typeKey))).toEqual(['title', 'summary', 'subtitle'])
    expect(pageFile()).toContain('alias = "subtitle"')
    expect(await valuesOf(home)).toMatchObject({ subtitle: 'Spring' })
  })

  test('a type made in the workspace, with a page of it, arrives in Shared at merge', async () => {
    const { db, send, opened, readType, typeKey, schemaDir } = await site()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const articleKey = crypto.randomUUID()
    const made = await send(
      'POST',
      `${V1}/document-type`,
      { ...own, id: articleKey, alias: 'article', name: 'Article', properties: [], containers: [] },
      sale.key,
    )
    expect(made.status).toBe(201)
    expect(await readType(articleKey, sale.key)).toBeDefined()
    expect(await readType(articleKey)).toBeUndefined()
    const componentKey = (await new ComponentRepository(db).byAlias('page'))?.key as string
    const news = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: articleKey },
        template: { id: componentKey },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'News' }],
      },
      sale.key,
    )
    expect(news.status).toBe(201)
    const newsKey = news.headers.get('umb-generated-resource') as string

    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(await readType(articleKey)).toBeDefined()
    expect(existsSync(join(schemaDir, 'content-types', 'article.toml'))).toBe(true)
    const read = await send('GET', `${V1}/document/${newsKey}`)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { documentType: { id: string } }).documentType.id).toBe(
      articleKey,
    )
  })

  test('a type made in the workspace, with a page of it, is discarded with it (story 434)', async () => {
    const { db, send, opened, readType, typeKey } = await site()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const articleKey = crypto.randomUUID()
    const made = await send(
      'POST',
      `${V1}/document-type`,
      { ...own, id: articleKey, alias: 'article', name: 'Article', properties: [], containers: [] },
      sale.key,
    )
    expect(made.status).toBe(201)
    const componentKey = (await new ComponentRepository(db).byAlias('page'))?.key as string
    const news = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: articleKey },
        template: { id: componentKey },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'News' }],
      },
      sale.key,
    )
    expect(news.status).toBe(201)
    const newsKey = news.headers.get('umb-generated-resource') as string

    const discarded = await send('DELETE', `${WORKSPACES}/${sale.key}`)
    expect(discarded.status, await discarded.clone().text()).toBe(204)
    // Nothing of it stays, so the same keys can be made again elsewhere.
    const left = await db.q
      .selectFrom('node')
      .select('unique_id')
      .where('unique_id', 'in', [articleKey, newsKey])
      .execute()
    expect(left).toEqual([])
  })

  test('the same lines changed in Shared are a conflict, answered in the workspace', async () => {
    const { db, send, opened, readType, typeKey, pageFile } = await site()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    expect(
      (await send('PUT', `${V1}/document-type/${typeKey}`, { ...own, name: 'Sale page' }, sale.key))
        .status,
    ).toBe(200)
    const shared = (await readType(typeKey)) as TypeModel
    expect(
      (await send('PUT', `${V1}/document-type/${typeKey}`, { ...shared, name: 'Plain page' }))
        .status,
    ).toBe(200)
    // Story 400: the workspace hears that Shared has come into conflict with it.
    const conflicted = await db.q
      .selectFrom('content_event')
      .select('facts')
      .where('kind', '=', 'workspace-conflicted')
      .execute()
    expect(conflicted.map((e) => JSON.parse(String(e.facts)).webhook)).toEqual([
      expect.objectContaining({
        key: sale.key,
        items: [{ kind: 'file', path: 'content-types/page.toml', name: 'content-types/page.toml' }],
      }),
    ])

    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { blockers: string[] }).blockers).toEqual([
      'The definition content-types/page.toml was changed in both the workspace and Shared.',
    ])
    const answered = await send('POST', `${WORKSPACES}/${sale.key}/files/resolve`, {
      path: 'content-types/page.toml',
      side: 'mine',
    })
    expect(answered.status).toBe(200)
    expect((await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})).status).toBe(200)
    expect(pageFile()).toContain('name = "Sale page"')
  })

  test('update from Shared brings Shared’s later change into the workspace', async () => {
    const { send, opened, readType, withProperty, aliases, typeKey } = await site()
    const sale = await opened('Spring sale')
    // Its first change builds its types from its copy; from then on they are frozen.
    const own = (await readType(typeKey, sale.key)) as TypeModel
    expect(
      (await send('PUT', `${V1}/document-type/${typeKey}`, { ...own, icon: 'icon-star' }, sale.key))
        .status,
    ).toBe(200)
    const shared = (await readType(typeKey)) as TypeModel
    expect(
      (await send('PUT', `${V1}/document-type/${typeKey}`, withProperty(shared, 'intro', 'Intro')))
        .status,
    ).toBe(200)
    expect(aliases(await readType(typeKey, sale.key))).toEqual(['title', 'summary'])
    const update = await send('POST', `${WORKSPACES}/${sale.key}/update`)
    expect(update.status).toBe(200)
    expect(aliases(await readType(typeKey, sale.key))).toEqual(['title', 'summary', 'intro'])
    expect((await readType(typeKey, sale.key))?.icon).toBe('icon-star')
  })

  test('discarding leaves Shared’s types and files as they were', async () => {
    const { send, opened, readType, withProperty, aliases, typeKey, pageFile } = await site()
    const fileBefore = pageFile()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      withProperty(own, 'extra', 'Extra'),
      sale.key,
    )
    expect((await send('DELETE', `${WORKSPACES}/${sale.key}`)).status).toBe(204)
    expect(aliases(await readType(typeKey))).toEqual(['title', 'summary'])
    expect(pageFile()).toBe(fileBefore)
  })

  test('where the site’s files are read-only, a type is not saved in a workspace', async () => {
    const { send, opened, readType, withProperty, typeKey } = await site({ writable: false })
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const saved = await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      withProperty(own, 'subtitle', 'Subtitle'),
      sale.key,
    )
    expect(saved.status).toBe(409)
  })
})

describe(`a merge that removes or loses (${dialectUnderTest})`, () => {
  test('a property removed is accepted by name first, and its values are kept to come back', async () => {
    const { db, send, opened, readType, aliases, typeKey, page, valuesOf } = await site()
    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const without = { ...own, properties: own.properties.filter((p) => p.alias !== 'summary') }
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, without, sale.key)).status).toBe(
      200,
    )

    const preview = (await (await send('GET', `${WORKSPACES}/${sale.key}/merge`)).json()) as {
      files: { items: Array<{ id: string; class: string; accept: boolean }> }
    }
    expect(preview.files.items).toEqual([
      expect.objectContaining({
        id: 'property-retired:page.summary',
        class: 'additive',
        accept: true,
      }),
    ])
    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { blockers: string[] }).blockers[0]).toContain(
      'Accept "property-retired:page.summary"',
    )
    expect(
      (await send('POST', `${WORKSPACES}/${sale.key}/merge`, { accept: ['property-retired'] }))
        .status,
    ).toBe(200)
    expect(aliases(await readType(typeKey))).toEqual(['title'])
    expect(await valuesOf(home)).not.toHaveProperty('summary')
    // Retired, not lost: its values are still there, and come back with it.
    const kept = await db.q
      .selectFrom('property_type')
      .select('retired_at')
      .where('alias', '=', 'summary')
      .where('origin_key', 'is', null)
      .execute()
    expect(kept[0]?.retired_at).not.toBeNull()
  })

  test('an editor changed on a property pages use says how many pages hold a value', async () => {
    const { send, opened, readType, typeKey, page } = await site()
    await page('Home', { title: 'Welcome', summary: 'Hello' })
    await page('About', { title: 'About', summary: 'Us' })
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const textarea = (
      (await (
        await send('GET', `${V1}/filter/data-type?editorAlias=Umbraco.TextArea&take=1`)
      ).json()) as {
        items: Array<{ id: string }>
      }
    ).items[0]?.id as string
    const changed = {
      ...own,
      properties: own.properties.map((p) =>
        p.alias === 'summary' ? { ...p, dataType: { id: textarea } } : p,
      ),
    }
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, changed, sale.key)).status).toBe(
      200,
    )
    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status).toBe(409)
    const blockers = ((await refused.json()) as { blockers: string[] }).blockers
    expect(blockers.join(' ')).toContain('2 page(s) hold a value for it.')
  })
  test('a property Shared removed keeps the workspace’s values until accepted by name', async () => {
    const { send, opened, readType, typeKey, page, blockers, valuesOf } = await site()
    const home = await page('Home', { title: 'Welcome', summary: 'Hello' })
    const sale = await opened('Spring sale')
    const document = (await (
      await send('GET', `${V1}/document/${home}`, undefined, sale.key)
    ).json()) as Record<string, unknown>
    const edited = await send(
      'PUT',
      `${V1}/document/${home}`,
      {
        ...document,
        values: [
          { alias: 'title', culture: null, segment: null, value: 'Welcome' },
          { alias: 'summary', culture: null, segment: null, value: 'Spring offers' },
        ],
      },
      sale.key,
    )
    expect(edited.status).toBe(200)
    const shared = (await readType(typeKey)) as TypeModel
    const without = {
      ...shared,
      properties: shared.properties.filter((p) => p.alias !== 'summary'),
    }
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, without)).status).toBe(200)

    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(refused.status, 'the merge drops "Spring offers" without asking').toBe(409)
    expect((await blockers(refused)).join(' ')).toMatch(/summary/i)

    // Accepted, it goes ahead, and the value comes back with the property.
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {
      accept: ['value-on-removed-property'],
    })
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await valuesOf(home)).not.toHaveProperty('summary')
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, shared)).status).toBe(200)
    expect(await valuesOf(home)).toMatchObject({ summary: 'Spring offers' })
  })

  test('a property Shared removed that the workspace redefined is not merged', async () => {
    const { send, opened, readType, typeKey, blockers } = await site()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    const renamed = {
      ...own,
      properties: own.properties.map((p) =>
        p.alias === 'summary' ? { ...p, name: 'Abstract', description: 'A line or two' } : p,
      ),
    }
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, renamed, sale.key)).status).toBe(
      200,
    )
    const shared = (await readType(typeKey)) as TypeModel
    const without = {
      ...shared,
      properties: shared.properties.filter((p) => p.alias !== 'summary'),
    }
    expect((await send('PUT', `${V1}/document-type/${typeKey}`, without)).status).toBe(200)

    const refused = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {
      accept: ['property-retired', 'value-on-removed-property'],
    })
    expect(refused.status, await refused.clone().text()).toBe(409)
    expect(await blockers(refused)).toEqual([
      'The definition content-types/page.toml was changed in both the workspace and Shared.',
    ])
  })
})

describe(`a Shared delete of a type a workspace changed (${dialectUnderTest})`, () => {
  test('is refused, naming no workspace; forced, the workspace must settle it at merge', async () => {
    const { send, opened, readType, withProperty, typeKey } = await site()
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      withProperty(own, 'extra', 'Extra'),
      sale.key,
    )

    const refused = await send('DELETE', `${V1}/document-type/${typeKey}`)
    expect(refused.status).toBe(409)
    expect(JSON.stringify(await refused.json())).not.toContain('Spring sale')
    expect(await readType(typeKey)).toBeDefined()

    expect((await send('DELETE', `${V1}/document-type/${typeKey}?force=true`)).status).toBe(200)
    const merge = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(merge.status).toBe(409)
    expect(((await merge.json()) as { blockers: string[] }).blockers).toEqual([
      'The definition content-types/page.toml was changed in both the workspace and Shared.',
    ])
  })
  test('is refused the same way from the command line and by another workspace’s merge', async () => {
    const { h, send, opened, readType, withProperty, typeKey, blockers } = await site({
      remote: true,
    })
    const sale = await opened('Spring sale')
    const own = (await readType(typeKey, sale.key)) as TypeModel
    await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      withProperty(own, 'extra', 'Extra'),
      sale.key,
    )

    const fromCli = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
        method: 'POST',
        headers: { cookie: h.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({ edits: { 'content-types/page.toml': null } }),
      }),
    )
    const rebrand = await opened('Rebrand')
    expect(
      (await send('DELETE', `${V1}/document-type/${typeKey}`, undefined, rebrand.key)).status,
    ).toBe(200)
    const byMerge = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {
      accept: ['type-retired'],
    })
    const said = (await blockers(byMerge.clone())).join(' ')
    expect(
      { fromCli: fromCli.status, byMerge: byMerge.status, type: (await readType(typeKey))?.alias },
      `${await fromCli.clone().text()} | ${await byMerge.clone().text()}`,
    ).toEqual({ fromCli: 409, byMerge: 409, type: 'page' })
    expect(said).not.toContain('Spring sale')
    expect(await fromCli.json()).toMatchObject({
      code: 'in-workspace',
      items: ['content-types/page.toml'],
    })

    // An administrator removes it anyway, as a forced delete does.
    const forced = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
        method: 'POST',
        headers: { cookie: h.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({ edits: { 'content-types/page.toml': null }, force: true }),
      }),
    )
    expect(forced.status, await forced.clone().text()).toBe(200)
  })

  test('a data type a workspace changed is refused, naming no workspace', async () => {
    const { send, opened } = await site()
    const made = await send('POST', `${V1}/data-type`, {
      name: 'Big Text',
      editorAlias: 'Umbraco.TextArea',
      editorUiAlias: 'Umb.PropertyEditorUi.TextArea',
      values: [],
      parent: null,
    })
    expect(made.status).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const sale = await opened('Spring sale')
    const own = (await (
      await send('GET', `${V1}/data-type/${key}`, undefined, sale.key)
    ).json()) as Record<string, unknown>
    const saved = await send(
      'PUT',
      `${V1}/data-type/${key}`,
      { ...own, name: 'Bigger Text' },
      sale.key,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)

    const refused = await send('DELETE', `${V1}/data-type/${key}`)
    expect(refused.status, await refused.clone().text()).toBe(409)
    const body = await refused.json()
    expect(body).toMatchObject({ operationStatus: 'InWorkspace' })
    expect(JSON.stringify(body)).not.toContain('Spring sale')
    expect((await send('GET', `${V1}/data-type/${key}`)).status).toBe(200)
    expect((await send('DELETE', `${V1}/data-type/${key}?force=true`)).status).toBe(200)
  })
})

describe(`a merge Shared's definitions refuse (${dialectUnderTest})`, () => {
  test('answers 409 naming why, rehearsed or not, and writes nothing', async () => {
    const { send, opened, makeType, readType, typeKey, blockers, schemaDir } = await site()
    const sale = await opened('Spring sale')
    const article = await makeType('article', sale.key, {
      allowedDocumentTypes: [{ documentType: { id: typeKey }, sortOrder: 0 }],
    })
    // Shared removes the type the workspace's new type allows beneath it.
    expect((await send('DELETE', `${V1}/document-type/${typeKey}`)).status).toBe(200)

    const rehearsed = await send('POST', `${WORKSPACES}/${sale.key}/merge`, { rehearse: true })
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    const outcome = {
      rehearsed: rehearsed.status,
      merged: merged.status,
      says: [...(await blockers(rehearsed.clone())), ...(await blockers(merged.clone()))].join(' '),
    }
    expect(outcome, await merged.clone().text()).toMatchObject({
      rehearsed: 409,
      merged: 409,
      says: expect.stringContaining('page'),
    })
    expect(await readType(article)).toBeUndefined()
    expect(existsSync(join(schemaDir, 'content-types', 'article.toml'))).toBe(false)
  })
})

describe(`a Shared delete of a type pages are made of (${dialectUnderTest})`, () => {
  test('is refused with a reason, whether its pages are in Shared or only in a workspace', async () => {
    const { send, opened, makeType, page, readType } = await site()
    const article = await makeType('article')
    const sale = await opened('Spring sale')
    await page('News', {}, sale.key, article)
    const inWorkspace = await send('DELETE', `${V1}/document-type/${article}`)

    const notice = await makeType('notice')
    await page('Closed', {}, undefined, notice)
    const inShared = await send('DELETE', `${V1}/document-type/${notice}`)

    expect(
      {
        inWorkspace: inWorkspace.status,
        inShared: inShared.status,
        article: (await readType(article))?.alias,
        notice: (await readType(notice))?.alias,
      },
      `${await inWorkspace.clone().text()} | ${await inShared.clone().text()}`,
    ).toEqual({ inWorkspace: 409, inShared: 409, article: 'article', notice: 'notice' })
  })
})

describe(`a type deleted in a workspace (${dialectUnderTest})`, () => {
  test('pages of it in Shared refuse its merge, naming them', async () => {
    const { send, opened, typeKey, page, blockers, readType } = await site()
    await page('Home', { title: 'Welcome' })
    const rebrand = await opened('Rebrand')
    const deleted = await send('DELETE', `${V1}/document-type/${typeKey}`, undefined, rebrand.key)
    expect(deleted.status).toBe(200)

    const merged = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {
      accept: ['type-retired'],
    })
    expect(merged.status, await merged.clone().text()).toBe(409)
    expect((await blockers(merged)).join(' ')).toMatch(/"Home"|1 (page|document)/)
    expect(await readType(typeKey)).toBeDefined()
  })

  test('a workspace that changes it after that merge meets a conflict on its definition', async () => {
    const { send, opened, readType, withProperty, typeKey, blockers } = await site()
    const sale = await opened('Spring sale')
    const rebrand = await opened('Rebrand')
    expect(
      (await send('DELETE', `${V1}/document-type/${typeKey}`, undefined, rebrand.key)).status,
    ).toBe(200)
    const gone = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {
      accept: ['type-retired'],
    })
    expect(gone.status, await gone.clone().text()).toBe(200)

    const own = (await readType(typeKey, sale.key)) as TypeModel
    expect(
      (
        await send(
          'PUT',
          `${V1}/document-type/${typeKey}`,
          withProperty(own, 'extra', 'Extra'),
          sale.key,
        )
      ).status,
    ).toBe(200)
    const merged = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(merged.status, await merged.clone().text()).toBe(409)
    expect(await blockers(merged)).toEqual([
      'The definition content-types/page.toml was changed in both the workspace and Shared.',
    ])
  })
})

describe(`the same type made in two workspaces (${dialectUnderTest})`, () => {
  test('the second merge asks for an update from Shared, which joins the two with every value kept', async () => {
    const { send, opened, makeType, readType, typeKey, page, blockers, valuesOf } = await site()
    const template = (await readType(typeKey)) as TypeModel
    const property = (alias: string, sortOrder: number) => ({
      ...(template.properties[0] as Record<string, unknown>),
      id: crypto.randomUUID(),
      alias,
      name: alias,
      container: null,
      sortOrder,
    })
    const sale = await opened('Spring sale')
    const rebrand = await opened('Rebrand')
    const first = await makeType('article', sale.key, {
      properties: [property('title', 0), property('venue', 1)],
    } as Partial<TypeModel>)
    const second = await makeType('article', rebrand.key, {
      properties: [property('title', 0), property('ticketUrl', 1)],
    } as Partial<TypeModel>)
    const news = await page('News', { title: 'News', venue: 'The hall' }, sale.key, first)
    const offers = await page(
      'Offers',
      { title: 'Offers', ticketUrl: 'https://tickets.example' },
      rebrand.key,
      second,
    )

    const one = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(one.status, await one.clone().text()).toBe(200)
    const refused = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {})
    expect(refused.status, await refused.clone().text()).toBe(409)
    expect(await blockers(refused)).toEqual([
      'The definition content-types/article.toml is a type Shared also made, under the same alias. Update the workspace from Shared to join them, then merge.',
    ])

    const updated = await send('POST', `${WORKSPACES}/${rebrand.key}/update`, {})
    expect(updated.status, await updated.clone().text()).toBe(200)
    expect(((await updated.json()) as { conflicts: unknown[] }).conflicts).toEqual([])
    expect(await valuesOf(offers, rebrand.key)).toMatchObject({
      title: 'Offers',
      ticketUrl: 'https://tickets.example',
    })

    const two = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {})
    expect(two.status, await two.clone().text()).toBe(200)
    const read = (await (await send('GET', `${V1}/document/${offers}`)).json()) as {
      documentType: { id: string }
    }
    expect(read.documentType.id).toBe(first)
    expect((await readType(first))?.properties.map((p) => p.alias)).toEqual([
      'title',
      'venue',
      'ticketUrl',
    ])
    expect(await valuesOf(offers)).toMatchObject({
      title: 'Offers',
      ticketUrl: 'https://tickets.example',
    })
    expect(await valuesOf(news)).toMatchObject({ title: 'News', venue: 'The hall' })
  })
})

describe(`a type two workspaces each add a property to (${dialectUnderTest})`, () => {
  test('merges both, though the lines of its file overlap', async () => {
    const { send, opened, readType, withProperty, typeKey } = await site()
    const sale = await opened('Spring sale')
    const rebrand = await opened('Rebrand')
    for (const [workspace, alias] of [
      [sale.key, 'venue'],
      [rebrand.key, 'ticketUrl'],
    ] as const) {
      const own = (await readType(typeKey, workspace)) as TypeModel
      const saved = await send(
        'PUT',
        `${V1}/document-type/${typeKey}`,
        withProperty(own, alias, alias),
        workspace,
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    const one = await send('POST', `${WORKSPACES}/${sale.key}/merge`, {})
    expect(one.status, await one.clone().text()).toBe(200)
    const two = await send('POST', `${WORKSPACES}/${rebrand.key}/merge`, {})
    expect(two.status, await two.clone().text()).toBe(200)
    expect((await readType(typeKey))?.properties.map((p) => p.alias)).toEqual(
      expect.arrayContaining(['venue', 'ticketUrl']),
    )
  })
})

describe('the workspace header on type, data-type and file operations', () => {
  test('is classified for every one', () => {
    const unclassified = listOperations(loadSpec())
      .map((o) => o.operationId)
      .filter((id) =>
        /DocumentType|MediaType|MemberType|DataType|PartialView|Stylesheet|Script|Template|Dictionary|Language|Blueprint/.test(
          id,
        ),
      )
      .filter((id) => id !== 'GetLogViewerMessageTemplate')
      .filter(
        (id) =>
          !WORKSPACE_OPERATIONS.has(id) &&
          !WORKSPACE_REFUSALS.has(id) &&
          !WORKSPACE_SHARED_SCHEMA_READS.has(id),
      )
    expect(unclassified).toEqual([])
  })
})
