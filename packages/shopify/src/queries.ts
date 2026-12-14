/**
 * The GraphQL documents the connector sends (story 569), for the version pinned in
 * the site's config. Each is named, which is how the test fake and the recordings
 * tell them apart.
 */

const MONEY = 'amount currencyCode'
const IMAGE = 'url altText width height'

/** A product's fields on the Storefront API; metafields are added by name. */
export const productFields = (metafields: string) => `
  id handle title description descriptionHtml tags createdAt availableForSale
  images(first: 20) { nodes { ${IMAGE} } }
  options { name optionValues { name } }
  priceRange { minVariantPrice { ${MONEY} } maxVariantPrice { ${MONEY} } }
  variants(first: 100) {
    nodes {
      id sku title availableForSale
      selectedOptions { name value }
      price { ${MONEY} }
      compareAtPrice { ${MONEY} }
      image { ${IMAGE} }
    }
  }
  ${metafields}
`

export const COLLECTION_FIELDS = `id handle title description image { ${IMAGE} }`

const IN_CONTEXT = '@inContext(country: $country, language: $language)'
const CONTEXT_VARIABLES = '$country: CountryCode, $language: LanguageCode'

/** Products by id and by handle together: `nodes` for the ids, an alias for each handle. */
export const productsQuery = (handles: number, fields: string) => `
  query CromboloProducts($ids: [ID!]!, ${[...Array(handles).keys()]
    .map((i) => `$h${i}: String!`)
    .concat(CONTEXT_VARIABLES)
    .join(', ')}) ${IN_CONTEXT} {
    nodes(ids: $ids) { ... on Product { ${fields} } }
    ${[...Array(handles).keys()].map((i) => `h${i}: product(handle: $h${i}) { ${fields} }`).join('\n    ')}
  }
`

/** A listing's filters, with the input each value is chosen by (story 571). */
const FILTERS = 'filters { id label type values { id label count input } }'

export const collectionQuery = (fields: string) => `
  query CromboloCollection($id: ID, $handle: String, $first: Int!, $after: String, $filters: [ProductFilter!], $sortKey: ProductCollectionSortKeys, $reverse: Boolean, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} {
    collection(id: $id, handle: $handle) {
      ${COLLECTION_FIELDS}
      products(first: $first, after: $after, filters: $filters, sortKey: $sortKey, reverse: $reverse) {
        nodes { ${fields} }
        pageInfo { hasNextPage endCursor }
        ${FILTERS}
      }
    }
  }
`

export const findQuery = (fields: string) => `
  query CromboloFind($first: Int!, $after: String, $query: String, $sortKey: ProductSortKeys, $reverse: Boolean, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} {
    products(first: $first, after: $after, query: $query, sortKey: $sortKey, reverse: $reverse) {
      nodes { ${fields} }
      pageInfo { hasNextPage endCursor }
    }
  }
`

export const findInCollectionQuery = (fields: string) => `
  query CromboloFindInCollection($handle: String!, $first: Int!, $after: String, $filters: [ProductFilter!], $sortKey: ProductCollectionSortKeys, $reverse: Boolean, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} {
    collection(handle: $handle) {
      products(first: $first, after: $after, filters: $filters, sortKey: $sortKey, reverse: $reverse) {
        nodes { ${fields} }
        pageInfo { hasNextPage endCursor }
        ${FILTERS}
      }
    }
  }
`

/** Products for words, with the filters Shopify's search offers for them (story 571). */
export const searchQuery = (fields: string) => `
  query CromboloSearch($query: String!, $first: Int!, $after: String, $productFilters: [ProductFilter!], $sortKey: SearchSortKeys, $reverse: Boolean, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} {
    search(query: $query, first: $first, after: $after, types: [PRODUCT], productFilters: $productFilters, sortKey: $sortKey, reverse: $reverse) {
      nodes { ... on Product { ${fields} } }
      pageInfo { hasNextPage endCursor }
      productFilters { id label type values { id label count input } }
    }
  }
`

export const HANDLES_QUERY = `
  query CromboloHandles($first: Int!, $after: String) {
    products(first: $first, after: $after) { nodes { id handle } pageInfo { hasNextPage endCursor } }
  }
`

export const COLLECTION_HANDLES_QUERY = `
  query CromboloCollectionHandles($first: Int!, $after: String) {
    collections(first: $first, after: $after) { nodes { id handle } pageInfo { hasNextPage endCursor } }
  }
`

const CART_FIELDS = `
  id checkoutUrl totalQuantity
  cost { subtotalAmount { ${MONEY} } totalAmount { ${MONEY} } }
  discountCodes { code applicable }
  lines(first: 100) {
    nodes {
      id quantity
      cost { totalAmount { ${MONEY} } }
      merchandise {
        ... on ProductVariant {
          id title availableForSale
          selectedOptions { name value }
          price { ${MONEY} }
          image { ${IMAGE} }
          product { id handle title }
        }
      }
    }
  }
`

const CART_ANSWER = `cart { ${CART_FIELDS} } userErrors { field message code }`

