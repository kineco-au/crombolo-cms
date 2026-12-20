/**
 * Shopify as a site's commerce platform (story 569): `shopify({...})` in
 * `crombolo.config.ts`. The Storefront API answers pages and the cart, the Admin
 * API the picker and webhook subscriptions. docs/commerce.md, "Shopify".
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type {
  Cart,
  CartLineInput,
  CartLineUpdate,
  CommerceAbout,
  CommerceCall,
  CommerceChoice,
  CommerceConnector,
  CommerceContext,
  CommerceHandle,
  CommerceItem,
  CommerceKind,
  CommercePage,
  CommerceRef,
  CommerceSort,
  CommerceWebhook,
  CommerceWebhookRequest,
  CommerceWebhooks,
  Customer,
  CustomerSignIn,
  Product,
  ProductQuery,
} from '@crombolo/core'
import { CommerceError } from '@crombolo/core'
import type { ShopifyApp } from './admin-token.ts'
import {
  type AdminCollection,
  type AdminProduct,
  adminItem,
  cart as cartOf,
  collection as collectionOf,
  filterInputs,
  filtersOf,
  product as productOf,
  type ShopifyCart,
  type ShopifyCollection,
  type ShopifyFilter,
  type ShopifyProduct,
} from './map.ts'
import {
  ADMIN_COLLECTION_ID,
  ADMIN_INVENTORY_ITEM,
  ADMIN_WEBHOOKS,
  adminItemsQuery,
  adminSearchCollections,
  adminSearchProducts,
  adminVariantsBySku,
  CART_BUYER_IDENTITY,
  CART_CREATE,
  CART_DISCOUNT_CODES,
  CART_LINES_ADD,
  CART_LINES_REMOVE,
  CART_LINES_UPDATE,
  CART_QUERY,
  COLLECTION_HANDLES_QUERY,
  CUSTOMER_QUERY,
  collectionQuery,
  findInCollectionQuery,
  findQuery,
  HANDLES_QUERY,
  productFields,
  productsQuery,
  SHOP_QUERY,
  searchQuery,
  webhookSubscribe,
} from './queries.ts'
import { stockShopify } from './stock.ts'
import { PLATFORM, storeDomain } from './store.ts'
import { type GraphqlCall, Transport } from './transport.ts'

export { STOCK_SCOPES } from './stock.ts'
export { storeDomain } from './store.ts'
export type { ShopifyApp }

/** The Admin and Storefront API version this release is built and tested against. */
export const SHOPIFY_API_VERSION = '2026-10'

/** The webhook topics a site's pages depend on, as Shopify names them in a notice's header. */
export const SHOPIFY_TOPICS = [
  'products/update',
  'products/delete',
  'collections/update',
  'collections/delete',
  'inventory_levels/update',
] as const

export interface ShopifyOptions {
  /** The store's name, `my-shop`, or its `my-shop.myshopify.com` domain. */
  store: string
  /** The Headless channel's private Storefront API token: server-side only. */
  storefrontToken: string
  /**
   * The app the site reads the Admin API with, made in Shopify's Dev Dashboard (story 578).
   * Its tokens last a day, and are renewed as they run out.
   */
  app?: ShopifyApp
  /** In place of `app`: the permanent token of an app made in the store's own admin. */
  adminToken?: string
  /** What signs the app's webhooks: its client secret, so needed only with `adminToken`. */
  webhookSecret?: string
  /** `YYYY-MM`; the version this release was tested against when unset. */
  apiVersion?: string
  /**
   * The Headless channel's publication id (`gid://shopify/Publication/...`): a
   * product not published on it is marked as not on the storefront in the picker.
   */
  publication?: string
  /** Metafields a template reads, `namespace.key`; each lands in `extra` by that name. */
  metafields?: string[]
  /** How long a call may take, in milliseconds; three seconds when unset. */
  timeoutMs?: number
  /** For tests: the `fetch` calls are made with. */
  fetch?: typeof fetch
  /**
   * Story 573: customers sign in with their store accounts, through the Customer Account
   * API: the shop's id (in its customer accounts' address) and the Headless channel's
   * Customer Account API client.
   */
  customerAccount?: { shopId: string; clientId: string; clientSecret?: string }
}

