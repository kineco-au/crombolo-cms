/**
 * Story 827: a page the site's app draws, in the preview window. The frame is sent to the app for
 * someone who may preview the page and nobody else, and what the app's page says of itself is answered
 * with the fields it came from: in its language and workspace, and of what this person may open alone.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DeveloperReport, PageTools } from '@crombolo/common'
import { ContentTypeRepository } from '@crombolo/data'
import type { AppParts } from '../packages/server/src/app-page-tools.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const API = `${BACKOFFICE}/crombolo/api`
const REPORT = `${API}/preview/app-page`
const APP = 'https://app.example.com'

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
  'components/content-types/shopPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
import { noteList } from '../data-types/noteList.type.ts'
import { innerPage } from './innerPage.type.ts'
export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [shopPage, innerPage]
  },
  properties: {
    mainHeading: { type: textstring, name: 'Heading', variesByCulture: true },
    phoneNumber: { type: textstring, name: 'Phone' },
    apiSecret: { type: textstring, name: 'Key' },
    noteRows: { type: noteList, name: 'Notes' },
  },
})
`,
  'components/content-types/innerPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const innerPage = pageType({
  name: 'Inner page',
  properties: { innerWords: { type: textstring, name: 'Inner words' } },
})
`,
  'components/content-types/shopPage.tsx': 'export default () => <main />\n',
  'components/content-types/innerPage.tsx': 'export default () => <main />\n',
  'components/content-types/noteBlock.tsx': 'export default () => <li />\n',
}

type Answer = { page: { key: string; culture: string | null }; workspace: unknown } & {
  tools: PageTools
  app: AppParts
} & Pick<DeveloperReport, 'id'>

describe('an app’s page in the preview window', () => {
  let h: Harness
  let root: string
  let home: string
  let shop: string
  let kept: string
  let workspace: string
  let noteType: string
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
  const value = (alias: string, value: unknown, culture: string | null = null) => ({
    alias,
    culture,
    segment: null,
    value,
  })
  const variants = (en: string, da: string) => [
    { culture: 'en-US', segment: null, name: en },
    { culture: 'da-DK', segment: null, name: da },
  ]
  const shopValues = (heading: string) => [
    value('mainHeading', heading, 'en-US'),
    value('mainHeading', 'Friskbagt brød', 'da-DK'),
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

  /** Enters the preview of a page, as the Preview button does. */
  const enter = async (as: Harness, key: string, inside?: string, culture = 'en-US') => {
    const response = await as.call(
      `${V1}/document/${key}/preview-url?providerAlias=cromboloAppPreview&culture=${culture}`,
      { headers: inside ? { 'crombolo-workspace': inside } : {} },
    )
    expect(response.status, await response.clone().text()).toBe(200)
    return (await response.json()) as { url: string; isExternal: boolean }
  }
  const frame = (as: Harness, key: string, query = 'in=app&culture=en-US') =>
    as.call(`/${key}?${query}`, { redirect: 'manual' })
  const ask = (as: Harness, page: object) =>
    as.call(REPORT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: '/shop', id: shop, culture: 'en-US', ...page }),
    })
  const answered = async (as: Harness, page: object = {}) => {
    const response = await ask(as, page)
    const text = await response.text()
    expect(response.status, text).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    return { ...(JSON.parse(text) as Answer), text }
  }
  /** What a click on these words opens. */
  const opens = ({ tools, app }: Answer, words: string) =>
    app.parts
      .filter(({ text }) => text === words)
      .map(({ id }) => tools.targets[tools.marks[id] as number])

  const person = async (alias: string, start: string | null, sections = ['content', 'pages']) => {
    await send('POST', `${V1}/user-group`, {
      name: alias,
      alias,
      sections,
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: start === null,
      documentStartNode: start ? { id: start } : null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    return signInAsGroup(h, alias)
  }

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'app-page-report-'))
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
        deliveryApi: {
          enabled: true,
          apiKey: 'key',
          disallowedContentTypeAliases: ['innerPage'],
          preview: { url: `${APP}/preview?path={path}&token={token}&culture={culture}` },
        },
      },
    })
    h.server.jobs.stop()
    await send('POST', `${V1}/language`, {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    const types = new ContentTypeRepository(h.server.db)
    const typeOf = async (alias: string) => (await types.byAlias(alias))?.key as string
    noteType = await typeOf('noteBlock')
    const page = async (
      type: string,
      names: object[],
      parent: string | null,
      values: unknown[],
    ) => {
      const created = await send('POST', `${V1}/document`, {
        documentType: { id: await typeOf(type) },
        parent: parent ? { id: parent } : null,
        values,
        variants: names,
      })
      return created.headers.get('umb-generated-resource') as string
    }
    home = await page('shopPage', variants('Home', 'Hjem'), null, [
      value('mainHeading', 'Welcome in', 'en-US'),
      value('mainHeading', 'Velkommen', 'da-DK'),
      value('phoneNumber', 'Call 555 0100'),
    ])
    await send('PUT', `${V1}/document/${home}/domains`, {
      defaultIsoCode: 'en-US',
      domains: [
        { domainName: 'localhost', isoCode: 'en-US' },
        { domainName: 'localhost/da', isoCode: 'da-DK' },
      ],
    })
    // Never published: a preview is of drafts.
    shop = await page('shopPage', variants('Shop', 'Butik'), home, shopValues('Fresh bread'))
    kept = await page('innerPage', [{ culture: null, segment: null, name: 'Inner' }], shop, [
      value('innerWords', 'For the inner circle'),
    ])
    const opened = await send('POST', `${API}/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    await send(
      'PUT',
      `${V1}/document/${shop}`,
      { values: shopValues('Spring bread'), variants: variants('Shop', 'Butik') },
      workspace,
    )
  }, 120_000)
  afterAll(async () => {
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('the frame goes to the app with a token, for someone who may preview the page alone', async () => {
    const editor = await person('editors', null)
    // Signed in, but in no preview.
    expect((await frame(editor, shop)).headers.get('location') ?? '').not.toContain(APP)
    const { url, isExternal } = await enter(editor, shop)
    expect(url).toStartWith('preview?')
    expect(new URLSearchParams(url.split('?')[1]).get('in')).toBe('app')
    expect(isExternal).toBe(true)

    const sent = await frame(editor, shop)
    expect(sent.status).toBe(303)
    expect(sent.headers.get('cache-control')).toBe('private, no-store')
    expect(sent.headers.get('referrer-policy')).toBe('no-referrer')
    const to = new URL(sent.headers.get('location') as string)
    expect([to.origin, to.searchParams.get('path')]).toEqual([APP, '/shop'])
    const read = await h.server.fetch(
      new Request(`${ORIGIN}/umbraco/delivery/api/v2/content/item/${shop}`, {
        headers: { preview: 'true', 'preview-token': to.searchParams.get('token') as string },
      }),
    )
    expect(read.status).toBe(200)

    const anyone = await h.server.fetch(new Request(`${ORIGIN}/${shop}?in=app&culture=en-US`))
    expect(anyone.headers.get('location') ?? '').not.toContain(APP)
    expect((await frame(editor, shop, 'in=elsewhere')).headers.get('location') ?? '').not.toContain(
      APP,
    )
    const keeper = await person('shopKeepers', shop)
    await enter(keeper, shop)
    expect((await frame(keeper, home)).headers.get('location') ?? '').not.toContain(APP)
  })

  test('the window may frame the app, and the site’s own framing is what it was', async () => {
    const policy = (path: string) =>
      h.call(path).then(({ headers }) => headers.get('content-security-policy') ?? '')
    expect(/frame-src [^;]*/.exec(await policy(`${BACKOFFICE}/preview`))?.[0]).toContain(APP)
    expect(await policy(`${BACKOFFICE}/preview`)).toContain("frame-ancestors 'self'")
    expect(await h.json<object>(`${API}/preview/developer-tools`)).toMatchObject({ apps: [APP] })
  })

  test('its words are told apart by field, block and page, with no name of a field or a secret', async () => {
    const page = await answered(h)
    expect(page.page).toMatchObject({ key: shop, culture: 'en-US' })
    expect(page.workspace).toBeNull()
    expect(opens(page, 'Fresh bread')).toMatchObject([{ key: shop, name: 'Heading', blocks: [] }])
    expect(opens(page, 'Closed on Monday')).toMatchObject([
      { key: shop, name: 'Words', blocks: [{ key: note, name: 'Note' }] },
    ])
    expect(opens(page, 'Call 555 0100')).toMatchObject([{ key: home, page: 'Home', name: 'Phone' }])
    expect(page.app.wholes.map(({ at }) => at)).toContainEqual([shop, note])
    expect(page.text).not.toContain('keep-me-hidden')
    const app = JSON.stringify(page.app)
    for (const own of ['mainHeading', 'noteWords', 'shopPage', 'Heading', 'Fallback'])
      expect(app, own).not.toContain(own)
    // The Delivery API leaves this type out, so the app is told of none.
    expect(page.text).not.toContain('For the inner circle')
    expect((await ask(h, { path: '/shop/inner', id: kept })).status).toBe(404)
  })

  test('what the app names is that field’s, and what it says of its head is only words', async () => {
    const page = await answered(h, {
      names: [
        { item: null, field: 'mainHeading' },
        { item: note, field: 'noteWords' },
        { item: crypto.randomUUID(), field: 'mainHeading' },
        { item: home, field: null },
      ],
      head: [
        { tag: 'title', attributes: {}, text: 'Fresh bread | </title><script>alert(1)</script>' },
        { tag: 'iframe', attributes: { src: 'https://elsewhere.example.com' }, text: '' },
      ],
    })
    const named = page.app.named.map((one) =>
      one ? page.tools.targets[page.tools.marks[one.id] as number]?.name : null,
    )
    expect(named.slice(0, 3)).toEqual(['Heading', 'Words', null])
    expect(page.app.named[3]?.at).toEqual([home])
    expect(page.tools.head.entries.map(({ kind, text }) => [kind, text])).toEqual([
      ['title', 'Fresh bread | </title><script>alert(1)</script>'],
    ])
    expect(page.text).not.toContain('elsewhere.example.com')
  })

  test('the page is the one at the app’s address, in that language', async () => {
    const danish = await answered(h, { path: '/da/butik/' })
    expect(danish.page).toMatchObject({ key: shop, culture: 'da-DK' })
    expect(opens(danish, 'Friskbagt brød')).toMatchObject([{ key: shop, culture: 'da-DK' }])
    expect(opens(danish, 'Fresh bread')).toEqual([])
    // Followed a link in the app.
    expect((await answered(h, { path: '/' })).page.key).toBe(home)
    // An app with addresses of its own says which page it is.
    expect((await answered(h, { path: '/x', item: home })).page.key).toBe(home)
    expect((await ask(h, { path: '/nowhere' })).status).toBe(404)
  })

  test('nothing is told of a page this person may not open', async () => {
    const keeper = await person('innerKeepers', shop)
    const page = await answered(keeper)
    expect(opens(page, 'Fresh bread')).toMatchObject([{ key: shop }])
    for (const hidden of ['Call 555 0100', 'Welcome in', home])
      expect(page.text, hidden).not.toContain(hidden)
    expect((await ask(keeper, { path: '/' })).status).toBe(404)
    expect((await ask(keeper, { path: '/shop', item: home })).status).toBe(404)
    const outsider = await person('formPeople', null, ['forms'])
    expect((await ask(outsider, {})).status).toBe(403)
  })

  test('in a workspace it is the workspace’s draft', async () => {
    await enter(h, shop, workspace)
    try {
      const page = await answered(h)
      expect(page.workspace).toEqual({ key: workspace, name: 'Spring' })
      expect(opens(page, 'Spring bread')).toMatchObject([{ key: shop, name: 'Heading' }])
      expect(opens(page, 'Fresh bread')).toEqual([])
    } finally {
      await enter(h, shop)
    }
    expect(opens(await answered(h), 'Fresh bread').length).toBe(1)
  })

  test('it is asked for by a signed-in person’s post alone', async () => {
    expect((await h.call(REPORT)).status).toBe(405)
    const anyone = await h.server.fetch(
      new Request(`${ORIGIN}${REPORT}`, {
        method: 'POST',
        body: JSON.stringify({ id: shop, path: '/' }),
      }),
    )
    expect(anyone.status).toBe(401)
    for (const body of ['', '[]', '{"id":"x","path":"/"}', `{"id":"${shop}","path":"https://x"}`])
      expect((await h.call(REPORT, { method: 'POST', body })).status, body).toBe(404)
  })

  test('the script is served to anyone, and says nothing of the site', async () => {
    const script = await h.server.fetch(new Request(`${ORIGIN}/crombolo/page-tools.js`))
    expect(script.status).toBe(200)
    expect(script.headers.get('content-type')).toContain('javascript')
    expect(await script.text()).not.toContain('Shop')
  })
})
