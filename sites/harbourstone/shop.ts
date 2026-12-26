import { sampleCommerce } from '@crombolo/commerce-sample'
import { shopify } from '@crombolo/shopify'
import catalogue from './catalogue.ts'

/**
 * The bottle photographs in the site's media, for the sample shop to show: the bottlings share
 * them as their pages do. A real shop is sent the catalogue's own files.
 */
const COVE = '/media/6d8d6398/bottle-the-cove.jpg'
const KILN = '/media/68c9cfdf/bottle-brine-and-kiln.jpg'
const PIER = '/media/6be45535/bottle-oloroso-pier.jpg'
const TIDE = '/media/c114b7d8/bottle-neap-tide.jpg'

/** A nosing glass, drawn: the site has no photograph of one. */
const GLASS = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200"><rect width="1200" height="1200" fill="#e9e1d3"/><path d="M440 560h320c0 130-60 215-160 215s-160-85-160-215z" fill="#c98a3a"/><g fill="none" stroke="#3b2a1e" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M500 300c-20 110-60 160-60 260 0 130 60 215 160 215s160-85 160-215c0-100-40-150-60-260z"/><path d="M600 775v90M490 890c0-18 50-25 110-25s110 7 110 25z"/></g></svg>',
)}`

const PICTURES: Record<string, string> = {
  'low-water': COVE,
  skerry: COVE,
  'the-cove': COVE,
  haar: KILN,
  'ember-strand': KILN,
  'brine-and-kiln': KILN,
  'fino-shore': PIER,
  'amontillado-wharf': PIER,
  'oloroso-pier': PIER,
  'neap-tide': TIDE,
  'spring-tide': TIDE,
  'storm-surge': TIDE,
  'tide-tasting-set': TIDE,
  'harbourstone-glass': GLASS,
}

/** The catalogue with a picture for each product, at its address on this site. */
const pictured = {
  ...catalogue,
  products: catalogue.products.map((product) => ({
    ...product,
    image: PICTURES[product.handle] ?? product.image,
  })),
}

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
    : sampleCommerce({ catalogue: pictured })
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