interface ShopifyCustomer {
  firstName: string | null
  lastName: string | null
  emailAddress: { emailAddress: string } | null
  defaultAddress: { id: string } | null
  addresses: {
    nodes: Array<{
      id: string
      firstName: string | null
      lastName: string | null
      address1: string | null
      address2: string | null
      city: string | null
      province: string | null
      zip: string | null
      country: string | null
    }>
  }
  orders: Connection<{
    id: string
    name: string
    processedAt: string
    financialStatus: string | null
    statusPageUrl: string | null
    totalPrice: { amount: string; currencyCode: string }
    lineItems: {
      nodes: Array<{
        title: string
        quantity: number
        totalPrice: { amount: string; currencyCode: string } | null
      }>
    }
  }>
}

const moneyOf = (m: { amount: string; currencyCode: string }) => ({
  amount: m.amount,
  currency: m.currencyCode,
})

const statusOf = (status: string | null) =>
  status ? status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ') : ''

interface Connection<T> {
  nodes: T[]
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
}

const pageOf = <T, U>(connection: Connection<T>, map: (node: T) => U): CommercePage<U> => ({
  items: connection.nodes.map(map),
  ...(connection.pageInfo.hasNextPage && connection.pageInfo.endCursor
    ? { next: connection.pageInfo.endCursor }
    : {}),
})

const SKU_BATCH = 50

const REGIONAL_LANGUAGES = new Set(['PT_BR', 'PT_PT', 'ZH_CN', 'ZH_TW'])

/** `@inContext`'s variables from a call: the country, and the culture's language. */
export function contextVariables(context: CommerceContext): {
  country?: string
  language?: string
} {
  const [lang, region] = context.culture.split('-')
  const regional = lang && region ? `${lang}_${region}`.toUpperCase() : ''
  const language = REGIONAL_LANGUAGES.has(regional) ? regional : lang?.toUpperCase()
  return {
    ...(context.country ? { country: context.country.toUpperCase() } : {}),
    ...(language && /^[A-Z]{2}(_[A-Z]{2})?$/.test(language) ? { language } : {}),
  }
}

const SORTS: Record<CommerceSort, { key: string; reverse?: boolean }> = {
  relevance: { key: 'RELEVANCE' },
  title: { key: 'TITLE' },
  'price-ascending': { key: 'PRICE' },
  'price-descending': { key: 'PRICE', reverse: true },
  newest: { key: 'CREATED_AT', reverse: true },
}
const COLLECTION_SORTS: Record<CommerceSort, { key: string; reverse?: boolean }> = {
  ...SORTS,
  relevance: { key: 'COLLECTION_DEFAULT' },
  newest: { key: 'CREATED', reverse: true },
}
const sortVariables = (sort: { key: string; reverse?: boolean } | undefined) =>
  sort ? { sortKey: sort.key, reverse: sort.reverse ?? false } : {}

/** Shopify's search syntax for a phrase: quotes and backslashes taken out. */
const quoted = (text: string) => `"${text.replace(/["\\]/g, ' ').trim()}"`

const numericId = (gid: string) => gid.split('/').pop() ?? gid

const base64 = (s: string) => Buffer.from(s).toString('base64url')
const unbase64 = (s: string) => Buffer.from(s, 'base64url').toString()

/** Shopify fails a call given an id of another shape, where there is simply no such cart. */
const isCart = (id: string) => /^gid:\/\/shopify\/Cart\/./.test(id)

/** Search can sort only by relevance and price. */
const SEARCH_SORTS: Partial<Record<CommerceSort, { key: string; reverse?: boolean }>> = {
  relevance: { key: 'RELEVANCE' },
  'price-ascending': { key: 'PRICE' },
  'price-descending': { key: 'PRICE', reverse: true },
}

