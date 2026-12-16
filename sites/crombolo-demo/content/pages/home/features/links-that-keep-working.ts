import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Links that keep working', 'es-ES': 'Enlaces que siguen funcionando' },
  order: 13,
  values: {
    role: ['editors'],
    stage: ['reach'],
    image: '/page-redirects.jpg',
    'en-US': {
      title: 'Links that keep working',
      summary: 'Rename or move a page, and its old address still works.',
      body: html`<p>Crombolo sends visitors from the old address to the new one by itself.</p>`,
    },
    'es-ES': {
      title: 'Enlaces que siguen funcionando',
      summary:
        'Cambia el nombre de una página o muévela, y su dirección anterior sigue funcionando.',
      body: html`<p>Crombolo lleva a los visitantes de la dirección anterior a la nueva sin que hagas nada.</p>`,
    },
  },
})
