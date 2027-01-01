/**
 * Search and sharing on a running site: the "Search & sharing" system type,
 * `/sitemap.xml` and `/robots.txt`, the site-wide settings and their
 * precedence, the editor's preview, the not-found page and `umbracoRedirect`.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SEO_FIELDS_PROPERTIES, SYSTEM_CONTENT_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, ensureSystemContentTypes } from '@crombolo/data'
import { exportSchemaSet, loadSchemaDirectory, validateSchemaSet } from '@crombolo/schema'
import type { CromboloConfig } from '@crombolo/server'
import { aboutMain } from './support/about-main.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { inMain, inWorkspace } from './support/in-main.ts'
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

const SEO_KEY = SYSTEM_CONTENT_TYPE_KEYS.SeoFields

const PAGE = `import { contentPicker, pageType, seoFields } from '@crombolo/crombolo/schema'
import { plain } from './plain.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage, plain]
  },
  compositions: [seoFields],
  properties: {
    umbracoRedirect: { type: contentPicker, name: 'Redirect' },
  },
})
`

const PLAIN = `import { pageType } from '@crombolo/crombolo/schema'

export const plain = pageType({ name: 'Plain', allowAtRoot: true })
`

const VIEW = `import { SeoHead } from '@crombolo/crombolo'
export default function Page(props) {
  return <html><head><SeoHead {...props} /></head><body><h1>{props.model.name}</h1></body></html>
}
`

async function site(config: Partial<CromboloConfig> = {}, pageType = PAGE) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'seo-'))
  dirs.push(root)
  const schemaDir = join(root, 'schema')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': pageType,
    'components/content-types/contentPage.tsx': VIEW,
    'components/content-types/plain.type.ts': PLAIN,
    'components/content-types/plain.tsx': VIEW,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir, componentsDir: join(root, 'components'), ...config },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string

  const create = async (
    name: string,
    options: {
      parent?: string
      type?: string
      values?: Array<{ alias: string; value: unknown }>
    } = {},
  ) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: await typeKey(options.type ?? 'contentPage') },
      parent: options.parent ? { id: options.parent } : null,
      values: (options.values ?? []).map((v) => ({ ...v, culture: null, segment: null })),
      variants: [{ culture: null, segment: null, name }],
    })
    if (created.status !== 201) throw new Error(`create ${created.status}: ${await created.text()}`)
    return created.headers.get('umb-generated-resource') as string
  }
  const publish = async (key: string) => {
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    if (published.status !== 200)
      throw new Error(`publish ${published.status}: ${await published.text()}`)
  }
  const page = async (...args: Parameters<typeof create>) => {
    const key = await create(...args)
    await publish(key)
    return key
  }
  const visit = (url: string, init: RequestInit = {}) =>
    h.server.fetch(new Request(url, { redirect: 'manual', ...init }))
  const seoApi = (path: string) => `${BACKOFFICE}/crombolo/api/seo${path}`
  return { h, root, schemaDir, create, publish, page, visit, seoApi, typeKey }
}

describe('the Search & sharing type', () => {
  test('ships with the CMS, so a type composes it without a file', async () => {
    const { h, typeKey } = await site()
    const seo = await new ContentTypeRepository(h.server.db).byKey(SEO_KEY)
    expect(seo?.alias).toBe('seoFields')
    expect(seo?.properties.map((p) => p.alias)).toEqual(SEO_FIELDS_PROPERTIES.map((p) => p.alias))
    const page = await new ContentTypeRepository(h.server.db).byKey(await typeKey('contentPage'))
    expect(page?.compositions.map((c) => c.contentTypeKey.toLowerCase())).toEqual([SEO_KEY])
    expect(await ensureSystemContentTypes(h.server.db)).toEqual([])
  })

  test('cannot be deleted or renamed', async () => {
    const { h } = await site()
    expect((await h.del(`${V1}/document-type/${SEO_KEY}`)).status).toBe(400)
    const type = await h.json<Record<string, unknown>>(`${V1}/document-type/${SEO_KEY}`)
    const renamed = await h.put(`${V1}/document-type/${SEO_KEY}`, { ...type, alias: 'mySeo' })
    expect(renamed.status).toBe(400)
  })

  test('keeps the fields it ships with, but takes new ones', async () => {
    const { h, root, schemaDir } = await site({ schemaWritable: true })
    const type = await h.json<{ properties: Array<Record<string, unknown>> }>(
      `${V1}/document-type/${SEO_KEY}`,
    )
    const removed = await h.put(`${V1}/document-type/${SEO_KEY}`, {
      ...type,
      properties: type.properties.filter((p) => p.alias !== 'seoTitle'),
    })
    expect(removed.status).toBe(400)
    expect(JSON.stringify(await removed.json())).toContain(
      "'Search title' field is provided by Crombolo",
    )

    const extra = {
      ...(type.properties[0] as Record<string, unknown>),
      id: crypto.randomUUID(),
      alias: 'seoKeywords',
      name: 'Keywords',
      sortOrder: 99,
    }
    const extended = await h.put(`${V1}/document-type/${SEO_KEY}`, {
      ...type,
      properties: [...type.properties, extra],
    })
    expect(extended.status).toBe(200)
    // The extension is written down as the site's own file, which still validates.
    const file = join(root, 'components', 'content-types', 'seoFields.type.ts')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('seoKeywords')
    expect(validateSchemaSet(loadSchemaDirectory(schemaDir).set)).toEqual([])
  })

  test('a file that drops a shipped field is refused, naming it', async () => {
    const { root, schemaDir } = await site()
    writeFiles(root, {
      'components/content-types/seoFields.type.ts': `import { composition, textarea } from '@crombolo/crombolo/schema'

export const seoFields = composition({
  key: '${SEO_KEY}',
  name: 'Search & sharing',
  properties: { seoTitle: { type: textarea, name: 'Search title' } },
})
`,
    })
    const messages = validateSchemaSet(loadSchemaDirectory(schemaDir).set).map((p) => p.message)
    expect(messages).toContainEqual(
      expect.stringContaining('"seoTitle" field is provided by Crombolo'),
    )
    expect(messages).toContainEqual(
      expect.stringContaining('"seoDescription" field is provided by Crombolo'),
    )
  })

  test('a type that does not vary cannot compose fields that do', async () => {
    const { root, schemaDir } = await site()
    const file = join(root, 'components', 'content-types', 'contentPage.type.ts')
    writeFiles(root, {
      'components/content-types/shared.type.ts': `import { composition, textstring } from '@crombolo/crombolo/schema'

export const shared = composition({
  name: 'Main',
  variesByCulture: true,
  properties: { tagline: { type: textstring, name: 'Tagline', variesByCulture: true } },
})
`,
    })
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace('compositions: [seoFields]', 'compositions: [seoFields, shared]')
        .replace('import { plain }', "import { shared } from './shared.type.ts'\nimport { plain }"),
    )
    const messages = validateSchemaSet(loadSchemaDirectory(schemaDir).set).map((p) => p.message)
    expect(messages).toContainEqual(
      expect.stringContaining('"shared" has a field that varies by language, "Tagline"'),
    )
  })

  test('export writes no file until a site has extended it', async () => {
    const { h } = await site()
    const set = await exportSchemaSet(h.server.db, '1.0.0')
    expect(set.contentTypes.map((t) => t.alias)).not.toContain('seoFields')
  })
})

describe('the sitemap and robots file', () => {
  test('list the published pages a visitor may see', async () => {
    aboutMain('1123')
    const { h, page, create, visit } = await site()
    const home = await page('Home')
    await page('About', { parent: home })
    await page('Hidden', { parent: home, values: [{ alias: 'seoSitemapHide', value: true }] })
    await create('Draft', { parent: home })
    const response = await visit('http://acme.test/sitemap.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/xml')
    const xml = await response.text()
    expect(xml).toContain('<loc>http://acme.test/</loc>')
    expect(xml).toContain('<loc>http://acme.test/about</loc>')
    expect(xml).not.toContain('hidden')
    expect(xml).not.toContain('draft')

    const robots = await (await visit('http://acme.test/robots.txt')).text()
    expect(robots).toBe('User-agent: *\nAllow: /\n\nSitemap: http://acme.test/sitemap.xml\n')
    expect(h).toBeDefined()
  })

  test('follow a proxy for the address search engines see', async () => {
    const { page, visit } = await site()
    await page('Home')
    const robots = await (
      await visit('http://internal:3000/robots.txt', {
        headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'www.acme.test' },
      })
    ).text()
    expect(robots).toContain('Sitemap: https://www.acme.test/sitemap.xml')
  })

  test('a site kept out of search offers no list and refuses every crawler', async () => {
    const { page, visit } = await site({ seo: { indexable: false } })
    await page('Home')
    expect((await visit('http://acme.test/sitemap.xml')).status).toBe(404)
    expect(await (await visit('http://acme.test/robots.txt')).text()).toBe(
      'User-agent: *\nDisallow: /\n',
    )
    const html = await (await visit('http://acme.test/')).text()
    expect(html).toContain('<meta name="robots" content="noindex" />')
  })
})

describe('the page head', () => {
  test("uses the page's own values, and the site's suffix", async () => {
    const { page, visit } = await site({ seo: { titleSuffix: ' | Acme', siteName: 'Acme Ltd' } })
    await page('Home', {
      values: [
        { alias: 'seoTitle', value: 'Welcome' },
        { alias: 'seoDescription', value: 'All about Acme' },
      ],
    })
    const html = await (await visit('http://acme.test/')).text()
    expect(html).toContain('<title>Welcome | Acme</title>')
    expect(html).toContain('<meta name="description" content="All about Acme" />')
    expect(html).toContain('<link rel="canonical" href="http://acme.test/" />')
    expect(html).toContain('<meta property="og:site_name" content="Acme Ltd" />')
  })
})

describe('site-wide settings', () => {
  test('a value set in the backoffice wins over the config, and clearing it restores it', async () => {
    const { h, seoApi, visit, page } = await site({ seo: { titleSuffix: ' | Config' } })
    await page('Home')
    const before = await h.json<{
      effective: { titleSuffix: string }
      sources: Record<string, string>
    }>(seoApi('/settings'))
    expect(before.effective.titleSuffix).toBe(' | Config')
    expect(before.sources).toMatchObject({ titleSuffix: 'config', robotsTxt: 'default' })

    const saved = await h.put(seoApi('/settings'), {
      titleSuffix: ' | Backoffice',
      robotsTxt: 'User-agent: *\nDisallow: /tmp',
    })
    expect(saved.status).toBe(200)
    expect(await (await visit('http://acme.test/')).text()).toContain(
      '<title>Home | Backoffice</title>',
    )
    expect(await (await visit('http://acme.test/robots.txt')).text()).toContain('Disallow: /tmp')

    const cleared = await h.json<{
      effective: { titleSuffix: string }
      sources: Record<string, string>
    }>(seoApi('/settings'), { method: 'PUT', body: JSON.stringify({ titleSuffix: null }) })
    expect(cleared.effective.titleSuffix).toBe(' | Config')
    expect(cleared.sources).toMatchObject({ titleSuffix: 'config', robotsTxt: 'backoffice' })
  })

  test('refuses a malformed value, and someone without Settings', async () => {
    const { h, seoApi } = await site()
    expect((await h.put(seoApi('/settings'), { indexable: 'yes' })).status).toBe(400)
    const writer = await signInAsGroup(h)
    expect((await writer.call(seoApi('/settings'))).status).toBe(403)
  })
})

describe('the editor preview', () => {
  test('shows saved values before they are published, with where each came from', async () => {
    const { h, page, seoApi } = await site()
    const home = await page('Home')
    const update = await h.put(`${V1}/document/${home}`, {
      values: [
        { alias: 'seoDescription', value: 'Saved, not published', culture: null, segment: null },
      ],
      variants: [{ culture: null, segment: null, name: 'Home' }],
      template: null,
    })
    expect(update.status).toBe(200)
    const preview = await h.json<{
      hasSeoFields: boolean
      published: boolean
      meta: { title: { source: string }; description: { value: string; source: string } }
      snippet: { title: string; description: string }
    }>(seoApi(`/preview?document=${home}`))
    expect(preview.hasSeoFields).toBe(true)
    expect(preview.published).toBe(true)
    expect(preview.meta.title.source).toBe('name')
    expect(preview.meta.description).toEqual({ value: 'Saved, not published', source: 'page' })
    expect(preview.snippet).toMatchObject({ title: 'Home', description: 'Saved, not published' })
  })

  test('says when a type has no Search & sharing fields', async () => {
    aboutMain('1123')
    const { h, create, seoApi } = await site()
    const plain = await create('Plain', { type: 'plain' })
    const preview = await h.json<{ hasSeoFields: boolean; published: boolean }>(
      seoApi(`/preview?document=${plain}`),
    )
    expect(preview).toMatchObject({ hasSeoFields: false, published: false })
  })
})

describe("a type's values (story 317)", () => {
  const HEADED = PAGE.replace(
    'properties: {',
    "properties: {\n    heading: { type: textstring, name: 'Heading' },",
  ).replace('contentPicker, pageType', 'contentPicker, pageType, textstring')

  test('an administrator sets them for every page of the type, in the database and the file', async () => {
    const { h, page, seoApi, visit, root } = await site({}, HEADED)
    const home = await page('Home', { values: [{ alias: 'heading', value: 'Welcome home' }] })

    const before = await h.json<{
      mapping: {
        canEdit: boolean
        properties: Array<{ alias: string; mediaPicker: boolean }>
        type: { alias: string; editable: boolean; pages: number; seo: object }
      }
    }>(seoApi(`/preview?document=${home}`))
    expect(before.mapping).toMatchObject({
      canEdit: true,
      type: { alias: 'contentPage', editable: true, pages: 1, seo: {} },
    })
    expect(before.mapping.properties.find((p) => p.alias === 'seoImage')?.mediaPicker).toBe(true)

    const saved = await inMain(h, (main) =>
      main.put(seoApi('/type'), {
        contentType: 'contentPage',
        seo: { title: '{heading} | Acme', description: '' },
      }),
    )
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ seo: { title: '{heading} | Acme' }, pages: 1 })
    expect(
      readFileSync(join(root, 'components', 'content-types', 'contentPage.type.ts'), 'utf8'),
    ).toContain("seo: { title: '{heading} | Acme' }")
    expect(await (await visit('http://acme.test/')).text()).toContain(
      '<title>Welcome home | Acme</title>',
    )
    const after = await h.json<{ meta: { title: { value: string; source: string } } }>(
      seoApi(`/preview?document=${home}`),
    )
    expect(after.meta.title).toEqual({ value: 'Welcome home | Acme', source: 'type' })

    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Wrong' })
    const { key } = (await opened.json()) as { key: string }
    const wrong = await inWorkspace(h, key).put(seoApi('/type'), {
      contentType: 'contentPage',
      seo: { title: '{nope}' },
    })
    expect(wrong.status).toBe(400)
    expect(((await wrong.json()) as { message: string }).message).toContain('no property "nope"')

    const spring = inWorkspace(h, key)
    const waiting = await spring.put(seoApi('/type'), {
      contentType: 'contentPage',
      seo: { title: '{heading} in spring' },
    })
    expect(waiting.status, await waiting.clone().text()).toBe(200)
    type Shown = { meta: { title: { value: string } }; mapping: { type: { seo: object } } }
    const there = await spring.json<Shown>(seoApi(`/preview?document=${home}`))
    expect(there.meta.title.value).toBe('Welcome home in spring')
    expect(there.mapping.type.seo).toEqual({ title: '{heading} in spring' })
    const here = await h.json<Shown>(seoApi(`/preview?document=${home}`))
    expect(here.meta.title.value).toBe('Welcome home | Acme')
    expect(here.mapping.type.seo).toEqual({ title: '{heading} | Acme' })
  })

  test('an editor sees them, and cannot change them', async () => {
    const { h, page, seoApi } = await site()
    const home = await page('Home')
    const writer = await signInAsGroup(h)
    const opened = await writer.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Theirs' })
    const { key } = (await opened.json()) as { key: string }
    const refused = await inWorkspace(writer, key).put(seoApi('/type'), {
      contentType: 'contentPage',
      seo: {},
    })
    expect(refused.status).toBe(403)
    const preview = await writer.json<{ mapping: { canEdit: boolean; properties: unknown[] } }>(
      seoApi(`/preview?document=${home}`),
    )
    expect(preview.mapping).toMatchObject({ canEdit: false, properties: [] })
  })

  test('where the files are read-only, they change with a deploy', async () => {
    const { h, page, seoApi } = await site({ schemaWritable: false })
    const home = await page('Home')
    const preview = await h.json<{ mapping: { type: { editable: boolean } } }>(
      seoApi(`/preview?document=${home}`),
    )
    expect(preview.mapping.type.editable).toBe(false)
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Titles' })
    const { key } = (await opened.json()) as { key: string }
    const refused = await inWorkspace(h, key).put(seoApi('/type'), {
      contentType: 'contentPage',
      seo: { title: 'x' },
    })
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { message: string }).message).toContain('with a deploy')
  })
})

describe('addresses nothing answers', () => {
  test('render the chosen page with a not-found status', async () => {
    const { h, page, visit, seoApi } = await site()
    const home = await page('Home')
    const missing = await page('Page not found', { parent: home })
    expect(await (await visit('http://acme.test/nowhere')).text()).toBe('Not Found')

    await h.put(seoApi('/settings'), { notFoundPage: [{ document: missing }] })
    const response = await visit('http://acme.test/nowhere')
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('<h1>Page not found</h1>')
  })

  test('umbracoRedirect sends the visitor on, temporarily', async () => {
    const { page, visit } = await site()
    const home = await page('Home')
    const target = await page('Target', { parent: home })
    await page('Old', {
      parent: home,
      values: [{ alias: 'umbracoRedirect', value: `umb://document/${target.replaceAll('-', '')}` }],
    })
    const response = await visit('http://acme.test/old?from=menu')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/target?from=menu')
  })
})