/** A listing's filters as last answered unfiltered, for five minutes, a few hundred listings. */
class ListingFilters {
  #kept = new Map<string, { at: number; filters: ShopifyFilter[] }>()
  get(key: string): ShopifyFilter[] | undefined {
    const kept = this.#kept.get(key)
    return kept && Date.now() - kept.at < 300_000 ? kept.filters : undefined
  }
  keep(key: string, filters: ShopifyFilter[]): void {
    this.#kept.delete(key)
    this.#kept.set(key, { at: Date.now(), filters })
    if (this.#kept.size > 500) this.#kept.delete(this.#kept.keys().next().value as string)
  }
}

interface SearchState {
  kind: CommerceKind
  after?: string
}

/** The version a release asks for is supported for at least a year after it is released. */
export const supportedUntil = (version: string): string | undefined => {
  const m = /^(\d{4})-(\d{2})$/.exec(version)
  if (!m) return undefined
  return `${Number(m[1]) + 1}-${m[2]}-01`
}

export function shopify(options: ShopifyOptions): CommerceConnector {
  const apiVersion = options.apiVersion ?? SHOPIFY_API_VERSION
  const { app, adminToken } = options
  const webhookSecret = options.webhookSecret?.trim() || app?.clientSecret
  if (!options.store?.trim()) throw new Error('shopify(): store is not set')
  if (app && adminToken) throw new Error('shopify(): give app or adminToken, not both')
  // The tokens come from the environment: one missing is said on Settings' Commerce card, and
  // every call is refused, rather than the site not starting.
  const tokens = {
    storefrontToken: options.storefrontToken,
    ...(app
      ? { 'app.clientId': app.clientId, 'app.clientSecret': app.clientSecret }
      : { 'app (or adminToken)': adminToken, webhookSecret }),
  }
  const lacking = Object.entries(tokens)
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key)
  const transport = new Transport({
    ...options,
    admin: app ?? adminToken ?? '',
    apiVersion,
  })
  const fields = productFields(
    options.metafields?.length
      ? `metafields(identifiers: ${JSON.stringify(
          options.metafields.map((name) => {
            const dot = name.indexOf('.')
            return { namespace: name.slice(0, dot), key: name.slice(dot + 1) }
          }),
        ).replace(/"(namespace|key)":/g, '$1:')}) { namespace key value type }`
      : '',
  )
  const publication = options.publication
  const listingFilters = new ListingFilters()
  const listingKey = (listing: string, call: CommerceCall) =>
    JSON.stringify([listing, call.context.culture, call.context.country ?? ''])
  /**
   * A choice as Shopify's inputs, read from the listing's own filters: those last seen
   * unfiltered, or a one-product read for them.
   */
  const chosenInputs = async (
    choice: CommerceChoice | undefined,
    key: string,
    plain: () => Promise<ShopifyFilter[] | undefined>,
  ) => {
    if (!choice || Object.values(choice).every((values) => values.length === 0)) return []
    let offered = listingFilters.get(key)
    if (!offered) {
      offered = (await plain()) ?? []
      listingFilters.keep(key, offered)
    }
    return filterInputs(choice, offered)
  }

  const storefront = <T>(name: string, query: string, variables: object, call: CommerceCall) =>
    transport.storefront<T>(
      name,
      query,
      { ...contextVariables(call.context), ...variables },
      graphqlCall(call),
    )
  const admin = <T>(
    name: string,
    query: string,
    variables: object,
    call: Pick<CommerceCall, 'signal'>,
  ) => transport.admin<T>(name, query, variables, { signal: call.signal })

  /**
   * Products by id or handle, in the order asked: the id wins where both find one, and
   * the handle finds one whose id this store does not know, as a page brought from
   * another store holds.
   */
  async function storefrontProducts(refs: CommerceRef[], call: CommerceCall): Promise<Product[]> {
    const ids = refs.flatMap((r) => (r.id ? [r.id] : []))
    const handles = [...new Set(refs.flatMap((r) => (r.handle ? [r.handle] : [])))]
    if (ids.length === 0 && handles.length === 0) return []
    const data = await storefront<Record<string, unknown>>(
      'products',
      productsQuery(handles.length, fields),
      { ids, ...Object.fromEntries(handles.map((h, i) => [`h${i}`, h])) },
      call,
    )
    const byId = new Map<string, ShopifyProduct>()
    for (const node of (data.nodes as Array<ShopifyProduct | null>) ?? [])
      if (node?.id) byId.set(node.id, node)
    const byHandle = new Map<string, ShopifyProduct>()
    handles.forEach((h, i) => {
      const node = data[`h${i}`] as ShopifyProduct | null
      if (node) byHandle.set(h, node)
    })
    return refs.flatMap((r) => {
      const node =
        (r.id ? byId.get(r.id) : undefined) ?? (r.handle ? byHandle.get(r.handle) : undefined)
      return node ? [productOf(node)] : []
    })
  }

