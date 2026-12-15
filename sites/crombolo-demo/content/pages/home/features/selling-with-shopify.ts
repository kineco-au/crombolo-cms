import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Selling with Shopify', 'es-ES': 'Vender con Shopify' },
  order: 20,
  values: {
    category: ['delivery'],
    'en-US': {
      title: 'Selling with Shopify',
      summary: 'Put your Shopify products on any page.',
      body: html`<p>A developer connects your store once. Editors then pick products and collections for a page, and visitors browse, fill a cart and check out with Shopify. Products, prices and stock stay in Shopify.</p>`,
    },
    'es-ES': {
      title: 'Vender con Shopify',
      summary: 'Pon tus productos de Shopify en cualquier página.',
      body: html`<p>Un desarrollador conecta tu tienda una sola vez. Después, los editores eligen productos y colecciones para una página, y los visitantes los exploran, llenan un carrito y pagan con Shopify. Los productos, los precios y las existencias siguen en Shopify.</p>`,
    },
  },
})
