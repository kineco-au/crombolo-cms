import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Search engines and sharing', 'es-ES': 'Buscadores y redes sociales' },
  order: 12,
  values: {
    role: ['editors'],
    stage: ['reach'],
    image: '/search-and-sharing.jpg',
    'en-US': {
      title: 'Search engines and sharing',
      summary: 'Pages look right in search results and when shared.',
      body: html`<p>Each page has its own title, description and sharing picture. You see how it will look in search results as you edit. The sitemap keeps itself up to date.</p>`,
    },
    'es-ES': {
      title: 'Buscadores y redes sociales',
      summary: 'Las páginas se ven bien en los buscadores y al compartirlas.',
      body: html`<p>Cada página tiene su propio título, descripción e imagen para compartir. Mientras editas, ves cómo quedará en los resultados de búsqueda. El mapa del sitio se mantiene al día solo.</p>`,
    },
  },
})
