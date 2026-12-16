/**
 * Shopify's answers recorded and replayed (story 569): `recording()` wraps a
 * `fetch` and keeps each request's answer, and `replaying()` answers the same
 * requests from what was kept, in order, so a session replays with no store.
 * `shopifySession()` is that session: the conformance suite and the calls the
 * tests need, run alike when recording and when replaying.
 */
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CommerceConformanceReport,
  type CommerceConnector,
  commerceConnectorConformance,
} from '@crombolo/core'
import { SHOPIFY_API_VERSION, type ShopifyApp, shopify } from '@crombolo/shopify'

export const RECORDED = join(import.meta.dir, '../../packages/shopify/test/recorded')

export interface Recorded {
  api: 'storefront' | 'admin'
  variables: unknown
  version: string | null
  answer: unknown
  /** The status, when it was not 200: a token the shop refused is 401. */
  status?: number
}

/** What the session asks the store for: a real store's own names, or the documented store's. */
export interface SessionNames {
  product: string
  collection: string
  word: string
  variant: string
  discountCode?: string
  /** A numeric inventory item id of a variant of `product`. */
  inventoryItem: string
  /** A SKU of `product`'s. */
  sku?: string
  /** A metafield `product` has, `namespace.key`. */
  metafield?: string
  /** Story 573: the shop's id for its customer accounts, and a customer's token. */
  shopId?: string
  customerToken?: string
  customerClientId?: string
}

export const WEBHOOK_SECRET = 'recorded-webhook-secret'
export const STOREFRONT_TOKEN = 'shpss_recorded-storefront-token'
export const ADMIN_TOKEN = 'shpat_recorded-admin-token'

const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  )

const parse = (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)
  const { query, variables } = JSON.parse(String(init?.body)) as {
    query: string
    variables: unknown
  }
  return {
    api: (url.includes('/admin/api/') ? 'admin' : 'storefront') as Recorded['api'],
    operation: /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? 'Unnamed',
    variables,
  }
}

const asksForToken = (input: string | URL | Request) =>
  String(input instanceof Request ? input.url : input).includes('/admin/oauth/')

export const CUSTOMER_TOKEN = 'recorded-customer-token'

/** A person made up, in place of whoever signed in. */
const PERSONAL: Record<string, string> = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  emailAddress: 'ada@example.com',
  address1: '12 Analytical Lane',
  address2: 'Unit 1',
  city: 'Hobart',
  province: 'Tasmania',
  zip: '7000',
  statusPageUrl: 'https://example-shop.com/account/orders/1001',
}

/** A customer's answer with nothing of theirs in it: ids are counted, each text made up. */
function anonymous(value: unknown, ids = new Map<string, string>()): unknown {
  if (Array.isArray(value)) return value.map((v) => anonymous(v, ids))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => {
      if (typeof v !== 'string') return [key, anonymous(v, ids)]
      if (key === 'endCursor') return [key, 'cursor']
      if (key === 'id') {
        if (!ids.has(v)) ids.set(v, `${v.slice(0, v.lastIndexOf('/') + 1)}${ids.size + 1}`)
        return [key, ids.get(v)]
      }
      return [key, PERSONAL[key] ?? v]
    }),
  )
}

/**
 * What is kept of a recording: no customer, no token, no cart's key, and not which store
 * it was. Each is replaced alike wherever it stands, so the session still replays.
 */
export function scrubbed(
  kept: Map<string, Recorded[]>,
  names: SessionNames,
  store: string,
): { files: Map<string, unknown>; session: SessionNames } {
  const keys = new Map<string, string>()
  const clean = <T>(value: T): T => {
    let text = JSON.stringify(value)
    if (names.customerToken) text = text.replaceAll(names.customerToken, CUSTOMER_TOKEN)
    if (store) text = text.replaceAll(store.replace(/\.myshopify\.com$/, ''), 'recorded-shop')
    text = text.replace(/([?&]key=)([\w-]+)/g, (_, before: string, key: string) => {
      if (!keys.has(key)) keys.set(key, `recorded-${keys.size + 1}`)
      return `${before}${keys.get(key)}`
    })
    text = text.replace(/([?&]_[sy]=)[^&"]+/g, '$1recorded')
    return JSON.parse(text) as T
  }
  const files = new Map<string, unknown>()
  for (const [operation, list] of kept)
    files.set(
      operation,
      clean(
        operation === 'CromboloCustomer'
          ? list.map((r) => ({ ...r, answer: anonymous(r.answer) }))
          : list,
      ),
    )
  const { customerClientId: _, ...session } = names
  return {
    files,
    session: clean({ ...session, ...(names.shopId ? { shopId: '1000000' } : {}) }),
  }
}

/** A `fetch` keeping each answer, by operation; `save()` writes one file an operation. */
export function recording(inner: typeof fetch) {
  const kept = new Map<string, Recorded[]>()
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const response = await inner(input, init)
    // A token asked for, and the secret it was asked for with, are never kept.
    if (asksForToken(input)) return response
    const { api, operation, variables } = parse(input, init)
    const answer = await response.clone().json()
    const list = kept.get(operation) ?? []
    list.push({
      api,
      variables,
      version: response.headers.get('x-shopify-api-version'),
      answer,
      ...(response.status === 200 ? {} : { status: response.status }),
    })
    kept.set(operation, list)
    return response
  }
  return {
    fetch: fetcher as typeof fetch,
    operations: () => [...kept.keys()],
    save(dir: string, names: SessionNames, store = '') {
      const { files, session } = scrubbed(kept, names, store)
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'session.json'), `${JSON.stringify(session, null, 2)}\n`)
      for (const [operation, list] of [...files].sort(([a], [b]) => a.localeCompare(b)))
        writeFileSync(join(dir, `${operation}.json`), `${JSON.stringify(list, null, 2)}\n`)
    },
  }
}

