import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Private pages', 'es-ES': 'Páginas privadas' },
  order: 18,
  values: {
    role: ['developers'],
    stage: ['build'],
    image: '/private-pages.jpg',
    'en-US': {
      title: 'Private pages',
      summary: 'Keep some pages for members only.',
      body: html`<p>Choose the member groups who may see a page, and everything below it follows. Everyone else is asked to sign in.</p>`,
    },
    'es-ES': {
      title: 'Páginas privadas',
      summary: 'Reserva algunas páginas para los miembros.',
      body: html`<p>Elige los grupos de miembros que pueden ver una página, y todo lo que hay debajo la sigue. A los demás se les pide que inicien sesión.</p>`,
    },
  },
})
