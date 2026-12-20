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
      body: html`<p>Forms are built in the back office and drawn by the site, with answers checked as they arrive and kept under Forms.</p><p>A workflow sets out the stages your team's changes pass through before they go live, and who decides at each one.</p>`,
    },
    'es-ES': {
      title: 'Formularios y flujos de trabajo',
      summary: 'Recoge respuestas y da a cada cambio los revisores adecuados.',
      body: html`<p>Los formularios se crean en el panel y los muestra el sitio; las respuestas se comprueban al llegar y se guardan en Formularios.</p><p>Un flujo de trabajo establece las etapas que recorren los cambios de tu equipo antes de publicarse y quién decide en cada una.</p>`,
    },
  },
})
