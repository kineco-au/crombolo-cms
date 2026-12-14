import { type CatalogueProduct, defineCatalogue } from '@crombolo/crombolo'

/** The bottlings with a photograph in the site's media, sent to the shop with them. */
const PHOTOGRAPHED = new Set(['the-cove', 'brine-and-kiln', 'oloroso-pier', 'neap-tide'])

const malt = (
  handle: string,
  title: string,
  description: string,
  tags: string[],
  sku: string,
  price: number,
  created: number,
  small?: number,
): CatalogueProduct => ({
  handle,
  title,
  description,
  collection: 'single-malts',
  tags,
  option: 'Size',
  ...(PHOTOGRAPHED.has(handle) ? { image: `content/media/bottle-${handle}.jpg` } : {}),
  variants: [
    { title: '700 ml', sku: `${sku}-700`, price, stock: 24 },
    ...(small ? [{ title: '200 ml', sku: `${sku}-200`, price: small, stock: 48 }] : []),
  ],
  created,
})

/**
 * What the distillery sells: each bottling under its page's handle, a tasting set and a
 * glass. The sample shop sells it as it is; `crombolo commerce stock catalogue.ts` writes
 * it into a Shopify store.
 */
export default defineCatalogue({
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
      variants: [{ title: 'Default', sku: 'TIDE-SET', price: 59, stock: 12 }],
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
        { title: 'One', sku: 'GLASS-1', price: 18, stock: 60 },
        { title: 'Pair', sku: 'GLASS-2', price: 32, stock: 30 },
      ],
      created: 14,
    },
  ],
})
