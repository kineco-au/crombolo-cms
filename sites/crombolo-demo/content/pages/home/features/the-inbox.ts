import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'The Inbox', 'es-ES': 'La bandeja de entrada' },
  order: 6,
  values: {
    category: ['editing'],
    role: ['editors'],
    stage: ['together'],
    'en-US': {
      title: 'The Inbox',
      summary: 'Everything waiting on you, in one place.',
      body: html`<p>Approvals, form entries to check, and comments that mention you. The number on its tab says how many are waiting.</p>`,
    },
    'es-ES': {
      title: 'La bandeja de entrada',
      summary: 'Todo lo que te espera, en un solo lugar.',
      body: html`<p>Aprobaciones, respuestas de formularios por revisar y comentarios que te mencionan. El número de su pestaña dice cuántos te esperan.</p>`,
    },
  },
})
