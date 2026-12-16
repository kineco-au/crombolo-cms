/**
 * Story 568: prices and stock are never long out of date. Each node's product
 * cache, the stale day, a page's purge tags and ETag, the webhook route, the
 * commerce cache instruction across two nodes, the events, and `crombolo commerce
 * connect`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_TOPICS, sampleCommerce, signSampleWebhook } from '@crombolo/commerce-sample'
import type { CommerceConnector, Product } from '@crombolo/core'
import { ContentTypeRepository, cacheInstructionsAfter } from '@crombolo/data'
import {
  COMMERCE_LOOK_AGAIN_MS,
  COMMERCE_WEBHOOK_PATH,
  CommerceCache,
  commerceItemsOf,
  type ServerBundle,
} from '@crombolo/server'
import { ROOT } from '../scripts/packages.ts'
import { siteDeclaring } from './support/bundles.ts'
import { type TreeSite, treeSite, writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const trees: TreeSite[] = []
const dirs: string[] = []
const listeners: { stop(): void }[] = []
afterEach(async () => {
  while (listeners.length > 0) listeners.pop()?.stop()
  while (trees.length > 0) await trees.pop()?.close()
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

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'
import { featured } from '../data-types/featured.type.ts'

export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  properties: { featured: { type: featured, name: 'Featured' } },
})
`

const TEMPLATE = `export default async function ShopPage({ model }) {
  const products = (await model.value('featured')) ?? []
  return (
    <main>
      <ul>{products.map((p) => <li class="product">{p.handle} {p.priceRange.min.amount}</li>)}</ul>
    </main>
  )
}
`

const ref = (handle: string) => ({ handle, id: `sample:product:${handle}` })
const mugTag = 'commerce-product:sample:product:ceramic-mug'

/** The sample shop, counting its calls, which can go down or change a price. */
function countedShop() {
  const base = sampleCommerce()
  const state = { calls: 0, down: false, price: undefined as string | undefined }
  const priced = (p: Product): Product =>
    state.price
      ? { ...p, priceRange: { ...p.priceRange, min: { ...p.priceRange.min, amount: state.price } } }
      : p
  const connector: CommerceConnector = {
    ...base,
    async products(refs, call) {
      state.calls += 1
      if (state.down) throw new Error('the shop is down')
      return (await base.products(refs, call)).map(priced)
    },
  }
  return { connector, state }
}

