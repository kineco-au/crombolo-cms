/**
 * Story 582: Page tools for someone who edits pages without Code, asked of the server directly. They
 * are sent which field each part of the page came from, its values and its head, by names alone: no
 * alias, prop, dictionary key, component or file, and nothing of a page or Library item they may not
 * open. Closed, a preview is the page it always was.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type DeveloperReport,
  type PageTools,
  type PageToolsTarget,
  withoutMarkers,
} from '@crombolo/common'
import { ContentTypeRepository } from '@crombolo/data'
import type { PageReport } from '../packages/server/src/developer-tools.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const SWITCH = `${API}/preview/developer-tools`
const FRAME = { 'sec-fetch-dest': 'iframe' }

const files = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/noteBlock.type.ts': `import { blockType, textstring } from '@crombolo/crombolo/schema'
export const noteBlock = blockType({
  name: 'Note',
  properties: { noteWords: { type: textstring, name: 'Words' } },
})
`,
  'components/data-types/noteList.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { noteBlock } from '../content-types/noteBlock.type.ts'
export const noteList = dataType({
  name: 'Note list',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: noteBlock }],
})
`,
  'components/content-types/siteSettings.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const siteSettings = pageType({
  name: 'Site settings',
  siteSettings: true,
  properties: { streetAddress: { type: textstring, name: 'Address' } },
})
`,
  'components/content-types/shopPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { noteList } from '../data-types/noteList.type.ts'
import { siteSettings } from './siteSettings.type.ts'
export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  get allowChildren() {
    return [shopPage, siteSettings]
  },
  properties: {
    mainHeading: { type: textstring, name: 'Heading' },
    phoneNumber: { type: textstring, name: 'Phone' },
    seoDescription: { type: textstring, name: 'Meta description' },
    apiSecret: { type: textstring, name: 'Key' },
    noteRows: { type: noteList, name: 'Notes' },
  },
})
`,
  'components/content-types/noteBlock.tsx':
    'export default ({ content }) => <li>{content.text("noteWords")}</li>\n',
  'components/content-types/shopPage.tsx': `import { Blocks } from '@crombolo/crombolo'
import { Banner } from '../shared/bannerPart.tsx'
export default ({ model, settings, dictionary }) => (
  <html lang="en">
    <head><title>{model.text('mainHeading')} | Shop</title></head>
    <body>
      <Banner bannerWords={model.text('mainHeading')} />
      <p>{model.text('phoneNumber', { fallback: 'ancestors' })}</p>
      <address>{settings?.text('streetAddress')}</address>
      <ul><Blocks items={model.value('noteRows')} /></ul>
      <i>{dictionary('dictionary.key')}</i>
    </body>
  </html>
)
`,
  'components/shared/bannerPart.tsx':
    'export const Banner = ({ bannerWords }) => <h1>{bannerWords}</h1>\n',
}

/** What only someone with Code is told. */
const DEVELOPERS_OWN = [
  'mainHeading',
  'phoneNumber',
  'seoDescription',
  'streetAddress',
  'noteRows',
  'noteWords',
  'noteBlock',
  'shopPage',
  'siteSettings',
  'bannerWords',
  'bannerPart',
  'Banner',
  '.tsx',
  'dictionary.key',
  'components',
  'apiSecret',
  'keep-me-hidden',
]