  async function collectionId(handle: string, call: Pick<CommerceCall, 'signal'>) {
    const data = await admin<{ collectionByIdentifier: { id: string } | null }>(
      'search',
      ADMIN_COLLECTION_ID,
      { handle },
      call,
    )
    return data.collectionByIdentifier?.id ?? null
  }

  async function adminPage(
    kind: CommerceKind,
    text: string,
    first: number,
    after: string | undefined,
    collection: string | null,
    call: CommerceCall,
  ): Promise<CommercePage<CommerceItem>> {
    const terms = [
      ...(text.trim() ? [quoted(text)] : []),
      ...(collection ? [`collection_id:${numericId(collection)}`] : []),
    ].join(' ')
    const variables = { first, ...(after ? { after } : {}), ...(terms ? { query: terms } : {}) }
    if (kind === 'product') {
      const data = await admin<{ products: Connection<AdminProduct> }>(
        'search',
        adminSearchProducts(publication),
        variables,
        call,
      )
      return pageOf(data.products, (node) => adminItem(node, 'product'))
    }
    const data = await admin<{ collections: Connection<AdminCollection> }>(
      'search',
      adminSearchCollections(publication),
      variables,
      call,
    )
    return pageOf(data.collections, (node) => adminItem(node, 'collection'))
  }

  /** A cart mutation's answer: the cart, or null for one Shopify no longer has. */
  const mutated = (answer: { cart: ShopifyCart | null } | undefined): Cart | null =>
    answer?.cart ? cartOf(answer.cart) : null

  const account = options.customerAccount
  const customerSignIn: CustomerSignIn | undefined = account && {
    provider: () => ({
      issuer: `https://shopify.com/authentication/${account.shopId}`,
      clientId: account.clientId,
      ...(account.clientSecret ? { clientSecret: account.clientSecret } : {}),
      scopes: ['openid', 'email', 'customer-account-api:full'],
      name: 'Shopify',
      signOut: true,
    }),
    async customer(token, call) {
      const data = await transport.customer<{ customer: ShopifyCustomer | null }>(
        account.shopId,
        'customer',
        CUSTOMER_QUERY,
        token,
        call.signal,
      )
      return data?.customer ? customerOf(data.customer) : null
    },
    async identifyCart(cartId, token, call) {
      if (!isCart(cartId)) return null
      const data = await storefront<{ cartBuyerIdentityUpdate: { cart: ShopifyCart | null } }>(
        'identifyCart',
        CART_BUYER_IDENTITY,
        { cartId, buyerIdentity: { customerAccessToken: token } },
        call,
      )
      return mutated(data.cartBuyerIdentityUpdate)
    },
  }