async function shopSite(
  options: {
    shop?: ReturnType<typeof countedShop>
    config?: Record<string, unknown>
    root?: string
    keepDatabase?: boolean
  } = {},
) {
  const shop = options.shop ?? countedShop()
  let root = options.root
  if (!root) {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    root = mkdtempSync(join(process.cwd(), 'output', 'commerce-freshness-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/data-types/featured.type.ts': FEATURED,
      'components/content-types/shopPage.type.ts': PAGE_TYPE,
      'components/content-types/shopPage.tsx': TEMPLATE,
    })
  }
  const h = await signedInServer({
    keepDatabase: options.keepDatabase,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      commerce: shop.connector,
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
      ...options.config,
    },
  })
  open.push(h)
  const page = () => h.server.fetch(new Request(`${ORIGIN}/`))
  const webhook = (body: string, secret?: string, deliveryId?: string) =>
    signSampleWebhook('products/update', body, secret, deliveryId).then((signed) =>
      h.server.fetch(
        new Request(`${ORIGIN}${COMMERCE_WEBHOOK_PATH}`, {
          method: 'POST',
          headers: signed.headers,
          body: signed.body,
        }),
      ),
    )
  const publishShop = async (featured: unknown[]) => {
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('shopPage'))
      ?.key as string
    const made = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [{ alias: 'featured', culture: null, segment: null, value: featured }],
      variants: [{ culture: null, segment: null, name: 'Shop' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  return { h, root, shop, page, webhook, publishShop }
}

const products = (html: string) =>
  [...html.matchAll(/<li class="product">([^<]*)<\/li>/g)].map((m) => m[1])

describe(`a page that reads the shop (${dialectUnderTest})`, () => {
  test('asks once within the minute; a webhook makes the next read ask again, on every node', async () => {
    const a = await shopSite({ config: { nodeId: 'node-a' } })
    await a.publishShop([ref('ceramic-mug')])
    expect(products(await (await a.page()).text())).toEqual(['ceramic-mug 32.00'])
    expect(products(await (await a.page()).text())).toEqual(['ceramic-mug 32.00'])
    expect(a.shop.state.calls).toBe(1)

    const b = await shopSite({ root: a.root, keepDatabase: true, config: { nodeId: 'node-b' } })
    await b.page()
    await b.page()
    expect(b.shop.state.calls).toBe(1)

    a.shop.state.price = '21.00'
    b.shop.state.price = '21.00'
    const answered = await a.webhook(JSON.stringify({ kind: 'product', handle: 'ceramic-mug' }))
    expect(answered.status).toBe(200)
    expect(products(await (await a.page()).text())).toEqual(['ceramic-mug 21.00'])
    expect(a.shop.state.calls).toBe(2)

    await b.h.server.poll()
    expect(products(await (await b.page()).text())).toEqual(['ceramic-mug 21.00'])
    expect(b.shop.state.calls).toBe(2)
  })

  test('story 578: an old answer read just after a notice is dropped by a second look, on every node', async () => {
    const a = await shopSite({ config: { nodeId: 'node-a' } })
    await a.publishShop([ref('ceramic-mug')])
    const b = await shopSite({ root: a.root, keepDatabase: true, config: { nodeId: 'node-b' } })
    const shown = async (s: typeof a) => products(await (await s.page()).text())
    await a.webhook(JSON.stringify({ kind: 'product', handle: 'ceramic-mug' }))
    await b.h.server.poll()
    // The shop's answer is still the old one, and is kept.
    expect(await shown(a)).toEqual(['ceramic-mug 32.00'])
    expect(await shown(b)).toEqual(['ceramic-mug 32.00'])
    a.shop.state.price = '21.00'
    b.shop.state.price = '21.00'
    await a.h.server.jobs.runEvents()
    expect(await shown(a)).toEqual(['ceramic-mug 32.00'])

    await a.h.server.jobs.runEvents(new Date(Date.now() + COMMERCE_LOOK_AGAIN_MS + 1000))
    await b.h.server.poll()
    expect(await shown(a)).toEqual(['ceramic-mug 21.00'])
    expect(await shown(b)).toEqual(['ceramic-mug 21.00'])
  })

  test('carries its products’ purge tags, and an ETag over its body whatever the validator', async () => {
    const s = await shopSite({
      config: { cache: { tagHeader: 'Surrogate-Key', validator: 'published' } },
    })
    const key = await s.publishShop([ref('ceramic-mug'), ref('burr-grinder')])
    const first = await s.page()
    const tags = (first.headers.get('surrogate-key') ?? '').split(' ')
    expect(tags).toContain(key)
    expect(tags).toContain(mugTag)
    expect(tags).toContain('commerce-product:sample:product:burr-grinder')
    expect(first.headers.get('cache-control') ?? '').not.toContain('no-store')
    const etag = first.headers.get('etag') as string
    const again = await s.h.server.fetch(
      new Request(`${ORIGIN}/`, { headers: { 'if-none-match': etag } }),
    )
    expect(again.status).toBe(304)

    s.shop.state.price = '25.00'
    await s.webhook(JSON.stringify({ kind: 'product', id: 'sample:product:ceramic-mug' }))
    const changed = await s.h.server.fetch(
      new Request(`${ORIGIN}/`, { headers: { 'if-none-match': etag } }),
    )
    expect(changed.status).toBe(200)
    expect(changed.headers.get('etag')).not.toBe(etag)
    expect(products(await changed.text())).toContain('ceramic-mug 25.00')
  })

  test('with the shop down, shows what it read within the day; what it never read is left out', async () => {
    const s = await shopSite({ config: { commerceCache: { seconds: 0, entries: 100 } } })
    const key = await s.publishShop([ref('ceramic-mug')])
    expect(products(await (await s.page()).text())).toEqual(['ceramic-mug 32.00'])

    s.shop.state.down = true
    const stale = await s.page()
    expect(stale.status).toBe(200)
    expect(products(await stale.text())).toEqual(['ceramic-mug 32.00'])
    expect(stale.headers.get('cache-control')).toBe('no-store')

    const saved = await s.h.call(`${V1}/document/${key}`)
    const doc = (await saved.json()) as Record<string, unknown>
    const changed = await s.h.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': saved.headers.get('etag') ?? '' },
      body: JSON.stringify({
        ...doc,
        values: [{ alias: 'featured', culture: null, segment: null, value: [ref('tea-towel')] }],
      }),
    })
    expect(changed.status).toBe(200)
    expect(
      (await s.h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
        .status,
    ).toBe(200)
    const unread = await s.page()
    expect(unread.status).toBe(200)
    expect(products(await unread.text())).toEqual([])
    expect(unread.headers.get('cache-control')).toBe('no-store')
  })

  test('leaves out a draft, and one not on this storefront', async () => {
    const s = await shopSite()
    await s.publishShop([ref('seasonal-blend-coffee'), ref('ceramic-mug'), ref('wholesale-coffee')])
    expect(products(await (await s.page()).text())).toEqual(['ceramic-mug 32.00'])
  })
})

