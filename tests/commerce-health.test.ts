/**
 * Story 574: what Settings, Commerce is answered with. Failed calls counted across
 * two nodes, each counted once; webhook arrivals stamped; the pages holding a product
 * or collection that is gone, a draft or not offered, found, kept and checked again;
 * "Used on"; subscribing from the screen; the answer with no shop; and the words.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce, signSampleWebhook } from '@crombolo/commerce-sample'
import { boundedCommerce, type CommerceConnector, CommerceError } from '@crombolo/core'
import { ContentTypeRepository, commerceFailures, failureMinute } from '@crombolo/data'
import { COMMERCE_WEBHOOK_PATH, CommerceFailureRecorder } from '@crombolo/server'
import { topicOf } from '@crombolo/shopify'
import {
  otherPages,
  usedOnLabel,
} from '../packages/backoffice-host/plugin/commerce/picker-model.js'
import {
  connectionLines,
  failuresText,
  problemText,
  topicName,
  webhookState,
} from '../packages/backoffice-host/plugin/commerce-dashboard-words.js'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const COMMERCE = `${BACKOFFICE}/crombolo/api/commerce`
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

const FEATURED = `import { dataType } from '@crombolo/crombolo/schema'

export const featured = dataType({
  name: 'Featured products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
})
`
const SHELF = `import { dataType } from '@crombolo/crombolo/schema'

export const shelf = dataType({
  name: 'Shelf',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
})
`
const PICKS = `import { blockType } from '@crombolo/crombolo/schema'
import { featured } from '../data-types/featured.type.ts'

export const picks = blockType({
  name: 'Picks',
  properties: { products: { type: featured, name: 'Products' } },
})
`
const BLOCKS = `import { dataType } from '@crombolo/crombolo/schema'
import { picks } from '../content-types/picks.type.ts'

export const blocks = dataType({
  name: 'Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: {},
  blocks: [{ element: picks }],
})
`
const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'
import { blocks } from '../data-types/blocks.type.ts'
import { featured } from '../data-types/featured.type.ts'
import { shelf } from '../data-types/shelf.type.ts'

export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  properties: {
    featured: { type: featured, name: 'Featured' },
    shelf: { type: shelf, name: 'Shelf' },
    blocks: { type: blocks, name: 'Blocks' },
  },
})
`

const ref = (handle: string) => ({ handle, id: `sample:product:${handle}` })

async function shopSite(commerce: CommerceConnector | null, config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-health-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/data-types/featured.type.ts': FEATURED,
    'components/data-types/shelf.type.ts': SHELF,
    'components/data-types/blocks.type.ts': BLOCKS,
    'components/content-types/picks.type.ts': PICKS,
    'components/content-types/shopPage.type.ts': PAGE_TYPE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      ...(commerce ? { commerce } : {}),
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
      ...config,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const page = async (
    name: string,
    values: { featured?: unknown[]; shelf?: unknown; block?: unknown[] },
  ): Promise<string> => {
    const typeKey = (await types.byAlias('shopPage'))?.key as string
    const picksKey = (await types.byAlias('picks'))?.key
    const blockKey = crypto.randomUUID()
    const blocks = values.block
      ? {
          layout: { 'Umbraco.BlockList': [{ contentKey: blockKey }] },
          contentData: [
            {
              key: blockKey,
              contentTypeKey: picksKey,
              values: [
                {
                  alias: 'products',
                  editorAlias: 'Crombolo.Commerce.Products',
                  culture: null,
                  segment: null,
                  value: values.block,
                },
              ],
            },
          ],
          settingsData: [],
          expose: [{ contentKey: blockKey, culture: null, segment: null }],
        }
      : null
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        ...(values.featured
          ? [{ alias: 'featured', culture: null, segment: null, value: values.featured }]
          : []),
        ...(values.shelf
          ? [{ alias: 'shelf', culture: null, segment: null, value: values.shelf }]
          : []),
        ...(blocks ? [{ alias: 'blocks', culture: null, segment: null, value: blocks }] : []),
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    return (created.headers.get('umb-generated-resource') as string).toLowerCase()
  }
  return { h, page }
}

describe('failed calls', () => {
  test('are counted once each, cancelled ones left out', async () => {
    const seen: string[] = []
    const failing: CommerceConnector = {
      ...sampleCommerce(),
      timeoutMs: 50,
      search: async () => {
        throw new Error('down')
      },
      items: async () => {
        throw new CommerceError('Sample', 'items', 'is busy', { busy: true })
      },
      products: (_refs, call) =>
        new Promise((_, reject) =>
          call.signal.addEventListener('abort', () => reject(new Error('stopped'))),
        ),
    }
    const shop = boundedCommerce(failing, {
      onFailure: (f) => seen.push(`${f.call}: ${f.message}`),
    })
    const call = () => ({ context: { culture: '' }, signal: new AbortController().signal })
    await shop.search('x', { first: 1 }, call()).catch(() => {})
    await shop.items([], call()).catch(() => {})
    await shop.products([], call()).catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 20))
    const cancelled = new AbortController()
    const asked = shop
      .products([], { context: { culture: '' }, signal: cancelled.signal })
      .catch(() => {})
    cancelled.abort()
    await asked
    expect(seen).toEqual([
      'search: Sample: search failed: down',
      'items: Sample: items is busy',
      'products: Sample: products took longer than 50 ms',
    ])
  })
})

describe(`Settings, Commerce (${dialectUnderTest})`, () => {
  test('failures from two nodes are added up for the hour, the latest named, older ones removed', async () => {
    const { h } = await shopSite(sampleCommerce())
    const db = h.server.db
    let now = new Date('2026-12-14T10:00:30Z')
    const a = new CommerceFailureRecorder(db, 'node-a', { now: () => now })
    const b = new CommerceFailureRecorder(db, 'node-b', { now: () => now })
    a.failed({ call: 'products', message: 'Sample: products took longer than 3000 ms' })
    a.failed({ call: 'products', message: 'Sample: products took longer than 3000 ms' })
    now = new Date('2026-12-14T10:01:10Z')
    b.failed({ call: 'items', message: 'Sample: items failed: down' })
    await a.stop()
    await b.stop()
    now = new Date('2026-12-14T10:01:40Z')
    a.failed({ call: 'search', message: 'Sample: search failed: down' })
    await a.stop()
    expect(await commerceFailures(db, new Date('2026-12-14T10:30:00Z'))).toEqual({
      count: 4,
      last: {
        call: 'search',
        message: 'Sample: search failed: down',
        at: '2026-12-14T10:01:40.000Z',
      },
    })
    expect((await commerceFailures(db, new Date('2026-12-14T11:01:20Z'))).count).toBe(2)
    expect((await commerceFailures(db, new Date('2026-12-14T12:00:00Z'))).count).toBe(0)
    expect(failureMinute(new Date('2026-12-14T10:00:30Z'))).toBe('2026-12-14T10:00')
  })

  test('with no shop, the screen is told so, and the other calls are not found', async () => {
    const { h } = await shopSite(null)
    expect(await h.json<unknown>(`${COMMERCE}/status`)).toEqual({ named: false })
    expect((await h.call(`${COMMERCE}/references`)).status).toBe(404)
  })

  test('the connection, its version, the notices and their arrivals, and the hour’s failures', async () => {
    const subscribed = new Set<string>()
    const { h } = await shopSite(sampleCommerce({ subscribed }), {
      applicationUrl: 'https://shop.example',
    })
    const before = await h.json<Record<string, unknown>>(`${COMMERCE}/status`)
    expect(before).toMatchObject({
      named: true,
      platform: 'Sample',
      answering: true,
      version: '1',
      address: `https://shop.example${COMMERCE_WEBHOOK_PATH}`,
      canSubscribe: true,
      failures: { count: 0 },
      webhooks: [
        { topic: 'products/update', subscribed: false },
        { topic: 'collections/update', subscribed: false },
      ],
    })
    const subscribing = await h.post(`${COMMERCE}/webhooks/subscribe`, {})
    expect(await subscribing.json()).toEqual({
      address: `https://shop.example${COMMERCE_WEBHOOK_PATH}`,
      topics: ['products/update', 'collections/update'],
    })
    expect([...subscribed]).toEqual([`https://shop.example${COMMERCE_WEBHOOK_PATH}`])

    const signed = await signSampleWebhook(
      'products/update',
      JSON.stringify({ items: [ref('ceramic-mug')] }),
    )
    const delivered = await h.server.fetch(
      new Request(`${ORIGIN}${COMMERCE_WEBHOOK_PATH}`, {
        method: 'POST',
        headers: signed.headers,
        body: signed.body,
      }),
    )
    expect(delivered.status).toBe(200)
    const after = await h.json<{ webhooks: Array<Record<string, unknown>> }>(`${COMMERCE}/status`)
    expect(after.webhooks[0]).toMatchObject({ topic: 'products/update', subscribed: true })
    expect(typeof after.webhooks[0]?.lastArrival).toBe('string')
    expect(after.webhooks[1]).toEqual({ topic: 'collections/update', subscribed: true })
  })

  test('a shop that cannot be asked from the site is refused in words, saying where to send', async () => {
    const { subscribeWebhooks: _, ...byHand } = sampleCommerce()
    const { h } = await shopSite(byHand as CommerceConnector, {
      applicationUrl: 'https://shop.example',
    })
    expect(await h.json<unknown>(`${COMMERCE}/status`)).toMatchObject({ canSubscribe: false })
    const refused = await h.post(`${COMMERCE}/webhooks/subscribe`, {})
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({
      message: `Sample is set up in the shop: send its changes to https://shop.example${COMMERCE_WEBHOOK_PATH}.`,
    })
  })

  test('a shop not answering is said so', async () => {
    const down: CommerceConnector = {
      ...sampleCommerce(),
      about: async () => {
        throw new Error('down')
      },
    }
    const { h } = await shopSite(down)
    expect(await h.json(`${COMMERCE}/status`)).toMatchObject({ named: true, answering: false })
  })

  test('pages holding what is gone, a draft or not offered are listed, kept, and checked again', async () => {
    let gone = false
    const base = sampleCommerce()
    const shop: CommerceConnector = {
      ...base,
      items: async (refs, call) =>
        (await base.items(refs, call)).filter((item) => !(gone && item.handle === 'ceramic-mug')),
    }
    const { h, page } = await shopSite(shop)
    const home = await page('Home', {
      featured: [ref('ceramic-mug'), ref('long-gone'), ref('seasonal-blend-coffee')],
      shelf: { handle: 'kitchen', id: 'sample:collection:kitchen' },
    })
    const blocks = await page('Blocks', { block: [ref('wholesale-coffee'), ref('ceramic-mug')] })
    await page('Plain', {})

    type Answer = {
      checked: string
      problems: Array<{
        page: { key: string; name: string }
        ref: { handle: string }
        problem: string
      }>
      inUse: Array<{ ref: { handle: string }; status: string; pages: Array<{ key: string }> }>
    }
    const first = await h.json<Answer>(`${COMMERCE}/references`)
    expect(first.problems.map((p) => [p.page.name, p.ref.handle, p.problem])).toEqual([
      ['Blocks', 'wholesale-coffee', 'unlisted'],
      ['Home', 'long-gone', 'gone'],
      ['Home', 'seasonal-blend-coffee', 'draft'],
    ])
    expect(first.problems[0]?.page.key).toBe(blocks)
    const mug = first.inUse.find((row) => row.ref.handle === 'ceramic-mug')
    expect(mug?.pages.map((p) => p.key).sort()).toEqual([blocks, home].sort())
    expect(first.inUse.some((row) => row.ref.handle === 'kitchen')).toBe(true)

    gone = true
    const kept = await h.json<Answer>(`${COMMERCE}/references`)
    expect(kept.checked).toBe(first.checked)
    const again = await h.json<Answer>(`${COMMERCE}/references?fresh=true`)
    expect(
      again.problems.filter((p) => p.ref.handle === 'ceramic-mug').map((p) => p.page.name),
    ).toEqual(['Blocks', 'Home'])
  })

  test('"Used on" names the pages holding each item, for whoever edits pages', async () => {
    const { h, page } = await shopSite(sampleCommerce())
    const home = await page('Home', { featured: [ref('ceramic-mug')] })
    const other = await page('Other', { block: [{ handle: 'ceramic-mug' }] })
    const editor = await signInAsGroup(h, 'writer')
    const answer = await editor.post(`${COMMERCE}/used-on`, {
      items: [
        { kind: 'product', ...ref('ceramic-mug') },
        { kind: 'product', handle: 'tea-towel' },
      ],
    })
    expect(answer.status).toBe(200)
    const { items } = (await answer.json()) as {
      items: Array<{ pages: Array<{ key: string; name: string }> }>
    }
    expect(items[0]?.pages.map((p) => p.key).sort()).toEqual([home, other].sort())
    expect(items[1]?.pages).toEqual([])
    expect((await editor.call(`${COMMERCE}/status`)).status).toBe(403)
    expect((await editor.post(`${COMMERCE}/webhooks/subscribe`, {})).status).toBe(403)
  })
})

describe('the words on the screen and in the picker', () => {
  const now = new Date('2026-12-14T00:00:00')
  test('the connection and its version, plainly, and a warning when it ends soon', () => {
    expect(
      connectionLines(
        { platform: 'Shopify', answering: true, version: '2026-10', supportedUntil: '2027-10-01' },
        now,
      ).map((l) => l.tone),
    ).toEqual(['positive', 'default'])
    const soon = connectionLines(
      { platform: 'Shopify', answering: true, version: '2026-01', supportedUntil: '2027-01-01' },
      now,
    )
    expect(soon[1]?.tone).toBe('warning')
    expect(soon[1]?.text).toContain('Move the site to a newer version before then.')
    const old = connectionLines(
      { platform: 'Shopify', answering: false, version: '2024-01', served: '2025-01' },
      now,
    )
    expect(old.map((l) => l.text)).toEqual([
      'Shopify is not answering.',
      'Shopify no longer offers version 2024-01, and is answering as 2025-01. Move the site to a newer version.',
    ])
  })

  test('notices, failures and problems in words, never codes', () => {
    expect(topicName('inventory_levels/update')).toBe('Stock changes')
    expect(topicName('orders/paid')).toBe('orders paid')
    expect(webhookState({ subscribed: true })).toBe('Sent here')
    expect(webhookState({ subscribed: false, elsewhere: 'https://old.example' })).toBe(
      'Sent to https://old.example',
    )
    expect(webhookState({ subscribed: null })).toBe('')
    expect(failuresText({ count: 0 })).toBe('No requests to the shop failed in the last hour.')
    expect(failuresText({ count: 1 })).toBe('1 request to the shop failed in the last hour.')
    expect(problemText('unlisted')).toBe('Not offered on this site')
    for (const text of [
      failuresText({ count: 3 }),
      problemText('gone'),
      topicName('products/delete'),
    ])
      expect(text).not.toMatch(/\bAPI\b|token|\b\d{3}\b/)
  })

  test("the picker's other pages leave out the one being edited", () => {
    const used = [
      {
        ref: { id: 'p1', handle: 'mug' },
        pages: [
          { key: 'A', name: 'Home' },
          { key: 'b', name: 'Other' },
        ],
      },
    ]
    expect(otherPages({ id: 'p1', handle: 'mug' }, used, 'a')).toEqual([
      { key: 'b', name: 'Other' },
    ])
    expect(otherPages({ handle: 'mug' }, used, undefined)).toHaveLength(2)
    expect(otherPages({ handle: 'cup' }, used, 'a')).toEqual([])
    expect(usedOnLabel(1)).toBe('Used on 1 other page')
  })

  test("Shopify's topics as a notice names them", () => {
    expect(topicOf('INVENTORY_LEVELS_UPDATE')).toBe('inventory_levels/update')
    expect(topicOf('PRODUCTS_DELETE')).toBe('products/delete')
  })
})
