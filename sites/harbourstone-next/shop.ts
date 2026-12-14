import { sampleCommerce } from '@crombolo/commerce-sample'
import { shopify } from '@crombolo/shopify'
import catalogue from './catalogue.ts'

/**
 * The shop: a Shopify store when SHOPIFY_STORE, its two tokens and its webhook secret are
 * set, the sample selling the catalogue otherwise.
 */
export function shop() {
  const env = process.env
  const store = env.SHOPIFY_STORE
  const storefrontToken = env.SHOPIFY_STOREFRONT_TOKEN
  const adminToken = env.SHOPIFY_ADMIN_TOKEN
  const webhookSecret = env.SHOPIFY_WEBHOOK_SECRET
  return store && storefrontToken && adminToken && webhookSecret
    ? shopify({ store, storefrontToken, adminToken, webhookSecret })
    : sampleCommerce({ catalogue })
}
