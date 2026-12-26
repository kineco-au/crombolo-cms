/**
 * Story 052: `@crombolo/delivery-client` against a running site's Delivery API,
 * and the built JavaScript it is published as.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import {
  contentKeysIn,
  createDeliveryClient,
  type DeliveryAnswer,
  type DeliveryClientOptions,
  DeliveryError,
  isExpanded,
  memoryConditionalStore,
  placePageTools,
} from '@crombolo/delivery-client'
import { buildDeliveryClient, builtManifest } from '../scripts/delivery-client.ts'
import { type Manifest, ROOT } from '../scripts/packages.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE_TYPE = `import { contentPicker, pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    related: { type: contentPicker, name: 'Related' },
  },
})
`

type Types = {
  content: { contentPage: { title: string | null; related: unknown } }
  media: Record<string, never>
}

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

async function site(deliveryApi: Record<string, unknown> = { enabled: true }) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'delivery-client-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi,
    },
  })
  open.push(h)
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string, parentKey: string | null, related?: string) => {
    const doc = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: typeKey,
      parentKey,
      variants: [{ culture: null, segment: null, name }],
      values: [
        { alias: 'title', culture: null, segment: null, value: `${name} title` },
        ...(related
          ? [
              {
                alias: 'related',
                culture: null,
                segment: null,
                value: `umb://document/${related.replaceAll('-', '')}`,
              },
            ]
          : []),
      ],
    })
    await docs.publish(doc.key, null)
    return doc.key
  }
  const home = await page('Home', null)
  const news = await page('News', home)
  const story = await page('Story', news, home)
  h.server.cache.invalidate()
  const sent: Request[] = []
  const client = (options: Partial<DeliveryClientOptions> = {}) =>
    createDeliveryClient<Types>({
      baseUrl: `${ORIGIN}/`,
      fetch: (url, init) => {
        const request = new Request(url, init)
        sent.push(request)
        return h.server.fetch(request)
      },
      ...options,
    })
  return { client, sent, home, news, story, index: () => h.server.jobs.runSearchIndexing() }
}

describe('the delivery client', () => {
  test('reads an item by id or path, and answers undefined for none', async () => {
    const { client, story } = await site()
    const cms = client()
    const byId = await cms.item(story)
    expect(byId?.properties.title).toBe('Story title')
    expect(byId?.route.path).toBe('/news/story')
    expect((await cms.item('/news/story'))?.id).toBe(story)
    expect(await cms.item(crypto.randomUUID())).toBeUndefined()
  })

  test('tells an expanded picker from a reference', async () => {
    const { client, story, home } = await site()
    const cms = client()
    const plain = (await cms.item(story))?.properties.related as { properties: object; id: string }
    expect(plain.id).toBe(home)
    expect(isExpanded(plain)).toBe(false)
    const expanded = (await cms.item(story, { expand: 'properties[related]' }))?.properties
      .related as { properties: { title?: string } }
    expect(isExpanded(expanded)).toBe(true)
    expect(expanded.properties.title).toBe('Home title')
  })

  test('queries, pages and narrows with the API’s own grammar', async () => {
    const { client, home, news, story } = await site()
    const cms = client()
    const below = await cms.content({ fetch: `descendants:${home}`, sort: 'name:asc' })
    expect(below.total).toBe(2)
    expect(below.items.map((i) => i.id)).toEqual([news, story])
    const one = await cms.content({ fetch: `descendants:${home}`, take: 1, skip: 1 })
    expect(one.items).toHaveLength(1)
    const items = await cms.items([story, news, crypto.randomUUID()], {
      fields: 'properties[title]',
    })
    expect(items.map((i) => i.id)).toEqual([story, news])
    expect(Object.keys(items[0]?.properties ?? {})).toEqual(['title'])
  })

  test("asks at crombolo's path, or at Umbraco's when told to, and both answer", async () => {
    const { client, sent } = await site()
    const own = await client({}).content({ fetch: 'children:/' })
    const umbraco = await client({ apiPath: '/umbraco/delivery/api/v2' }).content({
      fetch: 'children:/',
    })
    expect(sent.map((request) => new URL(request.url).pathname)).toEqual([
      '/crombolo/delivery/api/v2/content',
      '/umbraco/delivery/api/v2/content',
    ])
    expect(umbraco.items.map((item) => item.id)).toEqual(own.items.map((item) => item.id))
  })

  test('sends the key, the culture, the start item and a member’s token', async () => {
    const { client, sent } = await site()
    const cms = client({
      apiKey: 'secret',
      culture: 'en-US',
      startItem: 'home',
      memberToken: async () => 'member-token',
    })
    await cms.content({ fetch: 'children:/' })
    await cms.item('news', { culture: 'da-DK', startItem: 'other' }).catch(() => {})
    const [query, item] = sent
    expect(query?.headers.get('api-key')).toBe('secret')
    expect(query?.headers.get('accept-language')).toBe('en-US')
    expect(query?.headers.get('start-item')).toBe('home')
    expect(query?.headers.get('authorization')).toBe('Bearer member-token')
    expect(new URL(query?.url ?? '').pathname).toBe('/crombolo/delivery/api/v2/content')
    expect(item?.headers.get('accept-language')).toBe('da-DK')
    expect(item?.headers.get('start-item')).toBe('other')
  })

  test('throws a DeliveryError with the status and body when refused', async () => {
    const { client } = await site({ enabled: true, publicAccess: false, apiKey: 'right' })
    const error = await client({ apiKey: 'wrong' })
      .content()
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DeliveryError)
    expect((error as DeliveryError).status).toBe(401)
    const bad = await client({ apiKey: 'right' })
      .content({ sort: 'nonsense:asc' })
      .catch((e: unknown) => e)
    expect((bad as DeliveryError).status).toBe(400)
    expect((bad as DeliveryError).body).toMatchObject({ title: 'Sort option not found' })
    expect((await client({ apiKey: 'right' }).content()).total).toBe(3)
  })

  test('looks up a route: the page, or not found', async () => {
    const { client, story } = await site()
    const found = await client().route('/news/story')
    expect(found.kind).toBe('page')
    if (found.kind === 'page') expect(found.item.id).toBe(story)
    expect(await client().route('/nowhere')).toEqual({ kind: 'notFound', item: null })
  })

  test('searches published pages', async () => {
    const { client, story, index } = await site()
    await index()
    const hits = await client().search('story')
    expect(hits.items.map((i) => i.id)).toContain(story)
    expect(hits.items[0]?.excerpt).toContain('<mark>')
  })
})

describe('what an app framework needs (story 208)', () => {
  test('preview sends Preview and the token; seo asks for the details', async () => {
    const { client, sent, story } = await site({ enabled: true, apiKey: 'key' })
    await client({ apiKey: 'key', preview: () => ({ token: 'tok' }) }).item(story, { seo: true })
    expect(sent[0]?.headers.get('preview')).toBe('true')
    expect(sent[0]?.headers.get('preview-token')).toBe('tok')
    expect(new URL(sent[0]?.url ?? '').searchParams.get('seo')).toBe('true')
    const item = await client().item(story, { seo: true })
    expect(item?.seo?.title).toContain('Story')
  })

  test('a preview says so on every cart call, a change included, and nothing else does (story 738)', async () => {
    const { client, sent } = await site()
    const every = async (cart: ReturnType<typeof client>['cart']) => {
      sent.length = 0
      const calls = [
        () => cart.read('c'),
        () => cart.add('c', [{ variantId: 'v' }]),
        () => cart.update('c', [{ id: 'l', quantity: 1 }]),
        () => cart.remove('c', ['l']),
        () => cart.discount('c', ['TEN']),
      ]
      // The site has no shop, so each is refused; what was asked is what matters.
      for (const call of calls) await call().catch(() => {})
      return sent.map((r) => [r.headers.get('preview'), r.headers.get('preview-token')])
    }
    const token = await every(client({ preview: async () => ({ token: 'tok' }) }).cart)
    expect(token).toEqual(Array(5).fill(['true', 'tok']))
    expect(await every(client({ preview: () => true }).cart)).toEqual(Array(5).fill(['true', null]))
    expect(await every(client({ preview: () => false }).cart)).toEqual(Array(5).fill([null, null]))
  })

  test('every answer reports the keys it holds and the purge tags sent', async () => {
    const { client, story, home } = await site()
    const answers: DeliveryAnswer[] = []
    await client({ onAnswer: (a) => answers.push(a) }).item(story)
    expect(answers[0]?.keys).toContain(story)
    expect(answers[0]?.keys).toContain(home)
    expect(answers[0]?.etag).toStartWith('W/"')
    expect(contentKeysIn({ items: [{ id: story.toUpperCase(), contentType: 'page' }] })).toEqual([
      story,
    ])
  })

  test('a kept copy is revalidated with If-None-Match, and a 304 reuses it', async () => {
    const { client, sent, story } = await site()
    const answers: DeliveryAnswer[] = []
    const cms = client({ conditional: memoryConditionalStore(), onAnswer: (a) => answers.push(a) })
    const first = await cms.item(story)
    const again = await cms.item(story)
    expect(again).toEqual(first)
    expect(sent[1]?.headers.get('if-none-match')).toBe(answers[0]?.etag ?? '')
    expect(answers[1]?.revalidated).toBe(true)
    await client({ conditional: memoryConditionalStore(), memberToken: () => 'm' })
      .item(story)
      .catch(() => {})
    expect(sent.at(-1)?.headers.get('if-none-match')).toBeNull()
  })

  test('the sitemap and a form that does not exist', async () => {
    const { client } = await site()
    const map = await client().sitemap('localhost')
    expect(map?.total).toBeGreaterThan(0)
    expect(await client().form('nope')).toBeUndefined()
  })
})

describe('the published package', () => {
  test('is built to JavaScript with declarations, and packed under a manifest pointing there', async () => {
    const dir = join(ROOT, 'packages/delivery-client')
    try {
      await buildDeliveryClient(dir)
      const js = readFileSync(join(dir, 'dist/index.js'), 'utf8')
      expect(js).toContain('createDeliveryClient')
      expect(js).not.toContain(': string')
      const declarations = readFileSync(join(dir, 'dist/index.d.ts'), 'utf8')
      expect(declarations).toContain('export declare function createDeliveryClient')
      const built = await import(join(dir, 'dist/index.js'))
      expect(Object.keys(built).sort()).toEqual([
        'DELIVERY_API_PATH',
        'DeliveryError',
        'contentKeysIn',
        'countPage',
        'createDeliveryClient',
        'decodeEntities',
        'isExpanded',
        'memoryConditionalStore',
        'pageToolsScript',
        'placeAnalytics',
        'placePageTools',
        'walkRichText',
      ])
    } finally {
      rmSync(join(dir, 'dist'), { recursive: true, force: true })
    }
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
    expect(manifest.exports).toEqual({ '.': './src/index.ts' })
    expect(builtManifest(manifest)).toMatchObject({
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js', default: './dist/index.js' },
      },
      files: ['dist', 'NOTICE'],
    })
    expect(existsSync(join(dir, 'dist'))).toBe(false)
  })

  test('placePageTools adds the back office’s script once, in a frame alone (story 827)', () => {
    const scripts: Array<{ src: string }> = []
    const global = globalThis as Record<string, unknown>
    const had = { document: global.document, window: global.window }
    global.document = {
      scripts,
      createElement: () => ({ src: '', async: false }),
      head: { appendChild: (script: { src: string }) => scripts.push(script) },
    }
    const window: Record<string, unknown> = {}
    window.parent = window
    global.window = window
    try {
      placePageTools('https://cms.example.com')
      expect(scripts).toEqual([])
      window.parent = {}
      placePageTools('https://cms.example.com')
      placePageTools('https://cms.example.com/')
      expect(scripts).toEqual([
        { src: 'https://cms.example.com/crombolo/page-tools.js', async: true } as { src: string },
      ])
    } finally {
      Object.assign(global, had)
    }
  })

  test('depends on nothing, so it runs wherever an app does', () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'packages/delivery-client/package.json'), 'utf8'),
    ) as Manifest
    expect(manifest.dependencies ?? {}).toEqual({})
    const source = readFileSync(join(ROOT, 'packages/delivery-client/src/index.ts'), 'utf8')
    expect(source).not.toMatch(/^import /m)
  })
})
