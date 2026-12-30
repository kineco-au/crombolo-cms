/**
 * Several pages at the top of the content tree, as Umbraco sites use them: several sites in one
 * installation, each on its own hostname; a tree per language; shared content in a tree of its own
 * that visitors never reach; and a site moved to a new tree by moving its hostname.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const LANGUAGES = `import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })
export const frFR = language({ iso: 'fr-FR', name: 'French' })
`

const PAGE = `import { contentPicker, pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: {
    title: { type: textstring, name: 'Title' },
    shared: { type: contentPicker, name: 'Main' },
  },
})
`

const PAGE_VIEW = `export default async function Page({ model, culture }) {
  const shared = await model.value('shared')
  return (
    <main>
      <h1>{model.text('title')}</h1>
      <i>{culture ?? 'none'}</i>
      {shared ? <p>shared: {shared.name}</p> : null}
    </main>
  )
}
`

/** Shared content: a type with no view, so it is never a page of its own. */
const SETTINGS = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const settings = pageType({
  name: 'Settings',
  allowAtRoot: true,
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'multi-site-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'schema/languages.ts': LANGUAGES,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': PAGE_VIEW,
    'components/content-types/settings.type.ts': SETTINGS,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      pages: { notFound: '/not-found' },
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const pageType = (await types.byAlias('contentPage'))?.key as string
  const settingsType = (await types.byAlias('settings'))?.key as string

  const create = async (
    name: string,
    parent: string | null,
    options: { type?: string; values?: Record<string, unknown>; culture?: string } = {},
  ) => {
    const culture = options.culture ?? null
    const values = Object.entries(options.values ?? { title: name }).map(([alias, value]) => ({
      alias,
      culture: alias === 'title' ? culture : null,
      segment: null,
      value,
    }))
    const made = await h.post(`${V1}/document`, {
      documentType: { id: options.type ?? pageType },
      parent: parent ? { id: parent } : null,
      values,
      variants: [{ culture, segment: null, name }],
    })
    expect(made.status, `creating ${name}: ${await made.clone().text()}`).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture }],
    })
    expect(published.status, `publishing ${name}: ${await published.clone().text()}`).toBe(200)
    return key
  }
  const bind = async (key: string, domains: Array<{ domainName: string; isoCode: string }>) => {
    const saved = await h.put(`${V1}/document/${key}/domains`, {
      defaultIsoCode: domains[0]?.isoCode ?? null,
      domains,
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const visit = async (url: string) => {
    const response = await h.server.fetch(new Request(url))
    return { status: response.status, text: await response.text() }
  }
  return { h, create, bind, visit, settingsType }
}

describe('several sites in one installation', () => {
  async function twoSites() {
    const s = await site()
    const brandA = await s.create('Brand A', null)
    await s.create('About', brandA, { values: { title: 'About A' } })
    await s.create('Not found', brandA, { values: { title: 'Lost on A' } })
    const brandB = await s.create('Brand B', null)
    await s.create('About', brandB, { values: { title: 'About B' } })
    await s.create('Not found', brandB, { values: { title: 'Lost on B' } })
    await s.bind(brandA, [{ domainName: 'a.example', isoCode: 'en-US' }])
    await s.bind(brandB, [{ domainName: 'b.example', isoCode: 'en-US' }])
    return { ...s, brandA, brandB }
  }

  test('each hostname serves its own site, the same address answering a different page', async () => {
    const { visit } = await twoSites()
    expect((await visit('http://a.example/')).text).toContain('<h1>Brand A</h1>')
    expect((await visit('http://b.example/')).text).toContain('<h1>Brand B</h1>')
    expect((await visit('http://a.example/about')).text).toContain('<h1>About A</h1>')
    expect((await visit('http://b.example/about')).text).toContain('<h1>About B</h1>')
  })

  test("a missing page answers each site's own not-found page", async () => {
    const { visit } = await twoSites()
    const onA = await visit('http://a.example/nowhere')
    expect(onA.status).toBe(404)
    expect(onA.text).toContain('Lost on A')
    const onB = await visit('http://b.example/nowhere')
    expect(onB.status).toBe(404)
    expect(onB.text).toContain('Lost on B')
  })

  test("each site's sitemap lists its own pages alone", async () => {
    const { visit } = await twoSites()
    const sitemap = (await visit('http://a.example/sitemap.xml')).text
    expect(sitemap).toContain('a.example/about')
    expect(sitemap).not.toContain('b.example')
  })

  test("a group given one site's tree sees and opens that site alone", async () => {
    const { h, brandA, brandB } = await twoSites()
    const made = await h.post(`${V1}/user-group`, {
      name: 'Brand B editors',
      alias: 'brandBEditors',
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: { id: brandB },
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: ['Umb.Document.Read'],
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const editor = await signInAsGroup(h, 'brandBEditors')
    const root = await editor.json<{ items: Array<{ id: string }> }>(
      `${V1}/tree/document/root?skip=0&take=100`,
    )
    expect(root.items.map((i) => i.id)).toEqual([brandB])
    const own = await editor.call(`${V1}/document/${brandB}`)
    expect(own.status, await own.clone().text()).toBe(200)
    expect((await editor.call(`${V1}/document/${brandA}`)).status).toBe(403)
  })
})

describe('a tree per language', () => {
  test('each language has its own tree, served under its own address and in its culture', async () => {
    const { create, bind, visit } = await site()
    const english = await create('English', null)
    await create('About', english, { values: { title: 'About us' } })
    const french = await create('Français', null)
    await create('A propos', french, { values: { title: 'À propos' } })
    await bind(english, [{ domainName: 'example.test/en', isoCode: 'en-US' }])
    await bind(french, [{ domainName: 'example.test/fr', isoCode: 'fr-FR' }])

    const about = await visit('http://example.test/en/about')
    expect(about.text).toContain('<h1>About us</h1>')
    expect(about.text).toContain('<i>en-US</i>')
    const propos = await visit('http://example.test/fr/a-propos')
    expect(propos.text).toContain('<h1>À propos</h1>')
    expect(propos.text).toContain('<i>fr-FR</i>')
    expect((await visit('http://example.test/en/a-propos')).status).toBe(404)
  })
})

describe('shared content in a tree of its own', () => {
  test("a site's pages show what they pick from it, and it is never a page itself", async () => {
    const { create, bind, visit, settingsType } = await site()
    const shared = await create('Contact details', null, {
      type: settingsType,
      values: { phone: '01234 567890' },
    })
    const home = await create('Home', null, { values: { title: 'Home', shared } })
    await bind(home, [{ domainName: 'site.example', isoCode: 'en-US' }])

    expect((await visit('http://site.example/')).text).toContain('shared: Contact details')
    expect((await visit('http://site.example/contact-details')).status).toBe(404)
    expect((await visit('http://localhost/contact-details')).status).toBe(404)
  })
})

describe('a site moved to a new tree', () => {
  test('moving its hostname to the new tree serves the new site there at once', async () => {
    const { create, bind, visit } = await site()
    const old = await create('Old site', null)
    await bind(old, [{ domainName: 'live.example', isoCode: 'en-US' }])
    const next = await create('New site', null)
    expect((await visit('http://live.example/')).text).toContain('<h1>Old site</h1>')

    await bind(old, [])
    await bind(next, [{ domainName: 'live.example', isoCode: 'en-US' }])
    expect((await visit('http://live.example/')).text).toContain('<h1>New site</h1>')
  })
})
