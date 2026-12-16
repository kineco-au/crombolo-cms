import { sampleCommerce } from '@crombolo/commerce-sample'
import { shopify } from '@crombolo/shopify'
import catalogue from './catalogue.ts'

/**
 * The shop: a Shopify store when SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN and its app's
 * SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET are set, the sample selling the catalogue
 * otherwise. Customers sign in with their store accounts when SHOPIFY_SHOP_ID and
 * SHOPIFY_CUSTOMER_CLIENT_ID are set too, with SHOPIFY_CUSTOMER_CLIENT_SECRET where the
 * store gave one.
 */
export function shop() {
  const env = process.env
  const store = env.SHOPIFY_STORE
  const storefrontToken = env.SHOPIFY_STOREFRONT_TOKEN
  const clientId = env.SHOPIFY_CLIENT_ID
  const clientSecret = env.SHOPIFY_CLIENT_SECRET
  return store && storefrontToken && clientId && clientSecret
    ? shopify({
        store,
        storefrontToken,
        app: { clientId, clientSecret },
        customerAccount: customerAccount(),
      })
    : sampleCommerce({ catalogue })
}

function customerAccount() {
  const env = process.env
  const shopId = env.SHOPIFY_SHOP_ID
  const clientId = env.SHOPIFY_CUSTOMER_CLIENT_ID
  const clientSecret = env.SHOPIFY_CUSTOMER_CLIENT_SECRET
  return shopId && clientId
    ? { shopId, clientId, ...(clientSecret ? { clientSecret } : {}) }
    : undefined
}