export const CART_QUERY = `
  query CromboloCart($id: ID!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cart(id: $id) { ${CART_FIELDS} } }
`
export const CART_CREATE = `
  mutation CromboloCartCreate($input: CartInput!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartCreate(input: $input) { ${CART_ANSWER} } }
`
export const CART_LINES_ADD = `
  mutation CromboloCartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartLinesAdd(cartId: $cartId, lines: $lines) { ${CART_ANSWER} } }
`
export const CART_LINES_UPDATE = `
  mutation CromboloCartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartLinesUpdate(cartId: $cartId, lines: $lines) { ${CART_ANSWER} } }
`
export const CART_LINES_REMOVE = `
  mutation CromboloCartLinesRemove($cartId: ID!, $lineIds: [ID!]!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartLinesRemove(cartId: $cartId, lineIds: $lineIds) { ${CART_ANSWER} } }
`
/** Story 573: the cart made a signed-in customer's, by their Customer Account API token. */
export const CART_BUYER_IDENTITY = `
  mutation CromboloCartBuyerIdentity($cartId: ID!, $buyerIdentity: CartBuyerIdentityInput!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartBuyerIdentityUpdate(cartId: $cartId, buyerIdentity: $buyerIdentity) { ${CART_ANSWER} } }
`

/** Story 573: the customer, their orders and addresses, from the Customer Account API. */
export const CUSTOMER_QUERY = `
  query CromboloCustomer {
    customer {
      firstName lastName
      emailAddress { emailAddress }
      defaultAddress { id }
      addresses(first: 20) { nodes { id firstName lastName address1 address2 city province zip country } }
      orders(first: 20, sortKey: PROCESSED_AT, reverse: true) {
        nodes {
          id name processedAt financialStatus statusPageUrl
          totalPrice { ${MONEY} }
          lineItems(first: 50) { nodes { title quantity totalPrice { ${MONEY} } } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const CART_DISCOUNT_CODES = `
  mutation CromboloCartDiscountCodes($cartId: ID!, $discountCodes: [String!]!, ${CONTEXT_VARIABLES}) ${IN_CONTEXT} { cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $discountCodes) { ${CART_ANSWER} } }
`

/** What a picker lists, from the Admin API, which sees drafts and unpublished products. */
const published = (publication?: string) =>
  publication
    ? `published: publishedOnPublication(publicationId: ${JSON.stringify(publication)})`
    : ''
const adminProduct = (publication?: string) => `
  id handle title status ${published(publication)}
  featuredMedia { preview { image { ${IMAGE} } } }
  priceRangeV2 { minVariantPrice { ${MONEY} } }
`
const adminCollection = (publication?: string) =>
  `id handle title ${published(publication)} image { ${IMAGE} }`

export const adminSearchProducts = (publication?: string) => `
  query CromboloSearchProducts($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query, sortKey: TITLE) {
      nodes { ${adminProduct(publication)} }
      pageInfo { hasNextPage endCursor }
    }
  }
`
export const adminSearchCollections = (publication?: string) => `
  query CromboloSearchCollections($first: Int!, $after: String, $query: String) {
    collections(first: $first, after: $after, query: $query, sortKey: TITLE) {
      nodes { ${adminCollection(publication)} }
      pageInfo { hasNextPage endCursor }
    }
  }
`
export const ADMIN_COLLECTION_ID = `
  query CromboloCollectionId($handle: String!) {
    collectionByIdentifier(identifier: { handle: $handle }) { id }
  }
`

/** Items by id and by handle, for the picker: `nodes`, and an alias for each handle. */
export const adminItemsQuery = (handles: Array<'product' | 'collection'>, publication?: string) => `
  query CromboloItems($ids: [ID!]!${handles.map((_, i) => `, $h${i}: String!`).join('')}) {
    nodes(ids: $ids) {
      __typename
      ... on Product { ${adminProduct(publication)} }
      ... on Collection { ${adminCollection(publication)} }
    }
    ${handles
      .map((kind, i) =>
        kind === 'product'
          ? `h${i}: productByIdentifier(identifier: { handle: $h${i} }) { __typename ${adminProduct(publication)} }`
          : `h${i}: collectionByIdentifier(identifier: { handle: $h${i} }) { __typename ${adminCollection(publication)} }`,
      )
      .join('\n    ')}
  }
`

/** The product a stock level's inventory item belongs to (a webhook's `inventory_levels/update`). */
export const ADMIN_INVENTORY_ITEM = `
  query CromboloInventoryItem($id: ID!) {
    inventoryItem(id: $id) { variant { product { id handle } } }
  }
`

export const webhookSubscribe = (topics: readonly string[]) => `
  mutation CromboloSubscribe($uri: String!) {
    ${topics
      .map(
        (topic, i) =>
          `t${i}: webhookSubscriptionCreate(topic: ${topic}, webhookSubscription: { uri: $uri, format: JSON }) { webhookSubscription { id } userErrors { field message } }`,
      )
      .join('\n    ')}
  }
`

/** Variants by SKU, with their products, drafts included (story 575). */
export const adminVariantsBySku = (publication?: string) => `
  query CromboloVariantsBySku($first: Int!, $query: String!) {
    productVariants(first: $first, query: $query) {
      nodes { sku product { ${adminProduct(publication)} } }
    }
  }
`

export const ADMIN_WEBHOOKS = `
  query CromboloWebhooks($first: Int!, $after: String) {
    webhookSubscriptions(first: $first, after: $after) { nodes { topic uri } pageInfo { hasNextPage endCursor } }
  }
`

/** A cheap call made at start, to learn the version Shopify answers with. */
export const SHOP_QUERY = 'query CromboloShop { shop { name } }'
