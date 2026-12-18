import { defineConfig, shopCustomers } from '@crombolo/crombolo'
import { shop } from './shop.ts'

const commerce = shop()

export default defineConfig({
  siteName: 'Harbourstone Distillery',
  // An installed extension runs once granted (story 310). The site's code grants
  // Simple Redirects exactly what it asks for; take it out to turn it off.
  extensions: {
    redirects: { grant: ['redirects.read', 'redirects.write', 'content.read'] },
  },
  // The shop (story 576): Shopify when its settings are in .env, the sample otherwise.
  commerce,
  // Customers sign in with their accounts at the shop, where it has them (story 578).
  memberIdentityProviders: commerce.customerSignIn ? [shopCustomers()] : [],
})