/** A `fetch` answering from a recorded session; a request it never saw is an error naming it. */
export function replaying(dir: string) {
  const recorded = new Map<string, Recorded[]>()
  for (const file of readdirSync(dir))
    if (file.endsWith('.json') && file !== 'session.json')
      recorded.set(
        file.slice(0, -5),
        JSON.parse(readFileSync(join(dir, file), 'utf8')) as Recorded[],
      )
  const used = new Set<Recorded>()
  const requests: Array<{ api: string; operation: string; headers: Headers }> = []
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    if (init?.signal?.aborted) throw init.signal.reason ?? new Error('aborted')
    const { api, operation, variables } = parse(input, init)
    requests.push({ api, operation, headers: new Headers(init?.headers) })
    const found = (recorded.get(operation) ?? []).find(
      (r) => !used.has(r) && r.api === api && stable(r.variables) === stable(variables),
    )
    if (!found) throw new Error(`no recorded answer for ${operation} ${stable(variables)}`)
    used.add(found)
    return new Response(JSON.stringify(found.answer), {
      status: found.status ?? 200,
      headers: {
        'content-type': 'application/json',
        ...(found.version ? { 'x-shopify-api-version': found.version } : {}),
      },
    })
  }
  return { fetch: fetcher as typeof fetch, requests }
}

export const sessionNames = (dir: string): SessionNames =>
  JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')) as SessionNames

export const recordedVersions = (): string[] =>
  existsSync(RECORDED)
    ? readdirSync(RECORDED)
        .filter((v) => /^\d{4}-\d{2}$/.test(v))
        .sort()
    : []

/** A notice signed as Shopify signs one, with the session's secret. */
export function signedNotice(topic: string, payload: object, secret = WEBHOOK_SECRET) {
  const body = JSON.stringify(payload)
  return {
    headers: new Headers({
      'x-shopify-topic': topic,
      'x-shopify-hmac-sha256': createHmac('sha256', secret).update(body, 'utf8').digest('base64'),
      'x-shopify-webhook-id': `delivery-${topic}`,
    }),
    body,
  }
}

export interface SessionResult {
  conformance: CommerceConformanceReport
  connector: CommerceConnector
}

/** The calls recorded and replayed: the same each way, or the replay misses. */
export async function shopifySession(
  options: {
    store: string
    fetch: typeof fetch
    apiVersion?: string
    storefrontToken?: string
    adminToken?: string
    /** In place of `adminToken`, the app a token is asked for with. */
    app?: ShopifyApp
  },
  names: SessionNames,
): Promise<SessionResult> {
  const connector = shopify({
    store: options.store,
    storefrontToken: options.storefrontToken ?? STOREFRONT_TOKEN,
    ...(options.app ? { app: options.app } : { adminToken: options.adminToken ?? ADMIN_TOKEN }),
    webhookSecret: WEBHOOK_SECRET,
    apiVersion: options.apiVersion ?? SHOPIFY_API_VERSION,
    ...(names.metafield ? { metafields: [names.metafield] } : {}),
    timeoutMs: 15_000,
    fetch: options.fetch,
    ...(names.shopId
      ? {
          customerAccount: {
            shopId: names.shopId,
            clientId: names.customerClientId ?? 'recorded-customer-client',
          },
        }
      : {}),
  })
  const product = {
    id: 'gid://shopify/Product/0',
    handle: names.product,
    admin_graphql_api_id: undefined,
  }
  const conformance = await commerceConnectorConformance({
    connector,
    product: names.product,
    collection: names.collection,
    word: names.word,
    context: { culture: 'en-AU', country: 'AU' },
    ...(names.sku ? { sku: names.sku } : {}),
    ...(names.customerToken ? { customer: { token: names.customerToken } } : {}),
    cart: {
      variant: names.variant,
      ...(names.discountCode ? { discountCode: names.discountCode } : {}),
    },
    webhook: {
      signed: signedNotice('products/update', product),
      forged: {
        ...signedNotice('products/update', product),
        body: JSON.stringify({ ...product, title: 'changed' }),
      },
    },
  })
  const signal = new AbortController().signal
  await connector.verifyWebhook(
    signedNotice('inventory_levels/update', {
      inventory_item_id: Number(names.inventoryItem),
      available: 3,
    }),
    { signal },
  )
  await connector.about?.({ signal })
  return { conformance, connector }
}