describe(`the webhook route (${dialectUnderTest})`, () => {
  test('refuses a wrong signature, and a repeated delivery changes nothing', async () => {
    const s = await shopSite()
    const body = JSON.stringify({ kind: 'product', handle: 'ceramic-mug' })
    expect((await s.webhook(body, 'not-the-secret')).status).toBe(401)
    const from = (await cacheInstructionsAfter(s.h.server.db, 0)).length
    expect(await (await s.webhook(body, undefined, 'delivery-1')).json()).toEqual({ items: 1 })
    expect(await (await s.webhook(body, undefined, 'delivery-1')).json()).toEqual({ repeat: true })
    const instructions = (await cacheInstructionsAfter(s.h.server.db, 0)).slice(from)
    expect(instructions.map((i) => [i.kind, i.checkpoint, commerceItemsOf(i.payload)])).toEqual([
      ['commerce', null, [{ kind: 'product', handle: 'ceramic-mug' }]],
    ])
    const events = await s.h.server.db.q
      .selectFrom('content_event')
      .select(['kind', 'facts'])
      .where('kind', 'like', 'commerce-%')
      .execute()
    // Now, and the second look.
    expect(events.map((e) => e.kind)).toEqual([
      'commerce-product-changed',
      'commerce-product-changed',
    ])
  })

  test('is taken by a locked site, and is not there on a site with no shop', async () => {
    const locked = await shopSite({ config: { contentEditing: 'locked' } })
    const body = JSON.stringify({ kind: 'product', handle: 'ceramic-mug' })
    expect((await locked.webhook(body)).status).toBe(200)

    const h = await signedInServer()
    open.push(h)
    const signed = await signSampleWebhook('products/update', body)
    const none = await h.server.fetch(
      new Request(`${ORIGIN}${COMMERCE_WEBHOOK_PATH}`, {
        method: 'POST',
        headers: signed.headers,
        body: signed.body,
      }),
    )
    expect(none.status).toBe(404)
  })

  test('story 580: a site open only to its users takes a signed notice with no session, and nothing more', async () => {
    const closed = await shopSite({ config: { siteAccess: 'users' } })
    const body = JSON.stringify({ kind: 'product', handle: 'ceramic-mug' })
    expect(await (await closed.webhook(body)).json()).toEqual({ items: 1 })
    expect((await closed.webhook(body, 'not-the-secret')).status).toBe(401)
    const events = await closed.h.server.db.q
      .selectFrom('content_event')
      .select('kind')
      .where('kind', 'like', 'commerce-%')
      .execute()
    expect(new Set(events.map((e) => e.kind))).toEqual(new Set(['commerce-product-changed']))

    const refused = (h: Harness, path: string, method = 'GET') =>
      h.server.fetch(new Request(`${ORIGIN}${path}`, { method })).then((r) => r.status)
    const shut = await refused(closed.h, '/')
    expect(shut).not.toBe(200)
    expect(await refused(closed.h, COMMERCE_WEBHOOK_PATH)).toBe(shut)
    expect(await refused(closed.h, `${COMMERCE_WEBHOOK_PATH}/more`, 'POST')).toBe(
      await refused(closed.h, '/elsewhere', 'POST'),
    )

    const noShop = await signedInServer({ config: { siteAccess: 'users' } })
    open.push(noShop)
    const signed = await signSampleWebhook('products/update', body)
    const answered = await noShop.server.fetch(
      new Request(`${ORIGIN}${COMMERCE_WEBHOOK_PATH}`, {
        method: 'POST',
        headers: signed.headers,
        body: signed.body,
      }),
    )
    expect(answered.status).toBe(await refused(noShop, '/elsewhere', 'POST'))
  })
})

