/**
 * Shopify's `stock` (story 578): a catalogue written into the store through the Admin API,
 * with a token that may write, never the site's. Products by handle with `productSet`, only
 * where something differs; collections made or retitled, and joined, never left; a new
 * variant's stock set at the store's first location; images uploaded once.
 * docs/commerce.md, "Stocking the shop".
 */
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import {
  type Catalogue,
  type CatalogueProduct,
  CommerceError,
  catalogueProblems,
  type StockedProduct,
  type StockedVariant,
  type StockOptions,
  type StockReport,
} from '@crombolo/core'
import { PLATFORM } from './store.ts'
import type { Transport } from './transport.ts'

/** What writing a catalogue needs of the token. */
export const STOCK_SCOPES = ['write_products', 'write_inventory', 'write_publications'] as const

const USER_ERRORS = 'userErrors { field message }'

export const STOCK_SCOPES_QUERY =
  'query CromboloStockScopes { currentAppInstallation { accessScopes { handle } } }'

export const STOCK_SETUP_QUERY = `
query CromboloStockSetup {
  locations(first: 1) { nodes { id } }
  publications(first: 20) { nodes { id name } }
}`

export const STOCK_PRODUCT_QUERY = `
query CromboloStockProduct($handle: String!) {
  productByIdentifier(identifier: { handle: $handle }) {
    id handle title descriptionHtml tags status
    options { name }
    collections(first: 50) { nodes { handle } }
    media(first: 10) { nodes { ... on MediaImage { image { url } } } }
    variants(first: 100) {
      nodes { id sku title price compareAtPrice inventoryQuantity inventoryItem { id } }
    }
  }
}`

export const STOCK_COLLECTION_QUERY = `
query CromboloStockCollection($handle: String!) {
  collectionByIdentifier(identifier: { handle: $handle }) { id handle title descriptionHtml }
}`

export const STOCK_COLLECTION_CREATE = `
mutation CromboloStockCollectionCreate($input: CollectionInput!) {
  collectionCreate(input: $input) { collection { id } ${USER_ERRORS} }
}`

export const STOCK_COLLECTION_UPDATE = `
mutation CromboloStockCollectionUpdate($input: CollectionInput!) {
  collectionUpdate(input: $input) { collection { id } ${USER_ERRORS} }
}`

export const STOCK_COLLECTION_ADD = `
mutation CromboloStockCollectionAdd($id: ID!, $productIds: [ID!]!) {
  collectionAddProducts(id: $id, productIds: $productIds) { ${USER_ERRORS} }
}`

export const STOCK_PRODUCT_SET = `
mutation CromboloStockProductSet($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
  productSet(input: $input, identifier: $identifier, synchronous: true) {
    product { id }
    ${USER_ERRORS}
  }
}`

export const STOCK_PUBLISH = `
mutation CromboloStockPublish($id: ID!, $publication: ID!) {
  publishablePublish(id: $id, input: [{ publicationId: $publication }]) { ${USER_ERRORS} }
}`

export const STOCK_INVENTORY = `
mutation CromboloStockInventory($input: InventorySetQuantitiesInput!, $key: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $key) { ${USER_ERRORS} }
}`

export const STOCK_UPLOAD = `
mutation CromboloStockUpload($input: [StagedUploadInput!]!) {
  stagedUploadsCreate(input: $input) {
    stagedTargets { url resourceUrl parameters { name value } }
    ${USER_ERRORS}
  }
}`

export const STOCK_HANDLES_QUERY = `
query CromboloStockHandles($first: Int!, $after: String) {
  products(first: $first, after: $after) {
    nodes { handle title }
    pageInfo { hasNextPage endCursor }
  }
}`

interface ShopProduct {
  id: string
  handle: string
  title: string
  descriptionHtml: string
  tags: string[]
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED'
  options: Array<{ name: string }>
  collections: { nodes: Array<{ handle: string }> }
  media: { nodes: Array<{ image?: { url: string } | null }> }
  variants: {
    nodes: Array<{
      id: string
      sku: string | null
      title: string
      price: string
      compareAtPrice: string | null
      inventoryQuantity: number | null
      inventoryItem: { id: string }
    }>
  }
}

type UserErrors = Array<{ field?: string[] | null; message: string }>

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A catalogue's plain description as the store keeps it. */
export const descriptionHtml = (text: string) => (text ? `<p>${escapeHtml(text)}</p>` : '')

const isUrl = (image: string) => /^https?:\/\//.test(image)

/** A file's name from a path or an address, query aside. */
const fileName = (image: string) => basename(image.split('?')[0] ?? image).toLowerCase()

