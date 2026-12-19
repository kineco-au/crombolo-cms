/**
 * The Admin API's tokens (story 578): asked for with an app's client id and secret, renewed
 * before they run out, and asked for again when the store refuses one.
 */

import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { SHOPIFY_API_VERSION, type ShopifyOptions, shopify } from '@crombolo/shopify'
import { AdminToken } from '../packages/shopify/src/admin-token.ts'
import { documentedStore } from './support/shopify-documented.ts'
import { recording, STOREFRONT_TOKEN, signedNotice } from './support/shopify-replay.ts'

const APP = { clientId: 'the-client-id', clientSecret: 'the-client-secret' }
const HOUR = 3_600_000
const signal = () => new AbortController().signal

/** Shopify's token address, giving `token-1`, `token-2` and so on. */
function tokens(answer?: () => Response | Promise<Response>) {
  const asked: Array<{ url: string; body: URLSearchParams }> = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(input), body: new URLSearchParams(String(init?.body)) })
    return (
      (await answer?.()) ??
      Response.json({ access_token: `token-${asked.length}`, scope: '', expires_in: 86399 })
    )
  }) as typeof fetch
  return { fetch: fetcher, asked }
}

describe('an app’s token', () => {
  test('is asked for with the client id and secret, and kept until shortly before it ends', async () => {
    const { fetch, asked } = tokens()
    let now = 0
    const token = new AdminToken('my-shop', APP, { fetch, now: () => now })
    expect(await token.get(signal())).toBe('token-1')
    expect(asked[0]?.url).toBe('https://my-shop.myshopify.com/admin/oauth/access_token')
    expect(Object.fromEntries(asked[0]?.body ?? [])).toEqual({
      grant_type: 'client_credentials',
      client_id: APP.clientId,
      client_secret: APP.clientSecret,
    })
    now = 23 * HOUR
    expect(await token.get(signal())).toBe('token-1')
    now = 23.9 * HOUR
    expect(await token.get(signal())).toBe('token-2')
    expect(asked).toHaveLength(2)
  })

  test('is asked for once by calls made together, and one giving up fails none of the others', async () => {
    const gate = Promise.withResolvers<void>()
    const { fetch, asked } = tokens(async () => {
      await gate.promise
      return Response.json({ access_token: 'shared', expires_in: 86399 })
    })
    const token = new AdminToken('my-shop', APP, { fetch })
    const leaving = new AbortController()
    const first = token.get(leaving.signal)
    const second = token.get(signal())
    leaving.abort(new Error('gave up'))
    await expect(first).rejects.toThrow('gave up')
    gate.resolve()
    expect(await second).toBe('shared')
    expect(asked).toHaveLength(1)
  })

  test('refused says why, without the secret, and the next call asks again', async () => {
    const refusals: Array<[Response, string]> = [
      [
        Response.json({ error: 'app_not_installed', error_description: 'x' }, { status: 400 }),
        'the app is not installed on the store',
      ],
      [
        Response.json(
          { error: 'invalid_request', error_description: 'Missing or invalid client secret' },
          { status: 400 },
        ),
        'Missing or invalid client secret',
      ],
      [
        new Response('<p>Oauth error shop_not_permitted</p>', { status: 400 }),
        'not in the same Shopify organisation',
      ],
      [new Response('down', { status: 503 }), 'Shopify answered 503'],
    ]
    const { fetch, asked } = tokens(() => refusals[asked.length - 1]?.[0] as Response)
    const token = new AdminToken('my-shop', APP, { fetch })
    for (const [, why] of refusals) {
      const error = await token.get(signal()).catch((e: Error) => e)
      expect(String(error)).toContain(why)
      expect(String(error)).not.toContain(APP.clientSecret)
    }
    expect(asked).toHaveLength(refusals.length)
  })

  test('asked for too often is busy, for as long as Shopify says', async () => {
    const { fetch } = tokens(
      () => new Response('', { status: 429, headers: { 'retry-after': '3' } }),
    )
    await expect(new AdminToken('my-shop', APP, { fetch }).get(signal())).rejects.toMatchObject({
      busy: true,
      retryAfterMs: 3000,
    })
  })

  test('a permanent one is sent as it is, and cannot be asked for again', async () => {
    const { fetch, asked } = tokens()
    const token = new AdminToken('my-shop', 'permanent', { fetch })
    expect(await token.get(signal())).toBe('permanent')
    expect(token.refused('permanent')).toBe(false)
    expect(asked).toHaveLength(0)
  })
})