describe(`the shop's events (${dialectUnderTest})`, () => {
  test('a product change is raised at once and at the second look, to webhooks and bundles, with its purge tag', async () => {
    const received: Array<{ event: string; body: Record<string, unknown> }> = []
    const listener = Bun.serve({
      port: 0,
      async fetch(request) {
        received.push({
          event: request.headers.get('webhook-event') ?? '',
          body: (await request.json()) as Record<string, unknown>,
        })
        return new Response('thanks')
      },
    })
    listeners.push(listener)
    const handled: unknown[] = []
    const bundle: ServerBundle = {
      id: 'acme-cdn',
      section: 'settings',
      capabilities: [],
      routes: [],
      events: {
        'Crombolo.CommerceProductChanged': ({ payload }) => {
          handled.push(payload)
          return { ok: true }
        },
      },
    }
    const root = writeTreeSchema(
      siteDeclaring('commerce-events', {
        '@acme/cdn': {
          json: {
            crombolo: {
              id: 'acme-cdn',
              server: 'hooks',
              permissions: { 'events.content': 'Purges the CDN when a product changes' },
            },
          },
        },
      }),
    )
    const shop = countedShop()
    const s = await treeSite({
      root,
      config: {
        siteDir: root,
        bundles: [bundle],
        commerce: shop.connector,
        webhooks: { headerVariables: [] },
        allowPrivateAddresses: true,
      },
    })
    trees.push(s)
    const made = await s.h.post(`${V1}/webhook`, {
      enabled: true,
      contentTypeKeys: [],
      headers: {},
      url: `${listener.url}hook`,
      events: ['Crombolo.CommerceProductChanged'],
    })
    expect(made.status, await made.clone().text()).toBe(201)

    // A page has read the mug, so a notice naming its handle alone still carries its tag.
    await s.h.server.commerceCache?.products([{ kind: 'product', handle: 'ceramic-mug' }], {
      culture: '',
    })
    const signed = await signSampleWebhook(
      'products/update',
      JSON.stringify({ kind: 'product', handle: 'ceramic-mug' }),
      undefined,
      'once',
    )
    for (let i = 0; i < 2; i++)
      await s.h.server.fetch(
        new Request(`${ORIGIN}${COMMERCE_WEBHOOK_PATH}`, {
          method: 'POST',
          headers: signed.headers,
          body: signed.body,
        }),
      )
    await Bun.sleep(20)
    await s.h.server.jobs.runWebhooks()
    const payload = {
      Id: 'ceramic-mug',
      Commerce: { Kind: 'product', Id: null, Handle: 'ceramic-mug', Tags: [mugTag] },
    }
    expect(received).toEqual([{ event: 'Crombolo.CommerceProductChanged', body: payload }])
    expect(handled).toEqual([payload])

    const later = new Date(Date.now() + COMMERCE_LOOK_AGAIN_MS + 1000)
    await s.h.server.jobs.runWebhooks(later)
    expect(received).toHaveLength(2)
    expect(received[1]).toEqual(received[0] as (typeof received)[number])
    expect(handled).toEqual([payload, payload])
    await s.h.server.jobs.runWebhooks(new Date(later.getTime() + COMMERCE_LOOK_AGAIN_MS * 4))
    expect(received).toHaveLength(2)
  })

  test('are offered only on a site that names a shop', async () => {
    const offered = async (h: Harness) =>
      (await h.json<{ items: Array<{ alias: string }> }>(`${V1}/webhook/events?take=100`)).items
        .map((e) => e.alias)
        .filter((alias) => alias.startsWith('Crombolo.Commerce'))
    const plain = await signedInServer()
    open.push(plain)
    expect(await offered(plain)).toEqual([])
    const s = await shopSite()
    expect(await offered(s.h)).toEqual([
      'Crombolo.CommerceProductChanged',
      'Crombolo.CommerceCollectionChanged',
    ])
  })
})

