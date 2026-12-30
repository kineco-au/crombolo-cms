/** Story 1126: a test's set-up reaches Main as a site's work does, through a workspace that is published. */
import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { inMain, libraryInMain, mediaInMain, pagesInMain, typesInMain } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.db.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const type = (alias: string) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  properties: {
    body: { type: textstring, name: 'Body' },
    more: { type: textstring, name: 'More' },
  },
})
`

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const signOff = workflow({
  name: 'Sign-off',
  appliesTo: { contentTypes: [policy] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

/** A site that takes no change to Main but by a workspace, so a request that missed it fails. */
async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'in-main-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/note.type.ts': type('note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/content-types/policy.type.ts': type('policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/workflows/signOff.ts': WORKFLOW,
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
      mainWorkspaceOnly: true,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const keyOf = async (alias: string) => (await types.byAlias(alias))?.key as string
  const page = async (main: Harness, alias: string, name: string) => {
    const made = await main.post(`${V1}/document`, {
      documentType: { id: await keyOf(alias) },
      template: null,
      parent: null,
      values: [{ alias: 'more', culture: null, segment: null, value: `${name}, and more` }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const stateOf = async (key: string) =>
    (await h.json<{ variants: Array<{ state: string }> }>(`${V1}/document/${key}`)).variants[0]
      ?.state
  const workspaces = async () =>
    (
      await h.json<{ items: Array<{ name: string; state: string; main?: true }> }>(
        `${BACKOFFICE}/crombolo/api/workspaces`,
      )
    ).items.flatMap((w) => (w.main ? [] : [{ name: w.name, state: w.state }]))
  return { h, keyOf, page, stateOf, workspaces }
}

test('what a set-up makes is live in Main, by one publish, and no workspace is left open', async () => {
  const s = await site()
  const keys = await inMain(s.h, async (main) => [
    await s.page(main, 'note', 'First'),
    await s.page(main, 'note', 'Second'),
  ])
  expect(await Promise.all(keys.map(s.stateOf))).toEqual(['Published', 'Published'])
  expect(await s.workspaces()).toEqual([{ name: 'Set up', state: 'published' }])
})

test('each request is answered in the workspace, and Main has nothing until it is published', async () => {
  const s = await site()
  await inMain(s.h, async (main) => {
    const key = await s.page(main, 'note', 'First')
    expect((await main.call(`${V1}/document/${key}`)).status).toBe(200)
    expect((await s.h.call(`${V1}/document/${key}`)).status).toBe(404)
  })
})

test('a workflow holds the publish of what it covers, which a reason goes past', async () => {
  const s = await site()
  const make = (main: Harness) => s.page(main, 'policy', 'Leave')
  await expect(inMain(s.h, make)).rejects.toThrow(/refused with 409/)
  const key = await inMain(s.h, make, { reason: 'Set up' })
  expect(await s.stateOf(key)).toBe('Published')
})

test('a loss is refused until it is accepted', async () => {
  const s = await site()
  await inMain(s.h, (main) => s.page(main, 'note', 'First'))
  const id = await s.keyOf('note')
  const without = async (main: Harness) => {
    const { id: _id, ...note } = await main.json<
      { properties: Array<{ alias: string }> } & { id: string }
    >(`${V1}/document-type/${id}`)
    const saved = await main.put(`${V1}/document-type/${id}`, {
      ...note,
      properties: note.properties.filter((p) => p.alias !== 'more'),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  await expect(inMain(s.h, without)).rejects.toThrow(/refused with 409/)
  await inMain(s.h, without, { accept: 'all' })
  const now = await s.h.json<{ properties: Array<{ alias: string }> }>(`${V1}/document-type/${id}`)
  expect(now.properties.map((p) => p.alias)).toEqual(['body'])
})

test('one set-up inside another is made in its workspace, and both are published once', async () => {
  const s = await site()
  const keys = await inMain(s.h, async (main) => [
    await s.page(main, 'note', 'First'),
    ...(await pagesInMain(s.h, [{ type: 'note', name: 'Second' }])),
  ])
  expect(await Promise.all(keys.map(s.stateOf))).toEqual(['Published', 'Published'])
  expect(await s.workspaces()).toHaveLength(1)
})

test('the short forms make pages, Library items, media and types, live or taken down', async () => {
  const s = await site()
  const blank = await s.h.json<object>(`${V1}/document-type/${await s.keyOf('note')}`)
  const [quote] = await typesInMain(s.h, [
    {
      kind: 'document-type',
      body: {
        ...blank,
        id: undefined,
        alias: 'quote',
        name: 'Quote',
        isElement: true,
        allowedAsRoot: false,
        allowedInLibrary: true,
        allowedTemplates: [],
        defaultTemplate: null,
        properties: [],
        containers: [],
      },
    },
  ])
  expect(await s.keyOf('quote')).toBe(quote as string)
  const id = crypto.randomUUID()
  const pages = await pagesInMain(s.h, [
    { type: 'note', name: 'Up', id, values: { more: 'Said' } },
    { type: 'note', name: 'Down', down: true },
  ])
  expect(pages[0]).toBe(id)
  expect(await Promise.all(pages.map(s.stateOf))).toEqual(['Published', 'Draft'])
  const [item] = await libraryInMain(s.h, [{ type: 'quote', name: 'A quote' }])
  expect((await s.h.call(`${V1}/element/${item}`)).status).toBe(200)
  const [folder] = await mediaInMain(s.h, [{ name: 'Pictures' }])
  expect((await s.h.call(`${V1}/media/${folder}`)).status).toBe(200)
})
