import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Forms and workflows', 'es-ES': 'Formularios y flujos de trabajo' },
  order: 10,
  values: {
    role: ['editors'],
    stage: ['publish'],
    image: '/workflow-in-progress.jpg',
    'en-US': {
      title: 'Forms and workflows',
      summary: 'Collect answers, and give each change the right reviewers.',
      body: html`<p>Choose a form for a page, write the words around it, and read what people send in your Inbox. Answers are checked as they arrive, and a form can wait for someone to approve each one before anything is done about it.</p><p>A workflow sets out the stages your team's changes pass through before they go live, and who decides at each one.</p>`,
    },
    'es-ES': {
      title: 'Formularios y flujos de trabajo',
      summary: 'Recoge respuestas y da a cada cambio los revisores adecuados.',
      body: html`<p>Elige un formulario para una página, escribe las palabras que lo rodean y lee en tu bandeja de entrada lo que envía la gente. Las respuestas se comprueban al llegar, y un formulario puede esperar a que alguien apruebe cada una antes de hacer nada con ella.</p><p>Un flujo de trabajo establece las etapas que recorren los cambios de tu equipo antes de publicarse y quién decide en cada una.</p>`,
    },
  },
})