  const connector: CommerceConnector = {
    name: PLATFORM,
    store: storeDomain(options.store),
    imageOrigins: ['https://cdn.shopify.com'],
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(customerSignIn ? { customerSignIn } : {}),

    async search(text, { first, after, kinds, collection }, call) {
      const order = (kinds ?? ['product', 'collection']).filter(
        (kind) => !(collection && kind === 'collection'),
      )
      const within = collection ? await collectionId(collection, call) : null
      if (collection && !within) return { items: [] }
      let state: SearchState | undefined = after
        ? (JSON.parse(unbase64(after)) as SearchState)
        : order[0]
          ? { kind: order[0] }
          : undefined
      const items: CommerceItem[] = []
      while (state && items.length < first) {
        const page = await adminPage(
          state.kind,
          text,
          first - items.length,
          state.after,
          within,
          call,
        )
        items.push(...page.items)
        const nextKind: CommerceKind | undefined = order[order.indexOf(state.kind) + 1]
        state = page.next
          ? { kind: state.kind, after: page.next }
          : nextKind
            ? { kind: nextKind }
            : undefined
      }
      return { items, ...(state ? { next: base64(JSON.stringify(state)) } : {}) }
    },

    async items(refs, call) {
      const asked = refs.filter((r) => r.id || r.handle)
      const ids = asked.flatMap((r) => (r.id ? [r.id] : []))
      const byHandle = asked.filter((r) => r.handle)
      if (asked.length === 0) return []
      const data = await admin<Record<string, unknown>>(
        'items',
        adminItemsQuery(
          byHandle.map((r) => r.kind),
          publication,
        ),
        { ids, ...Object.fromEntries(byHandle.map((r, i) => [`h${i}`, r.handle])) },
        call,
      )
      const kindOf = (node: { __typename?: string }): CommerceKind | null =>
        node.__typename === 'Product'
          ? 'product'
          : node.__typename === 'Collection'
            ? 'collection'
            : null
      const found = new Map<string, CommerceItem>()
      for (const node of (data.nodes as Array<(AdminProduct | AdminCollection) | null>) ?? []) {
        const kind = node ? kindOf(node) : null
        if (node && kind) found.set(`${kind}:id:${node.id}`, adminItem(node, kind))
      }
      byHandle.forEach((r, i) => {
        const node = data[`h${i}`] as AdminProduct | AdminCollection | null
        if (node) found.set(`${r.kind}:handle:${r.handle}`, adminItem(node, r.kind))
      })
      return asked.flatMap((r) => {
        const item =
          (r.id ? found.get(`${r.kind}:id:${r.id}`) : undefined) ??
          (r.handle ? found.get(`${r.kind}:handle:${r.handle}`) : undefined)
        return item ? [item] : []
      })
    },

    products: storefrontProducts,

    async collection(ref, { first, after, sort, filters }, call) {
      if (!ref.id && !ref.handle) return null
      type Answer = {
        collection:
          | (ShopifyCollection & {
              products: Connection<ShopifyProduct> & { filters?: ShopifyFilter[] }
            })
          | null
      }
      const read = (extra: object) =>
        storefront<Answer>(
          'collection',
          collectionQuery(fields),
          {
            ...(ref.id ? { id: ref.id } : { handle: ref.handle }),
            ...sortVariables(sort ? COLLECTION_SORTS[sort] : undefined),
            ...extra,
          },
          call,
        )
      const key = listingKey(`collection:${ref.id ?? ref.handle}`, call)
      const inputs = await chosenInputs(filters, key, async () => {
        const plain = await read({ first: 1 })
        return plain.collection?.products.filters
      })
      const data = await read({
        first,
        ...(after ? { after } : {}),
        ...(inputs.length ? { filters: inputs } : {}),
      })
      if (!data.collection) return null
      const offered = data.collection.products.filters
      if (inputs.length === 0 && offered) listingFilters.keep(key, offered)
      const answered = filtersOf(offered)
      return {
        collection: collectionOf(data.collection),
        products: {
          ...pageOf(data.collection.products, productOf),
          ...(answered ? { filters: answered } : {}),
        },
      }
    },

    async find(query: ProductQuery, call) {
      const paging = { first: query.first, ...(query.after ? { after: query.after } : {}) }
      if (query.collection) {
        type Answer = {
          collection: {
            products: Connection<ShopifyProduct> & { filters?: ShopifyFilter[] }
          } | null
        }
        const tags = (query.tags ?? []).map((tag) => ({ tag }))
        const read = (extra: object, filters: object[]) =>
          storefront<Answer>(
            'find',
            findInCollectionQuery(fields),
            {
              handle: query.collection,
              ...(filters.length ? { filters } : {}),
              ...sortVariables(query.sort ? COLLECTION_SORTS[query.sort] : undefined),
              ...extra,
            },
            call,
          )
        const key = listingKey(`collection:${query.collection}`, call)
        const inputs = await chosenInputs(query.filters, key, async () => {
          const plain = await read({ first: 1 }, [])
          return plain.collection?.products.filters
        })
        const data = await read(paging, [...tags, ...inputs])
        if (!data.collection) return { items: [] }
        const offered = data.collection.products.filters
        if (inputs.length === 0 && tags.length === 0 && offered) listingFilters.keep(key, offered)
        const page = pageOf(data.collection.products, productOf)
        const answered = filtersOf(offered)
        // A collection's products cannot be searched by words: the page is narrowed to them.
        const words = query.text?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
        return {
          ...(words.length === 0
            ? page
            : {
                ...page,
                items: page.items.filter((p) =>
                  words.every((w) => p.title.toLowerCase().includes(w)),
                ),
              }),
          ...(answered ? { filters: answered } : {}),
        }
      }
      const terms = [
        ...(query.text?.trim() ? [quoted(query.text)] : []),
        ...(query.tags ?? []).map((tag) => `tag:${quoted(tag)}`),
      ].join(' ')
      const sort = query.sort ?? (query.text ? 'relevance' : undefined)
      // Words are Shopify's search, which offers filters, where it can sort as asked.
      const searchSort = sort ? SEARCH_SORTS[sort] : SEARCH_SORTS.relevance
      if (query.text?.trim() && searchSort) {
        type Answer = {
          search: Connection<ShopifyProduct | Record<string, never>> & {
            productFilters?: ShopifyFilter[]
          }
        }
        const read = (extra: object) =>
          storefront<Answer>(
            'find',
            searchQuery(fields),
            { query: terms, ...sortVariables(searchSort), ...extra },
            call,
          )
        const key = listingKey(`search:${terms}`, call)
        const inputs = await chosenInputs(query.filters, key, async () => {
          const plain = await read({ first: 1 })
          return plain.search.productFilters
        })
        const data = await read({ ...paging, ...(inputs.length ? { productFilters: inputs } : {}) })
        const offered = data.search.productFilters
        if (inputs.length === 0 && offered) listingFilters.keep(key, offered)
        const answered = filtersOf(offered)
        const products = {
          ...data.search,
          nodes: data.search.nodes.filter((n): n is ShopifyProduct => 'id' in n),
        }
        return { ...pageOf(products, productOf), ...(answered ? { filters: answered } : {}) }
      }
      const data = await storefront<{ products: Connection<ShopifyProduct> }>(
        'find',
        findQuery(fields),
        {
          ...paging,
          ...(terms ? { query: terms } : {}),
          ...sortVariables(
            sort === 'relevance' && !query.text ? undefined : sort ? SORTS[sort] : undefined,
          ),
        },
        call,
      )
      return pageOf(data.products, productOf)
    },

    async handles(kind, { first, after }, call): Promise<CommercePage<CommerceHandle>> {
      const variables = { first, ...(after ? { after } : {}) }
      if (kind === 'product') {
        const data = await transport.storefront<{ products: Connection<CommerceHandle> }>(
          'handles',
          HANDLES_QUERY,
          variables,
          graphqlCall(call),
        )
        return pageOf(data.products, (n) => ({ id: n.id, handle: n.handle }))
      }
      const data = await transport.storefront<{ collections: Connection<CommerceHandle> }>(
        'handles',
        COLLECTION_HANDLES_QUERY,
        variables,
        graphqlCall(call),
      )
      return pageOf(data.collections, (n) => ({ id: n.id, handle: n.handle }))
    },

    async createCart(lines: CartLineInput[], call) {
      const data = await storefront<{
        cartCreate: { cart: ShopifyCart | null; userErrors: Array<{ message: string }> }
      }>('createCart', CART_CREATE, { input: { lines: lines.map(lineInput) } }, call)
      const made = mutated(data.cartCreate)
      if (!made)
        throw new CommerceError(
          PLATFORM,
          'createCart',
          `failed: ${data.cartCreate.userErrors.map((e) => e.message).join('; ') || 'no cart'}`,
        )
      return made
    },

    async cart(id, call) {
      if (!isCart(id)) return null
      const data = await storefront<{ cart: ShopifyCart | null }>('cart', CART_QUERY, { id }, call)
      return data.cart ? cartOf(data.cart) : null
    },

    async addLines(id, lines, call) {
      if (!isCart(id)) return null
      const data = await storefront<{ cartLinesAdd: { cart: ShopifyCart | null } }>(
        'addLines',
        CART_LINES_ADD,
        { cartId: id, lines: lines.map(lineInput) },
        call,
      )
      return mutated(data.cartLinesAdd)
    },

    async updateLines(id, lines: CartLineUpdate[], call) {
      if (!isCart(id)) return null
      const data = await storefront<{ cartLinesUpdate: { cart: ShopifyCart | null } }>(
        'updateLines',
        CART_LINES_UPDATE,
        { cartId: id, lines: lines.map((l) => ({ id: l.id, quantity: l.quantity })) },
        call,
      )
      return mutated(data.cartLinesUpdate)
    },

    async removeLines(id, lineIds, call) {
      if (!isCart(id)) return null
      const data = await storefront<{ cartLinesRemove: { cart: ShopifyCart | null } }>(
        'removeLines',
        CART_LINES_REMOVE,
        { cartId: id, lineIds },
        call,
      )
      return mutated(data.cartLinesRemove)
    },

    async applyDiscountCodes(id, codes, call) {
      if (!isCart(id)) return null
      const data = await storefront<{ cartDiscountCodesUpdate: { cart: ShopifyCart | null } }>(
        'applyDiscountCodes',
        CART_DISCOUNT_CODES,
        { cartId: id, discountCodes: codes },
        call,
      )
      return mutated(data.cartDiscountCodesUpdate)
    },

    async verifyWebhook(request: CommerceWebhookRequest, call): Promise<CommerceWebhook | null> {
      const given = request.headers.get('x-shopify-hmac-sha256') ?? ''
      const expected = createHmac('sha256', webhookSecret as string)
        .update(request.body, 'utf8')
        .digest()
      const sent = Buffer.from(given, 'base64')
      if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return null
      const topic = request.headers.get('x-shopify-topic') ?? ''
      const deliveryId = request.headers.get('x-shopify-webhook-id') ?? undefined
      let payload: Record<string, unknown>
      try {
        payload = JSON.parse(request.body) as Record<string, unknown>
      } catch {
        return null
      }
      return {
        topic,
        items: await changed(topic, payload, call),
        ...(deliveryId ? { deliveryId } : {}),
      }
    },

    async subscribeWebhooks(address, call) {
      const enums = SHOPIFY_TOPICS.map((t) => t.replace('/', '_').toUpperCase())
      const data = await admin<
        Record<
          string,
          { webhookSubscription: { id: string } | null; userErrors: Array<{ message: string }> }
        >
      >('subscribeWebhooks', webhookSubscribe(enums), { uri: address }, call)
      return SHOPIFY_TOPICS.filter((_, i) => {
        const answer = data[`t${i}`]
        return (
          answer?.webhookSubscription != null ||
          answer?.userErrors.some((e) => /already|taken/i.test(e.message)) === true
        )
      })
    },

    /** About 50 SKUs a call, so a catalogue of thousands is a few dozen calls. */
    async bySkus(skus, call) {
      const found = new Map<string, CommerceItem[]>(skus.map((sku) => [sku, []]))
      for (let i = 0; i < skus.length; i += SKU_BATCH) {
        const batch = skus.slice(i, i + SKU_BATCH)
        const data = await admin<{
          productVariants: { nodes: Array<{ sku: string | null; product: AdminProduct }> }
        }>(
          'bySkus',
          adminVariantsBySku(publication),
          { first: 250, query: batch.map((sku) => `sku:${quoted(sku)}`).join(' OR ') },
          call,
        )
        for (const node of data.productVariants.nodes) {
          const held = node.sku ? found.get(node.sku) : undefined
          if (held && !held.some((item) => item.id === node.product.id))
            held.push(adminItem(node.product, 'product'))
        }
      }
      return found
    },

    /** Story 578: the catalogue written with the write token, never the site's. */
    async stock(catalogue, stockOptions, call) {
      const report = await stockShopify(
        { transport, publication },
        catalogue,
        stockOptions,
        call.signal,
      )
      return { ...report, shop: storeDomain(options.store) }
    },

    /** Those the Admin API lists: webhooks declared in an app's own configuration are not among them. */
    async webhooks(call): Promise<CommerceWebhooks> {
      const subscribed: CommerceWebhooks['subscribed'] = []
      let after: string | undefined
      for (let pages = 0; pages < 20; pages++) {
        const data = await admin<{
          webhookSubscriptions: Connection<{ topic: string; uri: string }>
        }>('webhooks', ADMIN_WEBHOOKS, { first: 100, ...(after ? { after } : {}) }, call)
        for (const node of data.webhookSubscriptions.nodes)
          subscribed.push({ topic: topicOf(node.topic), address: node.uri })
        const info = data.webhookSubscriptions.pageInfo
        if (!info.hasNextPage || !info.endCursor) break
        after = info.endCursor
      }
      return { needed: [...SHOPIFY_TOPICS], subscribed }
    },

    async about(call): Promise<CommerceAbout> {
      await transport.storefront('about', SHOP_QUERY, {}, { signal: call.signal })
      const until = supportedUntil(apiVersion)
      return {
        version: apiVersion,
        ...(transport.served && transport.served !== apiVersion
          ? { served: transport.served }
          : {}),
        ...(until ? { supportedUntil: until } : {}),
      }
    },
  }

