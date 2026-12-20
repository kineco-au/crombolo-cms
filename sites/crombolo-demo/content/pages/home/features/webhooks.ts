import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Webhooks', 'es-ES': 'Webhooks' },
  order: 21,
  values: {
    role: ['developers'],
    stage: ['run'],
    image: '/webhook-deliveries.jpg',
    'en-US': {
      title: 'Webhooks',
      summary: 'Tell other systems when something is published.',
      body: html`<p>Crombolo calls the address you give it when a page changes, and tries again if there's no answer.</p>`,
    },
    'es-ES': {
      title: 'Webhooks',
      summary: 'Avisa a otros sistemas cuando se publica algo.',
      body: html`<p>Crombolo llama a la dirección que le indiques cuando cambia una página, y lo vuelve a intentar si no hay respuesta.</p>`,
    },
  },
})
