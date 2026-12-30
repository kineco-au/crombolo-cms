/**
 * Story 596: site search by Typesense. The provider's conformance and its own behaviour, against
 * a stand-in, or the real server at CROMBOLO_TYPESENSE_URL (`bun run docker:test:typesense`);
 * then a site that names it: filled unasked, rebuilt while it answers, and down and back.
 */
import { afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  reloadSiteSearch,
  SearchIndex,
  siteSearchState,
} from '@crombolo/data'
import { typesenseSiteSearch } from '@crombolo/typesense'
import { behaviour, conformance } from '../packages/typesense/test/checks.ts'
import { signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { typesenseStandIn } from './support/typesense.ts'

setDefaultTimeout(60_000)

const real = process.env.CROMBOLO_TYPESENSE_URL
const connect = () => {
  const standIn = typesenseStandIn()
  return {
    standIn,
    connection: real
      ? { url: real, key: process.env.CROMBOLO_TYPESENSE_KEY ?? '' }
      : { url: standIn.url, key: standIn.key, fetch: standIn.fetch },
  }
}
beforeAll(async () => {
  for (let i = 0; real && i < 60; i++) {
    const up = await fetch(`${real}/health`).catch(() => undefined)
    if (up?.ok) return
    await Bun.sleep(500)
  }
})
const own = (name: string) => `${name}-${crypto.randomUUID().slice(0, 8)}`

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

describe(`the provider, against ${real ? 'Typesense' : 'the stand-in'}`, () => {
  test('passes the conformance checks', async () => {
    const { checks, failed } = await conformance(connect().connection, own('conformance'))
    expect(failed).toEqual([])
    expect(checks).toBe(13)
  })

  test('typos, forms, accents, languages, synonyms and the indexes it keeps', async () => {
    expect(await behaviour(connect().connection, own('behaviour'))).toEqual([])
  })

  test('what is set wrong is said', async () => {
    const health = (options: object) =>
      typesenseSiteSearch(options)
        .health?.()
        .catch((error: Error) => ({ ok: false, detail: error.message }))
    expect(await health({})).toEqual({ ok: false, detail: 'Typesense has no url or key set.' })
    expect(typesenseSiteSearch({ url: 'http://t' }).missing?.()).toBe('Search needs an API key')
    expect(typesenseSiteSearch({ url: 'http://t', key: 'k' }).missing?.()).toBeUndefined()
    expect(() => typesenseSiteSearch({ collection: 'a/b' })).toThrow('letters, digits')
    const { standIn } = connect()
    standIn.state.version = '29.0'
    const older = { url: standIn.url, key: standIn.key, fetch: standIn.fetch }
    expect(await health(older)).toMatchObject({ detail: expect.stringContaining('too old') })
    standIn.state.down = true
    expect(await health(older)).toMatchObject({ detail: 'Typesense could not be reached.' })
  })
})

const PAGE = `import { search } from '@crombolo/crombolo'

export default async function Page({ request }) {
  const q = new URL(request.url).searchParams.get('q') ?? ''
  const { total, unavailable, items } = await search(q)
  const marked = items.flatMap((i) => i.excerpt.filter((s) => s.match).map((s) => s.text))
  return <p>{unavailable ? 'unavailable' : total + ':' + marked.join(',')}</p>
}
`

const TYPE = `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: { bodyText: { type: textarea, name: 'Body' } },
})
`

describe(`a site that names it (${process.env.CROMBOLO_DB ?? 'sqlite'})`, () => {
  async function site() {
    const root = mkdtempSync(join(process.cwd(), 'output', 'typesense-'))
    cleanup.push(() => rmSync(root, { recursive: true, force: true }))
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/article.type.ts': TYPE,
      'components/content-types/article.tsx': PAGE,
    })
    const standIn = typesenseStandIn()
    const h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        search: { site: () => typesenseSiteSearch(standIn) },
      },
    })
    cleanup.push(() => h.db.close())
    await h.server.jobs.stop()
    const type = await new ContentTypeRepository(h.server.db).byAlias('article')
    const publish = async (name: string, body: string) => {
      const made = await h.post(`${V1}/document`, {
        documentType: { id: type?.key },
        parent: null,
        values: [{ alias: 'bodyText', value: body, culture: null, segment: null }],
        variants: [{ culture: null, segment: null, name }],
      })
      const key = made.headers.get('umb-generated-resource') as string
      await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
      return key
    }
    const found = async (q: string) =>
      (
        await (
          await h.server.fetch(new Request(`http://localhost/?q=${encodeURIComponent(q)}`))
        ).text()
      ).match(/<p>(.*?)<\/p>/)?.[1]
    const state = () => siteSearchState(h.server.db)
    return { h, standIn, publish, found, state, index: () => h.server.jobs.runSearchIndexing() }
  }

  test('is filled without being asked, and says unavailable until it is', async () => {
    const { h, standIn, publish, found, state, index } = await site()
    await publish('Home', 'Running by the harbour')
    await publish('Stay', 'Accommodation')
    expect(await found('harbour')).toBe('unavailable')
    expect(await state()).toMatchObject({ status: 'setting-up', pages: 0 })
    await index()
    expect(await state()).toMatchObject({ status: 'ready', pages: 2, reload: null })
    expect(await found('accomodation')).toBe('1:Accommodation')
    expect(await found('run')).toBe('1:Running')

    standIn.collections.clear()
    expect(await state()).toMatchObject({ status: 'setting-up' })
    expect(await found('harbour')).toBe('unavailable')
    // What the jobs ask each minute.
    await new SearchIndex(h.server.db).prepareSite()
    expect(await state()).toMatchObject({ status: 'setting-up', reload: { done: 0, total: 2 } })
    await index()
    expect(await found('harbour')).toBe('1:harbour')
  })

  test('a reload goes on answering from the old index until the new one is full', async () => {
    const { h, standIn, publish, found, state, index } = await site()
    for (const name of ['Home', 'One', 'Two']) await publish(name, `harbour ${name}`)
    await index()
    await reloadSiteSearch(h.server.db)
    expect(await state()).toMatchObject({ status: 'reloading', pages: 3, reload: { total: 3 } })
    expect(standIn.collections.size).toBe(2)
    await new SearchIndex(h.server.db).indexQueued(1)
    expect((await found('harbour'))?.slice(0, 2)).toBe('3:')
    await index()
    expect(await state()).toMatchObject({ status: 'ready', pages: 3, reload: null })
    expect(standIn.collections.size).toBe(1)
  })

  test('down leaves the site serving; what was published meanwhile is found once it is back', async () => {
    const { standIn, publish, found, state, index } = await site()
    await publish('Home', 'The harbour')
    await index()
    standIn.state.down = true
    expect(await found('harbour')).toBe('unavailable')
    expect(await state()).toMatchObject({ status: 'down', pages: null })
    await publish('Ferry', 'Ferries leave')
    const before = standIn.state.requests
    await index()
    expect(standIn.state.requests - before).toBeLessThanOrEqual(4)
    standIn.state.down = false
    await index()
    expect(await found('ferries')).toBe('1:Ferries')
  })
})