  if (lacking.length === 0) return connector
  const refused = (call: string) => async () => {
    throw new CommerceError(PLATFORM, call, `is not set up: ${lacking.join(', ')} not given`)
  }
  const idle: Record<string, unknown> = { ...connector }
  for (const [name, value] of Object.entries(connector))
    if (typeof value === 'function') idle[name] = refused(name)
  if (connector.customerSignIn)
    idle.customerSignIn = {
      provider: connector.customerSignIn.provider,
      customer: refused('customer'),
      identifyCart: refused('identifyCart'),
    }
  idle.missing = () => 'Commerce needs an access token'
  return idle as unknown as CommerceConnector

  /** What a notice says changed; a stock change is mapped to its product, or every product. */
  async function changed(
    topic: string,
    payload: Record<string, unknown>,
    call: Pick<CommerceCall, 'signal'>,
  ): Promise<CommerceRef[]> {
    const gid = (kind: 'Product' | 'Collection') =>
      typeof payload.admin_graphql_api_id === 'string'
        ? payload.admin_graphql_api_id
        : payload.id !== undefined
          ? `gid://shopify/${kind}/${String(payload.id)}`
          : undefined
    const handle = typeof payload.handle === 'string' && payload.handle ? payload.handle : undefined
    const ref = (kind: CommerceKind, id: string | undefined): CommerceRef[] =>
      id || handle ? [{ kind, ...(id ? { id } : {}), ...(handle ? { handle } : {}) }] : []
    if (topic.startsWith('products/')) return ref('product', gid('Product'))
    if (topic.startsWith('collections/')) return ref('collection', gid('Collection'))
    if (topic === 'inventory_levels/update') {
      const item = payload.inventory_item_id
      if (item === undefined) return [{ kind: 'product' }]
      try {
        const data = await admin<{
          inventoryItem: { variant: { product: { id: string; handle: string } } | null } | null
        }>(
          'verifyWebhook',
          ADMIN_INVENTORY_ITEM,
          { id: `gid://shopify/InventoryItem/${String(item)}` },
          call,
        )
        const product = data.inventoryItem?.variant?.product
        return product
          ? [{ kind: 'product', id: product.id, handle: product.handle }]
          : [{ kind: 'product' }]
      } catch {
        return [{ kind: 'product' }]
      }
    }
    return []
  }
}