/** The name Shopify's CDN gives a file it was sent, less the suffix it adds on a clash. */
const shopFileName = (url: string) =>
  fileName(url).replace(/_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\.)/, '')

const SHOP_STATUS = { active: 'ACTIVE', draft: 'DRAFT', unlisted: 'ACTIVE' } as const

const money = (amount: number) => amount.toFixed(2)

const sameList = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join('\n') === [...b].sort().join('\n')

/** What differs between the store's product and the catalogue's, stock and collection aside. */
function productChanges(shop: ShopProduct, wanted: CatalogueProduct): string[] {
  const changed: string[] = []
  if (shop.title !== wanted.title) changed.push('title')
  if (shop.descriptionHtml.trim() !== descriptionHtml(wanted.description))
    changed.push('description')
  if (!sameList(shop.tags, wanted.tags ?? [])) changed.push('tags')
  if (shop.status !== SHOP_STATUS[wanted.status ?? 'active']) changed.push('status')
  if (wanted.option && shop.options[0]?.name !== wanted.option) changed.push('option')
  const variant = (sku: string | null, title: string) => `${sku ?? ''}|${title}`
  if (
    !sameList(
      shop.variants.nodes.map((v) => variant(v.sku, v.title)),
      wanted.variants.map((v) => variant(v.sku, wanted.option ? v.title : 'Default Title')),
    )
  )
    changed.push('variants')
  const price = (sku: string | null, p: number, c?: number | null) =>
    `${sku ?? ''}|${Number(p).toFixed(2)}|${c === undefined || c === null ? '' : Number(c).toFixed(2)}`
  if (
    !sameList(
      shop.variants.nodes.map((v) =>
        price(v.sku, Number(v.price), v.compareAtPrice === null ? null : Number(v.compareAtPrice)),
      ),
      wanted.variants.map((v) => price(v.sku, v.price, v.compareAt)),
    )
  )
    changed.push('price')
  if (
    wanted.image &&
    !shop.media.nodes.some(
      (m) => m.image && shopFileName(m.image.url) === fileName(wanted.image ?? ''),
    )
  )
    changed.push('image')
  return changed
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        fail(signal.reason)
      },
      { once: true },
    )
  })

export interface StockContext {
  transport: Transport
  /** The Headless channel's publication, where the site names it. */
  publication?: string
}

