/**
 * Story 636: the page a server on an older release answers while the site is upgraded, collected
 * with what it uses, chosen per hostname and language, and the built-in page when there is none.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { announceHolding, ContentTypeRepository, endHolding, readHoldingAck } from '@crombolo/data'
import {
  BUILT_IN_HOLDING_PAGE,
  collectHoldingPages,
  cultureOfRequest,
  type HoldingCopy,
  holdingResponse,
  referencesInCss,
  referencesInHtml,
} from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

describe('what a page refers to', () => {
  test('its stylesheets, scripts, pictures and inline styles, not its links', () => {
    const refs = referencesInHtml(`
      <link rel="stylesheet" href="/site.css"><script src='/app.js'></script>
      <img src="/media/a.png" srcset="/media/a-2x.png 2x, /media/a-3x.png 3x">
      <a href="/elsewhere">x</a><div style="background:url('/bg.jpg')"></div>
      <style>@font-face{src:url(/fonts/f.woff2)}</style>`)
    expect(refs.sort()).toEqual(
      [
        '/site.css',
        '/app.js',
        '/media/a.png',
        '/media/a-2x.png',
        '/media/a-3x.png',
        '/bg.jpg',
        '/fonts/f.woff2',
      ].sort(),
    )
  })

  test("a stylesheet's imports, fonts and pictures, not inline data", () => {
    expect(
      referencesInCss(
        `@import "base.css"; a{background:url("i.png")} b{background:url(data:image/png;base64,AA)}`,
      ).sort(),
    ).toEqual(['base.css', 'i.png'])
  })
})

const files: Record<string, { type: string; body: string; cache?: string; status?: number }> = {
  '/back-soon': {
    type: 'text/html',
    body: '<link rel="stylesheet" href="/site.css"><img src="/members/p.png"><img src="https://cdn.example/x.png"><img src="/big.png">',
  },
  '/site.css': { type: 'text/css', body: '@import "/base.css"; body{background:url(/bg.png)}' },
  '/base.css': { type: 'text/css', body: 'p{color:red}' },
  '/bg.png': { type: 'image/png', body: 'PNG' },
  '/members/p.png': { type: 'image/png', body: 'secret', cache: 'private, no-store' },
  '/big.png': { type: 'image/png', body: 'x'.repeat(5_000) },
}

const answer = async (request: Request) => {
  const found = files[new URL(request.url).pathname]
  if (!found) return new Response('', { status: 404 })
  return new Response(found.body, {
    status: found.status ?? 200,
    headers: { 'content-type': found.type, 'cache-control': found.cache ?? 'public' },
  })
}

describe('collecting the holding page', () => {
  test('takes what it uses on this site, within the limit, and leaves out the rest', async () => {
    const copy = await collectHoldingPages({
      rules: [{ document: 'k' }],
      domains: [],
      urlOf: async () => '/back-soon',
      fetch: answer,
      defaultHost: 'site.example',
      pageLimit: 2_000,
    })
    expect(copy.fallback).toBeNull()
    const page = copy.pages[0]
    expect([...(page?.files.keys() ?? [])].sort()).toEqual(['/base.css', '/bg.png', '/site.css'])
    expect(page?.left).toEqual(
      expect.arrayContaining([
        { url: '/members/p.png', why: 'not public' },
        { url: 'https://cdn.example/x.png', why: 'on another site' },
        { url: '/big.png', why: 'past the size limit' },
      ]),
    )
    expect(copy.bytes).toBe(page?.bytes ?? -1)
  })

  test('says why the built-in page answers when none is chosen or it does not render', async () => {
    const none = await collectHoldingPages({
      rules: [],
      domains: [],
      urlOf: async () => undefined,
      fetch: answer,
      defaultHost: 'site.example',
    })
    expect(none.fallback).toBe('no holding page is chosen')
    const failing = await collectHoldingPages({
      rules: [{ document: 'k' }],
      domains: [],
      urlOf: async () => '/missing',
      fetch: answer,
      defaultHost: 'site.example',
    })
    expect(failing.fallback).toBe('/missing answered 404')
  })
})

describe('answering while holding', () => {
  const page = (rule: HoldingCopy['pages'][number]['rule'], html: string, file?: string) => ({
    rule,
    url: 'http://x/',
    html,
    files: new Map(
      file ? [[file, { type: 'text/css', bytes: new TextEncoder().encode('css') }]] : [],
    ),
    bytes: html.length,
    left: [],
  })
  const copy: HoldingCopy = {
    pages: [
      page({ document: 'a' }, 'fallback page', '/site.css'),
      page({ document: 'b', host: 'b.example' }, 'b page'),
      page({ document: 'c', host: 'b.example', culture: 'fr-FR' }, 'b in french'),
    ],
    domains: [
      { domainName: 'b.example/en', isoCode: 'en-US' },
      { domainName: 'b.example/fr', isoCode: 'fr-FR' },
    ],
    bytes: 0,
    fallback: null,
  }

  test('the language a request is in, by the longest address bound to one', () => {
    expect(cultureOfRequest(copy.domains, 'b.example', '/fr/about')).toBe('fr-FR')
    expect(cultureOfRequest(copy.domains, 'b.example:443', '/en')).toBe('en-US')
    expect(cultureOfRequest(copy.domains, 'a.example', '/fr')).toBeNull()
  })

  test('each hostname and language its own page, 503 with Retry-After; files at their address', async () => {
    const at = async (url: string) => {
      const response = holdingResponse(copy, new Request(url))
      return {
        status: response.status,
        retry: response.headers.get('retry-after'),
        text: await response.text(),
      }
    }
    expect(await at('http://b.example/fr/x')).toEqual({
      status: 503,
      retry: '60',
      text: 'b in french',
    })
    expect((await at('http://b.example/en/x')).text).toBe('b page')
    expect((await at('http://a.example/anything')).text).toBe('fallback page')
    expect(await at('http://a.example/site.css')).toEqual({ status: 200, retry: null, text: 'css' })
  })

  test('the built-in page when nothing was collected', async () => {
    const response = holdingResponse(undefined, new Request('http://a.example/'))
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).toBe(BUILT_IN_HOLDING_PAGE)
    expect(text).toContain('A new bake is on the way')
  })
})

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const PAGE_VIEW = `export default async function Page({ model }) {
  return (
    <main>
      <link rel="stylesheet" href="/holding.css" />
      <h1>{model.text('title')}</h1>
    </main>
  )
}
`

const dirs: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.server.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

async function site() {
  const root = mkdtempSync(join(process.cwd(), 'output', 'holding-page-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': PAGE_VIEW,
    'public/holding.css': 'body{background:url(/crumb.svg)}',
    'public/crumb.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      publicDir: join(root, 'public'),
    },
  })
  open.push(h)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key as string
  const create = async (name: string, parent: string | null) => {
    const made = await h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  return { h, create }
}

const announce = (h: Harness) =>
  announceHolding(h.server.db, {
    release: '9999.0.0',
    steps: ['SomeContract'],
    by: 'test',
    at: new Date().toISOString(),
  })

describe('a server on an older release steps aside', () => {
  test('told of a step it cannot follow, it collects its page, says so, and answers only that', async () => {
    const { h, create } = await site()
    const home = await create('Home', null)
    const holding = await create('Back soon', home)
    const saved = await h.put(`${BACKOFFICE}/crombolo/api/seo/settings`, {
      holdingPage: [{ document: holding }],
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect((await h.server.fetch(new Request('http://localhost/'))).status).toBe(200)

    await announce(h)
    await h.server.poll()

    const nodeId = (
      await h.server.fetch(new Request('http://localhost/health')).then((r) => r.json())
    ).nodeId as string
    const ack = await readHoldingAck(h.server.db, nodeId)
    expect(ack).toMatchObject({ pages: 1, fallback: null })
    expect(ack?.bytes).toBeGreaterThan(0)

    const page = await h.server.fetch(new Request('http://localhost/anything'))
    expect(page.status).toBe(503)
    expect(page.headers.get('retry-after')).toBe('60')
    expect(await page.text()).toContain('Back soon')
    const css = await h.server.fetch(new Request('http://localhost/holding.css'))
    expect(css.status).toBe(200)
    expect(await css.text()).toContain('crumb.svg')
    expect((await h.server.fetch(new Request('http://localhost/crumb.svg'))).status).toBe(200)
    expect(
      (
        await h.server.fetch(
          new Request(`http://localhost${BACKOFFICE}/management/api/v1/server/status`),
        )
      ).status,
    ).toBe(503)

    const health = await h.server.fetch(new Request('http://localhost/health'))
    expect(health.status).toBe(503)
    expect(await health.json()).toMatchObject({ ok: false, holding: true })
  })

  test('with no page chosen it answers the built-in one; withdrawn, it serves again', async () => {
    const { h, create } = await site()
    await create('Home', null)
    await announce(h)
    await h.server.poll()
    const held = await h.server.fetch(new Request('http://localhost/'))
    expect(held.status).toBe(503)
    expect(await held.text()).toContain('A new bake is on the way')

    await endHolding(h.server.db, [])
    await h.server.poll()
    const back = await h.server.fetch(new Request('http://localhost/'))
    expect(back.status).toBe(200)
    expect((await h.server.fetch(new Request('http://localhost/health'))).status).toBe(200)
  })

  test('an announcement for its own release, or an earlier one, changes nothing', async () => {
    const { h, create } = await site()
    await create('Home', null)
    await announceHolding(h.server.db, {
      release: '0.0.1',
      steps: ['Old'],
      by: 'test',
      at: new Date().toISOString(),
    })
    await h.server.poll()
    expect((await h.server.fetch(new Request('http://localhost/'))).status).toBe(200)
  })
})