/** `INVENTORY_LEVELS_UPDATE` as a notice names it: `inventory_levels/update`. */
export const topicOf = (name: string): string => name.toLowerCase().replace(/_([a-z]+)$/, '/$1')

const lineInput = (line: CartLineInput) => ({
  merchandiseId: line.variantId,
  quantity: line.quantity,
})

/** The visitor's address goes only with a call made for one visitor (story 572's cart, 571, 573). */
const graphqlCall = (call: CommerceCall): GraphqlCall => ({
  signal: call.signal,
  ...(call.context.buyerIp ? { buyerIp: call.context.buyerIp } : {}),
})

/** A customer as the Customer Account API answers them, as Crombolo's (story 573). */
function customerOf(c: ShopifyCustomer): Customer {
  const named = (first: string | null, last: string | null) =>
    [first, last].filter(Boolean).join(' ')
  const email = c.emailAddress?.emailAddress ?? ''
  return {
    name: named(c.firstName, c.lastName) || email,
    email,
    orders: pageOf(c.orders, (o) => ({
      id: o.id,
      number: o.name,
      date: o.processedAt,
      total: moneyOf(o.totalPrice),
      status: statusOf(o.financialStatus),
      lines: o.lineItems.nodes.map((l) => ({
        title: l.title,
        quantity: l.quantity,
        ...(l.totalPrice ? { total: moneyOf(l.totalPrice) } : {}),
      })),
      ...(o.statusPageUrl ? { url: o.statusPageUrl } : {}),
    })),
    addresses: c.addresses.nodes.map((a) => ({
      id: a.id,
      ...(named(a.firstName, a.lastName) ? { name: named(a.firstName, a.lastName) } : {}),
      lines: [a.address1, a.address2].filter((l): l is string => Boolean(l)),
      ...(a.city ? { city: a.city } : {}),
      ...(a.province ? { region: a.province } : {}),
      ...(a.zip ? { postcode: a.zip } : {}),
      ...(a.country ? { country: a.country } : {}),
      isDefault: a.id === c.defaultAddress?.id,
    })),
  }
}
