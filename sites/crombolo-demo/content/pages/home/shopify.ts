import { html, page } from '@crombolo/crombolo/content'
import { callToActionBlock } from '../../../components/content-types/callToActionBlock.type.ts'
import { featureRowBlock } from '../../../components/content-types/featureRowBlock.type.ts'
import { heroBlock } from '../../../components/content-types/heroBlock.type.ts'
import { landingPage } from '../../../components/content-types/landingPage.type.ts'

export default page(landingPage, {
  name: { 'en-US': 'Shopify', 'es-ES': 'Shopify' },
  order: 4,
  values: {
    'en-US': {
      title: 'Shopify',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Shopify',
            heading: 'Your Shopify store, on pages you design',
            text: 'Keep products, prices and stock in Shopify. Build the site around them in Crombolo.',
            image: '/shop-hero.jpg',
            imageAsItIs: true,
            primaryLink: [
              { path: '/home/features/selling-with-shopify', name: 'See how editors use it' },
            ],
          },
        },
        {
          type: featureRowBlock,
          alias: 'pick',
          values: {
            heading: 'Pick a product while you write',
            text: html`<p>Search your store from the page you're editing and add a product. Its price and photo come with it.</p>`,
            image: '/shop-product-search.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'collection',
          values: {
            heading: 'A shop that fits your site',
            text: html`<p>Show a whole collection, with filters and sorting, in your site's own design.</p>`,
            image: '/shop-collection.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'cart',
          values: {
            heading: `From cart to Shopify's checkout`,
            text: html`<p>Visitors fill a cart on your site, then pay on Shopify's checkout.</p>`,
            image: '/shop-cart.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'connect',
          values: {
            heading: 'For developers: connect once',
            text: html`<p>Add your store's details to the site's settings. <code>crombolo commerce stock</code> can fill a store from a file, and <code>--dry-run</code> shows what would change first.</p>`,
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Try it with Harbourstone',
            text: 'Our demo distillery comes with a shop, and runs with or without a Shopify store.',
            link: [{ path: '/home/getting-started/use-a-template', name: 'Use a template' }],
          },
        },
      ],
      intro:
        'Your Shopify store, on pages you design. Keep products, prices and stock in Shopify. Build the site around them in Crombolo.',
    },
    'es-ES': {
      title: 'Shopify',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Shopify',
            heading: 'Tu tienda Shopify, en páginas diseñadas por ti',
            text: 'Mantén los productos, los precios y las existencias en Shopify. Crea el sitio a su alrededor en Crombolo.',
            image: '/shop-hero.jpg',
            imageAsItIs: true,
            primaryLink: [
              {
                path: '/home/features/selling-with-shopify',
                name: 'Mira cómo lo usan los editores',
              },
            ],
          },
        },
        {
          type: featureRowBlock,
          alias: 'pick',
          values: {
            heading: 'Elige un producto mientras escribes',
            text: html`<p>Busca en tu tienda desde la página que estás editando y añade un producto. Su precio y su foto vienen con él.</p>`,
            image: '/shop-product-search.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'collection',
          values: {
            heading: 'Una tienda que encaja en tu sitio',
            text: html`<p>Muestra una colección entera, con filtros y orden, con el diseño de tu propio sitio.</p>`,
            image: '/shop-collection.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'cart',
          values: {
            heading: 'Del carrito al pago en Shopify',
            text: html`<p>Los visitantes llenan un carrito en tu sitio y después pagan en Shopify.</p>`,
            image: '/shop-cart.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'connect',
          values: {
            heading: 'Para desarrolladores: conéctala una vez',
            text: html`<p>Añade los datos de tu tienda a la configuración del sitio. <code>crombolo commerce stock</code> puede llenar una tienda desde un archivo, y <code>--dry-run</code> muestra antes qué cambiaría.</p>`,
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Pruébalo con Harbourstone',
            text: 'Nuestra destilería de demostración incluye una tienda y funciona con o sin una tienda Shopify.',
            link: [{ path: '/home/getting-started/use-a-template', name: 'Usar una plantilla' }],
          },
        },
      ],
      intro:
        'Tu tienda Shopify, en páginas diseñadas por ti. Mantén los productos, los precios y las existencias en Shopify. Crea el sitio a su alrededor en Crombolo.',
    },
  },
})
