/**
 * Story 565: a site names its commerce platform. The config, the bound every
 * call is held to, and the sample connector against the conformance checks.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  SAMPLE_SIGNATURE_HEADER,
  sampleCommerce,
  signSampleWebhook,
} from '@crombolo/commerce-sample'
import {
  boundedCommerce,
  type CommerceCall,
  type CommerceConnector,
  CommerceError,
  commerceConnectorConformance,
} from '@crombolo/core'
import { loadConfig, type ServerHandle } from '@crombolo/server'
import { bootServer } from './support/harness.ts'

const call = (signal = new AbortController().signal): CommerceCall => ({
  context: { culture: '' },
  signal,
})

/** The sample connector with one call replaced. */
const withSearch = (
  search: CommerceConnector['search'],
  extra: Partial<CommerceConnector> = {},
): CommerceConnector => ({ ...sampleCommerce(), search, ...extra })

const failure = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('it answered')
}

const open: ServerHandle[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

describe('a site’s commerce platform, in its config', () => {
  test('none named: nothing of commerce, and the site boots as before', async () => {
    const server = await bootServer()
    open.push(server)
    expect(server.config.commerce).toBeUndefined()
    expect(server.commerce).toBeNull()
    expect((await server.fetch(new Request('http://localhost/'))).status).toBeLessThan(500)
  })

  test('named: the site holds it, every call bounded', async () => {
    let slow = false
    const connector = withSearch(
      async (query, options, c) => {
        if (slow) await new Promise((resolve) => setTimeout(resolve, 1000))
        return sampleCommerce().search(query, options, c)
      },
      { timeoutMs: 50 },
    )
    const server = await bootServer({ config: { commerce: connector } })
    open.push(server)
    expect(server.commerce?.name).toBe('Sample')
    const found = await server.commerce?.search('mug', { first: 5 }, call())
    expect(found?.items.map((item) => item.handle)).toEqual(['ceramic-mug'])
    slow = true
    expect(
      await failure(server.commerce?.search('mug', { first: 5 }, call()) as Promise<unknown>),
    ).toBeInstanceOf(CommerceError)
  })

  test('something that is not a connector is refused at boot, saying what is missing', () => {
    expect(() =>
      loadConfig({ commerce: { name: 'Half', search: async () => ({ items: [] }) } as never }),
    ).toThrow('commerce in crombolo.config.ts is not a commerce connector: it has no items()')
    expect(() => loadConfig({ commerce: { ...sampleCommerce(), name: '' } })).toThrow(
      'it has no name',
    )
    expect(() => loadConfig({ commerce: { ...sampleCommerce(), timeoutMs: -1 } })).toThrow(
      'timeoutMs',
    )
  })
})

describe('the bound on every call', () => {
  test('a call that runs over is an error naming the platform and the call, and is cancelled', async () => {
    let cancelled = false
    const platform = boundedCommerce(
      withSearch(
        (_q, _o, c) =>
          new Promise((_resolve, reject) => {
            c.signal.addEventListener('abort', () => {
              cancelled = true
              reject(new Error('aborted'))
            })
          }),
        { timeoutMs: 30 },
      ),
    )
    const error = (await failure(platform.search('x', { first: 1 }, call()))) as CommerceError
    expect(error).toBeInstanceOf(CommerceError)
    expect(error.message).toBe('Sample: search took longer than 30 ms')
    expect([error.platform, error.call]).toEqual(['Sample', 'search'])
    expect(cancelled).toBe(true)
  })

  test('one that ignores its signal still settles when the time runs out', async () => {
    const platform = boundedCommerce(withSearch(() => new Promise(() => {}), { timeoutMs: 30 }))
    const started = performance.now()
    expect(await failure(platform.search('x', { first: 1 }, call()))).toBeInstanceOf(CommerceError)
    expect(performance.now() - started).toBeLessThan(1000)
  })

  test('subscribing to changes, which no page waits for, may take longer than a page’s call', async () => {
    const slow = boundedCommerce({
      ...sampleCommerce(),
      timeoutMs: 20,
      subscribeWebhooks: async () => {
        await Bun.sleep(60)
        return ['products/update']
      },
    })
    expect(
      await slow.subscribeWebhooks?.('https://a.example', { signal: new AbortController().signal }),
    ).toEqual(['products/update'])
  })

  test('three seconds when the connector names no time', () => {
    expect(boundedCommerce(sampleCommerce()).timeoutMs).toBe(3000)
  })

  test('a call that fails is an error naming the platform, the cause kept', async () => {
    const cause = new Error('502 from the platform')
    const platform = boundedCommerce(withSearch(() => Promise.reject(cause)))
    const error = (await failure(platform.search('x', { first: 1 }, call()))) as CommerceError
    expect(error.message).toBe('Sample: search failed: 502 from the platform')
    expect(error.cause).toBe(cause)
  })

  test('one that throws before it returns a promise is the same error', async () => {
    const platform = boundedCommerce(
      withSearch(() => {
        throw new Error('bad query')
      }),
    )
    expect(((await failure(platform.search('x', { first: 1 }, call()))) as Error).message).toBe(
      'Sample: search failed: bad query',
    )
  })

  test('the caller’s cancelling ends the call, saying so', async () => {
    const platform = boundedCommerce(withSearch(() => new Promise(() => {})))
    const controller = new AbortController()
    const pending = failure(platform.search('x', { first: 1 }, call(controller.signal)))
    controller.abort()
    expect(((await pending) as Error).message).toBe('Sample: search was cancelled')
    const before = new AbortController()
    before.abort()
    expect(
      ((await failure(platform.search('x', { first: 1 }, call(before.signal)))) as Error).message,
    ).toBe('Sample: search was cancelled')
  })

  test('every call is bounded, the webhook’s too', async () => {
    const never = () => new Promise<never>(() => {})
    const platform = boundedCommerce({
      name: 'Never',
      timeoutMs: 20,
      search: never,
      items: never,
      products: never,
      collection: never,
      find: never,
      handles: never,
      createCart: never,
      cart: never,
      addLines: never,
      updateLines: never,
      removeLines: never,
      applyDiscountCodes: never,
      verifyWebhook: never,
    })
    const errors = await Promise.all([
      failure(platform.search('x', { first: 1 }, call())),
      failure(platform.items([], call())),
      failure(platform.products([], call())),
      failure(platform.collection({ kind: 'collection', handle: 'x' }, { first: 1 }, call())),
      failure(platform.find({ first: 1 }, call())),
      failure(platform.handles('product', { first: 1 }, call())),
      failure(platform.createCart([], call())),
      failure(platform.cart('x', call())),
      failure(platform.addLines('x', [], call())),
      failure(platform.updateLines('x', [], call())),
      failure(platform.removeLines('x', [], call())),
      failure(platform.applyDiscountCodes('x', [], call())),
      failure(
        platform.verifyWebhook(
          { headers: new Headers(), body: '' },
          { signal: new AbortController().signal },
        ),
      ),
    ])
    expect(errors.map((e) => (e as CommerceError).call)).toEqual([
      'search',
      'items',
      'products',
      'collection',
      'find',
      'handles',
      'createCart',
      'cart',
      'addLines',
      'updateLines',
      'removeLines',
      'applyDiscountCodes',
      'verifyWebhook',
    ])
  })
})

describe('the conformance checks', () => {
  const webhook = async () => {
    const body = JSON.stringify({ kind: 'product', handle: 'ceramic-mug' })
    const signed = await signSampleWebhook('products/update', body)
    const headers = new Headers(signed.headers)
    headers.set(SAMPLE_SIGNATURE_HEADER, 'forged')
    return { signed, forged: { headers, body } }
  }
  const options = async (connector: CommerceConnector) => ({
    connector,
    product: 'house-blend-coffee',
    collection: 'coffee',
    word: 'coffee',
    sku: 'HOUSE-250',
    cart: { variant: 'sample:variant:MUG-S', discountCode: 'SAMPLE10' },
    webhook: await webhook(),
  })

  test('the sample connector passes every one', async () => {
    const report = await commerceConnectorConformance(await options(sampleCommerce()))
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
    expect(report.passed).toBe(true)
    expect(report.checks.length).toBe(16)
  })

  test('a connector that pages wrongly, ignores order or reads forged notices fails, saying where', async () => {
    const sample = sampleCommerce()
    const broken: CommerceConnector = {
      ...sample,
      async search(query, opts, c) {
        const all = await sample.search(query, { ...opts, first: 100 }, c)
        return { items: all.items.slice(0, opts.first) }
      },
      async items(refs, c) {
        return (await sample.items(refs, c)).reverse()
      },
      async verifyWebhook(request) {
        return { topic: request.headers.get('x-sample-topic') ?? 'x', items: [] }
      },
    }
    const report = await commerceConnectorConformance(await options(broken))
    expect(report.passed).toBe(false)
    const failed = Object.fromEntries(
      report.checks.filter((c) => !c.ok).map((c) => [c.name, c.detail]),
    )
    expect(failed).toEqual({
      'search: matches titles, by kind, at most first': 'more matches, but no cursor for them',
      'items and products: in the order asked, one the platform lacks left out':
        'items out of order',
      'webhooks: a signed notice is read, a forged one refused': 'the forged notice was read',
    })
  })

  test('a connector that hangs fails its checks rather than hanging them', async () => {
    const report = await commerceConnectorConformance({
      ...(await options(withSearch(() => new Promise(() => {}), { timeoutMs: 20 }))),
    })
    const search = report.checks.find((c) => c.name.startsWith('search:'))
    expect(search?.detail).toBe('Sample: search took longer than 20 ms')
  })
})

describe('the sample connector', () => {
  test('prices in the visitor’s market, and in the catalogue’s currency elsewhere', async () => {
    const sample = sampleCommerce({ markets: { NZ: { currency: 'NZD', rate: 1.1 } } })
    const mug = async (country?: string) =>
      (
        await sample.products([{ kind: 'product', handle: 'ceramic-mug' }], {
          context: { culture: '', ...(country ? { country } : {}) },
          signal: new AbortController().signal,
        })
      )[0]?.variants[0]?.price
    expect(await mug()).toEqual({ amount: '32.00', currency: 'AUD' })
    expect(await mug('nz')).toEqual({ amount: '35.20', currency: 'NZD' })
  })

  test('finds by tag and collection, sorted as asked', async () => {
    const found = await sampleCommerce().find(
      { tags: ['espresso'], collection: 'coffee', sort: 'price-ascending', first: 10 },
      call(),
    )
    expect(found.items.map((p) => p.handle)).toEqual([
      'house-blend-coffee',
      'espresso-blend-coffee',
      'decaf-coffee',
    ])
  })

  test('a webhook says what changed', async () => {
    const request = await signSampleWebhook(
      'products/update',
      JSON.stringify({ kind: 'product', handle: 'ceramic-mug' }),
    )
    expect(await sampleCommerce().verifyWebhook(request, call())).toEqual({
      topic: 'products/update',
      items: [{ kind: 'product', handle: 'ceramic-mug' }],
      deliveryId: expect.any(String),
    })
    expect(
      await sampleCommerce({ webhookSecret: 'another' }).verifyWebhook(request, call()),
    ).toBeNull()
  })
})
