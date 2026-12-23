import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'The Inbox', 'es-ES': 'La bandeja de entrada' },
  order: 6,
  values: {
    role: ['editors'],
    stage: ['together'],
    image: '/inbox.jpg',
    'en-US': {
      title: 'The Inbox',
      summary: 'Everything waiting on you, in one place.',
      body: html`<p>Everything waiting on you: your team's work to approve, form entries to check, and comments that mention you. The number on its tab says how many are waiting.</p><p>Choose a form and its entries become a table you can search and download.</p>`,
    },
    'es-ES': {
      title: 'La bandeja de entrada',
      summary: 'Todo lo que te espera, en un solo lugar.',
      body: html`<p>Todo lo que te espera: el trabajo de tu equipo por aprobar, respuestas de formularios por revisar y comentarios que te mencionan. El número de su pestaña dice cuántos te esperan.</p><p>Elige un formulario y sus respuestas se convierten en una tabla en la que puedes buscar y que puedes descargar.</p>`,
    },
  },
})