/** Writes a catalogue into the store, or with `dryRun` says what it would write. */
export async function stockShopify(
  { transport, publication: given }: StockContext,
  catalogue: Catalogue,
  options: StockOptions,
  signal: AbortSignal,
): Promise<StockReport> {
  const problems = catalogueProblems(catalogue)
  if (problems.length > 0)
    throw new CommerceError(PLATFORM, 'stock', `was refused: ${problems.join('; ')}`)
  const from = options.app ?? options.token?.trim()
  if (!from)
    throw new CommerceError(
      PLATFORM,
      'stock',
      'needs an app that may write: set SHOPIFY_WRITE_CLIENT_ID and SHOPIFY_WRITE_CLIENT_SECRET, or SHOPIFY_ADMIN_WRITE_TOKEN for one with a permanent token',
    )
  const token = transport.adminToken(from)
  const write = !options.dryRun

  /** An Admin call with the write token, waiting out a throttled answer a few times. */
  const admin = async <T>(name: string, query: string, variables: object = {}): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await transport.admin<T>(name, query, variables, { signal }, token)
      } catch (error) {
        if (!(error instanceof CommerceError && error.busy) || attempt >= 5) throw error
        await sleep(error.retryAfterMs ?? 1000, signal)
      }
    }
  }
  const refused = (name: string, errors: UserErrors | undefined) => {
    if (errors && errors.length > 0)
      throw new CommerceError(
        PLATFORM,
        name,
        `was refused: ${errors.map((e) => (e.field?.length ? `${e.field.join('.')}: ${e.message}` : e.message)).join('; ')}`,
      )
  }

  const scopes = await admin<{
    currentAppInstallation: { accessScopes: Array<{ handle: string }> }
  }>('stock', STOCK_SCOPES_QUERY)
  const held = new Set(scopes.currentAppInstallation.accessScopes.map((s) => s.handle))
  const missing = STOCK_SCOPES.filter((scope) => !held.has(scope))
  if (missing.length > 0)
    throw new CommerceError(
      PLATFORM,
      'stock',
      `was refused: the ${options.app ? 'app' : 'token'} is missing the scope${missing.length > 1 ? 's' : ''} ${missing.join(', ')}`,
    )
  const setup = await admin<{
    locations: { nodes: Array<{ id: string }> }
    publications: { nodes: Array<{ id: string; name: string }> }
  }>('stock', STOCK_SETUP_QUERY)
  const location = setup.locations.nodes[0]?.id
  const publication = given ?? setup.publications.nodes.find((p) => /headless/i.test(p.name))?.id
  if (!publication)
    throw new CommerceError(
      PLATFORM,
      'stock',
      'was refused: the store has no Headless channel to publish to; install it, or name its publication as publication',
    )

  const report: StockReport = { products: [], collections: [], untouched: [] }
  const collectionIds = new Map<string, string>()
  for (const wanted of catalogue.collections) {
    const found = await admin<{
      collectionByIdentifier: { id: string; title: string; descriptionHtml: string } | null
    }>('stock', STOCK_COLLECTION_QUERY, { handle: wanted.handle })
    const shop = found.collectionByIdentifier
    const html = descriptionHtml(wanted.description)
    const outcome = !shop
      ? 'created'
      : shop.title === wanted.title && shop.descriptionHtml.trim() === html
        ? 'unchanged'
        : 'updated'
    if (shop) collectionIds.set(wanted.handle, shop.id)
    if (write && outcome === 'created') {
      const made = await admin<{
        collectionCreate: { collection: { id: string } | null; userErrors: UserErrors }
      }>('stock', STOCK_COLLECTION_CREATE, {
        input: { handle: wanted.handle, title: wanted.title, descriptionHtml: html },
      })
      refused('stock', made.collectionCreate.userErrors)
      const id = made.collectionCreate.collection?.id ?? ''
      collectionIds.set(wanted.handle, id)
      const published = await admin<{ publishablePublish: { userErrors: UserErrors } }>(
        'stock',
        STOCK_PUBLISH,
        { id, publication },
      )
      refused('stock', published.publishablePublish.userErrors)
    } else if (write && outcome === 'updated' && shop) {
      const changed = await admin<{ collectionUpdate: { userErrors: UserErrors } }>(
        'stock',
        STOCK_COLLECTION_UPDATE,
        { input: { id: shop.id, title: wanted.title, descriptionHtml: html } },
      )
      refused('stock', changed.collectionUpdate.userErrors)
    }
    report.collections.push({ handle: wanted.handle, outcome })
  }

  const uploaded = async (image: string, alt: string) => {
    if (isUrl(image)) return { originalSource: image, alt, contentType: 'IMAGE' }
    const path = isAbsolute(image) ? image : resolve(options.baseDir ?? '.', image)
    const bytes = await readFile(path).catch(() => {
      throw new CommerceError(PLATFORM, 'stock', `was refused: there is no image at ${image}`)
    })
    const mimeType = MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
    const staged = await admin<{
      stagedUploadsCreate: {
        stagedTargets: Array<{
          url: string
          resourceUrl: string
          parameters: Array<{ name: string; value: string }>
        }>
        userErrors: UserErrors
      }
    }>('stock', STOCK_UPLOAD, {
      input: [
        {
          filename: basename(path),
          mimeType,
          resource: 'IMAGE',
          httpMethod: 'POST',
          fileSize: String((await stat(path)).size),
        },
      ],
    })
    refused('stock', staged.stagedUploadsCreate.userErrors)
    const target = staged.stagedUploadsCreate.stagedTargets[0]
    if (!target) throw new CommerceError(PLATFORM, 'stock', 'was given nowhere to upload to')
    const form = new FormData()
    for (const p of target.parameters) form.append(p.name, p.value)
    form.append('file', new Blob([bytes], { type: mimeType }), basename(path))
    await transport.upload('stock', target.url, form, signal)
    return { originalSource: target.resourceUrl, alt, contentType: 'IMAGE' }
  }

  for (const wanted of catalogue.products) {
    const found = await admin<{ productByIdentifier: ShopProduct | null }>(
      'stock',
      STOCK_PRODUCT_QUERY,
      { handle: wanted.handle },
    )
    const shop = found.productByIdentifier
    const changed = shop ? productChanges(shop, wanted) : []
    const inCollection = shop?.collections.nodes.some((c) => c.handle === wanted.collection)
    if (shop && !inCollection) changed.push('collection')
    const outcome: StockedProduct['outcome'] = !shop
      ? 'created'
      : changed.length > 0
        ? 'updated'
        : 'unchanged'
    const variants: StockedVariant[] = wanted.variants.map((v) => {
      const was = shop?.variants.nodes.find((x) => x.sku === v.sku)
      const file = v.stock
      if (!was || options.resetStock)
        return file === undefined
          ? { sku: v.sku, stock: 'kept' }
          : { sku: v.sku, stock: 'set', file }
      const quantity = was.inventoryQuantity ?? undefined
      if (file === undefined || file === quantity)
        return { sku: v.sku, stock: 'kept', ...(quantity === undefined ? {} : { shop: quantity }) }
      return {
        sku: v.sku,
        stock: 'differs',
        file,
        ...(quantity === undefined ? {} : { shop: quantity }),
      }
    })
    const stocks = (sku: string) => variants.some((v) => v.sku === sku && v.stock === 'set')
    if (write && !location && wanted.variants.some((v) => stocks(v.sku)))
      throw new CommerceError(PLATFORM, 'stock', 'was refused: the store has no location to stock')
    const imageNew = Boolean(wanted.image) && (!shop || changed.includes('image'))

    let productId = shop?.id
    if (write && (outcome !== 'unchanged' || imageNew)) {
      const option = wanted.option ?? 'Title'
      const optionValue = (title: string) => (wanted.option ? title : 'Default Title')
      const input = {
        handle: wanted.handle,
        title: wanted.title,
        descriptionHtml: descriptionHtml(wanted.description),
        tags: [...(wanted.tags ?? [])],
        status: SHOP_STATUS[wanted.status ?? 'active'],
        productOptions: [
          { name: option, values: wanted.variants.map((v) => ({ name: optionValue(v.title) })) },
        ],
        variants: wanted.variants.map((v) => {
          const was = shop?.variants.nodes.find((x) => x.sku === v.sku)
          return {
            ...(was ? { id: was.id } : {}),
            optionValues: [{ optionName: option, name: optionValue(v.title) }],
            price: money(v.price),
            compareAtPrice: v.compareAt === undefined ? null : money(v.compareAt),
            inventoryItem: { sku: v.sku, tracked: v.stock !== undefined },
            // With the variant itself, so a run stopped here leaves none added without its stock.
            ...(!was && v.stock !== undefined
              ? {
                  inventoryQuantities: [
                    { locationId: location, name: 'available', quantity: v.stock },
                  ],
                }
              : {}),
          }
        }),
        ...(imageNew && wanted.image
          ? { files: [await uploaded(wanted.image, wanted.title)] }
          : {}),
      }
      const set = await admin<{
        productSet: {
          product: { id: string } | null
          userErrors: UserErrors
        }
      }>('stock', STOCK_PRODUCT_SET, {
        input,
        identifier: { handle: wanted.handle },
      })
      refused('stock', set.productSet.userErrors)
      productId = set.productSet.product?.id
      if (!shop && productId && (wanted.status ?? 'active') === 'active') {
        const published = await admin<{ publishablePublish: { userErrors: UserErrors } }>(
          'stock',
          STOCK_PUBLISH,
          { id: productId, publication },
        )
        refused('stock', published.publishablePublish.userErrors)
      }
    }
    if (write && productId && (!shop || !inCollection)) {
      const collection = collectionIds.get(wanted.collection)
      if (collection) {
        const joined = await admin<{ collectionAddProducts: { userErrors: UserErrors } }>(
          'stock',
          STOCK_COLLECTION_ADD,
          { id: collection, productIds: [productId] },
        )
        refused('stock', joined.collectionAddProducts.userErrors)
      }
    }
    const quantities = wanted.variants.flatMap((v) => {
      const was = shop?.variants.nodes.find((x) => x.sku === v.sku)
      return was && stocks(v.sku) && v.stock !== undefined
        ? [
            {
              inventoryItemId: was.inventoryItem.id,
              locationId: location,
              quantity: v.stock,
              changeFromQuantity: null,
            },
          ]
        : []
    })
    if (write && quantities.length > 0) {
      const stocked = await admin<{ inventorySetQuantities: { userErrors: UserErrors } }>(
        'stock',
        STOCK_INVENTORY,
        {
          input: { name: 'available', reason: 'correction', quantities },
          key: randomUUID(),
        },
      )
      refused('stock', stocked.inventorySetQuantities.userErrors)
    }
    report.products.push({
      handle: wanted.handle,
      title: wanted.title,
      outcome,
      changed,
      variants,
      ...(wanted.image ? { image: imageNew ? ('uploaded' as const) : ('kept' as const) } : {}),
    })
  }

  const named = new Set(catalogue.products.map((p) => p.handle))
  let after: string | null = null
  do {
    const page: {
      products: {
        nodes: Array<{ handle: string; title: string }>
        pageInfo: { hasNextPage: boolean; endCursor: string | null }
      }
    } = await admin('stock', STOCK_HANDLES_QUERY, { first: 250, after })
    for (const p of page.products.nodes)
      if (!named.has(p.handle)) report.untouched.push({ handle: p.handle, title: p.title })
    after = page.products.pageInfo.hasNextPage ? page.products.pageInfo.endCursor : null
  } while (after)
  return report
}
