/** Whether the shop has customer accounts to sign in with: the settings `shop.ts` reads. */
export const customerAccounts = () =>
  Boolean(process.env.SHOPIFY_SHOP_ID && process.env.SHOPIFY_CUSTOMER_CLIENT_ID)