describe('crombolo commerce connect', () => {
  test("subscribes this environment's address to the shop's topics", () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const site = mkdtempSync(join(process.cwd(), 'output', 'commerce-connect-'))
    dirs.push(site)
    writeFiles(site, {
      'schema/schema.ts': SCHEMA_TS,
      'crombolo.config.ts': `import { sampleCommerce } from '@crombolo/commerce-sample'
import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({ commerce: sampleCommerce() })
`,
    })
    const run = (args: string[], url?: string) =>
      Bun.spawnSync(['bun', join(ROOT, 'packages/cli/bin/crombolo.ts'), ...args], {
        cwd: site,
        env: {
          ...process.env,
          CROMBOLO_DB: 'sqlite',
          CROMBOLO_SQLITE_FILE: join(site, 'site.sqlite'),
          CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
          CROMBOLO_APPLICATION_URL: url ?? '',
        },
      })
    const done = run(['commerce', 'connect', '-o', 'json'], 'https://shop.example.com/')
    expect(done.exitCode, done.stderr.toString()).toBe(0)
    expect(JSON.parse(done.stdout.toString())).toEqual({
      address: 'https://shop.example.com/crombolo/commerce/webhooks',
      topics: [...SAMPLE_TOPICS],
    })
    const other = run(['commerce', 'connect', '--url', 'https://staging.example.com', '-o', 'json'])
    expect(JSON.parse(other.stdout.toString()).address).toBe(
      'https://staging.example.com/crombolo/commerce/webhooks',
    )
  })
})

describe('the product cache', () => {
  const clock = () => {
    let at = 1_000_000
    return { now: () => at, pass: (ms: number) => (at += ms) }
  }
  const counted = () => {
    const { connector, state } = countedShop()
    return { connector, state }
  }
  const mug = [{ kind: 'product' as const, handle: 'ceramic-mug' }]

  test('one call for reads at once; fresh for its time; old answers for a day when the shop fails', async () => {
    const { connector, state } = counted()
    const time = clock()
    const cache = new CommerceCache(connector, { freshMs: 60_000, entries: 10, now: time.now })
    const reads = await Promise.all([1, 2, 3].map(() => cache.products(mug, { culture: '' })))
    expect(state.calls).toBe(1)
    expect(reads.map((r) => r.tags)).toEqual([[mugTag], [mugTag], [mugTag]])
    time.pass(59_000)
    await cache.products(mug, { culture: '' })
    expect(state.calls).toBe(1)
    time.pass(2_000)
    state.down = true
    const stale = await cache.products(mug, { culture: '' })
    expect([stale.stale, stale.value.map((p) => p.handle)]).toEqual([true, ['ceramic-mug']])
    time.pass(24 * 60 * 60_000)
    await expect(cache.products(mug, { culture: '' })).rejects.toThrow('the shop is down')
  })

  test('drops what a notice names, by id or handle, and answers the tags it knows', async () => {
    const { connector, state } = counted()
    const cache = new CommerceCache(connector, { freshMs: 60_000, entries: 10 })
    await cache.products(mug, { culture: '' })
    await cache.products(mug, { culture: 'da-DK' })
    expect(cache.expire([{ kind: 'product', handle: 'tea-towel' }])).toEqual([])
    expect(cache.expire([{ kind: 'product', handle: 'ceramic-mug' }])).toEqual([mugTag])
    await cache.products(mug, { culture: '' })
    await cache.products(mug, { culture: 'da-DK' })
    expect(state.calls).toBe(4)
    expect(cache.expire([{ kind: 'product', id: 'sample:product:gone' }])).toEqual([
      'commerce-product:sample:product:gone',
    ])
  })

  test('keeps at most its number of answers, the least read dropped first', async () => {
    const { connector } = counted()
    const cache = new CommerceCache(connector, { freshMs: 60_000, entries: 2 })
    for (const culture of ['a', 'b', 'a', 'c']) await cache.products(mug, { culture })
    expect(cache.size).toBe(2)
  })

  test('reads a notice’s items from an instruction, a bare kind as all of it, anything else left out', () => {
    expect(
      commerceItemsOf({
        items: [
          { kind: 'product', id: '1' },
          { kind: 'collection', handle: 'coffee' },
          { kind: 'other', id: '2' },
          { kind: 'product' },
          'nonsense',
        ],
      }),
    ).toEqual([
      { kind: 'product', id: '1' },
      { kind: 'collection', handle: 'coffee' },
      { kind: 'product' },
    ])
    expect(commerceItemsOf({})).toEqual([])
  })
})