describe('Page tools', () => {
  let h: Harness
  let root: string
  let home: string
  let shop: string
  let settings: string
  let workspace: string
  const note = crypto.randomUUID()

  const send = async (method: string, path: string, body?: unknown, inside?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(inside ? { 'crombolo-workspace': inside } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  const value = (alias: string, value: unknown) => ({ alias, culture: null, segment: null, value })
  const valuesOf = (words: string) => [
    value('mainHeading', words),
    value('apiSecret', 'keep-me-hidden'),
    value('noteRows', {
      layout: { 'Umbraco.BlockList': [{ contentKey: note }] },
      contentData: [
        {
          key: note,
          contentTypeKey: noteType,
          values: [{ ...value('noteWords', 'Closed on Monday'), editorAlias: 'Umbraco.TextBox' }],
        },
      ],
      settingsData: [],
      expose: [{ contentKey: note, culture: null, segment: null }],
    }),
  ]
  let noteType: string

  /** Someone of a group of their own, who works on pages alone. */
  const person = async (alias: string, start: string | null, verbs: string[]) => {
    await send('POST', `${V1}/user-group`, {
      name: alias,
      alias,
      sections: ['content', 'pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: start === null,
      documentStartNode: start ? { id: start } : null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: verbs,
      permissions: [],
    })
    return signInAsGroup(h, alias)
  }

  /** The page in this person's preview, its report as the server answers it, and both as text. */
  const preview = async (as: Harness, inside?: string) => {
    const entered = await as.call(
      `${V1}/document/${shop}/preview-url?providerAlias=umbDocumentUrlProvider`,
      { headers: inside ? { 'crombolo-workspace': inside } : {} },
    )
    expect(entered.status, await entered.clone().text()).toBe(200)
    const html = await (await as.call(`/${shop}`, { headers: FRAME })).text()
    const id = /data-report="([^"]+)"/.exec(html)?.[1]
    if (!id) return { html, text: '', report: undefined as never, tools: undefined as never }
    const answered = await as.call(`${API}/preview/report/${id}`)
    expect(answered.status).toBe(200)
    const text = await answered.text()
    const report = JSON.parse(text) as PageReport | DeveloperReport
    return { html, text, report, tools: report.tools as PageTools }
  }

  /** What a click where the page says this opens. */
  const clicked = ({ html, tools }: { html: string; tools: PageTools }, said: string) => {
    const open: string[] = []
    for (const [, closing, id] of html
      .slice(0, html.indexOf(said))
      .matchAll(/<!--(\/?)f:(\d+)-->/g))
      if (closing) open.pop()
      else open.push(id as string)
    const mark = open.at(-1)
    return mark === undefined
      ? undefined
      : (tools.targets[tools.marks[mark] as number] as PageToolsTarget)
  }

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'page-tools-preview-'))
    writeFiles(root, { ...files, 'package.json': '{ "name": "site", "type": "module" }\n' })
    h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.cache', 'components'),
        schemaWritable: true,
        workspaces: true,
        developerTools: true,
      },
    })
    h.server.jobs.stop()
    const types = new ContentTypeRepository(h.server.db)
    const typeOf = async (alias: string) => (await types.byAlias(alias))?.key as string
    noteType = await typeOf('noteBlock')
    const page = async (type: string, name: string, parent: string | null, values: unknown[]) => {
      const created = await send('POST', `${V1}/document`, {
        documentType: { id: await typeOf(type) },
        parent: parent ? { id: parent } : null,
        values,
        variants: [{ culture: null, segment: null, name }],
      })
      const key = created.headers.get('umb-generated-resource') as string
      await send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
      return key
    }
    home = await page('shopPage', 'Home', null, [value('phoneNumber', '555 0100')])
    settings = await page('siteSettings', 'Our settings', home, [
      value('streetAddress', '1 Quay Street'),
    ])
    shop = await page('shopPage', 'Shop', home, valuesOf('Fresh bread'))
    const opened = await send('POST', `${API}/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    await send(
      'PUT',
      `${V1}/document/${shop}`,
      {
        values: valuesOf('Spring bread'),
        variants: [{ culture: null, segment: null, name: 'Shop' }],
      },
      workspace,
    )
  }, 120_000)
  afterAll(async () => {
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('are for whoever works on pages, with Code or without, also where the developer tools are off', async () => {
    const editor = await person('editors', null, ['Umb.Document.Read', 'Umb.Document.Update'])
    expect(await editor.json<object>(SWITCH)).toEqual({ allowed: true, code: false, on: false })
    expect(await h.json<object>(SWITCH)).toEqual({ allowed: true, code: true, on: false })
    h.server.config.developerTools = false
    try {
      expect(await h.json<object>(SWITCH)).toEqual({ allowed: true, code: false, on: false })
    } finally {
      h.server.config.developerTools = true
    }
  })

  test('closed, leave the preview what it was; open, only marks and the script are added', async () => {
    const editor = await signInAsGroup(h, 'editors', 'second@example.com')
    const before = await preview(editor)
    expect(before.html).not.toContain('<!--')
    expect(before.html).not.toContain('<script')
    await editor.put(SWITCH, { on: true })
    const open = await preview(editor)
    expect(open.html).toContain('<!--f:')
    expect(open.html).not.toContain('<!--c:')
    const script = /<script src="[^"]+" data-report="[^"]+" data-office="[^"]+" defer><\/script>/
    expect(withoutMarkers(open.html).replace(script, '')).toBe(before.html)
    // The site itself, and anyone else's preview at the same time.
    const live = await h.server.fetch(new Request('http://localhost/shop/', { headers: FRAME }))
    expect(await live.text()).not.toContain('<!--')
    expect((await preview(h)).html).toBe(before.html)
    await editor.put(SWITCH, { on: false })
    expect((await preview(editor)).html).toBe(before.html)
  })

  test('tell an editor each part’s field, by what it is called, and nothing a developer is told', async () => {
    const editor = await signInAsGroup(h, 'editors', 'third@example.com')
    await editor.put(SWITCH, { on: true })
    const page = await preview(editor)
    for (const own of DEVELOPERS_OWN) expect(page.text, own).not.toContain(own)
    expect(Object.keys(page.report).sort()).toEqual(
      ['id', 'made', 'page', 'status', 'tools', 'version', 'workspace'].sort(),
    )
    const types = new ContentTypeRepository(h.server.db)
    const field = async (type: string, alias: string) =>
      (await types.byAlias(type))?.properties.find((one) => one.alias === alias)?.key as string

    expect(clicked(page, 'Fresh bread<!--')).toEqual({
      kind: 'page',
      key: shop,
      culture: null,
      page: 'Shop',
      blocks: [],
      field: await field('shopPage', 'mainHeading'),
      name: 'Heading',
    })
    expect(clicked(page, 'Closed on Monday')).toMatchObject({
      key: shop,
      name: 'Words',
      blocks: [{ key: note, name: 'Note', field: await field('shopPage', 'noteRows') }],
      field: await field('noteBlock', 'noteWords'),
    })
    expect(clicked(page, '555 0100')).toMatchObject({ key: home, page: 'Home', name: 'Phone' })
    expect(clicked(page, '1 Quay Street')).toMatchObject({
      key: settings,
      page: 'Our settings',
      name: 'Address',
    })

    const values = page.tools.values.map(({ target: _, ...rest }) => rest)
    expect(values).toEqual([
      { name: 'Heading', text: 'Fresh bread', from: 'own', culture: null },
      { name: 'Phone', text: '555 0100', from: 'ancestor', culture: null, page: 'Home' },
      { name: 'Meta description', text: null, from: 'nothing' },
      { name: 'Key', text: null, from: 'withheld', culture: null },
      { name: 'Notes', text: '1 block', from: 'own', culture: null },
      { name: 'Address', text: '1 Quay Street', from: 'own' },
    ])
    const { head, targets } = page.tools
    const named = (target: number | undefined) =>
      target === undefined ? undefined : targets[target]?.name
    expect(head.entries.map(({ kind, text, target }) => [kind, text, named(target)])).toEqual([
      ['title', 'Fresh bread | Shop', 'Heading'],
    ])
    expect(head.missing.map(({ kind, target }) => [kind, named(target)])).toEqual([
      ['description', 'Meta description'],
      ['sharing', undefined],
    ])
  })

  test('leave out what is on a page they may not open, and its mark', async () => {
    const keeper = await person('keepers', shop, ['Umb.Document.Read'])
    await keeper.put(SWITCH, { on: true })
    const page = await preview(keeper)
    expect(clicked(page, 'Fresh bread<!--')).toMatchObject({ key: shop, name: 'Heading' })
    expect(page.html).toContain('<p>555 0100</p>')
    expect(page.html).toContain('<address>1 Quay Street</address>')
    for (const hidden of ['555 0100', '1 Quay Street', 'Our settings', home, settings])
      expect(page.text, hidden).not.toContain(hidden)
  })

  test('answer nobody else’s report, and none of the posts’', async () => {
    await h.put(SWITCH, { on: true })
    const theirs = await preview(h)
    expect((theirs.report as DeveloperReport).components.length).toBeGreaterThan(0)
    expect(theirs.html).toContain('<!--c:')
    const editor = await signInAsGroup(h, 'editors', 'fourth@example.com')
    expect((await editor.call(`${API}/preview/report/${theirs.report.id}`)).status).toBe(404)
    expect((await editor.call(`${API}/preview/activity`)).status).toBe(403)
    // One made while they had Code says no more than it does now.
    h.server.config.developerTools = false
    try {
      const again = await (await h.call(`${API}/preview/report/${theirs.report.id}`)).text()
      for (const own of DEVELOPERS_OWN) expect(again, own).not.toContain(own)
    } finally {
      h.server.config.developerTools = true
      await h.put(SWITCH, { on: false })
    }
  })

  test('are the workspace’s in a workspace', async () => {
    await h.put(SWITCH, { on: true })
    const page = await preview(h, workspace)
    expect(page.report.workspace).toEqual({ key: workspace, name: 'Spring' })
    expect(clicked(page, 'Spring bread<!--')).toMatchObject({ key: shop, name: 'Heading' })
    expect(clicked(page, 'Closed on Monday')).toMatchObject({ name: 'Words' })
  })
})
