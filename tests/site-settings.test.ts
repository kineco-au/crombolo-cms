/**
 * Story 058: the dictionary as a map from the Delivery API, and a site's
 * settings: a type marked `siteSettings`, its page a root's child with no
 * address, read by templates as `settings` and by apps from `v2/settings`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DocumentRepository,
  NodeRepository,
  siteEntriesFor,
} from '@crombolo/data'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { generateDeliveryTypes, loadSchemaDirectory } from '@crombolo/schema'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

const API = '/umbraco/delivery/api/v2'

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'
import { siteSettings } from './siteSettings.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage, siteSettings]
  },
})
`

const SETTINGS = (
  helper = 'pageType',
) => `import { ${helper}, textstring } from '@crombolo/crombolo/schema'

export const siteSettings = ${helper}({
  name: 'Site settings',
  siteSettings: true,
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`

/** Writes the settings page's phone, and the root's child pages as links. */
const VIEW = `export default function Page({ model, nav, settings }) {
  const top = nav.ancestors(model).at(-1) ?? model
  return <main data-phone={settings?.value('phone') ?? 'none'}>{nav.children(top).map((c) => c.name).join(',')}</main>
}
`

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': PAGE,
  'components/content-types/siteSettings.type.ts': SETTINGS(),
  'components/content-types/contentPage.tsx': VIEW,
}

/** A site folder with these files, answering its schema folder. */
function files(entries: Record<string, string> = FILES): string {
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-settings-'))
  dirs.push(root)
  writeFiles(root, entries)
  return join(root, 'schema')
}

async function site() {
  const root = join(files(), '..')
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true },
    },
  })
  open.push(h)
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const types = new ContentTypeRepository(db)
  const pageType = (await types.byAlias('contentPage'))?.key as string
  const settingsType = (await types.byAlias('siteSettings'))?.key as string
  const make = async (name: string, parentKey: string | null, phone?: string) => {
    const doc = await docs.create({
      key: crypto.randomUUID(),
      contentTypeKey: phone === undefined ? pageType : settingsType,
      parentKey,
      variants: [{ culture: null, segment: null, name }],
      values:
        phone === undefined ? [] : [{ alias: 'phone', culture: null, segment: null, value: phone }],
    })
    await docs.publish(doc.key, null)
    return doc.key
  }
  const home = await make('Home', null)
  const about = await make('About', home)
  const settings = await make('Settings', home, '+44 1 2345')
  h.server.cache.invalidate()
  await h.server.cache.fresh()
  const visit = async (path: string) => {
    const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
    return { status: response.status, html: await response.text() }
  }
  return { h, make, home, about, settings, visit }
}

describe('a site-settings type', () => {
  test('is read, and refused on a block type', () => {
    const loaded = loadSchemaDirectory(files())
    expect(loaded.problems).toEqual([])
    expect(loaded.set.contentTypes.find((t) => t.alias === 'siteSettings')?.siteSettings).toBe(true)
    const block = loadSchemaDirectory(
      files({
        'schema/schema.ts': SCHEMA_TS,
        'components/content-types/siteSettings.type.ts': SETTINGS('blockType'),
      }),
    )
    expect(block.problems.map((p) => p.message).join()).toContain('is for a page type')
  })
})

