/**
 * Story 995: what a search through the delivery API counts is what the caller can page through,
 * with a key, as a member and as nobody.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { DeliveryApiOptions } from '@crombolo/api-delivery'
import {
  ContentTypeRepository,
  NodeRepository,
  PublicAccessRepository,
  queueForSearch,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import { siteSearchFor } from '../packages/server/src/site-search.ts'
import { dialectUnderTest } from './support/db.ts'
import { ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { memorySearch } from './support/memory-search.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const type = (
  alias: string,
) => `import { pageType, tags, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  get allowChildren() {
    return [${alias}]
  },
  properties: {
    bodyText: { type: textarea, name: 'Body' },
    topics: { type: tags, name: 'Topics' },
  },
})
`
const API = '/umbraco/delivery/api'
const KEY = 'a-delivery-key-1'

interface Answer {
  total: number
  items: Array<{ name: string }>
  counts?: Record<string, Array<{ value: string; count: number }>>
}

async function site(deliveryApi: DeliveryApiOptions, config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'search-totals-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  const view = 'export default () => <main />\n'
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/article.type.ts': type('article'),
    'components/content-types/article.tsx': view,
    'components/content-types/notice.type.ts': type('notice'),
    'components/content-types/notice.tsx': view,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: {
        apiKey: KEY,
        memberAuthorization: {
          clientCredentialsFlow: {
            enabled: true,
            associatedMembers: [{ userName: 'ada', clientId: 'ada', clientSecret: 'ada-secret' }],
          },
        },
        ...deliveryApi,
      },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const { db } = h.server
  const types = new ContentTypeRepository(db)
  const page = async (name: string, alias: string) => {
    const made = await h.post(`${V1}/document`, {
      documentType: { id: (await types.byAlias(alias))?.key },
      parent: null,
      values: [
        { alias: 'bodyText', value: 'The harbour', culture: null, segment: null },
        { alias: 'topics', value: [alias], culture: null, segment: null },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    return key
  }
  const first = await page('Article 1', 'article')
  for (const n of [1, 2, 3]) await page(`Notice ${n}`, 'notice')
  await page('Article 2', 'article')
  const closed = await page('Members’ article', 'article')
  const group = await h.post(`${V1}/member-group`, { name: 'Staff' })
  const member = await h.post(`${V1}/member`, {
    memberType: { id: SYSTEM_MEMBER_TYPE.key },
    email: 'ada@example.test',
    username: 'ada',
    password: 'correct-horse-battery',
    isApproved: true,
    groups: [group.headers.get('umb-generated-resource')],
    values: [],
    variants: [{ culture: null, segment: null, name: 'Ada' }],
  })
  expect(member.status).toBe(201)
  await new PublicAccessRepository(db).save({
    nodeKey: closed,
    loginNodeKey: first,
    errorNodeKey: first,
    memberGroupNames: ['Staff'],
    memberUserNames: [],
  })
  h.server.cache.invalidate()
  await h.server.jobs.runSearchIndexing()

  const token = await h.server.fetch(
    new Request(`${ORIGIN}${API}/v1/security/member/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: 'umbraco-member-ada',
        client_secret: 'ada-secret',
      }).toString(),
    }),
  )
  const { access_token } = (await token.json()) as { access_token: string }
  const callers = {
    nobody: {},
    key: { 'api-key': KEY },
    member: { 'api-key': KEY, authorization: `Bearer ${access_token}` },
  }
  const search = async (query: string, headers: Record<string, string> = {}) => {
    const answer = await h.server.fetch(
      new Request(`${ORIGIN}${API}/v2/search?term=harbour${query}`, { headers }),
    )
    expect(answer.status, await answer.clone().text()).toBe(200)
    return (await answer.json()) as Answer
  }
  /** Every item, two at a time, as somebody paging does. */
  const paged = async (query: string, headers: Record<string, string>) => {
    const names: string[] = []
    const { total } = await search(query, headers)
    for (let skip = 0; skip < total; skip += 2) {
      const { items } = await search(`${query}&skip=${skip}&take=2`, headers)
      expect(items).toHaveLength(Math.min(2, total - skip))
      names.push(...items.map((item) => item.name))
    }
    return { total, names: names.sort() }
  }
  return { h, page, first, callers, search, paged }
}

const OPEN = ['Article 1', 'Article 2']
const ALL = [...OPEN, 'Members’ article']

describe(`a search counts what its caller can page through (${dialectUnderTest})`, () => {
  const settings: Array<[string, DeliveryApiOptions]> = [
    ['a type kept out', { disallowedContentTypeAliases: ['Notice'] }],
    ['a list of types let in', { allowedContentTypeAliases: ['article'] }],
  ]
  for (const [how, kept] of settings)
    test(`with ${how} of the API`, async () => {
      const { callers, search, paged } = await site(kept)
      for (const [who, names] of [
        ['nobody', OPEN],
        ['key', OPEN],
        ['member', ALL],
      ] as const) {
        const found = await paged('', callers[who] as Record<string, string>)
        expect({ who, ...found }).toEqual({ who, total: names.length, names: [...names] })
      }
      expect(await search('&contentType=notice')).toMatchObject({ total: 0, items: [] })
      expect(await search('&contentType=notice&contentType=article')).toMatchObject({ total: 2 })
    })

  test('and so do the counts a provider gives', async () => {
    const memory = memorySearch({ filters: true })
    const { search } = await site(
      { disallowedContentTypeAliases: ['notice'] },
      { search: { site: () => memory.site } },
    )
    expect(await search('&count=type&count=topics')).toMatchObject({
      total: 2,
      counts: {
        type: [{ value: 'article', count: 2 }],
        topics: [{ value: 'article', count: 2 }],
      },
    })
  })

  test('a page beneath one that is not published is neither found nor counted', async () => {
    const { h, page, paged, callers, first } = await site({})
    const above = await page('Above', 'notice')
    const below = await page('Below', 'notice')
    const moved = await h.put(`${V1}/document/${below}/move`, { target: { id: above } })
    if (moved.status !== 200) throw new Error(await moved.text())
    await h.put(`${V1}/document/${above}/unpublish`, { cultures: null })
    const { id } = (await new NodeRepository(h.server.db).byKey(below)) as { id: number }
    await queueForSearch(h.server.db, [id])
    await h.server.jobs.runSearchIndexing()
    h.server.cache.invalidate()
    const found = await paged('', {})
    expect(found.names).not.toContain('Below')
    expect(found.total).toBe(5)

    const { db, cache } = h.server
    const visitors = siteSearchFor(db, cache, undefined)
    const seen = await visitors('harbour', { culture: null, types: [], skip: 0, take: 20 })
    expect([seen.total, seen.items.length]).toEqual([5, 5])

    // Nor by whoever its own rule lets in.
    await new PublicAccessRepository(db).save({
      nodeKey: below,
      loginNodeKey: first,
      errorNodeKey: first,
      memberGroupNames: ['Staff'],
      memberUserNames: [],
    })
    h.server.cache.invalidate()
    const theirs = await paged('', callers.member)
    expect(theirs.names).not.toContain('Below')
    expect(theirs.total).toBe(6)
  })
})
