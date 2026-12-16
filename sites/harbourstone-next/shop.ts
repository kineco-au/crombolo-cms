import { sampleCommerce } from '@crombolo/commerce-sample'
import { shopify } from '@crombolo/shopify'
import catalogue from './catalogue.ts'

/**
 * The shop: a Shopify store when SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN and its app's
 * SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET are set, the sample selling the catalogue
 * otherwise.
 */
export function shop() {
  const env = process.env
  const store = env.SHOPIFY_STORE
  const storefrontToken = env.SHOPIFY_STOREFRONT_TOKEN
  const clientId = env.SHOPIFY_CLIENT_ID
  const clientSecret = env.SHOPIFY_CLIENT_SECRET
  return store && storefrontToken && clientId && clientSecret
    ? shopify({ store, storefrontToken, app: { clientId, clientSecret } })
    : sampleCommerce({ catalogue })
}
