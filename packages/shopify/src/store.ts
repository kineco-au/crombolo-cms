/** The store a connector sells from: its address, and the name errors give the platform. */

export const PLATFORM = 'Shopify'

/** The store's domain, from its name or its domain. */
export const storeDomain = (store: string): string => {
  const name = store
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
  return name.includes('.') ? name : `${name}.myshopify.com`
}
