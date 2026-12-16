/**
 * A Shopify store answering in the shapes Shopify documents for the pinned API
 * version (story 569): the source of the recordings until `bun run shopify:record`
 * has been run against a development store. It reads only what the connector's
 * operations ask: each by its name, its variables and its aliases.
 */

const VERSION_HEADER = 'x-shopify-api-version'

interface FakeVariant {
  id: string
  sku: string
  title: string
  options: Record<string, string>
  price: string
  available: boolean
  inventoryItem: string
  compareAt?: string | null
  /** Story 578: the stock a written variant keeps, where it is tracked. */
  quantity?: number
}

interface FakeProduct {
  id: string
  handle: string
  title: string
  status: 'ACTIVE' | 'DRAFT'
  tags: string[]
  createdAt: string
  variants: FakeVariant[]
  metafields: Record<string, { value: string; type: string }>
  /** Story 578: a written product's own; the made-up ones say their title. */
  descriptionHtml?: string
  option?: string
  images?: string[]
}

interface FakeCollection {
  id: string
  handle: string
  title: string
  products: string[]
}

const variant = (
  n: number,
  product: string,
  size: string,
  price: string,
  available = true,
): FakeVariant => ({
  id: `gid://shopify/ProductVariant/${n}`,
  sku: `${product.toUpperCase()}-${size}`,
  title: size,
  options: { Size: size },
  price,
  available,
  inventoryItem: `gid://shopify/InventoryItem/${n}`,
})

export const DOCUMENTED_CATALOGUE = {
  product: 'linen-shirt',
  collection: 'summer',
  word: 'shirt',
  variant: 'gid://shopify/ProductVariant/101',
  discountCode: 'WELCOME10',
}

/** Story 573: the documented store's customer accounts: its id, and one customer's token. */
export const DOCUMENTED_CUSTOMERS = {
  shopId: '1000000',
  token: 'documented-customer-token',
}

function catalogue(): { products: FakeProduct[]; collections: FakeCollection[] } {
  return {
    products: [
      {
        id: 'gid://shopify/Product/1',
        handle: 'linen-shirt',
        title: 'Linen shirt',
        status: 'ACTIVE',
        tags: ['summer', 'linen'],
        createdAt: '2026-01-10T00:00:00Z',
        variants: [variant(101, 'LS', 'S', '89.00'), variant(102, 'LS', 'M', '95.00', false)],
        metafields: { 'custom.material': { value: 'Linen', type: 'single_line_text_field' } },
      },
      {
        id: 'gid://shopify/Product/2',
        handle: 'oxford-shirt',
        title: 'Oxford shirt',
        status: 'ACTIVE',
        tags: ['cotton'],
        createdAt: '2026-02-10T00:00:00Z',
        variants: [variant(201, 'OS', 'M', '120.00')],
        metafields: {},
      },
      {
        id: 'gid://shopify/Product/3',
        handle: 'canvas-tote',
        title: 'Canvas tote',
        status: 'ACTIVE',
        tags: ['summer'],
        createdAt: '2026-03-10T00:00:00Z',
        variants: [variant(301, 'CT', 'One size', '45.00')],
        metafields: {},
      },
      {
        id: 'gid://shopify/Product/4',
        handle: 'wool-shirt',
        title: 'Wool shirt',
        status: 'DRAFT',
        tags: [],
        createdAt: '2026-04-10T00:00:00Z',
        variants: [variant(401, 'WS', 'L', '150.00')],
        metafields: {},
      },
    ],
    collections: [
      {
        id: 'gid://shopify/Collection/10',
        handle: 'summer',
        title: 'Summer shirts and more',
        products: ['linen-shirt', 'canvas-tote'],
      },
      {
        id: 'gid://shopify/Collection/11',
        handle: 'shirts',
        title: 'Every shirt',
        products: ['linen-shirt', 'oxford-shirt'],
      },
    ],
  }
}

const money = (amount: string) => ({ amount, currencyCode: 'AUD' })
const imageOf = (handle: string) => ({
  url: `https://cdn.shopify.com/s/files/1/0000/0001/files/${handle}.jpg`,
  altText: null,
  width: 1200,
  height: 1500,
})
const cursor = (i: number) => Buffer.from(`cursor:${i}`).toString('base64')
const indexOf = (after: unknown) =>
  typeof after === 'string' ? Number(Buffer.from(after, 'base64').toString().split(':')[1]) + 1 : 0

