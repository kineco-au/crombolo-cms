import { type SampleCatalogue, type SampleProduct, sampleCommerce } from '@crombolo/commerce-sample'
import { shopify } from '@crombolo/shopify'

const malt = (
  handle: string,
  title: string,
  description: string,
  tags: string[],
  sku: string,
  price: number,
  created: number,
  small?: number,
): SampleProduct => ({
  handle,
  title,
  description,
  collection: 'single-malts',
  tags,
  option: 'Size',
  variants: [
    { title: '700 ml', sku: `${sku}-700`, price },
    ...(small ? [{ title: '200 ml', sku: `${sku}-200`, price: small }] : []),
  ],
  created,
})

/**
 * What the distillery sells from the sample shop: each bottling under its page's handle,
 * a tasting set and a glass. A Shopify store with the same handles sells them instead.
 */
export const catalogue: SampleCatalogue = {
  collections: [
    { handle: 'single-malts', title: 'Single malts', description: 'Every bottling in the range.' },
    { handle: 'gifts', title: 'Gifts', description: 'For someone who likes a dram.' },
  ],
  products: [
    malt('low-water', 'Low Water', 'Young, bright and coastal.', ['house-malt'], 'LOW', 75, 1, 29),
    malt('haar', 'Haar', 'Ten years, peated at 12 ppm.', ['peated'], 'HAAR', 89, 2, 34),
    malt(
      'the-cove',
      'The Cove',
      'The everyday dram from the shore.',
      ['house-malt'],
      'COVE',
      99,
      3,
      38,
    ),
    malt('fino-shore', 'Fino Shore', 'Dry, nutty and saline.', ['sherry'], 'FINO', 109, 4),
    malt(
      'brine-and-kiln',
      'Brine and Kiln',
      'Coastal peat at 18 ppm.',
      ['peated'],
      'BRINE',
      115,
      5,
    ),
    malt('skerry', 'Skerry', 'Sixteen years by the water.', ['house-malt'], 'SKERRY', 135, 6),
    malt(
      'oloroso-pier',
      'Oloroso Pier',
      'First-fill oloroso butts.',
      ['sherry'],
      'OLOROSO',
      165,
      7,
    ),
    malt('ember-strand', 'Ember Strand', 'The peat gone to embers.', ['peated'], 'EMBER', 240, 8),
    malt(
      'amontillado-wharf',
      'Amontillado Wharf',
      'Twenty-five years: our oldest.',
      ['sherry'],
      'AMONT',
      420,
      9,
    ),
    malt(
      'neap-tide',
      'Neap Tide',
      'First-fill bourbon at cask strength.',
      ['cask-strength'],
      'NEAP',
      125,
      10,
      48,
    ),
    malt(
      'spring-tide',
      'Spring Tide',
      'First-fill sherry at full strength.',
      ['cask-strength'],
      'SPRING',
      139,
      11,
    ),
    malt(
      'storm-surge',
      'Storm Surge',
      'Peated spirit at cask strength.',
      ['cask-strength', 'peated'],
      'STORM',
      129,
      12,
    ),
    {
      handle: 'tide-tasting-set',
      title: 'Tide tasting set',
      description: 'Low Water, Haar and Neap Tide in 50 ml bottles, boxed.',
      collection: 'gifts',
      tags: ['gift'],
      variants: [{ title: 'Default', sku: 'TIDE-SET', price: 59 }],
      created: 13,
    },
    {
      handle: 'harbourstone-glass',
      title: 'Harbourstone tasting glass',
      description: 'A tulip nosing glass, etched with the harbour wall.',
      collection: 'gifts',
      tags: ['glassware'],
      option: 'Pack',
      variants: [
        { title: 'One', sku: 'GLASS-1', price: 18 },
        { title: 'Pair', sku: 'GLASS-2', price: 32 },
      ],
      created: 14,
    },
  ],
}

/**
 * The shop: a Shopify store when SHOPIFY_STORE, its two tokens and its webhook secret are
 * set, the sample selling the bottlings otherwise.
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
