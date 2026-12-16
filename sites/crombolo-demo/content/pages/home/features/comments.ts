import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Comments', 'es-ES': 'Comentarios' },
  order: 5,
  values: {
    role: ['editors'],
    stage: ['together'],
    image: '/comments.jpg',
    'en-US': {
      title: 'Comments',
      summary: 'Talk about a page beside the page itself.',
      body: html`<p>Leave a comment on a page or on one of its fields, mention a colleague, and resolve it when it's settled. Visitors never see any of it.</p>`,
    },
    'es-ES': {
      title: 'Comentarios',
      summary: 'Habla de una página junto a la propia página.',
      body: html`<p>Deja un comentario en una página o en uno de sus campos, menciona a un compañero y márcalo como resuelto cuando esté decidido. Los visitantes nunca lo ven.</p>`,
    },
  },
})
