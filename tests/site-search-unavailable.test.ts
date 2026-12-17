/**
 * Story 596: a site search service that is down, slow or failing. Pages still load and say
 * search is unavailable, the Delivery API and `crombolo search` answer so too, and nothing
 * is counted; it is logged as it stops and as it is back, not for each search.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SiteSearchRefused, SiteSearchUnavailable } from '@crombolo/core'
import {
  ContentTypeRepository,
  searchProvidersOf,
  siteSearch,
  useSearchProviders,
} from '@crombolo/data'
import { createDeliveryClient, DeliveryError } from '@crombolo/delivery-client'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, signedInServer, V1 } from './support/harness.ts'
import { memorySearch } from './support/memory-search.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const ARTICLE = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: { bodyText: { type: textarea, name: 'Body' } },
})
`

const RESULTS = `import { search } from '@crombolo/crombolo'

export default async function Page({ model, request }) {
  const q = new URL(request.url).searchParams.get('q') ?? ''
  if (!q) return <h1>{model.name}</h1>
  const results = await search(q)
  return <p>{results.unavailable ? 'unavailable' : 'answered'}:{results.total}</p>
}
`

const ask = { culture: '', skip: 0, take: 10 }

describe(`asking a provider (${dialectUnderTest})`, () => {
  async function asked() {
    const db = await migratedDb()
    cleanup.push(() => db.close())
    const memory = memorySearch()
    const told: unknown[] = []
    useSearchProviders(db, {
      site: memory.site,
      siteWaitMs: 50,
      onSiteAnswering: (failure) => told.push(failure),
    })
    return { db, memory, told }
  }

  test('a failure is said once, and its return once', async () => {
    const { db, memory, told } = await asked()
    const unplugged = new Error('unplugged')
    memory.failing = unplugged
    for (let i = 0; i < 3; i++) {
      const error = await siteSearch(db, 'harbour', ask).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(SiteSearchUnavailable)
      expect((error as Error).cause).toBe(unplugged)
    }
    expect(told).toEqual([unplugged])
    memory.failing = undefined
    for (let i = 0; i < 2; i++) expect((await siteSearch(db, 'harbour', ask)).total).toBe(0)
    expect(told).toEqual([unplugged, undefined])
  })

  test('one that never answers is given up on', async () => {
    const { db, memory } = await asked()
    memory.site.query = () => new Promise(() => {})
    const began = Date.now()
    expect(siteSearch(db, 'harbour', ask)).rejects.toBeInstanceOf(SiteSearchUnavailable)
    await siteSearch(db, 'harbour', ask).catch(() => {})
    expect(Date.now() - began).toBeLessThan(2_000)
  })

  test('a search it cannot answer as asked is still refused, not unavailable', async () => {
    const { db, memory, told } = await asked()
    memory.failing = new Error('unplugged')
    const error = await siteSearch(db, 'harbour', { ...ask, counts: ['type'] }).catch((e) => e)
    expect(error).toBeInstanceOf(SiteSearchRefused)
    expect(told).toEqual([])
  })

  test('the database’s own search fails as any query does', async () => {
    const db = await migratedDb()
    cleanup.push(() => db.close())
    const broken = new Error('no such table')
    searchProvidersOf(db).site.query = async () => {
      throw broken
    }
    expect(await siteSearch(db, 'harbour', ask).catch((e: unknown) => e)).toBe(broken)
  })
})

describe(`a site whose search is down (${dialectUnderTest})`, () => {
  async function site() {
    const root = mkdtempSync(join(process.cwd(), 'output', 'search-down-'))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/article.type.ts': ARTICLE,
      'components/content-types/article.tsx': RESULTS,
    })
    const memory = memorySearch()
    const h = await signedInServer({
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        deliveryApi: { enabled: true },
        search: { site: () => memory.site },
        cliTokens: true,
        remote: {
          enabled: true,
          environment: 'production',
          protected: false,
          approvals: false,
          maxUploadBytes: 1024 ** 2,
          oidcIssuers: [],
        },
      },
    })
    cleanup.push(() => h.db.close())
    h.server.jobs.stop()
    const type = await new ContentTypeRepository(h.server.db).byAlias('article')
    const made = await h.post(`${V1}/document`, {
      documentType: { id: type?.key },
      parent: null,
      values: [{ alias: 'bodyText', value: 'The harbour', culture: null, segment: null }],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    const key = made.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    await h.server.jobs.runSearchIndexing()
    const visit = async (path: string) => {
      const response = await h.server.fetch(new Request(`http://localhost${path}`))
      return { status: response.status, text: await response.text() }
    }
    return { h, memory, visit }
  }

  test('pages load and say so, the Delivery API answers 503, and nothing is counted', async () => {
    const { h, memory, visit } = await site()
    expect((await visit('/?q=harbour')).text).toContain('answered:1')

    memory.failing = new Error('unplugged')
    const down = await visit('/?q=ferry')
    expect(down.status).toBe(200)
    expect(down.text).toContain('unavailable:0')
    expect((await visit('/')).text).toContain('<h1>Home</h1>')

    const path = '/umbraco/delivery/api/v2/search?term=lighthouse'
    const refused = await h.server.fetch(new Request(`http://localhost${path}`))
    expect(refused.status).toBe(503)
    expect(refused.headers.get('retry-after')).toBe('30')
    expect(refused.headers.get('cache-control')).toBe('no-store')
    expect(await refused.json()).toMatchObject({ title: 'Search unavailable', status: 503 })
    const client = createDeliveryClient({
      baseUrl: 'http://localhost',
      fetch: ((input: string | URL | Request, init?: RequestInit) =>
        h.server.fetch(new Request(input, init))) as typeof fetch,
    })
    const error = await client.search('lighthouse').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DeliveryError)
    expect((error as DeliveryError).status).toBe(503)

    memory.failing = undefined
    expect((await visit('/?q=harbour')).text).toContain('answered:1')
    // Counted once no longer phrase can follow it.
    await Bun.sleep(3_100)
    const { items } = await h.json<{ items: Array<{ phrase: string }> }>(
      `${BACKOFFICE}/crombolo/api/site-searches`,
    )
    expect(items.map((item) => item.phrase)).toEqual(['harbour'])
  })

  test('crombolo search exits as unavailable', async () => {
    const { h, memory } = await site()
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'search-down-cli-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const { token } = (await (
      await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'search' })
    ).json()) as { token: string }
    memory.failing = new Error('unplugged')
    const proc = Bun.spawn(
      [
        'bun',
        join(ROOT, 'packages/cli/bin/crombolo.ts'),
        ...['search', 'harbour', '--profile', 'prod', '-o', 'json'],
      ],
      {
        cwd: dir,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
          ...process.env,
          CROMBOLO_TOKEN: token,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_CREDENTIALS_FILE: join(dir, 'credentials'),
        },
      },
    )
    const said = `${await new Response(proc.stdout).text()}${await new Response(proc.stderr).text()}`
    expect(await proc.exited, said).toBe(ERROR_KINDS.unavailable.exitCode)
    expect(said).toContain('Site search is not answering now')
  })
})
