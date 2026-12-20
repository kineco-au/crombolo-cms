import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Approval workflows', 'es-ES': 'Flujos de aprobación' },
  order: 8,
  values: {
    role: ['editors'],
    stage: ['publish'],
    image: '/workflow-stages.jpg',
    'en-US': {
      title: 'Approval workflows',
      summary: "Everyone knows what's waiting, and can see their own pending requests at a glance.",
      body: html`<p>A workflow follows your team's own sign-off: one stage or several, the people who decide at each, and how many of them must agree. It can cover a section of the site, a type of page, or the media, the Library and the site's design.</p><p>Managers see every piece of work in progress and where it stands, so nothing waits unnoticed. Reviewers find what needs them in their Inbox, and writers always know where their work has got to.</p>`,
    },
    'es-ES': {
      title: 'Flujos de aprobación',
      summary: 'Todos saben qué está pendiente y ven sus propias solicitudes de un vistazo.',
      body: html`<p>Un flujo de trabajo sigue la forma de aprobar de tu equipo: una etapa o varias, las personas que deciden en cada una y cuántas de ellas deben estar de acuerdo. Puede cubrir una sección del sitio, un tipo de página, o los medios, la Biblioteca y el diseño del sitio.</p><p>Los responsables ven cada trabajo en curso y en qué punto está, así que nada espera sin que nadie lo vea. Los revisores encuentran en su bandeja de entrada lo que les necesita, y los redactores siempre saben por dónde va su trabajo.</p>`,
    },
  },
})