/** The documented store behind Shopify's token address; `refuse` answers 401 to those tokens. */
function shop(extra: Partial<ShopifyOptions>, refuse: string[] = []) {
  const store = documentedStore(SHOPIFY_API_VERSION)
  const given = tokens()
  const sent: Array<string | null> = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).includes('/admin/oauth/')) return given.fetch(input, init)
    const token = new Headers(init?.headers).get('x-shopify-access-token')
    if (token) sent.push(token)
    if (token && refuse.includes(token))
      return Response.json({ errors: '[API] Invalid API key or access token' }, { status: 401 })
    return store.fetch(input, init)
  }) as typeof fetch
  const connector = shopify({
    store: 'documented-shop',
    storefrontToken: STOREFRONT_TOKEN,
    fetch: fetcher,
    ...extra,
  })
  return { connector, asked: given.asked, sent, fetch: fetcher }
}

describe('Shopify with an app', () => {
  test('reads the Admin API with a token it asked for', async () => {
    const { connector, asked, sent } = shop({ app: APP })
    await connector.subscribeWebhooks?.('https://a.example', { signal: signal() })
    await connector.subscribeWebhooks?.('https://a.example', { signal: signal() })
    expect(asked).toHaveLength(1)
    expect(new Set(sent)).toEqual(new Set(['token-1']))
  })

  test('a token the store refuses is asked for again, once', async () => {
    const renewed = shop({ app: APP }, ['token-1'])
    await renewed.connector.subscribeWebhooks?.('https://a.example', { signal: signal() })
    expect(renewed.sent.slice(0, 2)).toEqual(['token-1', 'token-2'])
    expect(renewed.asked).toHaveLength(2)

    const refused = shop({ app: APP }, ['token-1', 'token-2'])
    await expect(
      refused.connector.subscribeWebhooks?.('https://a.example', { signal: signal() }),
    ).rejects.toThrow('401')
    expect(refused.asked).toHaveLength(2)
  })

  test('a permanent token refused says so, and none is asked for', async () => {
    const { connector, asked } = shop({ adminToken: 'old', webhookSecret: 's' }, ['old'])
    await expect(
      connector.subscribeWebhooks?.('https://a.example', { signal: signal() }),
    ).rejects.toThrow('the Admin API token is not valid')
    expect(asked).toHaveLength(0)
  })

  test('its secret signs the webhooks', async () => {
    const { connector } = shop({ app: APP })
    const notice = signedNotice('products/update', { id: 1, handle: 'a' }, APP.clientSecret)
    expect(notice.headers.get('x-shopify-hmac-sha256')).toBe(
      createHmac('sha256', APP.clientSecret).update(notice.body).digest('base64'),
    )
    expect(await connector.verifyWebhook(notice, { signal: signal() })).not.toBeNull()
    expect(
      await connector.verifyWebhook(signedNotice('products/update', { id: 1 }, 'another'), {
        signal: signal(),
      }),
    ).toBeNull()
  })

  test('a token missing is said, and refuses every call; a token beside the app, at start', async () => {
    const start = (extra: Partial<ShopifyOptions>) =>
      shopify({ store: 'a', storefrontToken: 'b', ...extra })
    for (const extra of [{}, { app: { clientId: 'i', clientSecret: '' } }, { adminToken: 't' }]) {
      const connector = start(extra)
      expect(connector.missing?.()).toBe('Commerce needs an access token')
      expect(
        await connector
          .search('tea', { first: 1 }, { context: { culture: 'en-AU' }, signal: signal() })
          .then(
            () => '',
            (error) => error.message,
          ),
      ).toContain('is not set up')
    }
    expect(start({ app: APP }).missing?.()).toBeUndefined()
    expect(() => start({ app: APP, adminToken: 't' })).toThrow('not both')
  })

  test('a recording never keeps the request for a token', async () => {
    const { fetch, asked } = shop({ app: APP })
    const recorder = recording(fetch)
    const connector = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      app: APP,
      fetch: recorder.fetch,
    })
    await connector.subscribeWebhooks?.('https://a.example', { signal: signal() })
    expect(recorder.operations()).not.toContain('Unnamed')
    expect(recorder.operations()).toHaveLength(1)
    expect(asked).toHaveLength(1)
  })
})