describe('the settings page', () => {
  test('has no address, and is left out of navigation and the sitemap', async () => {
    const { h, visit } = await site()
    expect((await visit('/settings')).status).toBe(404)
    const home = await visit('/')
    expect(home.html).toContain('data-phone="+44 1 2345"')
    // The root's children, as a template lists them: the settings page is not one.
    expect(home.html).toContain('>About</main>')
    const sitemap = await (await h.server.fetch(new Request(`${ORIGIN}/sitemap.xml`))).text()
    expect(sitemap).toContain('/about')
    expect(sitemap).not.toContain('settings')
  })

  test('is what v2/settings answers, and content/item by key still reaches it', async () => {
    const { h, settings } = await site()
    const body = await h.json<{
      id: string
      contentType: string
      route: { path: string }
      properties: { phone: string }
    }>(`${API}/settings`)
    expect(body).toMatchObject({
      id: settings,
      contentType: 'siteSettings',
      route: { path: '#' },
      properties: { phone: '+44 1 2345' },
    })
    expect((await h.json<{ id: string }>(`${API}/content/item/${settings}`)).id).toBe(settings)
    const children = await h.json<{ items: { name: string }[] }>(
      `${API}/content?fetch=children:/&take=10`,
    )
    expect(children.items.map((item) => item.name)).toEqual(['About'])
  })

  test('is found under the Start-Item root, and is a 404 for a root with none', async () => {
    const { h, make } = await site()
    const other = await make('Other', null)
    h.server.cache.invalidate()
    await h.server.cache.fresh()
    const response = await h.call(`${API}/settings`, { headers: { 'start-item': other } })
    expect(response.status).toBe(404)
    expect((await h.call(`${API}/settings`, { headers: { 'start-item': 'nowhere' } })).status).toBe(
      404,
    )
  })

  test('is never indexed for site search', async () => {
    const { h, about, settings } = await site()
    const nodes = new NodeRepository(h.server.db)
    const idOf = async (key: string) => (await nodes.byKey(key))?.id as number
    expect(await siteEntriesFor(h.server.db, await idOf(settings))).toEqual([])
    expect((await siteEntriesFor(h.server.db, await idOf(about))).length).toBeGreaterThan(0)
  })

  test('a second, or one deeper, is named by the status check', async () => {
    const { h, home, about, make } = await site()
    await make('Settings again', home, '0')
    await make('Lost settings', about, '0')
    h.server.cache.invalidate()
    await h.server.cache.fresh()
    const findings = await h.server.cache.settingsFindings()
    expect(findings.map((f) => [f.kind, f.name])).toEqual([
      ['deep', 'Lost settings'],
      ['second', 'Settings again'],
    ])
    expect(findings.find((f) => f.kind === 'second')?.counted).toBe('Settings')
    const group = (await (await h.post(`${V1}/health-check-group/Site/check`, {})).json()) as {
      checks: { results: { message: string }[] }[]
    }
    const messages = group.checks.flatMap((check) => check.results.map((r) => r.message)).join('\n')
    expect(messages).toContain('"Settings again" is a second settings page')
    expect(messages).toContain('"Lost settings" is a settings page below another page')
  })

  test('the delivery client reads it, and generated types name the settings type', async () => {
    const { h } = await site()
    const client = createDeliveryClient({
      baseUrl: ORIGIN,
      fetch: (input, init) => h.server.fetch(new Request(input, init)),
    })
    expect((await client.settings())?.contentType).toBe('siteSettings')
    const types = generateDeliveryTypes(loadSchemaDirectory(files()).set)
    expect(types).toContain("settings: 'siteSettings'")
  })
})

describe('v2/dictionary', () => {
  test('every item in the culture, falling back, narrowed by keys', async () => {
    const { h } = await site()
    await h.post(`${V1}/language`, {
      isoCode: 'da-DK',
      name: 'Danish',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: 'en-US',
    })
    const item = async (name: string, translations: Record<string, string>) =>
      expect(
        (
          await h.post(`${V1}/dictionary`, {
            name,
            parent: null,
            translations: Object.entries(translations).map(([isoCode, translation]) => ({
              isoCode,
              translation,
            })),
          })
        ).status,
      ).toBe(201)
    await item('ReadMore', { 'en-US': 'Read more', 'da-DK': 'Læs mere' })
    await item('Back', { 'en-US': 'Back' })
    await item('Empty', {})
    expect(await h.json<Record<string, string>>(`${API}/dictionary`)).toEqual({
      Back: 'Back',
      Empty: '',
      ReadMore: 'Read more',
    })
    expect(
      await (await h.call(`${API}/dictionary`, { headers: { 'accept-language': 'da-DK' } })).json(),
    ).toEqual({ Back: 'Back', Empty: '', ReadMore: 'Læs mere' })
    expect(await h.json<Record<string, string>>(`${API}/dictionary?keys=ReadMore,Missing`)).toEqual(
      {
        ReadMore: 'Read more',
        Missing: '',
      },
    )
    const response = await h.call(`${API}/dictionary`)
    expect(response.headers.get('etag')).toBeTruthy()
    const client = createDeliveryClient({
      baseUrl: ORIGIN,
      fetch: (input, init) => h.server.fetch(new Request(input, init)),
    })
    expect(await client.dictionary(['Back'])).toEqual({ Back: 'Back' })
  })

  test('needs the API key when the API is not public', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'site-settings-'))
    dirs.push(root)
    const h = await signedInServer({
      eachPublished: true,
      config: { deliveryApi: { enabled: true, publicAccess: false, apiKey: 'secret' } },
    })
    open.push(h)
    expect((await h.server.fetch(new Request(`${ORIGIN}${API}/dictionary`))).status).toBe(401)
    expect(
      (
        await h.server.fetch(
          new Request(`${ORIGIN}${API}/dictionary`, { headers: { 'api-key': 'secret' } }),
        )
      ).status,
    ).toBe(200)
    expect((await h.server.fetch(new Request(`${ORIGIN}${API}/settings`))).status).toBe(401)
  })
})
