import { defineConfig } from '@crombolo/crombolo'
import { plausible } from '@crombolo/plausible'
import { shop } from './shop.ts'

/** Where visitors see the site: the Next.js app in web/. */
const APP = process.env.CROMBOLO_APP_URL ?? 'http://localhost:3000'

export default defineConfig({
  siteName: 'Harbourstone Distillery',
  // An installed extension runs once granted (story 310). The site's code grants
  // Simple Redirects exactly what it asks for; take it out to turn it off.
  extensions: {
    redirects: { grant: ['redirects.read', 'redirects.write', 'content.read'] },
  },
  // The shop (story 576): Shopify when its settings are in .env, the sample otherwise.
  commerce: shop(),
  // The Next.js app in web/ reads the site through the Delivery API (story 208).
  // The key is CROMBOLO_DELIVERY_API_KEY, in .env.
  deliveryApi: {
    enabled: true,
    // No other site's pages may read this site or send its forms from a browser.
    cors: { allowedOrigins: [APP] },
    preview: { url: `${APP}/api/crombolo/preview?path={path}&token={token}` },
    memberAuthorization: {
      authorizationCodeFlow: {
        enabled: true,
        loginRedirectUrls: [`${APP}/api/crombolo/callback`],
        logoutRedirectUrls: [`${APP}/`],
        // A page on this site holding the member login form; add one before members sign in.
        loginPage: '/login',
      },
    },
  },
  // Visits counted by Plausible once its site is given in Settings, Analytics (story 626): the
  // app places the script, and figures need PLAUSIBLE_API_KEY in .env.
  analytics: { tools: [plausible({ key: process.env.PLAUSIBLE_API_KEY })] },
  seo: { publicUrl: APP },
})
