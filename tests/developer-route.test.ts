/**
 * Story 805: how a page's address was matched, which middleware ran in its preview, a redirect with
 * the component that made it, and what a visitor there is sent: in a preview's report, a
 * workspace's, and as the command prints it. What did not run is never said to have.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DeveloperReport, ReportRoute, ReportVisitor } from '@crombolo/common'
import {
  ContentTypeRepository,
  DomainRepository,
  LanguageRepository,
  PublicAccessRepository,
} from '@crombolo/data'
import { resolveCacheSettings } from '@crombolo/render'
import { PARTS } from '../packages/cli/src/support/inspect.ts'
import { type PageSharing, sentAfter, visitorOf } from '../packages/server/src/developer-route.ts'
import { aboutMain } from './support/about-main.ts'
import { commandBeside } from './support/command.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { routeOf } = (await import(`${PLUGIN}/developer-tools-route-model.js`)) as Loose

const shared = (more: Partial<Extract<PageSharing, { lifetime: unknown }>> = {}): PageSharing => ({
  status: 'shared',
  lifetime: undefined,
  checkedWithoutRendering: false,
  memberFiles: [],
  content: undefined as never,
  ...more,
})
const visitor = (more: Partial<ReportVisitor> = {}): ReportVisitor => ({
  status: 'shared',
  keptFor: null,
  memberFiles: [],
  ...more,
})

describe('what a visitor is sent', () => {
  const caching = resolveCacheSettings({ checkFloor: 120 })
  const kept = (sharing: PageSharing) => {
    const { status, keptFor, cacheControl } = visitorOf(sharing, caching)
    return [status, keptFor, cacheControl]
  }

  test('is the lifetime its answer is sent with', () => {
    expect(kept(shared())).toEqual(['shared', null, undefined])
    expect(kept(shared({ lifetime: { maxAge: 300 } }))).toEqual([
      'shared',
      300,
      'public, max-age=300',
    ])
    expect(kept(shared({ lifetime: 'none' }))).toEqual(['shared', 0, 'no-store'])
    // One checked with the site is kept: for the floor, or asked about each time.
    const checked = { maxAge: 0, check: true }
    expect(kept(shared({ lifetime: checked }))[1]).toBe(120)
    expect(kept(shared({ lifetime: checked, checkedWithoutRendering: true }))).toEqual([
      'shared',
      null,
      'public, max-age=0',
    ])
    expect(kept(shared({ status: 'notShared', lifetime: { maxAge: 300 } }))).toEqual([
      'notShared',
      null,
      undefined,
    ])
  })

  test('names files as the site has them, and where the visitor is sent on to', () => {
    const files = visitorOf(shared({ memberFiles: ['views-3f/shared/hello.tsx'] }), caching)
    expect(files.memberFiles).toEqual(['components/shared/hello.tsx'])
    expect(visitorOf(shared(), caching, '/new')).toMatchObject({
      status: 'redirected',
      location: '/new',
    })
    expect(visitorOf({ status: 'unpublished' }, caching, '/new').status).toBe('unpublished')
  })

  test('is private where a middleware made it so, and as long as one said', () => {
    const page = visitor({ keptFor: 300, cacheControl: 'public, max-age=300' })
    expect(sentAfter(page, { personal: false })).toBe(page)
    expect(sentAfter(page, { personal: true })).toEqual(visitor({ status: 'notShared' }))
    expect(sentAfter(page, { personal: false, cacheControl: 'private' }).status).toBe('notShared')
    expect(sentAfter(page, { personal: false, cacheControl: 'public, max-age=60' }).keptFor).toBe(
      60,
    )
    const gone = visitor({ status: 'membersOnly' })
    expect(sentAfter(gone, { personal: true })).toBe(gone)
  })
})

describe('the words of the tab', () => {
  const route = (more: Partial<ReportRoute> = {}): ReportRoute => ({
    address: '/es/',
    domain: 'harbour.example',
    language: { code: 'es-ES', name: 'Spanish (Spain)' },
    typeName: 'Home page',
    template: { file: 'components/content-types/homePage.tsx' },
    middleware: [{ name: 'members', stage: 'request', ran: true }],
    visitor: visitor({ keptFor: 300 }),
    ...more,
  })
  const report = (more: Partial<ReportRoute> = {}, of: Partial<DeveloperReport> = {}) =>
    ({
      version: 1,
      page: { key: 'h', name: 'Home', type: 'homePage', culture: 'es-ES', url: '/es/' },
      status: 'drawn',
      components: [],
      route: route(more),
      ...of,
    }) as unknown as DeveloperReport
  const sent = (more: Partial<ReportVisitor>, ran = true) =>
    routeOf(report({ visitor: visitor(more), middleware: [{ name: 'm', stage: 'request', ran }] }))
      .sent
  const printed = (one: DeveloperReport) => PARTS.route(one).join('\n')

  test('say what is drawn', () => {
    expect(routeOf(report()).answered).toMatchObject({
      address: '/es/',
      domain: 'harbour.example',
      language: 'Spanish (Spain)',
      page: 'Home',
      type: 'Home page',
      template: { name: 'components/content-types/homePage.tsx' },
      redirect: undefined,
    })
    expect(routeOf(report()).sent).toEqual({
      shared: 'Yes, for 5 minutes',
      own: 'No',
      ownFiles: [],
    })
    expect(routeOf({ ...report(), route: undefined })).toBeUndefined()
  })

  test('say no more of a copy than is known', () => {
    expect(sent({}).shared).toBe('Yes')
    expect(sent({ keptFor: 0 }).shared).toBe('No')
    expect(sent({ status: 'notShared' }).shared).toBe('No')
    expect(sent({ keptFor: 60 }, false).shared).toBe('Yes, for 1 minute, before middleware')
    const own = sent({ keptFor: 60, memberFiles: ['components/a.tsx'] })
    expect(own).toMatchObject({
      shared: 'Yes, for 1 minute, for signed-out visitors',
      ownFiles: ['components/a.tsx'],
    })
    expect(sent({ status: 'membersOnly' })).toMatchObject({ shared: 'No', own: 'Yes' })
    expect(sent({ status: 'unpublished' }).text).toContain('Not published')
    expect(sent({ status: 'redirected', location: '/new' })).toEqual({ redirect: { to: '/new' } })
  })

  test('are the command’s too', () => {
    const said = printed(
      report({
        middleware: [
          { name: 'headers', stage: 'request', ran: true },
          { name: 'members', stage: 'page', ran: false },
        ],
      }),
    )
    expect(said).toMatch(/Language {4}Spanish \(Spain\) \(es-ES\)\n/)
    expect(said).toMatch(/Middleware {2}1\. headers\n {16}2\. members {2}\(not run here\)\n/)
    expect(said).toContain('Shared copy          Yes, for 5 minutes, before middleware')
    expect(printed(report({ middlewareError: 'It broke.' }))).toMatch(/Middleware {2}It broke\./)
    expect(printed(report({ visitor: visitor({ status: 'unpublished' }) }))).toContain(
      'Not published, so there is nothing to share yet.',
    )
  })
})

const template = (body: string, before = '') => `${before}
export default ({ model${body.includes('member') ? ', member' : ''} }) => (
  <html lang="en"><head><title>{model.name}</title></head><body>${body}</body></html>
)
`
const type = (name: string) => `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${name} = pageType({
  name: '${name === 'contentPage' ? 'Content page' : name}',
  allowAtRoot: true,
  get allowChildren() {
    return [${name}]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

describe('on a site', () => {
  let h: Harness
  let root: string
  let workspace: string
  let listening: ReturnType<typeof Bun.serve>
  const pages: Record<string, string> = {}
  let ran: string[] = []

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
  /** The report of a preview, as the frame asks for it: by the page's key, or at an address. */
  const previewed = async (key: string, path = `/${key}`, inside?: string) => {
    await send(
      'GET',
      `${V1}/document/${key}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      inside,
    )
    ran = []
    const html = await (await h.call(path, { headers: { 'sec-fetch-dest': 'iframe' } })).text()
    const id = /data-report="([^"]+)"/.exec(html)?.[1]
    expect(id, html).toBeDefined()
    const read = await h.call(`${BACKOFFICE}/crombolo/api/preview/report/${id}`)
    const report = (await read.json()) as DeveloperReport
    return { report, route: report.route as ReportRoute, html }
  }

  beforeAll(async () => {
    root = mkdtempSync(join(process.cwd(), 'output', 'developer-route-'))
    const types = ['contentPage', 'greeted', 'gated', 'cookied']
    writeFiles(root, {
      'package.json': '{ "name": "site", "type": "module" }\n',
      'schema/schema.ts': SCHEMA_TS,
      ...Object.fromEntries(
        types.map((name) => [`components/content-types/${name}.type.ts`, type(name)]),
      ),
      'components/content-types/contentPage.tsx': template('<h1>{model.name}</h1>'),
      'components/content-types/greeted.tsx': template(
        '<Hello member={member} />',
        "import { Hello } from '../shared/hello.tsx'\n",
      ),
      'components/shared/hello.tsx':
        'export const Hello = ({ member }) => <p>{member ? member.name : "Hello"}</p>\n',
      'components/content-types/gated.tsx': template(
        '<TradeGate />',
        "import { TradeGate } from '../shared/gate.tsx'\n",
      ),
      'components/shared/gate.tsx': `import { redirect } from '@crombolo/crombolo/navigation'
export const TradeGate = () => redirect('/sign-in')
`,
      'components/content-types/cookied.tsx': `import { cookies } from '@crombolo/crombolo/headers'
export default async () => {
  const seen = await cookies()
  return <html lang="en"><body>{seen.get('a')?.value ?? 'none'}</body></html>
}
`,
    })
    const passes = (name: string) => async (_request: Request, next: () => Promise<Response>) => {
      ran.push(name)
      return next()
    }
    aboutMain('1123')
    h = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: root,
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.cache', 'components'),
        sqliteFile: join(root, 'site.sqlite'),
        schemaWritable: true,
        workspaces: true,
        cliTokens: true,
        developerTools: true,
        cache: { maxAge: 300 },
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          oidcIssuers: [],
        },
        middleware: {
          request: [
            { name: 'security-headers', handle: passes('security-headers') },
            { name: 'old-shop', matcher: '/shop/:path*', handle: passes('old-shop') },
            {
              name: 'basket',
              matcher: '/basket',
              handle: async (_request, next, { cookies }) => {
                cookies.get('basket')
                return next()
              },
            },
          ],
          page: [{ name: 'audit', handle: passes('audit') }],
        },
      },
    })
    h.server.jobs.stop()
    const repository = new ContentTypeRepository(h.server.db)
    const make = async (name: string, alias: string, parent?: string, publish = true) => {
      const created = await send('POST', `${V1}/document`, {
        documentType: { id: (await repository.byAlias(alias))?.key },
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      })
      const key = created.headers.get('umb-generated-resource') as string
      if (publish)
        await send('PUT', `${V1}/document/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        })
      pages[name] = key
      return key
    }
    const home = await make('Home', 'contentPage')
    await make('Shop', 'contentPage', home)
    await make('Basket', 'contentPage', home)
    await make('Draft', 'contentPage', home, false)
    const secret = await make('Secret', 'contentPage', home)
    await make('Greeted', 'greeted')
    await make('Gated', 'gated')
    await make('Cookied', 'cookied')
    await new PublicAccessRepository(h.server.db).save({
      nodeKey: secret,
      loginNodeKey: home,
      errorNodeKey: home,
      memberGroupNames: ['Staff'],
      memberUserNames: [],
    })
    const opened = await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    workspace = ((await opened.json()) as { key: string }).key
    await send('PUT', `${BACKOFFICE}/crombolo/api/preview/developer-tools`, { on: true })
    listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    writeFileSync(join(root, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  }, 120_000)
  afterAll(async () => {
    await listening?.stop(true)
    await h?.db.close()
    rmSync(root, { recursive: true, force: true })
  })

  test('a preview says how its page’s address is matched, and which middleware ran in it', async () => {
    const { route, html } = await previewed(pages.Home as string)
    expect(html).toContain('<h1>')
    const [language] = await new LanguageRepository(h.server.db).all()
    expect(route).toEqual({
      address: '/',
      domain: null,
      language: { code: language?.isoCode as string, name: language?.cultureName as string },
      typeName: 'Content page',
      template: { file: 'components/content-types/contentPage.tsx' },
      middleware: [
        { name: 'security-headers', stage: 'request', ran: true },
        { name: 'audit', stage: 'page', ran: true },
      ],
      visitor: {
        status: 'shared',
        cacheControl: 'public, max-age=300, stale-if-error=604800',
        keptFor: 300,
        memberFiles: [],
      },
    })
    expect(ran).toEqual(['security-headers', 'audit'])
    // What a visitor is really sent.
    const live = await h.server.fetch(new Request(`${ORIGIN}/`))
    expect(live.headers.get('cache-control')).toBe(route.visitor.cacheControl as string)
  })

  test('one that takes the address and did not run in the preview is marked so', async () => {
    const byKey = await previewed(pages.Shop as string)
    expect(ran).toEqual(['security-headers', 'audit'])
    expect(byKey.route.address).toBe('/shop')
    expect(byKey.route.middleware.map(({ name, ran }) => [name, ran])).toEqual([
      ['security-headers', true],
      ['old-shop', false],
      ['audit', true],
    ])
    // Followed to in the frame, the address itself is asked for, and it runs.
    const followed = await previewed(pages.Shop as string, '/shop')
    expect(ran).toEqual(['security-headers', 'old-shop', 'audit'])
    expect(followed.route.address).toBe('/shop')
    expect(followed.route.middleware.every((one) => one.ran)).toBe(true)
  })

  test('a middleware that reads the visitor’s cookies leaves no copy to share', async () => {
    expect((await previewed(pages.Basket as string)).route.visitor.status).toBe('shared')
    const { route } = await previewed(pages.Basket as string, '/basket')
    expect(route.visitor).toEqual({ status: 'notShared', keptFor: null, memberFiles: [] })
    const live = await h.server.fetch(new Request(`${ORIGIN}/basket`))
    expect(live.headers.get('cache-control')).toBe('private, no-store')
  })

  test('a redirect the page’s code made names the component that made it', async () => {
    const { report, route } = await previewed(pages.Gated as string)
    expect(report).toMatchObject({ status: 'outcome', outcome: { location: '/sign-in' } })
    expect(routeOf(report).answered.redirect).toMatchObject({
      to: '/sign-in',
      by: 'TradeGate',
      href: expect.stringContaining('gate'),
    })
    expect(route.template).toEqual({ file: 'components/content-types/gated.tsx' })
    expect(route.visitor).toMatchObject({ status: 'redirected', location: '/sign-in' })
  })

  test('what a page reads of its visitor is told as the Info tab tells it', async () => {
    const greeted = await previewed(pages.Greeted as string)
    expect(greeted.route.visitor).toMatchObject({
      status: 'shared',
      memberFiles: ['components/shared/hello.tsx', 'components/content-types/greeted.tsx'].sort(),
    })
    expect((await previewed(pages.Cookied as string)).route.visitor.status).toBe('notShared')
    expect((await previewed(pages.Secret as string)).route.visitor.status).toBe('membersOnly')
    const draft = (await previewed(pages.Draft as string)).route
    expect([draft.address, draft.domain, draft.visitor.status]).toEqual([null, null, 'unpublished'])
  })

  test('a workspace’s preview is told of its own page', async () => {
    const { report, route } = await previewed(
      pages.Greeted as string,
      `/${pages.Greeted}`,
      workspace,
    )
    expect(report.workspace?.key).toBe(workspace)
    expect(route).toMatchObject({
      address: '/greeted',
      template: { file: 'components/content-types/greeted.tsx' },
      visitor: { status: 'shared', keptFor: 300 },
    })
    expect(route.visitor.memberFiles).toContain('components/shared/hello.tsx')
  }, 60_000)

  test('the command prints it of a hosted site, in Main and in a workspace', async () => {
    const { token } = (await (
      await send('POST', `${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'route' })
    ).json()) as { token: string }
    const run = (...args: string[]) =>
      commandBeside(['content', 'inspect', ...args, '--profile', 'prod'], {
        cwd: root,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
    ran = []
    const shop = await run('/Home/Shop', '--route')
    expect(shop.code, shop.err).toBe(0)
    expect(shop.out).toMatch(/Address +\/shop\n/)
    expect(shop.out).toMatch(/Template +components\/content-types\/contentPage\.tsx\n/)
    expect(shop.out).toMatch(/1\. security-headers {2}\(not run here\)\n +2\. old-shop/)
    expect(shop.out).toContain('Yes, for 5 minutes, before middleware')
    expect(shop.out).not.toContain('drawing')
    expect(ran).toEqual([])

    const gated = await run('/Gated', '--route', '--workspace', 'Spring')
    expect(gated.code, gated.err).toBe(0)
    expect(gated.out).toContain('› workspace Spring')
    expect(gated.out).toMatch(/Redirect +To \/sign-in by TradeGate {2}components\/shared\/gate/)

    const json = await run('/Greeted', '--route', '-o', 'json')
    expect(json.code, json.err).toBe(0)
    expect((JSON.parse(json.out) as DeveloperReport).route?.visitor.keptFor).toBe(300)
  }, 90_000)

  test('the domain and language are those the address matched', async () => {
    const languages = new LanguageRepository(h.server.db)
    await languages.save({
      isoCode: 'da-DK',
      cultureName: 'Danish (Denmark)',
      isDefault: false,
      isMandatory: false,
      fallbackIsoCode: null,
    })
    const host = new URL(ORIGIN).host
    await send('PUT', `${V1}/document/${pages.Greeted}/domains`, {
      defaultIsoCode: null,
      domains: [{ domainName: `${host}/hej`, isoCode: 'da-DK' }],
    })
    expect((await new DomainRepository(h.server.db).all()).length).toBe(1)
    const { route } = await previewed(pages.Greeted as string)
    expect(route).toMatchObject({
      address: '/hej/',
      domain: `${host}/hej`,
      language: { code: 'da-DK', name: 'Danish (Denmark)' },
    })
  })
})
