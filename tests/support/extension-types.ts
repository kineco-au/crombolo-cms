/** The page types the tests' shop extension ships, as its files under components/content-types/. */
import type { BundleFile } from '@crombolo/transfer'

export const SHOP_ROOT_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const shopRoot = pageType({ name: 'Shop root' })
`

/** The product type with a blurb, and a textstring field for each name in `more`. */
export const productType = (...more: string[]) => {
  const fields = ['blurb', ...more]
    .map(
      (alias) =>
        `    ${alias}: { type: textstring, name: '${alias[0]?.toUpperCase()}${alias.slice(1)}' },`,
    )
    .join('\n')
  return `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const product = pageType({
  name: 'Product',
  allowAtRoot: true,
  get allowChildren() {
    return [product]
  },
  properties: {
${fields}
  },
})
`
}

export const PRODUCT_TYPE_FILE = 'components/content-types/product.type.ts'

/** The extension's types, with `product` as its product type. */
export const shopTypes = (product = productType()): BundleFile[] => [
  { path: 'components/content-types/shopRoot.type.ts', text: SHOP_ROOT_TYPE },
  { path: PRODUCT_TYPE_FILE, text: product },
]
