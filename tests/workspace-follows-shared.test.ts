/**
 * Story 558: a save never drops a value without saying so. A workspace reads each type it
 * has not changed as Main has it now, so a property Main gained after it opened takes
 * a value there and keeps it through the merge; a value for a property the type has not is
 * refused, naming it, in Main and in a workspace alike.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS, typeTemplateKey } from '@crombolo/core'
import {
  ContentTypeRepository,
  fileHash,
  SiteFileRepository,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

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

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
  },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const PAGE_FILE = 'components/content-types/contentPage.type.ts'

type TypeModel = { properties: Array<Record<string, unknown>> } & Record<string, unknown>

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-follows-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    [PAGE_FILE]: PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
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
  const readType = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document-type/${key}`, undefined, workspace)
    return response.status === 200 ? ((await response.json()) as TypeModel) : undefined
  }
  const aliases = async (workspace?: string) =>
    (await readType(typeKey, workspace))?.properties.map((p) => p.alias)
  /** Saves Page's type with a property added, in a workspace when one is named. */
  const addProperty = async (alias: string, workspace?: string) => {
    const type = (await readType(typeKey, workspace)) as TypeModel
    const saved = await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      {
        ...type,
        properties: [
          ...type.properties,
          {
            ...(type.properties[0] as Record<string, unknown>),
            id: crypto.randomUUID(),
            alias,
            name: alias,
            sortOrder: type.properties.length,
          },
        ],
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  /** Changes Page's type in a workspace without touching its properties. */
  const restyle = async (workspace: string) => {
    const type = (await readType(typeKey, workspace)) as TypeModel
    const saved = await send(
      'PUT',
      `${V1}/document-type/${typeKey}`,
      { ...type, icon: 'icon-star' },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  /** Makes a type with no properties from Page's model: a workspace's first builds its types. */
  const makeType = async (alias: string, workspace: string) => {
    const model = (await readType(typeKey, workspace)) as TypeModel
    const made = await send(
      'POST',
      `${V1}/document-type`,
      { ...model, id: crypto.randomUUID(), alias, name: alias, properties: [], containers: [] },
      workspace,
    )
    expect(made.status, await made.clone().text()).toBe(201)
  }
  const valuesOf = (values: Record<string, string>) =>
    Object.entries(values).map(([alias, value]) => ({ alias, culture: null, segment: null, value }))
  const create = (name: string, values: Record<string, string>, workspace?: string) =>
    send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: typeKey },
        template: { id: typeTemplateKey(typeKey) },
        parent: null,
        values: valuesOf(values),
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  const page = async (name: string, values: Record<string, string>) => {
    const created = await create(name, values)
    expect(created.status, await created.clone().text()).toBe(201)
    return created.headers.get('umb-generated-resource') as string
  }
  const save = async (key: string, values: Record<string, string>, workspace?: string) => {
    const read = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const document = (await read.json()) as Record<string, unknown>
    return send(
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: valuesOf(values) },
      workspace,
    )
  }
  const read = async (key: string, workspace?: string) => {
    const response = await send('GET', `${V1}/document/${key}`, undefined, workspace)
    const body = (await response.json()) as { values: Array<{ alias: string; value: unknown }> }
    return Object.fromEntries(body.values.map((v) => [v.alias, v.value]))
  }
  const detail = async (response: Response) =>
    ((await response.json()) as { detail?: string }).detail
  const merge = async (key: string) => {
    const merged = await send('POST', `${WORKSPACES}/${key}/merge`, {})
    expect(merged.status, await merged.clone().text()).toBe(200)
  }
  const pageFile = () => readFileSync(join(root, PAGE_FILE), 'utf8')
  return {
    h,
    db,
    root,
    typeKey,
    send,
    opened,
    aliases,
    addProperty,
    restyle,
    makeType,
    create,
    page,
    save,
    read,
    detail,
    merge,
    pageFile,
  }
}

describe(`a workspace follows Main's types (${dialectUnderTest})`, () => {
  test('a property Main adds after a named workspace built its types takes a value there, kept through the merge', async () => {
    const { opened, addProperty, aliases, page, save, read, merge, makeType } = await site()
    const sale = await opened('Spring sale')
    await makeType('article', sale.key)
    await addProperty('intro')
    expect(await aliases(sale.key)).toEqual(['title', 'intro'])

    const home = await page('Home', { title: 'Welcome' })
    const saved = await save(home, { title: 'Welcome', intro: 'Spring' }, sale.key)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await read(home, sale.key)).toMatchObject({ intro: 'Spring' })
    expect(await read(home)).not.toHaveProperty('intro')

    await merge(sale.key)
    expect(await read(home)).toMatchObject({ title: 'Welcome', intro: 'Spring' })
  })

  test('a workspace takes a value for a property merged in from another, and builds its types with it', async () => {
    const { opened, addProperty, aliases, page, save, read, merge, makeType, send } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const publish = (workspace?: string) =>
      send(
        'PUT',
        `${V1}/document/${home}/publish`,
        { publishSchedules: [{ culture: null }] },
        workspace,
      )
    expect((await publish()).status).toBe(200)
    const mine = (await opened('Mine')).key
    expect((await save(home, { title: 'Hello' }, mine)).status).toBe(200)
    const forms = await opened('Forms')
    await addProperty('enquiry', forms.key)
    await merge(forms.key)

    const saved = await save(home, { title: 'Hello', enquiry: 'Contact us' }, mine)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await read(home, mine)).toMatchObject({ enquiry: 'Contact us' })
    const published = await publish(mine)
    expect(published.status, await published.clone().text()).toBe(200)
    await merge(mine)
    expect(await read(home)).toMatchObject({ title: 'Hello', enquiry: 'Contact us' })

    // A workspace's first type builds its copy of the others from Main's as they are now.
    const notes = (await opened('Notes')).key
    await makeType('note', notes)
    expect(await aliases(notes)).toEqual(['title', 'enquiry'])
  })

  test('a type changed in the workspace and in Main refuses a value for Main’s new property, until it is updated', async () => {
    const { opened, addProperty, restyle, page, save, read, detail, send } = await site()
    const sale = await opened('Spring sale')
    await restyle(sale.key)
    await addProperty('intro')
    const home = await page('Home', { title: 'Welcome' })

    const refused = await save(home, { title: 'Welcome', intro: 'Spring' }, sale.key)
    expect(refused.status).toBe(400)
    expect(await detail(refused)).toBe(
      'This document\'s type has no property "intro" in this workspace. Update the workspace from Main to use it.',
    )

    expect((await send('POST', `${WORKSPACES}/${sale.key}/update`)).status).toBe(200)
    const saved = await save(home, { title: 'Welcome', intro: 'Spring' }, sale.key)
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await read(home, sale.key)).toMatchObject({ intro: 'Spring' })
  })

  test('a workspace opened on a node behind a merge takes the merged files from the database', async () => {
    const { h, db, opened, addProperty, merge, pageFile, root } = await site()
    const was = { ...h.server.schema.nodeState }
    const before = pageFile()
    const forms = await opened('Forms')
    await addProperty('enquiry', forms.key)
    await merge(forms.key)
    const merged = pageFile()
    expect(merged).toContain('enquiry')

    // A node that has not yet taken the merge's files: its disk and its state are older.
    const now = { ...h.server.schema.nodeState }
    writeFileSync(join(root, PAGE_FILE), before)
    Object.assign(h.server.schema.nodeState, was)
    try {
      const later = await opened('Later')
      const workspace = await new WorkspaceRepository(db).byKey(later.key)
      const files = await new WorkspaceFileRepository(db).files(workspace?.id as number)
      expect(files.get(PAGE_FILE)).toBe(merged)
      expect((await new SiteFileRepository(db).list()).get(PAGE_FILE)).toBe(fileHash(merged))
    } finally {
      Object.assign(h.server.schema.nodeState, now)
      writeFileSync(join(root, PAGE_FILE), merged)
    }
  })
})

