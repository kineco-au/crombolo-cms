/**
 * Shopify's two GraphQL APIs over `fetch` (story 569): the Storefront API with the
 * private token, and the Admin API with the access token. A throttled answer is a
 * `commerceBusy` with the wait Shopify's cost figures give; the version Shopify
 * answered with is kept, so one it no longer serves can be reported.
 */
import { CommerceError, commerceBusy } from '@crombolo/core'
import { AdminToken, type ShopifyApp } from './admin-token.ts'
import { PLATFORM, storeDomain } from './store.ts'

export interface TransportOptions {
  /** `my-shop`, or `my-shop.myshopify.com`. */
  store: string
  storefrontToken: string
  /** The Admin API's: a permanent token, or the app one is asked for with. */
  admin: string | ShopifyApp
  apiVersion: string
  fetch?: typeof fetch
}

export interface GraphqlCall {
  signal: AbortSignal
  /** The visitor's address, for a Storefront call made for one visitor. */
  buyerIp?: string
}

interface GraphqlAnswer<T> {
  data?: T
  errors?: Array<{ message: string; extensions?: { code?: string } }>
  extensions?: {
    cost?: {
      requestedQueryCost?: number
      throttleStatus?: { currentlyAvailable?: number; restoreRate?: number }
    }
  }
}

export class Transport {
  readonly #options: TransportOptions
  readonly #fetch: typeof fetch
  readonly #admin: AdminToken
  /** The version Shopify last answered with, from `X-Shopify-API-Version`. */
  served: string | undefined

  constructor(options: TransportOptions) {
    this.#options = options
    this.#fetch = options.fetch ?? fetch
    this.#admin = this.adminToken(options.admin)
  }

  /** A token of this store's Admin API, for calls made with other than the site's. */
  adminToken(from: string | ShopifyApp): AdminToken {
    return new AdminToken(this.#options.store, from, { fetch: this.#fetch })
  }

  storefront<T>(name: string, query: string, variables: object, call: GraphqlCall): Promise<T> {
    const { store, apiVersion, storefrontToken } = this.#options
    return this.#post<T>(
      name,
      `https://${storeDomain(store)}/api/${apiVersion}/graphql.json`,
      {
        'shopify-storefront-private-token': storefrontToken,
        ...(call.buyerIp ? { 'shopify-storefront-buyer-ip': call.buyerIp } : {}),
      },
      query,
      variables,
      call.signal,
    )
  }

  /**
   * The Customer Account API (story 573), with a customer's token; undefined when the
   * shop refuses the token.
   */
  async customer<T>(
    shopId: string,
    name: string,
    query: string,
    token: string,
    signal: AbortSignal,
  ): Promise<T | undefined> {
    const { apiVersion } = this.#options
    return this.#post<T>(
      name,
      `https://shopify.com/${shopId}/account/customer/api/${apiVersion}/graphql`,
      { authorization: token },
      query,
      {},
      signal,
      true,
    )
  }

  /**
   * The Admin API, with the site's token, or the one given for writing (story 578). One the
   * store no longer takes is asked for again once, where it can be.
   */
  async admin<T>(
    name: string,
    query: string,
    variables: object,
    call: GraphqlCall,
    from: AdminToken = this.#admin,
  ): Promise<T> {
    const { store, apiVersion } = this.#options
    const post = (token: string, refusable?: true) =>
      this.#post<T | undefined>(
        name,
        `https://${storeDomain(store)}/admin/api/${apiVersion}/graphql.json`,
        { 'x-shopify-access-token': token },
        query,
        variables,
        call.signal,
        refusable,
      )
    const token = await from.get(call.signal)
    const answer = await post(token, true)
    if (answer !== undefined) return answer
    if (!from.refused(token))
      throw new CommerceError(PLATFORM, name, 'was refused: the Admin API token is not valid')
    return (await post(await from.get(call.signal))) as T
  }

  /** A file sent to the address a staged upload names (story 578). */
  async upload(name: string, url: string, form: FormData, signal: AbortSignal): Promise<void> {
    const response = await this.#fetch(url, { method: 'POST', body: form, signal })
    if (!response.ok)
      throw new CommerceError(PLATFORM, name, `upload was answered ${response.status}`, {
        cause: await response.text().catch(() => ''),
      })
  }

  async #post<T>(
    name: string,
    url: string,
    headers: Record<string, string>,
    query: string,
    variables: object,
    signal: AbortSignal,
    refusable?: true,
  ): Promise<T> {
    const response = await this.#fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ query, variables }),
      signal,
    })
    const version = response.headers.get('x-shopify-api-version')
    if (version) this.served = version
    if (response.status === 429 || response.status === 430) {
      const after = Number(response.headers.get('retry-after'))
      throw commerceBusy(PLATFORM, name, Number.isFinite(after) && after > 0 ? after * 1000 : 1000)
    }
    if (refusable && response.status === 401) return undefined as T
    if (!response.ok)
      throw new CommerceError(PLATFORM, name, `was answered ${response.status}`, {
        cause: await response.text().catch(() => ''),
      })
    const answer = (await response.json()) as GraphqlAnswer<T>
    const errors = answer.errors ?? []
    if (errors.some((e) => e.extensions?.code === 'THROTTLED')) {
      const cost = answer.extensions?.cost
      const short =
        (cost?.requestedQueryCost ?? 0) - (cost?.throttleStatus?.currentlyAvailable ?? 0)
      const rate = cost?.throttleStatus?.restoreRate ?? 50
      throw commerceBusy(PLATFORM, name, Math.max(1000, Math.ceil((short / rate) * 1000)))
    }
    if (errors.length > 0 || answer.data === undefined)
      throw new CommerceError(
        PLATFORM,
        name,
        `failed: ${errors.map((e) => e.message).join('; ') || 'no data'}`,
      )
    return answer.data
  }
}
