import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Search', 'es-ES': 'Búsqueda' },
  order: 8,
  values: {
    category: ['delivery'],
    image: '/site-search.jpg',
    'en-US': {
      title: 'Search',
      summary: 'Visitors search your pages, with nothing else to run.',
      body: html`<p>Site search works over published pages in each language. Each property says how much it counts.</p><p>Try the box in the header: results here come from the language you are reading in.</p>`,
    },
    'es-ES': {
      title: 'Búsqueda',
      summary: 'Los visitantes buscan en tus páginas, sin nada más que instalar.',
      body: html`<p>La búsqueda funciona sobre las páginas publicadas en cada idioma. Cada propiedad indica cuánto cuenta.</p><p>Prueba el cuadro de la cabecera: los resultados llegan en el idioma que estás leyendo.</p>`,
    },
  },
})