describe(`a value for a property the type has not (${dialectUnderTest})`, () => {
  test('is refused naming it, in Main and in a workspace, and nothing is saved', async () => {
    const { opened, page, save, create, read, detail } = await site()
    const home = await page('Home', { title: 'Welcome' })
    const unknown = 'This document\'s type has no property "subtitle".'

    const inShared = await save(home, { title: 'Changed', subtitle: 'x' })
    expect(inShared.status).toBe(400)
    expect(await detail(inShared)).toBe(unknown)
    expect(await read(home)).toEqual({ title: 'Welcome' })

    const made = await create('About', { title: 'About', subtitle: 'x' })
    expect(made.status).toBe(400)
    expect(await detail(made)).toBe(unknown)

    const sale = await opened('Spring sale')
    const inWorkspace = await save(home, { title: 'Changed', subtitle: 'x' }, sale.key)
    expect(inWorkspace.status).toBe(400)
    expect(await detail(inWorkspace)).toBe(unknown)
    const madeThere = await create('About', { title: 'About', subtitle: 'x' }, sale.key)
    expect(madeThere.status).toBe(400)
    expect(await detail(madeThere)).toBe(unknown)
  })

  test('on a blueprint is refused naming it, made or saved, in Main and in a workspace', async () => {
    const { send, detail, typeKey, opened } = await site()
    const unknown = 'This blueprint\'s type has no property "subtitle".'
    const body = (values: Array<{ alias: string; value: string }>) => ({
      documentType: { id: typeKey },
      parent: null,
      values: values.map((v) => ({ ...v, culture: null, segment: null })),
      variants: [{ culture: null, segment: null, name: 'Starter' }],
    })
    const made = await send(
      'POST',
      `${V1}/document-blueprint`,
      body([{ alias: 'title', value: 'Hi' }]),
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string

    const refused = await send(
      'POST',
      `${V1}/document-blueprint`,
      body([{ alias: 'subtitle', value: 'x' }]),
    )
    expect(refused.status).toBe(400)
    expect(await detail(refused)).toBe(unknown)
    const sale = await opened('Spring sale')
    for (const workspace of [undefined, sale.key]) {
      const saved = await send(
        'PUT',
        `${V1}/document-blueprint/${key}`,
        body([
          { alias: 'title', value: 'Hi' },
          { alias: 'subtitle', value: 'x' },
        ]),
        workspace,
      )
      expect(saved.status).toBe(400)
      expect(await detail(saved)).toBe(unknown)
    }
  })

  test('on a media item is refused naming it', async () => {
    const { send, detail } = await site()
    const created = await send('POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Photos' }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const saved = await send('PUT', `${V1}/media/${key}`, {
      values: [{ alias: 'caption', culture: null, segment: null, value: 'x' }],
      variants: [{ culture: null, segment: null, name: 'Photos' }],
    })
    expect(saved.status).toBe(400)
    expect(await detail(saved)).toBe('This media item\'s type has no property "caption".')
  })
})