function paged<T>(all: T[], first: number, after: unknown) {
  const start = indexOf(after)
  const nodes = all.slice(start, start + first)
  const last = start + nodes.length - 1
  return {
    nodes,
    pageInfo: {
      hasNextPage: start + nodes.length < all.length,
      endCursor: nodes.length ? cursor(last) : null,
    },
  }
}

const words = (query: unknown) =>
  typeof query === 'string'
    ? [...query.matchAll(/(tag:)?"([^"]*)"|(\S+)/g)].map((m) => ({
        tag: Boolean(m[1]),
        text: (m[2] ?? m[3] ?? '').toLowerCase(),
      }))
    : []

/** A fresh store, with its own carts; `fetch` answers both APIs. */
export function documentedStore(apiVersion: string) {
  const { products, collections } = catalogue()
  const carts = new Map<
    string,
    { lines: Array<{ id: string; variant: string; quantity: number }>; codes: string[] }
  >()
  let made = 0
  const subscriptions: Array<{ topic: string; uri: string }> = []
  let lineIds = 0
  const live = () => products.filter((p) => p.status === 'ACTIVE')
  /** Story 578: what the stock operations were sent, and with which token. */
  const writes: Array<{ operation: string; token: string | null }> = []
  let written = 0
  const nextId = () => 9000 + ++written
  const collectionDescriptions = new Map<string, string>()
  const uploads: string[] = []
  const byHandle = (h: string) => products.find((p) => p.handle === h)
  const variantOf = (id: string) => {
    for (const p of products) for (const v of p.variants) if (v.id === id) return { p, v }
    return undefined
  }

  const storefrontProduct = (
    p: FakeProduct,
    metafieldIds: Array<{ namespace: string; key: string }>,
  ) => {
    const prices = p.variants.map((v) => Number(v.price))
    const min = p.variants[prices.indexOf(Math.min(...prices))]?.price ?? '0.00'
    const max = p.variants[prices.indexOf(Math.max(...prices))]?.price ?? '0.00'
    return {
      id: p.id,
      handle: p.handle,
      title: p.title,
      description: (p.descriptionHtml ?? `<p>${p.title}, made to last.</p>`)
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&'),
      descriptionHtml: p.descriptionHtml ?? `<p>${p.title}, made to last.</p>`,
      tags: p.tags,
      createdAt: p.createdAt,
      availableForSale: p.variants.some((v) => v.available),
      images: {
        nodes: p.images
          ? p.images.map((url) => ({ ...imageOf(p.handle), url }))
          : [imageOf(p.handle)],
      },
      options: [
        { name: p.option ?? 'Size', optionValues: p.variants.map((v) => ({ name: v.title })) },
      ],
      priceRange: { minVariantPrice: money(min), maxVariantPrice: money(max) },
      variants: {
        nodes: p.variants.map((v) => ({
          id: v.id,
          sku: v.sku,
          title: v.title,
          availableForSale: v.available,
          selectedOptions: Object.entries(v.options).map(([name, value]) => ({ name, value })),
          price: money(v.price),
          compareAtPrice: v.compareAt ? money(v.compareAt) : null,
          image: null,
        })),
      },
      metafields: metafieldIds.map(({ namespace, key }) => {
        const field = p.metafields[`${namespace}.${key}`]
        return field ? { namespace, key, ...field } : null
      }),
    }
  }
  const adminProduct = (p: FakeProduct, typename = false) => ({
    ...(typename ? { __typename: 'Product' } : {}),
    id: p.id,
    handle: p.handle,
    title: p.title,
    status: p.status,
    published: p.status === 'ACTIVE',
    featuredMedia: { preview: { image: imageOf(p.handle) } },
    priceRangeV2: { minVariantPrice: money(p.variants[0]?.price ?? '0.00') },
  })
  const storefrontCollection = (c: FakeCollection) => ({
    id: c.id,
    handle: c.handle,
    title: c.title,
    description: `${c.title}.`,
    image: null,
  })
  const adminCollection = (c: FakeCollection, typename = false) => ({
    ...(typename ? { __typename: 'Collection' } : {}),
    id: c.id,
    handle: c.handle,
    title: c.title,
    published: true,
    image: null,
  })

  const cartAnswer = (id: string) => {
    const cart = carts.get(id)
    if (!cart) return null
    const lines = cart.lines.map((line) => {
      const found = variantOf(line.variant)
      const price = found?.v.price ?? '0.00'
      return {
        id: line.id,
        quantity: line.quantity,
        cost: { totalAmount: money((Number(price) * line.quantity).toFixed(2)) },
        merchandise: {
          id: line.variant,
          title: found?.v.title ?? '',
          availableForSale: found?.v.available ?? false,
          selectedOptions: Object.entries(found?.v.options ?? {}).map(([name, value]) => ({
            name,
            value,
          })),
          price: money(price),
          image: null,
          product: {
            id: found?.p.id ?? '',
            handle: found?.p.handle ?? '',
            title: found?.p.title ?? '',
          },
        },
      }
    })
    const subtotal = lines.reduce((sum, l) => sum + Number(l.cost.totalAmount.amount), 0)
    const codes = cart.codes.map((code) => ({
      code,
      applicable: code === DOCUMENTED_CATALOGUE.discountCode,
    }))
    const off = codes.some((c) => c.applicable) ? 0.9 : 1
    return {
      id,
      checkoutUrl: `https://checkout.example-shop.com/cart/c/${encodeURIComponent(id)}`,
      totalQuantity: cart.lines.reduce((sum, l) => sum + l.quantity, 0),
      cost: {
        subtotalAmount: money(subtotal.toFixed(2)),
        totalAmount: money((subtotal * off).toFixed(2)),
      },
      discountCodes: codes,
      lines: { nodes: lines },
    }
  }
  const mutation = (id: string) => ({
    cart: cartAnswer(id),
    userErrors: cartAnswer(id)
      ? []
      : [{ field: ['cartId'], message: 'The specified cart does not exist.', code: 'INVALID' }],
  })
  const addTo = (id: string, lines: Array<{ merchandiseId: string; quantity: number }>) => {
    const cart = carts.get(id)
    if (!cart) return
    for (const line of lines) {
      const held = cart.lines.find((l) => l.variant === line.merchandiseId)
      if (held) held.quantity += line.quantity
      else
        cart.lines.push({
          id: `gid://shopify/CartLine/${++lineIds}`,
          variant: line.merchandiseId,
          quantity: line.quantity,
        })
    }
  }

  const sortProducts = (list: FakeProduct[], key: unknown, reverse: unknown) => {
    const sorted = [...list]
    if (key === 'TITLE') sorted.sort((a, b) => a.title.localeCompare(b.title))
    if (key === 'PRICE')
      sorted.sort((a, b) => Number(a.variants[0]?.price) - Number(b.variants[0]?.price))
    if (key === 'CREATED_AT' || key === 'CREATED')
      sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    return reverse === true ? sorted.reverse() : sorted
  }
  const matching = (list: FakeProduct[], query: unknown) =>
    list.filter((p) =>
      words(query).every((w) =>
        w.tag
          ? p.tags.map((t) => t.toLowerCase()).includes(w.text)
          : w.text.startsWith('collection_id:')
            ? true
            : w.text.split(/\s+/).every((part) => p.title.toLowerCase().includes(part)),
      ),
    )
  // Story 571: availability, each option, tags and price, as Shopify's filters answer them.
  const inStock = (p: FakeProduct) => p.variants.some((v) => v.available)
  const lowest = (p: FakeProduct) => Math.min(...p.variants.map((v) => Number(v.price)))
  const filtersFor = (list: FakeProduct[]) => {
    const counted = (
      id: string,
      label: string,
      entries: Array<{ label: string; input: object; holds: (p: FakeProduct) => boolean }>,
    ) => ({
      id,
      label,
      type: 'LIST',
      values: entries
        .map((e, i) => ({
          id: `${id}.${i}`,
          label: e.label,
          count: list.filter(e.holds).length,
          input: JSON.stringify(e.input),
        }))
        .filter((v) => v.count > 0),
    })
    const sizes = [...new Set(list.flatMap((p) => p.variants.map((v) => v.options.Size ?? '')))]
    const tags = [...new Set(list.flatMap((p) => p.tags))].sort()
    const prices = list.map(lowest)
    return [
      counted('filter.v.availability', 'Availability', [
        { label: 'In stock', input: { available: true }, holds: inStock },
        { label: 'Out of stock', input: { available: false }, holds: (p) => !inStock(p) },
      ]),
      counted(
        'filter.v.option.size',
        'Size',
        sizes.map((size) => ({
          label: size,
          input: { variantOption: { name: 'Size', value: size } },
          holds: (p: FakeProduct) => p.variants.some((v) => v.options.Size === size),
        })),
      ),
      counted(
        'filter.p.tag',
        'Tag',
        tags.map((tag) => ({
          label: tag,
          input: { tag },
          holds: (p: FakeProduct) => p.tags.includes(tag),
        })),
      ),
      {
        id: 'filter.v.price',
        label: 'Price',
        type: 'PRICE_RANGE',
        values: [
          {
            id: 'filter.v.price',
            label: 'Price',
            count: 0,
            input: JSON.stringify({
              price: { min: Math.min(...prices), max: Math.max(...prices) },
            }),
          },
        ],
      },
    ]
  }
  /** Each kind of filter must hold; values of one kind are any of them. */
  const filtered = (list: FakeProduct[], filters: unknown) => {
    const groups = new Map<string, Array<(p: FakeProduct) => boolean>>()
    const add = (group: string, holds: (p: FakeProduct) => boolean) =>
      groups.set(group, [...(groups.get(group) ?? []), holds])
    type Input = {
      tag?: string
      available?: boolean
      variantOption?: { name: string; value: string }
      price?: { min?: number; max?: number }
    }
    for (const f of (filters as Input[] | undefined) ?? []) {
      if (typeof f.tag === 'string') {
        const tag = f.tag.toLowerCase()
        add(`tag:${tag}`, (p) => p.tags.includes(tag))
      } else if (typeof f.available === 'boolean')
        add('available', (p) => inStock(p) === f.available)
      else if (f.variantOption) {
        const { name, value } = f.variantOption
        add(`option:${name}`, (p) => p.variants.some((v) => v.options[name] === value))
      } else if (f.price) {
        const { min = -Infinity, max = Infinity } = f.price
        add('price', (p) => lowest(p) >= min && lowest(p) <= max)
      }
    }
    return list.filter((p) => [...groups.values()].every((any) => any.some((holds) => holds(p))))
  }
  const inCollectionQuery = (query: unknown) => {
    const id = words(query)
      .find((w) => w.text.startsWith('collection_id:'))
      ?.text.split(':')[1]
    return id ? collections.find((c) => c.id.endsWith(`/${id}`)) : undefined
  }
  const metafieldIdsIn = (query: string) =>
    [...query.matchAll(/\{namespace:"([^"]+)",key:"([^"]+)"\}/g)].map((m) => ({
      namespace: m[1] ?? '',
      key: m[2] ?? '',
    }))

  function answer(
    operation: string,
    query: string,
    v: Record<string, unknown>,
    admin: boolean,
  ): unknown {
    const fields = metafieldIdsIn(query)
    const sf = (p: FakeProduct) => storefrontProduct(p, fields)
    switch (operation) {
      case 'CromboloShop':
        return { shop: { name: 'Example shop' } }
      case 'CromboloProducts': {
        const handles = Object.keys(v).filter((k) => /^h\d+$/.test(k))
        return {
          nodes: (v.ids as string[]).map((id) => {
            const p = live().find((x) => x.id === id)
            return p ? sf(p) : null
          }),
          ...Object.fromEntries(
            handles.map((k) => {
              const p = live().find((x) => x.handle === v[k])
              return [k, p ? sf(p) : null]
            }),
          ),
        }
      }
      case 'CromboloCollection': {
        const c = collections.find((x) => x.id === v.id || x.handle === v.handle)
        if (!c) return { collection: null }
        const all = c.products.map(byHandle).filter((p): p is FakeProduct => p?.status === 'ACTIVE')
        const list = sortProducts(filtered(all, v.filters), v.sortKey, v.reverse)
        return {
          collection: {
            ...storefrontCollection(c),
            products: {
              ...paged(list.map(sf), Number(v.first), v.after),
              filters: filtersFor(all),
            },
          },
        }
      }
      case 'CromboloSearch': {
        const all = matching(live(), v.query)
        const list = sortProducts(filtered(all, v.productFilters), v.sortKey, v.reverse)
        return {
          search: {
            ...paged(list.map(sf), Number(v.first), v.after),
            productFilters: filtersFor(all),
          },
        }
      }
      case 'CromboloFind': {
        const list = sortProducts(matching(live(), v.query), v.sortKey, v.reverse)
        return { products: paged(list.map(sf), Number(v.first), v.after) }
      }
      case 'CromboloFindInCollection': {
        const c = collections.find((x) => x.handle === v.handle)
        if (!c) return { collection: null }
        const all = c.products.map(byHandle).filter((p): p is FakeProduct => p?.status === 'ACTIVE')
        return {
          collection: {
            products: {
              ...paged(
                sortProducts(filtered(all, v.filters), v.sortKey, v.reverse).map(sf),
                Number(v.first),
                v.after,
              ),
              filters: filtersFor(all),
            },
          },
        }
      }
      case 'CromboloHandles':
        return {
          products: paged(
            live().map((p) => ({ id: p.id, handle: p.handle })),
            Number(v.first),
            v.after,
          ),
        }
      case 'CromboloCollectionHandles':
        return {
          collections: paged(
            collections.map((c) => ({ id: c.id, handle: c.handle })),
            Number(v.first),
            v.after,
          ),
        }
      case 'CromboloCart':
        // As Shopify answered on 2026-12-16 to an id of another shape.
        if (!String(v.id).startsWith('gid://shopify/'))
          throw new Error('Variable $id of type ID! was provided invalid value')
        return { cart: cartAnswer(String(v.id)) }
      case 'CromboloCartCreate': {
        const id = `gid://shopify/Cart/c${++made}?key=documented`
        carts.set(id, { lines: [], codes: [] })
        addTo(id, (v.input as { lines: Array<{ merchandiseId: string; quantity: number }> }).lines)
        return { cartCreate: mutation(id) }
      }
      case 'CromboloCartLinesAdd':
        addTo(String(v.cartId), v.lines as Array<{ merchandiseId: string; quantity: number }>)
        return { cartLinesAdd: mutation(String(v.cartId)) }
      case 'CromboloCartLinesUpdate': {
        const cart = carts.get(String(v.cartId))
        for (const line of (v.lines as Array<{ id: string; quantity: number }>) ?? []) {
          const held = cart?.lines.find((l) => l.id === line.id)
          if (held) held.quantity = line.quantity
        }
        if (cart) cart.lines = cart.lines.filter((l) => l.quantity > 0)
        return { cartLinesUpdate: mutation(String(v.cartId)) }
      }
      case 'CromboloCartLinesRemove': {
        const cart = carts.get(String(v.cartId))
        if (cart) cart.lines = cart.lines.filter((l) => !(v.lineIds as string[]).includes(l.id))
        return { cartLinesRemove: mutation(String(v.cartId)) }
      }
      case 'CromboloCartBuyerIdentity': {
        const id = String(v.cartId)
        if (!carts.has(id))
          return {
            cartBuyerIdentityUpdate: {
              cart: null,
              userErrors: [
                {
                  field: ['cartId'],
                  message: 'The specified cart does not exist.',
                  code: 'INVALID',
                },
              ],
            },
          }
        return { cartBuyerIdentityUpdate: mutation(id) }
      }
      case 'CromboloCustomer':
        return {
          customer: {
            firstName: 'Ada',
            lastName: 'Lovelace',
            emailAddress: { emailAddress: 'ada@example.com' },
            defaultAddress: { id: 'gid://shopify/CustomerAddress/1' },
            addresses: {
              nodes: [
                {
                  id: 'gid://shopify/CustomerAddress/1',
                  firstName: 'Ada',
                  lastName: 'Lovelace',
                  address1: '12 Analytical Lane',
                  address2: null,
                  city: 'London',
                  province: null,
                  zip: 'W1',
                  country: 'United Kingdom',
                },
              ],
            },
            orders: {
              nodes: [
                {
                  id: 'gid://shopify/Order/1001',
                  name: '#1001',
                  processedAt: '2026-11-02T10:00:00Z',
                  financialStatus: 'PAID',
                  statusPageUrl: 'https://example-shop.com/account/orders/1001',
                  totalPrice: money('89.00'),
                  lineItems: {
                    nodes: [{ title: 'Linen shirt', quantity: 1, totalPrice: money('89.00') }],
                  },
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        }
      case 'CromboloCartDiscountCodes': {
        const cart = carts.get(String(v.cartId))
        if (cart) cart.codes = v.discountCodes as string[]
        return { cartDiscountCodesUpdate: mutation(String(v.cartId)) }
      }
      case 'CromboloSearchProducts': {
        const within = inCollectionQuery(v.query)
        const list = matching(products, v.query).filter(
          (p) => !within || within.products.includes(p.handle),
        )
        return {
          products: paged(
            sortProducts(list, 'TITLE', false).map((p) => adminProduct(p)),
            Number(v.first),
            v.after,
          ),
        }
      }
      case 'CromboloSearchCollections': {
        const text = words(v.query)
          .map((w) => w.text)
          .join(' ')
        const list = collections.filter((c) =>
          text.split(/\s+/).every((part) => c.title.toLowerCase().includes(part)),
        )
        return {
          collections: paged(
            list.map((c) => adminCollection(c)),
            Number(v.first),
            v.after,
          ),
        }
      }
      case 'CromboloCollectionId': {
        const c = collections.find((x) => x.handle === v.handle)
        return { collectionByIdentifier: c ? { id: c.id } : null }
      }
      case 'CromboloItems': {
        const aliases = [...query.matchAll(/(h\d+): (product|collection)ByIdentifier/g)]
        return {
          nodes: (v.ids as string[]).map((id) => {
            const p = products.find((x) => x.id === id)
            if (p) return adminProduct(p, true)
            const c = collections.find((x) => x.id === id)
            return c ? adminCollection(c, true) : null
          }),
          ...Object.fromEntries(
            aliases.map((m) => {
              const alias = m[1] ?? ''
              if (m[2] === 'product') {
                const p = byHandle(String(v[alias]))
                return [alias, p ? adminProduct(p, true) : null]
              }
              const c = collections.find((x) => x.handle === v[alias])
              return [alias, c ? adminCollection(c, true) : null]
            }),
          ),
        }
      }
      case 'CromboloInventoryItem': {
        const found = products
          .flatMap((p) => p.variants.map((x) => ({ p, x })))
          .find(({ x }) => x.inventoryItem === v.id)
        return {
          inventoryItem: found
            ? { variant: { product: { id: found.p.id, handle: found.p.handle } } }
            : null,
        }
      }
      case 'CromboloVariantsBySku': {
        const wanted = [...String(v.query).matchAll(/sku:"([^"]*)"/g)].map((m) => m[1])
        return {
          productVariants: {
            nodes: products.flatMap((p) =>
              p.variants
                .filter((x) => wanted.includes(x.sku))
                .map((x) => ({ sku: x.sku, product: adminProduct(p) })),
            ),
          },
        }
      }
      case 'CromboloStockScopes':
        return {
          currentAppInstallation: {
            accessScopes: [
              'read_products',
              'write_products',
              'write_inventory',
              'write_publications',
            ].map((handle) => ({ handle })),
          },
        }
      case 'CromboloStockSetup':
        return {
          locations: { nodes: [{ id: 'gid://shopify/Location/1' }] },
          publications: {
            nodes: [
              { id: 'gid://shopify/Publication/1', name: 'Online Store' },
              { id: 'gid://shopify/Publication/2', name: 'Headless' },
            ],
          },
        }
      case 'CromboloStockCollection': {
        const c = collections.find((x) => x.handle === v.handle)
        return {
          collectionByIdentifier: c
            ? {
                id: c.id,
                handle: c.handle,
                title: c.title,
                descriptionHtml: collectionDescriptions.get(c.id) ?? '',
              }
            : null,
        }
      }
      case 'CromboloStockCollectionCreate':
      case 'CromboloStockCollectionUpdate': {
        const input = v.input as {
          id?: string
          handle?: string
          title: string
          descriptionHtml: string
        }
        let c = collections.find((x) => x.id === input.id)
        if (!c) {
          c = {
            id: `gid://shopify/Collection/${nextId()}`,
            handle: String(input.handle),
            title: input.title,
            products: [],
          }
          collections.push(c)
        }
        c.title = input.title
        collectionDescriptions.set(c.id, input.descriptionHtml)
        const key =
          operation === 'CromboloStockCollectionCreate' ? 'collectionCreate' : 'collectionUpdate'
        return { [key]: { collection: { id: c.id }, userErrors: [] } }
      }
      case 'CromboloStockCollectionAdd': {
        const c = collections.find((x) => x.id === v.id)
        for (const id of v.productIds as string[]) {
          const p = products.find((x) => x.id === id)
          if (c && p && !c.products.includes(p.handle)) c.products.push(p.handle)
        }
        return { collectionAddProducts: { userErrors: [] } }
      }
      case 'CromboloStockProduct': {
        const p = byHandle(String(v.handle))
        return {
          productByIdentifier: p
            ? {
                id: p.id,
                handle: p.handle,
                title: p.title,
                descriptionHtml: p.descriptionHtml ?? `<p>${p.title}, made to last.</p>`,
                tags: p.tags,
                status: p.status,
                options: [{ name: p.option ?? 'Size' }],
                collections: {
                  nodes: collections
                    .filter((c) => c.products.includes(p.handle))
                    .map((c) => ({ handle: c.handle })),
                },
                media: { nodes: (p.images ?? []).map((url) => ({ image: { url } })) },
                variants: {
                  nodes: p.variants.map((x) => ({
                    id: x.id,
                    sku: x.sku,
                    title: x.title,
                    price: x.price,
                    compareAtPrice: x.compareAt ?? null,
                    inventoryQuantity: x.quantity ?? null,
                    inventoryItem: { id: x.inventoryItem },
                  })),
                },
              }
            : null,
        }
      }
      case 'CromboloStockProductSet': {
        const input = v.input as {
          handle: string
          title: string
          descriptionHtml: string
          tags: string[]
          status: 'ACTIVE' | 'DRAFT'
          productOptions: Array<{ name: string }>
          variants: Array<{
            id?: string
            optionValues: Array<{ optionName: string; name: string }>
            price: string
            compareAtPrice: string | null
            inventoryItem: { sku: string }
            inventoryQuantities?: Array<{ quantity: number }>
          }>
          files?: Array<{ originalSource: string }>
        }
        const was = byHandle(input.handle)
        const option = input.productOptions[0]?.name ?? 'Title'
        const p: FakeProduct = {
          id: was?.id ?? `gid://shopify/Product/${nextId()}`,
          handle: input.handle,
          title: input.title,
          status: input.status,
          tags: input.tags,
          createdAt: was?.createdAt ?? '2026-12-01T00:00:00Z',
          metafields: was?.metafields ?? {},
          descriptionHtml: input.descriptionHtml,
          option,
          images: input.files
            ? input.files.map((f) =>
                f.originalSource.replace(
                  /^.*\//,
                  'https://cdn.shopify.com/s/files/1/0000/0001/files/',
                ),
              )
            : was?.images,
          variants: input.variants.map((x) => {
            const kept = was?.variants.find((y) => y.id === x.id)
            const n = nextId()
            const title = x.optionValues[0]?.name ?? ''
            const quantity = x.inventoryQuantities?.[0]?.quantity ?? kept?.quantity
            return {
              id: kept?.id ?? `gid://shopify/ProductVariant/${n}`,
              sku: x.inventoryItem.sku,
              title,
              options: { [option]: title },
              price: x.price,
              compareAt: x.compareAtPrice,
              available: quantity === undefined ? (kept?.available ?? true) : quantity > 0,
              inventoryItem: kept?.inventoryItem ?? `gid://shopify/InventoryItem/${n}`,
              ...(quantity === undefined ? {} : { quantity }),
            }
          }),
        }
        if (was) products[products.indexOf(was)] = p
        else products.push(p)
        return {
          productSet: {
            product: { id: p.id },
            userErrors: [],
          },
        }
      }
      case 'CromboloStockPublish':
        return { publishablePublish: { userErrors: [] } }
      case 'CromboloStockInventory': {
        const input = v.input as {
          quantities: Array<{ inventoryItemId: string; quantity: number }>
        }
        // As Shopify answered on 2026-12-16: the input takes these fields and no others.
        for (const field of Object.keys(input))
          if (!['name', 'reason', 'referenceDocumentUri', 'quantities'].includes(field))
            throw new Error(`Field \`${field}\` is not defined by InventorySetQuantitiesInput`)
        if (!v.key || input.quantities.some((q) => !('changeFromQuantity' in q)))
          throw new Error('inventorySetQuantities needs a key and changeFromQuantity')
        for (const q of input.quantities)
          for (const p of products)
            for (const x of p.variants)
              if (x.inventoryItem === q.inventoryItemId) {
                x.quantity = q.quantity
                x.available = q.quantity > 0
              }
        return { inventorySetQuantities: { userErrors: [] } }
      }
      case 'CromboloStockUpload': {
        const [file] = v.input as Array<{ filename: string }>
        return {
          stagedUploadsCreate: {
            stagedTargets: [
              {
                url: 'https://shopify-staged-uploads.storage.googleapis.com/',
                resourceUrl: `https://shopify-staged-uploads.storage.googleapis.com/tmp/${file?.filename}`,
                parameters: [{ name: 'key', value: `tmp/${file?.filename}` }],
              },
            ],
            userErrors: [],
          },
        }
      }
      case 'CromboloStockHandles':
        return {
          products: paged(
            products.map((p) => ({ handle: p.handle, title: p.title })),
            Number(v.first),
            v.after,
          ),
        }
      case 'CromboloWebhooks':
        return { webhookSubscriptions: paged(subscriptions, Number(v.first), v.after) }
      case 'CromboloSubscribe': {
        const created = [...query.matchAll(/webhookSubscriptionCreate\(topic: (\w+)/g)].map(
          (m) => m[1] ?? '',
        )
        for (const topic of created)
          if (!subscriptions.some((s) => s.topic === topic && s.uri === v.uri))
            subscriptions.push({ topic, uri: String(v.uri) })
        const aliases = [...query.matchAll(/(t\d+): webhookSubscriptionCreate/g)].map(
          (m) => m[1] ?? '',
        )
        return Object.fromEntries(
          aliases.map((a, i) => [
            a,
            {
              webhookSubscription: { id: `gid://shopify/WebhookSubscription/${i + 1}` },
              userErrors: [],
            },
          ]),
        )
      }
    }
    void admin
    throw new Error(`the documented store has no answer for ${operation}`)
  }

  const fetcher = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (init?.signal?.aborted) throw init.signal.reason ?? new Error('aborted')
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://shopify-staged-uploads.storage.googleapis.com/')) {
      uploads.push(String((init?.body as FormData | undefined)?.get('key') ?? ''))
      return new Response(null, { status: 204 })
    }
    const admin = url.includes('/admin/api/')
    // Story 573: the Customer Account API refuses any token but its customer's.
    if (
      url.includes('/account/customer/api/') &&
      new Headers(init?.headers).get('authorization') !== DOCUMENTED_CUSTOMERS.token
    )
      return new Response(JSON.stringify({ errors: [{ message: 'Unauthorized' }] }), {
        status: 401,
        headers: { 'content-type': 'application/json', [VERSION_HEADER]: apiVersion },
      })
    const { query, variables } = JSON.parse(String(init?.body)) as {
      query: string
      variables: Record<string, unknown>
    }
    const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? ''
    if (operation.startsWith('CromboloStock'))
      writes.push({ operation, token: new Headers(init?.headers).get('x-shopify-access-token') })
    const data = answer(operation, query, variables, admin)
    return new Response(JSON.stringify({ data }), {
      headers: { 'content-type': 'application/json', [VERSION_HEADER]: apiVersion },
    })
  }
  return { fetch: fetcher as typeof fetch, writes, uploads }
}
