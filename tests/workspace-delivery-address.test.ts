/**
 * Story 711: the Delivery API at Crombolo's own address answers a workspace's site exactly as
 * Umbraco's address does: on the workspace's host, and with its link, header or cookie, under the
 * same rules. Main's host, and the back office below the same path, are as they were.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { plausible } from '@crombolo/plausible'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const ADDRESSES = ['/umbraco/delivery/api/v2', '/crombolo/delivery/api/v2'] as const
const LINK = 'crombolo-workspace-link'
const NONE = { tool: null, name: null, id: null, script: null, consent: null }

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { siteSettings } from './siteSettings.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [siteSettings]
  },
})
`,
  'components/content-types/siteSettings.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({
  name: 'Site settings',
  siteSettings: true,
  properties: { phone: { type: textstring, name: 'Phone' } },
})
`,
  'components/content-types/contentPage.tsx': 'export default () => <main>Welcome</main>\n',
}

const label = (key: string) => key.replaceAll('-', '')

/**
 * A site with a home page, a settings page, a dictionary item and an analytics tool, and a
 * workspace that changed all three and published them there.
 */
async function site(host: string | null = '{workspace}.preview.test') {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-delivery-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, FILES)
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: host ?? undefined,
      links: { maxDays: 30 },
      analytics: { tools: [plausible({ key: 'plausible-key-never-shown-711' })] },
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const types = new ContentTypeRepository(h.server.db)
  const make = async (alias: string, name: string, parent: string | null, values: unknown[]) => {
    const created = await send('POST', `${V1}/document`, {
      documentType: { id: (await types.byAlias(alias))?.key },
      parent: parent ? { id: parent } : null,
      values,
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await publish(key)
    return key
  }
  const publish = async (key: string, workspace?: string) => {
    const published = await send(
      'PUT',
      `${V1}/document/${key}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
    expect(published.status, await published.clone().text()).toBe(200)
  }
  const change = async (key: string, workspace: string, name: string, values?: unknown[]) => {
    const document = (await (
      await send('GET', `${V1}/document/${key}`, undefined, workspace)
    ).json()) as Record<string, unknown>
    const saved = await send(
      'PUT',
      `${V1}/document/${key}`,
      {
        ...document,
        variants: [{ culture: null, segment: null, name }],
        ...(values ? { values } : {}),
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    await publish(key, workspace)
  }
  const phone = (value: string) => [{ alias: 'phone', culture: null, segment: null, value }]

  const home = await make('contentPage', 'Home', null, [])
  const settingsKey = await make('siteSettings', 'Settings', home, phone('Main phone'))
  const greeting = crypto.randomUUID()
  expect(
    (
      await send('POST', `${V1}/dictionary`, {
        id: greeting,
        name: 'Greeting',
        parent: null,
        translations: [{ isoCode: 'en-US', translation: 'Hello' }],
      })
    ).status,
  ).toBe(201)
  expect(
    (
      await send('PUT', `${BACKOFFICE}/crombolo/api/analytics/connections/plausible`, {
        values: { site: 'harbour.example' },
      })
    ).status,
  ).toBe(200)

  const made = await send('POST', WORKSPACES, { name: 'Spring sale' })
  expect(made.status).toBe(201)
  const sale = ((await made.json()) as { key: string }).key
  await change(home, sale, 'Sale home')
  await change(settingsKey, sale, 'Settings', phone('Sale phone'))
  expect(
    (
      await send(
        'PUT',
        `${V1}/dictionary/${greeting}`,
        { name: 'Greeting', translations: [{ isoCode: 'en-US', translation: 'Sale on' }] },
        sale,
      )
    ).status,
  ).toBe(200)
  const link = (await (await send('POST', `${WORKSPACES}/${sale}/links`, { days: 1 })).json()) as {
    url: string
  }
  const secret = new URL(link.url).searchParams.get(LINK) as string
  const workspaceHost = host ? `http://${label(sale)}.preview.test` : 'http://localhost'
  return { h, home, sale, link: link.url, secret, workspaceHost }
}

/** The cookie a link leaves in the browser that follows it. */
async function cookieFrom(h: Harness, url: string): Promise<string> {
  const followed = await h.server.fetch(new Request(url, { redirect: 'manual' }))
  expect(followed.status).toBe(303)
  return followed.headers.getSetCookie()[0]?.split(';')[0] as string
}

const get = (h: Harness, url: string, headers: Record<string, string> = {}) =>
  h.server.fetch(new Request(url, { headers, redirect: 'manual' }))

/** What each of the four reads answers at an address. */
async function reads(h: Harness, origin: string, api: string, home: string, headers = {}) {
  const read = async (path: string) => {
    const response = await get(h, `${origin}${api}/${path}`, headers)
    expect(response.status, `${api}/${path}: ${await response.clone().text()}`).toBe(200)
    return {
      body: (await response.json()) as Record<string, unknown>,
      cacheControl: response.headers.get('cache-control'),
      robots: response.headers.get('x-robots-tag'),
      etag: response.headers.get('etag'),
    }
  }
  return {
    item: await read(`content/item/${home}`),
    settings: await read('settings'),
    dictionary: await read('dictionary'),
    analytics: await read('analytics'),
  }
}

type Reads = Awaited<ReturnType<typeof reads>>

/** The workspace's changes, kept by nobody and indexed nowhere. */
function expectWorkspace(answer: Reads) {
  expect(answer.item.body.name).toBe('Sale home')
  expect((answer.settings.body.properties as { phone: string }).phone).toBe('Sale phone')
  expect(answer.dictionary.body.Greeting).toBe('Sale on')
  expect(answer.analytics.body).toEqual(NONE)
  for (const read of Object.values(answer)) {
    expect(read.cacheControl).toBe('private, no-store')
    expect(read.robots).toContain('noindex')
    expect(read.etag).toBeNull()
  }
}

function expectMain(answer: Reads) {
  expect(answer.item.body.name).toBe('Home')
  expect((answer.settings.body.properties as { phone: string }).phone).toBe('Main phone')
  expect(answer.dictionary.body.Greeting).toBe('Hello')
  expect(answer.analytics.body.tool).toBe('plausible')
  for (const read of Object.values(answer)) expect(read.cacheControl).not.toBe('private, no-store')
}

const bodies = (answer: Reads) => Object.values(answer).map((read) => read.body)

describe(`the Delivery API at Crombolo's address on a workspace's site (${dialectUnderTest})`, () => {
  test('on its host, with its cookie, both addresses answer its unmerged changes alike', async () => {
    const { h, home, link, workspaceHost } = await site()
    const cookie = await cookieFrom(h, link)
    const [umbraco, crombolo] = [
      await reads(h, workspaceHost, ADDRESSES[0], home, { cookie }),
      await reads(h, workspaceHost, ADDRESSES[1], home, { cookie }),
    ]
    expectWorkspace(umbraco)
    expectWorkspace(crombolo)
    expect(bodies(crombolo)).toEqual(bodies(umbraco))
  })

  test('on its host, with its link in a header', async () => {
    const { h, home, secret, workspaceHost } = await site()
    for (const api of ADDRESSES)
      expectWorkspace(await reads(h, workspaceHost, api, home, { [LINK]: secret }))
  })

  test('with its link in the address, swapped for its cookie and the address cleaned', async () => {
    const { h, home, secret, workspaceHost } = await site()
    for (const api of ADDRESSES) {
      const path = `${api}/content/item/${home}`
      const swapped = await get(h, `${workspaceHost}${path}?${LINK}=${secret}`)
      expect(swapped.status).toBe(303)
      expect(swapped.headers.get('location')).toBe(path)
      expect(swapped.headers.get('cache-control')).toBe('private, no-store')
      const cookie = swapped.headers.getSetCookie()[0]?.split(';')[0] as string
      expect(cookie).toBeTruthy()
      expectWorkspace(await reads(h, workspaceHost, api, home, { cookie }))
    }
  })

  test('without a host pattern, its cookie on the site’s own host', async () => {
    const { h, home, link } = await site(null)
    const cookie = await cookieFrom(h, link)
    for (const api of ADDRESSES) {
      expectWorkspace(await reads(h, 'http://localhost', api, home, { cookie }))
      expectMain(await reads(h, 'http://localhost', api, home))
    }
  })

  test('a stranger, or a link that is no good, is refused alike on its host', async () => {
    const { h, home, workspaceHost } = await site()
    const refusals: string[] = []
    for (const api of ADDRESSES)
      for (const headers of [{}, { [LINK]: 'not-a-link' }] as Array<Record<string, string>>) {
        const refused = await get(h, `${workspaceHost}${api}/content/item/${home}`, headers)
        expect(refused.status).toBe(404)
        expect(refused.headers.get('cache-control')).toBe('private, no-store')
        expect(refused.headers.get('x-robots-tag')).toContain('noindex')
        refusals.push(await refused.text())
      }
    expect(new Set(refusals).size).toBe(1)
  })

  test('on Main’s host nothing changes, its link or cookie or none', async () => {
    const { h, home, link, secret } = await site()
    const cookie = await cookieFrom(h, link)
    for (const headers of [{}, { cookie }, { [LINK]: secret }] as Array<Record<string, string>>) {
      const [umbraco, crombolo] = [
        await reads(h, 'http://localhost', ADDRESSES[0], home, headers),
        await reads(h, 'http://localhost', ADDRESSES[1], home, headers),
      ]
      expectMain(umbraco)
      expectMain(crombolo)
      expect(bodies(crombolo)).toEqual(bodies(umbraco))
      for (const read of Object.keys(umbraco) as Array<keyof Reads>)
        expect(crombolo[read].cacheControl).toBe(umbraco[read].cacheControl)
    }
  })

  test('the back office below the same path on its host is as on Main’s', async () => {
    const { h, home, link, workspaceHost } = await site()
    const cookie = `${h.cookie()}; ${await cookieFrom(h, link)}`
    for (const path of [`${V1}/document/${home}`, WORKSPACES, BACKOFFICE]) {
      const there = await get(h, `${workspaceHost}${path}`, { cookie })
      const main = await get(h, `http://localhost${path}`, { cookie: h.cookie() })
      expect(there.status, path).toBe(main.status)
      expect(there.headers.get('x-robots-tag')).toBe(main.headers.get('x-robots-tag'))
      expect(there.headers.get('cache-control')).toBe(main.headers.get('cache-control'))
    }
    const page = await get(h, `${workspaceHost}${V1}/document/${home}`, { cookie })
    expect(((await page.json()) as { variants: Array<{ name: string }> }).variants[0]?.name).toBe(
      'Home',
    )
  })

  test('@crombolo/delivery-client pointed at its host reads it', async () => {
    const { h, home, secret, workspaceHost } = await site()
    const fetch = (input: string, init: RequestInit) => h.server.fetch(new Request(input, init))
    const client = createDeliveryClient({
      baseUrl: workspaceHost,
      headers: { [LINK]: secret },
      fetch,
    })
    expect((await client.item(home))?.name).toBe('Sale home')
    expect((await client.settings())?.properties).toMatchObject({ phone: 'Sale phone' })
    expect((await client.dictionary()).Greeting).toBe('Sale on')
    expect(await client.analytics()).toEqual(NONE)
    const main = createDeliveryClient({ baseUrl: 'http://localhost', fetch })
    expect((await main.item(home))?.name).toBe('Home')
  })
})
