/**
 * `bun run shopify:record` (story 569): runs the Shopify session against a development
 * store, the conformance suite included, and keeps its answers under
 * packages/shopify/test/recorded/<version>/ for the tests to replay. Needs SHOPIFY_STORE,
 * SHOPIFY_STOREFRONT_TOKEN, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET (or an older app's
 * SHOPIFY_ADMIN_TOKEN), and the store's own names:
 * SHOPIFY_PRODUCT, SHOPIFY_COLLECTION, SHOPIFY_WORD, SHOPIFY_VARIANT,
 * SHOPIFY_INVENTORY_ITEM, and optionally SHOPIFY_DISCOUNT_CODE, SHOPIFY_METAFIELD and
 * SHOPIFY_SKU, and for the customer checks (story 573) SHOPIFY_SHOP_ID,
 * SHOPIFY_CUSTOMER_CLIENT_ID and a customer's SHOPIFY_CUSTOMER_TOKEN.
 * `--documented` records from the store answering Shopify's documented shapes instead.
 */
import { join } from 'node:path'
import { SHOPIFY_API_VERSION } from '@crombolo/shopify'
import {
  DOCUMENTED_CATALOGUE,
  DOCUMENTED_CUSTOMERS,
  documentedStore,
} from '../tests/support/shopify-documented.ts'
import {
  RECORDED,
  recording,
  type SessionNames,
  shopifySession,
} from '../tests/support/shopify-replay.ts'

const env = process.env
const version = env.SHOPIFY_API_VERSION || SHOPIFY_API_VERSION
const documented = process.argv.includes('--documented')

function names(): SessionNames {
  if (documented)
    return {
      ...DOCUMENTED_CATALOGUE,
      inventoryItem: '101',
      metafield: 'custom.material',
      sku: 'LS-S',
      shopId: DOCUMENTED_CUSTOMERS.shopId,
      customerToken: DOCUMENTED_CUSTOMERS.token,
    }
  const missing = [
    'SHOPIFY_STORE',
    'SHOPIFY_STOREFRONT_TOKEN',
    ...(env.SHOPIFY_ADMIN_TOKEN ? [] : ['SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET']),
    'SHOPIFY_PRODUCT',
    'SHOPIFY_COLLECTION',
    'SHOPIFY_WORD',
    'SHOPIFY_VARIANT',
    'SHOPIFY_INVENTORY_ITEM',
  ].filter((name) => !env[name])
  if (missing.length > 0) {
    console.error(`Set ${missing.join(', ')}, or pass --documented.`)
    process.exit(1)
  }
  return {
    product: env.SHOPIFY_PRODUCT ?? '',
    collection: env.SHOPIFY_COLLECTION ?? '',
    word: env.SHOPIFY_WORD ?? '',
    variant: env.SHOPIFY_VARIANT ?? '',
    inventoryItem: env.SHOPIFY_INVENTORY_ITEM ?? '',
    ...(env.SHOPIFY_DISCOUNT_CODE ? { discountCode: env.SHOPIFY_DISCOUNT_CODE } : {}),
    ...(env.SHOPIFY_METAFIELD ? { metafield: env.SHOPIFY_METAFIELD } : {}),
    ...(env.SHOPIFY_SKU ? { sku: env.SHOPIFY_SKU } : {}),
    ...(env.SHOPIFY_SHOP_ID && env.SHOPIFY_CUSTOMER_TOKEN
      ? {
          shopId: env.SHOPIFY_SHOP_ID,
          customerToken: env.SHOPIFY_CUSTOMER_TOKEN,
          ...(env.SHOPIFY_CUSTOMER_CLIENT_ID
            ? { customerClientId: env.SHOPIFY_CUSTOMER_CLIENT_ID }
            : {}),
        }
      : {}),
  }
}

const chosen = names()
const recorder = recording(documented ? documentedStore(version).fetch : fetch)
const { conformance } = await shopifySession(
  {
    store: documented ? 'documented-shop' : (env.SHOPIFY_STORE ?? ''),
    fetch: recorder.fetch,
    apiVersion: version,
    ...(documented
      ? {}
      : {
          storefrontToken: env.SHOPIFY_STOREFRONT_TOKEN,
          ...(env.SHOPIFY_ADMIN_TOKEN
            ? { adminToken: env.SHOPIFY_ADMIN_TOKEN }
            : {
                app: {
                  clientId: env.SHOPIFY_CLIENT_ID ?? '',
                  clientSecret: env.SHOPIFY_CLIENT_SECRET ?? '',
                },
              }),
        }),
  },
  chosen,
)
for (const check of conformance.checks)
  console.log(`${check.ok ? '✓' : '✗'} ${check.name}${check.detail ? `: ${check.detail}` : ''}`)
if (!conformance.passed) {
  console.error('The store did not pass the conformance suite; nothing was recorded.')
  process.exit(1)
}
const dir = join(env.SHOPIFY_RECORD_TO || RECORDED, version)
recorder.save(dir, chosen, env.SHOPIFY_STORE)
console.log(`Recorded under ${dir}`)
